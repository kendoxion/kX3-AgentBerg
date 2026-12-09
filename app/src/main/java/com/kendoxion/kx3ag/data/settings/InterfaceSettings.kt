package com.kendoxion.kx3ag.data.settings

import kotlinx.serialization.Serializable

@Serializable
enum class AppThemePreset {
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
    val themePreset: AppThemePreset = AppThemePreset.INVOKER_OBSIDIAN,
    val showBackendStatus: Boolean = true,
    val lastUpdateCheckAt: Long = 0,
    val dismissedUpdateVersion: String = "",
) {
    val resolvedTheme: AppThemePreset
        get() = if (dynamicColors && themePreset == AppThemePreset.INVOKER_OBSIDIAN) {
            AppThemePreset.SYSTEM_DYNAMIC
        } else {
            themePreset
        }

    companion object {
        const val DEFAULT_HAPTIC_STRENGTH = 0.85f
        const val MIN_HAPTIC_STRENGTH = 0.2f
    }
}

@Serializable
enum class SwipeAction { NONE, TRASH, ARCHIVE, MOVE }
