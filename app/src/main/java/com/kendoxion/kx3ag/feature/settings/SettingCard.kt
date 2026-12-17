package com.kendoxion.kx3ag.feature.settings

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.kendoxion.kx3ag.ui.components.ShapeBadge
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface

@Composable
internal fun SettingCard(
    icon: ImageVector,
    title: String,
    modifier: Modifier = Modifier,
    summary: String? = null,
    summaryMaxLines: Int = Int.MAX_VALUE,
    summaryColor: Color? = null,
    shape: Shape = MaterialTheme.shapes.extraLarge,
    badgeContainer: Color = MaterialTheme.colorScheme.primaryContainer,
    badgeContent: Color = MaterialTheme.colorScheme.onPrimaryContainer,
    selected: Boolean = false,
    indentBelow: Boolean = true,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
    below: (@Composable ColumnScope.() -> Unit)? = null,
) {
    val colors = MaterialTheme.colorScheme
    val segmentPos = LocalSegmentPosition.current
    val interactions = remember { MutableInteractionSource() }
    val pressed by interactions.collectIsPressedAsState()
    val container by animateColorAsState(
        targetValue = if (selected) colors.secondaryContainer else colors.surfaceContainer,
        animationSpec = MaterialTheme.motionScheme.defaultEffectsSpec(),
        label = "setting-card",
    )
    val summaryTint = summaryColor ?: if (selected) colors.onSecondaryContainer.copy(alpha = SELECTED_SUMMARY_ALPHA) else colors.onSurfaceVariant

    val resolvedShape: Shape = if (segmentPos != null) {
        val round = (pressed && onClick != null) || selected
        val spec = MaterialTheme.motionScheme.fastSpatialSpec<Dp>()
        val top by animateDpAsState(
            targetValue = if (round || segmentPos.index == 0) SettingsOuterCorner else SettingsInnerCorner,
            animationSpec = spec,
            label = "cardTopCorner",
        )
        val bottom by animateDpAsState(
            targetValue = if (round || segmentPos.index == segmentPos.count - 1) SettingsOuterCorner else SettingsInnerCorner,
            animationSpec = spec,
            label = "cardBottomCorner",
        )
        RoundedCornerShape(
            topStart = top.coerceAtLeast(0.dp),
            topEnd = top.coerceAtLeast(0.dp),
            bottomStart = bottom.coerceAtLeast(0.dp),
            bottomEnd = bottom.coerceAtLeast(0.dp),
        )
    } else {
        shape
    }

    val belowContent: (@Composable () -> Unit)? = below?.let { block -> { Column(Modifier.fillMaxWidth().padding(top = BELOW_GAP), content = block) } }
    val content: @Composable () -> Unit = {
        Column(Modifier.padding(horizontal = CARD_PADDING, vertical = CARD_PADDING_VERTICAL)) {
            Row(horizontalArrangement = Arrangement.spacedBy(CONTENT_GAP), verticalAlignment = Alignment.Top) {
                ShapeBadge(icon, size = BADGE_SIZE, containerColor = badgeContainer, contentColor = badgeContent)
                Column(Modifier.weight(1f)) {
                    Row(
                        modifier = Modifier.fillMaxWidth().heightIn(min = BADGE_SIZE),
                        horizontalArrangement = Arrangement.spacedBy(TRAILING_GAP),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(title, style = MaterialTheme.typography.titleMediumEmphasized, modifier = Modifier.weight(1f))
                        trailing?.invoke()
                    }
                    summary?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = summaryTint, maxLines = summaryMaxLines, overflow = TextOverflow.Ellipsis) }
                    if (indentBelow) belowContent?.invoke()
                }
            }
            if (!indentBelow) belowContent?.invoke()
        }
    }

    if (onClick != null) {
        val pressScale by animateFloatAsState(
            targetValue = if (pressed) 0.986f else 1f,
            animationSpec = spring(dampingRatio = 0.72f, stiffness = 700f),
            label = "setting-card-scale",
        )
        Kx3GlassSurface(
            onClick = onClick,
            shape = resolvedShape,
            color = container,
            accentBorder = if (selected) colors.primary else null,
            interactionSource = interactions,
            modifier = modifier.fillMaxWidth().graphicsLayer { scaleX = pressScale; scaleY = pressScale },
        ) { content() }
    } else {
        Kx3GlassSurface(
            shape = resolvedShape,
            color = container,
            accentBorder = if (selected) colors.primary else null,
            modifier = modifier.fillMaxWidth(),
        ) { content() }
    }
}

private val BADGE_SIZE = 34.dp
private val CARD_PADDING = 16.dp
private val CARD_PADDING_VERTICAL = 12.dp
private val CONTENT_GAP = 12.dp
private val TRAILING_GAP = 8.dp
private val BELOW_GAP = 8.dp
private const val SELECTED_SUMMARY_ALPHA = 0.8f
