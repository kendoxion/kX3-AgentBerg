package com.kendoxion.kx3ag.feature.settings

import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.StringRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedListItem
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.padding
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Account_tree
import com.composables.icons.materialsymbols.rounded.Bolt
import com.composables.icons.materialsymbols.rounded.Chevron_right
import com.composables.icons.materialsymbols.rounded.Download
import com.composables.icons.materialsymbols.rounded.Manage_search
import com.composables.icons.materialsymbols.rounded.Neurology
import com.composables.icons.materialsymbols.rounded.Public
import com.composables.icons.materialsymbols.rounded.Upload_file
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.AppContainer
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.db.MemoryTier
import com.kendoxion.kx3ag.data.files.ViewableFile
import com.kendoxion.kx3ag.data.memory.MemoryBackup
import com.kendoxion.kx3ag.data.memory.MemoryStore
import com.kendoxion.kx3ag.data.settings.EmbeddingKind
import com.kendoxion.kx3ag.net.CloudSyncSnapshot
import com.kendoxion.kx3ag.ui.components.SectionHeader
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import com.kendoxion.kx3ag.ui.components.parentViewModel
import com.kendoxion.kx3ag.ui.components.SaveAction
import com.kendoxion.kx3ag.ui.components.SettingsScaffold
import com.kendoxion.kx3ag.ui.components.ShapeBadge
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.components.groupedListColors
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface

private enum class MemoryPage(@StringRes val title: Int, val icon: ImageVector) {
    INSTANT(R.string.memory_section_instant, MaterialSymbols.Rounded.Bolt),
    LONG_TERM(R.string.memory_section_long_term, MaterialSymbols.Rounded.Neurology),
    SEARCH(R.string.memory_section_search, MaterialSymbols.Rounded.Manage_search),
}

private const val MEMORY_VM_KEY = "memory-settings"

private fun createMemoryViewModel(container: AppContainer) = MemoryViewModel(container.settings, container.memories, container.modelCatalogClient)

