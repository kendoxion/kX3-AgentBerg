package com.kendoxion.kx3ag.ui.avatar

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.SpecialHeroKind
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

enum class AttributeShiftPulse {
    IDLE,
    AGILITY,
    STRENGTH,
}

private val MORPHLING_RING_COLORS = listOf(
    Color(0xFF0EA5E9),
    Color(0xFF38BDF8),
    Color(0xFF34EAB9),
    Color(0xFF60A5FA),
    Color(0xFF2563EB),
    Color(0xFF0EA5E9),
)

private val MORPHLING_AGI_RING_COLORS = listOf(
    Color(0xFF10B981),
    Color(0xFF34EAB9),
    Color(0xFFA7F3D0),
    Color(0xFF22C55E),
    Color(0xFF06B6D4),
    Color(0xFF10B981),
)

private val MORPHLING_STR_RING_COLORS = listOf(
    Color(0xFFEF4444),
    Color(0xFFFF6B4A),
    Color(0xFFFCA5A5),
    Color(0xFFDC2626),
    Color(0xFFF97316),
    Color(0xFFEF4444),
)

private val ANTI_MAGE_RING_COLORS = listOf(
    Color(0xFF7C3AED),
    Color(0xFFC084FC),
    Color(0xFF38BDF8),
    Color(0xFFA855F7),
    Color(0xFF5B21B6),
    Color(0xFF7C3AED),
)

private val MORPHLING_SHIMMER_COLORS = listOf(
    Color(0xFF0284C7),
    Color(0xFF38BDF8),
    Color(0xFFE0F7FF),
    Color(0xFF60A5FA),
    Color(0xFF1D4ED8),
    Color(0xFF38BDF8),
)

private val ANTI_MAGE_SHIMMER_COLORS = listOf(
    Color(0xFF7C3AED),
    Color(0xFFC084FC),
    Color(0xFFF3E8FF),
    Color(0xFF38BDF8),
    Color(0xFF9333EA),
    Color(0xFFC084FC),
)

@Composable
fun MorphlingAnimatedAvatar(
    size: Dp,
    isWorking: Boolean,
    modifier: Modifier = Modifier,
    interactive: Boolean = false,
    agilityPercent: Int = AgentProfile.DEFAULT_MORPHLING_AGILITY,
    shiftPulse: AttributeShiftPulse = AttributeShiftPulse.IDLE,
    skillTrigger: Int = 0,
    onTap: (() -> Unit)? = null,
) {
    SpecialHeroAnimatedAvatar(
        kind = SpecialHeroKind.MORPHLING,
        size = size,
        isWorking = isWorking,
        modifier = modifier,
        interactive = interactive,
        morphlingAgility = agilityPercent,
        shiftPulse = shiftPulse,
        skillTrigger = skillTrigger,
        onTap = onTap,
    )
}

