package com.kendoxion.kx3ag.system.shell

import android.content.Context
import android.os.Environment
import android.system.Os
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.apache.commons.compress.archivers.tar.TarArchiveEntry
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.gzip.GzipCompressorInputStream
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.DigestInputStream
import java.security.MessageDigest

enum class LinuxPackagePack(val id: String, val packages: List<String>) {
    BASE_CLI(
        id = "base_cli",
        packages = listOf("bash", "git", "curl", "ca-certificates", "jq", "ripgrep", "coreutils", "tar", "gzip", "unzip"),
    ),
    PYTHON_DEV(
        id = "python_dev",
        packages = listOf("python3", "py3-pip"),
    ),
    NODE_JS(
        id = "node_js",
        packages = listOf("nodejs", "npm"),
    ),
    BUILD_SSH(
        id = "build_ssh",
        packages = listOf("openssh-client", "make", "gcc", "musl-dev"),
    ),
}

enum class LinuxInstallPhase {
    IDLE,
    DOWNLOADING_ROOTFS,
    VERIFYING,
    EXTRACTING,
    INSTALLING_PACKAGES,
    READY,
    ERROR,
}

data class LinuxBootstrapState(
    val phase: LinuxInstallPhase = LinuxInstallPhase.IDLE,
    val downloadedBytes: Long = 0L,
    val totalBytes: Long = 0L,
    val statusLine: String = "",
    val logTail: String = "",
    val installedPacks: Set<String> = emptySet(),
    val activeMirror: String = "",
    val error: String? = null,
) {
    val busy: Boolean
        get() = phase == LinuxInstallPhase.DOWNLOADING_ROOTFS ||
            phase == LinuxInstallPhase.VERIFYING ||
            phase == LinuxInstallPhase.EXTRACTING ||
            phase == LinuxInstallPhase.INSTALLING_PACKAGES

    val progress: Float
        get() = when (phase) {
            LinuxInstallPhase.IDLE -> 0f
            LinuxInstallPhase.DOWNLOADING_ROOTFS -> if (totalBytes > 0L) (downloadedBytes.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f) * 0.45f else 0.15f
            LinuxInstallPhase.VERIFYING -> 0.50f
            LinuxInstallPhase.EXTRACTING -> 0.65f
            LinuxInstallPhase.INSTALLING_PACKAGES -> 0.85f
            LinuxInstallPhase.READY -> 1f
            LinuxInstallPhase.ERROR -> 0f
        }
}

internal data class AlpineReleaseSpec(
    val branch: String,
    val fileName: String,
    val sha256: String,
)

/**
 * Bug-fixed Embedded Linux Environment (Alpine v3.22 aarch64 + proot):
 * 1. Parallel latency-ranked multi-mirror downloads (6 global Alpine mirrors + automatic failover).
 * 2. Live `latest-releases.yaml` discovery + verified fallback `alpine-minirootfs-3.22.8-aarch64.tar.gz` (fixes dead v3.25.0 URL).
 * 3. Pure-JVM Apache `commons-compress` tar.gz extraction preserving symlinks (`Os.symlink`) & POSIX modes (`Os.chmod`) —
 *    zero reliance on broken Android vendor `/system/bin/tar`.
 * 4. Sets `PROOT_NO_SECCOMP=1` (prevents SIGSYS exit 159 on Android 12-16 kernels), writes fast mirror to `/etc/apk/repositories`,
 *    configures DNS & SSL certs, and binds `/sdcard` automatically when shared storage permission is available.
 */
class LinuxShell(private val context: Context, private val workspace: File) : Shell {
    private val base = File(context.filesDir, "linux")
    val rootfs = File(base, "rootfs")
    private val installedMarker = File(base, ".installed")
    private val packsMarker = File(base, ".packs")
    private val tempDir = File(context.cacheDir, "proot")

    private val _bootstrapState = MutableStateFlow(readInitialBootstrapState())
    val bootstrapState: StateFlow<LinuxBootstrapState> = _bootstrapState.asStateFlow()

    private fun readInitialBootstrapState(): LinuxBootstrapState {
        val ready = installedMarker.exists() && File(rootfs, "bin/sh").exists()
        val packs = readInstalledPacks()
        val ver = runCatching { installedMarker.readText().trim() }.getOrDefault(FALLBACK_VERSION)
        return LinuxBootstrapState(
            phase = if (ready) LinuxInstallPhase.READY else LinuxInstallPhase.IDLE,
            installedPacks = packs,
            statusLine = if (ready) "Alpine Linux $ver ready" else "",
        )
    }

