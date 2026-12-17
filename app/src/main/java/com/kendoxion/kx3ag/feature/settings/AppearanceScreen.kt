package com.kendoxion.kx3ag.feature.settings

import android.os.Build
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Auto_awesome
import com.composables.icons.materialsymbols.rounded.Autorenew
import com.composables.icons.materialsymbols.rounded.Check
import com.composables.icons.materialsymbols.rounded.Check_circle
import com.composables.icons.materialsymbols.rounded.Compress
import com.composables.icons.materialsymbols.rounded.Layers
import com.composables.icons.materialsymbols.rounded.Line_weight
import com.composables.icons.materialsymbols.rounded.Network_check
import com.composables.icons.materialsymbols.rounded.Palette
import com.composables.icons.materialsymbols.rounded.Swipe_left
import com.composables.icons.materialsymbols.rounded.Swipe_right
import com.composables.icons.materialsymbols.rounded.Translate
import com.composables.icons.materialsymbols.rounded.Tune
import com.composables.icons.materialsymbols.rounded.Vibration
import com.composables.icons.materialsymbols.rounded.Visibility
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.AppThemePreset
import com.kendoxion.kx3ag.data.settings.ChatDensity
import com.kendoxion.kx3ag.data.settings.InterfaceSettings
import com.kendoxion.kx3ag.data.settings.Kx3GlassMode
import com.kendoxion.kx3ag.data.settings.ProgressBarStyle
import com.kendoxion.kx3ag.ui.components.AetherWavyProgressBar
import com.kendoxion.kx3ag.ui.components.DropdownOption
import com.kendoxion.kx3ag.ui.components.SectionHeader
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics
import com.kendoxion.kx3ag.ui.locale.AppLanguage
import com.kendoxion.kx3ag.ui.locale.AppLocale
import com.kendoxion.kx3ag.ui.theme.BrandColors
import com.kendoxion.kx3ag.ui.theme.DynamicColorSupport
import com.kendoxion.kx3ag.ui.theme.Kx3AmbientCanvas
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.LocalLiteEffects
import com.kendoxion.kx3ag.ui.theme.LocalProgressBarStyle
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import com.kendoxion.kx3ag.ui.theme.ThemeSwatch
import com.materialkolor.hct.Hct
import kotlin.math.roundToInt
import kotlin.random.Random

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
    val liteEffects = LocalLiteEffects.current

    SettingsScaffold(stringResource(R.string.settings_appearance), onBack) { padding ->
        val current = settings ?: return@SettingsScaffold
        val ui = current.ui
        val activePreset = ui.resolvedTheme

        Column(Modifier.settingsPage(padding)) {
            // 1. Theme Palette + Custom Seed Studio + True AMOLED Override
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

            CardGroup {
                card("custom-seed") { shape ->
                    CustomSeedStudioCard(
                        selected = activePreset == AppThemePreset.CUSTOM_SEED,
                        seedArgb = ui.customAccentSeed ?: BrandColors.DEFAULT_CUSTOM_SEED,
                        trueAmoled = ui.trueAmoledOverride,
                        shape = shape,
                        onSelectSeed = { argb ->
                            haptics.tick()
                            viewModel.updateInterface {
                                it.copy(
                                    themePreset = AppThemePreset.CUSTOM_SEED,
                                    dynamicColors = false,
                                    customAccentSeed = argb,
                                )
                            }
                        },
                    )
                }
                card("true-amoled") { shape ->
                    SwitchCard(
                        icon = MaterialSymbols.Rounded.Visibility,
                        title = stringResource(R.string.appearance_true_amoled),
                        summary = stringResource(R.string.appearance_true_amoled_summary),
                        checked = ui.trueAmoledOverride,
                        onCheckedChange = { enabled -> viewModel.updateInterface { it.copy(trueAmoledOverride = enabled) } },
                        shape = shape,
                    )
                }
            }

            // 2. Glass & Ambient OLED Canvas Engine
            SectionHeader(stringResource(R.string.appearance_section_glass))
            CardGroup {
                card("glass-mode") { shape ->
                    val resolvedGlass = Kx3GlassMode.resolve(ui.glassMode, Build.VERSION.SDK_INT, liteEffects)
                    val glassOptions = listOf(
                        Kx3GlassMode.OFF to stringResource(R.string.appearance_glass_off),
                        Kx3GlassMode.FROSTED to stringResource(R.string.appearance_glass_frosted),
                        Kx3GlassMode.LIQUID to stringResource(R.string.appearance_glass_liquid),
                    )
                    val glassHint = when {
                        liteEffects -> stringResource(R.string.appearance_glass_lite_notice)
                        Build.VERSION.SDK_INT < Kx3GlassMode.MIN_FROSTED_SDK -> stringResource(R.string.appearance_glass_sdk_notice)
                        ui.glassMode == Kx3GlassMode.LIQUID && resolvedGlass != Kx3GlassMode.LIQUID ->
                            stringResource(R.string.appearance_glass_liquid_fallback)
                        else -> stringResource(R.string.appearance_glass_mode_summary)
                    }
                    SettingCard(
                        icon = MaterialSymbols.Rounded.Layers,
                        title = stringResource(R.string.appearance_glass_mode_title),
                        summary = glassHint,
                        shape = shape,
                        indentBelow = false,
                        below = {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                ExpressiveChoiceGroup(
                                    options = glassOptions,
                                    selected = { it == ui.glassMode },
                                    onSelect = { chosen ->
                                        haptics.tick()
                                        viewModel.updateInterface { it.copy(glassMode = chosen) }
                                    },
                                )
                                GlassLivePreviewStrip(
                                    canvasEnabled = ui.canvasBackdropEnabled,
                                    canvasSeed = ui.canvasSeed,
                                    modeLabel = glassOptions.first { it.first == resolvedGlass }.second,
                                )
                            }
                        },
                    )
                }
                card("glass-transparency") { shape ->
                    SliderCard(
                        icon = MaterialSymbols.Rounded.Tune,
                        title = stringResource(R.string.appearance_glass_transparency),
                        summary = stringResource(R.string.appearance_glass_transparency_summary),
                        value = ui.clampedGlassTransparency,
                        range = 0f..1f,
                        enabled = ui.glassMode != Kx3GlassMode.OFF && !liteEffects,
                        valueLabel = { "${(it * PERCENT).roundToInt()}%" },
                        onCommit = { level -> viewModel.updateInterface { it.copy(glassTransparency = level) } },
                        shape = shape,
                    )
                }
                card("ambient-canvas") { shape ->
                    SwitchCard(
                        icon = MaterialSymbols.Rounded.Auto_awesome,
                        title = stringResource(R.string.appearance_ambient_canvas_title),
                        summary = stringResource(R.string.appearance_ambient_canvas_summary),
                        checked = ui.canvasBackdropEnabled,
                        onCheckedChange = { enabled -> viewModel.updateInterface { it.copy(canvasBackdropEnabled = enabled) } },
                        shape = shape,
                    )
                }
                if (ui.canvasBackdropEnabled) {
                    card("canvas-seed") { shape ->
                        val seedHex = ui.canvasSeed?.let { "#${(it and 0xFFFFFFL).toString(16).uppercase().padStart(6, '0')}" }
                            ?: stringResource(R.string.appearance_canvas_seed_default)
                        SettingCard(
                            icon = MaterialSymbols.Rounded.Autorenew,
                            title = stringResource(R.string.appearance_canvas_seed_title),
                            summary = seedHex,
                            shape = shape,
                            trailing = {
                                FilledTonalButton(
                                    onClick = {
                                        haptics.tick()
                                        viewModel.updateInterface { it.copy(canvasSeed = Random.nextLong()) }
                                    },
                                ) {
                                    Text(stringResource(R.string.appearance_canvas_seed_shuffle))
                                }
                            },
                        )
                    }
                }
            }

            // 3. Progress Bar Style & Chat Layout Density
            SectionHeader(stringResource(R.string.appearance_section_motion))
            CardGroup {
                card("progress-style") { shape ->
                    SettingCard(
                        icon = MaterialSymbols.Rounded.Line_weight,
                        title = stringResource(R.string.appearance_progress_style_title),
                        summary = stringResource(R.string.appearance_progress_style_summary),
                        shape = shape,
                        indentBelow = false,
                        below = {
                            ProgressBarStylePicker(
                                selectedStyle = ui.progressBarStyle,
                                onSelect = { chosen ->
                                    haptics.tick()
                                    viewModel.updateInterface { it.copy(progressBarStyle = chosen) }
                                },
                            )
                        },
                    )
                }
                card("chat-density") { shape ->
                    val densityOptions = listOf(
                        ChatDensity.COMPACT to stringResource(R.string.appearance_density_compact),
                        ChatDensity.BALANCED to stringResource(R.string.appearance_density_balanced),
                        ChatDensity.AIRY to stringResource(R.string.appearance_density_airy),
                    )
                    SettingCard(
                        icon = MaterialSymbols.Rounded.Compress,
                        title = stringResource(R.string.appearance_chat_density_title),
                        summary = stringResource(R.string.appearance_chat_density_summary),
                        shape = shape,
                        indentBelow = false,
                        below = {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                ExpressiveChoiceGroup(
                                    options = densityOptions,
                                    selected = { it == ui.chatDensity },
                                    onSelect = { chosen ->
                                        haptics.tick()
                                        viewModel.updateInterface { it.copy(chatDensity = chosen) }
                                    },
                                )
                                ChatDensityPreview(density = ui.chatDensity)
                            }
                        },
                    )
                }
            }

            // 4. Language & Status
            SectionHeader(stringResource(R.string.appearance_section_language))
            CardGroup {
                card("language") { shape ->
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
                card("backend-status") { shape ->
                    SwitchCard(
                        icon = MaterialSymbols.Rounded.Network_check,
                        title = stringResource(R.string.appearance_show_backend_status),
                        summary = stringResource(R.string.appearance_show_backend_status_summary),
                        checked = ui.showBackendStatus,
                        onCheckedChange = { enabled -> viewModel.updateInterface { it.copy(showBackendStatus = enabled) } },
                        shape = shape,
                    )
                }
            }

            // 5. Chat List Gestures
            SectionHeader(stringResource(R.string.appearance_section_chat_list))
            CardGroup {
                card("swipe-right") { shape ->
                    MenuCard(
                        icon = MaterialSymbols.Rounded.Swipe_right,
                        title = stringResource(R.string.appearance_swipe_right),
                        options = swipes,
                        selected = ui.swipeRight,
                        onSelect = { action -> viewModel.updateInterface { it.copy(swipeRight = action) } },
                        shape = shape,
                    )
                }
                card("swipe-left") { shape ->
                    MenuCard(
                        icon = MaterialSymbols.Rounded.Swipe_left,
                        title = stringResource(R.string.appearance_swipe_left),
                        options = swipes,
                        selected = ui.swipeLeft,
                        onSelect = { action -> viewModel.updateInterface { it.copy(swipeLeft = action) } },
                        shape = shape,
                    )
                }
            }

            // 6. Haptics Feedback
            SectionHeader(stringResource(R.string.appearance_section_feedback))
            CardGroup {
                card("haptics") { shape ->
                    SwitchCard(
                        icon = MaterialSymbols.Rounded.Vibration,
                        title = stringResource(R.string.appearance_haptics),
                        summary = stringResource(R.string.appearance_haptics_summary),
                        checked = ui.haptics,
                        onCheckedChange = { value -> viewModel.updateInterface { it.copy(haptics = value) } },
                        shape = shape,
                    )
                }
                card("haptic-strength") { shape ->
                    SliderCard(
                        icon = MaterialSymbols.Rounded.Tune,
                        title = stringResource(R.string.appearance_haptic_strength),
                        value = ui.hapticStrength,
                        range = InterfaceSettings.MIN_HAPTIC_STRENGTH..1f,
                        steps = HAPTIC_STEPS,
                        enabled = ui.haptics,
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
private fun CustomSeedStudioCard(
    selected: Boolean,
    seedArgb: Long,
    trueAmoled: Boolean,
    shape: androidx.compose.ui.graphics.Shape,
    onSelectSeed: (Long) -> Unit,
) {
    val isDark = isSystemInDarkTheme()
    val seedColor = Color((seedArgb and 0x00FFFFFFL) or 0xFF000000L)
    val initialHue = remember(seedArgb) { Hct.fromInt(seedColor.toArgb()).hue.toFloat().coerceIn(0f, 359f) }
    var hue by remember(seedArgb) { mutableFloatStateOf(initialHue) }
    val previewArgb = remember(hue) {
        val generated = Hct.from(hue.toDouble(), 52.0, 74.0).toInt()
        (generated.toLong() and 0x00FFFFFFL) or 0xFF000000L
    }
    val previewScheme = remember(previewArgb, isDark, trueAmoled) {
        BrandColors.customSeedScheme(previewArgb, isDark, trueAmoled)
    }

    SettingCard(
        icon = MaterialSymbols.Rounded.Palette,
        title = stringResource(R.string.appearance_custom_seed_title),
        summary = stringResource(R.string.appearance_custom_seed_summary),
        shape = shape,
        selected = selected,
        indentBelow = false,
        trailing = {
            if (selected) {
                Icon(
                    imageVector = MaterialSymbols.Rounded.Check_circle,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(20.dp),
                )
            }
        },
        below = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    BrandColors.customSeedPresets.forEach { presetArgb ->
                        val orbColor = Color(presetArgb)
                        val isMatch = selected && ((seedArgb and 0x00FFFFFFL) == (presetArgb and 0x00FFFFFFL))
                        Box(
                            contentAlignment = Alignment.Center,
                            modifier = Modifier
                                .size(30.dp)
                                .clip(CircleShape)
                                .background(orbColor)
                                .border(
                                    width = if (isMatch) 2.dp else 1.dp,
                                    color = if (isMatch) Color.White else Color.White.copy(alpha = 0.25f),
                                    shape = CircleShape,
                                )
                                .clickable { onSelectSeed(presetArgb) },
                        ) {
                            if (isMatch) {
                                Icon(
                                    imageVector = MaterialSymbols.Rounded.Check,
                                    contentDescription = null,
                                    tint = Color.Black,
                                    modifier = Modifier.size(16.dp),
                                )
                            }
                        }
                    }
                }

                Slider(
                    value = hue,
                    onValueChange = { hue = it },
                    onValueChangeFinished = { onSelectSeed(previewArgb) },
                    valueRange = 0f..359f,
                )

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(previewScheme.surfaceContainerLow)
                        .border(1.dp, previewScheme.outlineVariant, RoundedCornerShape(14.dp))
                        .padding(horizontal = 12.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(Modifier.size(18.dp).clip(CircleShape).background(previewScheme.primary))
                    Box(Modifier.size(18.dp).clip(CircleShape).background(previewScheme.secondary))
                    Box(Modifier.size(18.dp).clip(CircleShape).background(previewScheme.tertiary))
                    Spacer(Modifier.weight(1f))
                    Text(
                        text = "#${(previewArgb and 0xFFFFFFL).toString(16).uppercase().padStart(6, '0')}",
                        style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalMonoFont),
                        color = previewScheme.onSurface,
                    )
                }
            }
        },
    )
}

