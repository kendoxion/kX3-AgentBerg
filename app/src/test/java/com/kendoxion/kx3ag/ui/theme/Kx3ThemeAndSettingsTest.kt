package com.kendoxion.kx3ag.ui.theme

import androidx.compose.ui.graphics.Color
import com.kendoxion.kx3ag.data.settings.AppThemePreset
import com.kendoxion.kx3ag.data.settings.ChatDensity
import com.kendoxion.kx3ag.data.settings.InterfaceSettings
import com.kendoxion.kx3ag.data.settings.Kx3GlassMode
import com.kendoxion.kx3ag.data.settings.ProgressBarStyle
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Kx3ThemeAndSettingsTest {

    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    @Test
    fun `v7 interface settings json decodes cleanly with v8 defaults`() {
        val legacyV7Json = """
            {
              "haptics": true,
              "hapticStrength": 0.75,
              "swipeRight": "TRASH",
              "swipeLeft": "ARCHIVE",
              "dynamicColors": false,
              "themePreset": "AETHER_OLED",
              "showBackendStatus": true,
              "showLobbyHero": true,
              "lobbyAgentId": "morphling",
              "lobbyHeroScale": 1.1,
              "lobbyBackgroundPath": "",
              "lastUpdateCheckAt": 1700000000000,
              "dismissedUpdateVersion": "7.0.0"
            }
        """.trimIndent()

        val decoded = json.decodeFromString(InterfaceSettings.serializer(), legacyV7Json)

        assertEquals(0.75f, decoded.hapticStrength, 0.0001f)
        assertEquals(AppThemePreset.AETHER_OLED, decoded.themePreset)
        assertEquals(Kx3GlassMode.FROSTED, decoded.glassMode)
        assertEquals(InterfaceSettings.DEFAULT_GLASS_TRANSPARENCY, decoded.glassTransparency, 0.0001f)
        assertTrue(decoded.canvasBackdropEnabled)
        assertNull(decoded.canvasSeed)
        assertNull(decoded.customAccentSeed)
        assertEquals(ProgressBarStyle.SQUIGGLY, decoded.progressBarStyle)
        assertEquals(ChatDensity.BALANCED, decoded.chatDensity)
        assertTrue(decoded.trueAmoledOverride)
    }

    @Test
    fun `glass transparency clamps non-finite and out-of-range values`() {
        assertEquals(0.5f, InterfaceSettings(glassTransparency = Float.NaN).clampedGlassTransparency, 0.0001f)
        assertEquals(0.5f, InterfaceSettings(glassTransparency = Float.POSITIVE_INFINITY).clampedGlassTransparency, 0.0001f)
        assertEquals(0f, InterfaceSettings(glassTransparency = -0.4f).clampedGlassTransparency, 0.0001f)
        assertEquals(1f, InterfaceSettings(glassTransparency = 2.5f).clampedGlassTransparency, 0.0001f)
    }

    @Test
    fun `glass mode resolution obeys sdk and lite effects matrix`() {
        // Explicit OFF always stays OFF
        assertEquals(Kx3GlassMode.OFF, Kx3GlassMode.resolve(Kx3GlassMode.OFF, sdk = 36, liteEffects = false))

        // Low-RAM / battery saver always degrades to OFF
        assertEquals(Kx3GlassMode.OFF, Kx3GlassMode.resolve(Kx3GlassMode.FROSTED, sdk = 35, liteEffects = true))
        assertEquals(Kx3GlassMode.OFF, Kx3GlassMode.resolve(Kx3GlassMode.LIQUID, sdk = 35, liteEffects = true))

        // Android 10 & 11 (< API 31) always degrade to OFF
        assertEquals(Kx3GlassMode.OFF, Kx3GlassMode.resolve(Kx3GlassMode.FROSTED, sdk = 29, liteEffects = false))
        assertEquals(Kx3GlassMode.OFF, Kx3GlassMode.resolve(Kx3GlassMode.LIQUID, sdk = 30, liteEffects = false))

        // Android 12 & 12L (API 31..32): FROSTED works, LIQUID degrades to FROSTED
        assertEquals(Kx3GlassMode.FROSTED, Kx3GlassMode.resolve(Kx3GlassMode.FROSTED, sdk = 31, liteEffects = false))
        assertEquals(Kx3GlassMode.FROSTED, Kx3GlassMode.resolve(Kx3GlassMode.LIQUID, sdk = 31, liteEffects = false))
        assertEquals(Kx3GlassMode.FROSTED, Kx3GlassMode.resolve(Kx3GlassMode.LIQUID, sdk = 32, liteEffects = false))

        // Android 13+ (API 33+): both FROSTED and LIQUID active
        assertEquals(Kx3GlassMode.FROSTED, Kx3GlassMode.resolve(Kx3GlassMode.FROSTED, sdk = 33, liteEffects = false))
        assertEquals(Kx3GlassMode.LIQUID, Kx3GlassMode.resolve(Kx3GlassMode.LIQUID, sdk = 33, liteEffects = false))
        assertEquals(Kx3GlassMode.LIQUID, Kx3GlassMode.resolve(Kx3GlassMode.LIQUID, sdk = 36, liteEffects = false))
    }

    @Test
    fun `brand colors schemeFor covers every AppThemePreset in dark and light`() {
        AppThemePreset.entries.forEach { preset ->
            val dark = BrandColors.schemeFor(preset, darkTheme = true)
            val light = BrandColors.schemeFor(preset, darkTheme = false)
            assertNotNull("Dark scheme missing for $preset", dark)
            assertNotNull("Light scheme missing for $preset", light)
        }
    }

    @Test
    fun `custom seed and true amoled override enforce pure pitch black surfaces`() {
        val customUi = InterfaceSettings(
            themePreset = AppThemePreset.CUSTOM_SEED,
            customAccentSeed = 0xFF4FD1FFL,
            trueAmoledOverride = true,
        )
        val customDark = BrandColors.resolveScheme(customUi, darkTheme = true)
        assertEquals(Color(0xFF000000), customDark.background)
        assertEquals(Color(0xFF000000), customDark.surface)

        val dotaAmoled = BrandColors.resolveScheme(
            InterfaceSettings(themePreset = AppThemePreset.DOTA_BETA, trueAmoledOverride = true),
            darkTheme = true,
        )
        assertEquals(Color(0xFF000000), dotaAmoled.background)
        assertEquals(Color(0xFF000000), dotaAmoled.surface)

        val dotaTinted = BrandColors.resolveScheme(
            InterfaceSettings(themePreset = AppThemePreset.DOTA_BETA, trueAmoledOverride = false),
            darkTheme = true,
        )
        assertEquals(Color(0xFF0B0E11), dotaTinted.background)
    }

    @Test
    fun `ambient canvas bloom geometry is deterministic and bounded`() {
        val defaultBloom = CanvasBloomGeometry.fromSeed(null)
        assertTrue(defaultBloom.primaryX in 0f..1f)
        assertTrue(defaultBloom.primaryY in 0f..1f)
        assertTrue(defaultBloom.secondaryX in 0f..1f)
        assertTrue(defaultBloom.secondaryY in 0f..1f)

        val a = CanvasBloomGeometry.fromSeed(123456789L)
        val b = CanvasBloomGeometry.fromSeed(123456789L)
        assertEquals(a, b)
        assertTrue(a.primaryX in 0.05f..0.55f)
        assertTrue(a.secondaryX in 0.50f..0.98f)
    }

    @Test
    fun `glass fill opacity stays within legible bounds`() {
        for (mode in Kx3GlassMode.entries) {
            for (t in listOf(-1f, 0f, 0.25f, 0.5f, 0.75f, 1f, 2f, Float.NaN)) {
                val alpha = kx3GlassFillAlpha(base = 0.78f, transparency = t, mode = mode)
                assertTrue("Alpha $alpha out of bounds for $mode / $t", alpha in 0.40f..1f)
            }
        }
    }
}