    fun installedPacks(): Set<String> = readInstalledPacks()

    fun status(): AccessStatus =
        if (installedMarker.exists() && File(rootfs, "bin/sh").exists()) AccessStatus.READY else AccessStatus.NOT_INSTALLED

    suspend fun install(packs: Set<LinuxPackagePack> = setOf(LinuxPackagePack.BASE_CLI)) = withContext(Dispatchers.IO) {
        base.mkdirs()
        rootfs.deleteRecursively()
        rootfs.mkdirs()
        val archive = File(context.cacheDir, "alpine-minirootfs.tar.gz")
        try {
            _bootstrapState.value = LinuxBootstrapState(
                phase = LinuxInstallPhase.DOWNLOADING_ROOTFS,
                statusLine = "Probing fastest Alpine Linux mirror...",
            )
            val mirrors = rankMirrors()
            val (mirror, spec) = downloadFromBestMirror(mirrors, archive)

            _bootstrapState.update {
                it.copy(
                    phase = LinuxInstallPhase.EXTRACTING,
                    activeMirror = mirror,
                    statusLine = "Extracting ${spec.fileName} (pure JVM tar+gzip)...",
                )
            }
            extractTarGzSafely(archive, rootfs)
            configureGuestFiles(mirror, spec.branch)
            installedMarker.writeText(spec.fileName.removePrefix("alpine-minirootfs-").removeSuffix("-aarch64.tar.gz"))

            if (packs.isNotEmpty()) {
                installPackagesLocked(packs)
            } else {
                _bootstrapState.value = LinuxBootstrapState(
                    phase = LinuxInstallPhase.READY,
                    installedPacks = readInstalledPacks(),
                    activeMirror = mirror,
                    statusLine = "Alpine Linux (${spec.branch}) ready",
                )
            }
        } catch (e: Exception) {
            if (!installedMarker.exists()) rootfs.deleteRecursively()
            _bootstrapState.update {
                it.copy(
                    phase = LinuxInstallPhase.ERROR,
                    error = e.message ?: e.javaClass.simpleName,
                    statusLine = "Linux setup failed",
                )
            }
            throw e
        } finally {
            archive.delete()
        }
    }

    suspend fun installPackages(packs: Set<LinuxPackagePack>) = withContext(Dispatchers.IO) {
        if (packs.isEmpty()) return@withContext
        if (status() != AccessStatus.READY) {
            install(packs)
            return@withContext
        }
        try {
            installPackagesLocked(packs)
        } catch (e: Exception) {
            _bootstrapState.update {
                it.copy(
                    phase = LinuxInstallPhase.ERROR,
                    error = e.message ?: e.javaClass.simpleName,
                    statusLine = "Package installation failed",
                )
            }
            throw e
        }
    }

    suspend fun installRawPackages(packageNames: List<String>): ShellResult = withContext(Dispatchers.IO) {
        val clean = packageNames.map(String::trim).filter { VALID_PKG_REGEX.matches(it) }.distinct()
        check(clean.isNotEmpty()) { "No valid package names provided." }
        if (status() != AccessStatus.READY) install(emptySet())
        val cmd = "apk update && apk add --no-cache ${clean.joinToString(" ")}"
        run(cmd, PKG_INSTALL_TIMEOUT_MS)
    }

    private suspend fun installPackagesLocked(packs: Set<LinuxPackagePack>) {
        val pkgList = packagesFor(packs)
        if (pkgList.isEmpty()) return
        _bootstrapState.update {
            it.copy(
                phase = LinuxInstallPhase.INSTALLING_PACKAGES,
                statusLine = "Installing ${pkgList.size} packages (${pkgList.take(4).joinToString(", ")}...)",
                logTail = "apk update && apk add --no-cache ${pkgList.joinToString(" ")}",
                error = null,
            )
        }
        val cmd = "apk update && apk add --no-cache ${pkgList.joinToString(" ")}"
        val result = run(cmd, PKG_INSTALL_TIMEOUT_MS)
        val combined = listOf(result.stdout, result.stderr).filter { it.isNotBlank() }.joinToString("\n").takeLast(1400)
        check(result.exitCode == 0) {
            "Package install failed (exit ${result.exitCode}): ${combined.takeLast(360)}"
        }
        val merged = readInstalledPacks() + packs.map { it.id }
        packsMarker.writeText(merged.sorted().joinToString("\n"))
        _bootstrapState.update {
            it.copy(
                phase = LinuxInstallPhase.READY,
                installedPacks = merged,
                statusLine = "Alpine Linux + ${merged.size} library pack(s) ready",
                logTail = combined,
                error = null,
            )
        }
    }

