package com.kendoxion.kx3ag.data.settings

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EngineModeHybridTest {

    private fun sampleSettings(
        mode: EngineMode,
        connected: Boolean = true,
        autoFallback: Boolean = true,
    ): AppSettings {
        val cloudProvider = ProviderProfile(
            id = CloudBackendSettings.MANAGED_PROVIDER_ID,
            name = CloudBackendSettings.MANAGED_PROVIDER_NAME,
            baseUrl = "https://kx3ag-gateway.example.workers.dev/v1",
            apiKey = "jwt-token",
        )
        val byokProvider = ProviderProfile(
            id = "byok-gemini",
            name = "Google Gemini",
            baseUrl = "https://generativelanguage.googleapis.com",
            apiKey = "AIza-local-key",
            format = ApiFormat.GEMINI,
        )
        return AppSettings(
            providers = listOf(cloudProvider, byokProvider),
            activeSelection = ModelSelection(CloudBackendSettings.MANAGED_PROVIDER_ID, "kx3/auto"),
            rememberedModels = mapOf(
                CloudBackendSettings.MANAGED_PROVIDER_ID to RememberedModel("kx3/auto"),
                "byok-gemini" to RememberedModel("gemini-2.5-flash"),
            ),
            agents = AgentSettings(),
            network = NetworkSettings(),
            tools = ToolSettings(),
            chat = ChatSettings(),
            voice = VoiceSettings(),
            ui = InterfaceSettings(),
            cloud = CloudBackendSettings(
                mode = mode,
                enabled = connected && mode != EngineMode.GRANDMASTER,
                baseUrl = if (connected) "https://kx3ag-gateway.example.workers.dev" else "",
                accessToken = if (connected) "jwt-token" else "",
                hybridAutoFallback = autoFallback,
                lastGrandMasterProviderId = "byok-gemini",
            ),
        )
    }

    @Test
    fun `hybrid mode falls back from cloud gateway to local byok provider`() {
        val settings = sampleSettings(EngineMode.HYBRID)
        assertTrue(settings.cloud.isHybridActive)
        assertTrue(settings.cloud.isCloudActive)
        assertFalse(settings.cloud.isGodModeActive)

        val fallback = EngineModeSwitcher.resolveHybridFallback(settings, CloudBackendSettings.MANAGED_PROVIDER_ID)
        assertNotNull(fallback)
        assertEquals("byok-gemini", fallback?.provider?.id)
        assertEquals("gemini-2.5-flash", fallback?.modelId)
    }

    @Test
    fun `hybrid mode falls back from local byok provider to cloud gateway`() {
        val settings = sampleSettings(EngineMode.HYBRID)
        val fallback = EngineModeSwitcher.resolveHybridFallback(settings, "byok-gemini")
        assertNotNull(fallback)
        assertEquals(CloudBackendSettings.MANAGED_PROVIDER_ID, fallback?.provider?.id)
        assertEquals("kx3/auto", fallback?.modelId)
    }

    @Test
    fun `strict god mode and grandmaster mode do not cross fallback`() {
        val godMode = sampleSettings(EngineMode.GOD_MODE)
        assertNull(EngineModeSwitcher.resolveHybridFallback(godMode, CloudBackendSettings.MANAGED_PROVIDER_ID))

        val grandMaster = sampleSettings(EngineMode.GRANDMASTER)
        assertNull(EngineModeSwitcher.resolveHybridFallback(grandMaster, "byok-gemini"))
    }

    @Test
    fun `hybrid mode respects disabled auto fallback toggle`() {
        val settings = sampleSettings(EngineMode.HYBRID, autoFallback = false)
        assertNull(EngineModeSwitcher.resolveHybridFallback(settings, CloudBackendSettings.MANAGED_PROVIDER_ID))
    }

    @Test
    fun `disconnected cloud forces effective grandmaster mode`() {
        val settings = sampleSettings(EngineMode.HYBRID, connected = false)
        assertEquals(EngineMode.GRANDMASTER, settings.cloud.effectiveMode)
        assertFalse(settings.cloud.isCloudActive)
        assertNull(EngineModeSwitcher.resolveHybridFallback(settings, CloudBackendSettings.MANAGED_PROVIDER_ID))
    }
}
