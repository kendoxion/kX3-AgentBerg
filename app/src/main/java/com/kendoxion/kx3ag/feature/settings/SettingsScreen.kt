package com.kendoxion.kx3ag.feature.settings

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Bolt
import com.composables.icons.materialsymbols.rounded.Build
import com.composables.icons.materialsymbols.rounded.Check_circle
import com.composables.icons.materialsymbols.rounded.Error
import com.composables.icons.materialsymbols.rounded.Hub
import com.composables.icons.materialsymbols.rounded.Key
import com.composables.icons.materialsymbols.rounded.Monitoring
import com.composables.icons.materialsymbols.rounded.Neurology
import com.composables.icons.materialsymbols.rounded.Palette
import com.composables.icons.materialsymbols.rounded.Rocket_launch
import com.composables.icons.materialsymbols.rounded.Terminal
import com.composables.icons.materialsymbols.rounded.Verified_user
import com.composables.icons.materialsymbols.rounded.Warning
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.BuildConfig
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.assistant.AssistantRole
import com.kendoxion.kx3ag.data.settings.AppSettings
import com.kendoxion.kx3ag.data.settings.EmbeddingKind
import com.kendoxion.kx3ag.data.settings.EngineMode
import com.kendoxion.kx3ag.data.settings.EngineModeSwitcher
import com.kendoxion.kx3ag.data.settings.Kx3GlassMode
import com.kendoxion.kx3ag.data.settings.ModeSettings
import com.kendoxion.kx3ag.data.settings.ModeSwitchResult
import com.kendoxion.kx3ag.data.settings.SpeakReplies
import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.feature.chat.ModelDisplayName
import com.kendoxion.kx3ag.feature.home.EngineModeSheet
import com.kendoxion.kx3ag.feature.main.MainNavBarClearance
import com.kendoxion.kx3ag.feature.main.MainTab
import com.kendoxion.kx3ag.feature.main.ScrollToTopOnReselect
import com.kendoxion.kx3ag.feature.mode.titleRes
import com.kendoxion.kx3ag.llm.models.ModelFamily
import com.kendoxion.kx3ag.tools.ToolRegistry
import com.kendoxion.kx3ag.tools.harness.DoctorReport
import com.kendoxion.kx3ag.tools.harness.DoctorStatus
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.components.SearchField
import com.kendoxion.kx3ag.ui.components.SectionHeader
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.components.VendorGlyph
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.LocalKx3Glass
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

@Immutable
data class SettingsDestinations(
    val models: () -> Unit,
    val localModels: () -> Unit = {},
    val multitool: () -> Unit = {},
    val setupWizard: () -> Unit = {},
    val appearance: () -> Unit,
    val chat: () -> Unit,
    val about: () -> Unit,
    val agent: () -> Unit,
    val memory: () -> Unit,
    val network: () -> Unit,
    val tools: () -> Unit,
    val reminders: () -> Unit,
    val voice: () -> Unit,
    val access: () -> Unit,
    val notifications: () -> Unit,
    val assistantInvoke: () -> Unit,
    val phoneUse: () -> Unit,
    val mcp: () -> Unit,
    val skills: () -> Unit,
    val usage: () -> Unit,
    val mode: () -> Unit,
    val editAgent: (agentId: String?) -> Unit,
) {
    fun open(page: SettingsPage, settings: AppSettings) = when (page) {
        SettingsPage.MODELS -> models()
        SettingsPage.MODE -> mode()
        SettingsPage.AGENT -> if (settings.mode.multipleAgents) agent() else editAgent(settings.agents.active.id)
        SettingsPage.MEMORY -> memory()
        SettingsPage.CHAT -> chat()
        SettingsPage.APPEARANCE -> appearance()
        SettingsPage.VOICE -> voice()
        SettingsPage.TOOLS -> tools()
        SettingsPage.MCP -> mcp()
        SettingsPage.SKILLS -> skills()
        SettingsPage.USAGE -> usage()
        SettingsPage.PHONE_USE -> phoneUse()
        SettingsPage.ACCESS -> access()
        SettingsPage.ASSISTANT_INVOKE -> assistantInvoke()
        SettingsPage.NOTIFICATIONS -> notifications()
        SettingsPage.REMINDERS -> reminders()
        SettingsPage.NETWORK -> network()
        SettingsPage.ABOUT -> about()
    }
}

