package com.kendoxion.kx3ag.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.data.settings.AppThemePreset
import kotlinx.coroutines.flow.map

@Composable
fun AssistantTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val context = LocalContext.current
    val app = context.applicationContext as? App
    val preset by remember(app) {
        app?.container?.settings?.settings?.map { it.ui.resolvedTheme }
    }?.collectAsStateWithLifecycle(initialValue = AppThemePreset.INVOKER_OBSIDIAN)
        ?: remember { mutableStateOf(AppThemePreset.INVOKER_OBSIDIAN) }

    val colorScheme = when {
        preset == AppThemePreset.SYSTEM_DYNAMIC && DynamicColorSupport.isAvailable ->
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        else -> BrandColors.schemeFor(preset, darkTheme)
    }
    MaterialExpressiveTheme(
        colorScheme = colorScheme,
        motionScheme = MotionScheme.expressive(),
        shapes = AssistantShapes,
        typography = AssistantTypography,
        content = content,
    )
}
