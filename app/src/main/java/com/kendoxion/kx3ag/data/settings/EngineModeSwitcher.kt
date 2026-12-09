package com.kendoxion.kx3ag.data.settings

import com.kendoxion.kx3ag.net.Kx3GatewayClient

sealed interface ModeSwitchResult {
    data class Switched(val mode: EngineMode) : ModeSwitchResult
    data object NeedsBackendSetup : ModeSwitchResult
}

data class FallbackTarget(
    val provider: ProviderProfile,
    val modelId: String,
    val reasoningEffort: com.kendoxion.kx3ag.llm.models.ReasoningEffort? = null,
)

object EngineModeSwitcher {
    const val DEFAULT_GOD_MODE_MODEL = "kx3/auto"

    suspend fun switchTo(settings: SettingsRepository, target: EngineMode): ModeSwitchResult {
        val current = settings.current()
        return when (target) {
            EngineMode.GOD_MODE, EngineMode.HYBRID -> {
                if (!current.cloud.isConnected) return ModeSwitchResult.NeedsBackendSetup
                val currentByok = current.activeSelection?.providerId
                    ?.takeIf { it != CloudBackendSettings.MANAGED_PROVIDER_ID }
                    ?: current.cloud.lastGrandMasterProviderId
                    ?: current.providers.firstOrNull { it.id != CloudBackendSettings.MANAGED_PROVIDER_ID }?.id
                settings.updateCloud {
                    it.copy(
                        mode = target,
                        enabled = true,
                        lastGrandMasterProviderId = currentByok,
                    )
                }
                settings.upsertProvider(
                    Kx3GatewayClient.managedProvider(current.cloud.normalizedBaseUrl, current.cloud.accessToken),
                )
                // In God Mode always select managed cloud model; in Hybrid keep user's chosen model if it exists, or default to cloud.
                val hasActiveLocal = target == EngineMode.HYBRID &&
                    current.activeSelection != null &&
                    current.provider(current.activeSelection.providerId) != null
                if (!hasActiveLocal) {
                    val targetSelection = current.rememberedIn(CloudBackendSettings.MANAGED_PROVIDER_ID)
                        ?: ModelSelection(CloudBackendSettings.MANAGED_PROVIDER_ID, DEFAULT_GOD_MODE_MODEL)
                    settings.setActiveSelection(targetSelection)
                }
                ModeSwitchResult.Switched(target)
            }

            EngineMode.GRANDMASTER -> {
                settings.updateCloud { it.copy(mode = EngineMode.GRANDMASTER, enabled = false) }
                val byokProvider = preferredByokProvider(current)?.id
                if (byokProvider != null) {
                    current.rememberedIn(byokProvider)?.let { settings.setActiveSelection(it) }
                }
                ModeSwitchResult.Switched(EngineMode.GRANDMASTER)
            }
        }
    }

    /**
     * In HYBRID mode with auto-fallback enabled:
     * - If the cloud gateway fails, fall back to the user's preferred local BYOK provider & remembered model.
     * - If a local BYOK provider fails and cloud is connected, fall back to the cloud gateway (`kx3/auto`).
     */
    fun resolveHybridFallback(current: AppSettings, failedProviderId: String): FallbackTarget? {
        if (!current.cloud.isHybridActive || !current.cloud.hybridAutoFallback) return null
        return if (failedProviderId == CloudBackendSettings.MANAGED_PROVIDER_ID) {
            val byok = preferredByokProvider(current) ?: return null
            val remembered = current.rememberedIn(byok.id) ?: return null
            FallbackTarget(byok, remembered.modelId, remembered.reasoningEffort)
        } else {
            val cloudProvider = current.provider(CloudBackendSettings.MANAGED_PROVIDER_ID)
                ?: Kx3GatewayClient.managedProvider(current.cloud.normalizedBaseUrl, current.cloud.accessToken)
            val remembered = current.rememberedIn(CloudBackendSettings.MANAGED_PROVIDER_ID)
            FallbackTarget(
                provider = cloudProvider,
                modelId = remembered?.modelId ?: DEFAULT_GOD_MODE_MODEL,
                reasoningEffort = remembered?.reasoningEffort,
            )
        }
    }

    private fun preferredByokProvider(current: AppSettings): ProviderProfile? {
        val last = current.cloud.lastGrandMasterProviderId
            ?.takeIf { it != CloudBackendSettings.MANAGED_PROVIDER_ID }
            ?.let(current::provider)
        if (last != null) return last
        return current.providers.firstOrNull { it.id != CloudBackendSettings.MANAGED_PROVIDER_ID }
    }
}
