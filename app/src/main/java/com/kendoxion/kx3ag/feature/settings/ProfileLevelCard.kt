package com.kendoxion.kx3ag.feature.settings

import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Bolt
import com.composables.icons.materialsymbols.rounded.Expand_less
import com.composables.icons.materialsymbols.rounded.Expand_more
import com.composables.icons.materialsymbols.rounded.Key
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.DotaLevelCurve
import com.kendoxion.kx3ag.data.settings.DotaTier
import com.kendoxion.kx3ag.data.settings.ProfileProgress
import com.kendoxion.kx3ag.data.settings.ProfileStatus
import java.text.NumberFormat
import kotlin.math.roundToInt

@DrawableRes
fun DotaTier.drawableRes(): Int = when (this) {
    DotaTier.BRONZE -> R.drawable.tier_bronze
    DotaTier.SILVER -> R.drawable.tier_silver
    DotaTier.GOLD -> R.drawable.tier_gold
    DotaTier.PLATINUM -> R.drawable.tier_platinum
    DotaTier.MASTER -> R.drawable.tier_master
    DotaTier.GRANDMASTER -> R.drawable.tier_grandmaster
}

@StringRes
fun DotaTier.titleRes(): Int = when (this) {
    DotaTier.BRONZE -> R.string.dota_tier_bronze
    DotaTier.SILVER -> R.string.dota_tier_silver
    DotaTier.GOLD -> R.string.dota_tier_gold
    DotaTier.PLATINUM -> R.string.dota_tier_platinum
    DotaTier.MASTER -> R.string.dota_tier_master
    DotaTier.GRANDMASTER -> R.string.dota_tier_grandmaster
}

