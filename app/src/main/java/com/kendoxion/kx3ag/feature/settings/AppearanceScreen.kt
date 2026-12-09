package com.kendoxion.kx3ag.feature.settings

import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Auto_awesome
import com.composables.icons.materialsymbols.rounded.Check_circle
import com.composables.icons.materialsymbols.rounded.Network_check
import com.composables.icons.materialsymbols.rounded.Swipe_left
import com.composables.icons.materialsymbols.rounded.Swipe_right
import com.composables.icons.materialsymbols.rounded.Translate
import com.composables.icons.materialsymbols.rounded.Tune
import com.composables.icons.materialsymbols.rounded.Vibration
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.AppThemePreset
import com.kendoxion.kx3ag.data.settings.InterfaceSettings
import com.kendoxion.kx3ag.ui.components.DropdownOption
import com.kendoxion.kx3ag.ui.components.SectionHeader
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics
import com.kendoxion.kx3ag.ui.locale.AppLanguage
import com.kendoxion.kx3ag.ui.locale.AppLocale
import com.kendoxion.kx3ag.ui.theme.BrandColors
import com.kendoxion.kx3ag.ui.theme.DynamicColorSupport
import com.kendoxion.kx3ag.ui.theme.ThemeSwatch
import kotlin.math.roundToInt

@Composable
fun AppearanceScreen(onBack: () -> Unit) {
    val viewModel = appViewModel { SettingsViewModel(it.settings) }
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val haptics = rememberHaptics()
    val swipes = swipeOptions()
    val context = LocalContext.current
    val activity = LocalActivity.current
    val autoLabel = stringResource(R.string.appearance_language_auto)
    val languages = remember(autoLabel) {
        listOf(DropdownOption<AppLanguage?>(null, autoLabel)) + AppLanguage.entries.map { DropdownOption<AppLanguage?>(it, it.nativeName) }
    }
    val visibleSwatches = remember {
        BrandColors.swatches.filter { it.preset != AppThemePreset.SYSTEM_DYNAMIC || DynamicColorSupport.isAvailable }
    }

    SettingsScaffold(stringResource(R.string.settings_appearance), onBack) { padding ->
        val current = settings ?: return@SettingsScaffold
        val activePreset = current.ui.resolvedTheme
        Column(Modifier.settingsPage(padding)) {
            SectionHeader(stringResource(R.string.appearance_section_themes), topPadding = 8.dp)
            ThemeSwatchGrid(
                swatches = visibleSwatches,
                selected = activePreset,
                onSelect = { chosen ->
                    haptics.tick()
                    viewModel.updateInterface {
                        it.copy(
                            themePreset = chosen,
                            dynamicColors = chosen == AppThemePreset.SYSTEM_DYNAMIC,
                        )
                    }
                },
                modifier = Modifier.padding(bottom = 10.dp),
            )

            SectionHeader(stringResource(R.string.appearance_section_language))
            CardGroup {
                card { shape ->
                    MenuCard(
                        icon = MaterialSymbols.Rounded.Translate,
                        title = stringResource(R.string.appearance_language),
                        options = languages,
                        selected = AppLocale.current(context).takeUnless { AppLocale.isAuto(context) },
                        onSelect = { language ->
                            activity?.let { if (language == null) AppLocale.useSystem(it) else AppLocale.choose(it, language) }
                        },
                        shape = shape,
                    )
                }
                card { shape ->
                    SwitchCard(
                        icon = MaterialSymbols.Rounded.Network_check,
                        title = stringResource(R.string.appearance_show_backend_status),
                        summary = stringResource(R.string.appearance_show_backend_status_summary),
                        checked = current.ui.showBackendStatus,
                        onCheckedChange = { enabled -> viewModel.updateInterface { it.copy(showBackendStatus = enabled) } },
                        shape = shape,
                    )
                }
                card { shape ->
                    SwitchCard(
                        icon = MaterialSymbols.Rounded.Auto_awesome,
                        title = stringResource(R.string.lobby_show_toggle),
                        summary = stringResource(R.string.lobby_show_toggle_summary),
                        checked = current.ui.showLobbyHero,
                        onCheckedChange = { enabled -> viewModel.updateInterface { it.copy(showLobbyHero = enabled) } },
                        shape = shape,
                    )
                }
            }

            SectionHeader(stringResource(R.string.appearance_section_chat_list))
            CardGroup {
                card { shape ->
                    MenuCard(
                        icon = MaterialSymbols.Rounded.Swipe_right,
                        title = stringResource(R.string.appearance_swipe_right),
                        options = swipes,
                        selected = current.ui.swipeRight,
                        onSelect = { action -> viewModel.updateInterface { it.copy(swipeRight = action) } },
                        shape = shape,
                    )
                }
                card { shape ->
                    MenuCard(
                        icon = MaterialSymbols.Rounded.Swipe_left,
                        title = stringResource(R.string.appearance_swipe_left),
                        options = swipes,
                        selected = current.ui.swipeLeft,
                        onSelect = { action -> viewModel.updateInterface { it.copy(swipeLeft = action) } },
                        shape = shape,
                    )
                }
            }

            SectionHeader(stringResource(R.string.appearance_section_feedback))
            CardGroup {
                card { shape ->
                    SwitchCard(
                        icon = MaterialSymbols.Rounded.Vibration,
                        title = stringResource(R.string.appearance_haptics),
                        summary = stringResource(R.string.appearance_haptics_summary),
                        checked = current.ui.haptics,
                        onCheckedChange = { value -> viewModel.updateInterface { it.copy(haptics = value) } },
                        shape = shape,
                    )
                }
                card { shape ->
                    SliderCard(
                        icon = MaterialSymbols.Rounded.Tune,
                        title = stringResource(R.string.appearance_haptic_strength),
                        value = current.ui.hapticStrength,
                        range = InterfaceSettings.MIN_HAPTIC_STRENGTH..1f,
                        steps = HAPTIC_STEPS,
                        enabled = current.ui.haptics,
                        valueLabel = { stringResource(R.string.appearance_haptic_strength_value, (it * PERCENT).roundToInt()) },
                        onDrag = { level -> haptics.preview(level) },
                        onCommit = { value -> viewModel.updateInterface { it.copy(hapticStrength = value) } },
                        shape = shape,
                    )
                }
            }
        }
    }
}

