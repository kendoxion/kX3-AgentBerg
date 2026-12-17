package com.kendoxion.kx3ag.feature.onboarding

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.ToggleButton
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Adb
import com.composables.icons.materialsymbols.rounded.Arrow_back
import com.composables.icons.materialsymbols.rounded.Arrow_forward
import com.composables.icons.materialsymbols.rounded.Battery_android_full
import com.composables.icons.materialsymbols.rounded.Bolt
import com.composables.icons.materialsymbols.rounded.Check_circle
import com.composables.icons.materialsymbols.rounded.Download
import com.composables.icons.materialsymbols.rounded.Folder
import com.composables.icons.materialsymbols.rounded.Key
import com.composables.icons.materialsymbols.rounded.Language
import com.composables.icons.materialsymbols.rounded.Mic
import com.composables.icons.materialsymbols.rounded.Neurology
import com.composables.icons.materialsymbols.rounded.Notifications
import com.composables.icons.materialsymbols.rounded.Package_2
import com.composables.icons.materialsymbols.rounded.Rocket_launch
import com.composables.icons.materialsymbols.rounded.Search
import com.composables.icons.materialsymbols.rounded.Shield_lock
import com.composables.icons.materialsymbols.rounded.Storage
import com.composables.icons.materialsymbols.rounded.Terminal
import com.composables.icons.materialsymbols.rounded.Touch_app
import com.composables.icons.materialsymbols.rounded.Upload_file
import com.composables.icons.materialsymbols.rounded.Verified_user
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.BuildConfig
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.attachments.ByteSize
import com.kendoxion.kx3ag.data.settings.ApiFormat
import com.kendoxion.kx3ag.data.settings.FileScope
import com.kendoxion.kx3ag.data.settings.ModePreset
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import com.kendoxion.kx3ag.data.settings.ShellMode
import com.kendoxion.kx3ag.feature.settings.DeviceAccessViewModel
import com.kendoxion.kx3ag.feature.settings.DevicePermission
import com.kendoxion.kx3ag.feature.settings.rememberPermissionActions
import com.kendoxion.kx3ag.local.CuratedLocalCatalog
import com.kendoxion.kx3ag.local.DownloadStatus
import com.kendoxion.kx3ag.local.HfRepoSummary
import com.kendoxion.kx3ag.local.LocalRuntimeStatus
import com.kendoxion.kx3ag.system.shell.AccessStatus
import com.kendoxion.kx3ag.system.shell.LinuxBootstrapState
import com.kendoxion.kx3ag.system.shell.LinuxInstallPhase
import com.kendoxion.kx3ag.system.shell.LinuxPackagePack
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics
import com.kendoxion.kx3ag.ui.locale.AppLanguage
import com.kendoxion.kx3ag.ui.locale.AppLocale
import com.kendoxion.kx3ag.ui.locale.LocalizedContent
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.launch

enum class GlobalSetupStep {
    WELCOME,
    PERMISSIONS,
    LINUX_ENV,
    AI_ENGINE,
    READY,
}

private enum class SetupAiTab { LOCAL_HF, CLOUD_API }

/**
 * InvokerKX3 v9.0 Global First-Launch Setup Wizard:
 * Step 1: Welcome + Hardware Telemetry + Language + Backup Restore
 * Step 2: All System Permissions upfront (All Files, Root su, Shizuku, Notifications, Battery, Mic, Accessibility)
 * Step 3: Embedded Linux Environment (Alpine proot) + Core Libraries downloader
 * Step 4: Local Offline AI (Hugging Face GGUF download / local .gguf import) + Cloud Provider quick setup
 * Step 5: Tactical Readiness Checklist & Launch
 */
