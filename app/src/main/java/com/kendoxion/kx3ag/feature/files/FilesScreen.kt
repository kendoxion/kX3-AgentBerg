package com.kendoxion.kx3ag.feature.files

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.annotation.StringRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MediumFlexibleTopAppBar
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedListItem
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Arrow_back
import com.composables.icons.materialsymbols.rounded.Auto_fix_high
import com.composables.icons.materialsymbols.rounded.Chevron_right
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Code
import com.composables.icons.materialsymbols.rounded.Delete
import com.composables.icons.materialsymbols.rounded.Description
import com.composables.icons.materialsymbols.rounded.Folder
import com.composables.icons.materialsymbols.rounded.Play_arrow
import com.composables.icons.materialsymbols.rounded.Refresh
import com.composables.icons.materialsymbols.rounded.Select_all
import com.composables.icons.materialsymbols.rounded.Share
import com.composables.icons.materialsymbols.rounded.Smart_toy
import com.composables.icons.materialsymbols.rounded.Terminal
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.attachments.ByteSize
import com.kendoxion.kx3ag.data.changes.ChangeDirection
import com.kendoxion.kx3ag.data.changes.FileChange
import com.kendoxion.kx3ag.data.files.LibraryRoot
import com.kendoxion.kx3ag.data.files.ViewableFile
import com.kendoxion.kx3ag.tools.SecretRedactor
import com.kendoxion.kx3ag.data.settings.InterfaceSettings
import com.kendoxion.kx3ag.feature.chat.FileCard
import com.kendoxion.kx3ag.feature.chat.lightbox.LightboxHost
import com.kendoxion.kx3ag.feature.chat.lightbox.LocalLightbox
import com.kendoxion.kx3ag.feature.chat.lightbox.rememberFileOpener
import com.kendoxion.kx3ag.feature.main.MainNavBarClearance
import com.kendoxion.kx3ag.feature.main.MainTab
import com.kendoxion.kx3ag.feature.main.ScrollToTopOnReselect
import com.kendoxion.kx3ag.ui.components.SectionHeader
import com.kendoxion.kx3ag.ui.components.ShapeBadge
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.components.groupedListColors
import com.kendoxion.kx3ag.ui.files.shareFiles
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics
import com.kendoxion.kx3ag.ui.theme.Kx3AmbientCanvas
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

private enum class StudioTab(@StringRes val labelRes: Int) {
    WORKSPACE(R.string.studio_tab_workspace),
    DIFFS(R.string.studio_tab_diffs),
    TERMINAL(R.string.studio_tab_terminal),
    MEDIA(R.string.studio_tab_media),
}

private enum class TerminalEngine { SHELL, PYTHON }

private data class TerminalEntry(
    val id: Long,
    val engine: TerminalEngine,
    val command: String,
    val output: String,
    val exitCode: Int?,
    val failed: Boolean,
)