@Composable
fun MemorySettingsScreen(onBack: () -> Unit, onOpenPage: (String) -> Unit) {
    val viewModel = appViewModel(key = MEMORY_VM_KEY) { createMemoryViewModel(it) }
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val embedding by viewModel.embedding.collectAsStateWithLifecycle()
    val isDirty by viewModel.isDirty.collectAsStateWithLifecycle()
    val lists by viewModel.lists.collectAsStateWithLifecycle()
    val metadata by viewModel.metadata.collectAsStateWithLifecycle()
    var busy by remember { mutableStateOf(false) }
    var showMap by rememberSaveable { mutableStateOf(false) }
    var editingFromMap by remember { mutableStateOf<MemoryDraft?>(null) }

    val importLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null && !busy) {
            busy = true
            scope.launch {
                runCatching {
                    val bytes = withContext(Dispatchers.IO) {
                        context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: ByteArray(0)
                    }
                    val imported = MemoryBackup.parseZipOrJson(bytes)
                    imported.forEach { item ->
                        runCatching { container.memories.save(item.tier, item.title, item.content) }
                    }
                    imported.size
                }.onSuccess { count ->
                    Toast.makeText(context, context.getString(R.string.memory_import_done, count), Toast.LENGTH_SHORT).show()
                }.onFailure { err ->
                    Toast.makeText(context, err.message ?: context.getString(R.string.memory_backup_failed), Toast.LENGTH_LONG).show()
                }
                busy = false
            }
        }
    }

    val exportMemories: () -> Unit = {
        if (!busy) {
            busy = true
            scope.launch {
                runCatching {
                    val all = lists.instant + lists.longTerm
                    val bytes = withContext(Dispatchers.Default) { MemoryBackup.buildZipBytes(all) }
                    val tmp = withContext(Dispatchers.IO) {
                        File(context.cacheDir, "invokerkx3-memories.zip").apply { writeBytes(bytes) }
                    }
                    try {
                        container.attachments.exportToDownloads(ViewableFile(tmp, "invokerkx3-memories.zip", "application/zip"))
                    } finally {
                        tmp.delete()
                    }
                }.onSuccess { savedPath ->
                    Toast.makeText(context, context.getString(R.string.memory_export_done, savedPath), Toast.LENGTH_LONG).show()
                }.onFailure { err ->
                    Toast.makeText(context, err.message ?: context.getString(R.string.memory_backup_failed), Toast.LENGTH_LONG).show()
                }
                busy = false
            }
        }
    }

    val syncUpload: () -> Unit = {
        if (!busy) {
            busy = true
            scope.launch {
                runCatching {
                    val cloud = container.settings.current().cloud
                    require(cloud.isConnected) { context.getString(R.string.memory_sync_not_connected) }
                    val payloadJson = MemoryBackup.encodeJson(lists.instant + lists.longTerm)
                    val ciphertext = MemoryBackup.encryptSnapshot(payloadJson, cloud.accessToken)
                    val checksum = MemoryBackup.sha256Hex(payloadJson)
                    val updatedAt = container.gateway.uploadSyncSnapshot(
                        cloud.baseUrl,
                        cloud.accessToken,
                        CloudSyncSnapshot(ciphertext, checksum, version = 1),
                    )
                    container.settings.updateCloud { it.copy(lastSyncAt = updatedAt) }
                }.onSuccess {
                    Toast.makeText(context, context.getString(R.string.memory_sync_upload_done), Toast.LENGTH_SHORT).show()
                }.onFailure { err ->
                    Toast.makeText(context, err.message ?: context.getString(R.string.memory_backup_failed), Toast.LENGTH_LONG).show()
                }
                busy = false
            }
        }
    }

    val syncRestore: () -> Unit = {
        if (!busy) {
            busy = true
            scope.launch {
                runCatching {
                    val cloud = container.settings.current().cloud
                    require(cloud.isConnected) { context.getString(R.string.memory_sync_not_connected) }
                    val snapshot = container.gateway.downloadSyncSnapshot(cloud.baseUrl, cloud.accessToken)
                        ?: return@runCatching 0
                    val plain = MemoryBackup.decryptSnapshot(snapshot.ciphertext, cloud.accessToken)
                    val items = MemoryBackup.decodeJson(plain)
                    items.forEach { item ->
                        runCatching { container.memories.save(item.tier, item.title, item.content) }
                    }
                    items.size
                }.onSuccess { count ->
                    Toast.makeText(context, context.getString(R.string.memory_import_done, count), Toast.LENGTH_SHORT).show()
                }.onFailure { err ->
                    Toast.makeText(context, err.message ?: context.getString(R.string.memory_backup_failed), Toast.LENGTH_LONG).show()
                }
                busy = false
            }
        }
    }

    val save = embedding?.let { current ->
        SaveAction(isDirty, canSave = current.embeddingKind == EmbeddingKind.OFF || current.embeddingsReady) { viewModel.save(onBack) }
    }

    SettingsScaffold(
        title = stringResource(R.string.settings_memory),
        onBack = onBack,
        save = save?.takeIf { it.isDirty },
    ) { padding ->
        val current = embedding ?: return@SettingsScaffold
        val colors = MaterialTheme.colorScheme
        Column(modifier = Modifier.fillMaxSize().padding(top = padding.calculateTopPadding())) {
            // View mode switcher: List | Memory Map
            Kx3GlassSurface(
                shape = CircleShape,
                chrome = true,
                color = colors.surfaceContainer,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(4.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    listOf(false to R.string.memory_view_list, true to R.string.memory_view_map).forEach { (isMap, labelRes) ->
                        val selected = showMap == isMap
                        Surface(
                            onClick = { showMap = isMap },
                            shape = CircleShape,
                            color = if (selected) colors.primaryContainer else Color.Transparent,
                            border = if (selected) BorderStroke(1.dp, colors.primary.copy(alpha = 0.4f)) else null,
                            modifier = Modifier.weight(1f),
                        ) {
                            Row(
                                modifier = Modifier.padding(vertical = 8.dp),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                if (isMap) {
                                    Icon(
                                        MaterialSymbols.Rounded.Account_tree,
                                        contentDescription = null,
                                        tint = if (selected) colors.onPrimaryContainer else colors.onSurfaceVariant,
                                        modifier = Modifier.padding(end = 5.dp),
                                    )
                                }
                                Text(
                                    text = stringResource(labelRes),
                                    style = MaterialTheme.typography.labelLarge,
                                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                    color = if (selected) colors.onPrimaryContainer else colors.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }

            if (showMap) {
                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    MemoryMapView(
                        memories = lists.instant + lists.longTerm,
                        metadata = metadata,
                        onEdit = { editingFromMap = it },
                    )
                }
            } else {
                Column(
                    modifier = Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 4.dp),
                    verticalArrangement = Arrangement.spacedBy(ListItemDefaults.SegmentedGap),
                ) {
                    MemoryPage.entries.forEachIndexed { index, entry ->
                        val count = when (entry) {
                            MemoryPage.INSTANT -> lists.instant.size.toString()
                            MemoryPage.LONG_TERM -> lists.longTerm.size.toString()
                            MemoryPage.SEARCH -> null
                        }
                        SegmentedListItem(
                            onClick = { onOpenPage(entry.name) },
                            shapes = ListItemDefaults.segmentedShapes(index, MemoryPage.entries.size),
                            colors = groupedListColors(),
                            leadingContent = { ShapeBadge(entry.icon) },
                            supportingContent = if (entry == MemoryPage.SEARCH) {
                                { Text(stringResource(current.embeddingKind.label)) }
                            } else {
                                null
                            },
                            trailingContent = {
                                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                                    count?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                                    Icon(MaterialSymbols.Rounded.Chevron_right, contentDescription = null)
                                }
                            },
                        ) { Text(stringResource(entry.title), style = MaterialTheme.typography.titleMediumEmphasized) }
                    }

                    SectionHeader(stringResource(R.string.memory_backup_section))
                    CardGroup {
                        card { shape ->
                            SettingCard(
                                icon = MaterialSymbols.Rounded.Download,
                                title = stringResource(R.string.memory_export_title),
                                summary = stringResource(R.string.memory_export_summary),
                                shape = shape,
                                onClick = exportMemories,
                            )
                        }
                        card { shape ->
                            SettingCard(
                                icon = MaterialSymbols.Rounded.Upload_file,
                                title = stringResource(R.string.memory_import_title),
                                summary = stringResource(R.string.memory_import_summary),
                                shape = shape,
                                onClick = { importLauncher.launch(arrayOf("application/zip", "application/json", "*/*")) },
                            )
                        }
                        card { shape ->
                            SettingCard(
                                icon = MaterialSymbols.Rounded.Public,
                                title = stringResource(R.string.memory_sync_upload_title),
                                summary = stringResource(R.string.memory_sync_upload_summary),
                                shape = shape,
                                onClick = syncUpload,
                            )
                        }
                        card { shape ->
                            SettingCard(
                                icon = MaterialSymbols.Rounded.Public,
                                title = stringResource(R.string.memory_sync_restore_title),
                                summary = stringResource(R.string.memory_sync_restore_summary),
                                shape = shape,
                                onClick = syncRestore,
                            )
                        }
                    }
                }
            }
        }
    }

    editingFromMap?.let { draft ->
        MemoryEditorDialog(
            initial = draft,
            onSubmit = viewModel::submit,
            onDelete = draft.id?.let { id -> { viewModel.delete(id); editingFromMap = null } },
            onDismiss = { editingFromMap = null },
        )
    }
}

@Composable
fun MemoryPageScreen(page: String, owner: ViewModelStoreOwner, onBack: () -> Unit, onDone: () -> Unit) {
    val memoryPage = remember(page) { MemoryPage.valueOf(page) }
    val viewModel = parentViewModel(owner, MEMORY_VM_KEY) { createMemoryViewModel(it) }
    val embedding by viewModel.embedding.collectAsStateWithLifecycle()
    val isDirty by viewModel.isDirty.collectAsStateWithLifecycle()
    val probe by viewModel.probe.collectAsStateWithLifecycle()
    val models by viewModel.models.collectAsStateWithLifecycle()
    val lists by viewModel.lists.collectAsStateWithLifecycle()
    val metadata by viewModel.metadata.collectAsStateWithLifecycle()
    var editing by remember { mutableStateOf<MemoryDraft?>(null) }
    var pickingModel by rememberSaveable { mutableStateOf(false) }

    val save = embedding?.let { current ->
        SaveAction(isDirty, canSave = current.embeddingKind == EmbeddingKind.OFF || current.embeddingsReady) { viewModel.save(onDone) }
    }

    SettingsScaffold(
        title = stringResource(memoryPage.title),
        onBack = onBack,
        save = save.takeIf { memoryPage == MemoryPage.SEARCH },
        guardLeave = false,
    ) { padding ->
        val current = embedding ?: return@SettingsScaffold
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = settingsPagePadding(padding),
            verticalArrangement = Arrangement.spacedBy(ListItemDefaults.SegmentedGap),
        ) {
            when (memoryPage) {
                MemoryPage.INSTANT -> memorySection(
                    tier = MemoryTier.INSTANT,
                    hint = { stringResource(R.string.memory_instant_hint, lists.instant.size, MemoryStore.MAX_INSTANT) },
                    memories = lists.instant,
                    metadata = metadata,
                    onOpen = { editing = it },
                )
                MemoryPage.LONG_TERM -> memorySection(
                    tier = MemoryTier.LONG_TERM,
                    hint = { stringResource(R.string.memory_long_term_hint) },
                    memories = lists.longTerm,
                    metadata = metadata,
                    onOpen = { editing = it },
                )
                MemoryPage.SEARCH -> {
                    item { SectionCaption(stringResource(R.string.memory_search_hint)) }
                    item {
                        CardGroup {
                            embeddingCards(
                                settings = current,
                                probe = probe,
                                onKind = viewModel::selectKind,
                                onEdit = viewModel::edit,
                                onPickModel = { pickingModel = true },
                                onProbe = viewModel::probeEmbeddings,
                            )
                        }
                    }
                }
            }
        }
        if (pickingModel) {
            LaunchedEffect(Unit) { viewModel.loadModels() }
            EmbeddingModelSheet(
                selectedId = current.model,
                models = models,
                onPick = { id -> viewModel.edit { it.copy(embeddingModel = id) } },
                onRefresh = { viewModel.loadModels(force = true) },
                onDismiss = { pickingModel = false },
            )
        }
    }

    editing?.let { draft ->
        MemoryEditorDialog(
            initial = draft,
            onSubmit = viewModel::submit,
            onDelete = draft.id?.let { id -> { viewModel.delete(id); editing = null } },
            onDismiss = { editing = null },
        )
    }
}

private val EmbeddingKind.label: Int
    get() = when (this) {
        EmbeddingKind.OFF -> R.string.memory_kind_off
        EmbeddingKind.GEMINI -> R.string.memory_kind_gemini
        EmbeddingKind.OPENAI -> R.string.memory_kind_openai
    }