@Composable
fun GlobalSetupWizardScreen(
    replay: Boolean = false,
    onOpenLocalModels: () -> Unit,
    onCustomProvider: () -> Unit,
    onFinished: (openChat: Boolean) -> Unit,
) {
    val context = LocalContext.current
    val activity = LocalActivity.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()

    val accessVm = appViewModel(key = "v9-setup-access") {
        DeviceAccessViewModel(it.appContext, it.settings, it.shellAccess, it.deviceFiles, it.phoneControl, it.health)
    }

    var language by rememberSaveable { mutableStateOf(AppLocale.current(context)) }
    val permissions by accessVm.permissions.collectAsStateWithLifecycle()
    val checkingRoot by accessVm.checkingRoot.collectAsStateWithLifecycle()
    val linuxState by container.shellAccess.linux.bootstrapState.collectAsStateWithLifecycle()
    val localModels by container.localModels.models.collectAsStateWithLifecycle()
    val localDownloads by container.localModels.downloads.collectAsStateWithLifecycle()
    val runtime by container.localEngine.runtime.collectAsStateWithLifecycle()
    val appSettings by container.settings.settings.collectAsStateWithLifecycle(initialValue = null)

    var selectedPacks by remember {
        mutableStateOf(setOf(LinuxPackagePack.BASE_CLI, LinuxPackagePack.PYTHON_DEV))
    }

    val steps = GlobalSetupStep.entries
    val pager = rememberPagerState { steps.size }
    val currentStep = steps[pager.currentPage.coerceIn(steps.indices)]

    LaunchedEffect(Unit) {
        accessVm.refresh()
        container.localEngine.probeHardware()
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        accessVm.refresh()
    }

    val permissionActions = rememberPermissionActions(
        refresh = {
            accessVm.refresh()
            scope.launch {
                val cur = container.settings.current()
                if (container.deviceFiles.hasSharedStorageAccess() && cur.tools.access.files == FileScope.APP) {
                    accessVm.selectFiles(FileScope.SHARED_STORAGE)
                }
            }
        },
        requestShizuku = accessVm::requestShizukuPermission,
        checkRoot = {
            accessVm.checkRoot()
        },
        installLinux = {
            scope.launch {
                runCatching { container.shellAccess.linux.install(selectedPacks) }
                    .onSuccess {
                        accessVm.selectShell(ShellMode.LINUX)
                        accessVm.refresh()
                    }
                    .onFailure { err ->
                        Toast.makeText(context, err.message ?: "Linux setup failed", Toast.LENGTH_LONG).show()
                    }
            }
        },
    )

    val backupRestorePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            runCatching {
                context.contentResolver.openInputStream(uri)?.use { stream ->
                    container.backupManager.importFrom(stream)
                } ?: error("Could not read backup file")
            }.onSuccess { result ->
                Toast.makeText(context, context.getString(R.string.setup_v9_restore_success, result.chatsRestored, result.memoriesRestored), Toast.LENGTH_LONG).show()
            }.onFailure { err ->
                Toast.makeText(context, err.message ?: "Restore failed", Toast.LENGTH_LONG).show()
            }
        }
    }

    val ggufImportPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            runCatching { container.localModels.importFromUri(uri) }
                .onSuccess { model ->
                    Toast.makeText(context, context.getString(R.string.local_import_success, model.displayName), Toast.LENGTH_LONG).show()
                }
                .onFailure { err ->
                    Toast.makeText(context, err.message ?: context.getString(R.string.local_import_failed), Toast.LENGTH_LONG).show()
                }
        }
    }

    fun goTo(index: Int) {
        if (index !in steps.indices) return
        haptics.tick()
        scope.launch { pager.animateScrollToPage(index) }
    }

    fun finishWizard(openChat: Boolean) {
        scope.launch {
            container.mode.update {
                it.with(ModePreset.DEVELOPER, phoneControl = !BuildConfig.APPLICATION_ID.endsWith(".lite"))
                    .copy(onboarded = true, setupV9Completed = true)
            }
            if (!replay) activity?.let { AppLocale.apply(it, language) }
            onFinished(openChat)
        }
    }

    BackHandler(enabled = pager.currentPage > 0) { goTo(pager.currentPage - 1) }

    LocalizedContent(language) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Column(Modifier.fillMaxSize().safeDrawingPadding()) {
                // Top step header + Skip
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(
                        text = "${pager.currentPage + 1} / ${steps.size}",
                        style = MaterialTheme.typography.labelLarge.copy(fontFamily = TacticalMonoFont, fontWeight = FontWeight.Bold),
                        color = MaterialTheme.colorScheme.primary,
                    )
                    LinearProgressIndicator(
                        progress = { (pager.currentPage + 1f) / steps.size.toFloat() },
                        modifier = Modifier.weight(1f).height(6.dp).clip(CircleShape),
                    )
                    if (currentStep != GlobalSetupStep.READY) {
                        TextButton(onClick = { finishWizard(openChat = false) }) {
                            Text(stringResource(R.string.onboarding_skip))
                        }
                    }
                }

                HorizontalPager(
                    state = pager,
                    modifier = Modifier.weight(1f),
                    key = { steps[it].name },
                ) { pageIdx ->
                    when (steps[pageIdx]) {
                        GlobalSetupStep.WELCOME -> WelcomeStep(
                            language = language,
                            runtime = runtime,
                            onLanguage = { language = it },
                            onRestoreBackup = { backupRestorePicker.launch(arrayOf("application/zip", "*/*")) },
                        )
                        GlobalSetupStep.PERMISSIONS -> PermissionsStep(
                            permissions = permissions,
                            checkingRoot = checkingRoot,
                            actionFor = permissionActions,
                            onEnableRootMode = {
                                accessVm.selectShell(ShellMode.ROOT)
                                accessVm.selectFiles(FileScope.ROOT)
                                Toast.makeText(context, R.string.setup_v9_root_enabled_toast, Toast.LENGTH_SHORT).show()
                            },
                            onEnableShizukuMode = {
                                accessVm.selectShell(ShellMode.SHIZUKU)
                                Toast.makeText(context, R.string.setup_v9_shizuku_enabled_toast, Toast.LENGTH_SHORT).show()
                            },
                        )
                        GlobalSetupStep.LINUX_ENV -> LinuxBootstrapStep(
                            linuxState = linuxState,
                            selectedPacks = selectedPacks,
                            onTogglePack = { pack ->
                                selectedPacks = if (pack in selectedPacks) selectedPacks - pack else selectedPacks + pack
                            },
                            onInstall = {
                                scope.launch {
                                    runCatching { container.shellAccess.linux.install(selectedPacks) }
                                        .onSuccess {
                                            accessVm.selectShell(ShellMode.LINUX)
                                            accessVm.refresh()
                                        }
                                        .onFailure { err ->
                                            Toast.makeText(context, err.message ?: "Linux setup failed", Toast.LENGTH_LONG).show()
                                        }
                                }
                            },
                            onInstallMorePacks = {
                                scope.launch {
                                    runCatching { container.shellAccess.linux.installPackages(selectedPacks) }
                                        .onFailure { err ->
                                            Toast.makeText(context, err.message ?: "Package install failed", Toast.LENGTH_LONG).show()
                                        }
                                }
                            },
                        )
                        GlobalSetupStep.AI_ENGINE -> AiEngineStep(
                            runtime = runtime,
                            installedModelsCount = localModels.size,
                            installedFileNames = localModels.map { it.fileName }.toSet(),
                            downloads = localDownloads,
                            providers = appSettings?.providers.orEmpty(),
                            onDownloadStarter = { container.localModels.startCuratedDownload(it) },
                            onSearchHf = { query ->
                                container.hfClient.searchGgufRepos(query, limit = 8, token = container.localModels.engineSettings.value.hfToken)
                            },
                            onOpenFullLocalHub = onOpenLocalModels,
                            onImportGguf = { ggufImportPicker.launch(arrayOf("*/*")) },
                            onSaveQuickCloud = { format, name, key ->
                                scope.launch {
                                    val profile = ProviderProfile(
                                        id = container.settings.newProviderId(),
                                        name = name,
                                        baseUrl = format.defaultBaseUrl,
                                        apiKey = key.trim(),
                                        format = format,
                                    )
                                    container.settings.upsertProvider(profile)
                                    Toast.makeText(context, context.getString(R.string.setup_v9_cloud_saved, name), Toast.LENGTH_SHORT).show()
                                }
                            },
                            onCustomProvider = onCustomProvider,
                        )
                        GlobalSetupStep.READY -> ReadyStep(
                            permissions = permissions,
                            linuxState = linuxState,
                            localModelCount = localModels.size,
                            cloudProviderCount = appSettings?.providers?.count { !it.isLocalGguf } ?: 0,
                            runtime = runtime,
                        )
                    }
                }

                // Bottom tactile navigation bar
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (pager.currentPage > 0) {
                        OutlinedButton(onClick = { goTo(pager.currentPage - 1) }) {
                            Icon(MaterialSymbols.Rounded.Arrow_back, contentDescription = null, modifier = Modifier.size(18.dp))
                        }
                    }
                    Button(
                        onClick = {
                            if (pager.currentPage == steps.lastIndex) {
                                finishWizard(openChat = (appSettings?.providers?.isNotEmpty() == true) || localModels.isNotEmpty())
                            } else {
                                goTo(pager.currentPage + 1)
                            }
                        },
                        modifier = Modifier.weight(1f).height(52.dp),
                        shape = RoundedCornerShape(18.dp),
                    ) {
                        Text(
                            text = when (currentStep) {
                                GlobalSetupStep.WELCOME -> stringResource(R.string.onboarding_start)
                                GlobalSetupStep.READY -> stringResource(R.string.setup_v9_launch_studio)
                                else -> stringResource(R.string.onboarding_next)
                            },
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                        )
                        Spacer(Modifier.size(6.dp))
                        Icon(
                            if (currentStep == GlobalSetupStep.READY) MaterialSymbols.Rounded.Rocket_launch else MaterialSymbols.Rounded.Arrow_forward,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun WelcomeStep(
    language: AppLanguage,
    runtime: LocalRuntimeStatus,
    onLanguage: (AppLanguage) -> Unit,
    onRestoreBackup: () -> Unit,
) {
    val statusColors = LocalStatusColors.current
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Spacer(Modifier.height(6.dp))
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.primaryContainer,
            ) {
                Text(
                    text = "INVOKER KX3 • v${BuildConfig.VERSION_NAME} GLOBAL EDITION",
                    style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalMonoFont, fontWeight = FontWeight.Bold),
                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                )
            }
            Spacer(Modifier.height(12.dp))
            Text(
                stringResource(R.string.setup_v9_welcome_title),
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.ExtraBold,
            )
            Spacer(Modifier.height(6.dp))
            Text(
                stringResource(R.string.setup_v9_welcome_subtitle),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        item {
            Kx3GlassSurface(shape = RoundedCornerShape(22.dp)) {
                Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    SetupFeatureRow(MaterialSymbols.Rounded.Neurology, stringResource(R.string.setup_v9_feat_local_title), stringResource(R.string.setup_v9_feat_local_desc))
                    SetupFeatureRow(MaterialSymbols.Rounded.Terminal, stringResource(R.string.setup_v9_feat_linux_title), stringResource(R.string.setup_v9_feat_linux_desc))
                    SetupFeatureRow(MaterialSymbols.Rounded.Shield_lock, stringResource(R.string.setup_v9_feat_access_title), stringResource(R.string.setup_v9_feat_access_desc))
                    SetupFeatureRow(MaterialSymbols.Rounded.Bolt, stringResource(R.string.setup_v9_feat_cloud_title), stringResource(R.string.setup_v9_feat_cloud_desc))
                }
            }
        }

        item {
            val ramGb = (runtime.totalRamMb / 1024.0)
            Kx3GlassSurface(shape = RoundedCornerShape(18.dp)) {
                Row(
                    Modifier.fillMaxWidth().padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Icon(MaterialSymbols.Rounded.Verified_user, contentDescription = null, tint = statusColors.success, modifier = Modifier.size(20.dp))
                    Text(
                        text = buildString {
                            append("ARM64 • %.1f GB RAM • ".format(ramGb))
                            if (runtime.vulkanAvailable) append("Vulkan GPU (${runtime.gpuDeviceName}) + KleidiAI")
                            else append("KleidiAI CPU (${runtime.cpuCores} cores)")
                        },
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                }
            }
        }

        item {
            Kx3GlassSurface(shape = RoundedCornerShape(18.dp)) {
                Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(MaterialSymbols.Rounded.Language, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                        Text(stringResource(R.string.dictation_settings_language), style = MaterialTheme.typography.labelLarge)
                    }
                    val langs = listOf(AppLanguage.ENGLISH to "EN", AppLanguage.RUSSIAN to "RU", AppLanguage.UKRAINIAN to "UK")
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
                        langs.forEachIndexed { idx, (lang, code) ->
                            val checked = language == lang
                            ToggleButton(
                                checked = checked,
                                onCheckedChange = { if (!checked) onLanguage(lang) },
                                modifier = Modifier.weight(1f),
                                shapes = when (idx) {
                                    0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                                    langs.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                                    else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                                },
                                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 8.dp),
                            ) {
                                Text(code, style = MaterialTheme.typography.labelLarge)
                            }
                        }
                    }
                }
            }
        }

        item {
            OutlinedButton(onClick = onRestoreBackup, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                Icon(MaterialSymbols.Rounded.Upload_file, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.size(8.dp))
                Text(stringResource(R.string.setup_v9_restore_backup))
            }
        }
    }
}

