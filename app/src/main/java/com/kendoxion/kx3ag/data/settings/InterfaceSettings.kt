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
) {
    val resolvedTheme: AppThemePreset
        get() = if (dynamicColors && (themePreset == AppThemePreset.AETHER_OLED || themePreset == AppThemePreset.INVOKER_OBSIDIAN)) {
            AppThemePreset.SYSTEM_DYNAMIC
        } else {
            themePreset
        }

    val clampedLobbyScale: Float
        get() = lobbyHeroScale.coerceIn(MIN_LOBBY_HERO_SCALE, MAX_LOBBY_HERO_SCALE)

    companion object {
        const val DEFAULT_HAPTIC_STRENGTH = 0.85f
        const val MIN_HAPTIC_STRENGTH = 0.2f
        const val DEFAULT_LOBBY_HERO_SCALE = 1.0f
        const val MIN_LOBBY_HERO_SCALE = 0.65f
        const val MAX_LOBBY_HERO_SCALE = 1.55f
    }
}

@Serializable
enum class SwipeAction { NONE, TRASH, ARCHIVE, MOVE }
