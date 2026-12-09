package com.kendoxion.kx3ag.data.settings

import kotlinx.serialization.Serializable

@Serializable
enum class EngineMode {
    GRANDMASTER,
    HYBRID,
    GOD_MODE,
}

@Serializable
data class CloudBackendSettings(
    val mode: EngineMode = EngineMode.GRANDMASTER,
    val enabled: Boolean = false,
    val autoBaseUrl: Boolean = true,
    val baseUrl: String = DEFAULT_GATEWAY_URL,
    val accessToken: String = "",
    val refreshToken: String = "",
    val userLabel: String = "",
    val rpmLimit: Int = 60,
    val dailyTokenQuota: Long = 500_000L,
    val dailyTokensUsed: Long = 0L,
    val routeSearchThroughBackend: Boolean = true,
    val hybridAutoFallback: Boolean = true,
    val lastGrandMasterProviderId: String? = null,
    val lastSyncAt: Long = 0L,
) {
    val effectiveBaseUrl: String
        get() = if (autoBaseUrl) DEFAULT_GATEWAY_URL else baseUrl.trim().trimEnd('/')

    val normalizedBaseUrl: String get() = effectiveBaseUrl.trim().trimEnd('/')

    val isConnected: Boolean get() = normalizedBaseUrl.isNotBlank() && accessToken.isNotBlank()

    val effectiveMode: EngineMode get() = if (isConnected) mode else EngineMode.GRANDMASTER

    val isGodModeActive: Boolean get() = effectiveMode == EngineMode.GOD_MODE

    val isHybridActive: Boolean get() = effectiveMode == EngineMode.HYBRID

    val isCloudActive: Boolean get() = effectiveMode == EngineMode.GOD_MODE || effectiveMode == EngineMode.HYBRID

    fun updateUrl(): String? = normalizedBaseUrl.takeIf { isCloudActive }?.let { "$it/v1/app/update" }

    companion object {
        const val DEFAULT_GATEWAY_URL = "https://kx3ag-gateway.kendoxion.workers.dev"
        const val MANAGED_PROVIDER_ID = "kx3ag-cloud-gateway"
        const val MANAGED_PROVIDER_NAME = "InvokerKX3 God Mode"
    }
}