@Composable
private fun SetupFeatureRow(icon: ImageVector, title: String, subtitle: String) {
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(
            modifier = Modifier
                .size(34.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.65f)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

private data class SetupPermissionSpec(
    val permission: DevicePermission,
    val icon: ImageVector,
    @param:StringRes val titleRes: Int,
    @param:StringRes val descRes: Int,
    val optional: Boolean = false,
)

@Composable
private fun PermissionsStep(
    permissions: Map<DevicePermission, AccessStatus>,
    checkingRoot: Boolean,
    actionFor: (DevicePermission, AccessStatus) -> com.kendoxion.kx3ag.feature.settings.PermissionAction?,
    onEnableRootMode: () -> Unit,
    onEnableShizukuMode: () -> Unit,
) {
    val isLite = BuildConfig.APPLICATION_ID.endsWith(".lite")
    val specs = remember(isLite) {
        buildList {
            add(SetupPermissionSpec(DevicePermission.ALL_FILES, MaterialSymbols.Rounded.Folder, R.string.setup_v9_perm_all_files, R.string.setup_v9_perm_all_files_desc))
            add(SetupPermissionSpec(DevicePermission.ROOT, MaterialSymbols.Rounded.Shield_lock, R.string.setup_v9_perm_root, R.string.setup_v9_perm_root_desc, optional = true))
            add(SetupPermissionSpec(DevicePermission.SHIZUKU, MaterialSymbols.Rounded.Adb, R.string.setup_v9_perm_shizuku, R.string.setup_v9_perm_shizuku_desc, optional = true))
            add(SetupPermissionSpec(DevicePermission.NOTIFICATIONS, MaterialSymbols.Rounded.Notifications, R.string.permission_notifications, R.string.setup_v9_perm_notif_desc))
            add(SetupPermissionSpec(DevicePermission.BACKGROUND_WORK, MaterialSymbols.Rounded.Battery_android_full, R.string.permission_background_work, R.string.setup_v9_perm_battery_desc))
            add(SetupPermissionSpec(DevicePermission.MICROPHONE, MaterialSymbols.Rounded.Mic, R.string.permission_microphone, R.string.setup_v9_perm_mic_desc, optional = true))
            if (!isLite) {
                add(SetupPermissionSpec(DevicePermission.PHONE_CONTROL, MaterialSymbols.Rounded.Touch_app, R.string.permission_phone_control, R.string.setup_v9_perm_access_desc, optional = true))
            }
        }
    }

    val statusColors = LocalStatusColors.current

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Text(stringResource(R.string.setup_v9_perms_title), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(4.dp))
            Text(
                stringResource(R.string.setup_v9_perms_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(6.dp))
        }

        items(specs, key = { it.permission.name }) { spec ->
            val status = permissions[spec.permission] ?: AccessStatus.UNKNOWN
            val ready = status == AccessStatus.READY
            val action = actionFor(spec.permission, status)
            val isCheckingThis = spec.permission == DevicePermission.ROOT && checkingRoot

            Kx3GlassSurface(
                shape = RoundedCornerShape(18.dp),
                border = if (ready) BorderStroke(1.dp, statusColors.success.copy(alpha = 0.65f)) else null,
            ) {
                Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Icon(
                            spec.icon,
                            contentDescription = null,
                            tint = if (ready) statusColors.success else MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(22.dp),
                        )
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(stringResource(spec.titleRes), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                            Text(stringResource(spec.descRes), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        when {
                            isCheckingThis -> CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp)
                            ready -> Icon(MaterialSymbols.Rounded.Check_circle, contentDescription = null, tint = statusColors.success, modifier = Modifier.size(24.dp))
                            action != null -> FilledTonalButton(
                                onClick = action.onClick,
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                            ) {
                                Text(stringResource(action.label), style = MaterialTheme.typography.labelMedium)
                            }
                        }
                    }

                    if (spec.permission == DevicePermission.ROOT && ready) {
                        OutlinedButton(onClick = onEnableRootMode, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.setup_v9_use_root_mode))
                        }
                    } else if (spec.permission == DevicePermission.SHIZUKU && ready) {
                        OutlinedButton(onClick = onEnableShizukuMode, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.setup_v9_use_shizuku_mode))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LinuxBootstrapStep(
    linuxState: LinuxBootstrapState,
    selectedPacks: Set<LinuxPackagePack>,
    onTogglePack: (LinuxPackagePack) -> Unit,
    onInstall: () -> Unit,
    onInstallMorePacks: () -> Unit,
) {
    val statusColors = LocalStatusColors.current
    val ready = linuxState.phase == LinuxInstallPhase.READY

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Text(stringResource(R.string.setup_v9_linux_title), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(4.dp))
            Text(
                stringResource(R.string.setup_v9_linux_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        item {
            Kx3GlassSurface(
                shape = RoundedCornerShape(20.dp),
                border = if (ready) BorderStroke(1.2.dp, statusColors.success) else null,
            ) {
                Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Icon(
                            if (ready) MaterialSymbols.Rounded.Check_circle else MaterialSymbols.Rounded.Terminal,
                            contentDescription = null,
                            tint = if (ready) statusColors.success else MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(24.dp),
                        )
                        Column(Modifier.weight(1f)) {
                            Text(
                                if (ready) stringResource(R.string.setup_v9_linux_ready)
                                else stringResource(R.string.setup_v9_linux_not_installed),
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                            )
                            if (linuxState.statusLine.isNotBlank()) {
                                Text(
                                    linuxState.statusLine,
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }

                    if (linuxState.busy) {
                        LinearProgressIndicator(progress = { linuxState.progress }, modifier = Modifier.fillMaxWidth())
                        if (linuxState.phase == LinuxInstallPhase.DOWNLOADING_ROOTFS && linuxState.totalBytes > 0L) {
                            Text(
                                "${ByteSize.describe(linuxState.downloadedBytes)} / ${ByteSize.describe(linuxState.totalBytes)}",
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }

                    if (linuxState.error != null) {
                        Text(linuxState.error, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                    }

                    if (linuxState.logTail.isNotBlank()) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = MaterialTheme.colorScheme.surfaceContainerLowest,
                        ) {
                            Text(
                                text = linuxState.logTail.takeLast(450),
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.fillMaxWidth().padding(10.dp),
                                maxLines = 7,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }

                    Button(
                        onClick = if (ready) onInstallMorePacks else onInstall,
                        enabled = !linuxState.busy && (!ready || selectedPacks.any { it.id !in linuxState.installedPacks }),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Icon(MaterialSymbols.Rounded.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.size(8.dp))
                        Text(
                            when {
                                linuxState.busy -> stringResource(R.string.setup_v9_linux_installing)
                                ready -> stringResource(R.string.setup_v9_linux_install_selected_libs)
                                else -> stringResource(R.string.setup_v9_linux_download_btn)
                            },
                        )
                    }
                }
            }
        }

        item {
            Text(
                stringResource(R.string.setup_v9_linux_packs_header),
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.primary,
            )
        }

        items(LinuxPackagePack.entries, key = { it.id }) { pack ->
            val checked = pack in selectedPacks
            val alreadyInstalled = pack.id in linuxState.installedPacks
            Kx3GlassSurface(
                onClick = { if (!linuxState.busy) onTogglePack(pack) },
                shape = RoundedCornerShape(16.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Checkbox(checked = checked || alreadyInstalled, onCheckedChange = { if (!linuxState.busy) onTogglePack(pack) })
                    Icon(MaterialSymbols.Rounded.Package_2, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            stringResource(pack.titleRes()) + if (alreadyInstalled) " ✓" else "",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            pack.packages.joinToString(", "),
                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

@StringRes
private fun LinuxPackagePack.titleRes(): Int = when (this) {
    LinuxPackagePack.BASE_CLI -> R.string.setup_v9_pack_base_cli
    LinuxPackagePack.PYTHON_DEV -> R.string.setup_v9_pack_python
    LinuxPackagePack.NODE_JS -> R.string.setup_v9_pack_node
    LinuxPackagePack.BUILD_SSH -> R.string.setup_v9_pack_build
}

@Composable
private fun AiEngineStep(
    runtime: LocalRuntimeStatus,
    installedModelsCount: Int,
    installedFileNames: Set<String>,
    downloads: Map<String, com.kendoxion.kx3ag.local.DownloadTaskState>,
    providers: List<ProviderProfile>,
    onDownloadStarter: (com.kendoxion.kx3ag.local.CuratedGgufModel) -> Unit,
    onSearchHf: suspend (String) -> List<HfRepoSummary>,
    onOpenFullLocalHub: () -> Unit,
    onImportGguf: () -> Unit,
    onSaveQuickCloud: (ApiFormat, String, String) -> Unit,
    onCustomProvider: () -> Unit,
) {
    var tab by rememberSaveable { mutableStateOf(SetupAiTab.LOCAL_HF) }
    var hfQuery by rememberSaveable { mutableStateOf("") }
    var hfSearching by remember { mutableStateOf(false) }
    var hfResults by remember { mutableStateOf<List<HfRepoSummary>>(emptyList()) }
    var selectedCloudFormat by rememberSaveable { mutableStateOf(ApiFormat.OPENAI) }
    var apiKey by rememberSaveable { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    val statusColors = LocalStatusColors.current

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Text(stringResource(R.string.setup_v9_ai_title), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(4.dp))
            Text(
                stringResource(R.string.setup_v9_ai_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(8.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
                val tabs = listOf(
                    SetupAiTab.LOCAL_HF to stringResource(R.string.setup_v9_tab_local_hf),
                    SetupAiTab.CLOUD_API to stringResource(R.string.setup_v9_tab_cloud_api),
                )
                tabs.forEachIndexed { idx, (itemTab, label) ->
                    val checked = tab == itemTab
                    ToggleButton(
                        checked = checked,
                        onCheckedChange = { if (!checked) tab = itemTab },
                        modifier = Modifier.weight(1f),
                        shapes = if (idx == 0) ButtonGroupDefaults.connectedLeadingButtonShapes()
                        else ButtonGroupDefaults.connectedTrailingButtonShapes(),
                        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 9.dp),
                    ) {
                        Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelLarge)
                    }
                }
            }
        }

        if (tab == SetupAiTab.LOCAL_HF) {
            item {
                Kx3GlassSurface(shape = RoundedCornerShape(18.dp)) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = onImportGguf, modifier = Modifier.weight(1f)) {
                                Icon(MaterialSymbols.Rounded.Upload_file, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.size(6.dp))
                                Text(stringResource(R.string.local_import_gguf_btn), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            FilledTonalButton(onClick = onOpenFullLocalHub, modifier = Modifier.weight(1f)) {
                                Icon(MaterialSymbols.Rounded.Search, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.size(6.dp))
                                Text(stringResource(R.string.setup_v9_open_hf_hub), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = hfQuery,
                                onValueChange = { hfQuery = it },
                                placeholder = { Text(stringResource(R.string.local_hf_search_hint), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                                keyboardActions = KeyboardActions(onSearch = {
                                    hfSearching = true
                                    scope.launch {
                                        hfResults = runCatching { onSearchHf(hfQuery) }.getOrDefault(emptyList())
                                        hfSearching = false
                                    }
                                }),
                                modifier = Modifier.weight(1f),
                            )
                            FilledTonalButton(
                                onClick = {
                                    hfSearching = true
                                    scope.launch {
                                        hfResults = runCatching { onSearchHf(hfQuery) }.getOrDefault(emptyList())
                                        hfSearching = false
                                    }
                                },
                                enabled = !hfSearching,
                            ) {
                                if (hfSearching) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                                else Icon(MaterialSymbols.Rounded.Search, contentDescription = null, modifier = Modifier.size(18.dp))
                            }
                        }
                        if (installedModelsCount > 0) {
                            Text(
                                stringResource(R.string.local_settings_banner_count, installedModelsCount),
                                style = MaterialTheme.typography.labelMedium,
                                color = statusColors.success,
                            )
                        }
                    }
                }
            }

            if (hfResults.isNotEmpty()) {
                items(hfResults.take(4), key = { it.repoId }) { repo ->
                    Kx3GlassSurface(onClick = onOpenFullLocalHub, shape = RoundedCornerShape(16.dp)) {
                        Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(repo.modelName, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(repo.repoId, style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont), color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Icon(MaterialSymbols.Rounded.Download, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        }
                    }
                }
            }

            val topStarters = CuratedLocalCatalog.STARTER_MODELS.take(4)
            items(topStarters, key = { it.id }) { starter ->
                val isInstalled = installedFileNames.any { it.equals(starter.fileName, ignoreCase = true) }
                val dl = downloads["${starter.repoId}/${starter.fileName}"]
                val busy = dl?.status == DownloadStatus.DOWNLOADING || dl?.status == DownloadStatus.VERIFYING
                Kx3GlassSurface(shape = RoundedCornerShape(18.dp)) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(starter.displayName, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                                Text(
                                    "${starter.quantization} • ~${starter.sizeMb} MB • ${starter.minRamGb}GB+ RAM",
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            FilledTonalButton(
                                onClick = { onDownloadStarter(starter) },
                                enabled = !isInstalled && !busy,
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                            ) {
                                Text(
                                    when {
                                        isInstalled -> stringResource(R.string.local_already_installed)
                                        busy -> "${(dl!!.progress * 100).toInt()}%"
                                        else -> stringResource(R.string.local_download_btn)
                                    },
                                    style = MaterialTheme.typography.labelMedium,
                                )
                            }
                        }
                        if (busy && dl != null) {
                            LinearProgressIndicator(progress = { dl.progress }, modifier = Modifier.fillMaxWidth())
                        }
                    }
                }
            }
        } else {
            item {
                Kx3GlassSurface(shape = RoundedCornerShape(20.dp)) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(stringResource(R.string.setup_v9_cloud_quick_title), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                        val formats = listOf(
                            ApiFormat.OPENAI to "OpenAI",
                            ApiFormat.ANTHROPIC to "Claude",
                            ApiFormat.GEMINI to "Gemini",
                        )
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
                            formats.forEachIndexed { idx, (fmt, name) ->
                                val checked = selectedCloudFormat == fmt
                                ToggleButton(
                                    checked = checked,
                                    onCheckedChange = { if (!checked) selectedCloudFormat = fmt },
                                    modifier = Modifier.weight(1f),
                                    shapes = when (idx) {
                                        0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                                        formats.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                                        else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                                    },
                                    contentPadding = PaddingValues(horizontal = 4.dp, vertical = 8.dp),
                                ) {
                                    Text(name, style = MaterialTheme.typography.labelMedium)
                                }
                            }
                        }
                        OutlinedTextField(
                            value = apiKey,
                            onValueChange = { apiKey = it },
                            label = { Text(stringResource(R.string.provider_api_key)) },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    val label = when (selectedCloudFormat) {
                                        ApiFormat.OPENAI -> "OpenAI"
                                        ApiFormat.ANTHROPIC -> "Anthropic"
                                        ApiFormat.GEMINI -> "Gemini"
                                        else -> selectedCloudFormat.name
                                    }
                                    onSaveQuickCloud(selectedCloudFormat, label, apiKey)
                                    apiKey = ""
                                },
                                enabled = apiKey.isNotBlank(),
                                modifier = Modifier.weight(1f),
                            ) {
                                Icon(MaterialSymbols.Rounded.Key, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.size(6.dp))
                                Text(stringResource(R.string.settings_save))
                            }
                            OutlinedButton(onClick = onCustomProvider) {
                                Text(stringResource(R.string.setup_v9_custom_provider))
                            }
                        }
                        val cloudCount = providers.count { !it.isLocalGguf }
                        if (cloudCount > 0) {
                            Text(
                                stringResource(R.string.setup_v9_cloud_connected_count, cloudCount),
                                style = MaterialTheme.typography.labelMedium,
                                color = statusColors.success,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ReadyStep(
    permissions: Map<DevicePermission, AccessStatus>,
    linuxState: LinuxBootstrapState,
    localModelCount: Int,
    cloudProviderCount: Int,
    runtime: LocalRuntimeStatus,
) {
    val statusColors = LocalStatusColors.current
    val readyPerms = permissions.values.count { it == AccessStatus.READY }
    val allFilesReady = permissions[DevicePermission.ALL_FILES] == AccessStatus.READY
    val rootReady = permissions[DevicePermission.ROOT] == AccessStatus.READY
    val linuxReady = linuxState.phase == LinuxInstallPhase.READY

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 20.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Text(stringResource(R.string.setup_v9_ready_title), style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.ExtraBold)
            Spacer(Modifier.height(6.dp))
            Text(
                stringResource(R.string.setup_v9_ready_subtitle),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        item {
            Kx3GlassSurface(shape = RoundedCornerShape(22.dp)) {
                Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    ReadinessRow(
                        icon = MaterialSymbols.Rounded.Shield_lock,
                        title = stringResource(R.string.setup_v9_perms_title),
                        detail = buildString {
                            append("$readyPerms ready")
                            if (allFilesReady) append(" • All Files")
                            if (rootReady) append(" • Root")
                        },
                        ok = readyPerms > 0,
                        okColor = statusColors.success,
                    )
                    ReadinessRow(
                        icon = MaterialSymbols.Rounded.Terminal,
                        title = stringResource(R.string.setup_v9_linux_title),
                        detail = if (linuxReady) "Alpine 3.25 (${linuxState.installedPacks.size} packs)" else stringResource(R.string.setup_v9_optional_later),
                        ok = linuxReady,
                        okColor = statusColors.success,
                    )
                    ReadinessRow(
                        icon = MaterialSymbols.Rounded.Neurology,
                        title = stringResource(R.string.local_models_title),
                        detail = if (localModelCount > 0) "$localModelCount GGUF • ${if (runtime.vulkanAvailable) "Vulkan GPU" else "KleidiAI CPU"}"
                        else stringResource(R.string.setup_v9_optional_later),
                        ok = localModelCount > 0,
                        okColor = statusColors.success,
                    )
                    ReadinessRow(
                        icon = MaterialSymbols.Rounded.Storage,
                        title = stringResource(R.string.setup_v9_tab_cloud_api),
                        detail = if (cloudProviderCount > 0) "$cloudProviderCount provider(s)" else stringResource(R.string.setup_v9_optional_later),
                        ok = cloudProviderCount > 0,
                        okColor = statusColors.success,
                    )
                }
            }
        }
    }
}

@Composable
private fun ReadinessRow(
    icon: ImageVector,
    title: String,
    detail: String,
    ok: Boolean,
    okColor: androidx.compose.ui.graphics.Color,
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Icon(icon, contentDescription = null, tint = if (ok) okColor else MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(22.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            Text(detail, style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont), color = if (ok) okColor else MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (ok) {
            Icon(MaterialSymbols.Rounded.Check_circle, contentDescription = null, tint = okColor, modifier = Modifier.size(20.dp))
        }
    }
}