    suspend fun remove() = withContext(Dispatchers.IO) {
        installedMarker.delete()
        packsMarker.delete()
        base.deleteRecursively()
        _bootstrapState.value = LinuxBootstrapState(phase = LinuxInstallPhase.IDLE)
    }

    fun prootEnvironment(): Map<String, String> {
        val libs = context.applicationInfo.nativeLibraryDir
        tempDir.mkdirs()
        return mapOf(
            "PROOT_LOADER" to "$libs/libproot-loader.so",
            "PROOT_TMP_DIR" to tempDir.path,
            "PROOT_NO_SECCOMP" to "1",
            "LD_LIBRARY_PATH" to libs,
            "TERM" to "xterm-256color",
            "HOME" to "/root",
            "LANG" to "C.UTF-8",
        )
    }

    fun buildProotArgs(command: String? = null): List<String> {
        workspace.mkdirs()
        tempDir.mkdirs()
        val libs = context.applicationInfo.nativeLibraryDir
        val sdcard = runCatching { Environment.getExternalStorageDirectory() }.getOrNull()
        val bindSdcard = sdcard != null && sdcard.exists() && sdcard.canRead()
        val shellBin = if (File(rootfs, "bin/bash").exists()) "/bin/bash" else "/bin/sh"
        return buildList {
            add("$libs/libproot.so")
            add("--kill-on-exit")
            add("--link2symlink")
            add("-0")
            add("-r")
            add(rootfs.path)
            add("-b"); add("/dev")
            add("-b"); add("/proc")
            add("-b"); add("/sys")
            add("-b"); add("${workspace.path}:$GUEST_WORKSPACE")
            if (bindSdcard) {
                add("-b"); add("${sdcard!!.absolutePath}:/sdcard")
            }
            add("-w"); add(GUEST_WORKSPACE)
            add("/usr/bin/env"); add("-i")
            add("HOME=/root")
            add("TERM=xterm-256color")
            add("LANG=C.UTF-8")
            add("TMPDIR=/tmp")
            add("SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt")
            add("PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin")
            add(shellBin)
            if (command != null) {
                add("-c")
                add(command)
            } else {
                add("-l")
            }
        }
    }

    override suspend fun run(command: String, timeoutMs: Long): ShellResult {
        check(status() == AccessStatus.READY) { "Linux environment is not installed. Install it in Setup Wizard or Device Access." }
        return runInterruptible(Dispatchers.IO) {
            ProcessRunner.run(
                buildProotArgs(command),
                timeoutMs,
                environment = prootEnvironment(),
            )
        }
    }

    private suspend fun rankMirrors(): List<String> = coroutineScope {
        val timings = ALPINE_MIRRORS.map { mirror ->
            async(Dispatchers.IO) {
                val start = System.nanoTime()
                val ok = withTimeoutOrNull(4_500L) {
                    runCatching {
                        val conn = URL("$mirror/$ALPINE_BRANCH/releases/aarch64/latest-releases.yaml").openConnection() as HttpURLConnection
                        conn.requestMethod = "HEAD"
                        conn.connectTimeout = 3_500
                        conn.readTimeout = 3_500
                        conn.instanceFollowRedirects = true
                        try {
                            conn.responseCode in 200..399
                        } finally {
                            conn.disconnect()
                        }
                    }.getOrDefault(false)
                } == true
                mirror to if (ok) (System.nanoTime() - start) / 1_000_000L else Long.MAX_VALUE
            }
        }.awaitAll()
        val sorted = timings.sortedBy { it.second }.map { it.first }
        sorted.ifEmpty { ALPINE_MIRRORS }
    }

