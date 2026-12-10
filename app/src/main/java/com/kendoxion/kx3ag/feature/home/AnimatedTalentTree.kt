package com.kendoxion.kx3ag.feature.home

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.kendoxion.kx3ag.data.settings.AgentTalents
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

private val TALENT_LEVELS = intArrayOf(10, 15, 20, 25)
private val BRANCH_Y_FRACS = floatArrayOf(0.65f, 0.525f, 0.40f, 0.275f)
private val BRANCH_SPANS = floatArrayOf(0.285f, 0.275f, 0.245f, 0.195f)
private val BRANCH_LIFTS = floatArrayOf(0.085f, 0.088f, 0.090f, 0.095f)

private val STEEL_DIM = Color(0xFF3E4654)
private val STEEL_HIGHLIGHT = Color(0xFF5A6577)
private val GOLD_BLOOM = Color(0xFFFF7A00)
private val GOLD_MID = Color(0xFFFFB800)
private val GOLD_CORE = Color(0xFFFFF6C8)

/**
 * Authentic animated Dota 2 Talent Tree emblem with per-branch ignition animation:
 * - Unpicked branches remain brushed gunmetal steel.
 * - Picking Left/Right at tier 10/15/20/25 ignites that exact branch outward from the trunk
 *   via De Casteljau quadratic subdivision with a traveling golden spark head, expanding halo,
 *   drifting ember sparks, trunk illumination, and glowing bottom 8-segment level arc.
 */
