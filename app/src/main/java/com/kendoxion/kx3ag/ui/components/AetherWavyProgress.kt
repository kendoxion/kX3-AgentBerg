package com.kendoxion.kx3ag.ui.components

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.kendoxion.kx3ag.data.settings.ProgressBarStyle
import com.kendoxion.kx3ag.ui.theme.LocalProgressBarStyle
import kotlin.math.PI
import kotlin.math.sin

/**
 * Adaptive progress indicator respecting [LocalProgressBarStyle]:
 * - [ProgressBarStyle.SQUIGGLY]: Aether-inspired 60fps animated sine wave in pure Compose Canvas.
 * - [ProgressBarStyle.FLAT]: Razor-clean animated linear sweep indicator.
 */
@Composable
fun AetherWavyProgressBar(
    modifier: Modifier = Modifier,
    color: Color = MaterialTheme.colorScheme.primary,
    trackColor: Color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.45f),
    strokeWidth: Dp = 2.25.dp,
    wavelength: Dp = 22.dp,
    amplitude: Dp = 2.6.dp,
    style: ProgressBarStyle = LocalProgressBarStyle.current,
) {
    when (style) {
        ProgressBarStyle.SQUIGGLY -> SquigglyProgressCanvas(
            modifier = modifier,
            color = color,
            trackColor = trackColor,
            strokeWidth = strokeWidth,
            wavelength = wavelength,
            amplitude = amplitude,
        )
        ProgressBarStyle.FLAT -> FlatProgressCanvas(
            modifier = modifier,
            color = color,
            trackColor = trackColor,
            strokeWidth = strokeWidth,
        )
    }
}

@Composable
private fun SquigglyProgressCanvas(
    modifier: Modifier,
    color: Color,
    trackColor: Color,
    strokeWidth: Dp,
    wavelength: Dp,
    amplitude: Dp,
) {
    val transition = rememberInfiniteTransition(label = "aether-wavy-progress")
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = (2.0 * PI).toFloat(),
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 950, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "wave-phase",
    )

    Canvas(modifier = modifier.fillMaxWidth().height(10.dp)) {
        val midY = size.height / 2f
        val strokePx = strokeWidth.toPx()
        val wavePx = wavelength.toPx().coerceAtLeast(8f)
        val ampPx = amplitude.toPx().coerceAtMost((size.height - strokePx) / 2f)

        drawLine(
            color = trackColor,
            start = Offset(0f, midY),
            end = Offset(size.width, midY),
            strokeWidth = (strokePx * 0.6f).coerceAtLeast(1f),
            cap = StrokeCap.Round,
        )

        val path = Path()
        val stepPx = 3f
        var x = 0f
        var first = true
        while (x <= size.width) {
            val angle = (x / wavePx) * (2.0 * PI) - phase
            val y = midY + sin(angle).toFloat() * ampPx
            if (first) {
                path.moveTo(x, y)
                first = false
            } else {
                path.lineTo(x, y)
            }
            x += stepPx
        }
        val endAngle = (size.width / wavePx) * (2.0 * PI) - phase
        path.lineTo(size.width, midY + sin(endAngle).toFloat() * ampPx)

        drawPath(
            path = path,
            color = color,
            style = Stroke(width = strokePx, cap = StrokeCap.Round, join = StrokeJoin.Round),
        )
    }
}

@Composable
private fun FlatProgressCanvas(
    modifier: Modifier,
    color: Color,
    trackColor: Color,
    strokeWidth: Dp,
) {
    val transition = rememberInfiniteTransition(label = "kx3-flat-progress")
    val head by transition.animateFloat(
        initialValue = -0.35f,
        targetValue = 1.15f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1200, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "flat-head",
    )

    Canvas(modifier = modifier.fillMaxWidth().height(10.dp)) {
        val midY = size.height / 2f
        val strokePx = (strokeWidth.toPx() * 1.15f).coerceAtLeast(2.5f)
        drawLine(
            color = trackColor,
            start = Offset(0f, midY),
            end = Offset(size.width, midY),
            strokeWidth = strokePx,
            cap = StrokeCap.Round,
        )
        val segmentWidth = size.width * 0.34f
        val startX = (head * size.width).coerceIn(0f, size.width)
        val endX = (head * size.width + segmentWidth).coerceIn(0f, size.width)
        if (endX > startX) {
            drawLine(
                color = color,
                start = Offset(startX, midY),
                end = Offset(endX, midY),
                strokeWidth = strokePx,
                cap = StrokeCap.Round,
            )
        }
    }
}
