package com.kendoxion.kx3ag.ui.theme

import android.os.Build
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.contentColorFor
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.BlurredEdgeTreatment
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.kendoxion.kx3ag.data.settings.ChatDensity
import com.kendoxion.kx3ag.data.settings.Kx3GlassMode
import com.kendoxion.kx3ag.data.settings.ProgressBarStyle

@Immutable
data class Kx3StatusColors(
    val success: Color,
    val warning: Color,
)

val StatusDark = Kx3StatusColors(
    success = Color(0xFF83D69F),
    warning = Color(0xFFF0C97A),
)

val StatusLight = Kx3StatusColors(
    success = Color(0xFF157A3E),
    warning = Color(0xFF9A6A00),
)

@Immutable
data class Kx3GlassStyle(
    val mode: Kx3GlassMode = Kx3GlassMode.OFF,
    val surface: Color = ObsidianOpaqueFallback,
    val transparency: Float = 0.5f,
    val isDark: Boolean = true,
) {
    val isActive: Boolean get() = mode != Kx3GlassMode.OFF
}

val ObsidianOpaqueFallback = Color(0xFF0A0D0B)

/** Avoid expensive blur/shader decoration on low-RAM devices and battery saver mode. */
val LocalLiteEffects = staticCompositionLocalOf { false }

/** Active progress bar visual style (squiggly animated wave vs razor-clean flat sweep). */
val LocalProgressBarStyle = staticCompositionLocalOf { ProgressBarStyle.SQUIGGLY }

/** Active glass rendering style resolved against SDK & device constraints. */
val LocalKx3Glass = staticCompositionLocalOf { Kx3GlassStyle() }

/** Chat layout spacing density from Appearance settings. */
val LocalChatDensity = staticCompositionLocalOf { ChatDensity.BALANCED }

/** Semantic status colors (success/warning) calibrated for OLED dark and crisp light themes. */
val LocalStatusColors = staticCompositionLocalOf { StatusDark }

/**
 * Computes calibrated fill opacity for a glass surface.
 * Midpoint (0.5f) preserves the tuned obsidian translucency; 0f approaches solid matte, 1f approaches airy glass
 * while keeping foreground typography legible.
 */
fun kx3GlassFillAlpha(base: Float, transparency: Float, mode: Kx3GlassMode): Float {
    if (mode == Kx3GlassMode.OFF) return 1f
    val level = if (transparency.isFinite()) transparency.coerceIn(0f, 1f) else 0.5f
    val raw = if (level <= 0.5f) {
        1f + (base - 1f) * level * 2f
    } else {
        base * (1f - (level - 0.5f) * 0.92f)
    }
    val minFloor = if (mode == Kx3GlassMode.LIQUID) 0.42f else 0.54f
    return raw.coerceIn(minFloor, 0.98f)
}

/**
 * Pure Compose OLED Glass Surface:
 * - On API 31+ when FROSTED or LIQUID is active (and not in Lite Effects mode), renders an internal
 *   RenderEffect-blurred ambient frosted layer + top-lit specular sheen + gradient hairline border,
 *   while keeping all foreground content 100% razor-sharp.
 * - On API < 31, Lite Effects mode, or Kx3GlassMode.OFF, falls back cleanly to a crisp OLED opaque surface.
 */
@Composable
fun Kx3GlassSurface(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(20.dp),
    color: Color = MaterialTheme.colorScheme.surfaceContainer,
    contentColor: Color = contentColorFor(color),
    tonalElevation: Dp = 0.dp,
    shadowElevation: Dp = 0.dp,
    border: BorderStroke? = null,
    accentBorder: Color? = null,
    chrome: Boolean = false,
    content: @Composable BoxScope.() -> Unit,
) {
    val glass = LocalKx3Glass.current
    val lite = LocalLiteEffects.current
    val useGlass = glass.isActive && !lite
    val resolvedBorder = border ?: defaultGlassBorder(
        glass = glass,
        useGlass = useGlass,
        surfaceColor = color,
        accentBorder = accentBorder,
        chrome = chrome,
    )
    val baseFill = resolvedBaseFill(color, glass, useGlass, chrome)

    Surface(
        modifier = modifier,
        shape = shape,
        color = if (useGlass) Color.Transparent else baseFill,
        contentColor = contentColor,
        tonalElevation = if (useGlass) 0.dp else tonalElevation,
        shadowElevation = shadowElevation,
        border = resolvedBorder,
    ) {
        GlassSurfaceBody(
            shape = shape,
            baseColor = color,
            glass = glass,
            useGlass = useGlass,
            chrome = chrome,
            content = content,
        )
    }
}