@Composable
fun AnimatedDotaTalentTreeEmblem(
    talentChoices: Map<Int, Int>,
    allUnlocked: Boolean,
    size: Dp = 46.dp,
    modifier: Modifier = Modifier,
) {
    // 8 branch states: index = tierIdx * 2 + (0 = left, 1 = right)
    val activeStates = BooleanArray(8) { idx ->
        val level = TALENT_LEVELS[idx / 2]
        val side = if (idx % 2 == 0) AgentTalents.CHOICE_LEFT else AgentTalents.CHOICE_RIGHT
        allUnlocked || talentChoices[level] == side
    }

    val fills = FloatArray(8)
    val bursts = FloatArray(8)

    for (i in 0 until 8) {
        val active = activeStates[i]
        val fill by animateFloatAsState(
            targetValue = if (active) 1f else 0f,
            animationSpec = tween(durationMillis = 520, easing = FastOutSlowInEasing),
            label = "talentBranchFill_$i",
        )
        fills[i] = fill

        var prevActive by remember { mutableStateOf(active) }
        val burst = remember { Animatable(0f) }
        LaunchedEffect(active) {
            if (active && !prevActive) {
                burst.snapTo(1f)
                burst.animateTo(0f, animationSpec = tween(durationMillis = 720, easing = FastOutSlowInEasing))
            }
            prevActive = active
        }
        bursts[i] = burst.value
    }

    val litCount = activeStates.count { it }
    val highestLitTier = (3 downTo 0).firstOrNull { t -> activeStates[t * 2] || activeStates[t * 2 + 1] } ?: -1
    val targetTrunkFrac = when (highestLitTier) {
        -1 -> 0f
        0 -> 0.34f
        1 -> 0.56f
        2 -> 0.78f
        else -> 1f
    }
    val trunkFill by animateFloatAsState(
        targetValue = targetTrunkFrac,
        animationSpec = tween(durationMillis = 480, easing = FastOutSlowInEasing),
        label = "talentTrunkFill",
    )

    val ambientPulse = if (litCount > 0) {
        val infinite = rememberInfiniteTransition(label = "talentTreePulse")
        val pulse by infinite.animateFloat(
            initialValue = 0.78f,
            targetValue = 1.0f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 1600, easing = LinearEasing),
                repeatMode = RepeatMode.Reverse,
            ),
            label = "talentAuraBreath",
        )
        pulse
    } else {
        0f
    }

    val branchPath = remember { Path() }
    val litPath = remember { Path() }

    Canvas(modifier = modifier.size(size)) {
        val w = this.size.width
        val h = this.size.height
        val cx = w * 0.5f
        val cy = h * 0.49f
        val radius = minOf(w, h) * 0.48f

        // 1. Obsidian-steel medallion disc backdrop
        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(Color(0xFF1F2530), Color(0xFF11151C), Color(0xFF07090E)),
                center = Offset(cx, cy * 0.92f),
                radius = radius,
            ),
            radius = radius,
            center = Offset(cx, cy),
        )

        // Warm ambient Dota talent glow behind lit branches (stronger at Lv.30 Grandmaster)
        if (litCount > 0) {
            val intensity = (0.14f + (litCount / 8f) * 0.28f) * ambientPulse
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(
                        GOLD_MID.copy(alpha = intensity),
                        GOLD_BLOOM.copy(alpha = intensity * 0.45f),
                        Color.Transparent,
                    ),
                    center = Offset(cx, h * 0.46f),
                    radius = radius * 0.94f,
                ),
                radius = radius * 0.94f,
                center = Offset(cx, h * 0.46f),
            )
        }

        // 2. Central vertical trunk (unlit steel base + animated molten-gold core)
        val trunkBottom = h * 0.74f
        val trunkTop = h * 0.16f
        val trunkStroke = (w * 0.068f).coerceAtLeast(1.8f)

        drawLine(
            color = STEEL_DIM,
            start = Offset(cx, trunkBottom),
            end = Offset(cx, trunkTop),
            strokeWidth = trunkStroke,
            cap = StrokeCap.Round,
        )
        drawLine(
            color = STEEL_HIGHLIGHT.copy(alpha = 0.45f),
            start = Offset(cx, trunkBottom),
            end = Offset(cx, trunkTop),
            strokeWidth = trunkStroke * 0.35f,
            cap = StrokeCap.Round,
        )

        if (trunkFill > 0.01f) {
            val litTopY = trunkBottom - (trunkBottom - trunkTop) * trunkFill
            drawLine(
                color = GOLD_BLOOM.copy(alpha = 0.45f * ambientPulse),
                start = Offset(cx, trunkBottom),
                end = Offset(cx, litTopY),
                strokeWidth = trunkStroke * 2.4f,
                cap = StrokeCap.Round,
            )
            drawLine(
                brush = Brush.verticalGradient(
                    colors = listOf(GOLD_CORE, GOLD_MID, GOLD_BLOOM),
                    startY = litTopY,
                    endY = trunkBottom,
                ),
                start = Offset(cx, trunkBottom),
                end = Offset(cx, litTopY),
                strokeWidth = trunkStroke * 1.05f,
                cap = StrokeCap.Round,
            )
        }

        // 3. Draw all 4 tiers × 2 sides (Left & Right curved branches)
        val branchStroke = (w * 0.056f).coerceAtLeast(1.5f)
        for (tierIdx in 0 until 4) {
            val yStart = h * BRANCH_Y_FRACS[tierIdx]
            val span = w * BRANCH_SPANS[tierIdx]
            val lift = h * BRANCH_LIFTS[tierIdx]

            for (sideIdx in 0..1) {
                val dir = if (sideIdx == 0) -1f else 1f
                val idx = tierIdx * 2 + sideIdx
                val p0 = Offset(cx, yStart)
                val p1 = Offset(cx + dir * span * 0.56f, yStart - lift * 0.22f)
                val p2 = Offset(cx + dir * span, yStart - lift)

                // Unlit brushed steel leaf branch
                branchPath.reset()
                branchPath.moveTo(p0.x, p0.y)
                branchPath.quadraticTo(p1.x, p1.y, p2.x, p2.y)
                drawPath(
                    path = branchPath,
                    color = STEEL_DIM,
                    style = Stroke(width = branchStroke, cap = StrokeCap.Round),
                )

                val fill = fills[idx]
                val burst = bursts[idx]
                if (fill > 0.01f) {
                    drawIgnitedBezierBranch(
                        path = litPath,
                        p0 = p0,
                        p1 = p1,
                        p2 = p2,
                        progress = fill,
                        burst = burst,
                        ambientPulse = ambientPulse,
                        baseStroke = branchStroke,
                        dir = dir,
                    )
                }
            }
        }

        // 4. Bottom Dota 2 8-segment curved talent pip arc
        val arcMargin = w * 0.10f
        val arcSize = Size(w - arcMargin * 2f, h - arcMargin * 2f)
        val arcTopLeft = Offset(arcMargin, arcMargin)
        val segStroke = (w * 0.052f).coerceAtLeast(1.6f)
        val totalSpanDeg = 104f
        val startBaseDeg = 90f + totalSpanDeg * 0.5f // 142° (left bottom) -> 38° (right bottom)
        val gapDeg = 4.2f
        val segSweep = (totalSpanDeg - gapDeg * 7f) / 8f

        for (seg in 0 until 8) {
            val segStart = startBaseDeg - seg * (segSweep + gapDeg) - segSweep
            val isLit = seg < litCount
            if (isLit) {
                drawArc(
                    color = GOLD_BLOOM.copy(alpha = 0.45f * ambientPulse),
                    startAngle = segStart,
                    sweepAngle = segSweep,
                    useCenter = false,
                    topLeft = arcTopLeft,
                    size = arcSize,
                    style = Stroke(width = segStroke * 2.1f, cap = StrokeCap.Butt),
                )
            }
            drawArc(
                color = if (isLit) GOLD_CORE else Color(0xFF2B313C),
                startAngle = segStart,
                sweepAngle = segSweep,
                useCenter = false,
                topLeft = arcTopLeft,
                size = arcSize,
                style = Stroke(width = segStroke, cap = StrokeCap.Butt),
            )
        }
    }
}

