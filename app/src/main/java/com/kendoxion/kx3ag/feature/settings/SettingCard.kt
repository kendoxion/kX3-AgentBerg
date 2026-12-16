package com.kendoxion.kx3ag.feature.settings

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.kendoxion.kx3ag.ui.components.ShapeBadge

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
    val container by animateColorAsState(if (selected) colors.secondaryContainer else colors.surfaceContainer, label = "setting-card")
    val summaryTint = summaryColor ?: if (selected) colors.onSecondaryContainer.copy(alpha = SELECTED_SUMMARY_ALPHA) else colors.onSurfaceVariant
    val hairlineBorder = if (colors.surfaceContainer.luminance() < 0.08f) {
        BorderStroke(1.dp, colors.outlineVariant.copy(alpha = 0.55f))
    } else {
        null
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
        val interactions = remember { MutableInteractionSource() }
        val pressed by interactions.collectIsPressedAsState()
        val pressScale by animateFloatAsState(
            targetValue = if (pressed) 0.985f else 1f,
            animationSpec = spring(dampingRatio = 0.72f, stiffness = 700f),
            label = "setting-card-scale",
        )
        Surface(
            onClick = onClick,
            shape = shape,
            color = container,
            border = hairlineBorder,
            interactionSource = interactions,
            modifier = modifier.fillMaxWidth().graphicsLayer { scaleX = pressScale; scaleY = pressScale },
            content = content,
        )
    } else {
        Surface(shape = shape, color = container, border = hairlineBorder, modifier = modifier.fillMaxWidth(), content = content)
    }
}

private val BADGE_SIZE = 32.dp
private val CARD_PADDING = 16.dp
private val CARD_PADDING_VERTICAL = 12.dp
private val CONTENT_GAP = 12.dp
private val TRAILING_GAP = 8.dp
private val BELOW_GAP = 8.dp
private const val SELECTED_SUMMARY_ALPHA = 0.8f