    private fun downloadFromBestMirror(mirrors: List<String>, target: File): Pair<String, AlpineReleaseSpec> {
        var lastError: Throwable? = null
        for (mirror in mirrors) {
            val spec = discoverReleaseSpec(mirror) ?: FALLBACK_SPEC
            val url = "$mirror/${spec.branch}/releases/aarch64/${spec.fileName}"
            try {
                _bootstrapState.update {
                    it.copy(
                        phase = LinuxInstallPhase.DOWNLOADING_ROOTFS,
                        activeMirror = mirror,
                        statusLine = "Downloading ${spec.fileName} from ${URL(mirror).host}...",
                        downloadedBytes = 0L,
                        totalBytes = 0L,
                    )
                }
                downloadAndVerify(url, target, spec.sha256)
                return mirror to spec
            } catch (e: Exception) {
                lastError = e
                target.delete()
            }
        }
        throw IllegalStateException("All Alpine mirrors failed: ${lastError?.message ?: "network unreachable"}", lastError)
    }

    private fun discoverReleaseSpec(mirror: String): AlpineReleaseSpec? = runCatching {
        val conn = URL("$mirror/$ALPINE_BRANCH/releases/aarch64/latest-releases.yaml").openConnection() as HttpURLConnection
        conn.connectTimeout = 8_000
        conn.readTimeout = 8_000
        conn.instanceFollowRedirects = true
        try {
            if (conn.responseCode != HttpURLConnection.HTTP_OK) return null
            val yaml = conn.inputStream.bufferedReader().readText()
            parseLatestReleasesYaml(yaml, ALPINE_BRANCH)
        } finally {
            conn.disconnect()
        }
    }.getOrNull()

