package com.kendoxion.kx3ag.ui.theme

import android.os.Build
import androidx.annotation.ChecksSdkIntAtLeast
import androidx.annotation.StringRes
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.graphics.Color
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.AppThemePreset
import com.kendoxion.kx3ag.data.settings.InterfaceSettings
import com.materialkolor.PaletteStyle
import com.materialkolor.dynamicColorScheme

object DynamicColorSupport {
    @get:ChecksSdkIntAtLeast(api = Build.VERSION_CODES.S)
    val isAvailable: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
}

data class ThemeSwatch(
    val preset: AppThemePreset,
    @StringRes val titleRes: Int,
    val previewSurface: Color,
    val previewPrimary: Color,
    val previewSecondary: Color,
    val previewTertiary: Color,
    val isTest: Boolean = false,
)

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

    // Dota 2 Test Theme: Radiant Emerald + Dire Crimson + Aegis Ancient Gold on Battle-Pass Slate
    private val dotaDark = darkColorScheme(
        primary = Color(0xFFE6B84C),
        onPrimary = Color(0xFF221800),
        primaryContainer = Color(0xFF3E2D08),
        onPrimaryContainer = Color(0xFFFFE49F),
        secondary = Color(0xFF3CE87B),
        onSecondary = Color(0xFF002910),
        secondaryContainer = Color(0xFF123B22),
        onSecondaryContainer = Color(0xFFB5FFCE),
        tertiary = Color(0xFFFF6154),
        onTertiary = Color(0xFF3A0704),
        tertiaryContainer = Color(0xFF4D1410),
        onTertiaryContainer = Color(0xFFFFCFC9),
        background = Color(0xFF0B0E11),
        onBackground = Color(0xFFF0F2EE),
        surface = Color(0xFF0B0E11),
        onSurface = Color(0xFFF0F2EE),
        surfaceVariant = Color(0xFF1C232B),
        onSurfaceVariant = Color(0xFFAAB5C0),
        surfaceContainerLowest = Color(0xFF07090C),
        surfaceContainerLow = Color(0xFF11161C),
        surfaceContainer = Color(0xFF171E26),
        surfaceContainerHigh = Color(0xFF1F2833),
        surfaceContainerHighest = Color(0xFF293442),
        outline = Color(0xFF425060),
        outlineVariant = Color(0xFF26313D),
    )

    private val dotaLight = lightColorScheme(
        primary = Color(0xFF946700),
        onPrimary = Color(0xFFFFFFFF),
        primaryContainer = Color(0xFFFFE39C),
        onPrimaryContainer = Color(0xFF2D1E00),
        secondary = Color(0xFF0A7D36),
        onSecondary = Color(0xFFFFFFFF),
        secondaryContainer = Color(0xFFC3F7D4),
        onSecondaryContainer = Color(0xFF002910),
        tertiary = Color(0xFFB82920),
        onTertiary = Color(0xFFFFFFFF),
        tertiaryContainer = Color(0xFFFFDAD5),
        onTertiaryContainer = Color(0xFF3E0503),
        background = Color(0xFFF6F7F4),
        onBackground = Color(0xFF171B1E),
        surface = Color(0xFFF6F7F4),
        onSurface = Color(0xFF171B1E),
        surfaceContainer = Color(0xFFEBEFEA),
        surfaceContainerHigh = Color(0xFFE2E7E1),
        surfaceContainerHighest = Color(0xFFD8DFD7),
    )

    // Morphling Tide: Abyssal Deep Sea + Liquid Cyan + Emerald Wave
    private val morphlingDark = darkColorScheme(
        primary = Color(0xFF4FD1FF),
        onPrimary = Color(0xFF002635),
        primaryContainer = Color(0xFF0A394D),
        onPrimaryContainer = Color(0xFFC4EEFF),
        secondary = Color(0xFF34EAB9),
        onSecondary = Color(0xFF002B1F),
        secondaryContainer = Color(0xFF0B3D30),
        onSecondaryContainer = Color(0xFFB7FFE9),
        tertiary = Color(0xFF7CA8FF),
        onTertiary = Color(0xFF082252),
        tertiaryContainer = Color(0xFF173161),
        onTertiaryContainer = Color(0xFFD8E6FF),
        background = Color(0xFF071018),
        onBackground = Color(0xFFEAF6FF),
        surface = Color(0xFF071018),
        onSurface = Color(0xFFEAF6FF),
        surfaceVariant = Color(0xFF142533),
        onSurfaceVariant = Color(0xFF9FBCD0),
        surfaceContainerLowest = Color(0xFF040A10),
        surfaceContainerLow = Color(0xFF0C1824),
        surfaceContainer = Color(0xFF112130),
        surfaceContainerHigh = Color(0xFF182C3E),
        surfaceContainerHighest = Color(0xFF20374D),
        outline = Color(0xFF38546E),
        outlineVariant = Color(0xFF1E3245),
    )

    private val morphlingLight = lightColorScheme(
        primary = Color(0xFF00678A),
        onPrimary = Color(0xFFFFFFFF),
        primaryContainer = Color(0xFFC5EBFF),
        onPrimaryContainer = Color(0xFF001F2B),
        secondary = Color(0xFF007659),
        onSecondary = Color(0xFFFFFFFF),
        secondaryContainer = Color(0xFFB8F7E3),
        onSecondaryContainer = Color(0xFF00261B),
        tertiary = Color(0xFF2C56A8),
        onTertiary = Color(0xFFFFFFFF),
        background = Color(0xFFF3F9FC),
        onBackground = Color(0xFF101C24),
        surface = Color(0xFFF3F9FC),
        onSurface = Color(0xFF101C24),
        surfaceContainer = Color(0xFFE5F0F6),
        surfaceContainerHigh = Color(0xFFDCE9F1),
        surfaceContainerHighest = Color(0xFFD1E2EC),
    )

    // Cyber Neon: Midnight Synth + Electric Magenta + Plasma Violet
    private val cyberDark = darkColorScheme(
        primary = Color(0xFFF472B6),
        onPrimary = Color(0xFF3E0022),
        primaryContainer = Color(0xFF59143A),
        onPrimaryContainer = Color(0xFFFFD8EA),
        secondary = Color(0xFFA78BFA),
        onSecondary = Color(0xFF230C5A),
        secondaryContainer = Color(0xFF361F73),
        onSecondaryContainer = Color(0xFFE9DDFF),
        tertiary = Color(0xFF38BDF8),
        onTertiary = Color(0xFF002638),
        tertiaryContainer = Color(0xFF0D3A52),
        onTertiaryContainer = Color(0xFFC8EEFF),
        background = Color(0xFF0B0714),
        onBackground = Color(0xFFF7EEFF),
        surface = Color(0xFF0B0714),
        onSurface = Color(0xFFF7EEFF),
        surfaceVariant = Color(0xFF231936),
        onSurfaceVariant = Color(0xFFC0B0D8),
        surfaceContainerLowest = Color(0xFF06040C),
        surfaceContainerLow = Color(0xFF120D20),
        surfaceContainer = Color(0xFF1A132C),
        surfaceContainerHigh = Color(0xFF241B3B),
        surfaceContainerHighest = Color(0xFF2F234B),
        outline = Color(0xFF524075),
        outlineVariant = Color(0xFF2E2246),
    )

    private val cyberLight = lightColorScheme(
        primary = Color(0xFFB41E6B),
        onPrimary = Color(0xFFFFFFFF),
        primaryContainer = Color(0xFFFFD8E8),
        onPrimaryContainer = Color(0xFF3E0020),
        secondary = Color(0xFF6238BF),
        onSecondary = Color(0xFFFFFFFF),
        secondaryContainer = Color(0xFFE9DDFF),
        onSecondaryContainer = Color(0xFF22005D),
        tertiary = Color(0xFF006492),
        background = Color(0xFFFCF6FC),
        surface = Color(0xFFFCF6FC),
        surfaceContainer = Color(0xFFF2E8F5),
        surfaceContainerHigh = Color(0xFFEBE0EF),
        surfaceContainerHighest = Color(0xFFE3D5E8),
    )

    // Emerald Forest: Deep Pine + Jade Mint + Lime
    private val emeraldDark = darkColorScheme(
        primary = Color(0xFF34D399),
        onPrimary = Color(0xFF002B1B),
        primaryContainer = Color(0xFF0B402D),
        onPrimaryContainer = Color(0xFFB7FBE0),
        secondary = Color(0xFFA3E635),
        onSecondary = Color(0xFF1F2F00),
        secondaryContainer = Color(0xFF2E450A),
        onSecondaryContainer = Color(0xFFDFFBA8),
        tertiary = Color(0xFF5EEAD4),
        onTertiary = Color(0xFF002B26),
        tertiaryContainer = Color(0xFF0B3F39),
        onTertiaryContainer = Color(0xFFC0FFF5),
        background = Color(0xFF08110D),
        onBackground = Color(0xFFECF7F1),
        surface = Color(0xFF08110D),
        onSurface = Color(0xFFECF7F1),
        surfaceVariant = Color(0xFF172921),
        onSurfaceVariant = Color(0xFFA3BFB1),
        surfaceContainerLowest = Color(0xFF050B08),
        surfaceContainerLow = Color(0xFF0E1A14),
        surfaceContainer = Color(0xFF13231B),
        surfaceContainerHigh = Color(0xFF1A2E24),
        surfaceContainerHighest = Color(0xFF223A2E),
        outline = Color(0xFF3B5A4B),
        outlineVariant = Color(0xFF20362B),
    )

    private val emeraldLight = lightColorScheme(
        primary = Color(0xFF047857),
        onPrimary = Color(0xFFFFFFFF),
        primaryContainer = Color(0xFFC1F7E0),
        onPrimaryContainer = Color(0xFF002919),
        secondary = Color(0xFF4D7C0F),
        onSecondary = Color(0xFFFFFFFF),
        background = Color(0xFFF4FAF6),
        surface = Color(0xFFF4FAF6),
        surfaceContainer = Color(0xFFE7F2EC),
        surfaceContainerHigh = Color(0xFFDDECE4),
        surfaceContainerHighest = Color(0xFFD2E5DB),
    )

    // Crimson Ruby: Volcanic Charcoal + Scarlet + Ember Orange
    private val crimsonDark = darkColorScheme(
        primary = Color(0xFFFB7185),
        onPrimary = Color(0xFF420013),
        primaryContainer = Color(0xFF5E1425),
        onPrimaryContainer = Color(0xFFFFD9DF),
        secondary = Color(0xFFFB923C),
        onSecondary = Color(0xFF3E1800),
        secondaryContainer = Color(0xFF572606),
        onSecondaryContainer = Color(0xFFFFDFC7),
        tertiary = Color(0xFFFBBF24),
        onTertiary = Color(0xFF332200),
        tertiaryContainer = Color(0xFF4A3306),
        onTertiaryContainer = Color(0xFFFFEAB5),
        background = Color(0xFF120A0C),
        onBackground = Color(0xFFF9EEEF),
        surface = Color(0xFF120A0C),
        onSurface = Color(0xFFF9EEEF),
        surfaceVariant = Color(0xFF2D1B1F),
        onSurfaceVariant = Color(0xFFC9AEB3),
        surfaceContainerLowest = Color(0xFF0B0607),
        surfaceContainerLow = Color(0xFF1A1013),
        surfaceContainer = Color(0xFF23161A),
        surfaceContainerHigh = Color(0xFF2E1E22),
        surfaceContainerHighest = Color(0xFF39262B),
        outline = Color(0xFF63434B),
        outlineVariant = Color(0xFF3A2429),
    )

    private val crimsonLight = lightColorScheme(
        primary = Color(0xFFBE123C),
        onPrimary = Color(0xFFFFFFFF),
        primaryContainer = Color(0xFFFFD9DF),
        onPrimaryContainer = Color(0xFF3F0012),
        secondary = Color(0xFFC2410C),
        onSecondary = Color(0xFFFFFFFF),
        background = Color(0xFFFFF7F8),
        surface = Color(0xFFFFF7F8),
        surfaceContainer = Color(0xFFF8EBED),
        surfaceContainerHigh = Color(0xFFF2E2E5),
        surfaceContainerHighest = Color(0xFFEBD8DC),
    )

    // Pure AMOLED Noir: True Black #000000 + Platinum Silver
    private val amoledDark = darkColorScheme(
        primary = Color(0xFFE2E8F0),
        onPrimary = Color(0xFF0F172A),
        primaryContainer = Color(0xFF262A33),
        onPrimaryContainer = Color(0xFFF8FAFC),
        secondary = Color(0xFF94A3B8),
        onSecondary = Color(0xFF0F172A),
        secondaryContainer = Color(0xFF1E222B),
        onSecondaryContainer = Color(0xFFE2E8F0),
        tertiary = Color(0xFF38BDF8),
        onTertiary = Color(0xFF002635),
        tertiaryContainer = Color(0xFF0D2D3D),
        onTertiaryContainer = Color(0xFFC7EEFF),
        background = Color(0xFF000000),
        onBackground = Color(0xFFF8FAFC),
        surface = Color(0xFF000000),
        onSurface = Color(0xFFF8FAFC),
        surfaceVariant = Color(0xFF14161A),
        onSurfaceVariant = Color(0xFF9CA3AF),
        surfaceContainerLowest = Color(0xFF000000),
        surfaceContainerLow = Color(0xFF0A0B0E),
        surfaceContainer = Color(0xFF111317),
        surfaceContainerHigh = Color(0xFF191C22),
        surfaceContainerHighest = Color(0xFF22262E),
        outline = Color(0xFF373D49),
        outlineVariant = Color(0xFF1E2128),
    )

    private val amoledLight = lightColorScheme(
        primary = Color(0xFF1E293B),
        onPrimary = Color(0xFFFFFFFF),
        primaryContainer = Color(0xFFE2E8F0),
        onPrimaryContainer = Color(0xFF0F172A),
        secondary = Color(0xFF475569),
        onSecondary = Color(0xFFFFFFFF),
        background = Color(0xFFFFFFFF),
        surface = Color(0xFFFFFFFF),
        surfaceContainer = Color(0xFFF1F5F9),
        surfaceContainerHigh = Color(0xFFE8EEF5),
        surfaceContainerHighest = Color(0xFFE2E8F0),
    )

    // Aether OLED (Default v8): True Pitch-Black AMOLED surfaces (#000000) + calibrated Obsidian steps + soft Sage-Mint accent
    private val aetherOledDark = darkColorScheme(
        primary = Color(0xFF8ED8A8),
        onPrimary = Color(0xFF062113),
        primaryContainer = Color(0xFF1A3326),
        onPrimaryContainer = Color(0xFFCCF5D8),
        secondary = Color(0xFFB6C9BE),
        onSecondary = Color(0xFF1D2B24),
        secondaryContainer = Color(0xFF1E2924),
        onSecondaryContainer = Color(0xFFDCEBE2),
        tertiary = Color(0xFFB9C2CD),
        onTertiary = Color(0xFF232B33),
        tertiaryContainer = Color(0xFF283038),
        onTertiaryContainer = Color(0xFFD8DEE6),
        error = Color(0xFFF4A6A6),
        onError = Color(0xFF470D10),
        errorContainer = Color(0xFF3E181B),
        onErrorContainer = Color(0xFFFFDAD6),
        background = Color(0xFF000000),
        onBackground = Color(0xFFE7ECE9),
        surface = Color(0xFF000000),
        onSurface = Color(0xFFE7ECE9),
        surfaceVariant = Color(0xFF1B1D1C),
        onSurfaceVariant = Color(0xFFA0A8A3),
        surfaceContainerLowest = Color(0xFF000000),
        surfaceContainerLow = Color(0xFF080A09),
        surfaceContainer = Color(0xFF0F1311),
        surfaceContainerHigh = Color(0xFF161B18),
        surfaceContainerHighest = Color(0xFF1E2421),
        outline = Color(0xFF6B7370),
        outlineVariant = Color(0xFF262D29),
    )

    private val aetherOledLight = lightColorScheme(
        primary = Color(0xFF157A3E),
        onPrimary = Color(0xFFFFFFFF),
        primaryContainer = Color(0xFFC8F3D6),
        onPrimaryContainer = Color(0xFF00210D),
        secondary = Color(0xFF4E6356),
        onSecondary = Color(0xFFFFFFFF),
        secondaryContainer = Color(0xFFD1E8D8),
        onSecondaryContainer = Color(0xFF0C1F15),
        tertiary = Color(0xFF4A5560),
        onTertiary = Color(0xFFFFFFFF),
        tertiaryContainer = Color(0xFFD9DFE6),
        onTertiaryContainer = Color(0xFF141B22),
        background = Color(0xFFF8FAF8),
        onBackground = Color(0xFF171C19),
        surface = Color(0xFFF8FAF8),
        onSurface = Color(0xFF171C19),
        surfaceVariant = Color(0xFFDDE5DF),
        onSurfaceVariant = Color(0xFF424A45),
        surfaceContainerLowest = Color(0xFFFFFFFF),
        surfaceContainerLow = Color(0xFFF2F6F3),
        surfaceContainer = Color(0xFFECF1ED),
        surfaceContainerHigh = Color(0xFFE6ECE8),
        surfaceContainerHighest = Color(0xFFE0E6E2),
        outline = Color(0xFF727A74),
        outlineVariant = Color(0xFFC2CBC5),
    )

    // Aether Blue OLED: True Black AMOLED surfaces + Aether Google-Blue (#A8C7FA) accent + neutral slate tertiary
    private val aetherBlueDark = darkColorScheme(
        primary = Color(0xFFA8C7FA),
        onPrimary = Color(0xFF062168),
        primaryContainer = Color(0xFF153466),
        onPrimaryContainer = Color(0xFFD1E4FF),
        secondary = Color(0xFFBCC7DC),
        onSecondary = Color(0xFF263141),
        secondaryContainer = Color(0xFF253042),
        onSecondaryContainer = Color(0xFFD8E3F9),
        tertiary = Color(0xFFB9C2CD),
        onTertiary = Color(0xFF232B33),
        tertiaryContainer = Color(0xFF2D353E),
        onTertiaryContainer = Color(0xFFD8DEE6),
        error = Color(0xFFFFB4AB),
        onError = Color(0xFF690005),
        errorContainer = Color(0xFF4F1317),
        onErrorContainer = Color(0xFFFFDAD6),
        background = Color(0xFF000000),
        onBackground = Color(0xFFE2E2E9),
        surface = Color(0xFF000000),
        onSurface = Color(0xFFE2E2E9),
        surfaceVariant = Color(0xFF1B1B1F),
        onSurfaceVariant = Color(0xFFA8ABB5),
        surfaceContainerLowest = Color(0xFF000000),
        surfaceContainerLow = Color(0xFF0A0A0C),
        surfaceContainer = Color(0xFF101014),
        surfaceContainerHigh = Color(0xFF16161A),
        surfaceContainerHighest = Color(0xFF1D1D22),
        outline = Color(0xFF737680),
        outlineVariant = Color(0xFF2C2C31),
    )

    private val aetherBlueLight = lightColorScheme(
        primary = Color(0xFF0B57D0),
        onPrimary = Color(0xFFFFFFFF),
        primaryContainer = Color(0xFFD4E3FF),
        onPrimaryContainer = Color(0xFF001A41),
        secondary = Color(0xFF555F71),
        onSecondary = Color(0xFFFFFFFF),
        secondaryContainer = Color(0xFFD9E2F9),
        onSecondaryContainer = Color(0xFF121C2B),
        tertiary = Color(0xFF4A5560),
        onTertiary = Color(0xFFFFFFFF),
        tertiaryContainer = Color(0xFFD9DFE6),
        onTertiaryContainer = Color(0xFF141B22),
        background = Color(0xFFF9F9FF),
        onBackground = Color(0xFF1A1B20),
        surface = Color(0xFFFAFAFC),
        onSurface = Color(0xFF191C20),
        surfaceVariant = Color(0xFFE0E2EC),
        onSurfaceVariant = Color(0xFF44474E),
        surfaceContainerLowest = Color(0xFFFFFFFF),
        surfaceContainerLow = Color(0xFFF3F4FA),
        surfaceContainer = Color(0xFFEDEEF4),
        surfaceContainerHigh = Color(0xFFE7E9EF),
        surfaceContainerHighest = Color(0xFFE2E2E9),
        outline = Color(0xFF75777F),
        outlineVariant = Color(0xFFC4C6D0),
    )

    const val DEFAULT_CUSTOM_SEED: Long = 0xFF8ED8A8L

    val customSeedPresets: List<Long> = listOf(
        0xFF8ED8A8L, // Sage Mint
        0xFF7CB4FFL, // Tactical Ice
        0xFFF2C96BL, // Invoker Gold
        0xFF3CE87BL, // Radiant Jade
        0xFFFF7A6BL, // Dire Coral
        0xFF4FD1FFL, // Morphling Cyan
        0xFFC084FCL, // Arcane Violet
        0xFFE2E8F0L, // Obsidian Silver
    )

    fun customSeedScheme(
        seedArgb: Long,
        darkTheme: Boolean,
        trueAmoled: Boolean = true,
    ): ColorScheme {
        val opaqueSeed = (seedArgb and 0x00FFFFFFL) or 0xFF000000L
        val base = dynamicColorScheme(
            seedColor = Color(opaqueSeed),
            isDark = darkTheme,
            isAmoled = darkTheme && trueAmoled,
            style = PaletteStyle.TonalSpot,
        )
        return if (darkTheme && trueAmoled) base.withTrueAmoled() else base
    }

    fun ColorScheme.withTrueAmoled(): ColorScheme = copy(
        background = Color(0xFF000000),
        surface = Color(0xFF000000),
        surfaceContainerLowest = Color(0xFF000000),
        surfaceContainerLow = Color(0xFF080A09),
        surfaceContainer = Color(0xFF0F1311),
        surfaceContainerHigh = Color(0xFF161B18),
        surfaceContainerHighest = Color(0xFF1E2421),
        outlineVariant = Color(0xFF262D29),
    )

    fun schemeFor(preset: AppThemePreset, darkTheme: Boolean): ColorScheme = when (preset) {
        AppThemePreset.AETHER_OLED -> if (darkTheme) aetherOledDark else aetherOledLight
        AppThemePreset.AETHER_BLUE -> if (darkTheme) aetherBlueDark else aetherBlueLight
        AppThemePreset.INVOKER_OBSIDIAN, AppThemePreset.SYSTEM_DYNAMIC -> if (darkTheme) dark else light
        AppThemePreset.DOTA_BETA -> if (darkTheme) dotaDark else dotaLight
        AppThemePreset.MORPHLING_TIDE -> if (darkTheme) morphlingDark else morphlingLight
        AppThemePreset.CYBER_NEON -> if (darkTheme) cyberDark else cyberLight
        AppThemePreset.EMERALD_FOREST -> if (darkTheme) emeraldDark else emeraldLight
        AppThemePreset.CRIMSON_RUBY -> if (darkTheme) crimsonDark else crimsonLight
        AppThemePreset.AMOLED_MONO -> if (darkTheme) amoledDark else amoledLight
        AppThemePreset.CUSTOM_SEED -> customSeedScheme(DEFAULT_CUSTOM_SEED, darkTheme, trueAmoled = false)
    }

    fun resolveScheme(
        ui: InterfaceSettings,
        darkTheme: Boolean,
        systemDynamic: (() -> ColorScheme)? = null,
    ): ColorScheme {
        val preset = ui.resolvedTheme
        val base = when {
            preset == AppThemePreset.CUSTOM_SEED ->
                customSeedScheme(ui.customAccentSeed ?: DEFAULT_CUSTOM_SEED, darkTheme, ui.trueAmoledOverride)
            preset == AppThemePreset.SYSTEM_DYNAMIC && systemDynamic != null ->
                systemDynamic()
            else -> schemeFor(preset, darkTheme)
        }
        val alreadyNativeAmoled = preset == AppThemePreset.AETHER_OLED ||
            preset == AppThemePreset.AETHER_BLUE ||
            preset == AppThemePreset.AMOLED_MONO ||
            preset == AppThemePreset.CUSTOM_SEED
        return if (darkTheme && ui.trueAmoledOverride && !alreadyNativeAmoled) {
            base.withTrueAmoled()
        } else {
            base
        }
    }

    val swatches: List<ThemeSwatch> = listOf(
        ThemeSwatch(AppThemePreset.AETHER_OLED, R.string.theme_aether_oled, Color(0xFF000000), Color(0xFF8ED8A8), Color(0xFFB6C9BE), Color(0xFFF4A6A6)),
        ThemeSwatch(AppThemePreset.AETHER_BLUE, R.string.theme_aether_blue, Color(0xFF000000), Color(0xFFA8C7FA), Color(0xFFBCC7DC), Color(0xFF83D69F)),
        ThemeSwatch(AppThemePreset.INVOKER_OBSIDIAN, R.string.theme_invoker_obsidian, Color(0xFF0D0C13), Color(0xFFF2C96B), Color(0xFFC8B5FF), Color(0xFF79D8F2)),
        ThemeSwatch(AppThemePreset.DOTA_BETA, R.string.theme_dota_beta, Color(0xFF0B0E11), Color(0xFFE6B84C), Color(0xFF3CE87B), Color(0xFFFF6154), isTest = true),
        ThemeSwatch(AppThemePreset.MORPHLING_TIDE, R.string.theme_morphling_tide, Color(0xFF071018), Color(0xFF4FD1FF), Color(0xFF34EAB9), Color(0xFF7CA8FF)),
        ThemeSwatch(AppThemePreset.CYBER_NEON, R.string.theme_cyber_neon, Color(0xFF0B0714), Color(0xFFF472B6), Color(0xFFA78BFA), Color(0xFF38BDF8)),
        ThemeSwatch(AppThemePreset.EMERALD_FOREST, R.string.theme_emerald_forest, Color(0xFF08110D), Color(0xFF34D399), Color(0xFFA3E635), Color(0xFF5EEAD4)),
        ThemeSwatch(AppThemePreset.CRIMSON_RUBY, R.string.theme_crimson_ruby, Color(0xFF120A0C), Color(0xFFFB7185), Color(0xFFFB923C), Color(0xFFFBBF24)),
        ThemeSwatch(AppThemePreset.AMOLED_MONO, R.string.theme_amoled_mono, Color(0xFF000000), Color(0xFFE2E8F0), Color(0xFF94A3B8), Color(0xFF38BDF8)),
        ThemeSwatch(AppThemePreset.SYSTEM_DYNAMIC, R.string.theme_system_dynamic, Color(0xFF1A1E2E), Color(0xFF8AB4F8), Color(0xFF81C995), Color(0xFFFDD663)),
    )
}