@Composable
private fun ThemeSwatchGrid(
    swatches: List<ThemeSwatch>,
    selected: AppThemePreset,
    onSelect: (AppThemePreset) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = modifier.fillMaxWidth()) {
        swatches.chunked(2).forEach { pair ->
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                pair.forEach { swatch ->
                    ThemeSwatchCard(
                        swatch = swatch,
                        selected = swatch.preset == selected,
                        onClick = { onSelect(swatch.preset) },
                        modifier = Modifier.weight(1f),
                    )
                }
                if (pair.size == 1) {
                    Box(Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun ThemeSwatchCard(
    swatch: ThemeSwatch,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(
            width = if (selected) 1.75.dp else 1.dp,
            color = if (selected) swatch.previewPrimary else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.55f),
        ),
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(swatch.previewSurface)
                        .padding(horizontal = 7.dp, vertical = 5.dp),
                ) {
                    Box(Modifier.size(12.dp).clip(CircleShape).background(swatch.previewPrimary))
                    Box(Modifier.size(12.dp).clip(CircleShape).background(swatch.previewSecondary))
                    Box(Modifier.size(12.dp).clip(CircleShape).background(swatch.previewTertiary))
                }
                when {
                    selected -> Icon(
                        imageVector = MaterialSymbols.Rounded.Check_circle,
                        contentDescription = null,
                        tint = swatch.previewPrimary,
                        modifier = Modifier.size(19.dp),
                    )
                    swatch.isTest -> Text(
                        text = stringResource(R.string.theme_badge_test),
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = swatch.previewSecondary,
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(swatch.previewSecondary.copy(alpha = 0.16f))
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                    )
                }
            }
            Text(
                text = stringResource(swatch.titleRes),
                style = MaterialTheme.typography.labelLarge,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

private const val PERCENT = 100
private const val HAPTIC_STEPS = 7
