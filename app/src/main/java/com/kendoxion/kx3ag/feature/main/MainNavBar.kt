package com.kendoxion.kx3ag.feature.main

import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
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
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Code
import com.composables.icons.materialsymbols.rounded.Edit_square
import com.composables.icons.materialsymbols.rounded.Forum
import com.composables.icons.materialsymbols.rounded.Settings
import com.composables.icons.materialsymbols.rounded.Shield
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.LayoutMotion
import com.kendoxion.kx3ag.ui.theme.ObsidianOpaqueFallback
import com.kendoxion.kx3ag.ui.theme.TacticalDisplayFont

enum class MainTab(@StringRes val label: Int, val icon: ImageVector) {
    CHATS(R.string.home_title, MaterialSymbols.Rounded.Forum),
    FILES(R.string.nav_studio, MaterialSymbols.Rounded.Code),
    HEROES(R.string.nav_heroes, MaterialSymbols.Rounded.Shield),
    SETTINGS(R.string.settings_title, MaterialSymbols.Rounded.Settings),
}

val MainNavBarClearance = 100.dp

private val DOCK_HEIGHT = 58.dp
private val TAB_WIDTH = 46.dp
private val TAB_HEIGHT = 44.dp
private val TAB_GAP = 4.dp
private val HERO_WIDTH = 94.dp
private val ACTION_SIZE = 44.dp
private val DOCK_SPRING = spring<Float>(dampingRatio = 0.72f, stiffness = 580f)

/**
 * InvokerKX3 v8.0 Floating Glass Command Dock:
 * Pitch-black frosted OLED capsule (58dp) with top specular rim, fluid spring-sliding active pill,
 * tactile press-scale (0.92f), sleek centered Dota 2 engraved HEROES emblem, and morphing New Chat action.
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
    val dockFill = if (isDark) ObsidianOpaqueFallback else colors.surfaceContainerHigh
    val accentBorder = if (selected == MainTab.HEROES) Color(0xFFF5B841) else null

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
        modifier = modifier,
    ) {
        Kx3GlassSurface(
            shape = CircleShape,
            color = dockFill,
            accentBorder = accentBorder,
            shadowElevation = 16.dp,
            chrome = true,
            modifier = Modifier.height(DOCK_HEIGHT),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier
                    .fillMaxHeight()
                    .padding(horizontal = 6.dp, vertical = 6.dp),
            ) {
                AnimatedVisibility(
                    visible = expanded,
                    enter = fadeIn() + expandHorizontally(LayoutMotion.settle()),
                    exit = fadeOut() + shrinkHorizontally(LayoutMotion.settle()),
                ) {
                    val targetOffset: Dp = when (selected) {
                        MainTab.CHATS -> 0.dp
                        MainTab.FILES -> TAB_WIDTH + TAB_GAP
                        MainTab.HEROES -> TAB_WIDTH + TAB_GAP + (HERO_WIDTH - TAB_WIDTH) / 2
                        MainTab.SETTINGS -> TAB_WIDTH * 2 + TAB_GAP * 3 + HERO_WIDTH
                    }
                    val indicatorOffset by animateDpAsState(
                        targetValue = targetOffset,
                        animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(),
                        label = "dock-pill-x",
                    )
                    val indicatorAlpha by animateFloatAsState(
                        targetValue = if (selected == MainTab.HEROES) 0f else 1f,
                        animationSpec = MaterialTheme.motionScheme.defaultEffectsSpec(),
                        label = "dock-pill-alpha",
                    )

                    Box(
                        modifier = Modifier.fillMaxHeight(),
                        contentAlignment = Alignment.CenterStart,
                    ) {
                        // Fluid sliding active capsule behind regular tabs
                        Box(
                            modifier = Modifier
                                .offset(x = indicatorOffset)
                                .size(width = TAB_WIDTH, height = TAB_HEIGHT)
                                .graphicsLayer { alpha = indicatorAlpha }
                                .clip(CircleShape)
                                .background(
                                    Brush.verticalGradient(
                                        listOf(
                                            colors.primary.copy(alpha = if (isDark) 0.28f else 0.22f),
                                            colors.primary.copy(alpha = if (isDark) 0.14f else 0.12f),
                                        ),
                                    ),
                                )
                                .border(
                                    width = 1.dp,
                                    color = colors.primary.copy(alpha = if (isDark) 0.58f else 0.45f),
                                    shape = CircleShape,
                                ),
                        )

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(TAB_GAP),
                            modifier = Modifier.fillMaxHeight(),
                        ) {
                            DockIconTabButton(
                                tab = MainTab.CHATS,
                                checked = selected == MainTab.CHATS,
                                isDark = isDark,
                                onClick = { onSelect(MainTab.CHATS) },
                            )
                            DockIconTabButton(
                                tab = MainTab.FILES,
                                checked = selected == MainTab.FILES,
                                isDark = isDark,
                                onClick = { onSelect(MainTab.FILES) },
                            )
                            DotaHeroesCenterButton(
                                checked = selected == MainTab.HEROES,
                                onClick = { onSelect(MainTab.HEROES) },
                            )
                            DockIconTabButton(
                                tab = MainTab.SETTINGS,
                                checked = selected == MainTab.SETTINGS,
                                isDark = isDark,
                                onClick = { onSelect(MainTab.SETTINGS) },
                            )
                        }
                    }
                }

                MorphingNewChatButton(
                    isDark = isDark,
                    onClick = onNewChat,
                )
            }
        }
    }
}

@Composable
private fun DockIconTabButton(
    tab: MainTab,
    checked: Boolean,
    isDark: Boolean,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.92f else 1f, DOCK_SPRING, label = "tabScale")
    val contentColor by animateColorAsState(
        targetValue = when {
            checked -> if (isDark) colors.primary else colors.primary
            isDark -> Color(0xFFB3BEB8)
            else -> colors.onSurfaceVariant
        },
        label = "tabContentColor",
    )

    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(width = TAB_WIDTH, height = TAB_HEIGHT)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .clip(CircleShape)
            .clickable(
                interactionSource = interaction,
                indication = null,
                role = Role.Tab,
                onClick = onClick,
            ),
    ) {
        Icon(
            imageVector = tab.icon,
            contentDescription = stringResource(tab.label),
            tint = contentColor,
            modifier = Modifier.size(21.dp),
        )
    }
}

/**
 * Slimmer, sharper beveled Dota 2 centerpiece ("ГЕРОИ" / "HEROES") calibrated to harmonize
 * seamlessly with pitch-black OLED glass while preserving its iconic engraved display crest.
 */