@Composable
fun Kx3GlassSurface(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    shape: Shape = RoundedCornerShape(20.dp),
    color: Color = MaterialTheme.colorScheme.surfaceContainer,
    contentColor: Color = contentColorFor(color),
    tonalElevation: Dp = 0.dp,
    shadowElevation: Dp = 0.dp,
    border: BorderStroke? = null,
    accentBorder: Color? = null,
    interactionSource: MutableInteractionSource? = null,
    chrome: Boolean = false,
    content: @Composable BoxScope.() -> Unit,
) {
    val glass = LocalKx3Glass.current
    val lite = LocalLiteEffects.current
    val useGlass = glass.isActive && !lite
    val resolvedBorder = border ?: defaultGlassBorder(
        glass = glass,
        useGlass = useGlass,
        surfaceColor = color,
        accentBorder = accentBorder,
        chrome = chrome,
    )
    val baseFill = resolvedBaseFill(color, glass, useGlass, chrome)

    Surface(
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        shape = shape,
        color = if (useGlass) Color.Transparent else baseFill,
        contentColor = contentColor,
        tonalElevation = if (useGlass) 0.dp else tonalElevation,
        shadowElevation = shadowElevation,
        border = resolvedBorder,
        interactionSource = interactionSource,
    ) {
        GlassSurfaceBody(
            shape = shape,
            baseColor = color,
            glass = glass,
            useGlass = useGlass,
            chrome = chrome,
            content = content,
        )
    }
}

@Composable
private fun GlassSurfaceBody(
    shape: Shape,
    baseColor: Color,
    glass: Kx3GlassStyle,
    useGlass: Boolean,
    chrome: Boolean,
    content: @Composable BoxScope.() -> Unit,
) {
    if (!useGlass) {
        Box(content = content)
        return
    }
    val colors = MaterialTheme.colorScheme
    val liquid = glass.mode == Kx3GlassMode.LIQUID
    val isDark = glass.isDark
    val defaultOpacity = when {
        chrome && liquid -> if (isDark) 0.72f else 0.76f
        chrome -> if (isDark) 0.82f else 0.84f
        liquid -> if (isDark) 0.64f else 0.72f
        else -> if (isDark) 0.78f else 0.82f
    }
    val fillAlpha = kx3GlassFillAlpha(defaultOpacity, glass.transparency, glass.mode)
    val fillTint = baseColor.copy(alpha = fillAlpha)
    val topSheenAlpha = when {
        chrome && liquid -> if (isDark) 0.16f else 0.48f
        chrome -> if (isDark) 0.11f else 0.36f
        liquid -> if (isDark) 0.10f else 0.30f
        else -> if (isDark) 0.06f else 0.22f
    }
    val bottomCausticAlpha = if (liquid) {
        if (isDark) 0.09f else 0.16f
    } else {
        if (isDark) 0.03f else 0.06f
    }

    val specularBrush = Brush.verticalGradient(
        0f to Color.White.copy(alpha = topSheenAlpha),
        0.34f to Color.Transparent,
        0.78f to Color.Transparent,
        1f to colors.primary.copy(alpha = bottomCausticAlpha),
    )

    Box(modifier = Modifier.clip(shape)) {
        // Internal backdrop tint layer blurred on Android 12+ (never affects foreground text/controls)
        val frostModifier = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val blurRadius = if (liquid) 18.dp else 12.dp
            Modifier
                .matchParentSize()
                .background(fillTint)
                .blur(radius = blurRadius, edgeTreatment = BlurredEdgeTreatment.Rectangle)
        } else {
            Modifier
                .matchParentSize()
                .background(fillTint)
        }
        Box(modifier = frostModifier)
        // Top-lit specular sheen + subtle primary caustic edge
        Box(
            modifier = Modifier
                .matchParentSize()
                .background(specularBrush),
        )
        content()
    }
}

@Composable
private fun resolvedBaseFill(
    color: Color,
    glass: Kx3GlassStyle,
    useGlass: Boolean,
    chrome: Boolean,
): Color {
    if (useGlass) return color
    // In OFF / Lite mode on dark OLED chrome, keep pitch obsidian opaque surface
    return if (chrome && glass.isDark && color.luminance() < 0.08f) {
        ObsidianOpaqueFallback
    } else {
        color
    }
}

@Composable
private fun defaultGlassBorder(
    glass: Kx3GlassStyle,
    useGlass: Boolean,
    surfaceColor: Color,
    accentBorder: Color?,
    chrome: Boolean,
): BorderStroke? {
    val colors = MaterialTheme.colorScheme
    val isDark = glass.isDark
    if (useGlass) {
        val liquid = glass.mode == Kx3GlassMode.LIQUID
        val topHighlight = Color.White.copy(
            alpha = when {
                chrome && liquid -> if (isDark) 0.34f else 0.80f
                chrome -> if (isDark) 0.24f else 0.65f
                liquid -> if (isDark) 0.20f else 0.52f
                else -> if (isDark) 0.14f else 0.38f
            },
        )
        val midTint = (accentBorder ?: colors.primary).copy(
            alpha = when {
                accentBorder != null -> 0.44f
                chrome -> 0.22f
                liquid -> 0.18f
                else -> 0.12f
            },
        )
        val bottomEdge = if (isDark) {
            colors.outlineVariant.copy(alpha = if (chrome) 0.55f else 0.42f)
        } else {
            colors.outlineVariant.copy(alpha = 0.45f)
        }
        return BorderStroke(
            width = 1.dp,
            brush = Brush.verticalGradient(listOf(topHighlight, midTint, bottomEdge)),
        )
    }
    if (accentBorder != null) {
        return BorderStroke(1.dp, accentBorder.copy(alpha = 0.55f))
    }
    return if (isDark && (chrome || surfaceColor.luminance() < 0.08f)) {
        BorderStroke(1.dp, colors.outlineVariant.copy(alpha = if (chrome) 0.72f else 0.58f))
    } else {
        null
    }
}
