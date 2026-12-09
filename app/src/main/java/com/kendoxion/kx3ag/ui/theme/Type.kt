package com.kendoxion.kx3ag.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.kendoxion.kx3ag.R

/**
 * Custom non-Google typography system (OFL, full Latin + Cyrillic):
 * - TacticalSans (Exo 2): crisp angular geometric UI sans replacing stock Google Sans / Roboto
 * - TacticalDisplay (Russo One): bold esports / private-client HUD display voice
 * - TacticalMono (JetBrains Mono): razor-sharp tabular telemetry & code numerals
 */
val TacticalSansFont = FontFamily(
    listOf(FontWeight.Normal, FontWeight.Medium, FontWeight.SemiBold, FontWeight.Bold, FontWeight.ExtraBold).map { weight ->
        Font(
            resId = R.font.exo2_variable,
            weight = weight,
            variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight)),
        )
    },
)

val TacticalDisplayFont = FontFamily(
    Font(resId = R.font.russo_one, weight = FontWeight.Normal),
    Font(resId = R.font.russo_one, weight = FontWeight.Bold),
    Font(resId = R.font.russo_one, weight = FontWeight.Black),
)

val TacticalMonoFont = FontFamily(
    listOf(FontWeight.Normal, FontWeight.Medium, FontWeight.SemiBold, FontWeight.Bold, FontWeight.ExtraBold).map { weight ->
        Font(
            resId = R.font.jetbrains_mono_variable,
            weight = weight,
            variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight)),
        )
    },
)

private fun TextStyle.inTacticalSans() = copy(fontFamily = TacticalSansFont)
private fun TextStyle.inTacticalHeading() = copy(fontFamily = TacticalSansFont, letterSpacing = (-0.2).sp)

val AssistantTypography: Typography = Typography().run {
    copy(
        displayLarge = displayLarge.inTacticalHeading(),
        displayMedium = displayMedium.inTacticalHeading(),
        displaySmall = displaySmall.inTacticalHeading(),
        headlineLarge = headlineLarge.inTacticalHeading(),
        headlineMedium = headlineMedium.inTacticalHeading(),
        headlineSmall = headlineSmall.inTacticalHeading(),
        titleLarge = titleLarge.inTacticalSans(),
        titleMedium = titleMedium.inTacticalSans(),
        titleSmall = titleSmall.inTacticalSans(),
        bodyLarge = bodyLarge.inTacticalSans(),
        bodyMedium = bodyMedium.inTacticalSans(),
        bodySmall = bodySmall.inTacticalSans(),
        labelLarge = labelLarge.inTacticalSans(),
        labelMedium = labelMedium.inTacticalSans(),
        labelSmall = labelSmall.inTacticalSans(),
        displayLargeEmphasized = displayLargeEmphasized.inTacticalHeading(),
        displayMediumEmphasized = displayMediumEmphasized.inTacticalHeading(),
        displaySmallEmphasized = displaySmallEmphasized.inTacticalHeading(),
        headlineLargeEmphasized = headlineLargeEmphasized.inTacticalHeading(),
        headlineMediumEmphasized = headlineMediumEmphasized.inTacticalHeading(),
        headlineSmallEmphasized = headlineSmallEmphasized.inTacticalHeading(),
        titleLargeEmphasized = titleLargeEmphasized.inTacticalSans(),
        titleMediumEmphasized = titleMediumEmphasized.inTacticalSans(),
        titleSmallEmphasized = titleSmallEmphasized.inTacticalSans(),
        bodyLargeEmphasized = bodyLargeEmphasized.inTacticalSans(),
        bodyMediumEmphasized = bodyMediumEmphasized.inTacticalSans(),
        bodySmallEmphasized = bodySmallEmphasized.inTacticalSans(),
        labelLargeEmphasized = labelLargeEmphasized.inTacticalSans(),
        labelMediumEmphasized = labelMediumEmphasized.inTacticalSans(),
        labelSmallEmphasized = labelSmallEmphasized.inTacticalSans(),
    )
}