@Composable
fun SpecialHeroAnimatedAvatar(
    kind: SpecialHeroKind,
    size: Dp,
    isWorking: Boolean,
    modifier: Modifier = Modifier,
    interactive: Boolean = false,
    morphlingAgility: Int = AgentProfile.DEFAULT_MORPHLING_AGILITY,
    shiftPulse: AttributeShiftPulse = AttributeShiftPulse.IDLE,
    counterspellForced: Boolean = false,
    skillTrigger: Int = 0,
    onTap: (() -> Unit)? = null,
) {
    val transition = rememberInfiniteTransition(label = "specialHero-$kind")
    val ringDuration = when {
        isWorking || counterspellForced || shiftPulse != AttributeShiftPulse.IDLE -> 1_300
        else -> 4_200
    }
    val angle by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = ringDuration, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "ringRotation",
    )
    val pulse by transition.animateFloat(
        initialValue = 0.965f,
        targetValue = if (isWorking || counterspellForced) 1.045f else 1.015f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = if (isWorking) 850 else 2_400, easing = LinearEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "heroPulse",
    )
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1_600, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "fxPhase",
    )

    // Interactive blink + squash-bounce + skill burst animatables
    var tapCounter by remember { mutableIntStateOf(0) }
    val blinkProgress = remember { Animatable(0f) }
    val tapSquash = remember { Animatable(0f) }
    val burstProgress = remember { Animatable(0f) }

    // Natural periodic idle blink (only on larger avatars >= 48dp to avoid noise on tiny badges)
    LaunchedEffect(kind, size >= 48.dp) {
        if (size < 48.dp) return@LaunchedEffect
        while (true) {
            delay(if (kind == SpecialHeroKind.ANTI_MAGE) 4_200L else 4_800L)
            blinkProgress.animateTo(1f, tween(85, easing = FastOutSlowInEasing))
            blinkProgress.animateTo(0f, tween(115, easing = FastOutSlowInEasing))
        }
    }

    // Immediate blink + bounce + skill burst on tap or explicit skill trigger
    LaunchedEffect(tapCounter, skillTrigger) {
        if (tapCounter == 0 && skillTrigger == 0) return@LaunchedEffect
        launch {
            blinkProgress.snapTo(0f)
            blinkProgress.animateTo(1f, tween(75, easing = FastOutSlowInEasing))
            delay(45)
            blinkProgress.animateTo(0f, tween(110, easing = FastOutSlowInEasing))
        }
        launch {
            tapSquash.snapTo(0f)
            tapSquash.animateTo(1f, tween(95, easing = FastOutSlowInEasing))
            tapSquash.animateTo(0f, tween(210, easing = FastOutSlowInEasing))
        }
        launch {
            burstProgress.snapTo(1f)
            burstProgress.animateTo(0f, tween(durationMillis = 1_350, easing = LinearEasing))
        }
    }

    val ringColors = remember(kind, shiftPulse, morphlingAgility) {
        when (kind) {
            SpecialHeroKind.ANTI_MAGE -> ANTI_MAGE_RING_COLORS
            SpecialHeroKind.MORPHLING -> when {
                shiftPulse == AttributeShiftPulse.AGILITY -> MORPHLING_AGI_RING_COLORS
                shiftPulse == AttributeShiftPulse.STRENGTH -> MORPHLING_STR_RING_COLORS
                morphlingAgility >= 72 -> MORPHLING_AGI_RING_COLORS
                morphlingAgility <= 28 -> MORPHLING_STR_RING_COLORS
                else -> MORPHLING_RING_COLORS
            }
            SpecialHeroKind.NONE -> MORPHLING_RING_COLORS
        }
    }
    val ringWidth = (size.value * 0.08f).coerceIn(2f, 5f).dp
    val showCounterspell = kind == SpecialHeroKind.ANTI_MAGE && (isWorking || counterspellForced || burstProgress.value > 0.02f)
    val activeShift = when {
        kind != SpecialHeroKind.MORPHLING -> AttributeShiftPulse.IDLE
        shiftPulse != AttributeShiftPulse.IDLE -> shiftPulse
        burstProgress.value > 0.02f || isWorking -> if (morphlingAgility >= 50) AttributeShiftPulse.AGILITY else AttributeShiftPulse.STRENGTH
        else -> AttributeShiftPulse.IDLE
    }
    val clickEnabled = interactive || onTap != null
    val interactionSource = remember { MutableInteractionSource() }
    val imageRes = if (kind == SpecialHeroKind.ANTI_MAGE) R.drawable.avatar_antimage else R.drawable.avatar_morphling
    val contentDesc = if (kind == SpecialHeroKind.ANTI_MAGE) AgentProfile.ANTI_MAGE_AGENT_NAME else AgentProfile.MORPHLING_AGENT_NAME

    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .size(size)
            .graphicsLayer {
                val squash = tapSquash.value
                scaleX = pulse + squash * 0.08f
                scaleY = pulse - squash * 0.07f
            }
            .then(
                if (clickEnabled) {
                    Modifier.clickable(
                        interactionSource = interactionSource,
                        indication = null,
                    ) {
                        tapCounter++
                        onTap?.invoke()
                    }
                } else {
                    Modifier
                },
            )
            .drawBehind {
                val glowColor = when {
                    kind == SpecialHeroKind.ANTI_MAGE -> Color(0xFF9333EA)
                    activeShift == AttributeShiftPulse.AGILITY -> Color(0xFF22C55E)
                    activeShift == AttributeShiftPulse.STRENGTH -> Color(0xFFEF4444)
                    else -> Color(0xFF38BDF8)
                }
                val glowAlpha = if (isWorking || counterspellForced || burstProgress.value > 0.05f) 0.34f else 0.16f
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(glowColor.copy(alpha = glowAlpha), Color.Transparent),
                        center = center,
                        radius = this.size.minDimension * 0.62f,
                    ),
                    radius = this.size.minDimension * 0.62f,
                )
                rotate(angle) {
                    drawCircle(
                        brush = Brush.sweepGradient(ringColors),
                        radius = this.size.minDimension / 2f - ringWidth.toPx() / 2f,
                        style = Stroke(width = ringWidth.toPx()),
                    )
                }
            }
            .padding(ringWidth + 1.dp),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .clip(CircleShape),
        ) {
            Image(
                painter = painterResource(imageRes),
                contentDescription = contentDesc,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
            // Eye blink overlay calibrated to each special hero's oval eyes
            val blink = blinkProgress.value
            if (blink > 0.01f) {
                Canvas(Modifier.fillMaxSize()) {
                    drawHeroEyeBlink(kind = kind, progress = blink)
                }
            }
            // Anti-Mage Counterspell hexagonal reflective sphere + crackling lightning arcs
            if (showCounterspell) {
                val strength = when {
                    isWorking || counterspellForced -> 0.92f
                    else -> burstProgress.value.coerceIn(0f, 1f)
                }
                Canvas(Modifier.fillMaxSize()) {
                    drawCounterspellShield(phase = phase, intensity = strength)
                }
            }
            // Morphling Attribute Shift (Agility green / Strength crimson) energy swirl
            if (activeShift != AttributeShiftPulse.IDLE) {
                val strength = when {
                    shiftPulse != AttributeShiftPulse.IDLE || isWorking -> 0.9f
                    else -> burstProgress.value.coerceIn(0f, 1f)
                }
                Canvas(Modifier.fillMaxSize()) {
                    drawAttributeShiftAura(mode = activeShift, phase = phase, intensity = strength)
                }
            }
        }
    }
}

