package com.kendoxion.kx3ag.ui.components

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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.sin

/**
 * Aether-style animated squiggly/wavy horizontal progress indicator rendered in pure Compose Canvas.
 * Zero external library dependencies; runs smoothly at 60fps during streaming tools & reasoning.
 */
@Composable
fun AetherWavyProgressBar(
    modifier: Modifier = Modifier,
    color: Color = MaterialTheme.colorScheme.primary,
    trackColor: Color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.45f),
    strokeWidth: Dp = 2.25.dp,
    wavelength: Dp = 22.dp,
    amplitude: Dp = 2.6.dp,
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
            start = androidx.compose.ui.geometry.Offset(0f, midY),
            end = androidx.compose.ui.geometry.Offset(size.width, midY),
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