@Composable
fun ProfileLevelCard(
    progress: ProfileProgress,
    isGodMode: Boolean,
    modifier: Modifier = Modifier,
) {
    val status = progress.status()
    val accent = Color(status.tier.accentHex)
    val secondary = Color(status.tier.secondaryHex)
    val animatedProgress by animateFloatAsState(
        targetValue = status.progressFraction,
        animationSpec = tween(durationMillis = 550, easing = FastOutSlowInEasing),
        label = "profile_xp_progress",
    )
    var showRoadmap by rememberSaveable { mutableStateOf(false) }

    Surface(
        onClick = { showRoadmap = !showRoadmap },
        shape = RoundedCornerShape(24.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        border = BorderStroke(1.25.dp, accent.copy(alpha = 0.55f)),
        tonalElevation = 2.dp,
        modifier = modifier.fillMaxWidth(),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.linearGradient(
                        colors = listOf(
                            accent.copy(alpha = 0.16f),
                            Color.Transparent,
                            secondary.copy(alpha = 0.08f),
                        ),
                    ),
                ),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    TierBadgeWithLevel(status = status, accent = accent)

                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                text = stringResource(status.tier.titleRes()),
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Surface(
                                shape = CircleShape,
                                color = accent.copy(alpha = 0.2f),
                                contentColor = MaterialTheme.colorScheme.onSurface,
                            ) {
                                Text(
                                    text = stringResource(R.string.profile_level_short, status.level, DotaLevelCurve.MAX_LEVEL),
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                )
                            }
                        }

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                text = stringResource(R.string.profile_requests_count, formatCompactNumber(status.totalRequests)),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                            )
                            Text(
                                text = "•",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.outline,
                            )
                            Text(
                                text = stringResource(R.string.profile_xp_per_request, DotaLevelCurve.XP_PER_REQUEST),
                                style = MaterialTheme.typography.labelMedium,
                                color = accent,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                            )
                        }

                        ModeBadgeChip(isGodMode = isGodMode)
                    }

                    Icon(
                        imageVector = if (showRoadmap) MaterialSymbols.Rounded.Expand_less else MaterialSymbols.Rounded.Expand_more,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                // XP Progress Bar
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = if (status.isMaxLevel) {
                                stringResource(R.string.profile_xp_max_total, formatCompactNumber(status.totalXp))
                            } else {
                                stringResource(
                                    R.string.profile_xp_progress_values,
                                    formatCompactNumber(status.xpInCurrentLevel),
                                    formatCompactNumber(status.xpRequiredForNextLevel),
                                )
                            },
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Medium,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        Text(
                            text = if (status.isMaxLevel) {
                                stringResource(R.string.profile_max_badge)
                            } else {
                                "${(status.progressFraction * 100f).roundToInt()}%"
                            },
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = accent,
                        )
                    }

                    XpProgressBar(
                        progress = animatedProgress,
                        accent = accent,
                        secondary = secondary,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(10.dp),
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = status.nextTier?.let { next ->
                                stringResource(
                                    R.string.profile_next_tier_hint,
                                    stringResource(next.titleRes()),
                                    status.levelsUntilNextTier,
                                )
                            } ?: stringResource(R.string.profile_grandmaster_unlocked),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Spacer(Modifier.size(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            DotaTier.entries.forEach { tier ->
                                val unlocked = status.level >= tier.minLevel
                                Image(
                                    painter = painterResource(tier.drawableRes()),
                                    contentDescription = stringResource(tier.titleRes()),
                                    contentScale = ContentScale.Fit,
                                    modifier = Modifier
                                        .size(20.dp)
                                        .alpha(if (unlocked) 1f else 0.28f),
                                )
                            }
                        }
                    }
                }

                AnimatedVisibility(visible = showRoadmap) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
                        Text(
                            text = stringResource(R.string.profile_tiers_roadmap_title),
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSurface,
                            fontWeight = FontWeight.SemiBold,
                        )
                        DotaTier.entries.forEach { tier ->
                            val isCurrent = tier == status.tier
                            val unlocked = status.level >= tier.minLevel
                            val tierColor = Color(tier.accentHex)
                            val rangeText = if (tier.minLevel == tier.maxLevel) {
                                stringResource(R.string.profile_tier_single_level, tier.minLevel)
                            } else {
                                stringResource(R.string.profile_tier_level_range, tier.minLevel, tier.maxLevel)
                            }
                            val scaleNote = when (tier) {
                                DotaTier.PLATINUM -> stringResource(R.string.profile_tier_scale_plus_50)
                                DotaTier.MASTER, DotaTier.GRANDMASTER -> stringResource(R.string.profile_tier_scale_plus_75)
                                else -> stringResource(R.string.profile_tier_scale_fast)
                            }
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = if (isCurrent) tierColor.copy(alpha = 0.16f) else Color.Transparent,
                                border = if (isCurrent) BorderStroke(1.dp, tierColor.copy(alpha = 0.5f)) else null,
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 8.dp, vertical = 6.dp),
                                ) {
                                    Image(
                                        painter = painterResource(tier.drawableRes()),
                                        contentDescription = null,
                                        contentScale = ContentScale.Fit,
                                        modifier = Modifier
                                            .size(26.dp)
                                            .alpha(if (unlocked) 1f else 0.45f),
                                    )
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = "${stringResource(tier.titleRes())} · $rangeText",
                                            style = MaterialTheme.typography.bodyMedium,
                                            fontWeight = if (isCurrent) FontWeight.Bold else FontWeight.Medium,
                                            color = if (unlocked) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                        Text(
                                            text = scaleNote,
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                    Text(
                                        text = "${formatCompactNumber(DotaLevelCurve.totalXpForLevel(tier.minLevel))} XP",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = if (unlocked) tierColor else MaterialTheme.colorScheme.onSurfaceVariant,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun CompactDrawerProfileHeader(
    progress: ProfileProgress,
    isGodMode: Boolean,
    modifier: Modifier = Modifier,
) {
    val status = progress.status()
    val accent = Color(status.tier.accentHex)
    val secondary = Color(status.tier.secondaryHex)
    val animatedProgress by animateFloatAsState(
        targetValue = status.progressFraction,
        animationSpec = tween(durationMillis = 450, easing = FastOutSlowInEasing),
        label = "drawer_xp_progress",
    )

    Surface(
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        border = BorderStroke(1.dp, accent.copy(alpha = 0.45f)),
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.horizontalGradient(
                        listOf(accent.copy(alpha = 0.14f), Color.Transparent),
                    ),
                )
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Image(
                    painter = painterResource(status.tier.drawableRes()),
                    contentDescription = stringResource(status.tier.titleRes()),
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.size(40.dp),
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = stringResource(R.string.app_name),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                    )
                    Text(
                        text = "${stringResource(status.tier.titleRes())} · ${stringResource(R.string.profile_level_short, status.level, DotaLevelCurve.MAX_LEVEL)}",
                        style = MaterialTheme.typography.labelMedium,
                        color = accent,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                    )
                }
                ModeBadgeChip(isGodMode = isGodMode)
            }
            XpProgressBar(
                progress = animatedProgress,
                accent = accent,
                secondary = secondary,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(6.dp),
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    text = stringResource(R.string.profile_requests_count, formatCompactNumber(status.totalRequests)),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    text = if (status.isMaxLevel) {
                        stringResource(R.string.profile_max_badge)
                    } else {
                        "${formatCompactNumber(status.xpInCurrentLevel)} / ${formatCompactNumber(status.xpRequiredForNextLevel)} XP"
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun TierBadgeWithLevel(status: ProfileStatus, accent: Color) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier.size(68.dp),
    ) {
        Surface(
            shape = CircleShape,
            color = accent.copy(alpha = 0.14f),
            border = BorderStroke(1.5.dp, accent.copy(alpha = 0.6f)),
            modifier = Modifier.size(64.dp),
        ) {
            Box(contentAlignment = Alignment.Center) {
                Image(
                    painter = painterResource(status.tier.drawableRes()),
                    contentDescription = stringResource(status.tier.titleRes()),
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.size(48.dp),
                )
            }
        }
        Surface(
            shape = CircleShape,
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.25.dp, accent),
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .size(24.dp),
        ) {
            Box(contentAlignment = Alignment.Center) {
                Text(
                    text = status.level.toString(),
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.ExtraBold,
                    color = accent,
                )
            }
        }
    }
}

@Composable
private fun ModeBadgeChip(isGodMode: Boolean) {
    val container = if (isGodMode) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainerHighest
    val content = if (isGodMode) MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.onSurfaceVariant
    Surface(
        shape = CircleShape,
        color = container,
        contentColor = content,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
        ) {
            Icon(
                imageVector = if (isGodMode) MaterialSymbols.Rounded.Bolt else MaterialSymbols.Rounded.Key,
                contentDescription = null,
                modifier = Modifier.size(13.dp),
            )
            Text(
                text = stringResource(if (isGodMode) R.string.engine_mode_god_short else R.string.engine_mode_grandmaster_short),
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun XpProgressBar(
    progress: Float,
    accent: Color,
    secondary: Color,
    modifier: Modifier = Modifier,
) {
    val clamped = progress.coerceIn(0f, 1f)
    Box(
        modifier = modifier
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.surfaceVariant),
    ) {
        if (clamped > 0f) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(clamped)
                    .fillMaxHeight()
                    .clip(CircleShape)
                    .background(Brush.horizontalGradient(listOf(accent, secondary))),
            )
        }
    }
}

private fun formatCompactNumber(value: Long): String = NumberFormat.getIntegerInstance().format(value)
