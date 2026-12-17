package com.kendoxion.kx3ag.feature.settings

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.material3.toPath
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Matrix
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.graphics.shapes.Morph
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Chevron_right
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont

/** Outer corner of an expressive segmented panel, and tight inner corner between neighbouring rows. */
internal val SettingsOuterCorner = 24.dp
internal val SettingsInnerCorner = 6.dp
internal val SettingsSegmentGap = 2.dp

internal data class SegmentPosition(val index: Int, val count: Int)

internal val LocalSegmentPosition = compositionLocalOf<SegmentPosition?> { null }

internal fun expressiveSegmentShape(index: Int, count: Int): Shape {
    val top = if (index == 0) SettingsOuterCorner else SettingsInnerCorner
    val bottom = if (index == count - 1) SettingsOuterCorner else SettingsInnerCorner
    return RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom)
}

internal enum class ExpressiveTone { PRIMARY, SECONDARY, TERTIARY, NEUTRAL }

private val expressivePolygons = listOf(
    MaterialShapes.Clover4Leaf,
    MaterialShapes.Cookie4Sided,
    MaterialShapes.Cookie6Sided,
    MaterialShapes.Cookie7Sided,
    MaterialShapes.Bun,
    MaterialShapes.Ghostish,
)

/**
 * Single row inside an expressive segmented group.
 * Pressing or selecting physically morphs its tight 6dp inner corners out to 24dp using
 * Material 3 expressive fastSpatialSpec spring physics, rendered on a crisp OLED [Kx3GlassSurface].
 */
@Composable
internal fun ExpressiveSegment(
    index: Int,
    count: Int,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    selected: Boolean = false,
    color: Color = MaterialTheme.colorScheme.surfaceContainer,
    contentColor: Color = Color.Unspecified,
    accentBorder: Color? = null,
    interactionSource: MutableInteractionSource? = null,
    content: @Composable () -> Unit,
) {
    val interaction = interactionSource ?: remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val rounded = pressed || selected
    val spec = MaterialTheme.motionScheme.fastSpatialSpec<Dp>()
    val topCorner by animateDpAsState(
        targetValue = if (rounded || index == 0) SettingsOuterCorner else SettingsInnerCorner,
        animationSpec = spec,
        label = "segTop",
    )
    val bottomCorner by animateDpAsState(
        targetValue = if (rounded || index == count - 1) SettingsOuterCorner else SettingsInnerCorner,
        animationSpec = spec,
        label = "segBottom",
    )
    val scale by animateFloatAsState(
        targetValue = if (pressed && onClick != null) 0.988f else 1f,
        animationSpec = spring(dampingRatio = 0.72f, stiffness = 700f),
        label = "segScale",
    )
    val t = topCorner.coerceAtLeast(0.dp)
    val b = bottomCorner.coerceAtLeast(0.dp)
    val shape = RoundedCornerShape(topStart = t, topEnd = t, bottomStart = b, bottomEnd = b)

    val scheme = MaterialTheme.colorScheme
    val fill by animateColorAsState(
        targetValue = if (selected) scheme.secondaryContainer else color,
        animationSpec = MaterialTheme.motionScheme.defaultEffectsSpec(),
        label = "segFill",
    )
    val onFill by animateColorAsState(
        targetValue = when {
            selected -> scheme.onSecondaryContainer
            contentColor != Color.Unspecified -> contentColor
            else -> scheme.onSurface
        },
        animationSpec = MaterialTheme.motionScheme.defaultEffectsSpec(),
        label = "segOnFill",
    )

    val rowModifier = modifier.fillMaxWidth().graphicsLayer { scaleX = scale; scaleY = scale }
    if (onClick != null) {
        Kx3GlassSurface(
            onClick = onClick,
            modifier = rowModifier,
            shape = shape,
            color = fill,
            contentColor = onFill,
            accentBorder = if (selected) scheme.primary else accentBorder,
            interactionSource = interaction,
        ) { content() }
    } else {
        Kx3GlassSurface(
            modifier = rowModifier,
            shape = shape,
            color = fill,
            contentColor = onFill,
            accentBorder = accentBorder,
        ) { content() }
    }
}

/**
 * Tonal badge resting in an expressive polygon silhouette that morphs smoothly into a circle
 * with a subtle turn while its row is held, drawn strictly in draw phase (zero layout thrash).
 */
