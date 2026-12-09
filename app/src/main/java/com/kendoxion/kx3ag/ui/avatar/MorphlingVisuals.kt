package com.kendoxion.kx3ag.ui.avatar

import androidx.annotation.DrawableRes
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
import androidx.compose.foundation.shape.CutCornerShape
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
import androidx.compose.ui.graphics.drawscope.DrawScope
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
import androidx.compose.ui.unit.sp
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.SpecialHeroKind
import com.kendoxion.kx3ag.ui.theme.TacticalDisplayFont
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

private val MORPHLING_RING_COLORS = listOf(Color(0xFF00E5FF), Color(0xFF0EA5E9), Color(0xFF00FF87), Color(0xFF00E5FF))
private val MORPHLING_AGI_RING_COLORS = listOf(Color(0xFF00FF87), Color(0xFF22C55E), Color(0xFF00E5FF), Color(0xFF00FF87))
private val MORPHLING_STR_RING_COLORS = listOf(Color(0xFFFF2A54), Color(0xFFEF4444), Color(0xFFFF7A00), Color(0xFFFF2A54))
private val ANTI_MAGE_RING_COLORS = listOf(Color(0xFFB620E0), Color(0xFFE879F9), Color(0xFF38BDF8), Color(0xFFB620E0))
private val PL_RING_COLORS = listOf(Color(0xFFFFB800), Color(0xFF00F0FF), Color(0xFFFFD866), Color(0xFFFFB800))
private val TINKER_RING_COLORS = listOf(Color(0xFF00B4FF), Color(0xFFFF7A00), Color(0xFF67E8F9), Color(0xFF00B4FF))
private val TB_RING_COLORS = listOf(Color(0xFFFF1E42), Color(0xFF7C3AED), Color(0xFFFF5C77), Color(0xFFFF1E42))

fun heroAccentColor(kind: SpecialHeroKind): Color = when (kind) {
    SpecialHeroKind.MORPHLING -> Color(0xFF00E5FF)
    SpecialHeroKind.ANTI_MAGE -> Color(0xFFC084FC)
    SpecialHeroKind.PHANTOM_LANCER -> Color(0xFFFFB800)
    SpecialHeroKind.TINKER -> Color(0xFF00B4FF)
    SpecialHeroKind.TERRORBLADE -> Color(0xFFFF1E42)
    SpecialHeroKind.NONE -> Color(0xFFF5B841)
}

@DrawableRes
fun heroAvatarDrawable(kind: SpecialHeroKind): Int = when (kind) {
    SpecialHeroKind.MORPHLING -> R.drawable.avatar_morphling
    SpecialHeroKind.ANTI_MAGE -> R.drawable.avatar_antimage
    SpecialHeroKind.PHANTOM_LANCER -> R.drawable.avatar_phantom_lancer
    SpecialHeroKind.TINKER -> R.drawable.avatar_tinker
    SpecialHeroKind.TERRORBLADE -> R.drawable.avatar_terrorblade
    SpecialHeroKind.NONE -> R.drawable.avatar_morphling
}

@DrawableRes
fun heroCutoutDrawable(kind: SpecialHeroKind): Int = when (kind) {
    SpecialHeroKind.MORPHLING -> R.drawable.hero_morphling_cutout
    SpecialHeroKind.ANTI_MAGE -> R.drawable.hero_antimage_cutout
    SpecialHeroKind.PHANTOM_LANCER -> R.drawable.hero_phantom_lancer_cutout
    SpecialHeroKind.TINKER -> R.drawable.hero_tinker_cutout
    SpecialHeroKind.TERRORBLADE -> R.drawable.hero_terrorblade_cutout
    SpecialHeroKind.NONE -> R.drawable.hero_morphling_cutout
}

@DrawableRes
fun heroPortraitDrawable(kind: SpecialHeroKind): Int? = when (kind) {
    SpecialHeroKind.MORPHLING -> R.drawable.icon_hero_morphling
    SpecialHeroKind.ANTI_MAGE -> R.drawable.icon_hero_antimage
    SpecialHeroKind.PHANTOM_LANCER -> R.drawable.icon_hero_phantom_lancer
    SpecialHeroKind.TINKER -> R.drawable.icon_hero_tinker
    SpecialHeroKind.TERRORBLADE -> R.drawable.icon_hero_terrorblade
    SpecialHeroKind.NONE -> null
}

