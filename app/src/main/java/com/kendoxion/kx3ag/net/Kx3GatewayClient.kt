package com.kendoxion.kx3ag.net

import com.kendoxion.kx3ag.data.settings.ApiFormat
import com.kendoxion.kx3ag.data.settings.CloudBackendSettings
import com.kendoxion.kx3ag.data.settings.CustomSearch
import com.kendoxion.kx3ag.data.settings.HeaderEntry
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import com.kendoxion.kx3ag.data.settings.SearchMethod
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

@Serializable
data class GatewaySession(
    @SerialName("access_token") val accessToken: String,
    @SerialName("refresh_token") val refreshToken: String = "",
    @SerialName("expires_in") val expiresIn: Long = 86_400L,
    val user: GatewayUser = GatewayUser(),
)

@Serializable
data class GatewayUser(
    val id: String = "",
    val label: String = "",
    @SerialName("rpm_limit") val rpmLimit: Int = 60,
    @SerialName("daily_token_quota") val dailyTokenQuota: Long = 500_000L,
    @SerialName("daily_tokens_used") val dailyTokensUsed: Long = 0L,
)

@Serializable
data class GatewayConfig(
    val user: GatewayUser = GatewayUser(),
    @SerialName("recommended_model") val recommendedModel: String? = null,
)

@Serializable
data class CloudSyncSnapshot(
    val ciphertext: String,
    val checksum: String,
    val version: Int = 1,
    @SerialName("updated_at") val updatedAt: Long = 0L,
)

@Serializable
data class GatewayHealth(
    val status: String = "",
    val service: String = "",
    val version: String = "",
)

@Serializable
data class UpstreamModelHealth(
    val id: String,
    val provider: String,
    @SerialName("upstream_model") val upstreamModel: String = "",
    val tier: String = "",
    val configured: Boolean = false,
    val status: String = "unconfigured", // "ready" | "working" | "failed" | "unconfigured"
    @SerialName("http_status") val httpStatus: Int? = null,
    @SerialName("latency_ms") val latencyMs: Long? = null,
    val error: String? = null,
)

@Serializable
data class GatewayStatusReport(
    val online: Boolean = false,
    val service: String = "",
    val version: String = "",
    val timestamp: Long = 0L,
    val user: GatewayUser = GatewayUser(),
    val providers: Map<String, Boolean> = emptyMap(),
    val models: List<UpstreamModelHealth> = emptyList(),
)

@Serializable
data class GatewayProbeReport(
    @SerialName("probed_at") val probedAt: Long = 0L,
    @SerialName("duration_ms") val durationMs: Long = 0L,
    @SerialName("working_count") val workingCount: Int = 0,
    @SerialName("failed_count") val failedCount: Int = 0,
    val models: List<UpstreamModelHealth> = emptyList(),
)

