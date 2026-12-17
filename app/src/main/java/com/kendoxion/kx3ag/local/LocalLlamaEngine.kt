package com.kendoxion.kx3ag.local

import android.app.ActivityManager
import android.content.Context
import com.kendoxion.kx3ag.llm.ChatTurn
import com.kendoxion.kx3ag.llm.CompletionEvent
import com.kendoxion.kx3ag.llm.CompletionOptions
import com.kendoxion.kx3ag.llm.ProviderException
import com.kendoxion.kx3ag.llm.TokenUsage
import com.kendoxion.kx3ag.llm.ToolSpec
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors

/**
 * High-level on-device `llama.cpp` inference engine bridging [LocalLlamaNative] and [LocalModelStore]
 * into InvokerKX3's standard streaming [CompletionEvent] pipeline.
 */
class LocalLlamaEngine(
    private val context: Context,
    private val store: LocalModelStore,
) {
    private val nativeDispatcher = Executors.newSingleThreadExecutor { r ->
        Thread(r, "kx3-llama-native").apply { isDaemon = true }
    }.asCoroutineDispatcher()

    private val json = Json { ignoreUnknownKeys = true }

    private val _runtime = MutableStateFlow(readMemorySnapshot())
    val runtime: StateFlow<LocalRuntimeStatus> = _runtime.asStateFlow()

    suspend fun probeHardware(): LocalRuntimeStatus = withContext(nativeDispatcher) {
        val loaded = LocalLlamaNative.ensureLoaded(context)
        val gpuName = if (loaded) LocalLlamaNative.probeGpuName(context) else ""
        val cachedPath = if (loaded) runCatching { LocalLlamaNative.nativeCachedModelPath() }.getOrDefault("") else ""
        val mem = readMemorySnapshot()
        val status = mem.copy(
            nativeReady = loaded,
            unavailableReason = LocalLlamaNative.unavailableReason(),
            vulkanAvailable = loaded && LocalLlamaNative.vulkanBackendLoaded && gpuName.isNotBlank(),
            gpuDeviceName = gpuName,
            loadedModelPath = cachedPath,
        )
        _runtime.value = status
        status
    }

    suspend fun preloadModel(modelId: String) = withContext(nativeDispatcher) {
        val model = store.findById(modelId)
            ?: throw IllegalStateException("Local model not found: $modelId")
        ensureNativeReady()
        val settings = store.engineSettings.value
        val useGpu = settings.accelerationMode == LocalAccelerationMode.AUTO_VULKAN
        val handle = LocalLlamaNative.nativeCreateRequest()
        _runtime.update { it.copy(busy = true, stage = "Loading ${model.displayName}...") }
        try {
            LocalLlamaNative.nativeLoadModel(handle, model.filePath.toByteArray(Charsets.UTF_8), useGpu)
            val cached = runCatching { LocalLlamaNative.nativeCachedModelPath() }.getOrDefault(model.filePath)
            _runtime.update {
                it.copy(
                    loadedModelPath = cached,
                    activeBackend = if (useGpu && it.vulkanAvailable) "Vulkan GPU" else "KleidiAI CPU",
                    stage = "",
                    busy = false,
                )
            }
        } finally {
            LocalLlamaNative.nativeDestroyRequest(handle)
            _runtime.update { it.copy(busy = false, stage = "") }
        }
    }

    suspend fun unloadModel() = withContext(nativeDispatcher) {
        if (LocalLlamaNative.isAvailable()) {
            runCatching { LocalLlamaNative.nativeUnloadModel() }
        }
        val mem = readMemorySnapshot()
        _runtime.update {
            it.copy(
                loadedModelPath = "",
                activeBackend = "",
                stage = "",
                busy = false,
                availableRamMb = mem.availableRamMb,
            )
        }
    }

    fun stream(
        modelId: String,
        turns: List<ChatTurn>,
        tools: List<ToolSpec> = emptyList(),
        options: CompletionOptions = CompletionOptions(),
    ): Flow<CompletionEvent> = callbackFlow {
        val model = store.findById(modelId)
            ?: store.models.value.firstOrNull()
            ?: throw ProviderException.MalformedResponse("No local GGUF model installed. Download one from Hugging Face in Local AI settings.")

        val modelFile = File(model.filePath)
        if (!modelFile.exists()) {
            throw ProviderException.MalformedResponse("Local model file is missing: ${model.fileName}")
        }

        var handle = 0L
        val job = launch(nativeDispatcher) {
            try {
                ensureNativeReady()
                val settings = store.engineSettings.value
                val requestGpu = settings.accelerationMode == LocalAccelerationMode.AUTO_VULKAN
                val cores = Runtime.getRuntime().availableProcessors().coerceAtLeast(2)
                val genThreads = if (settings.threads > 0) settings.threads.coerceIn(1, cores) else (cores / 2).coerceIn(2, 6)
                val promptThreads = if (settings.threads > 0) settings.threads.coerceIn(1, cores) else (cores - 1).coerceIn(2, 8)
                val sessionKey = "${model.id}:${turns.firstOrNull()?.content?.hashCode() ?: 0}"

                val payloadJson = buildRequestPayload(
                    turns = turns,
                    tools = tools,
                    temperature = settings.clampedTemperature,
                    topP = settings.clampedTopP,
                    enableThinking = settings.enableThinking && options.reasoningEffort != com.kendoxion.kx3ag.llm.models.ReasoningEffort.NONE,
                )

                handle = LocalLlamaNative.nativeCreateRequest()
                _runtime.update { it.copy(busy = true, stage = "Starting local inference...") }

                val callback = LocalStreamCallback { bytes ->
                    if (isClosedForSend) return@LocalStreamCallback false
                    val text = bytes.toString(Charsets.UTF_8)
                    val ev = runCatching { json.parseToJsonElement(text).jsonObject }.getOrNull() ?: return@LocalStreamCallback true
                    (ev["status"] as? JsonPrimitive)?.contentOrNull?.let { stage ->
                        _runtime.update { it.copy(stage = stage) }
                    }
                    (ev["thinking"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() }?.let { thinking ->
                        trySend(CompletionEvent.ReasoningDelta(thinking))
                    }
                    (ev["text"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() }?.let { delta ->
                        trySend(CompletionEvent.ContentDelta(delta))
                    }
                    true
                }

                val summaryBytes = LocalLlamaNative.nativeGenerateChat(
                    handle = handle,
                    path = modelFile.absolutePath.toByteArray(Charsets.UTF_8),
                    requestJson = payloadJson.toByteArray(Charsets.UTF_8),
                    contextSize = settings.clampedContext,
                    maxOutputTokens = settings.clampedMaxOutput,
                    threads = genThreads,
                    promptThreads = promptThreads,
                    requestGpu = requestGpu,
                    sessionKey = sessionKey.toByteArray(Charsets.UTF_8),
                    callback = callback,
                )

                val summaryObj = runCatching {
                    json.parseToJsonElement(summaryBytes.toString(Charsets.UTF_8)).jsonObject
                }.getOrNull()

                val backendUsed = (summaryObj?.get("backend") as? JsonPrimitive)?.contentOrNull.orEmpty()
                val cachedPath = runCatching { LocalLlamaNative.nativeCachedModelPath() }.getOrDefault(modelFile.absolutePath)
                val mem = readMemorySnapshot()
                _runtime.update {
                    it.copy(
                        loadedModelPath = cachedPath,
                        activeBackend = backendUsed,
                        availableRamMb = mem.availableRamMb,
                        stage = "",
                        busy = false,
                    )
                }

                // Emit any structured tool calls validated by llama-common grammar parser
                val calls = (summaryObj?.get("calls") as? JsonArray).orEmpty()
                calls.forEachIndexed { index, element ->
                    val callObj = element as? JsonObject ?: return@forEachIndexed
                    val name = (callObj["name"] as? JsonPrimitive)?.contentOrNull ?: return@forEachIndexed
                    val callId = (callObj["id"] as? JsonPrimitive)?.contentOrNull?.ifBlank { null }
                        ?: "local_call_${UUID.randomUUID().toString().take(8)}"
                    val args = callObj["arguments"]?.toString() ?: "{}"
                    trySend(CompletionEvent.ToolCallDelta(index = index, id = callId, name = name, arguments = args))
                }

                val inputTokens = (summaryObj?.get("input_tokens") as? JsonPrimitive)?.intOrNull ?: 0
                val outputTokens = (summaryObj?.get("output_tokens") as? JsonPrimitive)?.intOrNull ?: 0
                if (inputTokens > 0 || outputTokens > 0) {
                    trySend(CompletionEvent.Usage(TokenUsage(promptTokens = inputTokens, completionTokens = outputTokens)))
                }
                val finishReason = if (calls.isNotEmpty()) "tool_calls" else "stop"
                trySend(CompletionEvent.Finished(finishReason))
                close()
            } catch (c: CancellationException) {
                if (handle != 0L) runCatching { LocalLlamaNative.nativeCancelRequest(handle) }
                close(c)
            } catch (e: Exception) {
                _runtime.update { it.copy(busy = false, stage = "") }
                close(ProviderException.MalformedResponse(e.message ?: "Local inference failed"))
            } finally {
                if (handle != 0L) {
                    val toFree = handle
                    handle = 0L
                    runCatching { LocalLlamaNative.nativeDestroyRequest(toFree) }
                }
                _runtime.update { it.copy(busy = false, stage = "") }
            }
        }

        awaitClose {
            if (handle != 0L) runCatching { LocalLlamaNative.nativeCancelRequest(handle) }
            job.cancel()
        }
    }

    private fun ensureNativeReady() {
        if (!LocalLlamaNative.ensureLoaded(context)) {
            throw IllegalStateException(
                LocalLlamaNative.unavailableReason()
                    ?: "Native llama.cpp engine is unavailable on this device architecture.",
            )
        }
    }

    private fun readMemorySnapshot(): LocalRuntimeStatus {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val info = ActivityManager.MemoryInfo()
        if (am != null) am.getMemoryInfo(info)
        return LocalRuntimeStatus(
            nativeReady = LocalLlamaNative.isAvailable(),
            unavailableReason = LocalLlamaNative.unavailableReason(),
            vulkanAvailable = LocalLlamaNative.vulkanBackendLoaded,
            totalRamMb = info.totalMem / (1024L * 1024L),
            availableRamMb = info.availMem / (1024L * 1024L),
            cpuCores = Runtime.getRuntime().availableProcessors().coerceAtLeast(2),
        )
    }

    companion object {
        /**
         * Builds the OpenAI-compatible JSON payload consumed by `kx3_local_jni.cpp`'s
         * `common_chat_msgs_parse_oaicompat` and `common_chat_tools_parse_oaicompat`.
         */
        internal fun buildRequestPayload(
            turns: List<ChatTurn>,
            tools: List<ToolSpec>,
            temperature: Float,
            topP: Float,
            enableThinking: Boolean,
        ): String {
            val payload = buildJsonObject {
                put("temperature", temperature)
                put("top_p", topP)
                put("enable_thinking", enableThinking)
                put(
                    "messages",
                    buildJsonArray {
                        for (turn in turns) {
                            when (turn.role) {
                                ChatTurn.Role.SYSTEM -> add(
                                    buildJsonObject {
                                        put("role", "system")
                                        put("content", turn.content)
                                    },
                                )
                                ChatTurn.Role.USER -> add(
                                    buildJsonObject {
                                        put("role", "user")
                                        put("content", turn.content.ifBlank { " " })
                                    },
                                )
                                ChatTurn.Role.ASSISTANT -> add(
                                    buildJsonObject {
                                        put("role", "assistant")
                                        put("content", turn.content)
                                        if (turn.toolCalls.isNotEmpty()) {
                                            put(
                                                "tool_calls",
                                                buildJsonArray {
                                                    for (call in turn.toolCalls) {
                                                        add(
                                                            buildJsonObject {
                                                                put("id", call.id)
                                                                put("type", "function")
                                                                put(
                                                                    "function",
                                                                    buildJsonObject {
                                                                        put("name", call.name)
                                                                        put("arguments", call.arguments)
                                                                    },
                                                                )
                                                            },
                                                        )
                                                    }
                                                },
                                            )
                                        }
                                    },
                                )
                                ChatTurn.Role.TOOL -> add(
                                    buildJsonObject {
                                        put("role", "tool")
                                        turn.toolCallId?.let { put("tool_call_id", it) }
                                        put("content", turn.content)
                                    },
                                )
                            }
                        }
                    },
                )
                put(
                    "tools",
                    buildJsonArray {
                        // Limit tools on smaller on-device models to keep prompt budget tight
                        for (tool in tools.take(16)) {
                            add(
                                buildJsonObject {
                                    put("type", "function")
                                    put(
                                        "function",
                                        buildJsonObject {
                                            put("name", tool.name)
                                            put("description", tool.description.take(220))
                                            put("parameters", tool.parameters)
                                        },
                                    )
                                },
                            )
                        }
                    },
                )
            }
            return payload.toString()
        }
    }
}