private fun DrawScope.drawIgnitedBezierBranch(
    path: Path,
    p0: Offset,
    p1: Offset,
    p2: Offset,
    progress: Float,
    burst: Float,
    ambientPulse: Float,
    baseStroke: Float,
    dir: Float,
) {
    val t = progress.coerceIn(0f, 1f)
    // Exact De Casteljau quadratic Bezier subdivision for sub-curve [0, t]
    val q0 = Offset(p0.x + (p1.x - p0.x) * t, p0.y + (p1.y - p0.y) * t)
    val q1 = Offset(p1.x + (p2.x - p1.x) * t, p1.y + (p2.y - p1.y) * t)
    val tip = Offset(q0.x + (q1.x - q0.x) * t, q0.y + (q1.y - q0.y) * t)

    path.reset()
    path.moveTo(p0.x, p0.y)
    path.quadraticTo(q0.x, q0.y, tip.x, tip.y)

    // Outer molten amber bloom
    drawPath(
        path = path,
        color = GOLD_BLOOM.copy(alpha = (0.36f * ambientPulse + 0.44f * burst).coerceAtMost(0.95f)),
        style = Stroke(width = baseStroke * (2.5f + burst * 1.4f), cap = StrokeCap.Round),
    )
    // Radiant gold body
    drawPath(
        path = path,
        color = GOLD_MID,
        style = Stroke(width = baseStroke * (1.12f + burst * 0.25f), cap = StrokeCap.Round),
    )
    // Incandescent white-gold core
    drawPath(
        path = path,
        color = GOLD_CORE.copy(alpha = (0.85f + 0.15f * burst).coerceAtMost(1f)),
        style = Stroke(width = baseStroke * 0.46f, cap = StrokeCap.Round),
    )

    // Traveling spark tip while sweeping out OR ignition burst flare
    val sparkIntensity = maxOf(burst, if (t in 0.05f..0.97f) 0.9f else 0f)
    if (sparkIntensity > 0.04f) {
        val flareR = baseStroke * (2.2f + (1f - burst) * 2.4f)
        drawCircle(
            brush = Brush.radialGradient(
                colors = listOf(
                    GOLD_CORE.copy(alpha = sparkIntensity * 0.95f),
                    GOLD_MID.copy(alpha = sparkIntensity * 0.55f),
                    Color.Transparent,
                ),
                center = tip,
                radius = flareR,
            ),
            radius = flareR,
            center = tip,
        )
        // Expanding ignition ring + 4 golden embers floating off the branch
        if (burst > 0.05f) {
            val waveProgress = 1f - burst
            val ringRadius = baseStroke * (1.4f + waveProgress * 4.2f)
            drawCircle(
                color = GOLD_CORE.copy(alpha = burst * 0.72f),
                radius = ringRadius,
                center = tip,
                style = Stroke(width = (baseStroke * 0.45f).coerceAtLeast(1f)),
            )
            for (s in 0 until 4) {
                val angle = (s * 75.0 + if (dir < 0f) 140.0 else -40.0) * PI / 180.0
                val dist = baseStroke * (1.2f + waveProgress * (3.8f + s * 0.9f))
                val sx = tip.x + (cos(angle) * dist).toFloat()
                val sy = tip.y + (sin(angle) * dist).toFloat() - waveProgress * baseStroke * 1.4f
                drawCircle(
                    color = GOLD_CORE.copy(alpha = burst * 0.9f),
                    radius = (baseStroke * (0.34f * burst + 0.12f)).coerceAtLeast(0.8f),
                    center = Offset(sx, sy),
                )
            }
        }
    }
}
