package com.kendoxion.kx3ag.skills

import com.kendoxion.kx3ag.llm.ProviderException
import com.kendoxion.kx3ag.llm.wire.int
import com.kendoxion.kx3ag.llm.wire.text
import com.kendoxion.kx3ag.llm.wire.wireJson
import com.kendoxion.kx3ag.net.HttpClientProvider
import com.kendoxion.kx3ag.net.executeCancellable
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import java.io.IOException

data class SkillHit(val source: String, val skillId: String, val name: String, val installs: Int)

class SkillSearchClient(private val httpClients: HttpClientProvider) {
    suspend fun search(query: String): List<SkillHit> = withContext(Dispatchers.IO) {
        val url = SEARCH_URL.toHttpUrl().newBuilder().addQueryParameter("q", query.trim()).addQueryParameter("limit", RESULT_LIMIT).build()
        try {
            httpClients.current().newCall(Request.Builder().url(url).build()).executeCancellable { response ->
                if (!response.isSuccessful) throw ProviderException.Http(response.code, "HTTP ${response.code}")
                hitsOf(wireJson.parseToJsonElement(response.body.string()).jsonObject)
            }
        } catch (e: IOException) {
            throw ProviderException.Network(e)
        } catch (e: SerializationException) {
            throw ProviderException.MalformedResponse("Unexpected search response")
        } catch (e: IllegalArgumentException) {
            throw ProviderException.MalformedResponse("Unexpected search response")
        }
    }

    private fun hitsOf(root: JsonObject): List<SkillHit> = (root["skills"] as? JsonArray).orEmpty().mapNotNull { element ->
        val entry = element as? JsonObject ?: return@mapNotNull null
        val source = entry.text("source") ?: return@mapNotNull null
        val skillId = entry.text("skillId") ?: return@mapNotNull null
        SkillHit(source, skillId, entry.text("name") ?: skillId, entry.int("installs") ?: 0)
    }

    private companion object {
        const val SEARCH_URL = "https://skills.sh/api/search"
        const val RESULT_LIMIT = "20"
    }
}
