package com.kendoxion.kx3ag.system.shell

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import java.io.File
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
            LinuxInstallPhase.EXTRACTING -> 0.62f
            LinuxInstallPhase.INSTALLING_PACKAGES -> 0.82f
            LinuxInstallPhase.READY -> 1f
            LinuxInstallPhase.ERROR -> 0f
        }
}

class LinuxShell(private val context: Context, private val workspace: File) : Shell {
    private val base = File(context.filesDir, "linux")
    private val rootfs = File(base, "rootfs")
    private val installedMarker = File(base, ".installed")
    private val packsMarker = File(base, ".packs")
    private val tempDir = File(context.cacheDir, "proot")

    private val _bootstrapState = MutableStateFlow(readInitialBootstrapState())
    val bootstrapState: StateFlow<LinuxBootstrapState> = _bootstrapState.asStateFlow()

    private fun readInitialBootstrapState(): LinuxBootstrapState {
        val ready = installedMarker.exists()
        val packs = readInstalledPacks()
        return LinuxBootstrapState(
            phase = if (ready) LinuxInstallPhase.READY else LinuxInstallPhase.IDLE,
            installedPacks = packs,
            statusLine = if (ready) "Alpine Linux $ROOTFS_VERSION ready" else "",
        )
    }

    fun installedPacks(): Set<String> = readInstalledPacks()

    fun status(): AccessStatus = if (installedMarker.exists()) AccessStatus.READY else AccessStatus.NOT_INSTALLED