@Composable
internal fun ExpressiveMorphBadge(
    seed: Int,
    icon: ImageVector,
    pressed: Boolean,
    modifier: Modifier = Modifier,
    tone: ExpressiveTone = ExpressiveTone.PRIMARY,
    size: Dp = 42.dp,
) {
    val scheme = MaterialTheme.colorScheme
    val (fill, tint) = when (tone) {
        ExpressiveTone.PRIMARY -> scheme.primaryContainer to scheme.onPrimaryContainer
        ExpressiveTone.SECONDARY -> scheme.secondaryContainer to scheme.onSecondaryContainer
        ExpressiveTone.TERTIARY -> scheme.tertiaryContainer to scheme.onTertiaryContainer
        ExpressiveTone.NEUTRAL -> scheme.surfaceContainerHighest to scheme.onSurfaceVariant
    }
    val polygon = expressivePolygons[Math.floorMod(seed, expressivePolygons.size)]
    val morph = remember(polygon) { Morph(polygon, MaterialShapes.Circle) }
    val progress = remember { Animatable(0f) }
    val spec = MaterialTheme.motionScheme.fastSpatialSpec<Float>()
    LaunchedEffect(pressed) { progress.animateTo(if (pressed) 1f else 0f, spec) }

    Box(
        modifier = modifier.size(size).drawWithCache {
            val path = Path()
            val matrix = Matrix()
            onDrawBehind {
                val p = progress.value
                morph.toPath(p.coerceIn(0f, 1f), path)
                matrix.reset()
                matrix.scale(this.size.width, this.size.height)
                path.transform(matrix)
                rotate(28f * p) { drawPath(path, fill) }
            }
        },
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(size * 0.48f))
    }
}

/**
 * Connected expressive toggle button group for compact 2–4 option selectors.
 * Uses Material 3 Expressive [ToggleButton] + [ButtonGroupDefaults] connected shapes.
 */
@Composable
internal fun <T> ExpressiveChoiceGroup(
    options: List<Pair<T, String>>,
    selected: (T) -> Boolean,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
    ) {
        options.forEachIndexed { index, (value, label) ->
            val checked = selected(value)
            ToggleButton(
                checked = checked,
                onCheckedChange = { if (!checked) onSelect(value) },
                modifier = Modifier.weight(1f).semantics { role = Role.RadioButton },
                enabled = enabled,
                shapes = when {
                    options.size == 1 -> ToggleButtonDefaults.shapesFor(ToggleButtonDefaults.MinHeight)
                    index == 0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                    index == options.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                    else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                },
                colors = ToggleButtonDefaults.toggleButtonColors(
                    containerColor = scheme.surfaceContainerHigh,
                    contentColor = scheme.onSurfaceVariant,
                    checkedContainerColor = scheme.primaryContainer,
                    checkedContentColor = scheme.onPrimaryContainer,
                ),
                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 10.dp),
            ) {
                Text(
                    text = label,
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = if (checked) FontWeight.Bold else FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
internal fun ExpressiveNavRow(
    seed: Int,
    tone: ExpressiveTone,
    icon: ImageVector,
    title: String,
    subtitle: String?,
    index: Int,
    count: Int,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val nudge = remember { Animatable(0f) }
    val direction = if (LocalLayoutDirection.current == LayoutDirection.Rtl) -1f else 1f
    val spec = MaterialTheme.motionScheme.fastSpatialSpec<Float>()
    LaunchedEffect(pressed) { nudge.animateTo(if (pressed) 1f else 0f, spec) }

    ExpressiveSegment(
        index = index,
        count = count,
        modifier = modifier,
        onClick = onClick,
        interactionSource = interaction,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 66.dp)
                .padding(start = 14.dp, end = 12.dp, top = 11.dp, bottom = 11.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            ExpressiveMorphBadge(
                seed = seed,
                icon = icon,
                pressed = pressed,
                tone = tone,
            )
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleMediumEmphasized,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (!subtitle.isNullOrBlank()) {
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Icon(
                imageVector = MaterialSymbols.Rounded.Chevron_right,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier
                    .size(20.dp)
                    .graphicsLayer { translationX = direction * nudge.value * 4.dp.toPx() },
            )
        }
    }
}

@Composable
internal fun ExpressiveStatusPill(
    text: String,
    ok: Boolean,
    modifier: Modifier = Modifier,
    warning: Boolean = false,
) {
    val statusColors = LocalStatusColors.current
    val scheme = MaterialTheme.colorScheme
    val (bg, fg) = when {
        ok -> statusColors.success.copy(alpha = 0.16f) to statusColors.success
        warning -> statusColors.warning.copy(alpha = 0.18f) to statusColors.warning
        else -> scheme.errorContainer.copy(alpha = 0.55f) to scheme.error
    }
    Box(
        modifier = modifier.background(bg, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = text,
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 3.dp),
            maxLines = 1,
            style = MaterialTheme.typography.labelSmall.copy(
                fontFamily = TacticalMonoFont,
                fontWeight = FontWeight.Bold,
            ),
            color = fg,
        )
    }
}
