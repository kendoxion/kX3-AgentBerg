package com.kendoxion.kx3ag.local

import kotlinx.serialization.Serializable

@Serializable
enum class LocalAccelerationMode {
    AUTO_VULKAN,
    CPU_ONLY,
}

@Serializable
data class LocalEngineSettings(
    val accelerationMode: LocalAccelerationMode = LocalAccelerationMode.AUTO_VULKAN,
    val contextSize: Int = DEFAULT_CONTEXT_SIZE,
    val maxOutputTokens: Int = DEFAULT_MAX_OUTPUT,
    val threads: Int = 0, // 0 = auto-detect performance cores
    val temperature: Float = 0.6f,
    val topP: Float = 0.95f,
    val enableThinking: Boolean = true,
    val hfToken: String = "",
) {
    val clampedContext: Int get() = contextSize.coerceIn(MIN_CONTEXT_SIZE, MAX_CONTEXT_SIZE)
    val clampedMaxOutput: Int get() = maxOutputTokens.coerceIn(128, clampedContext / 2)
    val clampedTemperature: Float get() = if (temperature.isFinite()) temperature.coerceIn(0f, 2f) else 0.6f
    val clampedTopP: Float get() = if (topP.isFinite()) topP.coerceIn(0.05f, 1f) else 0.95f

    companion object {
        const val MIN_CONTEXT_SIZE = 1024
        const val DEFAULT_CONTEXT_SIZE = 4096
        const val MAX_CONTEXT_SIZE = 32_768
        const val DEFAULT_MAX_OUTPUT = 1024
    }
}

@Serializable
data class InstalledLocalModel(
    val id: String,
    val displayName: String,
    val fileName: String,
    val filePath: String,
    val sizeBytes: Long = 0L,
    val sourceRepo: String = "",
    val quantization: String = "GGUF",
    val architecture: String = "llm",
    val contextLength: Int = 4096,
    val addedAtMs: Long = 0L,
    val thinkingCapable: Boolean = false,
) {
    val estimatedRamMb: Long
        get() {
            val weightsMb = (sizeBytes / (1024L * 1024L)).coerceAtLeast(64L)
            return (weightsMb * 120L / 100L) + 450L
        }
}

@Serializable
internal data class LocalModelRegistrySnapshot(
    val models: List<InstalledLocalModel> = emptyList(),
)

data class HfRepoSummary(
    val repoId: String,
    val author: String,
    val modelName: String,
    val downloads: Long,
    val likes: Int,
    val tags: List<String>,
    val gated: Boolean = false,
)

data class HfGgufFile(
    val repoId: String,
    val path: String,
    val fileName: String,
    val sizeBytes: Long,
    val quantization: String,
    val downloadUrl: String,
    val isSplitShard: Boolean = false,
) {
    val estimatedRamMb: Long
        get() {
            val mb = (sizeBytes / (1024L * 1024L)).coerceAtLeast(64L)
            return (mb * 120L / 100L) + 450L
        }
}

enum class DownloadStatus {
    DOWNLOADING,
    VERIFYING,
    DONE,
    ERROR,
    CANCELLED,
}

data class DownloadTaskState(
    val key: String,
    val repoId: String,
    val fileName: String,
    val displayName: String,
    val downloadedBytes: Long = 0L,
    val totalBytes: Long = 0L,
    val bytesPerSec: Long = 0L,
    val status: DownloadStatus = DownloadStatus.DOWNLOADING,
    val error: String? = null,
) {
    val progress: Float
        get() = if (totalBytes > 0L) (downloadedBytes.toDouble() / totalBytes.toDouble()).toFloat().coerceIn(0f, 1f) else 0f
}

data class LocalRuntimeStatus(
    val nativeReady: Boolean = false,
    val unavailableReason: String? = null,
    val vulkanAvailable: Boolean = false,
    val gpuDeviceName: String = "",
    val totalRamMb: Long = 0L,
    val availableRamMb: Long = 0L,
    val cpuCores: Int = Runtime.getRuntime().availableProcessors().coerceAtLeast(2),
    val loadedModelPath: String = "",
    val activeBackend: String = "",
    val stage: String = "",
    val busy: Boolean = false,
)

data class CuratedGgufModel(
    val id: String,
    val displayName: String,
    val repoId: String,
    val fileName: String,
    val sizeMb: Long,
    val minRamGb: Int,
    val quantization: String,
    val badge: String,
    val tagline: String,
    val thinkingCapable: Boolean = false,
) {
    val downloadUrl: String
        get() = "https://huggingface.co/$repoId/resolve/main/$fileName?download=true"
}

