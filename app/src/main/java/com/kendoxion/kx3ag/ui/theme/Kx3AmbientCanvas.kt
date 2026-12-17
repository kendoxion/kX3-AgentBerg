package com.kendoxion.kx3ag.ui.theme

import android.graphics.RuntimeShader
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.luminance

@Immutable
data class CanvasBloomPositions(
    val primaryX: Float,
    val primaryY: Float,
    val secondaryX: Float,
    val secondaryY: Float,
    val phaseOffset: Float,
)

object CanvasBloomGeometry {
    /**
     * Deterministically maps a nullable 64-bit seed to two balanced off-axis OLED atmospheric bloom anchors.
     * Kept in pure Kotlin so JVM unit tests verify anchor bounds & determinism directly.
     */
    fun fromSeed(seed: Long?): CanvasBloomPositions {
        if (seed == null) {
            return CanvasBloomPositions(
                primaryX = 0.16f,
                primaryY = 0.12f,
                secondaryX = 0.88f,
                secondaryY = 0.74f,
                phaseOffset = 0.25f,
            )
        }
        val h1 = mix64(seed)
        val h2 = mix64(seed xor SPLIT_MIX_GAMMA)
        val h3 = mix64(seed xor SPLIT_MIX_MUL_1)
        val pX = 0.08f + unitFraction(h1) * 0.42f
        val pY = 0.06f + unitFraction(h1 ushr 16) * 0.34f
        val sX = 0.56f + unitFraction(h2) * 0.38f
        val sY = 0.52f + unitFraction(h2 ushr 16) * 0.40f
        val phase = unitFraction(h3)
        return CanvasBloomPositions(
            primaryX = pX,
            primaryY = pY,
            secondaryX = sX,
            secondaryY = sY,
            phaseOffset = phase,
        )
    }

    private fun mix64(value: Long): Long {
        var z = value + SPLIT_MIX_GAMMA
        z = (z xor (z ushr 30)) * SPLIT_MIX_MUL_1
        z = (z xor (z ushr 27)) * SPLIT_MIX_MUL_2
        return z xor (z ushr 31)
    }

    private fun unitFraction(bits: Long): Float = ((bits ushr 40) and 0xFFFFFFL).toFloat() / 0xFFFFFF.toFloat()

    private const val SPLIT_MIX_GAMMA = -7046029254386353131L
    private const val SPLIT_MIX_MUL_1 = -4658895280553007687L
    private const val SPLIT_MIX_MUL_2 = -7723592293110705685L
}

/**
 * Ultra-calm OLED atmospheric canvas behind primary InvokerKX3 surfaces.
 * - Uses AGSL [RuntimeShader] with 8-bit OLED micro-dither on API 33+ (zero banding).
 * - Uses calibrated multi-stop Compose radial gradients on API 29–32.
 * - Capped at 6–10% luminance in dark mode so obsidian depth always stays calm and legible.
 * - Instantly degrades to solid [MaterialTheme.colorScheme.background] when disabled or in Lite Effects mode.
 */
@Composable
fun Kx3AmbientCanvas(
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    seed: Long? = null,
    content: @Composable BoxScope.() -> Unit = {},
) {
    val colors = MaterialTheme.colorScheme
    val lite = LocalLiteEffects.current
    val background = colors.background
    val isDark = background.luminance() < 0.5f

    if (!enabled || lite) {
        Box(modifier = modifier.background(background), content = content)
        return
    }

    val positions = remember(seed) { CanvasBloomGeometry.fromSeed(seed) }
    val primary = colors.primary
    val tertiary = colors.tertiary

    Box(modifier = modifier.background(background)) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            AmbientShaderLayer(
                background = background,
                primary = primary,
                tertiary = tertiary,
                positions = positions,
                isDark = isDark,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            AmbientGradientFallbackLayer(
                background = background,
                primary = primary,
                tertiary = tertiary,
                positions = positions,
                isDark = isDark,
                modifier = Modifier.fillMaxSize(),
            )
        }
        content()
    }
}

