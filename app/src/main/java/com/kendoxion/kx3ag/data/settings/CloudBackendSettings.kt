package com.kendoxion.kx3ag.data.settings

import kotlinx.serialization.Serializable

@Serializable
data class CloudBackendSettings(
    val enabled: Boolean = false,
    val baseUrl: String = "",
    val accessToken: String = "",
    val refreshToken: String = "",
    val userLabel: String = "",
    val rpmLimit: Int = 60,
    val dailyTokenQuota: Long = 500_000L,
    val dailyTokensUsed: Long = 0L,
    val routeSearchThroughBackend: Boolean = true,
    val lastSyncAt: Long = 0L,
) {
    val normalizedBaseUrl: String get() = baseUrl.trim().trimEnd('/')

    val isConnected: Boolean get() = enabled && normalizedBaseUrl.isNotBlank() && accessToken.isNotBlank()

    fun updateUrl(): String? = normalizedBaseUrl.takeIf { isConnected }?.let { "$it/v1/app/update" }

    companion object {
        const val MANAGED_PROVIDER_ID = "kx3ag-cloud-gateway"
        const val MANAGED_PROVIDER_NAME = "Kx3AG Cloud"
    }
}