private fun DrawScope.drawHeroEyeBlink(kind: SpecialHeroKind, progress: Float) {
    val w = size.width
    val h = size.height
    val isAm = kind == SpecialHeroKind.ANTI_MAGE
    val leftCx = w * 0.422f
    val rightCx = w * 0.578f
    val eyeCy = h * if (isAm) 0.562f else 0.592f
    val eyeW = w * if (isAm) 0.088f else 0.086f
    val eyeH = h * if (isAm) 0.165f else 0.185f
    val lidColor = if (isAm) Color(0xFFE5AC80) else Color(0xFF42E695)
    val lashColor = if (isAm) Color(0xFF2B133A) else Color(0xFF0A3A2A)

    val halfCover = (eyeH * 0.54f) * progress
    listOf(leftCx, rightCx).forEach { cx ->
        val left = cx - eyeW / 2f
        val top = eyeCy - eyeH / 2f
        val bottom = eyeCy + eyeH / 2f
        // Upper eyelid closing downward
        drawRoundRect(
            color = lidColor,
            topLeft = Offset(left, top),
            size = Size(eyeW, halfCover),
            cornerRadius = CornerRadius(eyeW * 0.35f, eyeW * 0.35f),
        )
        // Lower eyelid closing upward
        drawRoundRect(
            color = lidColor,
            topLeft = Offset(left, bottom - halfCover),
            size = Size(eyeW, halfCover),
            cornerRadius = CornerRadius(eyeW * 0.35f, eyeW * 0.35f),
        )
        // Crisp curved closed-eye expression line near full blink
        if (progress > 0.65f) {
            val lineAlpha = ((progress - 0.65f) / 0.35f).coerceIn(0f, 1f)
            drawLine(
                color = lashColor.copy(alpha = lineAlpha * 0.9f),
                start = Offset(left + eyeW * 0.12f, eyeCy),
                end = Offset(left + eyeW * 0.88f, eyeCy),
                strokeWidth = (w * 0.022f).coerceAtLeast(1.6f),
                cap = StrokeCap.Round,
            )
        }
    }
}

