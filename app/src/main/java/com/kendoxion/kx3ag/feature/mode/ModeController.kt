package com.kendoxion.kx3ag.feature.mode

import com.kendoxion.kx3ag.data.settings.ModeSettings
import com.kendoxion.kx3ag.data.settings.SettingsRepository

class ModeController(private val settings: SettingsRepository) {
    suspend fun update(transform: (ModeSettings) -> ModeSettings) {
        val before = settings.current().mode
        val after = transform(before)
        settings.updateMode { after }
        if (before.phoneControl != after.phoneControl || before.shellAndFiles != after.shellAndFiles) {
            settings.updateTools { it.followingMode(before, after) }
        }
    }
}