private fun heroDisplayLabel(kind: SpecialHeroKind): String = when (kind) {
    SpecialHeroKind.MORPHLING -> AgentProfile.MORPHLING_AGENT_NAME
    SpecialHeroKind.ANTI_MAGE -> AgentProfile.ANTI_MAGE_AGENT_NAME
    SpecialHeroKind.PHANTOM_LANCER -> AgentProfile.PHANTOM_LANCER_AGENT_NAME
    SpecialHeroKind.TINKER -> AgentProfile.TINKER_AGENT_NAME
    SpecialHeroKind.TERRORBLADE -> AgentProfile.TERRORBLADE_AGENT_NAME
    SpecialHeroKind.NONE -> AgentProfile.DEFAULT_AGENT_NAME
}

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
    val ringDuration = if (isWorking || counterspellForced || shiftPulse != AttributeShiftPulse.IDLE) 1_400 else 4_400
    val angle by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(ringDuration, easing = LinearEasing), RepeatMode.Restart),
        label = "ringRotation",
    )
    val pulse by transition.animateFloat(
        initialValue = 0.97f,
        targetValue = if (isWorking || counterspellForced) 1.04f else 1.015f,
        animationSpec = infiniteRepeatable(tween(if (isWorking) 900 else 2_500, easing = LinearEasing), RepeatMode.Reverse),
        label = "heroPulse",
    )
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1_600, easing = LinearEasing), RepeatMode.Restart),
        label = "fxPhase",
    )

    var tapCounter by remember { mutableIntStateOf(0) }
    val blinkProgress = remember { Animatable(0f) }
    val tapSquash = remember { Animatable(0f) }
    val burstProgress = remember { Animatable(0f) }

    val supportsOvalBlink = kind == SpecialHeroKind.MORPHLING || kind == SpecialHeroKind.ANTI_MAGE
    LaunchedEffect(kind, size >= 48.dp) {
        if (!supportsOvalBlink || size < 48.dp) return@LaunchedEffect
        while (true) {
            delay(if (kind == SpecialHeroKind.ANTI_MAGE) 4_200L else 4_800L)
            blinkProgress.animateTo(1f, tween(85, easing = FastOutSlowInEasing))
            blinkProgress.animateTo(0f, tween(115, easing = FastOutSlowInEasing))
        }
    }

    LaunchedEffect(tapCounter, skillTrigger) {
        if (tapCounter == 0 && skillTrigger == 0) return@LaunchedEffect
        if (supportsOvalBlink) {
            launch {
                blinkProgress.snapTo(0f)
                blinkProgress.animateTo(1f, tween(75, easing = FastOutSlowInEasing))
                delay(45)
                blinkProgress.animateTo(0f, tween(110, easing = FastOutSlowInEasing))
            }
        }
        launch {
            tapSquash.snapTo(0f)
            tapSquash.animateTo(1f, tween(95, easing = FastOutSlowInEasing))
            tapSquash.animateTo(0f, tween(210, easing = FastOutSlowInEasing))
        }
        launch {
            burstProgress.snapTo(1f)
            burstProgress.animateTo(0f, tween(1_350, easing = LinearEasing))
        }
    }

    val ringColors = remember(kind, shiftPulse, morphlingAgility) {
        when (kind) {
            SpecialHeroKind.ANTI_MAGE -> ANTI_MAGE_RING_COLORS
            SpecialHeroKind.PHANTOM_LANCER -> PL_RING_COLORS
            SpecialHeroKind.TINKER -> TINKER_RING_COLORS
            SpecialHeroKind.TERRORBLADE -> TB_RING_COLORS
            SpecialHeroKind.MORPHLING -> when {
                shiftPulse == AttributeShiftPulse.AGILITY || morphlingAgility >= 72 -> MORPHLING_AGI_RING_COLORS
                shiftPulse == AttributeShiftPulse.STRENGTH || morphlingAgility <= 28 -> MORPHLING_STR_RING_COLORS
                else -> MORPHLING_RING_COLORS
            }
            SpecialHeroKind.NONE -> MORPHLING_RING_COLORS
        }
    }
    val sweepBrush = remember(ringColors) { Brush.sweepGradient(ringColors) }
    val ringWidth = (size.value * 0.075f).coerceIn(1.8f, 4.5f).dp
    val showSpecialFx = isWorking || counterspellForced || burstProgress.value > 0.02f
    val activeShift = when {
        kind != SpecialHeroKind.MORPHLING -> AttributeShiftPulse.IDLE
        shiftPulse != AttributeShiftPulse.IDLE -> shiftPulse
        burstProgress.value > 0.02f || isWorking -> if (morphlingAgility >= 50) AttributeShiftPulse.AGILITY else AttributeShiftPulse.STRENGTH
        else -> AttributeShiftPulse.IDLE
    }
    val interactionSource = remember { MutableInteractionSource() }
    val imageRes = heroAvatarDrawable(kind)
    val contentDesc = heroDisplayLabel(kind)
    val glowColor = remember(kind, activeShift) {
        when {
            kind == SpecialHeroKind.MORPHLING && activeShift == AttributeShiftPulse.AGILITY -> Color(0xFF00FF87)
            kind == SpecialHeroKind.MORPHLING && activeShift == AttributeShiftPulse.STRENGTH -> Color(0xFFFF2A54)
            else -> heroAccentColor(kind)
        }
    }

    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .size(size)
            .graphicsLayer {
                val squash = tapSquash.value
                scaleX = pulse + squash * 0.07f
                scaleY = pulse - squash * 0.06f
            }
            .then(
                if (interactive || onTap != null) {
                    Modifier.clickable(interactionSource = interactionSource, indication = null) {
                        tapCounter++
                        onTap?.invoke()
                    }
                } else {
                    Modifier
                },
            )
            .drawBehind {
                val glowAlpha = if (showSpecialFx) 0.34f else 0.16f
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
                        brush = sweepBrush,
                        radius = this.size.minDimension / 2f - ringWidth.toPx() / 2f,
                        style = Stroke(width = ringWidth.toPx()),
                    )
                }
            }
            .padding(ringWidth + 1.dp),
    ) {
        Box(Modifier.fillMaxSize().clip(CircleShape)) {
            Image(
                painter = painterResource(imageRes),
                contentDescription = contentDesc,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
            val blink = blinkProgress.value
            if (supportsOvalBlink && blink > 0.01f) {
                Canvas(Modifier.fillMaxSize()) { drawHeroEyeBlink(kind = kind, progress = blink) }
            }
            if (showSpecialFx && kind != SpecialHeroKind.MORPHLING) {
                val strength = if (isWorking || counterspellForced) 0.90f else burstProgress.value.coerceIn(0f, 1f)
                Canvas(Modifier.fillMaxSize()) { drawHeroSignatureAura(kind = kind, phase = phase, intensity = strength) }
            }
            if (activeShift != AttributeShiftPulse.IDLE) {
                val strength = if (shiftPulse != AttributeShiftPulse.IDLE || isWorking) 0.90f else burstProgress.value.coerceIn(0f, 1f)
                Canvas(Modifier.fillMaxSize()) { drawAttributeShiftAura(mode = activeShift, phase = phase, intensity = strength) }
            }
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
        initialValue = -5f,
        targetValue = 5f,
        animationSpec = infiniteRepeatable(tween(2_800, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "levitate",
    )
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1_550, easing = LinearEasing), RepeatMode.Restart),
        label = "cutoutFxPhase",
    )

    var tapCounter by remember { mutableIntStateOf(0) }
    val blinkProgress = remember { Animatable(0f) }
    val tapSquash = remember { Animatable(0f) }
    val burstProgress = remember { Animatable(0f) }

    val supportsOvalBlink = kind == SpecialHeroKind.MORPHLING || kind == SpecialHeroKind.ANTI_MAGE
    LaunchedEffect(kind) {
        if (!supportsOvalBlink) return@LaunchedEffect
        while (true) {
            delay(if (kind == SpecialHeroKind.ANTI_MAGE) 4_000L else 4_600L)
            blinkProgress.animateTo(1f, tween(80, easing = FastOutSlowInEasing))
            blinkProgress.animateTo(0f, tween(115, easing = FastOutSlowInEasing))
        }
    }

    LaunchedEffect(tapCounter, skillTrigger) {
        if (tapCounter == 0 && skillTrigger == 0) return@LaunchedEffect
        if (supportsOvalBlink) {
            launch {
                blinkProgress.snapTo(0f)
                blinkProgress.animateTo(1f, tween(70, easing = FastOutSlowInEasing))
                delay(45)
                blinkProgress.animateTo(0f, tween(110, easing = FastOutSlowInEasing))
            }
        }
        launch {
            tapSquash.snapTo(0f)
            tapSquash.animateTo(1f, tween(90, easing = FastOutSlowInEasing))
            tapSquash.animateTo(0f, tween(220, easing = FastOutSlowInEasing))
        }
        launch {
            burstProgress.snapTo(1f)
            burstProgress.animateTo(0f, tween(1_450, easing = LinearEasing))
        }
    }

    val showSignatureFx = kind != SpecialHeroKind.MORPHLING && (isWorking || counterspellForced || burstProgress.value > 0.02f)
    val activeShift = when {
        kind != SpecialHeroKind.MORPHLING -> AttributeShiftPulse.IDLE
        shiftPulse != AttributeShiftPulse.IDLE -> shiftPulse
        burstProgress.value > 0.02f || isWorking -> if (morphlingAgility >= 50) AttributeShiftPulse.AGILITY else AttributeShiftPulse.STRENGTH
        else -> AttributeShiftPulse.IDLE
    }
    val interactionSource = remember { MutableInteractionSource() }
    val cutoutRes = heroCutoutDrawable(kind)
    val contentDesc = heroDisplayLabel(kind)
    val auraColor = remember(kind, activeShift) {
        when {
            kind == SpecialHeroKind.MORPHLING && activeShift == AttributeShiftPulse.AGILITY -> Color(0xFF00FF87)
            kind == SpecialHeroKind.MORPHLING && activeShift == AttributeShiftPulse.STRENGTH -> Color(0xFFFF2A54)
            else -> heroAccentColor(kind)
        }
    }

    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .size(size)
            .graphicsLayer {
                val squash = tapSquash.value
                translationY = floatY * density
                scaleX = 1f + squash * 0.07f
                scaleY = 1f - squash * 0.06f
            }
            .clickable(interactionSource = interactionSource, indication = null) {
                tapCounter++
                onTap?.invoke()
            }
            .drawBehind {
                val glowAlpha = if (showSignatureFx || activeShift != AttributeShiftPulse.IDLE) 0.42f else 0.22f
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(auraColor.copy(alpha = glowAlpha), auraColor.copy(alpha = glowAlpha * 0.28f), Color.Transparent),
                        center = center,
                        radius = this.size.minDimension * 0.58f,
                    ),
                    radius = this.size.minDimension * 0.58f,
                )
            },
    ) {
        // Phantom Lancer Doppelganger ghost split illusions flanking the foreground cutout!
        if (kind == SpecialHeroKind.PHANTOM_LANCER && showSignatureFx) {
            val splitPx = (sin(phase * PI).toFloat() * 0.5f + 0.5f) * 26f
            Image(
                painter = painterResource(cutoutRes),
                contentDescription = null,
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        translationX = -splitPx * density
                        scaleX = 0.86f
                        scaleY = 0.86f
                        alpha = 0.34f
                    },
            )
            Image(
                painter = painterResource(cutoutRes),
                contentDescription = null,
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        translationX = splitPx * density
                        scaleX = 0.86f
                        scaleY = 0.86f
                        alpha = 0.34f
                    },
            )
        }

        Image(
            painter = painterResource(cutoutRes),
            contentDescription = contentDesc,
            contentScale = ContentScale.Fit,
            modifier = Modifier.fillMaxSize(),
        )

        val blink = blinkProgress.value
        if (supportsOvalBlink && blink > 0.01f) {
            Canvas(Modifier.fillMaxSize()) { drawHeroEyeBlink(kind = kind, progress = blink) }
        }
        if (showSignatureFx) {
            val strength = if (isWorking || counterspellForced) 0.94f else burstProgress.value.coerceIn(0f, 1f)
            Canvas(Modifier.fillMaxSize()) { drawHeroSignatureAura(kind = kind, phase = phase, intensity = strength) }
        }
        if (activeShift != AttributeShiftPulse.IDLE) {
            val strength = if (shiftPulse != AttributeShiftPulse.IDLE || isWorking) 0.92f else burstProgress.value.coerceIn(0f, 1f)
            Canvas(Modifier.fillMaxSize()) { drawAttributeShiftAura(mode = activeShift, phase = phase, intensity = strength) }
        }
    }
}

