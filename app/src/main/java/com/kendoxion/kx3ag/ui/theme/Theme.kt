package com.kendoxion.kx3ag.ui.theme

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.ContextWrapper
import android.os.Build
import android.os.PowerManager
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.data.settings.InterfaceSettings
import com.kendoxion.kx3ag.data.settings.Kx3GlassMode
import kotlinx.coroutines.flow.map

@Composable
fun AssistantTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val context = LocalContext.current
    val app = context.applicationContext as? App
    val ui by remember(app) {
        app?.container?.settings?.settings?.map { it.ui }
    }?.collectAsStateWithLifecycle(initialValue = InterfaceSettings())
        ?: remember { mutableStateOf(InterfaceSettings()) }

    val liteEffects = remember(context) {
        val activity = context.getSystemService(ActivityManager::class.java)
        val power = context.getSystemService(PowerManager::class.java)
        activity?.isLowRamDevice == true || power?.isPowerSaveMode == true
    }

    val colorScheme = BrandColors.resolveScheme(
        ui = ui,
        darkTheme = darkTheme,
        systemDynamic = if (DynamicColorSupport.isAvailable) {
            { if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context) }
        } else {
            null
        },
    )

    val resolvedGlassMode = remember(ui.glassMode, liteEffects) {
        Kx3GlassMode.resolve(
            requested = ui.glassMode,
            sdk = Build.VERSION.SDK_INT,
            liteEffects = liteEffects,
        )
    }
    val glassStyle = remember(resolvedGlassMode, colorScheme.surfaceContainer, ui.clampedGlassTransparency, darkTheme) {
        Kx3GlassStyle(
            mode = resolvedGlassMode,
            surface = if (darkTheme) ObsidianOpaqueFallback else colorScheme.surfaceContainer,
            transparency = ui.clampedGlassTransparency,
            isDark = darkTheme,
        )
    }

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val activity = context.findActivity() ?: return@SideEffect
            val window = activity.window ?: return@SideEffect
            val controller = WindowCompat.getInsetsController(window, view)
            controller.isAppearanceLightStatusBars = !darkTheme
            controller.isAppearanceLightNavigationBars = !darkTheme
        }
    }

    CompositionLocalProvider(
        LocalLiteEffects provides liteEffects,
        LocalProgressBarStyle provides ui.progressBarStyle,
        LocalKx3Glass provides glassStyle,
        LocalChatDensity provides ui.chatDensity,
        LocalStatusColors provides if (darkTheme) StatusDark else StatusLight,
    ) {
        MaterialExpressiveTheme(
            colorScheme = colorScheme,
            motionScheme = MotionScheme.expressive(),
            shapes = AssistantShapes,
            typography = AssistantTypography,
            content = content,
        )
    }
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}