private fun DrawScope.drawCounterspellShield(phase: Float, intensity: Float) {
    val radius = size.minDimension / 2f
    val cx = center.x
    val cy = center.y

    // Translucent violet reflective sphere dome (matching Dota 2 Counterspell)
    drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(
                Color(0x00A855F7),
                Color(0xFF9333EA).copy(alpha = 0.24f * intensity),
                Color(0xFFD946EF).copy(alpha = 0.44f * intensity),
                Color(0xFF7C3AED).copy(alpha = 0.65f * intensity),
            ),
            center = Offset(cx - radius * 0.14f, cy - radius * 0.14f),
            radius = radius,
        ),
        radius = radius,
    )

    // Hexagonal reflective facets pulsing across the sphere
    val hexRadius = radius * 0.28f
    val hexStroke = (radius * 0.028f).coerceAtLeast(1.2f)
    val drift = sin(phase * 2.0 * PI).toFloat() * radius * 0.03f
    val centers = listOf(
        Offset(cx, cy + drift),
        Offset(cx - hexRadius * 1.52f, cy - hexRadius * 0.88f),
        Offset(cx + hexRadius * 1.52f, cy - hexRadius * 0.88f),
        Offset(cx - hexRadius * 1.52f, cy + hexRadius * 0.88f),
        Offset(cx + hexRadius * 1.52f, cy + hexRadius * 0.88f),
        Offset(cx, cy - hexRadius * 1.76f),
        Offset(cx, cy + hexRadius * 1.76f),
    )
    centers.forEachIndexed { idx, hexCenter ->
        val facetPulse = (0.35f + 0.65f * sin((phase * 2.0 * PI) + idx * 0.9).toFloat().coerceAtLeast(0f)) * intensity
        val path = Path()
        for (corner in 0 until 6) {
            val rad = Math.toRadians((60 * corner + 30).toDouble())
            val px = hexCenter.x + (hexRadius * 0.92f) * cos(rad).toFloat()
            val py = hexCenter.y + (hexRadius * 0.92f) * sin(rad).toFloat()
            if (corner == 0) path.moveTo(px, py) else path.lineTo(px, py)
        }
        path.close()
        drawPath(
            path = path,
            color = Color(0xFFE879F9).copy(alpha = 0.16f * facetPulse),
        )
        drawPath(
            path = path,
            color = Color(0xFFE9D5FF).copy(alpha = 0.48f * facetPulse),
            style = Stroke(width = hexStroke),
        )
    }

    // Orbiting crackling electric lightning arcs around Counterspell dome
    val arcCount = 4
    val boltStroke = (radius * 0.038f).coerceAtLeast(1.6f)
    for (i in 0 until arcCount) {
        val baseAngle = phase * 360f + i * (360f / arcCount)
        val bolt = Path()
        val steps = 5
        for (s in 0..steps) {
            val t = s / steps.toFloat()
            val angRad = Math.toRadians((baseAngle + t * 54f).toDouble())
            val jitter = if (s == 0 || s == steps) 0f else ((if ((s + i) % 2 == 0) 1f else -1f) * radius * 0.075f)
            val r = radius * 0.88f + jitter
            val px = cx + r * cos(angRad).toFloat()
            val py = cy + r * sin(angRad).toFloat()
            if (s == 0) bolt.moveTo(px, py) else bolt.lineTo(px, py)
        }
        drawPath(
            path = bolt,
            color = Color(0xFFC084FC).copy(alpha = 0.65f * intensity),
            style = Stroke(width = boltStroke * 2.1f, cap = StrokeCap.Round, join = StrokeJoin.Round),
        )
        drawPath(
            path = bolt,
            color = Color(0xFFF5F3FF).copy(alpha = 0.95f * intensity),
            style = Stroke(width = boltStroke * 0.85f, cap = StrokeCap.Round, join = StrokeJoin.Round),
        )
    }

    // Rim specular highlight
    drawCircle(
        color = Color(0xFFE9D5FF).copy(alpha = 0.68f * intensity),
        radius = radius - hexStroke,
        style = Stroke(width = (radius * 0.045f).coerceAtLeast(1.8f)),
    )
}

