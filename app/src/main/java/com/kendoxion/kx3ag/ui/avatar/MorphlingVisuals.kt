package com.kendoxion.kx3ag.ui.avatar

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.AgentProfile

private val MORPHLING_RING_COLORS = listOf(
    Color(0xFF0EA5E9),
    Color(0xFF38BDF8),
    Color(0xFF34EAB9),
    Color(0xFF60A5FA),
    Color(0xFF2563EB),
    Color(0xFF0EA5E9),
)

private val MORPHLING_SHIMMER_COLORS = listOf(
    Color(0xFF0284C7),
    Color(0xFF38BDF8),
    Color(0xFFE0F7FF),
    Color(0xFF60A5FA),
    Color(0xFF1D4ED8),
    Color(0xFF38BDF8),
)

@Composable
fun MorphlingAnimatedAvatar(
    size: Dp,
    isWorking: Boolean,
    modifier: Modifier = Modifier,
) {
    val transition = rememberInfiniteTransition(label = "morphlingAvatar")
    val angle by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (isWorking) 1_400 else 4_200, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "ringRotation",
    )
    val pulse by transition.animateFloat(
        initialValue = 0.96f,
        targetValue = if (isWorking) 1.05f else 1.015f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (isWorking) 900 else 2_400, easing = LinearEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "liquidPulse",
    )
    val ringWidth = (size.value * 0.085f).coerceIn(2f, 4f).dp

    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .size(size)
            .graphicsLayer {
                scaleX = pulse
                scaleY = pulse
            }
            .drawBehind {
                rotate(angle) {
                    drawCircle(
                        brush = Brush.sweepGradient(MORPHLING_RING_COLORS),
                        radius = this.size.minDimension / 2f - ringWidth.toPx() / 2f,
                        style = Stroke(width = ringWidth.toPx()),
                    )
                }
            }
            .padding(ringWidth + 1.dp)
            .clip(CircleShape),
    ) {
        Image(
            painter = painterResource(R.drawable.avatar_morphling),
            contentDescription = AgentProfile.MORPHLING_AGENT_NAME,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        )
    }
}

@Composable
fun MorphlingShimmerText(
    text: String,
    style: TextStyle,
    modifier: Modifier = Modifier,
    maxLines: Int = 1,
    showSpecialBadge: Boolean = false,
) {
    val transition = rememberInfiniteTransition(label = "morphlingShimmer")
    val shift by transition.animateFloat(
        initialValue = 0f,
        targetValue = 600f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2_400, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "shimmerOffset",
    )
    val shimmerBrush = Brush.linearGradient(
        colors = MORPHLING_SHIMMER_COLORS,
        start = Offset(shift - 300f, 0f),
        end = Offset(shift + 180f, 40f),
        tileMode = TileMode.Mirror,
    )

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(7.dp),
        modifier = modifier,
    ) {
        Text(
            text = text,
            style = style.copy(
                brush = shimmerBrush,
                fontWeight = FontWeight.ExtraBold,
                shadow = Shadow(
                    color = Color(0x6638BDF8),
                    offset = Offset(0f, 1f),
                    blurRadius = 8f,
                ),
            ),
            maxLines = maxLines,
            overflow = TextOverflow.Ellipsis,
        )
        if (showSpecialBadge) {
            Text(
                text = stringResource(R.string.agent_special_badge),
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.Bold,
                color = Color(0xFF7DD3FC),
                modifier = Modifier
                    .clip(CircleShape)
                    .background(Color(0x2838BDF8))
                    .padding(horizontal = 7.dp, vertical = 2.dp),
            )
        }
    }
}

@Composable
fun AgentNameText(
    agent: AgentProfile,
    style: TextStyle,
    modifier: Modifier = Modifier,
    maxLines: Int = 1,
    showSpecialBadge: Boolean = false,
) {
    if (agent.isMorphling) {
        MorphlingShimmerText(
            text = agent.name,
            style = style,
            modifier = modifier,
            maxLines = maxLines,
            showSpecialBadge = showSpecialBadge,
        )
    } else {
        Text(
            text = agent.name,
            style = style,
            maxLines = maxLines,
            overflow = TextOverflow.Ellipsis,
            modifier = modifier,
        )
    }
}
