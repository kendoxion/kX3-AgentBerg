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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Edit_square
import com.composables.icons.materialsymbols.rounded.Folder_open
import com.composables.icons.materialsymbols.rounded.Forum
import com.composables.icons.materialsymbols.rounded.Settings
import com.composables.icons.materialsymbols.rounded.Shield
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.ui.theme.LayoutMotion
import com.kendoxion.kx3ag.ui.theme.TacticalDisplayFont

enum class MainTab(@StringRes val label: Int, val icon: ImageVector) {
    CHATS(R.string.home_title, MaterialSymbols.Rounded.Forum),
    FILES(R.string.files_title, MaterialSymbols.Rounded.Folder_open),
    HEROES(R.string.nav_heroes, MaterialSymbols.Rounded.Shield),
    SETTINGS(R.string.settings_title, MaterialSymbols.Rounded.Settings),
}

val MainNavBarClearance = 104.dp

private val DOCK_HEIGHT = 62.dp
private val GLASS_SPRING = spring<Float>(dampingRatio = 0.72f, stiffness = 550f)

/**
 * Symmetric Liquid Glass floating bottom dock:
 * [Chats] [Files] — [ ГЕРОИ (Dota 2 engraved Serif centerpiece) ] — [Settings] [New Chat]
 * Mathematically balanced around the central Dota 2 HEROES button on every phone width.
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
    val isDark = colors.surface.luminance() < 0.5f || selected == MainTab.HEROES
    val glassFill = if (isDark) Color(0x9E0E1420) else colors.surface.copy(alpha = 0.76f)
    val glassHighlight = Brush.verticalGradient(
        colors = listOf(
            Color.White.copy(alpha = if (isDark) 0.18f else 0.58f),
            Color.White.copy(alpha = if (isDark) 0.02f else 0.12f),
            Color.White.copy(alpha = if (isDark) 0.08f else 0.24f),
        ),
    )
    val glassBorder = Brush.verticalGradient(
        colors = listOf(
            Color.White.copy(alpha = if (isDark) 0.34f else 0.78f),
            if (selected == MainTab.HEROES) Color(0x88F5B841) else colors.primary.copy(alpha = 0.26f),
            Color.White.copy(alpha = if (isDark) 0.12f else 0.36f),
        ),
    )

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
        modifier = modifier,
    ) {
        Surface(
            shape = CircleShape,
            color = glassFill,
            border = BorderStroke(1.dp, glassBorder),
            shadowElevation = 14.dp,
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
                AnimatedVisibility(
                    visible = expanded,
                    enter = fadeIn() + expandHorizontally(LayoutMotion.settle()),
                    exit = fadeOut() + shrinkHorizontally(LayoutMotion.settle()),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier.fillMaxHeight(),
                    ) {
                        LiquidIconTabButton(
                            tab = MainTab.CHATS,
                            checked = selected == MainTab.CHATS,
                            isDark = isDark,
                            onClick = { onSelect(MainTab.CHATS) },
                        )
                        LiquidIconTabButton(
                            tab = MainTab.FILES,
                            checked = selected == MainTab.FILES,
                            isDark = isDark,
                            onClick = { onSelect(MainTab.FILES) },
                        )
                        DotaHeroesCenterButton(
                            checked = selected == MainTab.HEROES,
                            onClick = { onSelect(MainTab.HEROES) },
                        )
                        LiquidIconTabButton(
                            tab = MainTab.SETTINGS,
                            checked = selected == MainTab.SETTINGS,
                            isDark = isDark,
                            onClick = { onSelect(MainTab.SETTINGS) },
                        )
                    }
                }

                LiquidGlassNewChatButton(
                    isDark = isDark,
                    onClick = onNewChat,
                )
            }
        }
    }
}

@Composable
private fun LiquidIconTabButton(
    tab: MainTab,
    checked: Boolean,
    isDark: Boolean,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.92f else 1f, GLASS_SPRING, label = "tabScale")
    val pillColor by animateColorAsState(
        targetValue = if (checked) {
            colors.primary.copy(alpha = if (isDark) 0.28f else 0.20f)
        } else {
            Color.Transparent
        },
        label = "tabPillColor",
    )
    val contentColor by animateColorAsState(
        targetValue = when {
            checked -> if (isDark) Color.White else colors.primary
            isDark -> Color(0xFFB8C4D8)
            else -> colors.onSurfaceVariant
        },
        label = "tabContentColor",
    )
    val borderStroke = if (checked) {
        BorderStroke(1.dp, colors.primary.copy(alpha = 0.65f))
    } else {
        null
    }

    Surface(
        shape = CircleShape,
        color = pillColor,
        border = borderStroke,
        modifier = Modifier
            .size(width = 46.dp, height = 48.dp)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .clip(CircleShape)
            .clickable(
                interactionSource = interaction,
                indication = null,
                role = Role.Tab,
                onClick = onClick,
            ),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(
                imageVector = tab.icon,
                contentDescription = stringResource(tab.label),
                tint = contentColor,
                modifier = Modifier.size(21.dp),
            )
        }
    }
}

/**
 * Iconic centered Dota 2 button ("ГЕРОИ" / "HEROES") styled with engraved Serif typography,
 * beveled gold trim, and molten crimson-obsidian highlight when selected.
 */