private fun DrawScope.drawHeroSignatureAura(kind: SpecialHeroKind, phase: Float, intensity: Float) {
    when (kind) {
        SpecialHeroKind.ANTI_MAGE -> drawCounterspellShield(phase, intensity)
        SpecialHeroKind.PHANTOM_LANCER -> drawDoppelgangerAura(phase, intensity)
        SpecialHeroKind.TINKER -> drawRearmMatrixAura(phase, intensity)
        SpecialHeroKind.TERRORBLADE -> drawMetamorphosisAura(phase, intensity)
        else -> Unit
    }
}

private fun DrawScope.drawDoppelgangerAura(phase: Float, intensity: Float) {
    val radius = size.minDimension * 0.46f
    val strokeW = (radius * 0.035f).coerceAtLeast(1.5f)
    rotate(phase * 360f) {
        drawArc(
            color = Color(0xFFFFB800).copy(alpha = 0.75f * intensity),
            startAngle = 0f,
            sweepAngle = 110f,
            useCenter = false,
            topLeft = Offset(center.x - radius, center.y - radius),
            size = Size(radius * 2f, radius * 2f),
            style = Stroke(width = strokeW, cap = StrokeCap.Round),
        )
        drawArc(
            color = Color(0xFF00F0FF).copy(alpha = 0.8f * intensity),
            startAngle = 180f,
            sweepAngle = 110f,
            useCenter = false,
            topLeft = Offset(center.x - radius, center.y - radius),
            size = Size(radius * 2f, radius * 2f),
            style = Stroke(width = strokeW, cap = StrokeCap.Round),
        )
    }
}

