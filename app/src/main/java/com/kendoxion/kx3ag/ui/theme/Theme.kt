package com.kendoxion.kx3ag.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.kendoxion.kx3ag.App
import kotlinx.coroutines.flow.map

@Composable
fun AssistantTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val context = LocalContext.current
    val app = context.applicationContext as? App
    val useDynamic by remember(app) {
        app?.container?.settings?.settings?.map { it.ui.dynamicColors }
    }?.collectAsStateWithLifecycle(initialValue = false)
        ?: remember { androidx.compose.runtime.mutableStateOf(false) }

    val colorScheme = when {
        useDynamic && DynamicColorSupport.isAvailable ->
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        darkTheme -> BrandColors.dark
        else -> BrandColors.light
    }
    MaterialExpressiveTheme(
        colorScheme = colorScheme,
        motionScheme = MotionScheme.expressive(),
        shapes = AssistantShapes,
        typography = AssistantTypography,
        content = content,
    )
}
