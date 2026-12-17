package com.kendoxion.kx3ag.telegram

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.SecretCipher
import com.kendoxion.kx3ag.llm.ChatTurn
import com.kendoxion.kx3ag.llm.CompletionEvent
import com.kendoxion.kx3ag.net.HttpClientProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.io.IOException

@Serializable
data class TelegramBridgeConfig(
    val botToken: String = "",
    val allowedChatIds: String = "",
    val enabled: Boolean = false,
    val botUsername: String = "",
    val systemPrefix: String = "You are InvokerKX3 responding via Telegram remote bridge. Be crisp and helpful.",
) {
    fun parsedAllowedIds(): Set<Long> = allowedChatIds
        .split(Regex("[,\\s;]+"))
        .mapNotNull { it.trim().toLongOrNull() }
        .toSet()
}

data class TelegramUpdateMessage(
    val updateId: Long,
    val chatId: Long,
    val fromName: String,
    val text: String,
)

data class TelegramBridgeStatus(
    val running: Boolean = false,
    val botUsername: String = "",
    val lastError: String? = null,
    val messagesHandled: Int = 0,
    val recentLog: List<String> = emptyList(),
)

/**
 * Encrypted Telegram Bot configuration store + Telegram Bot API HTTP client.
 */
class TelegramBridgeManager(
    private val storeFile: File,
    private val cipher: SecretCipher?,
    private val httpClients: HttpClientProvider,
) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val _config = MutableStateFlow(load())
    val config: StateFlow<TelegramBridgeConfig> = _config.asStateFlow()

    private val _status = MutableStateFlow(TelegramBridgeStatus())
    val status: StateFlow<TelegramBridgeStatus> = _status.asStateFlow()

    private fun load(): TelegramBridgeConfig = runCatching {
        if (!storeFile.exists()) return TelegramBridgeConfig()
        val raw = storeFile.readText()
        val plain = cipher?.decrypt(raw) ?: raw
        json.decodeFromString(TelegramBridgeConfig.serializer(), plain)
    }.getOrDefault(TelegramBridgeConfig())

    fun updateConfig(transform: (TelegramBridgeConfig) -> TelegramBridgeConfig) {
        val next = transform(_config.value)
        _config.value = next
        runCatching {
            storeFile.parentFile?.mkdirs()
            val plain = json.encodeToString(TelegramBridgeConfig.serializer(), next)
            val encoded = cipher?.encrypt(plain) ?: plain
            val tmp = File(storeFile.parentFile, "${storeFile.name}.tmp")
            tmp.writeText(encoded)
            tmp.renameTo(storeFile)
        }
    }

    internal fun updateStatus(transform: (TelegramBridgeStatus) -> TelegramBridgeStatus) {
        _status.update(transform)
    }

    internal fun appendLog(line: String) {
        _status.update { st -> st.copy(recentLog = (st.recentLog + line).takeLast(30)) }
    }

    suspend fun getMe(token: String): String = withContext(Dispatchers.IO) {
        val clean = token.trim()
        require(clean.isNotEmpty()) { "Bot token is required" }
        val req = Request.Builder().url("https://api.telegram.org/bot$clean/getMe").get().build()
        httpClients.current().newCall(req).execute().use { resp ->
            val body = resp.body.string()
            if (!resp.isSuccessful) throw IOException("Telegram getMe HTTP ${resp.code}")
            val root = json.parseToJsonElement(body).jsonObject
            val result = root["result"]?.jsonObject ?: throw IOException("Invalid Telegram response")
            (result["username"] as? JsonPrimitive)?.contentOrNull ?: "bot"
        }
    }

    suspend fun pollUpdates(token: String, offset: Long): List<TelegramUpdateMessage> = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url("https://api.telegram.org/bot${token.trim()}/getUpdates?timeout=20&offset=$offset")
            .get()
            .build()
        httpClients.current().newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw IOException("Telegram getUpdates HTTP ${resp.code}")
            parseUpdates(resp.body.string())
        }
    }

    suspend fun sendTyping(token: String, chatId: Long) = withContext(Dispatchers.IO) {
        runCatching {
            val payload = buildJsonObject {
                put("chat_id", chatId)
                put("action", "typing")
            }.toString().toRequestBody(JSON_MEDIA)
            val req = Request.Builder().url("https://api.telegram.org/bot${token.trim()}/sendChatAction").post(payload).build()
            httpClients.current().newCall(req).execute().close()
        }
    }

    suspend fun sendMessage(token: String, chatId: Long, text: String) = withContext(Dispatchers.IO) {
        for (chunk in chunkMessage(text)) {
            val payload = buildJsonObject {
                put("chat_id", chatId)
                put("text", chunk)
            }.toString().toRequestBody(JSON_MEDIA)
            val req = Request.Builder().url("https://api.telegram.org/bot${token.trim()}/sendMessage").post(payload).build()
            httpClients.current().newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) throw IOException("Telegram sendMessage HTTP ${resp.code}")
            }
        }
    }

    internal fun parseUpdates(rawJson: String): List<TelegramUpdateMessage> {
        val root = json.parseToJsonElement(rawJson).jsonObject
        val arr = root["result"]?.jsonArray ?: return emptyList()
        return arr.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val updateId = (obj["update_id"] as? JsonPrimitive)?.longOrNull ?: return@mapNotNull null
            val msg = obj["message"] as? JsonObject ?: return@mapNotNull null
            val text = (msg["text"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val chat = msg["chat"] as? JsonObject ?: return@mapNotNull null
            val chatId = (chat["id"] as? JsonPrimitive)?.longOrNull ?: return@mapNotNull null
            val from = msg["from"] as? JsonObject
            val fromName = (from?.get("first_name") as? JsonPrimitive)?.contentOrNull
                ?: (from?.get("username") as? JsonPrimitive)?.contentOrNull
                ?: chatId.toString()
            TelegramUpdateMessage(updateId = updateId, chatId = chatId, fromName = fromName, text = text)
        }
    }

    companion object {
        private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
        private const val MAX_CHUNK = 3900

        fun chunkMessage(text: String): List<String> {
            val trimmed = text.trim().ifEmpty { "(empty reply)" }
            if (trimmed.length <= MAX_CHUNK) return listOf(trimmed)
            val out = mutableListOf<String>()
            var idx = 0
            while (idx < trimmed.length) {
                val end = (idx + MAX_CHUNK).coerceAtMost(trimmed.length)
                out += trimmed.substring(idx, end)
                idx = end
            }
            return out
        }
    }
}