private fun DrawScope.drawRearmMatrixAura(phase: Float, intensity: Float) {
    val radius = size.minDimension * 0.47f
    val strokeW = (radius * 0.032f).coerceAtLeast(1.5f)
    // Rotating tactical Defense Matrix octagon + Rearm energy ticks
    rotate(phase * 180f) {
        val hex = Path()
        for (i in 0 until 8) {
            val rad = Math.toRadians(i * 45.0)
            val x = center.x + radius * cos(rad).toFloat()
            val y = center.y + radius * sin(rad).toFloat()
            if (i == 0) hex.moveTo(x, y) else hex.lineTo(x, y)
        }
        hex.close()
        drawPath(hex, color = Color(0xFF00B4FF).copy(alpha = 0.14f * intensity))
        drawPath(hex, color = Color(0xFF67E8F9).copy(alpha = 0.72f * intensity), style = Stroke(width = strokeW))
    }
    rotate(-phase * 270f) {
        val inner = radius * 0.82f
        for (i in 0 until 6) {
            val start = i * 60f
            drawArc(
                color = Color(0xFFFF7A00).copy(alpha = 0.75f * intensity),
                startAngle = start,
                sweepAngle = 24f,
                useCenter = false,
                topLeft = Offset(center.x - inner, center.y - inner),
                size = Size(inner * 2f, inner * 2f),
                style = Stroke(width = strokeW * 1.2f, cap = StrokeCap.Butt),
            )
        }
    }
}

