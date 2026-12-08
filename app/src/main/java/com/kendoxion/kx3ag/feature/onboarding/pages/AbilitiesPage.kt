package com.kendoxion.kx3ag.feature.onboarding.pages

import androidx.annotation.StringRes
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.feature.onboarding.OnboardingMotion
import com.kendoxion.kx3ag.feature.onboarding.reveal
import com.kendoxion.kx3ag.feature.onboarding.sims.AskScene
import com.kendoxion.kx3ag.feature.onboarding.sims.CodeScene
import com.kendoxion.kx3ag.feature.onboarding.sims.MemoryScene
import com.kendoxion.kx3ag.feature.onboarding.sims.PhoneScene
import com.kendoxion.kx3ag.feature.onboarding.sims.SCENE_HEIGHT
import com.kendoxion.kx3ag.feature.onboarding.sims.ScreenScene
import kotlinx.coroutines.launch

private enum class Ability(@StringRes val title: Int, @StringRes val caption: Int) {
    ASK(R.string.onboarding_ability_ask, R.string.onboarding_ability_ask_caption),
    SCREEN(R.string.onboarding_ability_screen, R.string.onboarding_ability_screen_caption),
    PHONE(R.string.onboarding_ability_phone, R.string.onboarding_ability_phone_caption),
    MEMORY(R.string.onboarding_ability_memory, R.string.onboarding_ability_memory_caption),
    CODE(R.string.onboarding_ability_code, R.string.onboarding_ability_code_caption),
}

@Composable
fun AbilitiesPage() {
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val advanceFrom = { ability: Ability ->
        if (ability.ordinal == list.firstVisibleItemIndex && !list.isScrollInProgress) {
            scope.launch { list.animateScrollToItem((ability.ordinal + 1) % Ability.entries.size) }
        }
    }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(OnboardingMotion.SectionGap),
    ) {
        Text(
            stringResource(R.string.onboarding_abilities_title),
            style = MaterialTheme.typography.headlineLargeEmphasized,
            modifier = Modifier.padding(horizontal = OnboardingMotion.ContentPadding).reveal(0),
        )
        @OptIn(ExperimentalFoundationApi::class)
        LazyRow(
            state = list,
            flingBehavior = rememberSnapFlingBehavior(list),
            contentPadding = PaddingValues(horizontal = OnboardingMotion.ContentPadding),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.reveal(1),
        ) {
            items(Ability.entries) { ability -> AbilityCard(ability) { advanceFrom(ability) } }
        }
    }
}

@Composable
private fun AbilityCard(ability: Ability, onCycle: () -> Unit) {
    Surface(shape = MaterialTheme.shapes.extraLarge, color = MaterialTheme.colorScheme.surfaceContainer, modifier = Modifier.width(CARD_WIDTH)) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            when (ability) {
                Ability.ASK -> AskScene(height = SCENE_HEIGHT, onCycle = onCycle)
                Ability.SCREEN -> ScreenScene(onCycle = onCycle)
                Ability.PHONE -> PhoneScene(onCycle = onCycle)
                Ability.MEMORY -> MemoryScene(onCycle = onCycle)
                Ability.CODE -> CodeScene(onCycle = onCycle)
            }
            Column(Modifier.padding(horizontal = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(stringResource(ability.title), style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(stringResource(ability.caption), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

private val CARD_WIDTH = 280.dp
