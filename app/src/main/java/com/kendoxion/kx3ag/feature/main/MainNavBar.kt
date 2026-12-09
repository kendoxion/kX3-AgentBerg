package com.kendoxion.kx3ag.feature.main

import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Edit_square
import com.composables.icons.materialsymbols.rounded.Folder_open
import com.composables.icons.materialsymbols.rounded.Forum
import com.composables.icons.materialsymbols.rounded.Settings
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.ui.theme.LayoutMotion

enum class MainTab(@StringRes val label: Int, val icon: ImageVector) {
    CHATS(R.string.home_title, MaterialSymbols.Rounded.Forum),
    FILES(R.string.files_title, MaterialSymbols.Rounded.Folder_open),
    SETTINGS(R.string.settings_title, MaterialSymbols.Rounded.Settings),
}

val MainNavBarClearance = 108.dp

private val DOCK_HEIGHT = 60.dp
private val GLASS_SPRING = spring<Float>(dampingRatio = 0.72f, stiffness = 550f)

/**
 * Centered Liquid Glass floating bottom dock: translucent frosted pill with specular highlight
 * and aligned Chats / Files / Settings controls + symmetric glass New Chat action button.
 */
@Composable
fun MainNavBar(
    selected: MainTab,
    expanded: Boolean,
    onSelect: (MainTab) -> Unit,
    onNewChat: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MaterialTheme.colorScheme
    val isDark = colors.surface.luminance() < 0.5f
    val glassFill = if (isDark) colors.surfaceContainerHigh.copy(alpha = 0.58f) else colors.surface.copy(alpha = 0.72f)
    val glassHighlight = Brush.verticalGradient(
        colors = listOf(
            Color.White.copy(alpha = if (isDark) 0.20f else 0.55f),
            Color.White.copy(alpha = if (isDark) 0.03f else 0.12f),
            Color.White.copy(alpha = if (isDark) 0.08f else 0.25f),
        ),
    )
    val glassBorder = Brush.verticalGradient(
        colors = listOf(
            Color.White.copy(alpha = if (isDark) 0.36f else 0.75f),
            colors.primary.copy(alpha = 0.22f),
            Color.White.copy(alpha = if (isDark) 0.12f else 0.35f),
        ),
    )

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        modifier = modifier,
    ) {
        AnimatedVisibility(
            visible = expanded,
            enter = fadeIn() + expandHorizontally(LayoutMotion.settle()),
            exit = fadeOut() + shrinkHorizontally(LayoutMotion.settle()),
        ) {
            Surface(
                shape = CircleShape,
                color = glassFill,
                border = BorderStroke(1.dp, glassBorder),
                shadowElevation = 12.dp,
                modifier = Modifier.height(DOCK_HEIGHT),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    modifier = Modifier
                        .fillMaxHeight()
                        .background(glassHighlight)
                        .padding(horizontal = 6.dp, vertical = 6.dp),
                ) {
                    MainTab.entries.forEach { tab ->
                        LiquidTabButton(
                            tab = tab,
                            checked = tab == selected,
                            isDark = isDark,
                            onClick = { onSelect(tab) },
                        )
                    }
                }
            }
        }

        LiquidGlassActionButton(
            isDark = isDark,
            glassBorder = glassBorder,
            onClick = onNewChat,
        )
    }
}

@Composable
private fun LiquidTabButton(
    tab: MainTab,
    checked: Boolean,
    isDark: Boolean,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.94f else 1f, GLASS_SPRING, label = "tabScale")
    val pillColor by animateColorAsState(
        targetValue = if (checked) {
            colors.primary.copy(alpha = if (isDark) 0.26f else 0.20f)
        } else {
            Color.Transparent
        },
        label = "tabPillColor",
    )
    val contentColor by animateColorAsState(
        targetValue = if (checked) colors.primary else colors.onSurfaceVariant,
        label = "tabContentColor",
    )
    val borderStroke = if (checked) {
        BorderStroke(1.dp, colors.primary.copy(alpha = 0.55f))
    } else {
        null
    }

    Surface(
        shape = CircleShape,
        color = pillColor,
        border = borderStroke,
        modifier = Modifier
            .fillMaxHeight()
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .clip(CircleShape)
            .clickable(
                interactionSource = interaction,
                indication = null,
                role = Role.Tab,
                onClick = onClick,
            ),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
            modifier = Modifier.padding(horizontal = if (checked) 15.dp else 14.dp),
        ) {
            Icon(
                imageVector = tab.icon,
                contentDescription = stringResource(tab.label),
                tint = contentColor,
                modifier = Modifier.size(21.dp),
            )
            AnimatedVisibility(
                visible = checked,
                enter = fadeIn() + expandHorizontally(LayoutMotion.settle()),
                exit = fadeOut() + shrinkHorizontally(LayoutMotion.settle()),
            ) {
                Text(
                    text = stringResource(tab.label),
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.Bold,
                    color = contentColor,
                    maxLines = 1,
                    modifier = Modifier.padding(start = 7.dp),
                )
            }
        }
    }
}

@Composable
private fun LiquidGlassActionButton(
    isDark: Boolean,
    glassBorder: Brush,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.92f else 1f, GLASS_SPRING, label = "fabScale")
    val tintBrush = Brush.linearGradient(
        colors = listOf(
            colors.primary.copy(alpha = if (isDark) 0.88f else 0.92f),
            colors.secondary.copy(alpha = if (isDark) 0.78f else 0.85f),
        ),
    )

    Surface(
        shape = CircleShape,
        color = Color.Transparent,
        border = BorderStroke(1.dp, glassBorder),
        shadowElevation = 12.dp,
        modifier = Modifier
            .size(DOCK_HEIGHT)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .clip(CircleShape)
            .clickable(
                interactionSource = interaction,
                indication = null,
                role = Role.Button,
                onClickLabel = stringResource(R.string.home_new_chat),
                onClick = onClick,
            ),
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .background(tintBrush)
                .background(
                    Brush.verticalGradient(
                        listOf(Color.White.copy(alpha = 0.28f), Color.Transparent),
                    ),
                ),
        ) {
            Icon(
                imageVector = MaterialSymbols.Rounded.Edit_square,
                contentDescription = stringResource(R.string.home_new_chat),
                tint = colors.onPrimary,
                modifier = Modifier.size(23.dp),
            )
        }
    }
}
