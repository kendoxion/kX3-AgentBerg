package com.kendoxion.kx3ag.feature.local

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Bolt
import com.composables.icons.materialsymbols.rounded.Check_circle
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Download
import com.composables.icons.materialsymbols.rounded.Neurology
import com.composables.icons.materialsymbols.rounded.Play_arrow
import com.composables.icons.materialsymbols.rounded.Refresh
import com.composables.icons.materialsymbols.rounded.Search
import com.composables.icons.materialsymbols.rounded.Speed
import com.composables.icons.materialsymbols.rounded.Stop
import com.composables.icons.materialsymbols.rounded.Storage
import com.composables.icons.materialsymbols.rounded.Tune
import com.composables.icons.materialsymbols.rounded.Upload_file
import com.composables.icons.materialsymbols.rounded.Warning
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.attachments.ByteSize
import com.kendoxion.kx3ag.data.settings.ModelSelection
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import com.kendoxion.kx3ag.local.CuratedGgufModel
import com.kendoxion.kx3ag.local.CuratedLocalCatalog
import com.kendoxion.kx3ag.local.DownloadStatus
import com.kendoxion.kx3ag.local.DownloadTaskState
import com.kendoxion.kx3ag.local.HfGgufFile
import com.kendoxion.kx3ag.local.HfRepoSummary
import com.kendoxion.kx3ag.local.InstalledLocalModel
import com.kendoxion.kx3ag.local.LocalAccelerationMode
import com.kendoxion.kx3ag.local.LocalEngineSettings
import com.kendoxion.kx3ag.local.LocalRuntimeStatus
import com.kendoxion.kx3ag.ui.components.AppBottomSheet
import com.kendoxion.kx3ag.ui.components.CheckSwitch
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.launch

private enum class LocalTab { MY_MODELS, HUGGING_FACE }