@Composable
private fun GlassLivePreviewStrip(
    canvasEnabled: Boolean,
    canvasSeed: Long?,
    modeLabel: String,
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(68.dp)
            .clip(RoundedCornerShape(16.dp))
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f), RoundedCornerShape(16.dp)),
    ) {
        Kx3AmbientCanvas(
            modifier = Modifier.matchParentSize(),
            enabled = canvasEnabled,
            seed = canvasSeed,
        ) {
            Box(
                modifier = Modifier.matchParentSize().padding(horizontal = 12.dp, vertical = 10.dp),
                contentAlignment = Alignment.Center,
            ) {
                Kx3GlassSurface(
                    shape = CircleShape,
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    chrome = true,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = stringResource(R.string.appearance_glass_preview_label),
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        ExpressiveStatusPill(text = modeLabel.uppercase(), ok = true)
                    }
                }
            }
        }
    }
}

@Composable
private fun ProgressBarStylePicker(
    selectedStyle: ProgressBarStyle,
    onSelect: (ProgressBarStyle) -> Unit,
) {
    BoxWithConstraints(Modifier.fillMaxWidth().selectableGroup()) {
        if (maxWidth >= 280.dp * LocalDensity.current.fontScale) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                ProgressBarStyle.entries.forEach { style ->
                    ProgressStyleChoiceCard(
                        style = style,
                        selected = selectedStyle == style,
                        onClick = { onSelect(style) },
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                ProgressBarStyle.entries.forEach { style ->
                    ProgressStyleChoiceCard(
                        style = style,
                        selected = selectedStyle == style,
                        onClick = { onSelect(style) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }
}

@Composable
private fun ProgressStyleChoiceCard(
    style: ProgressBarStyle,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val label = when (style) {
        ProgressBarStyle.SQUIGGLY -> stringResource(R.string.appearance_progress_squiggly)
        ProgressBarStyle.FLAT -> stringResource(R.string.appearance_progress_flat)
    }
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = if (selected) scheme.secondaryContainer else scheme.surfaceContainerLow,
        contentColor = if (selected) scheme.onSecondaryContainer else scheme.onSurface,
        border = BorderStroke(if (selected) 1.5.dp else 1.dp, if (selected) scheme.primary else scheme.outlineVariant.copy(alpha = 0.6f)),
        modifier = modifier.selectable(selected = selected, role = Role.RadioButton, onClick = onClick),
    ) {
        Column(
            modifier = Modifier.heightIn(min = 78.dp).padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = label,
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                    modifier = Modifier.weight(1f),
                )
                RadioButton(selected = selected, onClick = null)
            }
            CompositionLocalProvider(LocalProgressBarStyle provides style) {
                AetherWavyProgressBar(
                    modifier = Modifier.fillMaxWidth().clearAndSetSemantics {},
                    trackColor = scheme.outlineVariant.copy(alpha = 0.65f),
                )
            }
        }
    }
}

@Composable
private fun ChatDensityPreview(density: ChatDensity) {
    val scheme = MaterialTheme.colorScheme
    val gap = when (density) {
        ChatDensity.COMPACT -> 4.dp
        ChatDensity.BALANCED -> 8.dp
        ChatDensity.AIRY -> 13.dp
    }
    val bubblePadV = when (density) {
        ChatDensity.COMPACT -> 5.dp
        ChatDensity.BALANCED -> 8.dp
        ChatDensity.AIRY -> 11.dp
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(scheme.surfaceContainerLow)
            .border(1.dp, scheme.outlineVariant.copy(alpha = 0.55f), RoundedCornerShape(14.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(gap),
    ) {
        Box(
            modifier = Modifier
                .align(Alignment.End)
                .clip(RoundedCornerShape(12.dp))
                .background(scheme.primaryContainer)
                .padding(horizontal = 10.dp, vertical = bubblePadV),
        ) {
            Box(Modifier.width(96.dp).height(6.dp).clip(CircleShape).background(scheme.onPrimaryContainer.copy(alpha = 0.7f)))
        }
        Box(
            modifier = Modifier
                .align(Alignment.Start)
                .clip(RoundedCornerShape(12.dp))
                .background(scheme.surfaceContainerHigh)
                .padding(horizontal = 10.dp, vertical = bubblePadV),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Box(Modifier.width(148.dp).height(6.dp).clip(CircleShape).background(scheme.onSurface.copy(alpha = 0.65f)))
                Box(Modifier.width(104.dp).height(6.dp).clip(CircleShape).background(scheme.onSurfaceVariant.copy(alpha = 0.5f)))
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
    Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = modifier.fillMaxWidth()) {
        swatches.chunked(2).forEach { pair ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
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
    Kx3GlassSurface(
        onClick = onClick,
        shape = RoundedCornerShape(20.dp),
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
