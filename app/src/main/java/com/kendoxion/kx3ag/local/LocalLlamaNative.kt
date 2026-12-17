package com.kendoxion.kx3ag.local

import android.content.Context
import java.io.File

/**
 * Callback invoked from native `libkx3_local.so` as UTF-8 JSON events arrive during generation.
 * Must keep exact method name & signature in ProGuard/R8 rules.
 */
fun interface LocalStreamCallback {
    fun onEvent(jsonUtf8: ByteArray): Boolean
}

/**
 * JNI bridge to the bundled `llama.cpp` engine (`libkx3_local.so`) compiled with:
 * - ARM64 KleidiAI CPU kernels (`libggml-cpu.so`)
 * - Vulkan GPU backend (`libggml-vulkan.so`)
 */
object LocalLlamaNative {
    @Volatile
    private var loaded = false

    @Volatile
    private var loadError: String? = null

    @Volatile
    private var backendsLoaded = false

    @Volatile
    var vulkanBackendLoaded: Boolean = false
        private set

    @Volatile
    var cpuBackendLoaded: Boolean = false
        private set

    fun ensureLoaded(context: Context): Boolean {
        if (loaded && backendsLoaded) return true
        synchronized(this) {
            if (!loaded) {
                try {
                    System.loadLibrary("kx3_local")
                    loaded = true
                    loadError = null
                } catch (e: UnsatisfiedLinkError) {
                    loadError = e.message ?: "Native library libkx3_local.so unavailable on this ABI"
                    return false
                }
            }
            if (!backendsLoaded) {
                val nativeDir = File(context.applicationInfo.nativeLibraryDir)
                val cpuLib = File(nativeDir, "libggml-cpu.so")
                if (cpuLib.exists()) {
                    cpuBackendLoaded = runCatching { nativeLoadBackend(cpuLib.absolutePath) }.getOrDefault(false)
                }
                val vulkanLib = File(nativeDir, "libggml-vulkan.so")
                if (vulkanLib.exists()) {
                    vulkanBackendLoaded = runCatching { nativeLoadBackend(vulkanLib.absolutePath) }.getOrDefault(false)
                }
                // Fallback: try any other ggml backend plugin present in nativeLibraryDir
                nativeDir.listFiles()?.forEach { file ->
                    if (file.name.startsWith("libggml-") && file.name.endsWith(".so") &&
                        file.name != "libggml-base.so" && file.name != "libggml-cpu.so" && file.name != "libggml-vulkan.so"
                    ) {
                        runCatching { nativeLoadBackend(file.absolutePath) }
                    }
                }
                backendsLoaded = true
            }
        }
        return loaded
    }

    fun unavailableReason(): String? = loadError

    fun isAvailable(): Boolean = loaded

    fun probeGpuName(context: Context): String {
        if (!ensureLoaded(context)) return ""
        return runCatching { nativeGpuDevice() }.getOrDefault("")
    }

    external fun nativeCreateRequest(): Long
    external fun nativeCancelRequest(handle: Long)
    external fun nativeDestroyRequest(handle: Long)
    external fun nativeLoadBackend(path: String): Boolean
    external fun nativeGpuDevice(): String
    external fun nativeLoadModel(handle: Long, path: ByteArray, useGpu: Boolean)
    external fun nativeUnloadModel()
    external fun nativeCachedModelPath(): String
    external fun nativeGenerateChat(
        handle: Long,
        path: ByteArray,
        requestJson: ByteArray,
        contextSize: Int,
        maxOutputTokens: Int,
        threads: Int,
        promptThreads: Int,
        requestGpu: Boolean,
        sessionKey: ByteArray,
        callback: LocalStreamCallback,
    ): ByteArray
}