/**
 * Foreground service polling your Telegram Bot and answering messages using InvokerKX3's active AI model.
 */
class TelegramBridgeService : Service() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var pollJob: Job? = null
    private val chatMemory = mutableMapOf<Long, MutableList<ChatTurn>>()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        val started = runCatching {
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            } else {
                0
            }
            ServiceCompat.startForeground(
                this,
                NOTIFICATION_ID,
                buildNotification("InvokerKX3 Telegram Bridge active"),
                type,
            )
        }.onFailure { err ->
            runCatching {
                (application as App).container.telegramBridge.updateStatus {
                    it.copy(running = false, lastError = err.message ?: "Foreground service blocked by OS")
                }
            }
        }.isSuccess
        if (!started) {
            stopSelf()
            return START_NOT_STICKY
        }
        startPolling()
        return START_STICKY
    }

    private fun startPolling() {
        if (pollJob?.isActive == true) return
        val container = (application as App).container
        val bridge = container.telegramBridge

        pollJob = serviceScope.launch {
            var offset = 0L
            bridge.updateStatus { it.copy(running = true, lastError = null) }
            bridge.appendLog("Telegram Bridge started")
            try {
                while (isActive) {
                    val cfg = bridge.config.value
                    val token = cfg.botToken.trim()
                    if (token.isEmpty()) {
                        bridge.updateStatus { it.copy(lastError = "Bot token missing") }
                        delay(4_000L)
                        continue
                    }
                    val allowed = cfg.parsedAllowedIds()
                    try {
                        val updates = bridge.pollUpdates(token, offset)
                        for (msg in updates) {
                            offset = maxOf(offset, msg.updateId + 1L)
                            if (allowed.isNotEmpty() && msg.chatId !in allowed) {
                                bridge.appendLog("Blocked unauthorized chat ${msg.chatId}")
                                continue
                            }
                            bridge.appendLog("← ${msg.fromName} (${msg.chatId}): ${msg.text.take(60)}")
                            bridge.sendTyping(token, msg.chatId)
                            val reply = generateReply(msg.chatId, msg.text, cfg.systemPrefix)
                            bridge.sendMessage(token, msg.chatId, reply)
                            bridge.updateStatus { it.copy(messagesHandled = it.messagesHandled + 1, lastError = null) }
                            bridge.appendLog("→ Sent ${reply.length} chars to ${msg.chatId}")
                        }
                    } catch (e: Exception) {
                        bridge.updateStatus { it.copy(lastError = e.message ?: e.javaClass.simpleName) }
                        bridge.appendLog("Poll error: ${e.message}")
                        delay(5_000L)
                    }
                }
            } finally {
                bridge.updateStatus { it.copy(running = false) }
                bridge.appendLog("Telegram Bridge stopped")
            }
        }
    }

    private suspend fun generateReply(chatId: Long, text: String, systemPrompt: String): String {
        val container = (application as App).container
        if (text.trim().equals("/clear", ignoreCase = true)) {
            chatMemory.remove(chatId)
            return "Cleared Telegram session history."
        }
        val settings = container.settings.current()
        val selection = settings.activeSelection
            ?: return "No active AI model configured in InvokerKX3. Select a Local GGUF or Cloud model in the app first."
        val provider = settings.provider(selection.providerId)
            ?: return "Active AI provider is unavailable."

        val history = chatMemory.getOrPut(chatId) { mutableListOf() }
        history.add(ChatTurn(ChatTurn.Role.USER, text))
        while (history.size > 16) history.removeAt(0)

        val turns = listOf(ChatTurn(ChatTurn.Role.SYSTEM, systemPrompt)) + history
        val replyBuilder = StringBuilder()
        return try {
            container.completions.stream(provider, selection.modelId, turns).collect { event ->
                if (event is CompletionEvent.ContentDelta) replyBuilder.append(event.text)
            }
            val answer = replyBuilder.toString().trim().ifEmpty { "(no response)" }
            history.add(ChatTurn(ChatTurn.Role.ASSISTANT, answer))
            answer
        } catch (e: Exception) {
            "InvokerKX3 error: ${e.message ?: e.javaClass.simpleName}"
        }
    }

    override fun onDestroy() {
        pollJob?.cancel()
        serviceScope.cancel()
        runCatching { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE) }
        runCatching { (application as App).container.telegramBridge.updateStatus { it.copy(running = false) } }
        super.onDestroy()
    }

    private fun buildNotification(text: String): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        nm?.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "Telegram Remote Bridge", NotificationManager.IMPORTANCE_LOW),
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("InvokerKX3 Telegram Bridge")
            .setContentText(text)
            .setOngoing(true)
            .setSilent(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "kx3_telegram_bridge"
        private const val NOTIFICATION_ID = 9104
        private const val ACTION_STOP = "com.kendoxion.kx3ag.telegram.STOP"

        fun start(context: Context) {
            runCatching {
                ContextCompat.startForegroundService(context, Intent(context, TelegramBridgeService::class.java))
            }.onFailure { err ->
                runCatching {
                    (context.applicationContext as? App)?.container?.telegramBridge?.updateStatus {
                        it.copy(running = false, lastError = err.message ?: "Could not start foreground service")
                    }
                }
            }
        }

        fun stop(context: Context) {
            runCatching {
                context.stopService(Intent(context, TelegramBridgeService::class.java))
            }
        }
    }
}
