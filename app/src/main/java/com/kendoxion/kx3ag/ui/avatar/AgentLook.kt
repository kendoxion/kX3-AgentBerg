package com.kendoxion.kx3ag.ui.avatar

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.data.chat.ChatTint
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.AgentShape
import com.kendoxion.kx3ag.data.settings.SpecialHeroKind
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map

data class AgentLook(
    val shape: AgentShape = AgentShape.CIRCLE,
    val tint: ChatTint = ChatTint.THEME,
    val workingShapes: List<AgentShape> = AgentProfile.DEFAULT_WORKING_SHAPES,
    val specialKind: SpecialHeroKind = SpecialHeroKind.NONE,
    val morphlingAgility: Int = AgentProfile.DEFAULT_MORPHLING_AGILITY,
) {
    val isMorphling: Boolean get() = specialKind == SpecialHeroKind.MORPHLING
    val isAntiMage: Boolean get() = specialKind == SpecialHeroKind.ANTI_MAGE
    val isSpecialHero: Boolean get() = specialKind != SpecialHeroKind.NONE

    companion object {
        fun of(agent: AgentProfile) = AgentLook(
            shape = agent.shape,
            tint = agent.tint,
            workingShapes = agent.workingShapes,
            specialKind = agent.specialKind,
            morphlingAgility = agent.morphlingAgility,
        )
    }
}

val LocalAgentLook = compositionLocalOf { AgentLook() }

@Composable
fun ProvideAgentLook(agentId: String? = null, content: @Composable () -> Unit) {
    val settings = (LocalContext.current.applicationContext as App).container.settings
    val looks = remember(settings, agentId) { settings.settings.map { AgentLook.of(it.agent(agentId)) }.distinctUntilChanged() }
    val look by looks.collectAsStateWithLifecycle(AgentLook())
    CompositionLocalProvider(LocalAgentLook provides look, content = content)
}
