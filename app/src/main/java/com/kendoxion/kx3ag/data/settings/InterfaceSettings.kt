package com.kendoxion.kx3ag.data.settings

import kotlinx.serialization.Serializable

@Serializable
enum class AppThemePreset {
    AETHER_OLED,
    AETHER_BLUE,
    INVOKER_OBSIDIAN,
    DOTA_BETA,
    MORPHLING_TIDE,
    CYBER_NEON,
    EMERALD_FOREST,
    CRIMSON_RUBY,
    AMOLED_MONO,
    SYSTEM_DYNAMIC,
    CUSTOM_SEED,
}

@Serializable
enum class Kx3GlassMode {
    OFF,
    FROSTED,
    LIQUID,
    ;

    companion object {
        fun resolve(
            requested: Kx3GlassMode,
            sdk: Int,
            liteEffects: Boolean,
        ): Kx3GlassMode = when {
            requested == OFF || liteEffects || sdk < MIN_FROSTED_SDK -> OFF
            requested == LIQUID && sdk >= MIN_LIQUID_SDK -> LIQUID
            else -> FROSTED
        }

        const val MIN_FROSTED_SDK = 31
        const val MIN_LIQUID_SDK = 33
    }
}

@Serializable
enum class ProgressBarStyle {
    SQUIGGLY,
    FLAT,
}

@Serializable
enum class ChatDensity {
    COMPACT,
    BALANCED,
    AIRY,
}

@Serializable
data class InterfaceSettings(
    val haptics: Boolean = true,
    val hapticStrength: Float = DEFAULT_HAPTIC_STRENGTH,
    val swipeRight: SwipeAction = SwipeAction.TRASH,
    val swipeLeft: SwipeAction = SwipeAction.ARCHIVE,
    val dynamicColors: Boolean = false,
    val themePreset: AppThemePreset = AppThemePreset.AETHER_OLED,
    val showBackendStatus: Boolean = true,
    val showLobbyHero: Boolean = true,
    val lobbyAgentId: String = AgentProfile.MORPHLING_AGENT_ID,
    val lobbyHeroScale: Float = DEFAULT_LOBBY_HERO_SCALE,
    val lobbyBackgroundPath: String = "",
    val lastUpdateCheckAt: Long = 0,
    val dismissedUpdateVersion: String = "",
    val glassMode: Kx3GlassMode = Kx3GlassMode.FROSTED,
    val glassTransparency: Float = DEFAULT_GLASS_TRANSPARENCY,
    val canvasBackdropEnabled: Boolean = true,
    val canvasSeed: Long? = null,
    val customAccentSeed: Long? = null,
    val progressBarStyle: ProgressBarStyle = ProgressBarStyle.SQUIGGLY,
    val chatDensity: ChatDensity = ChatDensity.BALANCED,
    val trueAmoledOverride: Boolean = true,
) {
    val resolvedTheme: AppThemePreset
        get() = if (dynamicColors && (themePreset == AppThemePreset.AETHER_OLED || themePreset == AppThemePreset.INVOKER_OBSIDIAN)) {
            AppThemePreset.SYSTEM_DYNAMIC
        } else {
            themePreset
        }

    val clampedLobbyScale: Float
        get() = lobbyHeroScale.coerceIn(MIN_LOBBY_HERO_SCALE, MAX_LOBBY_HERO_SCALE)

    val clampedGlassTransparency: Float
        get() = glassTransparency.takeIf { it.isFinite() }?.coerceIn(0f, 1f) ?: DEFAULT_GLASS_TRANSPARENCY

    companion object {
        const val DEFAULT_HAPTIC_STRENGTH = 0.85f
        const val MIN_HAPTIC_STRENGTH = 0.2f
        const val DEFAULT_LOBBY_HERO_SCALE = 1.0f
        const val MIN_LOBBY_HERO_SCALE = 0.65f
        const val MAX_LOBBY_HERO_SCALE = 1.55f
        const val DEFAULT_GLASS_TRANSPARENCY = 0.5f
    }
}

@Serializable
enum class SwipeAction { NONE, TRASH, ARCHIVE, MOVE }
