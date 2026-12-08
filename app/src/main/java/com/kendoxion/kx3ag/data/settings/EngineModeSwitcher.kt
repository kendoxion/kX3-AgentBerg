package com.kendoxion.kx3ag.data.settings

import com.kendoxion.kx3ag.net.Kx3GatewayClient

sealed interface ModeSwitchResult {
    data class Switched(val mode: EngineMode) : ModeSwitchResult
    data object NeedsBackendSetup : ModeSwitchResult
}

object EngineModeSwitcher {
    const val DEFAULT_GOD_MODE_MODEL = "kx3/auto"

    suspend fun switchTo(settings: SettingsRepository, target: EngineMode): ModeSwitchResult {
        val current = settings.current()
        return when (target) {
            EngineMode.GOD_MODE -> {
                if (!current.cloud.isConnected) return ModeSwitchResult.NeedsBackendSetup
                val currentByok = current.activeSelection?.providerId
                    ?.takeIf { it != CloudBackendSettings.MANAGED_PROVIDER_ID }
                    ?: current.cloud.lastGrandMasterProviderId
                settings.updateCloud {
                    it.copy(
                        mode = EngineMode.GOD_MODE,
                        enabled = true,
                        lastGrandMasterProviderId = currentByok,
                    )
                }
                settings.upsertProvider(
                    Kx3GatewayClient.managedProvider(current.cloud.normalizedBaseUrl, current.cloud.accessToken),
                )
                val targetSelection = current.rememberedIn(CloudBackendSettings.MANAGED_PROVIDER_ID)
                    ?: ModelSelection(CloudBackendSettings.MANAGED_PROVIDER_ID, DEFAULT_GOD_MODE_MODEL)
                settings.setActiveSelection(targetSelection)
                ModeSwitchResult.Switched(EngineMode.GOD_MODE)
            }

            EngineMode.GRANDMASTER -> {
                settings.updateCloud { it.copy(mode = EngineMode.GRANDMASTER, enabled = false) }
                val byokProvider = current.cloud.lastGrandMasterProviderId
                    ?.takeIf { id -> current.providers.any { it.id == id } }
                    ?: current.providers.firstOrNull { it.id != CloudBackendSettings.MANAGED_PROVIDER_ID }?.id
                if (byokProvider != null) {
                    current.rememberedIn(byokProvider)?.let { settings.setActiveSelection(it) }
                }
                ModeSwitchResult.Switched(EngineMode.GRANDMASTER)
            }
        }
    }
}
