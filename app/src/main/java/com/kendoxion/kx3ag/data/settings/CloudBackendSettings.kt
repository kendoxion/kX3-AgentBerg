package com.kendoxion.kx3ag.data.settings

import kotlinx.serialization.Serializable

@Serializable
enum class EngineMode {
    GRANDMASTER,
    GOD_MODE,
}

@Serializable
data class CloudBackendSettings(
    val mode: EngineMode = EngineMode.GRANDMASTER,
    val enabled: Boolean = false,
    val baseUrl: String = "",
    val accessToken: String = "",
    val refreshToken: String = "",
    val userLabel: String = "",
    val rpmLimit: Int = 60,
    val dailyTokenQuota: Long = 500_000L,
    val dailyTokensUsed: Long = 0L,
    val routeSearchThroughBackend: Boolean = true,
    val lastGrandMasterProviderId: String? = null,
    val lastSyncAt: Long = 0L,
) {
    val normalizedBaseUrl: String get() = baseUrl.trim().trimEnd('/')

    val isConnected: Boolean get() = normalizedBaseUrl.isNotBlank() && accessToken.isNotBlank()

    val isGodModeActive: Boolean get() = mode == EngineMode.GOD_MODE && isConnected

    fun updateUrl(): String? = normalizedBaseUrl.takeIf { isGodModeActive }?.let { "$it/v1/app/update" }

    companion object {
        const val MANAGED_PROVIDER_ID = "kx3ag-cloud-gateway"
        const val MANAGED_PROVIDER_NAME = "InvokerKX3 God Mode"
    }
}