@Composable
private fun DotaHeroesCenterButton(
    checked: Boolean,
    onClick: () -> Unit,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.93f else 1f, GLASS_SPRING, label = "dotaBtnScale")
    val fillBrush = remember(checked) {
        if (checked) {
            Brush.verticalGradient(
                listOf(Color(0xFF5A1C14), Color(0xFF2B0E0D), Color(0xFF1A090B)),
            )
        } else {
            Brush.verticalGradient(
                listOf(Color(0xFF232836), Color(0xFF141822), Color(0xFF0C0F16)),
            )
        }
    }
    val borderBrush = remember(checked) {
        if (checked) {
            Brush.verticalGradient(
                listOf(Color(0xFFFEF08A), Color(0xFFF59E0B), Color(0xFF92400E)),
            )
        } else {
            Brush.verticalGradient(
                listOf(Color(0xFFD4AF37).copy(alpha = 0.72f), Color(0xFF8C6B23).copy(alpha = 0.45f)),
            )
        }
    }
    val textColor by animateColorAsState(
        targetValue = if (checked) Color(0xFFFEF3C7) else Color(0xFFE7D39C),
        label = "dotaTextColor",
    )

    Surface(
        shape = RoundedCornerShape(22.dp),
        color = Color.Transparent,
        border = BorderStroke(if (checked) 1.6.dp else 1.1.dp, borderBrush),
        shadowElevation = if (checked) 8.dp else 2.dp,
        modifier = Modifier
            .height(48.dp)
            .widthIn(min = 94.dp)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .clip(RoundedCornerShape(22.dp))
            .clickable(
                interactionSource = interaction,
                indication = null,
                role = Role.Tab,
                onClick = onClick,
            ),
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .background(fillBrush)
                .background(
                    Brush.verticalGradient(
                        0f to Color.White.copy(alpha = if (checked) 0.16f else 0.08f),
                        0.45f to Color.Transparent,
                        1f to Color.Transparent,
                    ),
                )
                .padding(horizontal = 16.dp),
        ) {
            Text(
                text = stringResource(R.string.nav_heroes).uppercase(),
                style = MaterialTheme.typography.labelLarge.copy(
                    fontFamily = TacticalDisplayFont,
                    fontWeight = FontWeight.Normal,
                    fontSize = 12.5.sp,
                    letterSpacing = 1.6.sp,
                    shadow = Shadow(
                        color = if (checked) Color(0xCC9A3412) else Color(0xAA000000),
                        offset = Offset(0f, 1.5f),
                        blurRadius = if (checked) 6f else 3f,
                    ),
                ),
                color = textColor,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun LiquidGlassNewChatButton(
    isDark: Boolean,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.91f else 1f, GLASS_SPRING, label = "fabScale")
    val tintBrush = Brush.linearGradient(
        colors = listOf(
            colors.primary.copy(alpha = if (isDark) 0.92f else 0.94f),
            colors.secondary.copy(alpha = if (isDark) 0.82f else 0.86f),
        ),
    )

    Surface(
        shape = CircleShape,
        color = Color.Transparent,
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.34f)),
        shadowElevation = 6.dp,
        modifier = Modifier
            .size(48.dp)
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
                modifier = Modifier.size(21.dp),
            )
        }
    }
}
