package com.kendoxion.kx3ag.terminal

import android.os.ParcelFileDescriptor
import java.io.Closeable
import java.io.FileInputStream
import java.io.FileOutputStream

/**
 * Native Unix pseudo-terminal (PTY) backed by `libkx3_pty.so` (`/dev/ptmx` + `fork` + `setsid` + `execve`).
 */
class Kx3Pty private constructor(
    private val pfd: ParcelFileDescriptor,
    val pid: Int,
) : Closeable {
    val input = FileInputStream(pfd.fileDescriptor)
    val output = FileOutputStream(pfd.fileDescriptor)

    @Volatile
    private var closed = false

    fun resize(rows: Int, cols: Int) {
        if (closed) return
        runCatching { nativeResize(pfd.fd, rows, cols) }
    }

    fun kill(signal: Int = SIGTERM) {
        if (pid > 0) runCatching { nativeKill(pid, signal) }
    }

    fun waitFor(): Int = if (pid > 0) runCatching { nativeWaitFor(pid) }.getOrDefault(-1) else -1

    override fun close() {
        if (closed) return
        closed = true
        runCatching { kill(SIGHUP) }
        runCatching { input.close() }
        runCatching { output.close() }
        runCatching { pfd.close() }
    }

    companion object {
        const val SIGHUP = 1
        const val SIGINT = 2
        const val SIGKILL = 9
        const val SIGTERM = 15

        @Volatile
        private var loaded = false

        @Volatile
        private var loadError: String? = null

        fun isAvailable(): Boolean {
            if (loaded) return true
            synchronized(this) {
                if (!loaded) {
                    try {
                        System.loadLibrary("kx3_pty")
                        loaded = true
                        loadError = null
                    } catch (e: UnsatisfiedLinkError) {
                        loadError = e.message ?: "libkx3_pty.so unavailable"
                        return false
                    }
                }
            }
            return loaded
        }

        fun unavailableReason(): String? = loadError

        fun start(
            executable: String,
            argv: List<String>,
            env: Map<String, String>,
            cwd: String,
            rows: Int = 30,
            cols: Int = 80,
        ): Kx3Pty {
            check(isAvailable()) { loadError ?: "Native PTY unavailable" }
            val pidOut = IntArray(1)
            val envArray = env.entries.map { "${it.key}=${it.value}" }.toTypedArray()
            val fd = nativeStart(
                executable,
                argv.toTypedArray(),
                envArray,
                cwd,
                rows.coerceIn(10, 200),
                cols.coerceIn(20, 300),
                pidOut,
            )
            check(fd >= 0) { "Failed to start PTY for $executable" }
            return Kx3Pty(ParcelFileDescriptor.adoptFd(fd), pidOut[0])
        }

        @JvmStatic
        private external fun nativeStart(
            path: String,
            argv: Array<String>,
            envp: Array<String>,
            cwd: String,
            rows: Int,
            cols: Int,
            pidOut: IntArray,
        ): Int

        @JvmStatic
        private external fun nativeResize(fd: Int, rows: Int, cols: Int)

        @JvmStatic
        private external fun nativeWaitFor(pid: Int): Int

        @JvmStatic
        private external fun nativeKill(pid: Int, sig: Int)
    }
}