class Kx3GatewayClient(private val http: HttpClientProvider) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    suspend fun exchangeAccessKey(baseUrl: String, accessKey: String): GatewaySession = withContext(Dispatchers.IO) {
        val cleanBase = normalizeUrl(baseUrl)
        val body = json.encodeToString(ExchangeRequest.serializer(), ExchangeRequest(accessKey.trim()))
        val request = Request.Builder()
            .url("$cleanBase/v1/auth/exchange")
            .post(body.toRequestBody(JSON_MEDIA_TYPE))
            .build()
        val text = executeJson(request)
        parse(GatewaySession.serializer(), text)
    }

    suspend fun refreshAccessToken(baseUrl: String, refreshToken: String): String = withContext(Dispatchers.IO) {
        val cleanBase = normalizeUrl(baseUrl)
        val body = json.encodeToString(RefreshRequest.serializer(), RefreshRequest(refreshToken.trim()))
        val request = Request.Builder()
            .url("$cleanBase/v1/auth/refresh")
            .post(body.toRequestBody(JSON_MEDIA_TYPE))
            .build()
        val text = executeJson(request)
        parse(RefreshResponse.serializer(), text).accessToken
    }

    suspend fun fetchConfig(baseUrl: String, token: String): GatewayConfig = withContext(Dispatchers.IO) {
        val cleanBase = normalizeUrl(baseUrl)
        val request = Request.Builder()
            .url("$cleanBase/v1/config")
            .header("Authorization", "Bearer ${token.trim()}")
            .get()
            .build()
        val text = executeJson(request)
        parse(GatewayConfig.serializer(), text)
    }

    suspend fun uploadSyncSnapshot(baseUrl: String, token: String, snapshot: CloudSyncSnapshot): Long = withContext(Dispatchers.IO) {
        val cleanBase = normalizeUrl(baseUrl)
        val body = json.encodeToString(CloudSyncSnapshot.serializer(), snapshot)
        val request = Request.Builder()
            .url("$cleanBase/v1/sync/snapshot")
            .header("Authorization", "Bearer ${token.trim()}")
            .put(body.toRequestBody(JSON_MEDIA_TYPE))
            .build()
        val text = executeJson(request)
        parse(SyncUploadResponse.serializer(), text).updatedAt
    }

    suspend fun downloadSyncSnapshot(baseUrl: String, token: String): CloudSyncSnapshot? = withContext(Dispatchers.IO) {
        val cleanBase = normalizeUrl(baseUrl)
        val request = Request.Builder()
            .url("$cleanBase/v1/sync/snapshot")
            .header("Authorization", "Bearer ${token.trim()}")
            .get()
            .build()
        val text = executeJson(request)
        parse(SyncDownloadResponse.serializer(), text).snapshot
    }

    suspend fun pingHealth(baseUrl: String): Pair<GatewayHealth, Long>? = withContext(Dispatchers.IO) {
        val cleanBase = runCatching { normalizeUrl(baseUrl) }.getOrNull() ?: return@withContext null
        val t0 = System.currentTimeMillis()
        runCatching {
            val request = Request.Builder().url("$cleanBase/health").get().build()
            val text = executeJson(request, timeoutSeconds = 8L)
            parse(GatewayHealth.serializer(), text) to (System.currentTimeMillis() - t0).coerceAtLeast(1L)
        }.getOrNull()
    }

    suspend fun fetchStatus(baseUrl: String, token: String): Pair<GatewayStatusReport, Long> = withContext(Dispatchers.IO) {
        val cleanBase = normalizeUrl(baseUrl)
        val t0 = System.currentTimeMillis()
        val request = Request.Builder()
            .url("$cleanBase/v1/status")
            .header("Authorization", "Bearer ${token.trim()}")
            .get()
            .build()
        val text = executeJson(request, timeoutSeconds = 12L)
        parse(GatewayStatusReport.serializer(), text) to (System.currentTimeMillis() - t0).coerceAtLeast(1L)
    }

    suspend fun probeUpstreamModels(baseUrl: String, token: String): GatewayProbeReport = withContext(Dispatchers.IO) {
        val cleanBase = normalizeUrl(baseUrl)
        val request = Request.Builder()
            .url("$cleanBase/v1/models/probe")
            .header("Authorization", "Bearer ${token.trim()}")
            .post("{}".toRequestBody(JSON_MEDIA_TYPE))
            .build()
        val text = executeJson(request, timeoutSeconds = 25L)
        parse(GatewayProbeReport.serializer(), text)
    }

    private fun executeJson(request: Request, timeoutSeconds: Long? = null): String {
        val client = if (timeoutSeconds != null) {
            http.current().newBuilder()
                .connectTimeout(timeoutSeconds.coerceAtMost(8L), TimeUnit.SECONDS)
                .readTimeout(timeoutSeconds, TimeUnit.SECONDS)
                .callTimeout(timeoutSeconds + 4L, TimeUnit.SECONDS)
                .build()
        } else {
            http.current()
        }
        client.newCall(request).execute().use { response ->
            val body = response.body.string()
            if (!response.isSuccessful) {
                throw IOException("Gateway HTTP ${response.code}: ${body.take(240)}")
            }
            return body
        }
    }

    private fun <T> parse(serializer: kotlinx.serialization.KSerializer<T>, raw: String): T = try {
        json.decodeFromString(serializer, raw)
    } catch (e: SerializationException) {
        throw IOException("Malformed gateway JSON response", e)
    }

    @Serializable
    private data class ExchangeRequest(@SerialName("access_key") val accessKey: String)

    @Serializable
    private data class RefreshRequest(@SerialName("refresh_token") val refreshToken: String)

    @Serializable
    private data class RefreshResponse(@SerialName("access_token") val accessToken: String)

    @Serializable
    private data class SyncUploadResponse(@SerialName("updated_at") val updatedAt: Long = 0L)

    @Serializable
    private data class SyncDownloadResponse(val snapshot: CloudSyncSnapshot? = null)

    companion object {
        private val JSON_MEDIA_TYPE = "application/json".toMediaType()

        fun normalizeUrl(raw: String): String {
            val trimmed = raw.trim().trimEnd('/')
            require(trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
                "Gateway URL must start with https:// or http://"
            }
            return trimmed
        }

        fun managedProvider(baseUrl: String, accessToken: String): ProviderProfile = ProviderProfile(
            id = CloudBackendSettings.MANAGED_PROVIDER_ID,
            name = CloudBackendSettings.MANAGED_PROVIDER_NAME,
            baseUrl = "${normalizeUrl(baseUrl)}/v1",
            apiKey = accessToken.trim(),
            format = ApiFormat.OPENAI,
        )

        fun managedSearch(baseUrl: String, accessToken: String): CustomSearch = CustomSearch(
            url = "${normalizeUrl(baseUrl)}/v1/search",
            method = SearchMethod.POST,
            apiKey = accessToken.trim(),
            headers = listOf(HeaderEntry("Authorization", "Bearer ${CustomSearch.KEY_PLACEHOLDER}")),
            body = """{"query": "${CustomSearch.QUERY_PLACEHOLDER}", "count": ${CustomSearch.COUNT_PLACEHOLDER}}""",
            resultsPath = "results",
            titleField = "title",
            linkField = "url",
            snippetFields = "snippet",
        )
    }
}