private fun DrawScope.drawMetamorphosisAura(phase: Float, intensity: Float) {
    val radius = size.minDimension * 0.48f
    val strokeW = (radius * 0.042f).coerceAtLeast(1.8f)
    drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(
                Color.Transparent,
                Color(0xFFFF1E42).copy(alpha = 0.24f * intensity),
                Color(0xFF7C3AED).copy(alpha = 0.48f * intensity),
            ),
            center = center,
            radius = radius,
        ),
        radius = radius,
    )
    // Demon sigil crimson slash arcs + rising soul embers
    for (i in 0 until 4) {
        val ang = phase * 360f + i * 90f
        drawArc(
            color = Color(0xFFFF1E42).copy(alpha = 0.82f * intensity),
            startAngle = ang,
            sweepAngle = 38f,
            useCenter = false,
            topLeft = Offset(center.x - radius * 0.94f, center.y - radius * 0.94f),
            size = Size(radius * 1.88f, radius * 1.88f),
            style = Stroke(width = strokeW, cap = StrokeCap.Round),
        )
    }
    for (i in 0 until 6) {
        val prog = (phase + i / 6f) % 1f
        val x = size.width * (0.20f + i * 0.12f)
        val y = size.height * (0.95f - prog * 0.90f)
        val alpha = sin(prog * PI).toFloat().coerceIn(0f, 1f) * intensity
        drawCircle(
            color = Color(0xFFFF5C77).copy(alpha = alpha),
            radius = strokeW * 0.9f,
            center = Offset(x, y),
        )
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
        drawRoundRect(lidColor, Offset(left, top), Size(eyeW, halfCover), CornerRadius(eyeW * 0.35f))
        drawRoundRect(lidColor, Offset(left, bottom - halfCover), Size(eyeW, halfCover), CornerRadius(eyeW * 0.35f))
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
        drawPath(path = path, color = Color(0xFFE879F9).copy(alpha = 0.16f * facetPulse))
        drawPath(path = path, color = Color(0xFFE9D5FF).copy(alpha = 0.48f * facetPulse), style = Stroke(width = hexStroke))
    }

    val arcCount = 4
    val boltStroke = (radius * 0.038f).coerceAtLeast(1.6f)
    for (i in 0 until arcCount) {
        val baseAngle = phase * 360f + i * (360f / arcCount)
        val bolt = Path()
        for (s in 0..5) {
            val t = s / 5f
            val angRad = Math.toRadians((baseAngle + t * 54f).toDouble())
            val jitter = if (s == 0 || s == 5) 0f else ((if ((s + i) % 2 == 0) 1f else -1f) * radius * 0.075f)
            val r = radius * 0.88f + jitter
            val px = cx + r * cos(angRad).toFloat()
            val py = cy + r * sin(angRad).toFloat()
            if (s == 0) bolt.moveTo(px, py) else bolt.lineTo(px, py)
        }
        drawPath(bolt, Color(0xFFC084FC).copy(alpha = 0.65f * intensity), style = Stroke(boltStroke * 2.1f, cap = StrokeCap.Round, join = StrokeJoin.Round))
        drawPath(bolt, Color(0xFFF5F3FF).copy(alpha = 0.95f * intensity), style = Stroke(boltStroke * 0.85f, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
    drawCircle(Color(0xFFE9D5FF).copy(alpha = 0.68f * intensity), radius - hexStroke, style = Stroke((radius * 0.045f).coerceAtLeast(1.8f)))
}

private fun DrawScope.drawAttributeShiftAura(mode: AttributeShiftPulse, phase: Float, intensity: Float) {
    val isAgility = mode == AttributeShiftPulse.AGILITY
    val primary = if (isAgility) Color(0xFF00FF87) else Color(0xFFFF2A54)
    val highlight = if (isAgility) Color(0xFFA7F3D0) else Color(0xFFFCA5A5)
    val radius = size.minDimension / 2f

    drawCircle(
        brush = Brush.radialGradient(
            colors = listOf(Color.Transparent, primary.copy(alpha = 0.22f * intensity), primary.copy(alpha = 0.52f * intensity)),
            center = center,
            radius = radius,
        ),
        radius = radius,
    )
    val streakCount = 7
    val strokeW = (radius * 0.042f).coerceAtLeast(1.6f)
    for (i in 0 until streakCount) {
        val progress = (phase + i / streakCount.toFloat()) % 1f
        val x = size.width * (0.16f + i * 0.115f)
        val y = if (isAgility) size.height * (1.05f - progress * 1.15f) else size.height * (-0.05f + progress * 1.15f)
        val tailLen = radius * 0.26f * (if (isAgility) 1f else -1f)
        val alpha = sin(progress * PI).toFloat().coerceIn(0f, 1f) * intensity
        drawLine(
            brush = Brush.verticalGradient(listOf(highlight.copy(alpha = alpha), primary.copy(alpha = alpha * 0.15f))),
            start = Offset(x, y),
            end = Offset(x, y + tailLen),
            strokeWidth = strokeW,
            cap = StrokeCap.Round,
        )
        drawCircle(highlight.copy(alpha = alpha), strokeW * 0.85f, Offset(x, y))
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
    SpecialHeroShimmerText(text, SpecialHeroKind.MORPHLING, style, modifier, maxLines, showSpecialBadge)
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
    val accent = heroAccentColor(kind)
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(7.dp),
        modifier = modifier,
    ) {
        Text(
            text = text,
            color = accent,
            style = style.copy(
                fontWeight = FontWeight.Bold,
                shadow = Shadow(color = accent.copy(alpha = 0.45f), offset = Offset(0f, 1.5f), blurRadius = 8f),
            ),
            maxLines = maxLines,
            overflow = TextOverflow.Ellipsis,
        )
        if (showSpecialBadge) {
            Text(
                text = stringResource(R.string.agent_special_badge),
                style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalDisplayFont, letterSpacing = 0.9.sp),
                color = accent,
                modifier = Modifier
                    .clip(CutCornerShape(4.dp))
                    .background(accent.copy(alpha = 0.16f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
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
    dotaFont: Boolean = false,
) {
    val styled = if (dotaFont) style.copy(fontFamily = TacticalDisplayFont, letterSpacing = 1.2.sp) else style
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
