package com.kendoxion.kx3ag.ui.theme

import android.os.Build
import androidx.annotation.ChecksSdkIntAtLeast
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color

object DynamicColorSupport {
    @get:ChecksSdkIntAtLeast(api = Build.VERSION_CODES.S)
    val isAvailable: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
}

/**
 * Signature InvokerKX3 palette: Arcane Obsidian surfaces paired with
 * Exort Solar Gold (primary), Wex Arcane Violet (secondary), and Quas Ice Cyan (tertiary).
 */
object BrandColors {
    val dark: ColorScheme = darkColorScheme(
        primary = Color(0xFFF2C96B),
        onPrimary = Color(0xFF231900),
        primaryContainer = Color(0xFF3E2E0C),
        onPrimaryContainer = Color(0xFFFFE6A8),
        secondary = Color(0xFFC8B5FF),
        onSecondary = Color(0xFF24144F),
        secondaryContainer = Color(0xFF322459),
        onSecondaryContainer = Color(0xFFEAE0FF),
        tertiary = Color(0xFF79D8F2),
        onTertiary = Color(0xFF002733),
        tertiaryContainer = Color(0xFF113847),
        onTertiaryContainer = Color(0xFFC9F2FF),
        background = Color(0xFF0D0C13),
        onBackground = Color(0xFFF4EFE6),
        surface = Color(0xFF0D0C13),
        onSurface = Color(0xFFF4EFE6),
        surfaceVariant = Color(0xFF231F30),
        onSurfaceVariant = Color(0xFFB8B1C7),
        surfaceContainerLowest = Color(0xFF08070D),
        surfaceContainerLow = Color(0xFF14121D),
        surfaceContainer = Color(0xFF1B1827),
        surfaceContainerHigh = Color(0xFF242033),
        surfaceContainerHighest = Color(0xFF2E2940),
        outline = Color(0xFF4A445E),
        outlineVariant = Color(0xFF2B263B),
        error = Color(0xFFFF897D),
        onError = Color(0xFF560E09),
        errorContainer = Color(0xFF7D1D17),
        onErrorContainer = Color(0xFFFFDAD6),
    )

    val light: ColorScheme = lightColorScheme(
        primary = Color(0xFF8A6000),
        onPrimary = Color(0xFFFFFFFF),
        primaryContainer = Color(0xFFFDE4A4),
        onPrimaryContainer = Color(0xFF2C1D00),
        secondary = Color(0xFF5B40A8),
        onSecondary = Color(0xFFFFFFFF),
        secondaryContainer = Color(0xFFEAE0FF),
        onSecondaryContainer = Color(0xFF220E59),
        tertiary = Color(0xFF006580),
        onTertiary = Color(0xFFFFFFFF),
        tertiaryContainer = Color(0xFFC5F0FF),
        onTertiaryContainer = Color(0xFF002632),
        background = Color(0xFFFAF7F0),
        onBackground = Color(0xFF1C1915),
        surface = Color(0xFFFAF7F0),
        onSurface = Color(0xFF1C1915),
        surfaceVariant = Color(0xFFEBE4D7),
        onSurfaceVariant = Color(0xFF585147),
        surfaceContainerLowest = Color(0xFFFFFFFF),
        surfaceContainerLow = Color(0xFFF5EFE6),
        surfaceContainer = Color(0xFFF0EAE0),
        surfaceContainerHigh = Color(0xFFE8E0D4),
        surfaceContainerHighest = Color(0xFFDFD6C7),
        outline = Color(0xFF8A8174),
        outlineVariant = Color(0xFFD8CFC1),
    )
}
