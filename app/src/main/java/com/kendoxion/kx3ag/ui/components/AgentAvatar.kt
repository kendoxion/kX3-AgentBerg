package com.kendoxion.kx3ag.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.kendoxion.kx3ag.ui.avatar.AgentLook
import com.kendoxion.kx3ag.ui.avatar.BotAvatar
import com.kendoxion.kx3ag.ui.avatar.KnockoutStage
import com.kendoxion.kx3ag.ui.avatar.LocalAgentLook
import com.kendoxion.kx3ag.ui.avatar.SpecialHeroAnimatedAvatar
import com.kendoxion.kx3ag.ui.avatar.TypingAttention

@Composable
fun AgentAvatar(
    isWorking: Boolean,
    modifier: Modifier = Modifier,
    size: Dp = 32.dp,
    look: AgentLook = LocalAgentLook.current,
    interactive: Boolean = false,
    typing: TypingAttention? = null,
    listeningLevel: Float? = null,
    knockout: KnockoutStage? = null,
    watchingBelow: Boolean = false,
    lookAt: Offset = Offset.Zero,
) {
    if (look.isSpecialHero) {
        SpecialHeroAnimatedAvatar(
            kind = look.specialKind,
            size = size,
            isWorking = isWorking,
            modifier = modifier,
            interactive = interactive,
            morphlingAgility = look.morphlingAgility,
        )
        return
    }
    val colors = look.tint.boldColors()
    BotAvatar(
        isWorking = isWorking,
        restShape = look.shape,
        workingShapes = look.workingShapes,
        size = size,
        modifier = modifier,
        bodyColor = colors.container,
        eyeColor = colors.content,
        punchable = interactive,
        typing = typing,
        listeningLevel = listeningLevel,
        knockout = knockout,
        watchingBelow = watchingBelow,
        lookAt = lookAt,
    )
}
