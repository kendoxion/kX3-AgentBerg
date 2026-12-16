package com.kendoxion.kx3ag.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Expand_more
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics

private val AetherBlockShape = RoundedCornerShape(16.dp)

@Composable
fun ExpandableBlock(
    title: String,
    modifier: Modifier = Modifier,
    leading: (@Composable () -> Unit)? = null,
    initiallyExpanded: Boolean = false,
    isActive: Boolean = false,
    trailing: (@Composable () -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    var expanded by rememberSaveable { mutableStateOf(initiallyExpanded) }
    val haptics = rememberHaptics()
    val reveal = animateReveal(expanded)
    val colors = MaterialTheme.colorScheme
    val tint = if (isActive) colors.onSurface else colors.onSurfaceVariant

    Surface(
        shape = AetherBlockShape,
        color = colors.surfaceContainerLow,
        border = BorderStroke(
            width = 1.dp,
            color = if (isActive) colors.primary.copy(alpha = 0.42f) else colors.outlineVariant.copy(alpha = 0.55f),
        ),
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp)) {
            val header: @Composable (Modifier) -> Unit = { headerModifier ->
                Row(
                    modifier = headerModifier
                        .clip(MaterialTheme.shapes.small)
                        .clickable {
                            haptics.tick()
                            expanded = !expanded
                        }
                        .padding(vertical = HEADER_VERTICAL_PADDING),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    leading?.invoke()
                    Text(
                        title,
                        style = MaterialTheme.typography.labelLarge,
                        color = tint,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    Icon(
                        MaterialSymbols.Rounded.Expand_more,
                        contentDescription = stringResource(if (expanded) R.string.common_collapse else R.string.common_expand),
                        tint = tint,
                        modifier = Modifier.size(CHEVRON_SIZE).graphicsLayer { rotationZ = HALF_TURN * reveal.value },
                    )
                }
            }
            if (trailing == null) {
                header(Modifier.fillMaxWidth())
            } else {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    header(Modifier.weight(1f))
                    trailing()
                }
            }
            if (isActive) {
                AetherWavyProgressBar(modifier = Modifier.padding(top = 2.dp, bottom = 6.dp))
            }
            Collapsible(reveal) {
                QuoteRail(Modifier.padding(top = 4.dp, bottom = 8.dp)) { content() }
            }
        }
    }
}

@Composable
fun QuoteRail(modifier: Modifier = Modifier, color: Color = MaterialTheme.colorScheme.outlineVariant, content: @Composable () -> Unit) {
    Row(modifier.height(IntrinsicSize.Min)) {
        Box(
            Modifier
                .padding(start = RAIL_INSET)
                .width(RAIL_WIDTH)
                .fillMaxHeight()
                .clip(CircleShape)
                .background(color),
        )
        Box(Modifier.padding(start = RAIL_GAP).weight(1f)) { content() }
    }
}

private const val HALF_TURN = 180f
private val HEADER_VERTICAL_PADDING = 6.dp
private val CHEVRON_SIZE = 18.dp
private val RAIL_INSET = 7.dp
private val RAIL_WIDTH = 2.dp
private val RAIL_GAP = 14.dp
