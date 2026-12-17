package com.kendoxion.kx3ag.llm

import com.kendoxion.kx3ag.data.settings.ApiFormat
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import com.kendoxion.kx3ag.llm.auth.ProviderAuthorizer
import com.kendoxion.kx3ag.llm.models.ModelInfo
import com.kendoxion.kx3ag.llm.models.ModelInfoParser
import com.kendoxion.kx3ag.local.LocalModelStore
import com.kendoxion.kx3ag.net.HttpClientProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import java.io.IOException

class ModelCatalogClient(
    private val httpClients: HttpClientProvider,
    private val authorizer: ProviderAuthorizer = ProviderAuthorizer.None,
    private val localModels: LocalModelStore? = null,
) {
    private val json = Json { ignoreUnknownKeys = true }

    suspend fun listModels(provider: ProviderProfile): List<String> = listModelInfo(provider).map { it.id }

    suspend fun listModelInfo(provider: ProviderProfile, withDetails: Boolean = false): List<ModelInfo> = withContext(Dispatchers.IO) {
        if (provider.isLocalGguf) return@withContext localModels?.installedModelInfo().orEmpty()
        if (provider.format == ApiFormat.PERPLEXITY) return@withContext PERPLEXITY_MODELS
        val authorized = authorizer.authorize(provider)
        val endpoint = ProviderEndpoint(authorized)
        val url = endpoint.url(MODELS_PATH).newBuilder().apply {
            when (provider.format) {
                ApiFormat.OPENAI, ApiFormat.PERPLEXITY, ApiFormat.ELEVENLABS, ApiFormat.DEEPSEEK -> Unit
                ApiFormat.OPENAI_RESPONSES -> if (authorized.chatGptAuth != null) addQueryParameter("client_version", CODEX_CLIENT_VERSION)
                ApiFormat.ANTHROPIC -> addQueryParameter("limit", PAGE_SIZE)
                ApiFormat.GEMINI -> addQueryParameter("pageSize", PAGE_SIZE)
            }
        }.build()
        val request = endpoint.authorizedRequest(url).get().build()
        try {
            httpClients.current().newCall(request).execute().use { response ->
                val body = response.body.string()
                if (!response.isSuccessful) {
                    throw ProviderException.Http(response.code, "HTTP ${response.code}: ${body.take(ERROR_PREVIEW_CHARS)}")
                }
                ModelInfoParser.parseList(json.parseToJsonElement(body), withDetails)
            }
        } catch (e: IOException) {
            throw ProviderException.Network(e)
        } catch (e: SerializationException) {
            throw ProviderException.MalformedResponse(UNKNOWN_FORMAT)
        } catch (e: IllegalArgumentException) {
            throw ProviderException.MalformedResponse(UNKNOWN_FORMAT)
        }
    }

    private companion object {
        const val MODELS_PATH = "models"
        const val CODEX_CLIENT_VERSION = "0.171.0"
        const val PAGE_SIZE = "1000"
        const val ERROR_PREVIEW_CHARS = 300
        const val UNKNOWN_FORMAT = "Server returned the model list in an unknown format"
        val PERPLEXITY_MODELS = listOf(
            ModelInfo(
                id = "sonar",
                name = "Perplexity Sonar",
                contextLength = 128_000,
                vision = true,
                reasoning = false,
            ),
            ModelInfo(
                id = "sonar-pro",
                name = "Perplexity Sonar Pro",
                contextLength = 200_000,
                vision = true,
                reasoning = false,
            ),
            ModelInfo(
                id = "sonar-reasoning-pro",
                name = "Perplexity Sonar Reasoning Pro",
                contextLength = 128_000,
                vision = true,
                reasoning = true,
            ),
            ModelInfo(
                id = "sonar-deep-research",
                name = "Perplexity Sonar Deep Research",
                contextLength = 128_000,
                vision = false,
                reasoning = true,
            ),
        )
    }
}