@Composable
fun LocalModelsScreen(
    onBack: () -> Unit,
    onOpenChat: (() -> Unit)? = null,
) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()

    val installed by container.localModels.models.collectAsStateWithLifecycle()
    val downloads by container.localModels.downloads.collectAsStateWithLifecycle()
    val engineSettings by container.localModels.engineSettings.collectAsStateWithLifecycle()
    val runtime by container.localEngine.runtime.collectAsStateWithLifecycle()
    val appSettings by container.settings.settings.collectAsStateWithLifecycle(initialValue = null)

    var selectedTab by rememberSaveable { mutableStateOf(if (installed.isEmpty()) LocalTab.HUGGING_FACE else LocalTab.MY_MODELS) }
    var searchQuery by rememberSaveable { mutableStateOf("") }
    var searching by remember { mutableStateOf(false) }
    var searchError by remember { mutableStateOf<String?>(null) }
    var searchResults by remember { mutableStateOf<List<HfRepoSummary>>(emptyList()) }

    var inspectedRepo by remember { mutableStateOf<HfRepoSummary?>(null) }
    var repoFiles by remember { mutableStateOf<List<HfGgufFile>>(emptyList()) }
    var loadingRepoFiles by remember { mutableStateOf(false) }
    var repoFilesError by remember { mutableStateOf<String?>(null) }

    var importingFile by remember { mutableStateOf(false) }
    var showEngineSheet by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        container.localEngine.probeHardware()
    }

    val ggufPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        importingFile = true
        scope.launch {
            runCatching { container.localModels.importFromUri(uri) }
                .onSuccess { model ->
                    selectedTab = LocalTab.MY_MODELS
                    Toast.makeText(context, context.getString(R.string.local_import_success, model.displayName), Toast.LENGTH_LONG).show()
                }
                .onFailure { err ->
                    Toast.makeText(context, err.message ?: context.getString(R.string.local_import_failed), Toast.LENGTH_LONG).show()
                }
            importingFile = false
        }
    }

    fun runHfSearch() {
        searching = true
        searchError = null
        scope.launch {
            runCatching {
                container.hfClient.searchGgufRepos(
                    query = searchQuery,
                    token = engineSettings.hfToken,
                )
            }.onSuccess { list ->
                searchResults = list
            }.onFailure { err ->
                searchError = err.message ?: "Hugging Face search failed"
            }
            searching = false
        }
    }

    fun openRepoPicker(repo: HfRepoSummary) {
        inspectedRepo = repo
        repoFiles = emptyList()
        repoFilesError = null
        loadingRepoFiles = true
        scope.launch {
            runCatching {
                container.hfClient.listGgufFiles(repo.repoId, engineSettings.hfToken)
            }.onSuccess { files ->
                repoFiles = files
            }.onFailure { err ->
                repoFilesError = err.message ?: "Failed to load GGUF files"
            }
            loadingRepoFiles = false
        }
    }

    fun activateModel(model: InstalledLocalModel) {
        scope.launch {
            val current = container.settings.current()
            if (current.provider(ProviderProfile.LOCAL_PROVIDER_ID) == null) {
                container.settings.upsertProvider(ProviderProfile.localDefault())
            }
            container.settings.setActiveSelection(ModelSelection(ProviderProfile.LOCAL_PROVIDER_ID, model.id))
            Toast.makeText(context, context.getString(R.string.local_model_activated, model.displayName), Toast.LENGTH_SHORT).show()
            onOpenChat?.invoke()
        }
    }

    SettingsScaffold(
        title = stringResource(R.string.local_models_title),
        onBack = onBack,
        actions = {
            IconButton(onClick = { showEngineSheet = true }) {
                Icon(MaterialSymbols.Rounded.Tune, contentDescription = stringResource(R.string.local_engine_settings))
            }
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = padding.calculateTopPadding() + 8.dp, bottom = 36.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item(key = "hardware-telemetry") {
                HardwareTelemetryCard(
                    runtime = runtime,
                    settings = engineSettings,
                    onToggleAcceleration = { mode ->
                        container.localModels.updateSettings { it.copy(accelerationMode = mode) }
                    },
                    onOpenSettings = { showEngineSheet = true },
                    onUnload = { scope.launch { container.localEngine.unloadModel() } },
                )
            }

            item(key = "local-tab-switcher") {
                LocalTabSwitcher(
                    selected = selectedTab,
                    installedCount = installed.size,
                    onSelect = { selectedTab = it },
                )
            }

            val activeDownloads = downloads.values.toList()
            if (activeDownloads.isNotEmpty()) {
                items(activeDownloads, key = { "dl-${it.key}" }) { task ->
                    DownloadProgressCard(
                        task = task,
                        onCancel = { container.localModels.cancelDownload(task.key) },
                        onDismiss = { container.localModels.dismissDownload(task.key) },
                    )
                }
            }

            if (selectedTab == LocalTab.MY_MODELS) {
                item(key = "import-gguf-action") {
                    ImportGgufCard(
                        importing = importingFile,
                        onImport = { ggufPicker.launch(arrayOf("*/*")) },
                        onBrowseHf = { selectedTab = LocalTab.HUGGING_FACE },
                    )
                }

                if (installed.isEmpty()) {
                    item(key = "no-local-models") {
                        Kx3GlassSurface(shape = RoundedCornerShape(20.dp)) {
                            Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    stringResource(R.string.local_models_empty_title),
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                Text(
                                    stringResource(R.string.local_models_empty_body),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                } else {
                    items(installed, key = { it.id }) { model ->
                        val isActive = appSettings?.activeSelection?.providerId == ProviderProfile.LOCAL_PROVIDER_ID &&
                            appSettings?.activeSelection?.modelId == model.id
                        val isLoaded = runtime.loadedModelPath == model.filePath
                        InstalledModelCard(
                            model = model,
                            isActive = isActive,
                            isLoaded = isLoaded,
                            busy = runtime.busy,
                            onActivate = { activateModel(model) },
                            onPreload = {
                                scope.launch {
                                    runCatching { container.localEngine.preloadModel(model.id) }
                                        .onFailure { Toast.makeText(context, it.message ?: "Load failed", Toast.LENGTH_LONG).show() }
                                }
                            },
                            onUnload = { scope.launch { container.localEngine.unloadModel() } },
                            onDelete = {
                                scope.launch {
                                    if (isLoaded) container.localEngine.unloadModel()
                                    container.localModels.deleteModel(model.id)
                                }
                            },
                        )
                    }
                }
            } else {
                item(key = "hf-search-bar") {
                    HuggingFaceSearchCard(
                        query = searchQuery,
                        searching = searching,
                        error = searchError,
                        onQueryChange = { searchQuery = it },
                        onSearch = ::runHfSearch,
                        onImportLocal = { ggufPicker.launch(arrayOf("*/*")) },
                    )
                }

                if (searchResults.isNotEmpty()) {
                    item(key = "hf-results-header") {
                        Text(
                            stringResource(R.string.local_hf_results_header, searchResults.size),
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    }
                    items(searchResults, key = { it.repoId }) { repo ->
                        HfRepoCard(repo = repo, onClick = { openRepoPicker(repo) })
                    }
                }

                item(key = "curated-header") {
                    Text(
                        stringResource(R.string.local_curated_header),
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.padding(top = 6.dp),
                    )
                }

                items(CuratedLocalCatalog.STARTER_MODELS, key = { it.id }) { starter ->
                    val alreadyInstalled = installed.any { it.fileName.equals(starter.fileName, ignoreCase = true) }
                    val dlKey = "${starter.repoId}/${starter.fileName}"
                    val activeDl = downloads[dlKey]
                    CuratedStarterCard(
                        model = starter,
                        deviceRamMb = runtime.totalRamMb,
                        installed = alreadyInstalled,
                        downloading = activeDl?.status == DownloadStatus.DOWNLOADING || activeDl?.status == DownloadStatus.VERIFYING,
                        onDownload = { container.localModels.startCuratedDownload(starter) },
                        onInspectRepo = {
                            openRepoPicker(
                                HfRepoSummary(
                                    repoId = starter.repoId,
                                    author = starter.repoId.substringBefore('/'),
                                    modelName = starter.repoId.substringAfter('/'),
                                    downloads = 0L,
                                    likes = 0,
                                    tags = listOf("gguf"),
                                ),
                            )
                        },
                    )
                }
            }
        }
    }

    inspectedRepo?.let { repo ->
        AppBottomSheet(onDismissRequest = { inspectedRepo = null }) {
            RepoFilesSheetContent(
                repo = repo,
                files = repoFiles,
                loading = loadingRepoFiles,
                error = repoFilesError,
                deviceRamMb = runtime.totalRamMb,
                onDownload = { file ->
                    container.localModels.startHfFileDownload(file)
                    inspectedRepo = null
                    Toast.makeText(context, context.getString(R.string.local_download_started, file.fileName), Toast.LENGTH_SHORT).show()
                },
                onRetry = { openRepoPicker(repo) },
            )
        }
    }

    if (showEngineSheet) {
        AppBottomSheet(onDismissRequest = { showEngineSheet = false }) {
            LocalEngineSettingsSheet(
                settings = engineSettings,
                cpuCores = runtime.cpuCores,
                onUpdate = { transform -> container.localModels.updateSettings(transform) },
                onDone = { showEngineSheet = false },
            )
        }
    }
}

@Composable
private fun HardwareTelemetryCard(
    runtime: LocalRuntimeStatus,
    settings: LocalEngineSettings,
    onToggleAcceleration: (LocalAccelerationMode) -> Unit,
    onOpenSettings: () -> Unit,
    onUnload: () -> Unit,
) {
    val statusColors = LocalStatusColors.current
    val ramGb = (runtime.totalRamMb / 1024.0)
    val availGb = (runtime.availableRamMb / 1024.0)

    Kx3GlassSurface(shape = RoundedCornerShape(22.dp)) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Icon(
                    MaterialSymbols.Rounded.Neurology,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(22.dp),
                )
                Column(Modifier.weight(1f)) {
                    Text(
                        stringResource(R.string.local_engine_card_title),
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = when {
                            !runtime.nativeReady -> runtime.unavailableReason ?: stringResource(R.string.local_engine_unavailable)
                            runtime.vulkanAvailable -> "Vulkan GPU: ${runtime.gpuDeviceName} + KleidiAI CPU"
                            else -> "ARM64 KleidiAI CPU (${runtime.cpuCores} cores)"
                        },
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                        color = if (runtime.vulkanAvailable) statusColors.success else MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                TextButton(onClick = onOpenSettings) {
                    Text(stringResource(R.string.local_engine_tune))
                }
            }

            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "RAM: %.1f / %.1f GB free".format(availGb, ramGb),
                    style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalMonoFont),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    text = "CTX: ${settings.clampedContext}",
                    style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalMonoFont),
                    color = MaterialTheme.colorScheme.primary,
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
            ) {
                val modes = listOf(
                    LocalAccelerationMode.AUTO_VULKAN to stringResource(R.string.local_accel_vulkan_auto),
                    LocalAccelerationMode.CPU_ONLY to stringResource(R.string.local_accel_cpu_only),
                )
                modes.forEachIndexed { idx, (mode, label) ->
                    val checked = settings.accelerationMode == mode
                    ToggleButton(
                        checked = checked,
                        onCheckedChange = { if (!checked) onToggleAcceleration(mode) },
                        modifier = Modifier.weight(1f),
                        shapes = if (idx == 0) ButtonGroupDefaults.connectedLeadingButtonShapes()
                        else ButtonGroupDefaults.connectedTrailingButtonShapes(),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp),
                    ) {
                        Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelMedium)
                    }
                }
            }

            if (runtime.loadedModelPath.isNotBlank()) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        text = stringResource(R.string.local_loaded_in_ram, runtime.loadedModelPath.substringAfterLast('/')),
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                        color = statusColors.success,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    TextButton(onClick = onUnload) {
                        Text(stringResource(R.string.local_unload_ram))
                    }
                }
            }
        }
    }
}

