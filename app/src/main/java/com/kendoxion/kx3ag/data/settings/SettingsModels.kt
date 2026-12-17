package com.kendoxion.kx3ag.data.settings

import com.kendoxion.kx3ag.llm.models.ReasoningEffort
import kotlinx.serialization.Serializable

@Serializable
data class ProviderProfile(
    val id: String,
    val name: String,
    val baseUrl: String,
    val apiKey: String = "",
    val extraHeaders: List<HeaderEntry> = emptyList(),
    val format: ApiFormat = ApiFormat.OPENAI,
    val chatGptAuth: ChatGptAuth? = null,
    val extraApiKeys: List<String> = emptyList(),
    val customHeaders: Map<String, String> = emptyMap(),
) {
    fun allApiKeys(): List<String> = (listOf(apiKey) + extraApiKeys)
        .map(String::trim)
        .filter(String::isNotEmpty)
        .distinct()
        .take(MAX_API_KEYS)

    fun withActiveKey(key: String): ProviderProfile = copy(apiKey = key)

    fun mergedHeaders(): List<HeaderEntry> {
        val fromList = extraHeaders.filter { it.name.isNotBlank() }
        val existingNames = fromList.map { it.name.trim().lowercase() }.toSet()
        val fromMap = customHeaders.entries
            .filter { it.key.isNotBlank() && it.key.trim().lowercase() !in existingNames }
            .map { HeaderEntry(it.key.trim(), it.value) }
        return fromList + fromMap
    }

    val isLocalGguf: Boolean
        get() = id == LOCAL_PROVIDER_ID || baseUrl.startsWith("local://", ignoreCase = true)

    companion object {
        const val MAX_API_KEYS = 10
        const val LOCAL_PROVIDER_ID = "kx3-local-gguf"
        const val LOCAL_BASE_URL = "local://gguf"

        fun localDefault(name: String = "Local AI (GGUF)"): ProviderProfile = ProviderProfile(
            id = LOCAL_PROVIDER_ID,
            name = name,
            baseUrl = LOCAL_BASE_URL,
            apiKey = "",
            format = ApiFormat.OPENAI,
        )
    }
}

@Serializable
data class HeaderEntry(val name: String, val value: String)

@Serializable
data class NetworkSettings(
    val dohEnabled: Boolean = false,
    val dohUrl: String = "",
    val secretRedactionEnabled: Boolean = true,
)

data class ModelSelection(val providerId: String, val modelId: String, val reasoningEffort: ReasoningEffort? = null)

@Serializable
data class RememberedModel(val modelId: String, val reasoningEffort: String? = null) {
    fun selectionIn(providerId: String): ModelSelection =
        ModelSelection(providerId, modelId, reasoningEffort?.let(ReasoningEffort::fromWire))

    companion object {
        fun of(selection: ModelSelection) = RememberedModel(selection.modelId, selection.reasoningEffort?.wireName)
    }
}

@Serializable
data class FallbackModelEntry(
    val providerId: String,
    val modelId: String,
    val reasoningEffort: String? = null,
) {
    fun toSelection(): ModelSelection = ModelSelection(providerId, modelId, reasoningEffort?.let(ReasoningEffort::fromWire))

    companion object {
        fun of(selection: ModelSelection) = FallbackModelEntry(selection.providerId, selection.modelId, selection.reasoningEffort?.wireName)
    }
}

data class AppSettings(
    val providers: List<ProviderProfile>,
    val activeSelection: ModelSelection?,
    val rememberedModels: Map<String, RememberedModel> = emptyMap(),
    val agents: AgentSettings,
    val network: NetworkSettings,
    val tools: ToolSettings,
    val chat: ChatSettings,
    val voice: VoiceSettings,
    val ui: InterfaceSettings,
    val notifications: NotificationSettings = NotificationSettings(),
    val assistant: AssistantSettings = AssistantSettings(),
    val mode: ModeSettings = ModeSettings(),
    val cloud: CloudBackendSettings = CloudBackendSettings(),
    val profile: ProfileProgress = ProfileProgress(),
    val fallbackChain: List<ModelSelection> = emptyList(),
) {
    fun provider(id: String?): ProviderProfile? = providers.firstOrNull { it.id == id }

    fun rememberedIn(providerId: String?): ModelSelection? = rememberedModels[providerId]?.selectionIn(providerId.orEmpty())

    fun agent(id: String?): AgentProfile = agents.resolve(id)
}