    private fun downloadAndVerify(url: String, target: File, expectedSha256: String) {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = NETWORK_TIMEOUT_MS
        conn.readTimeout = NETWORK_TIMEOUT_MS
        conn.instanceFollowRedirects = true
        try {
            check(conn.responseCode == HttpURLConnection.HTTP_OK) { "Download failed: HTTP ${conn.responseCode}" }
            val total = conn.contentLengthLong.coerceAtLeast(0L)
            val digest = MessageDigest.getInstance("SHA-256")
            var downloaded = 0L
            val buf = ByteArray(32 * 1024)
            DigestInputStream(conn.inputStream, digest).use { input ->
                FileOutputStream(target).use { out ->
                    while (true) {
                        val read = input.read(buf)
                        if (read < 0) break
                        out.write(buf, 0, read)
                        downloaded += read
                        _bootstrapState.update {
                            it.copy(
                                phase = LinuxInstallPhase.DOWNLOADING_ROOTFS,
                                downloadedBytes = downloaded,
                                totalBytes = total.coerceAtLeast(downloaded),
                            )
                        }
                    }
                }
            }
            if (expectedSha256.isNotBlank()) {
                _bootstrapState.update { it.copy(phase = LinuxInstallPhase.VERIFYING, statusLine = "Verifying SHA-256...") }
                val actual = digest.digest().joinToString("") { "%02x".format(it) }
                check(actual.equals(expectedSha256, ignoreCase = true)) {
                    "SHA-256 mismatch: expected ${expectedSha256.take(12)}, got ${actual.take(12)}"
                }
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun extractTarGzSafely(archive: File, destDir: File) {
        val canonicalRoot = destDir.canonicalFile
        val hardLinks = mutableListOf<Pair<File, File>>()
        File(destDir, "tmp").mkdirs()

        BufferedInputStream(archive.inputStream(), 64 * 1024).use { raw ->
            GzipCompressorInputStream(raw).use { gz ->
                TarArchiveInputStream(gz).use { tar ->
                    while (true) {
                        val entry: TarArchiveEntry = tar.nextEntry ?: break
                        val name = entry.name.trimStart('/').removePrefix("./")
                        if (name.isEmpty() || name == ".") continue
                        val outFile = File(canonicalRoot, name)
                        val outParent = outFile.parentFile?.canonicalFile
                        if (outParent != null && !outParent.path.startsWith(canonicalRoot.path)) continue

                        when {
                            entry.isDirectory -> {
                                outFile.mkdirs()
                                applyModeQuietly(outFile, entry.mode)
                            }
                            entry.isSymbolicLink -> {
                                outFile.parentFile?.mkdirs()
                                if (outFile.exists()) outFile.delete()
                                runCatching { Os.symlink(entry.linkName, outFile.absolutePath) }
                            }
                            entry.isLink -> {
                                val target = File(canonicalRoot, entry.linkName.trimStart('/').removePrefix("./"))
                                hardLinks += outFile to target
                            }
                            entry.isFile -> {
                                outFile.parentFile?.mkdirs()
                                if (outFile.exists()) outFile.delete()
                                FileOutputStream(outFile).use { out ->
                                    tar.copyTo(out, bufferSize = 32 * 1024)
                                }
                                applyModeQuietly(outFile, entry.mode)
                            }
                        }
                    }
                }
            }
        }

        // Resolve hard links after regular files are extracted
        for ((linkFile, targetFile) in hardLinks) {
            if (targetFile.exists()) {
                linkFile.parentFile?.mkdirs()
                if (linkFile.exists()) linkFile.delete()
                runCatching { Os.link(targetFile.absolutePath, linkFile.absolutePath) }
                    .onFailure {
                        runCatching { targetFile.copyTo(linkFile, overwrite = true) }
                    }
            }
        }
    }

    private fun applyModeQuietly(file: File, tarMode: Int) {
        val perms = (tarMode and 0x1FF).let { if (it == 0) 0b111_101_101 else it or 0b110_000_000 }
        runCatching { Os.chmod(file.absolutePath, perms) }
    }

    private fun configureGuestFiles(mirror: String, branch: String) {
        File(rootfs, "etc/apk").mkdirs()
        File(rootfs, "tmp").mkdirs()
        File(rootfs, "root").mkdirs()
        File(rootfs, "workspace").mkdirs()
        File(rootfs, "sdcard").mkdirs()
        File(rootfs, "etc/resolv.conf").writeText("nameserver 1.1.1.1\nnameserver 8.8.8.8\n")
        File(rootfs, "etc/apk/repositories").writeText(
            "$mirror/$branch/main\n$mirror/$branch/community\n",
        )
    }

    private fun readInstalledPacks(): Set<String> = runCatching {
        if (!packsMarker.exists()) emptySet()
        else packsMarker.readLines().map(String::trim).filter(String::isNotEmpty).toSet()
    }.getOrDefault(emptySet())

    companion object {
        fun packagesFor(packs: Set<LinuxPackagePack>): List<String> =
            packs.sortedBy { it.ordinal }.flatMap { it.packages }.distinct()

        internal fun parseLatestReleasesYaml(yaml: String, branch: String): AlpineReleaseSpec? {
            var inMiniRootfs = false
            var fileName: String? = null
            var sha256: String? = null
            for (rawLine in yaml.lineSequence()) {
                val line = rawLine.trim()
                if (line.startsWith("- ")) {
                    if (inMiniRootfs && !fileName.isNullOrBlank() && !sha256.isNullOrBlank()) {
                        return AlpineReleaseSpec(branch, fileName, sha256)
                    }
                    inMiniRootfs = false
                    fileName = null
                    sha256 = null
                }
                if (line.contains("flavor: alpine-minirootfs")) inMiniRootfs = true
                if (inMiniRootfs && line.startsWith("file:")) {
                    fileName = line.substringAfter("file:").trim().trim('"', '\'')
                }
                if (inMiniRootfs && line.startsWith("sha256:")) {
                    sha256 = line.substringAfter("sha256:").trim().trim('"', '\'')
                }
            }
            return if (inMiniRootfs && !fileName.isNullOrBlank() && !sha256.isNullOrBlank()) {
                AlpineReleaseSpec(branch, fileName, sha256)
            } else {
                null
            }
        }

        private const val GUEST_WORKSPACE = "/workspace"
        const val ALPINE_BRANCH = "v3.22"
        const val FALLBACK_VERSION = "3.22.8"
        private val FALLBACK_SPEC = AlpineReleaseSpec(
            branch = ALPINE_BRANCH,
            fileName = "alpine-minirootfs-3.22.8-aarch64.tar.gz",
            sha256 = "36091efacd083c1cf5a8c837272530bff4fc72db1fbfdef559f52de0d890bca4",
        )
        val ALPINE_MIRRORS: List<String> = listOf(
            "https://dl-cdn.alpinelinux.org/alpine",
            "https://uk.alpinelinux.org/alpine",
            "https://mirrors.edge.kernel.org/alpine",
            "https://mirror.accum.se/mirror/alpinelinux.org",
            "https://ftp.halifax.rwth-aachen.de/alpine",
            "https://mirror.yandex.ru/mirrors/alpine",
        )
        private val VALID_PKG_REGEX = Regex("^[a-zA-Z0-9._+-]{1,64}$")
        private const val NETWORK_TIMEOUT_MS = 30_000
        private const val PKG_INSTALL_TIMEOUT_MS = 300_000L
    }
}