@Composable
private fun LocalTabSwitcher(
    selected: LocalTab,
    installedCount: Int,
    onSelect: (LocalTab) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
    ) {
        val tabs = listOf(
            LocalTab.MY_MODELS to "${stringResource(R.string.local_tab_installed)} ($installedCount)",
            LocalTab.HUGGING_FACE to stringResource(R.string.local_tab_huggingface),
        )
        tabs.forEachIndexed { idx, (tab, label) ->
            val checked = selected == tab
            ToggleButton(
                checked = checked,
                onCheckedChange = { if (!checked) onSelect(tab) },
                modifier = Modifier.weight(1f),
                shapes = if (idx == 0) ButtonGroupDefaults.connectedLeadingButtonShapes()
                else ButtonGroupDefaults.connectedTrailingButtonShapes(),
                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 10.dp),
            ) {
                Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}

@Composable
private fun ImportGgufCard(
    importing: Boolean,
    onImport: () -> Unit,
    onBrowseHf: () -> Unit,
) {
    Kx3GlassSurface(shape = RoundedCornerShape(18.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(14.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            FilledTonalButton(
                onClick = onImport,
                enabled = !importing,
                modifier = Modifier.weight(1f),
            ) {
                if (importing) {
                    CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                } else {
                    Icon(MaterialSymbols.Rounded.Upload_file, contentDescription = null, modifier = Modifier.size(18.dp))
                }
                Spacer(Modifier.size(6.dp))
                Text(stringResource(R.string.local_import_gguf_btn), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            OutlinedButton(onClick = onBrowseHf, modifier = Modifier.weight(1f)) {
                Icon(MaterialSymbols.Rounded.Download, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.size(6.dp))
                Text(stringResource(R.string.local_tab_huggingface), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun DownloadProgressCard(
    task: DownloadTaskState,
    onCancel: () -> Unit,
    onDismiss: () -> Unit,
) {
    val statusColors = LocalStatusColors.current
    Kx3GlassSurface(shape = RoundedCornerShape(18.dp)) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    task.displayName,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (task.status == DownloadStatus.DOWNLOADING) {
                    IconButton(onClick = onCancel, modifier = Modifier.size(28.dp)) {
                        Icon(MaterialSymbols.Rounded.Stop, contentDescription = stringResource(R.string.chat_stop), modifier = Modifier.size(18.dp))
                    }
                } else {
                    IconButton(onClick = onDismiss, modifier = Modifier.size(28.dp)) {
                        Icon(MaterialSymbols.Rounded.Close, contentDescription = stringResource(R.string.home_delete_chat_cancel), modifier = Modifier.size(18.dp))
                    }
                }
            }
            if (task.status == DownloadStatus.DOWNLOADING || task.status == DownloadStatus.VERIFYING) {
                if (task.totalBytes > 0L) {
                    LinearProgressIndicator(progress = { task.progress }, modifier = Modifier.fillMaxWidth())
                } else {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                }
                val speed = if (task.bytesPerSec > 0L) " • ${ByteSize.describe(task.bytesPerSec)}/s" else ""
                val statusLabel = if (task.status == DownloadStatus.VERIFYING) {
                    stringResource(R.string.local_download_verifying)
                } else {
                    "${ByteSize.describe(task.downloadedBytes)} / ${ByteSize.describe(task.totalBytes)}$speed"
                }
                Text(
                    statusLabel,
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            } else if (task.status == DownloadStatus.DONE) {
                Text(
                    stringResource(R.string.local_download_done, task.fileName),
                    style = MaterialTheme.typography.labelMedium,
                    color = statusColors.success,
                )
            } else if (task.status == DownloadStatus.ERROR) {
                Text(
                    task.error ?: stringResource(R.string.local_download_failed),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.error,
                )
            } else {
                Text(
                    stringResource(R.string.local_download_cancelled),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun InstalledModelCard(
    model: InstalledLocalModel,
    isActive: Boolean,
    isLoaded: Boolean,
    busy: Boolean,
    onActivate: () -> Unit,
    onPreload: () -> Unit,
    onUnload: () -> Unit,
    onDelete: () -> Unit,
) {
    val statusColors = LocalStatusColors.current
    Kx3GlassSurface(
        shape = RoundedCornerShape(20.dp),
        border = if (isActive) BorderStroke(1.2.dp, MaterialTheme.colorScheme.primary) else null,
    ) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(Modifier.weight(1f)) {
                    Text(
                        model.displayName,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        "${model.quantization} • ${ByteSize.describe(model.sizeBytes)} • ${model.architecture} • ctx ${model.contextLength}",
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                if (isActive) {
                    Icon(MaterialSymbols.Rounded.Check_circle, contentDescription = null, tint = statusColors.success, modifier = Modifier.size(20.dp))
                }
            }

            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = onActivate, modifier = Modifier.weight(1f)) {
                    Icon(MaterialSymbols.Rounded.Play_arrow, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.size(4.dp))
                    Text(if (isActive) stringResource(R.string.local_model_in_use) else stringResource(R.string.local_use_in_chat))
                }
                if (isLoaded) {
                    OutlinedButton(onClick = onUnload) {
                        Text(stringResource(R.string.local_unload_ram))
                    }
                } else {
                    FilledTonalButton(onClick = onPreload, enabled = !busy) {
                        Text(stringResource(R.string.local_preload_btn))
                    }
                }
                IconButton(onClick = onDelete) {
                    Icon(MaterialSymbols.Rounded.Delete, contentDescription = stringResource(R.string.provider_delete), tint = MaterialTheme.colorScheme.error)
                }
            }
        }
    }
}

@Composable
private fun HuggingFaceSearchCard(
    query: String,
    searching: Boolean,
    error: String?,
    onQueryChange: (String) -> Unit,
    onSearch: () -> Unit,
    onImportLocal: () -> Unit,
) {
    Kx3GlassSurface(shape = RoundedCornerShape(20.dp)) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(
                stringResource(R.string.local_hf_search_title),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
            )
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = query,
                    onValueChange = onQueryChange,
                    placeholder = { Text(stringResource(R.string.local_hf_search_hint), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { onSearch() }),
                    modifier = Modifier.weight(1f),
                )
                FilledTonalButton(onClick = onSearch, enabled = !searching) {
                    if (searching) {
                        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    } else {
                        Icon(MaterialSymbols.Rounded.Search, contentDescription = null, modifier = Modifier.size(20.dp))
                    }
                }
            }
            if (error != null) {
                Text(error, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.error)
            }
            TextButton(onClick = onImportLocal, contentPadding = PaddingValues(horizontal = 4.dp)) {
                Icon(MaterialSymbols.Rounded.Upload_file, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.size(6.dp))
                Text(stringResource(R.string.local_import_gguf_btn))
            }
        }
    }
}

@Composable
private fun HfRepoCard(repo: HfRepoSummary, onClick: () -> Unit) {
    Kx3GlassSurface(onClick = onClick, shape = RoundedCornerShape(18.dp)) {
        Row(
            Modifier.fillMaxWidth().padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(repo.modelName, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    "${repo.author} • ↓ ${formatCompactCount(repo.downloads)} • ♥ ${repo.likes}" + if (repo.gated) " • GATED" else "",
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Icon(MaterialSymbols.Rounded.Download, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        }
    }
}

@Composable
private fun CuratedStarterCard(
    model: CuratedGgufModel,
    deviceRamMb: Long,
    installed: Boolean,
    downloading: Boolean,
    onDownload: () -> Unit,
    onInspectRepo: () -> Unit,
) {
    val statusColors = LocalStatusColors.current
    val deviceRamGb = (deviceRamMb / 1024L).coerceAtLeast(1L)
    val ramOk = deviceRamMb == 0L || deviceRamGb >= model.minRamGb

    Kx3GlassSurface(shape = RoundedCornerShape(20.dp)) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(Modifier.weight(1f)) {
                    Text(model.displayName, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    Text(
                        "${model.repoId} • ${model.quantization} • ~${model.sizeMb} MB",
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = MaterialTheme.colorScheme.primaryContainer,
                ) {
                    Text(
                        model.badge,
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont, fontWeight = FontWeight.Bold),
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                    )
                }
            }
            Text(model.tagline, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (!ramOk) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(MaterialSymbols.Rounded.Warning, contentDescription = null, tint = statusColors.warning, modifier = Modifier.size(14.dp))
                    Text(
                        stringResource(R.string.local_ram_warning, model.minRamGb),
                        style = MaterialTheme.typography.labelSmall,
                        color = statusColors.warning,
                    )
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = onDownload,
                    enabled = !installed && !downloading,
                    modifier = Modifier.weight(1f),
                ) {
                    Icon(
                        if (installed) MaterialSymbols.Rounded.Check_circle else MaterialSymbols.Rounded.Download,
                        contentDescription = null,
                        modifier = Modifier.size(16.dp),
                    )
                    Spacer(Modifier.size(6.dp))
                    Text(
                        when {
                            installed -> stringResource(R.string.local_already_installed)
                            downloading -> stringResource(R.string.local_downloading_label)
                            else -> stringResource(R.string.local_download_btn)
                        },
                    )
                }
                OutlinedButton(onClick = onInspectRepo) {
                    Text(stringResource(R.string.local_other_quants))
                }
            }
        }
    }
}

@Composable
private fun RepoFilesSheetContent(
    repo: HfRepoSummary,
    files: List<HfGgufFile>,
    loading: Boolean,
    error: String?,
    deviceRamMb: Long,
    onDownload: (HfGgufFile) -> Unit,
    onRetry: () -> Unit,
) {
    val statusColors = LocalStatusColors.current
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(horizontal = 20.dp, vertical = 12.dp)
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(repo.repoId, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        Text(
            stringResource(R.string.local_hf_pick_quant_subtitle),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (loading) {
            Row(Modifier.fillMaxWidth().padding(vertical = 24.dp), horizontalArrangement = Arrangement.Center) {
                CircularProgressIndicator()
            }
        } else if (error != null) {
            Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
            FilledTonalButton(onClick = onRetry) {
                Icon(MaterialSymbols.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.size(6.dp))
                Text(stringResource(R.string.local_retry))
            }
        } else if (files.isEmpty()) {
            Text(stringResource(R.string.local_hf_no_gguf_found), color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else {
            files.forEach { file ->
                val fits = deviceRamMb == 0L || file.estimatedRamMb <= (deviceRamMb * 85L / 100L)
                Kx3GlassSurface(
                    onClick = { if (!file.isSplitShard) onDownload(file) },
                    shape = RoundedCornerShape(16.dp),
                ) {
                    Row(
                        Modifier.fillMaxWidth().padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                file.fileName,
                                style = MaterialTheme.typography.bodyMedium.copy(fontFamily = TacticalMonoFont),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                "${file.quantization} • ${ByteSize.describe(file.sizeBytes)} • ~${file.estimatedRamMb} MB RAM" +
                                    if (file.isSplitShard) " • split shard" else "",
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                color = if (fits) statusColors.success else statusColors.warning,
                            )
                        }
                        if (!file.isSplitShard) {
                            Icon(MaterialSymbols.Rounded.Download, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
    }
}

@Composable
private fun LocalEngineSettingsSheet(
    settings: LocalEngineSettings,
    cpuCores: Int,
    onUpdate: ((LocalEngineSettings) -> LocalEngineSettings) -> Unit,
    onDone: () -> Unit,
) {
    var tokenInput by remember(settings.hfToken) { mutableStateOf(settings.hfToken) }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(horizontal = 20.dp, vertical = 12.dp)
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(stringResource(R.string.local_engine_settings), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)

        Text(stringResource(R.string.local_context_window), style = MaterialTheme.typography.labelLarge)
        val ctxOptions = listOf(2048, 4096, 8192, 16384)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
            ctxOptions.forEachIndexed { idx, value ->
                val checked = settings.contextSize == value
                ToggleButton(
                    checked = checked,
                    onCheckedChange = { if (!checked) onUpdate { it.copy(contextSize = value) } },
                    modifier = Modifier.weight(1f),
                    shapes = when (idx) {
                        0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                        ctxOptions.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                        else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                    },
                    contentPadding = PaddingValues(horizontal = 4.dp, vertical = 8.dp),
                ) {
                    Text("${value / 1024}K", style = MaterialTheme.typography.labelMedium)
                }
            }
        }

        Text(stringResource(R.string.local_cpu_threads, if (settings.threads == 0) "Auto ($cpuCores cores)" else "${settings.threads}"), style = MaterialTheme.typography.labelLarge)
        val threadOptions = listOf(0, 2, 4, 6, 8).filter { it == 0 || it <= cpuCores }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
            threadOptions.forEachIndexed { idx, t ->
                val checked = settings.threads == t
                ToggleButton(
                    checked = checked,
                    onCheckedChange = { if (!checked) onUpdate { it.copy(threads = t) } },
                    modifier = Modifier.weight(1f),
                    shapes = when (idx) {
                        0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                        threadOptions.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                        else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                    },
                    contentPadding = PaddingValues(horizontal = 4.dp, vertical = 8.dp),
                ) {
                    Text(if (t == 0) "Auto" else "$t", style = MaterialTheme.typography.labelMedium)
                }
            }
        }

        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.local_enable_thinking), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                Text(stringResource(R.string.local_enable_thinking_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            CheckSwitch(
                checked = settings.enableThinking,
                onCheckedChange = { enabled -> onUpdate { it.copy(enableThinking = enabled) } },
            )
        }

        OutlinedTextField(
            value = tokenInput,
            onValueChange = { tokenInput = it },
            label = { Text(stringResource(R.string.local_hf_token_label)) },
            placeholder = { Text("hf_...") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth(),
        )

        Button(
            onClick = {
                onUpdate { it.copy(hfToken = tokenInput.trim()) }
                onDone()
            },
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text(stringResource(R.string.settings_save))
        }
        Spacer(Modifier.height(10.dp))
    }
}

private fun formatCompactCount(value: Long): String = when {
    value >= 1_000_000L -> "%.1fM".format(value / 1_000_000.0)
    value >= 1_000L -> "%.1fK".format(value / 1_000.0)
    else -> value.toString()
}