private fun DrawScope.drawAttributeShiftAura(
    mode: AttributeShiftPulse,
    phase: Float,
    intensity: Float,
) {
    val isAgility = mode == AttributeShiftPulse.AGILITY
    val primary = if (isAgility) Color(0xFF22C55E) else Color(0xFFEF4444)
    val highlight = if (isAgility) Color(0xFFA7F3D0) else Color(0xFFFCA5A5)
    val radius = size.minDimension / 2f

    // Directional edge glow (emerald rising for Agility, crimson pulsing for Strength)
    drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(
                Color.Transparent,
                primary.copy(alpha = 0.22f * intensity),
                primary.copy(alpha = 0.52f * intensity),
            ),
            center = center,
            radius = radius,
        ),
        radius = radius,
    )

    // Flowing directional energy streaks & orbs
    val streakCount = 7
    val strokeW = (radius * 0.042f).coerceAtLeast(1.6f)
    for (i in 0 until streakCount) {
        val progress = (phase + i / streakCount.toFloat()) % 1f
        val xFrac = 0.16f + (i * 0.115f)
        val x = size.width * xFrac
        val y = if (isAgility) {
            size.height * (1.05f - progress * 1.15f)
        } else {
            size.height * (-0.05f + progress * 1.15f)
        }
        val tailLen = radius * 0.26f * (if (isAgility) 1f else -1f)
        val alpha = sin(progress * PI).toFloat().coerceIn(0f, 1f) * intensity
        drawLine(
            brush = Brush.verticalGradient(
                colors = listOf(highlight.copy(alpha = alpha), primary.copy(alpha = alpha * 0.15f)),
            ),
            start = Offset(x, y),
            end = Offset(x, y + tailLen),
            strokeWidth = strokeW,
            cap = StrokeCap.Round,
        )
        drawCircle(
            color = highlight.copy(alpha = alpha),
            radius = strokeW * 0.85f,
            center = Offset(x, y),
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
    SpecialHeroShimmerText(
        text = text,
        kind = SpecialHeroKind.MORPHLING,
        style = style,
        modifier = modifier,
        maxLines = maxLines,
        showSpecialBadge = showSpecialBadge,
    )
}

@Composable
fun SpecialHeroShimmerText(
    text: String,
    kind: SpecialHeroKind,
    style: TextStyle,
    modifier: Modifier = Modifier,
    maxLines: Int = 1,
    showSpecialBadge: Boolean = false,
) {
    val transition = rememberInfiniteTransition(label = "heroShimmer-$kind")
    val shift by transition.animateFloat(
        initialValue = 0f,
        targetValue = 600f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2_400, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "shimmerOffset",
    )
    val isAntiMage = kind == SpecialHeroKind.ANTI_MAGE
    val colors = if (isAntiMage) ANTI_MAGE_SHIMMER_COLORS else MORPHLING_SHIMMER_COLORS
    val shadowColor = if (isAntiMage) Color(0x70A855F7) else Color(0x6638BDF8)
    val badgeText = if (isAntiMage) Color(0xFFE9D5FF) else Color(0xFF7DD3FC)
    val badgeBg = if (isAntiMage) Color(0x34A855F7) else Color(0x2838BDF8)
    val shimmerBrush = Brush.linearGradient(
        colors = colors,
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
                    color = shadowColor,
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
                color = badgeText,
                modifier = Modifier
                    .clip(CircleShape)
                    .background(badgeBg)
                    .padding(horizontal = 7.dp, vertical = 2.dp),
            )
        }
    }
}

