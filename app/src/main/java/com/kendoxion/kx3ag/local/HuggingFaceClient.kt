package com.kendoxion.kx3ag.local

import com.kendoxion.kx3ag.net.HttpClientProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import java.io.IOException

/**
 * Live Hugging Face Hub client for searching GGUF repositories, inspecting available
 * `.gguf` quantization files inside any repository, and building direct download URLs.
 */
class HuggingFaceClient(
    private val httpClients: HttpClientProvider,
) {
    private val json = Json { ignoreUnknownKeys = true }

    suspend fun searchGgufRepos(
        query: String,
        limit: Int = 25,
        token: String = "",
    ): List<HfRepoSummary> = withContext(Dispatchers.IO) {
        val cleaned = query.trim()
        // If user pasted a direct Hugging Face URL or owner/repo, resolve that repo directly too!
        val directRepo = normalizeRepoInput(cleaned)
        if (directRepo != null) {
            val single = fetchSingleRepo(directRepo, token)
            if (single != null) return@withContext listOf(single)
        }

        val url = "$API_BASE/models".toHttpUrl().newBuilder()
            .addQueryParameter("filter", "gguf")
            .addQueryParameter("sort", "downloads")
            .addQueryParameter("direction", "-1")
            .addQueryParameter("limit", limit.coerceIn(1, 50).toString())
            .apply {
                if (cleaned.isNotBlank()) addQueryParameter("search", cleaned)
            }
            .build()

        val request = buildRequest(url.toString(), token)
        httpClients.current().newCall(request).execute().use { response ->
            val body = response.body.string()
            if (!response.isSuccessful) {
                throw IOException("Hugging Face search failed: HTTP ${response.code}")
            }
            parseSearchResponse(body)
        }
    }

    suspend fun listGgufFiles(
        repoId: String,
        token: String = "",
    ): List<HfGgufFile> = withContext(Dispatchers.IO) {
        val safeRepo = normalizeRepoInput(repoId) ?: repoId.trim().trim('/')
        val url = "$API_BASE/models/$safeRepo/tree/main?recursive=1"
        val request = buildRequest(url, token)
        httpClients.current().newCall(request).execute().use { response ->
            val body = response.body.string()
            if (response.code == 401 || response.code == 403) {
                throw IOException("This Hugging Face repo is gated or private. Add a Hugging Face token in Local AI settings.")
            }
            if (!response.isSuccessful) {
                throw IOException("Could not list GGUF files in $safeRepo (HTTP ${response.code})")
            }
            parseTreeResponse(safeRepo, body)
        }
    }

    private fun fetchSingleRepo(repoId: String, token: String): HfRepoSummary? {
        val request = buildRequest("$API_BASE/models/$repoId", token)
        return runCatching {
            httpClients.current().newCall(request).execute().use { response ->
                if (!response.isSuccessful) return@use null
                parseRepoObject(json.parseToJsonElement(response.body.string()).jsonObject)
            }
        }.getOrNull()
    }

    private fun buildRequest(url: String, token: String): Request = Request.Builder()
        .url(url)
        .header("Accept", "application/json")
        .apply {
            val cleanTok = token.trim()
            if (cleanTok.isNotEmpty()) header("Authorization", "Bearer $cleanTok")
        }
        .get()
        .build()

    internal fun parseSearchResponse(rawJson: String): List<HfRepoSummary> {
        val arr = json.parseToJsonElement(rawJson).jsonArray
        return arr.mapNotNull { el ->
            (el as? JsonObject)?.let(::parseRepoObject)
        }
    }

    private fun parseRepoObject(obj: JsonObject): HfRepoSummary? {
        val id = (obj["id"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.contains('/') } ?: return null
        val parts = id.split('/', limit = 2)
        val downloads = (obj["downloads"] as? JsonPrimitive)?.longOrNull ?: 0L
        val likes = (obj["likes"] as? JsonPrimitive)?.intOrNull ?: 0
        val tags = (obj["tags"] as? JsonArray)
            ?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
            .orEmpty()
        val gatedElem = obj["gated"]
        val gated = when (gatedElem) {
            is JsonPrimitive -> gatedElem.booleanOrNull == true || (gatedElem.isString && gatedElem.content != "false")
            else -> false
        }
        return HfRepoSummary(
            repoId = id,
            author = parts[0],
            modelName = parts[1],
            downloads = downloads,
            likes = likes,
            tags = tags,
            gated = gated,
        )
    }

    internal fun parseTreeResponse(repoId: String, rawJson: String): List<HfGgufFile> {
        val arr = json.parseToJsonElement(rawJson).jsonArray
        val files = arr.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val type = (obj["type"] as? JsonPrimitive)?.contentOrNull
            if (type != null && type != "file") return@mapNotNull null
            val path = (obj["path"] as? JsonPrimitive)?.contentOrNull ?: return@mapNotNull null
            if (!path.lowercase().endsWith(".gguf")) return@mapNotNull null
            // Skip vision mmproj projectors from text chat model list
            val fileName = path.substringAfterLast('/')
            if (fileName.lowercase().contains("mmproj")) return@mapNotNull null

            val lfsSize = (obj["lfs"] as? JsonObject)?.get("size")?.let { (it as? JsonPrimitive)?.longOrNull }
            val size = lfsSize ?: (obj["size"] as? JsonPrimitive)?.longOrNull ?: 0L
            val quant = GgufHeaderReader.inferQuantFromFileName(fileName)
            val isSplit = SPLIT_SHARD_REGEX.containsMatchIn(fileName)
            val encodedPath = path.split('/').joinToString("/") { segment ->
                java.net.URLEncoder.encode(segment, "UTF-8").replace("+", "%20")
            }
            HfGgufFile(
                repoId = repoId,
                path = path,
                fileName = fileName,
                sizeBytes = size,
                quantization = quant,
                downloadUrl = "https://huggingface.co/$repoId/resolve/main/$encodedPath?download=true",
                isSplitShard = isSplit,
            )
        }
        return files.sortedWith(
            compareBy<HfGgufFile> { it.isSplitShard }
                .thenBy { quantRank(it.quantization) }
                .thenBy { it.sizeBytes },
        )
    }

    companion object {
        private const val API_BASE = "https://huggingface.co/api"
        private val SPLIT_SHARD_REGEX = Regex("""-\d{5}-of-\d{5}\.gguf$""", RegexOption.IGNORE_CASE)
        private val HF_URL_REGEX = Regex("""^https?://(?:www\.)?huggingface\.co/([A-Za-z0-9._-]+/[A-Za-z0-9._-]+)""", RegexOption.IGNORE_CASE)
        private val DIRECT_REPO_REGEX = Regex("""^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$""")

        fun normalizeRepoInput(input: String): String? {
            val trimmed = input.trim().trimEnd('/')
            HF_URL_REGEX.find(trimmed)?.let { return it.groupValues[1] }
            if (DIRECT_REPO_REGEX.matches(trimmed)) return trimmed
            return null
        }

        private fun quantRank(quant: String): Int = when (quant.uppercase()) {
            "Q4_K_M" -> 0
            "Q4_K_S" -> 1
            "IQ4_XS", "IQ4_NL" -> 2
            "Q5_K_M" -> 3
            "Q5_K_S" -> 4
            "Q6_K" -> 5
            "Q8_0" -> 6
            "Q3_K_M" -> 7
            "Q3_K_S" -> 8
            "Q2_K" -> 9
            else -> 10
        }
    }
}
