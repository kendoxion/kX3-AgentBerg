package com.kendoxion.kx3ag.terminal

import com.kendoxion.kx3ag.system.shell.AccessStatus
import com.kendoxion.kx3ag.system.shell.ShellAccess
import com.kendoxion.kx3ag.tools.SecretRedactor
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

enum class TerminalProfile { LINUX, SANDBOX, ROOT }

data class InteractiveTerminalState(
    val profile: TerminalProfile = TerminalProfile.LINUX,
    val running: Boolean = false,
    val pid: Int = 0,
    val output: String = "",
    val exitCode: Int? = null,
    val error: String? = null,
)

data class BgShellJobInfo(
    val id: String,
    val command: String,
    val mode: String,
    val startedAtMs: Long,
    val running: Boolean,
    val exitCode: Int?,
    val outputTail: String,
)

/**
 * Manages:
 * 1. Live Interactive Native PTY sessions (`libkx3_pty.so`) for Alpine Linux, Sandbox, and Root shells.
 * 2. Persistent Background Shell Jobs (`bg_shell` tool) for long-running dev servers and watchers.
 */
class TerminalSessionManager(
    private val shellAccess: ShellAccess,
    private val scope: CoroutineScope,
) {
    private val _terminal = MutableStateFlow(InteractiveTerminalState())
    val terminal: StateFlow<InteractiveTerminalState> = _terminal.asStateFlow()

    @Volatile
    private var activePty: Kx3Pty? = null
    private var readerJob: Job? = null
    private val outputBuffer = StringBuilder()

    private class ManagedBgJob(
        val id: String,
        val command: String,
        val mode: String,
        val startedAtMs: Long,
        val process: Process,
        val buffer: StringBuilder = StringBuilder(),
        @Volatile var exitCode: Int? = null,
    )

    private val bgJobs = ConcurrentHashMap<String, ManagedBgJob>()

    fun startInteractive(profile: TerminalProfile = defaultProfile(), rows: Int = 30, cols: Int = 80) {
        stopInteractive()
        synchronized(outputBuffer) { outputBuffer.clear() }
        _terminal.value = InteractiveTerminalState(profile = profile, running = false, output = "")

        val workspace = shellAccess.workspace.apply { mkdirs() }
        try {
            val (exe, argv, env, cwd) = when (profile) {
                TerminalProfile.LINUX -> {
                    if (shellAccess.linux.status() != AccessStatus.READY) {
                        throw IllegalStateException("Linux environment is not installed yet. Install Alpine Linux first.")
                    }
                    val args = shellAccess.linux.buildProotArgs(command = null)
                    Quad(args.first(), args, shellAccess.linux.prootEnvironment(), workspace.absolutePath)
                }
                TerminalProfile.ROOT -> Quad(
                    "/system/bin/sh",
                    listOf("sh", "-c", "exec su"),
                    mapOf("TERM" to "xterm-256color", "HOME" to workspace.absolutePath, "PATH" to DEFAULT_ANDROID_PATH),
                    workspace.absolutePath,
                )
                TerminalProfile.SANDBOX -> Quad(
                    "/system/bin/sh",
                    listOf("sh"),
                    mapOf("TERM" to "xterm-256color", "HOME" to workspace.absolutePath, "PATH" to DEFAULT_ANDROID_PATH),
                    workspace.absolutePath,
                )
            }

            val pty = Kx3Pty.start(exe, argv, env, cwd, rows, cols)
            activePty = pty
            _terminal.update { it.copy(running = true, pid = pty.pid, exitCode = null, error = null) }

            readerJob = scope.launch(Dispatchers.IO) {
                val buf = ByteArray(4096)
                try {
                    while (isActive) {
                        val n = pty.input.read(buf)
                        if (n <= 0) break
                        val chunk = stripControlNoise(String(buf, 0, n, Charsets.UTF_8))
                        appendTerminalChunk(chunk)
                    }
                } catch (_: Exception) {
                } finally {
                    val code = pty.waitFor()
                    _terminal.update { it.copy(running = false, exitCode = code) }
                }
            }
        } catch (e: Exception) {
            _terminal.update {
                it.copy(
                    running = false,
                    error = e.message ?: "Could not start terminal session",
                )
            }
        }
    }

    fun sendInput(text: String) {
        val pty = activePty ?: return
        scope.launch(Dispatchers.IO) {
            runCatching {
                pty.output.write(text.toByteArray(Charsets.UTF_8))
                pty.output.flush()
            }
        }
    }

    fun sendBytes(bytes: ByteArray) {
        val pty = activePty ?: return
        scope.launch(Dispatchers.IO) {
            runCatching {
                pty.output.write(bytes)
                pty.output.flush()
            }
        }
    }

    fun clearOutput() {
        synchronized(outputBuffer) { outputBuffer.clear() }
        _terminal.update { it.copy(output = "") }
    }

    fun stopInteractive() {
        readerJob?.cancel()
        readerJob = null
        activePty?.close()
        activePty = null
        _terminal.update { it.copy(running = false, pid = 0) }
    }

    fun startBgJob(command: String, useLinux: Boolean = true): BgShellJobInfo {
        val workspace = shellAccess.workspace.apply { mkdirs() }
        val id = "bg-${UUID.randomUUID().toString().take(8)}"
        val linuxReady = useLinux && shellAccess.linux.status() == AccessStatus.READY
        val pb = if (linuxReady) {
            ProcessBuilder(shellAccess.linux.buildProotArgs(command)).apply {
                environment().putAll(shellAccess.linux.prootEnvironment())
            }
        } else {
            ProcessBuilder("/system/bin/sh", "-c", command).apply {
                environment()["HOME"] = workspace.absolutePath
                environment()["PATH"] = DEFAULT_ANDROID_PATH
            }
        }
        pb.directory(workspace)
        pb.redirectErrorStream(true)
        val proc = pb.start()
        val job = ManagedBgJob(
            id = id,
            command = command,
            mode = if (linuxReady) "linux" else "sandbox",
            startedAtMs = System.currentTimeMillis(),
            process = proc,
        )
        bgJobs[id] = job

        scope.launch(Dispatchers.IO) {
            try {
                proc.inputStream.bufferedReader().use { reader ->
                    val buf = CharArray(2048)
                    while (true) {
                        val n = reader.read(buf)
                        if (n < 0) break
                        synchronized(job.buffer) {
                            job.buffer.append(buf, 0, n)
                            if (job.buffer.length > MAX_BG_BUFFER_CHARS) {
                                job.buffer.delete(0, job.buffer.length - MAX_BG_BUFFER_CHARS)
                            }
                        }
                    }
                }
            } catch (_: Exception) {
            } finally {
                job.exitCode = runCatching { proc.waitFor() }.getOrDefault(-1)
            }
        }
        return snapshotOf(job, redact = true)
    }

    fun pollBgJob(id: String, tailChars: Int = 4000, redact: Boolean = true): BgShellJobInfo? {
        val job = bgJobs[id] ?: return null
        return snapshotOf(job, tailChars = tailChars, redact = redact)
    }

    fun stopBgJob(id: String): Boolean {
        val job = bgJobs[id] ?: return false
        runCatching { job.process.destroyForcibly() }
        job.exitCode = runCatching { job.process.exitValue() }.getOrDefault(-9)
        return true
    }

    fun listBgJobs(redact: Boolean = true): List<BgShellJobInfo> =
        bgJobs.values.sortedByDescending { it.startedAtMs }.map { snapshotOf(it, tailChars = 600, redact = redact) }

    fun activeBgCount(): Int = bgJobs.values.count { it.process.isAlive }

    private fun defaultProfile(): TerminalProfile =
        if (shellAccess.linux.status() == AccessStatus.READY) TerminalProfile.LINUX else TerminalProfile.SANDBOX

    private fun appendTerminalChunk(chunk: String) {
        if (chunk.isEmpty()) return
        val text = synchronized(outputBuffer) {
            outputBuffer.append(chunk)
            if (outputBuffer.length > MAX_TERMINAL_CHARS) {
                outputBuffer.delete(0, outputBuffer.length - MAX_TERMINAL_CHARS)
            }
            outputBuffer.toString()
        }
        _terminal.update { it.copy(output = text) }
    }

    private fun snapshotOf(job: ManagedBgJob, tailChars: Int = 4000, redact: Boolean): BgShellJobInfo {
        val raw = synchronized(job.buffer) { job.buffer.toString().takeLast(tailChars) }
        val clean = SecretRedactor.redact(stripControlNoise(raw), enabled = redact)
        return BgShellJobInfo(
            id = job.id,
            command = job.command,
            mode = job.mode,
            startedAtMs = job.startedAtMs,
            running = job.process.isAlive,
            exitCode = job.exitCode,
            outputTail = clean,
        )
    }

    private data class Quad<A, B, C, D>(val first: A, val second: B, val third: C, val fourth: D)

    companion object {
        private const val MAX_TERMINAL_CHARS = 48_000
        private const val MAX_BG_BUFFER_CHARS = 32_000
        private const val DEFAULT_ANDROID_PATH = "/system/bin:/system/xbin:/vendor/bin"
        private val ANSI_CSI = Regex("""\u001B\[[0-?]*[ -/]*[@-~]""")
        private val ANSI_OSC = Regex("""\u001B\][^\u0007\u001B]*(\u0007|\u001B\\)""")

        fun stripControlNoise(text: String): String =
            text.replace(ANSI_OSC, "")
                .replace(ANSI_CSI, "")
                .replace("\r\n", "\n")
                .replace("\r", "\n")
    }
}