@Composable
private fun DotaHeroesCenterButton(
    checked: Boolean,
    onClick: () -> Unit,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.92f else 1f, DOCK_SPRING, label = "dotaBtnScale")
    val corner by animateDpAsState(
        targetValue = if (pressed) 14.dp else 18.dp,
        animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(),
        label = "dotaCorner",
    )
    val fillBrush = remember(checked) {
        if (checked) {
            Brush.verticalGradient(
                listOf(Color(0xFF4F1812), Color(0xFF230B0B), Color(0xFF130608)),
            )
        } else {
            Brush.verticalGradient(
                listOf(Color(0xFF1A1E1D), Color(0xFF0E1211), Color(0xFF070909)),
            )
        }
    }
    val borderBrush = remember(checked) {
        if (checked) {
            Brush.verticalGradient(
                listOf(Color(0xFFFDE68A), Color(0xFFF59E0B), Color(0xFF8C5310)),
            )
        } else {
            Brush.verticalGradient(
                listOf(Color(0xFFD4AF37).copy(alpha = 0.65f), Color(0xFF6B531F).copy(alpha = 0.35f)),
            )
        }
    }
    val textColor by animateColorAsState(
        targetValue = if (checked) Color(0xFFFEF3C7) else Color(0xFFDFCC95),
        label = "dotaTextColor",
    )
    val shape = RoundedCornerShape(corner.coerceAtLeast(10.dp))

    Surface(
        shape = shape,
        color = Color.Transparent,
        border = BorderStroke(if (checked) 1.4.dp else 1.dp, borderBrush),
        shadowElevation = if (checked) 6.dp else 1.dp,
        modifier = Modifier
            .width(HERO_WIDTH)
            .height(TAB_HEIGHT)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .clip(shape)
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
                        0f to Color.White.copy(alpha = if (checked) 0.14f else 0.07f),
                        0.42f to Color.Transparent,
                        1f to Color.Transparent,
                    ),
                )
                .padding(horizontal = 10.dp),
        ) {
            Text(
                text = stringResource(R.string.nav_heroes).uppercase(),
                style = MaterialTheme.typography.labelMedium.copy(
                    fontFamily = TacticalDisplayFont,
                    fontWeight = FontWeight.Normal,
                    fontSize = 12.sp,
                    letterSpacing = 1.4.sp,
                    shadow = Shadow(
                        color = if (checked) Color(0xCC9A3412) else Color(0xAA000000),
                        offset = Offset(0f, 1.2f),
                        blurRadius = if (checked) 5f else 2.5f,
                    ),
                ),
                color = textColor,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun MorphingNewChatButton(
    isDark: Boolean,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.91f else 1f, DOCK_SPRING, label = "fabScale")
    val corner by animateDpAsState(
        targetValue = if (pressed) 13.dp else ACTION_SIZE / 2,
        animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(),
        label = "fabCorner",
    )
    val shape = RoundedCornerShape(corner.coerceAtLeast(10.dp))
    val tintBrush = Brush.verticalGradient(
        colors = listOf(
            colors.primary.copy(alpha = if (isDark) 0.96f else 1f),
            colors.primary.copy(alpha = if (isDark) 0.80f else 0.88f),
        ),
    )

    Surface(
        shape = shape,
        color = Color.Transparent,
        border = BorderStroke(1.dp, Color.White.copy(alpha = if (isDark) 0.30f else 0.45f)),
        shadowElevation = 4.dp,
        modifier = Modifier
            .size(ACTION_SIZE)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .clip(shape)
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
                        listOf(Color.White.copy(alpha = 0.24f), Color.Transparent),
                    ),
                ),
        ) {
            Icon(
                imageVector = MaterialSymbols.Rounded.Edit_square,
                contentDescription = stringResource(R.string.home_new_chat),
                tint = colors.onPrimary,
                modifier = Modifier.size(20.dp),
            )
        }
    }
}