object CuratedLocalCatalog {
    val STARTER_MODELS: List<CuratedGgufModel> = listOf(
        CuratedGgufModel(
            id = "llama-3.2-1b-q4km",
            displayName = "Llama 3.2 1B Instruct",
            repoId = "bartowski/Llama-3.2-1B-Instruct-GGUF",
            fileName = "Llama-3.2-1B-Instruct-Q4_K_M.gguf",
            sizeMb = 808L,
            minRamGb = 4,
            quantization = "Q4_K_M",
            badge = "FAST",
            tagline = "Ultra-light 808 MB model — instant responses on any phone",
        ),
        CuratedGgufModel(
            id = "qwen2.5-1.5b-q4km",
            displayName = "Qwen 2.5 1.5B Instruct",
            repoId = "Qwen/Qwen2.5-1.5B-Instruct-GGUF",
            fileName = "qwen2.5-1.5b-instruct-q4_k_m.gguf",
            sizeMb = 1117L,
            minRamGb = 4,
            quantization = "Q4_K_M",
            badge = "RECOMMENDED",
            tagline = "Best all-round starter: strong Russian/English & tool calls",
        ),
        CuratedGgufModel(
            id = "deepseek-r1-1.5b-q4km",
            displayName = "DeepSeek-R1 Distill 1.5B",
            repoId = "bartowski/DeepSeek-R1-Distill-Qwen-1.5B-GGUF",
            fileName = "DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf",
            sizeMb = 1117L,
            minRamGb = 4,
            quantization = "Q4_K_M",
            badge = "REASONING",
            tagline = "On-device chain-of-thought reasoning (<think>) fully offline",
            thinkingCapable = true,
        ),
        CuratedGgufModel(
            id = "smollm2-1.7b-q4km",
            displayName = "SmolLM2 1.7B Instruct",
            repoId = "bartowski/SmolLM2-1.7B-Instruct-GGUF",
            fileName = "SmolLM2-1.7B-Instruct-Q4_K_M.gguf",
            sizeMb = 1056L,
            minRamGb = 4,
            quantization = "Q4_K_M",
            badge = "COMPACT",
            tagline = "Hugging Face SmolLM2 1.7B — crisp assistant for low RAM",
        ),
        CuratedGgufModel(
            id = "qwen2.5-coder-3b-q4km",
            displayName = "Qwen 2.5 Coder 3B",
            repoId = "Qwen/Qwen2.5-Coder-3B-Instruct-GGUF",
            fileName = "qwen2.5-coder-3b-instruct-q4_k_m.gguf",
            sizeMb = 2100L,
            minRamGb = 6,
            quantization = "Q4_K_M",
            badge = "CODE",
            tagline = "Dedicated offline coding specialist for Studio & Python/Kotlin",
        ),
        CuratedGgufModel(
            id = "qwen2.5-3b-q4km",
            displayName = "Qwen 2.5 3B Instruct",
            repoId = "Qwen/Qwen2.5-3B-Instruct-GGUF",
            fileName = "qwen2.5-3b-instruct-q4_k_m.gguf",
            sizeMb = 2100L,
            minRamGb = 6,
            quantization = "Q4_K_M",
            badge = "BALANCED",
            tagline = "High-quality multilingual assistant with 32K context support",
        ),
        CuratedGgufModel(
            id = "llama-3.2-3b-q4km",
            displayName = "Llama 3.2 3B Instruct",
            repoId = "bartowski/Llama-3.2-3B-Instruct-GGUF",
            fileName = "Llama-3.2-3B-Instruct-Q4_K_M.gguf",
            sizeMb = 2019L,
            minRamGb = 6,
            quantization = "Q4_K_M",
            badge = "META",
            tagline = "Meta Llama 3.2 3B optimized for mobile Vulkan + KleidiAI",
        ),
        CuratedGgufModel(
            id = "gemma-3-4b-q4km",
            displayName = "Gemma 3 4B Instruct",
            repoId = "bartowski/google_gemma-3-4b-it-GGUF",
            fileName = "google_gemma-3-4b-it-Q4_K_M.gguf",
            sizeMb = 2490L,
            minRamGb = 8,
            quantization = "Q4_K_M",
            badge = "PRO 8GB+",
            tagline = "Google Gemma 3 4B flagship mobile intelligence (8 GB+ RAM)",
        ),
    )
}