@Composable
fun SettingsScreen(destinations: SettingsDestinations) {
    val viewModel = appViewModel { SettingsViewModel(it.settings) }
    val container = (LocalContext.current.applicationContext as App).container
    val toolRegistry = container.tools
    val reminderCount by remember(container) { container.reminders.observeAll().map { it.size } }.collectAsStateWithLifecycle(initialValue = 0)
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    var isAssistant by remember { mutableStateOf(AssistantRole.isHeld(context)) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { isAssistant = AssistantRole.isHeld(context) }
    var query by rememberSaveable { mutableStateOf("") }
    var showEngineSheet by remember { mutableStateOf(false) }
    var showDoctorSheet by remember { mutableStateOf(false) }

    SettingsScaffold(stringResource(R.string.settings_title), onBack = null) { padding ->
        val current = settings ?: return@SettingsScaffold
        val available = SettingsPage.entries.filter { it.isAvailable(current.mode) }
        val rows = searchRows(available, current.mode)
        val results = SettingsSearch.filter(rows, query)
        val groups = SettingsSection.entries.map { section ->
            section to available.filter { it.section == section }.map { page ->
                SettingsEntry(
                    page = page,
                    icon = page.icon,
                    title = stringResource(page.titleFor(current.mode)),
                    summary = pageSummary(page, current, toolRegistry, isAssistant, reminderCount),
                    onClick = { destinations.open(page, current) },
                )
            }
        }
        val listState = rememberLazyListState()
        ScrollToTopOnReselect(MainTab.SETTINGS, listState)
        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = padding.calculateTopPadding(), bottom = MainNavBarClearance),
            verticalArrangement = Arrangement.spacedBy(SettingsSegmentGap),
        ) {
            if (query.isBlank()) {
                item(key = "profile-level-card") {
                    ProfileLevelCard(
                        progress = current.profile,
                        engineMode = current.cloud.effectiveMode,
                        modifier = Modifier.padding(top = 6.dp, bottom = 8.dp),
                    )
                }
                item(key = "quick-controls-bento") {
                    QuickControlsBentoGrid(
                        settings = current,
                        onModels = destinations.models,
                        onEngineMode = {
                            haptics.tick()
                            showEngineSheet = true
                        },
                        onAppearance = destinations.appearance,
                        onDoctor = {
                            haptics.tick()
                            showDoctorSheet = true
                        },
                        modifier = Modifier.padding(bottom = 8.dp),
                    )
                }
                item(key = "multitool-hub-banner") {
                    Kx3GlassSurface(
                        onClick = destinations.multitool,
                        shape = RoundedCornerShape(20.dp),
                        modifier = Modifier.padding(bottom = 8.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Icon(
                                MaterialSymbols.Rounded.Build,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.tertiary,
                                modifier = Modifier.size(24.dp),
                            )
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    stringResource(R.string.mt_hub_title),
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                )
                                Text(
                                    stringResource(R.string.mt_hub_settings_subtitle),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
                item(key = "local-ai-hub-banner") {
                    val localCount by container.localModels.models.collectAsStateWithLifecycle()
                    Kx3GlassSurface(
                        onClick = destinations.localModels,
                        shape = RoundedCornerShape(20.dp),
                        modifier = Modifier.padding(bottom = 8.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Icon(
                                MaterialSymbols.Rounded.Neurology,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(24.dp),
                            )
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    stringResource(R.string.local_models_title),
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                )
                                Text(
                                    if (localCount.isEmpty()) stringResource(R.string.local_settings_banner_empty)
                                    else stringResource(R.string.local_settings_banner_count, localCount.size),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
                item(key = "v9-setup-wizard-banner") {
                    Kx3GlassSurface(
                        onClick = destinations.setupWizard,
                        shape = RoundedCornerShape(20.dp),
                        modifier = Modifier.padding(bottom = 8.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Icon(
                                MaterialSymbols.Rounded.Rocket_launch,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.secondary,
                                modifier = Modifier.size(22.dp),
                            )
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    stringResource(R.string.setup_v9_settings_row_title),
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                )
                                Text(
                                    stringResource(R.string.setup_v9_settings_row_subtitle),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
            }
            item(key = "settings-search") {
                SearchField(query, { query = it }, stringResource(R.string.settings_search_hint), Modifier.padding(vertical = 8.dp))
            }
            if (query.isBlank()) {
                groups.forEach { (section, entries) ->
                    item(key = section) { SectionHeader(stringResource(section.title)) }
                    entryGroup(entries)
                }
            } else if (results.isEmpty()) {
                item(key = "search-empty") {
                    Text(
                        stringResource(R.string.settings_search_empty),
                        style = MaterialTheme.typography.bodyLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(16.dp),
                    )
                }
            } else {
                itemsIndexed(results, key = { _, row -> "${row.page}/${row.path}/${row.title}" }) { index, row ->
                    ExpressiveNavRow(
                        seed = row.page.ordinal,
                        tone = row.page.section.tone(),
                        icon = row.page.icon,
                        title = row.title,
                        subtitle = row.path,
                        index = index,
                        count = results.size,
                        onClick = { destinations.open(row.page, current) },
                    )
                }
            }
        }
    }

    val currentSettings = settings
    if (showEngineSheet && currentSettings != null) {
        EngineModeSheet(
            currentMode = currentSettings.cloud.effectiveMode,
            isCloudConnected = currentSettings.cloud.isConnected,
            onSelect = { target ->
                showEngineSheet = false
                scope.launch {
                    when (EngineModeSwitcher.switchTo(container.settings, target)) {
                        is ModeSwitchResult.Switched -> {
                            val msg = when (target) {
                                EngineMode.GOD_MODE -> R.string.engine_mode_switched_god
                                EngineMode.HYBRID -> R.string.engine_mode_switched_hybrid
                                EngineMode.GRANDMASTER -> R.string.engine_mode_switched_grandmaster
                            }
                            Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
                        }
                        ModeSwitchResult.NeedsBackendSetup -> {
                            Toast.makeText(context, R.string.engine_mode_setup_needed, Toast.LENGTH_LONG).show()
                            destinations.network()
                        }
                    }
                }
            },
            onOpenNetworkSettings = destinations.network,
            onDismiss = { showEngineSheet = false },
        )
    }

    if (showDoctorSheet && currentSettings != null) {
        QuickDoctorSheet(
            settings = currentSettings,
            onOpenModels = {
                showDoctorSheet = false
                destinations.models()
            },
            onOpenNetwork = {
                showDoctorSheet = false
                destinations.network()
            },
            onOpenAccess = {
                showDoctorSheet = false
                destinations.access()
            },
            onDismiss = { showDoctorSheet = false },
        )
    }
}

@Composable
private fun QuickControlsBentoGrid(
    settings: AppSettings,
    onModels: () -> Unit,
    onEngineMode: () -> Unit,
    onAppearance: () -> Unit,
    onDoctor: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val statusColors = LocalStatusColors.current
    val glassStyle = LocalKx3Glass.current
    val activeSelection = settings.activeSelection
    val modelShort = activeSelection?.modelId?.let(ModelDisplayName::short)
        ?: stringResource(R.string.bento_model_unset)
    val modelFamily = activeSelection?.modelId?.let(ModelFamily::detect)
    val providerName = activeSelection?.let { settings.provider(it.providerId)?.name }
        ?: stringResource(R.string.bento_tap_setup)

    val engineMode = settings.cloud.effectiveMode
    val (engineIcon, engineAccent, engineLabel) = when (engineMode) {
        EngineMode.GOD_MODE -> Triple(MaterialSymbols.Rounded.Bolt, scheme.tertiary, stringResource(R.string.engine_mode_god_short))
        EngineMode.HYBRID -> Triple(MaterialSymbols.Rounded.Hub, scheme.secondary, stringResource(R.string.engine_mode_hybrid_short))
        EngineMode.GRANDMASTER -> Triple(MaterialSymbols.Rounded.Key, scheme.primary, stringResource(R.string.engine_mode_grandmaster_short))
    }

    val glassLabel = when (glassStyle.mode) {
        Kx3GlassMode.LIQUID -> stringResource(R.string.appearance_glass_liquid)
        Kx3GlassMode.FROSTED -> stringResource(R.string.appearance_glass_frosted)
        Kx3GlassMode.OFF -> stringResource(R.string.appearance_glass_off)
    }
    val doctorHealthy = settings.providers.isNotEmpty() && activeSelection != null

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            BentoControlTile(
                label = stringResource(R.string.bento_active_model),
                value = modelShort,
                detail = providerName,
                accent = scheme.primary,
                leading = {
                    VendorGlyph(
                        family = modelFamily,
                        size = 18.dp,
                        tint = scheme.primary,
                    )
                },
                onClick = onModels,
                modifier = Modifier.weight(1f),
            )
            BentoControlTile(
                label = stringResource(R.string.bento_engine_mode),
                value = engineLabel,
                detail = if (settings.cloud.isConnected) stringResource(R.string.bento_cloud_linked) else stringResource(R.string.bento_local_only),
                accent = engineAccent,
                leading = {
                    Icon(engineIcon, contentDescription = null, tint = engineAccent, modifier = Modifier.size(18.dp))
                },
                onClick = onEngineMode,
                modifier = Modifier.weight(1f),
            )
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            BentoControlTile(
                label = stringResource(R.string.bento_theme_glass),
                value = glassLabel,
                detail = if (settings.ui.trueAmoledOverride) stringResource(R.string.bento_amoled_on) else stringResource(R.string.bento_amoled_off),
                accent = scheme.primary,
                leading = {
                    Icon(MaterialSymbols.Rounded.Palette, contentDescription = null, tint = scheme.primary, modifier = Modifier.size(18.dp))
                },
                onClick = onAppearance,
                modifier = Modifier.weight(1f),
            )
            BentoControlTile(
                label = stringResource(R.string.bento_doctor_title),
                value = if (doctorHealthy) stringResource(R.string.bento_doctor_ok) else stringResource(R.string.bento_doctor_check),
                detail = stringResource(R.string.bento_doctor_subtitle),
                accent = if (doctorHealthy) statusColors.success else statusColors.warning,
                leading = {
                    Icon(
                        imageVector = if (doctorHealthy) MaterialSymbols.Rounded.Verified_user else MaterialSymbols.Rounded.Monitoring,
                        contentDescription = null,
                        tint = if (doctorHealthy) statusColors.success else statusColors.warning,
                        modifier = Modifier.size(18.dp),
                    )
                },
                onClick = onDoctor,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun BentoControlTile(
    label: String,
    value: String,
    detail: String,
    accent: Color,
    leading: @Composable () -> Unit,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Kx3GlassSurface(
        onClick = onClick,
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        accentBorder = accent.copy(alpha = 0.35f),
        modifier = modifier.heightIn(min = 88.dp),
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 13.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(28.dp)
                        .clip(CircleShape)
                        .background(accent.copy(alpha = 0.16f)),
                ) {
                    leading()
                }
                Text(
                    text = label.uppercase(),
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontFamily = TacticalMonoFont,
                        fontWeight = FontWeight.SemiBold,
                    ),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                text = value,
                style = MaterialTheme.typography.titleSmallEmphasized,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = detail,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun QuickDoctorSheet(
    settings: AppSettings,
    onOpenModels: () -> Unit,
    onOpenNetwork: () -> Unit,
    onOpenAccess: () -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    var report by remember { mutableStateOf<DoctorReport?>(null) }

    LaunchedEffect(settings) {
        report = runCatching { container.doctorTool.diagnose(includePython = true) }.getOrNull()
    }

    AppBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(MaterialSymbols.Rounded.Terminal, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Text(
                        text = stringResource(R.string.doctor_sheet_title),
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                    )
                }
                val liveReport = report
                ExpressiveStatusPill(
                    text = if (liveReport != null) "${liveReport.totalMs}ms" else "v${BuildConfig.VERSION_NAME}",
                    ok = liveReport == null || liveReport.overall == DoctorStatus.PASS,
                    warning = liveReport?.overall == DoctorStatus.WARN,
                )
            }

            val currentReport = report
            if (currentReport == null) {
                com.kendoxion.kx3ag.ui.components.AetherWavyProgressBar(Modifier.padding(vertical = 12.dp))
            } else {
                val statusColors = LocalStatusColors.current
                val checks = currentReport.checks
                Column(verticalArrangement = Arrangement.spacedBy(SettingsSegmentGap)) {
                    checks.forEachIndexed { index, check ->
                        val isPass = check.status == DoctorStatus.PASS
                        val isWarn = check.status == DoctorStatus.WARN
                        ExpressiveSegment(index = index, count = checks.size) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                Icon(
                                    imageVector = when (check.status) {
                                        DoctorStatus.PASS -> MaterialSymbols.Rounded.Check_circle
                                        DoctorStatus.WARN -> MaterialSymbols.Rounded.Warning
                                        DoctorStatus.FAIL -> MaterialSymbols.Rounded.Error
                                    },
                                    contentDescription = null,
                                    tint = when (check.status) {
                                        DoctorStatus.PASS -> statusColors.success
                                        DoctorStatus.WARN -> statusColors.warning
                                        DoctorStatus.FAIL -> MaterialTheme.colorScheme.error
                                    },
                                    modifier = Modifier.size(20.dp),
                                )
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(check.label, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                                    val latencyNote = check.latencyMs?.let { " · ${it}ms" }.orEmpty()
                                    Text(
                                        text = "${check.detail}$latencyNote",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                ExpressiveStatusPill(
                                    text = check.status.name,
                                    ok = isPass,
                                    warning = isWarn,
                                )
                            }
                        }
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
            ) {
                TextButton(onClick = onOpenModels) { Text(stringResource(R.string.settings_models)) }
                TextButton(onClick = onOpenNetwork) { Text(stringResource(R.string.settings_network)) }
                TextButton(onClick = onOpenAccess) { Text(stringResource(R.string.settings_access)) }
            }
        }
    }
}

private fun SettingsSection.tone(): ExpressiveTone = when (this) {
    SettingsSection.ASSISTANT -> ExpressiveTone.PRIMARY
    SettingsSection.CHAT -> ExpressiveTone.SECONDARY
    SettingsSection.CAPABILITIES -> ExpressiveTone.TERTIARY
    SettingsSection.SYSTEM -> ExpressiveTone.PRIMARY
    SettingsSection.APP -> ExpressiveTone.NEUTRAL
}

@Composable
private fun searchRows(pages: List<SettingsPage>, mode: ModeSettings): List<SettingsSearchRow> {
    val context = LocalContext.current
    val configuration = LocalConfiguration.current
    return remember(pages, mode, configuration) {
        val pageRows = pages.map { page ->
            SettingsSearchRow(page, context.getString(page.titleFor(mode)), context.getString(page.section.title))
        }
        val itemRows = SETTINGS_ITEMS.filter { it.page in pages }.map { item ->
            val pageTitle = context.getString(item.page.titleFor(mode))
            val path = item.section?.let { "$pageTitle › ${context.getString(it)}" } ?: pageTitle
            SettingsSearchRow(item.page, context.getString(item.title), path)
        }
        pageRows + itemRows
    }
}

@Composable
private fun pageSummary(page: SettingsPage, settings: AppSettings, registry: ToolRegistry, isAssistant: Boolean, reminderCount: Int): String? = when (page) {
    SettingsPage.MODELS -> modelsSummary(settings)
    SettingsPage.MODE -> stringResource(settings.mode.preset?.titleRes ?: R.string.mode_custom)
    SettingsPage.AGENT -> stringResource(R.string.settings_agent_summary, settings.agents.active.name)
    SettingsPage.MEMORY -> memorySummary(settings)
    SettingsPage.CHAT -> stringResource(R.string.settings_chat_summary)
    SettingsPage.APPEARANCE -> stringResource(R.string.settings_appearance_summary)
    SettingsPage.VOICE -> voiceSummary(settings)
    SettingsPage.TOOLS -> toolsSummary(settings, registry)
    SettingsPage.MCP -> mcpSummary(settings)
    SettingsPage.SKILLS -> null
    SettingsPage.USAGE -> stringResource(R.string.settings_usage_summary)
    SettingsPage.PHONE_USE -> null
    SettingsPage.ACCESS -> accessSummary(settings, isAssistant)
    SettingsPage.ASSISTANT_INVOKE -> null
    SettingsPage.NOTIFICATIONS -> null
    SettingsPage.REMINDERS -> remindersSummary(reminderCount)
    SettingsPage.NETWORK -> networkSummary(settings)
    SettingsPage.ABOUT -> stringResource(R.string.settings_about_summary, BuildConfig.VERSION_NAME)
}

@Composable
private fun memorySummary(settings: AppSettings): String {
    val memory = settings.tools.memory
    return when (memory.embeddingKind) {
        EmbeddingKind.OFF -> stringResource(R.string.settings_memory_summary_off)
        EmbeddingKind.GEMINI -> stringResource(R.string.settings_memory_summary_gemini)
        EmbeddingKind.OPENAI -> stringResource(R.string.settings_memory_summary_openai, memory.model)
    }
}

@Composable
private fun toolsSummary(settings: AppSettings, registry: ToolRegistry): String =
    stringResource(R.string.settings_tools_summary, registry.all.count { registry.permission(it, settings.tools) != ToolPermission.OFF }, registry.all.size)

@Composable
private fun accessSummary(settings: AppSettings, isAssistant: Boolean): String =
    if (isAssistant) {
        stringResource(R.string.settings_access_summary, stringResource(settings.tools.access.shell.title), stringResource(settings.tools.access.files.title))
    } else {
        stringResource(R.string.settings_access_summary_not_assistant)
    }

@Composable
private fun mcpSummary(settings: AppSettings): String {
    val enabled = settings.tools.mcpServers.count { it.enabled }
    return if (enabled == 0) stringResource(R.string.settings_mcp_summary_none) else pluralStringResource(R.plurals.settings_mcp_summary, enabled, enabled)
}

@Composable
private fun modelsSummary(settings: AppSettings): String {
    val selection = settings.activeSelection
        ?: return stringResource(if (settings.providers.isEmpty()) R.string.settings_models_summary_none else R.string.settings_models_summary_pick)
    val provider = settings.provider(selection.providerId)?.name.orEmpty()
    return stringResource(R.string.settings_models_summary, selection.modelId, provider)
}

@Composable
private fun voiceSummary(settings: AppSettings): String {
    val provider = settings.voice.transcriptionProvider?.name ?: stringResource(R.string.settings_voice_no_provider)
    val speak = stringResource(
        when (settings.voice.speakReplies) {
            SpeakReplies.NEVER -> R.string.settings_voice_speak_never
            SpeakReplies.AFTER_VOICE_INPUT -> R.string.settings_voice_speak_after_voice
            SpeakReplies.ALWAYS -> R.string.settings_voice_speak_always
        },
    )
    return stringResource(R.string.settings_voice_summary, provider, speak)
}

@Composable
private fun remindersSummary(count: Int): String =
    if (count == 0) stringResource(R.string.settings_reminders_none) else pluralStringResource(R.plurals.settings_reminders_upcoming, count, count)

@Composable
private fun networkSummary(settings: AppSettings): String =
    if (settings.network.dohEnabled && settings.network.dohUrl.isNotBlank()) {
        stringResource(R.string.settings_network_summary_doh, settings.network.dohUrl)
    } else {
        stringResource(R.string.settings_network_summary_system)
    }

data class SettingsEntry(
    val page: SettingsPage,
    val icon: ImageVector,
    val title: String,
    val summary: String?,
    val onClick: () -> Unit,
)

private fun LazyListScope.entryGroup(entries: List<SettingsEntry>) {
    itemsIndexed(entries, key = { _, entry -> entry.page.name }) { index, entry ->
        ExpressiveNavRow(
            seed = entry.page.ordinal,
            tone = entry.page.section.tone(),
            icon = entry.icon,
            title = entry.title,
            subtitle = entry.summary,
            index = index,
            count = entries.size,
            onClick = entry.onClick,
        )
    }
}