@Composable
fun FilesScreen(
    onOpenFolder: (LibraryRoot) -> Unit,
    onOpenMedia: () -> Unit,
    onAskAiInChat: (String) -> Unit = {},
) {
    val viewModel = appViewModel(key = "files-media") { MediaViewModel(it.library) }
    val media by viewModel.media.collectAsStateWithLifecycle()
    val selection by viewModel.selection.collectAsStateWithLifecycle()
    val selecting = selection.isNotEmpty()
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val uiSettings by remember(container) { container.settings.settings.map { it.ui } }
        .collectAsStateWithLifecycle(initialValue = InterfaceSettings())

    var activeTab by rememberSaveable { mutableStateOf(StudioTab.WORKSPACE) }
    var confirmingDelete by remember { mutableStateOf(false) }
    var openEditorTabs by remember { mutableStateOf<List<OpenEditorTab>>(emptyList()) }
    var activeEditorPath by remember { mutableStateOf<String?>(null) }

    val topBarScroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    LifecycleResumeEffect(viewModel) {
        viewModel.refresh()
        onPauseOrDispose { }
    }
    MediaErrorToasts(viewModel)
    BackHandler(enabled = selecting, onBack = viewModel::clearSelection)

    val openTextFile: (File) -> Unit = { file ->
        val existing = openEditorTabs.firstOrNull { it.file.path == file.path }
        if (existing != null) {
            activeEditorPath = existing.file.path
        } else {
            scope.launch {
                val loaded = withContext(Dispatchers.IO) {
                    runCatching {
                        if (file.length() > MAX_EDITOR_BYTES) null else file.readText()
                    }.getOrNull()
                }
                if (loaded != null) {
                    openEditorTabs = openEditorTabs + OpenEditorTab(file, loaded, loaded)
                    activeEditorPath = file.path
                } else {
                    Toast.makeText(context, R.string.studio_editor_too_large, Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    LightboxHost {
        Box(Modifier.fillMaxSize()) {
            Kx3AmbientCanvas(
                modifier = Modifier.fillMaxSize(),
                enabled = uiSettings.canvasBackdropEnabled,
                seed = uiSettings.canvasSeed,
            ) {
                Scaffold(
                    modifier = Modifier.nestedScroll(topBarScroll.nestedScrollConnection),
                    containerColor = Color.Transparent,
                    topBar = {
                        MediumFlexibleTopAppBar(
                            colors = TopAppBarDefaults.topAppBarColors(
                                containerColor = Color.Transparent,
                                scrolledContainerColor = MaterialTheme.colorScheme.surfaceContainerLow.copy(alpha = 0.92f),
                            ),
                            title = {
                                Text(
                                    if (selecting) pluralStringResource(R.plurals.home_selected, selection.size, selection.size)
                                    else stringResource(R.string.nav_studio),
                                )
                            },
                            navigationIcon = {
                                if (selecting) BarAction(MaterialSymbols.Rounded.Close, R.string.home_selection_close, viewModel::clearSelection)
                            },
                            actions = {
                                if (selecting) {
                                    BarAction(MaterialSymbols.Rounded.Select_all, R.string.home_select_all, viewModel::selectAll)
                                    BarAction(MaterialSymbols.Rounded.Share, R.string.files_share) { context.shareFiles(viewModel.selectedFiles) }
                                    BarAction(MaterialSymbols.Rounded.Delete, R.string.files_delete) { confirmingDelete = true }
                                } else if (openEditorTabs.isNotEmpty() && activeEditorPath == null) {
                                    Surface(
                                        onClick = { activeEditorPath = openEditorTabs.last().file.path },
                                        shape = CircleShape,
                                        color = MaterialTheme.colorScheme.primaryContainer,
                                        modifier = Modifier.padding(end = 10.dp),
                                    ) {
                                        Row(
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                        ) {
                                            Icon(
                                                MaterialSymbols.Rounded.Code,
                                                contentDescription = null,
                                                tint = MaterialTheme.colorScheme.onPrimaryContainer,
                                                modifier = Modifier.size(15.dp),
                                            )
                                            Text(
                                                text = "${openEditorTabs.size}",
                                                style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalMonoFont, fontWeight = FontWeight.Bold),
                                                color = MaterialTheme.colorScheme.onPrimaryContainer,
                                            )
                                        }
                                    }
                                }
                            },
                            scrollBehavior = topBarScroll,
                        )
                    },
                ) { padding ->
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(top = padding.calculateTopPadding()),
                    ) {
                        StudioSegmentedSwitcher(
                            selected = activeTab,
                            onSelect = { chosen ->
                                haptics.tick()
                                activeTab = chosen
                            },
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                        )

                        when (activeTab) {
                            StudioTab.WORKSPACE -> StudioWorkspaceTab(
                                onOpenFolder = onOpenFolder,
                                onOpenCodeFile = openTextFile,
                                modifier = Modifier.weight(1f),
                            )
                            StudioTab.DIFFS -> StudioDiffsTab(
                                modifier = Modifier.weight(1f),
                            )
                            StudioTab.TERMINAL -> StudioTerminalTab(
                                onAskAiToFix = onAskAiInChat,
                                modifier = Modifier.weight(1f),
                            )
                            StudioTab.MEDIA -> StudioMediaTab(
                                media = media,
                                selection = selection,
                                onToggle = viewModel::toggle,
                                onOpenMedia = onOpenMedia,
                                onOpenFolder = onOpenFolder,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }
            }

            if (activeEditorPath != null && openEditorTabs.isNotEmpty()) {
                StudioCodeEditorOverlay(
                    tabs = openEditorTabs,
                    activePath = activeEditorPath,
                    onSelectTab = { activeEditorPath = it },
                    onCloseTab = { path ->
                        val next = openEditorTabs.filterNot { it.file.path == path }
                        openEditorTabs = next
                        activeEditorPath = if (activeEditorPath == path) next.lastOrNull()?.file?.path else activeEditorPath
                    },
                    onUpdateContent = { path, updated ->
                        openEditorTabs = openEditorTabs.map { if (it.file.path == path) it.copy(content = updated) else it }
                    },
                    onMarkSaved = { path, saved ->
                        openEditorTabs = openEditorTabs.map { if (it.file.path == path) it.copy(content = saved, originalContent = saved) else it }
                    },
                    onCloseAll = { activeEditorPath = null },
                )
            }
        }
    }

    if (confirmingDelete) {
        MediaDeleteDialog(
            count = selection.size,
            onConfirm = { viewModel.deleteSelected(); confirmingDelete = false },
            onDismiss = { confirmingDelete = false },
        )
    }
}

@Composable
private fun StudioSegmentedSwitcher(
    selected: StudioTab,
    onSelect: (StudioTab) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
    ) {
        StudioTab.entries.forEachIndexed { index, tab ->
            val checked = tab == selected
            ToggleButton(
                checked = checked,
                onCheckedChange = { if (!checked) onSelect(tab) },
                modifier = Modifier.weight(1f),
                shapes = when (index) {
                    0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                    StudioTab.entries.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                    else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                },
                colors = ToggleButtonDefaults.toggleButtonColors(
                    containerColor = scheme.surfaceContainerLow,
                    contentColor = scheme.onSurfaceVariant,
                    checkedContainerColor = scheme.primaryContainer,
                    checkedContentColor = scheme.onPrimaryContainer,
                ),
                contentPadding = PaddingValues(horizontal = 4.dp, vertical = 9.dp),
            ) {
                Text(
                    text = stringResource(tab.labelRes),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = if (checked) FontWeight.Bold else FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun StudioWorkspaceTab(
    onOpenFolder: (LibraryRoot) -> Unit,
    onOpenCodeFile: (File) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val workspaceRoot = container.shellAccess.workspace
    val openInApp = rememberFileOpener()
    var currentDir by remember { mutableStateOf(workspaceRoot) }
    var refreshTick by remember { mutableStateOf(0) }
    var files by remember { mutableStateOf<List<File>>(emptyList()) }
    var gitStatuses by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    val listState = rememberLazyListState()
    ScrollToTopOnReselect(MainTab.FILES, listState)

    LaunchedEffect(currentDir, refreshTick) {
        withContext(Dispatchers.IO) {
            currentDir.mkdirs()
            val listed = currentDir.listFiles().orEmpty()
                .sortedWith(compareByDescending<File> { it.isDirectory }.thenBy { it.name.lowercase() })
            val gitMap = probeGitStatuses(workspaceRoot)
            files = listed
            gitStatuses = gitMap
        }
    }

    val relativePath = remember(currentDir, workspaceRoot) {
        currentDir.relativeToOrNull(workspaceRoot)?.path?.ifBlank { "/" } ?: currentDir.name
    }
    val canGoUp = currentDir.canonicalPath != workspaceRoot.canonicalPath

    LazyColumn(
        state = listState,
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = MainNavBarClearance),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        item(key = "roots-row") {
            Row(
                modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                QuickRootChip(
                    icon = MaterialSymbols.Rounded.Smart_toy,
                    label = stringResource(R.string.files_root_agent),
                    onClick = { onOpenFolder(LibraryRoot.AGENT) },
                    modifier = Modifier.weight(1f),
                )
                QuickRootChip(
                    icon = MaterialSymbols.Rounded.Folder,
                    label = stringResource(R.string.files_root_mine),
                    onClick = { onOpenFolder(LibraryRoot.MINE) },
                    modifier = Modifier.weight(1f),
                )
            }
        }

        item(key = "path-bar") {
            Kx3GlassSurface(
                shape = RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surfaceContainerLow,
                modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (canGoUp) {
                        IconButton(
                            onClick = { currentDir.parentFile?.let { currentDir = it } },
                            modifier = Modifier.size(30.dp),
                        ) {
                            Icon(MaterialSymbols.Rounded.Arrow_back, contentDescription = stringResource(R.string.common_back), modifier = Modifier.size(18.dp))
                        }
                    } else {
                        Icon(MaterialSymbols.Rounded.Code, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                    }
                    Text(
                        text = "workspace/$relativePath".replace("//", "/"),
                        style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalMonoFont),
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    IconButton(onClick = { refreshTick++ }, modifier = Modifier.size(30.dp)) {
                        Icon(MaterialSymbols.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(17.dp))
                    }
                }
            }
        }

        if (files.isEmpty()) {
            item(key = "ws-empty") {
                Text(
                    text = stringResource(R.string.studio_workspace_empty),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(16.dp),
                )
            }
        } else {
            itemsIndexed(files, key = { _, file -> file.path }) { index, file ->
                val rel = file.relativeToOrNull(workspaceRoot)?.path?.replace('\\', '/').orEmpty()
                val gitMark = gitStatuses[rel]
                val top = if (index == 0) 20.dp else 6.dp
                val bottom = if (index == files.lastIndex) 20.dp else 6.dp
                val shape = RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom)
                val editable = !file.isDirectory && CodeSyntaxHighlighter.isEditableTextFile(file.name)
                Kx3GlassSurface(
                    onClick = {
                        when {
                            file.isDirectory -> currentDir = file
                            editable -> onOpenCodeFile(file)
                            else -> openInApp(ViewableFile(file, file.name, "*/*"))
                        }
                    },
                    shape = shape,
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Icon(
                            imageVector = when {
                                file.isDirectory -> MaterialSymbols.Rounded.Folder
                                editable -> MaterialSymbols.Rounded.Code
                                else -> MaterialSymbols.Rounded.Description
                            },
                            contentDescription = null,
                            tint = when {
                                file.isDirectory -> MaterialTheme.colorScheme.primary
                                editable -> MaterialTheme.colorScheme.secondary
                                else -> MaterialTheme.colorScheme.onSurfaceVariant
                            },
                            modifier = Modifier.size(20.dp),
                        )
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                            Text(
                                text = file.name,
                                style = MaterialTheme.typography.bodyMedium.copy(
                                    fontFamily = if (editable) TacticalMonoFont else MaterialTheme.typography.bodyMedium.fontFamily,
                                    fontWeight = FontWeight.Medium,
                                ),
                                color = MaterialTheme.colorScheme.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = if (file.isDirectory) stringResource(R.string.studio_dir_label) else ByteSize.format(file.length()),
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        if (gitMark != null) {
                            GitStatusDot(gitMark)
                        }
                        if (file.isDirectory) {
                            Icon(MaterialSymbols.Rounded.Chevron_right, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun GitStatusDot(status: String) {
    val statusColors = LocalStatusColors.current
    val scheme = MaterialTheme.colorScheme
    val (label, color) = when {
        status.contains('?') -> "?" to scheme.tertiary
        status.contains('A') -> "A" to statusColors.success
        status.contains('D') -> "D" to scheme.error
        else -> "M" to statusColors.warning
    }
    Text(
        text = label,
        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont, fontWeight = FontWeight.Bold, fontSize = 10.sp),
        color = color,
        modifier = Modifier
            .clip(CircleShape)
            .background(color.copy(alpha = 0.16f))
            .padding(horizontal = 7.dp, vertical = 2.dp),
    )
}

@Composable
private fun QuickRootChip(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Kx3GlassSurface(
        onClick = onClick,
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = modifier,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
            Text(label, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun StudioDiffsTab(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val revisions by remember(container) { container.fileHistory.observeRecent(80) }
        .collectAsStateWithLifecycle(initialValue = emptyList())
    val changes by produceState<List<FileChange>>(emptyList(), revisions) {
        value = container.fileHistory.recentChanges(revisions)
    }

    if (changes.isEmpty()) {
        Box(modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
            Text(
                text = stringResource(R.string.studio_diffs_empty),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        return
    }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = MainNavBarClearance),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        items(changes, key = { "${it.path}:${it.firstId}:${it.lastId}" }) { change ->
            FileCard(
                change = change,
                loadDiff = container.fileHistory::diff,
                onToggle = {
                    scope.launch {
                        val direction = if (change.rolledBack) ChangeDirection.REDO else ChangeDirection.UNDO
                        val fileScope = container.settings.current().tools.access.files
                        val plans = container.changeRollback.plan(listOf(change), direction, fileScope)
                        container.changeRollback.apply(plans, emptySet(), direction, fileScope)
                    }
                },
            )
        }
    }
}

@Composable
private fun StudioTerminalTab(
    onAskAiToFix: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val scheme = MaterialTheme.colorScheme
    val statusColors = LocalStatusColors.current
    var engine by rememberSaveable { mutableStateOf(TerminalEngine.SHELL) }
    var command by rememberSaveable { mutableStateOf("") }
    var running by remember { mutableStateOf(false) }
    var entries by remember { mutableStateOf<List<TerminalEntry>>(emptyList()) }
    var history by remember { mutableStateOf(listOf("ls -la", "pwd", "git status -s", "python3 --version")) }

    val executeCommand: (String) -> Unit = { raw ->
        val trimmed = raw.trim()
        if (trimmed.isNotEmpty() && !running) {
            running = true
            command = ""
            history = (listOf(trimmed) + history.filterNot { it == trimmed }).take(10)
            scope.launch {
                val redact = container.settings.current().network.secretRedactionEnabled
                val entry = when (engine) {
                    TerminalEngine.SHELL -> {
                        val mode = container.settings.current().tools.access.shell
                        val shell = container.shellAccess.shell(mode)
                        val res = runCatching { shell.run(trimmed, 30_000L) }
                        res.fold(
                            onSuccess = { out ->
                                val combined = listOf(out.stdout, out.stderr).filter { it.isNotBlank() }.joinToString("\n")
                                TerminalEntry(
                                    id = System.nanoTime(),
                                    engine = TerminalEngine.SHELL,
                                    command = trimmed,
                                    output = SecretRedactor.redact(stripAnsi(combined), redact).ifBlank { "(no output)" },
                                    exitCode = out.exitCode,
                                    failed = out.timedOut || (out.exitCode != null && out.exitCode != 0),
                                )
                            },
                            onFailure = { err ->
                                TerminalEntry(
                                    id = System.nanoTime(),
                                    engine = TerminalEngine.SHELL,
                                    command = trimmed,
                                    output = SecretRedactor.redact(err.message ?: "Command failed", redact),
                                    exitCode = 1,
                                    failed = true,
                                )
                            },
                        )
                    }
                    TerminalEngine.PYTHON -> {
                        val res = runCatching {
                            container.python.run(trimmed, container.shellAccess.workspace, 30L)
                        }
                        res.fold(
                            onSuccess = { out ->
                                TerminalEntry(
                                    id = System.nanoTime(),
                                    engine = TerminalEngine.PYTHON,
                                    command = trimmed,
                                    output = SecretRedactor.redact(stripAnsi(out.output), redact).ifBlank { "(no output)" },
                                    exitCode = if (out.failed || out.timedOut) 1 else 0,
                                    failed = out.failed || out.timedOut,
                                )
                            },
                            onFailure = { err ->
                                TerminalEntry(
                                    id = System.nanoTime(),
                                    engine = TerminalEngine.PYTHON,
                                    command = trimmed,
                                    output = SecretRedactor.redact(err.message ?: "Python error", redact),
                                    exitCode = 1,
                                    failed = true,
                                )
                            },
                        )
                    }
                }
                entries = listOf(entry) + entries
                running = false
            }
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp)
            .padding(bottom = MainNavBarClearance),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // Engine Switcher (Shell | Python 3.13) + Clear
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            TerminalEnginePill(
                label = "Shell",
                selected = engine == TerminalEngine.SHELL,
                onClick = { engine = TerminalEngine.SHELL },
            )
            TerminalEnginePill(
                label = "Python 3.13",
                selected = engine == TerminalEngine.PYTHON,
                onClick = { engine = TerminalEngine.PYTHON },
            )
            Spacer(Modifier.weight(1f))
            if (entries.isNotEmpty()) {
                TextButton(onClick = { entries = emptyList() }) {
                    Text(stringResource(R.string.studio_terminal_clear))
                }
            }
        }

        // Command Input Row
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            OutlinedTextField(
                value = command,
                onValueChange = { command = it },
                singleLine = engine == TerminalEngine.SHELL,
                maxLines = 3,
                placeholder = {
                    Text(
                        if (engine == TerminalEngine.SHELL) "$ ls -la" else "print(2 + 2)",
                        fontFamily = TacticalMonoFont,
                    )
                },
                textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = TacticalMonoFont),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = { executeCommand(command) }),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.weight(1f),
            )
            Surface(
                onClick = { executeCommand(command) },
                enabled = command.isNotBlank() && !running,
                shape = CircleShape,
                color = if (command.isNotBlank() && !running) scheme.primary else scheme.surfaceContainerHigh,
                contentColor = if (command.isNotBlank() && !running) scheme.onPrimary else scheme.onSurfaceVariant,
                modifier = Modifier.size(48.dp),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    if (running) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                    } else {
                        Icon(MaterialSymbols.Rounded.Play_arrow, contentDescription = stringResource(R.string.studio_terminal_run))
                    }
                }
            }
        }

        // Command History Pills
        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            history.forEach { preset ->
                Surface(
                    onClick = { command = preset },
                    shape = CircleShape,
                    color = scheme.surfaceContainerLow,
                    border = BorderStroke(1.dp, scheme.outlineVariant.copy(alpha = 0.55f)),
                ) {
                    Text(
                        text = preset,
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                    )
                }
            }
        }

        // Output Feed
        LazyColumn(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            contentPadding = PaddingValues(bottom = 12.dp),
        ) {
            if (entries.isEmpty()) {
                item(key = "term-empty") {
                    Kx3GlassSurface(
                        shape = RoundedCornerShape(18.dp),
                        color = scheme.surfaceContainerLow,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(16.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Icon(MaterialSymbols.Rounded.Terminal, contentDescription = null, tint = scheme.primary)
                            Text(
                                text = stringResource(R.string.studio_terminal_hint),
                                style = MaterialTheme.typography.bodySmall,
                                color = scheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
            items(entries, key = { it.id }) { entry ->
                val accent = if (entry.failed) scheme.error else statusColors.success
                Kx3GlassSurface(
                    shape = RoundedCornerShape(16.dp),
                    color = scheme.surfaceContainerLowest,
                    accentBorder = accent.copy(alpha = 0.45f),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                text = if (entry.engine == TerminalEngine.SHELL) "$ ${entry.command}" else "py> ${entry.command}",
                                style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalMonoFont, fontWeight = FontWeight.Bold),
                                color = scheme.onSurface,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            entry.exitCode?.let { code ->
                                Text(
                                    text = "EXIT $code",
                                    style = MaterialTheme.typography.labelSmall.copy(
                                        fontFamily = TacticalMonoFont,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 10.sp,
                                    ),
                                    color = accent,
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .background(accent.copy(alpha = 0.16f))
                                        .padding(horizontal = 7.dp, vertical = 2.dp),
                                )
                            }
                        }
                        Text(
                            text = entry.output,
                            style = MaterialTheme.typography.bodySmall.copy(fontFamily = TacticalMonoFont, fontSize = 11.5.sp),
                            color = if (entry.failed) scheme.error else scheme.onSurfaceVariant,
                        )
                        if (entry.failed) {
                            Surface(
                                onClick = {
                                    val prompt = "Fix this ${if (entry.engine == TerminalEngine.PYTHON) "Python" else "shell"} error:\n\nCommand:\n```\n${entry.command}\n```\n\nOutput:\n```\n${entry.output.take(1500)}\n```"
                                    onAskAiToFix(prompt)
                                },
                                shape = CircleShape,
                                color = scheme.primaryContainer,
                                contentColor = scheme.onPrimaryContainer,
                                modifier = Modifier.align(Alignment.End),
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                                    modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                                ) {
                                    Icon(MaterialSymbols.Rounded.Auto_fix_high, contentDescription = null, modifier = Modifier.size(14.dp))
                                    Text(
                                        text = stringResource(R.string.studio_terminal_ask_ai_fix),
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.Bold,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TerminalEnginePill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val bg by animateColorAsState(if (selected) scheme.primaryContainer else scheme.surfaceContainerLow, label = "term-eng-bg")
    val fg by animateColorAsState(if (selected) scheme.onPrimaryContainer else scheme.onSurfaceVariant, label = "term-eng-fg")
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = bg,
        contentColor = fg,
        border = BorderStroke(1.dp, if (selected) scheme.primary.copy(alpha = 0.55f) else scheme.outlineVariant.copy(alpha = 0.55f)),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium.copy(fontFamily = TacticalMonoFont, fontWeight = FontWeight.SemiBold),
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
        )
    }
}

@Composable
private fun StudioMediaTab(
    media: List<ViewableFile>?,
    selection: Set<String>,
    onToggle: (ViewableFile) -> Unit,
    onOpenMedia: () -> Unit,
    onOpenFolder: (LibraryRoot) -> Unit,
    modifier: Modifier = Modifier,
) {
    val listState = rememberLazyListState()
    ScrollToTopOnReselect(MainTab.FILES, listState)
    LazyColumn(
        state = listState,
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = MainNavBarClearance),
        verticalArrangement = Arrangement.spacedBy(ListItemDefaults.SegmentedGap),
    ) {
        item(key = "media-header") {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                SectionHeader(stringResource(R.string.files_media), Modifier.weight(1f), topPadding = 6.dp)
                if (!media.isNullOrEmpty()) TextButton(onClick = onOpenMedia) { Text(stringResource(R.string.files_media_all)) }
            }
        }
        item(key = "media-strip") { MediaStrip(media, selection, onToggle) }
        item(key = "folders-header") { SectionHeader(stringResource(R.string.files_folders)) }
        item(key = "mine") {
            RootRow(MaterialSymbols.Rounded.Folder, R.string.files_root_mine, R.string.files_root_mine_summary, index = 0) { onOpenFolder(LibraryRoot.MINE) }
        }
        item(key = "agent") {
            RootRow(MaterialSymbols.Rounded.Smart_toy, R.string.files_root_agent, R.string.files_root_agent_summary, index = 1) { onOpenFolder(LibraryRoot.AGENT) }
        }
    }
}

@Composable
private fun MediaStrip(media: List<ViewableFile>?, selection: Set<String>, onToggle: (ViewableFile) -> Unit) {
    val lightbox = LocalLightbox.current
    val recent = media.orEmpty().take(STRIP_SIZE)
    if (media != null && recent.isEmpty()) {
        Text(
            stringResource(R.string.files_media_empty),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
        )
        return
    }
    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        itemsIndexed(recent, key = { _, image -> image.file.path }) { index, image ->
            MediaTile(
                image = image,
                selected = image.file.path in selection,
                selecting = selection.isNotEmpty(),
                onClick = { if (selection.isEmpty()) lightbox?.show(media.orEmpty(), index) else onToggle(image) },
                onLongClick = { onToggle(image) },
                modifier = Modifier.size(THUMB_SIZE),
            )
        }
    }
}

@Composable
private fun RootRow(icon: ImageVector, title: Int, summary: Int, index: Int, onClick: () -> Unit) {
    SegmentedListItem(
        onClick = onClick,
        shapes = ListItemDefaults.segmentedShapes(index = index, count = ROOT_COUNT),
        colors = groupedListColors(),
        leadingContent = { ShapeBadge(icon) },
        supportingContent = { Text(stringResource(summary)) },
    ) { Text(stringResource(title), style = MaterialTheme.typography.titleMediumEmphasized) }
}

private fun probeGitStatuses(workspaceRoot: File): Map<String, String> {
    if (!File(workspaceRoot, ".git").exists()) return emptyMap()
    return runCatching {
        val process = ProcessBuilder("git", "status", "--porcelain")
            .directory(workspaceRoot)
            .redirectErrorStream(true)
            .start()
        val text = process.inputStream.bufferedReader().readText()
        process.waitFor()
        text.lineSequence()
            .filter { it.length >= 4 }
            .associate { line ->
                val status = line.substring(0, 2).trim()
                val path = line.substring(3).trim().removeSurrounding("\"")
                path to status
            }
    }.getOrDefault(emptyMap())
}

internal fun stripAnsi(text: String): String = ANSI_REGEX.replace(text, "")

private val ANSI_REGEX = Regex("""\u001B\[[;?\d]*[ -/]*[@-~]""")
private const val MAX_EDITOR_BYTES = 512 * 1024L
private const val STRIP_SIZE = 15
private const val ROOT_COUNT = 2
private val THUMB_SIZE = 96.dp