    suspend fun install(packs: Set<LinuxPackagePack> = setOf(LinuxPackagePack.BASE_CLI)) = withContext(Dispatchers.IO) {
        base.mkdirs()
        rootfs.deleteRecursively()
        rootfs.mkdirs()
        val archive = File(context.cacheDir, ARCHIVE_NAME)
        try {
            _bootstrapState.value = LinuxBootstrapState(
                phase = LinuxInstallPhase.DOWNLOADING_ROOTFS,
                statusLine = "Downloading Alpine $ROOTFS_VERSION aarch64 rootfs...",
            )
            download(archive)

            _bootstrapState.update {
                it.copy(phase = LinuxInstallPhase.EXTRACTING, statusLine = "Extracting Linux rootfs...")
            }
            val extracted = ProcessRunner.run(listOf(TAR, "-xzf", archive.path, "-C", rootfs.path), EXTRACT_TIMEOUT_MS)
            check(extracted.exitCode == 0) { "Unpacking failed: ${extracted.stderr.ifBlank { extracted.stdout }.take(300)}" }
            File(rootfs, "etc/resolv.conf").writeText("nameserver 1.1.1.1\nnameserver 8.8.8.8\n")
            installedMarker.writeText(ROOTFS_VERSION)

            if (packs.isNotEmpty()) {
                installPackagesLocked(packs)
            } else {
                _bootstrapState.value = LinuxBootstrapState(
                    phase = LinuxInstallPhase.READY,
                    installedPacks = readInstalledPacks(),
                    statusLine = "Alpine Linux $ROOTFS_VERSION ready",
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

    private suspend fun installPackagesLocked(packs: Set<LinuxPackagePack>) {
        val pkgList = packagesFor(packs)
        if (pkgList.isEmpty()) return
        _bootstrapState.update {
            it.copy(
                phase = LinuxInstallPhase.INSTALLING_PACKAGES,
                statusLine = "Installing ${pkgList.size} Linux packages (${pkgList.take(4).joinToString(", ")}...)",
                logTail = "apk update && apk add --no-cache ${pkgList.joinToString(" ")}",
                error = null,
            )
        }
        val cmd = "apk update && apk add --no-cache ${pkgList.joinToString(" ")}"
        val result = run(cmd, PKG_INSTALL_TIMEOUT_MS)
        val combined = listOf(result.stdout, result.stderr).filter { it.isNotBlank() }.joinToString("\n").takeLast(1200)
        check(result.exitCode == 0) {
            "Package install failed (exit ${result.exitCode}): ${combined.takeLast(320)}"
        }
        val merged = readInstalledPacks() + packs.map { it.id }
        packsMarker.writeText(merged.sorted().joinToString("\n"))
        _bootstrapState.value = LinuxBootstrapState(
            phase = LinuxInstallPhase.READY,
            installedPacks = merged,
            statusLine = "Alpine $ROOTFS_VERSION + ${merged.size} library pack(s) ready",
            logTail = combined,
        )
    }

    suspend fun remove() = withContext(Dispatchers.IO) {
        installedMarker.delete()
        packsMarker.delete()
        base.deleteRecursively()
        _bootstrapState.value = LinuxBootstrapState(phase = LinuxInstallPhase.IDLE)
    }

    override suspend fun run(command: String, timeoutMs: Long): ShellResult {
        check(status() == AccessStatus.READY) { "Linux environment is not installed. Install it in Device access settings" }
        return runInterruptible(Dispatchers.IO) {
            workspace.mkdirs()
            tempDir.mkdirs()
            val libs = context.applicationInfo.nativeLibraryDir
            ProcessRunner.run(
                listOf(
                    "$libs/libproot.so", "--kill-on-exit", "--link2symlink", "-0",
                    "-r", rootfs.path,
                    "-b", "/dev", "-b", "/proc", "-b", "/sys",
                    "-b", "${workspace.path}:$GUEST_WORKSPACE",
                    "-w", GUEST_WORKSPACE,
                    "/usr/bin/env", "-i",
                    "HOME=/root", "TERM=xterm-256color", "LANG=C.UTF-8", "TMPDIR=/tmp",
                    "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
                    "/bin/sh", "-c", command,
                ),
                timeoutMs,
                environment = mapOf(
                    "PROOT_LOADER" to "$libs/libproot-loader.so",
                    "PROOT_TMP_DIR" to tempDir.path,
                    "LD_LIBRARY_PATH" to libs,
                ),
            )
        }
    }

    private fun download(target: File) {
        val connection = URL(ROOTFS_URL).openConnection() as HttpURLConnection
        connection.connectTimeout = NETWORK_TIMEOUT_MS
        connection.readTimeout = NETWORK_TIMEOUT_MS
        try {
            check(connection.responseCode == HttpURLConnection.HTTP_OK) { "Download failed: HTTP ${connection.responseCode}" }
            val total = connection.contentLengthLong.coerceAtLeast(0L)
            val digest = MessageDigest.getInstance("SHA-256")
            var downloaded = 0L
            val buf = ByteArray(32 * 1024)
            DigestInputStream(connection.inputStream, digest).use { input ->
                target.outputStream().use { out ->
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
            _bootstrapState.update { it.copy(phase = LinuxInstallPhase.VERIFYING, statusLine = "Verifying SHA-256 checksum...") }
            val hash = digest.digest().joinToString("") { "%02x".format(it) }
            check(hash == ROOTFS_SHA256) { "Downloaded file is corrupted" }
        } finally {
            connection.disconnect()
        }
    }

    private fun readInstalledPacks(): Set<String> = runCatching {
        if (!packsMarker.exists()) emptySet()
        else packsMarker.readLines().map(String::trim).filter(String::isNotEmpty).toSet()
    }.getOrDefault(emptySet())

    companion object {
        fun packagesFor(packs: Set<LinuxPackagePack>): List<String> =
            packs.sortedBy { it.ordinal }.flatMap { it.packages }.distinct()

        private const val GUEST_WORKSPACE = "/workspace"
        private const val TAR = "/system/bin/tar"
        const val ROOTFS_VERSION = "3.25.0"
        private const val ARCHIVE_NAME = "alpine-minirootfs-$ROOTFS_VERSION-aarch64.tar.gz"
        private const val ROOTFS_URL = "https://dl-cdn.alpinelinux.org/alpine/v3.25/releases/aarch64/$ARCHIVE_NAME"
        private const val ROOTFS_SHA256 = "d5b86450b26f7c28fd3a9384615e5b7054d1fb16addcabd8444478598dfb7672"
        private const val NETWORK_TIMEOUT_MS = 30_000
        private const val EXTRACT_TIMEOUT_MS = 180_000L
        private const val PKG_INSTALL_TIMEOUT_MS = 300_000L
    }
}