@RequiresApi(Build.VERSION_CODES.TIRAMISU)
@Composable
private fun AmbientShaderLayer(
    background: Color,
    primary: Color,
    tertiary: Color,
    positions: CanvasBloomPositions,
    isDark: Boolean,
    modifier: Modifier = Modifier,
) {
    val shaderHolder = remember { AmbientMeshShader() }
    Box(
        modifier = modifier.drawWithCache {
            val primaryIntensity = if (isDark) 0.095f else 0.065f
            val secondaryIntensity = if (isDark) 0.065f else 0.045f
            shaderHolder.configure(
                width = size.width.coerceAtLeast(1f),
                height = size.height.coerceAtLeast(1f),
                background = background,
                primary = primary,
                tertiary = tertiary,
                positions = positions,
                primaryIntensity = primaryIntensity,
                secondaryIntensity = secondaryIntensity,
            )
            onDrawBehind {
                drawRect(brush = shaderHolder.brush)
            }
        },
    )
}

@Composable
private fun AmbientGradientFallbackLayer(
    background: Color,
    primary: Color,
    tertiary: Color,
    positions: CanvasBloomPositions,
    isDark: Boolean,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier.drawWithCache {
            val primaryAlpha = if (isDark) 0.09f else 0.06f
            val secondaryAlpha = if (isDark) 0.06f else 0.04f
            val primaryGlow = Brush.radialGradient(
                colors = listOf(primary.copy(alpha = primaryAlpha), Color.Transparent),
                center = Offset(size.width * positions.primaryX, size.height * positions.primaryY),
                radius = size.maxDimension * 0.68f,
            )
            val secondaryGlow = Brush.radialGradient(
                colors = listOf(tertiary.copy(alpha = secondaryAlpha), Color.Transparent),
                center = Offset(size.width * positions.secondaryX, size.height * positions.secondaryY),
                radius = size.maxDimension * 0.62f,
            )
            onDrawBehind {
                drawRect(background)
                drawRect(primaryGlow)
                drawRect(secondaryGlow)
            }
        },
    )
}

@RequiresApi(Build.VERSION_CODES.TIRAMISU)
private class AmbientMeshShader {
    private val shader = RuntimeShader(AMBIENT_MESH_AGSL)
    val brush = ShaderBrush(shader)

    fun configure(
        width: Float,
        height: Float,
        background: Color,
        primary: Color,
        tertiary: Color,
        positions: CanvasBloomPositions,
        primaryIntensity: Float,
        secondaryIntensity: Float,
    ) {
        shader.setFloatUniform("uSize", width, height)
        shader.setFloatUniform("uBg", background.red, background.green, background.blue)
        shader.setFloatUniform("uPrimary", primary.red, primary.green, primary.blue)
        shader.setFloatUniform("uTertiary", tertiary.red, tertiary.green, tertiary.blue)
        shader.setFloatUniform("uAnchorA", positions.primaryX, positions.primaryY)
        shader.setFloatUniform("uAnchorB", positions.secondaryX, positions.secondaryY)
        shader.setFloatUniform("uPhase", positions.phaseOffset)
        shader.setFloatUniform("uIntensity", primaryIntensity, secondaryIntensity)
    }

    private companion object {
        val AMBIENT_MESH_AGSL = """
            uniform float2 uSize;
            uniform float3 uBg;
            uniform float3 uPrimary;
            uniform float3 uTertiary;
            uniform float2 uAnchorA;
            uniform float2 uAnchorB;
            uniform float uPhase;
            uniform float2 uIntensity;

            half4 main(float2 fragCoord) {
              float2 uv = fragCoord / max(uSize, float2(1.0));
              float aspect = uSize.x / max(uSize.y, 1.0);
              float2 p = float2(uv.x * aspect, uv.y);
              float2 a = float2(uAnchorA.x * aspect, uAnchorA.y);
              float2 b = float2(uAnchorB.x * aspect, uAnchorB.y);

              // Subtle organic contour warp so blooms feel silk-smooth on OLED panels
              float warp = 0.035 * sin(uv.y * 5.0 + uPhase * 6.2831853);
              float dA = length(p - a + float2(warp, -warp * 0.6));
              float dB = length(p - b + float2(-warp * 0.7, warp));

              float gA = exp(-dA * dA * 2.4) * uIntensity.x;
              float gB = exp(-dB * dB * 2.8) * uIntensity.y;

              float3 rgb = uBg;
              rgb = mix(rgb, uPrimary, clamp(gA, 0.0, 0.12));
              rgb = mix(rgb, uTertiary, clamp(gB, 0.0, 0.09));

              // Fine triangular-like dither suppresses dark-gray 8-bit AMOLED banding
              float noise = fract(sin(dot(fragCoord, float2(12.9898, 78.233))) * 43758.5453);
              rgb += (noise - 0.5) / 255.0;

              return half4(half3(clamp(rgb, 0.0, 1.0)), 1.0);
            }
        """.trimIndent()
    }
}