@Composable
fun SpecialHeroCutoutStage(
    kind: SpecialHeroKind,
    size: Dp,
    isWorking: Boolean,
    modifier: Modifier = Modifier,
    morphlingAgility: Int = AgentProfile.DEFAULT_MORPHLING_AGILITY,
    shiftPulse: AttributeShiftPulse = AttributeShiftPulse.IDLE,
    counterspellForced: Boolean = false,
    skillTrigger: Int = 0,
    onTap: (() -> Unit)? = null,
) {
    val transition = rememberInfiniteTransition(label = "heroCutout-$kind")
    val floatY by transition.animateFloat(
        initialValue = -6f,
        targetValue = 6f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2_600, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "levitate",
    )
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1_550, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "cutoutFxPhase",
    )

    var tapCounter by remember { mutableIntStateOf(0) }
    val blinkProgress = remember { Animatable(0f) }
    val tapSquash = remember { Animatable(0f) }
    val burstProgress = remember { Animatable(0f) }

    LaunchedEffect(kind) {
        while (true) {
            delay(if (kind == SpecialHeroKind.ANTI_MAGE) 4_000L else 4_600L)
            blinkProgress.animateTo(1f, tween(80, easing = FastOutSlowInEasing))
            blinkProgress.animateTo(0f, tween(115, easing = FastOutSlowInEasing))
        }
    }

    LaunchedEffect(tapCounter, skillTrigger) {
        if (tapCounter == 0 && skillTrigger == 0) return@LaunchedEffect
        launch {
            blinkProgress.snapTo(0f)
            blinkProgress.animateTo(1f, tween(70, easing = FastOutSlowInEasing))
            delay(45)
            blinkProgress.animateTo(0f, tween(110, easing = FastOutSlowInEasing))
        }
        launch {
            tapSquash.snapTo(0f)
            tapSquash.animateTo(1f, tween(90, easing = FastOutSlowInEasing))
            tapSquash.animateTo(0f, tween(220, easing = FastOutSlowInEasing))
        }
        launch {
            burstProgress.snapTo(1f)
            burstProgress.animateTo(0f, tween(durationMillis = 1_450, easing = LinearEasing))
        }
    }

    val showCounterspell = kind == SpecialHeroKind.ANTI_MAGE && (isWorking || counterspellForced || burstProgress.value > 0.02f)
    val activeShift = when {
        kind != SpecialHeroKind.MORPHLING -> AttributeShiftPulse.IDLE
        shiftPulse != AttributeShiftPulse.IDLE -> shiftPulse
        burstProgress.value > 0.02f || isWorking -> if (morphlingAgility >= 50) AttributeShiftPulse.AGILITY else AttributeShiftPulse.STRENGTH
        else -> AttributeShiftPulse.IDLE
    }
    val interactionSource = remember { MutableInteractionSource() }
    val cutoutRes = if (kind == SpecialHeroKind.ANTI_MAGE) R.drawable.hero_antimage_cutout else R.drawable.hero_morphling_cutout
    val contentDesc = if (kind == SpecialHeroKind.ANTI_MAGE) AgentProfile.ANTI_MAGE_AGENT_NAME else AgentProfile.MORPHLING_AGENT_NAME

    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .size(size)
            .graphicsLayer {
                val squash = tapSquash.value
                translationY = floatY * density
                scaleX = 1f + squash * 0.08f
                scaleY = 1f - squash * 0.07f
            }
            .clickable(
                interactionSource = interactionSource,
                indication = null,
            ) {
                tapCounter++
                onTap?.invoke()
            }
            .drawBehind {
                // Soft ambient floor & hero aura glow (NO solid circle frame!)
                val auraColor = when {
                    kind == SpecialHeroKind.ANTI_MAGE -> Color(0xFF9333EA)
                    activeShift == AttributeShiftPulse.AGILITY -> Color(0xFF22C55E)
                    activeShift == AttributeShiftPulse.STRENGTH -> Color(0xFFEF4444)
                    else -> Color(0xFF34EAB9)
                }
                val glowAlpha = if (showCounterspell || activeShift != AttributeShiftPulse.IDLE) 0.38f else 0.20f
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(auraColor.copy(alpha = glowAlpha), Color.Transparent),
                        center = center,
                        radius = this.size.minDimension * 0.56f,
                    ),
                    radius = this.size.minDimension * 0.56f,
                )
            },
    ) {
        // Pure foreground transparent PNG hero model (NO background!)
        Image(
            painter = painterResource(cutoutRes),
            contentDescription = contentDesc,
            contentScale = ContentScale.Fit,
            modifier = Modifier.fillMaxSize(),
        )
        // Blink eyelid animation over hero eyes
        val blink = blinkProgress.value
        if (blink > 0.01f) {
            Canvas(Modifier.fillMaxSize()) {
                drawHeroEyeBlink(kind = kind, progress = blink)
            }
        }
        // Counterspell purple hexagonal dome + crackling lightning around Anti-Mage
        if (showCounterspell) {
            val strength = if (isWorking || counterspellForced) 0.94f else burstProgress.value.coerceIn(0f, 1f)
            Canvas(Modifier.fillMaxSize()) {
                drawCounterspellShield(phase = phase, intensity = strength)
            }
        }
        // Attribute Shift (Agility green / Strength crimson) energy streams around Morphling
        if (activeShift != AttributeShiftPulse.IDLE) {
            val strength = if (shiftPulse != AttributeShiftPulse.IDLE || isWorking) 0.92f else burstProgress.value.coerceIn(0f, 1f)
            Canvas(Modifier.fillMaxSize()) {
                drawAttributeShiftAura(mode = activeShift, phase = phase, intensity = strength)
            }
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
    dotaFont: Boolean = false,
) {
    val styled = if (dotaFont) {
        style.copy(fontFamily = FontFamily.Serif, letterSpacing = 1.4.sp)
    } else {
        style
    }
    if (agent.isSpecialHero) {
        SpecialHeroShimmerText(
            text = agent.name,
            kind = agent.specialKind,
            style = styled,
            modifier = modifier,
            maxLines = maxLines,
            showSpecialBadge = showSpecialBadge,
        )
    } else {
        Text(
            text = agent.name,
            style = styled,
            maxLines = maxLines,
            overflow = TextOverflow.Ellipsis,
            modifier = modifier,
        )
    }
}
