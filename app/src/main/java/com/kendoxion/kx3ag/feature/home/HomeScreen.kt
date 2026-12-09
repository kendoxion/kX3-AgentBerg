package com.kendoxion.kx3ag.feature.home

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.TextButton
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import com.composables.icons.materialsymbols.rounded.Download
import com.composables.icons.materialsymbols.rounded.Edit
import com.composables.icons.materialsymbols.rounded.Share
import java.io.File
import kotlinx.coroutines.flow.collectLatest
import androidx.compose.ui.unit.dp
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Bolt
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Hub
import com.composables.icons.materialsymbols.rounded.Key
import com.composables.icons.materialsymbols.rounded.Menu
import com.composables.icons.materialsymbols.rounded.Select_all
import androidx.compose.foundation.BorderStroke
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.EngineMode
import com.kendoxion.kx3ag.data.settings.EngineModeSwitcher
import com.kendoxion.kx3ag.data.settings.InterfaceSettings
import com.kendoxion.kx3ag.data.settings.ModeSwitchResult
import com.kendoxion.kx3ag.data.settings.ProfileProgress
import com.kendoxion.kx3ag.feature.main.MainNavBarClearance
import com.kendoxion.kx3ag.feature.models.ModelPickerSheet
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import com.kendoxion.kx3ag.ui.avatar.AgentLook
import com.kendoxion.kx3ag.ui.components.BackButton
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.files.shareFiles

@Composable
fun HomeScreen(
    onOpenChat: (chatId: String?) -> Unit,
    onOpenMessage: (chatId: String, messageId: String) -> Unit,
    onOpenSettings: () -> Unit,
    collection: ChatFilter? = null,
    onBack: () -> Unit = {},
    onOpenDrawer: () -> Unit = {},
) {
    val viewModel = appViewModel { HomeViewModel(it.chats, it.settings, it.conversations, collection ?: ChatFilter.All) }
    val state by viewModel.state.collectAsStateWithLifecycle()
    var pickingModel by remember { mutableStateOf(false) }
    var pickingEngineMode by remember { mutableStateOf(false) }
    val topBarScroll = TopAppBarDefaults.pinnedScrollBehavior()
    var dialog by remember { mutableStateOf<HomeDialog?>(null) }
    val snackbar = remember { SnackbarHostState() }
    val resources = LocalResources.current
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val homeMeta by remember(container) {
        container.settings.settings.map { Triple(it.cloud, it.ui, it.profile) }
    }.collectAsStateWithLifecycle(initialValue = null)
    val cloud = homeMeta?.first
    val uiSettings = homeMeta?.second ?: InterfaceSettings()
    val profileLevel = remember(homeMeta?.third) { (homeMeta?.third ?: ProfileProgress()).status().level }
    val showBackendStatus = uiSettings.showBackendStatus
    val activeEngineMode = cloud?.effectiveMode ?: EngineMode.GRANDMASTER
    val connectedBaseUrl = cloud?.takeIf { it.isConnected }?.normalizedBaseUrl
    val isCloudConnected = connectedBaseUrl != null
    var backendOnline by remember { mutableStateOf<Boolean?>(null) }
    LaunchedEffect(connectedBaseUrl, showBackendStatus) {
        if (!showBackendStatus || connectedBaseUrl == null) {
            backendOnline = null
        } else {
            backendOnline = runCatching { container.gateway.pingHealth(connectedBaseUrl) != null }.getOrDefault(false)
        }
    }
    val lobbyStage: (@Composable () -> Unit)? = if (collection == null && uiSettings.showLobbyHero) {
        {
            HeroLobbyStage(
                agents = state.agents,
                ui = uiSettings,
                profileLevel = profileLevel,
                onSelectLobbyAgent = { id ->
                    scope.launch { container.settings.updateInterface { it.copy(lobbyAgentId = id) } }
                },
                onActivateAgent = { id ->
                    viewModel.selectDefaultAgent(id)
                },
                onUpdateScale = { scale ->
                    scope.launch { container.settings.updateInterface { it.copy(lobbyHeroScale = scale) } }
                },
                onUpdateBackground = { path ->
                    scope.launch { container.settings.updateInterface { it.copy(lobbyBackgroundPath = path) } }
                },
                onToggleShowLobby = { shown ->
                    scope.launch { container.settings.updateInterface { it.copy(showLobbyHero = shown) } }
                },
                onUpdateInventorySlot = { agentId, slotIdx, value ->
                    scope.launch {
                        container.settings.updateAgents { cur ->
                            val target = cur.find(agentId) ?: return@updateAgents cur
                            cur.upsert(target.withInventorySlot(slotIdx, value))
                        }
                    }
                },
                onToggleTalent = { agentId, tier, choice ->
                    scope.launch {
                        container.settings.updateAgents { cur ->
                            val target = cur.find(agentId) ?: return@updateAgents cur
                            cur.upsert(target.withTalentChoice(tier, choice))
                        }
                    }
                },
                onToggleLevel30All = { agentId, enabled ->
                    scope.launch {
                        container.settings.updateAgents { cur ->
                            val target = cur.find(agentId) ?: return@updateAgents cur
                            cur.upsert(target.copy(level30AllTalents = enabled))
                        }
                    }
                },
                onMorphlingShift = { agentId, agility ->
                    scope.launch {
                        container.settings.updateAgents { cur ->
                            val target = cur.find(agentId) ?: return@updateAgents cur
                            cur.upsert(target.withMorphlingAgility(agility))
                        }
                    }
                },
            )
        }
    } else {
        null
    }
    val importPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) viewModel.import { context.contentResolver.openInputStream(uri) }
    }

    BackHandler(enabled = state.isSelecting, onBack = viewModel::clearSelection)
    LaunchedEffect(viewModel) {
        viewModel.notices.collectLatest { notice ->
            val count = notice.chatIds.size
            val message = when (notice) {
                is HomeNotice.Trashed -> resources.getQuantityString(R.plurals.home_notice_trashed, count, count)
                is HomeNotice.Archived -> resources.getQuantityString(R.plurals.home_notice_archived, count, count)
                is HomeNotice.Imported -> resources.getQuantityString(R.plurals.home_notice_imported, count, count)
                HomeNotice.TransferFailed -> resources.getString(R.string.home_transfer_failed)
            }
            val undo = resources.getString(R.string.home_undo).takeUnless { notice == HomeNotice.TransferFailed }
            val result = snackbar.showSnackbar(message, actionLabel = undo, duration = SnackbarDuration.Short)
            if (result == SnackbarResult.ActionPerformed) viewModel.undo(notice)
        }
    }

    Scaffold(
        modifier = Modifier.nestedScroll(topBarScroll.nestedScrollConnection),
        topBar = {
            TopAppBar(
                title = {
                    val title = when {
                        state.isSelecting -> pluralStringResource(R.plurals.home_selected, state.selection.size, state.selection.size)
                        collection is ChatFilter.Folder -> state.folders.firstOrNull { it.id == collection.id }?.name.orEmpty()
                        collection == ChatFilter.Archive -> stringResource(R.string.home_archive)
                        collection == ChatFilter.Trash -> stringResource(R.string.home_trash)
                        else -> stringResource(R.string.home_title)
                    }
                    Text(title, maxLines = 1)
                },
                navigationIcon = {
                    when {
                        state.isSelecting -> BarAction(MaterialSymbols.Rounded.Close, R.string.home_selection_close, viewModel::clearSelection)
                        collection != null -> BackButton(onBack)
                        else -> BarAction(MaterialSymbols.Rounded.Menu, R.string.home_menu, onOpenDrawer)
                    }
                },
                actions = {
                    if (state.isSelecting) {
                        BarAction(MaterialSymbols.Rounded.Select_all, R.string.home_select_all, viewModel::selectAll)
                        state.selection.singleOrNull()?.takeIf { state.filter != ChatFilter.Trash }?.let { only ->
                            BarAction(MaterialSymbols.Rounded.Edit, R.string.home_rename) { dialog = HomeDialog.RenameChat(only) }
                        }
                        if (state.filter != ChatFilter.Trash) {
                            BarAction(MaterialSymbols.Rounded.Share, R.string.home_export) {
                                viewModel.export(state.selection, File(context.cacheDir, "exports"), context::shareArchive)
                            }
                        }
                        selectionActions(state.filter).forEach { action ->
                            BarAction(action.icon, action.label) { dialog = viewModel.perform(action, state.selection) }
                        }
                    } else if (state.filter == ChatFilter.Trash) {
                        TextButton(onClick = { dialog = HomeDialog.EmptyTrash }, enabled = state.visibleIds.isNotEmpty(), modifier = Modifier.padding(end = 8.dp)) {
                            Text(stringResource(R.string.home_empty_trash))
                        }
                    } else if (collection == null) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(2.dp),
                            modifier = Modifier.padding(end = 6.dp),
                        ) {
                            EngineModePill(
                                mode = activeEngineMode,
                                showStatusDot = showBackendStatus && isCloudConnected,
                                isOnline = backendOnline,
                                onClick = { pickingEngineMode = true },
                            )
                            BarAction(MaterialSymbols.Rounded.Download, R.string.home_import) { importPicker.launch(arrayOf("*/*")) }
                            if (state.hasProvider) DefaultAgentButton(
                                look = AgentLook.of(state.agents.active),
                                onClick = { pickingModel = true },
                            )
                        }
                    }
                },
                scrollBehavior = topBarScroll,
            )
        },
        snackbarHost = { SnackbarHost(snackbar, Modifier.padding(bottom = SNACKBAR_LIFT)) },
    ) { padding ->
        Box(Modifier.fillMaxSize()) {
            when {
                !state.isLoaded -> Unit
                !state.hasProvider -> Column(
                    Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(
                            top = padding.calculateTopPadding(),
                            bottom = padding.calculateBottomPadding() + MainNavBarClearance,
                            start = 16.dp,
                            end = 16.dp,
                        ),
                ) {
                    lobbyStage?.invoke()
                    SetupPrompt(onOpenSettings, compact = lobbyStage != null)
                }
                !state.hasChats -> Column(
                    Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(
                            top = padding.calculateTopPadding(),
                            bottom = padding.calculateBottomPadding() + MainNavBarClearance,
                            start = 16.dp,
                            end = 16.dp,
                        ),
                ) {
                    lobbyStage?.invoke()
                    EmptyChats(compact = lobbyStage != null)
                }
                else -> ChatList(
                    groups = state.groups,
                    activity = state.activity,
                    agents = state.agents,
                    selection = state.selection,
                    swipes = RowSwipes(
                        right = RowAction.resolve(state.swipeRight, state.filter, isRight = true),
                        left = RowAction.resolve(state.swipeLeft, state.filter, isRight = false),
                    ),
                    emptyText = state.filter.emptyText,
                    contentPadding = padding,
                    onClick = { id ->
                        when {
                            state.isSelecting -> viewModel.toggleSelection(id)
                            state.filter == ChatFilter.Trash -> dialog = HomeDialog.Trashed(id)
                            else -> onOpenChat(id)
                        }
                    },
                    onLongClick = viewModel::toggleSelection,
                    onAction = { action, id -> dialog = viewModel.perform(action, setOf(id)) },
                    onSelectRange = viewModel::selectRange,
                    onRangeEnd = viewModel::endRange,
                    header = {
                        if (collection == null) {
                            Column(Modifier.fillMaxWidth()) {
                                lobbyStage?.invoke()
                                HomeFilters(
                                    onOpenChat = onOpenChat,
                                    onOpenMessage = onOpenMessage,
                                    folders = state.folders,
                                    filter = state.filter,
                                    onFilter = viewModel::setFilter,
                                    onFolderMenu = { dialog = HomeDialog.FolderMenu(it.id) },
                                )
                            }
                        }
                    },
                )
            }
        }
    }

    HomeDialogHost(dialog, state, viewModel, onChange = { dialog = it })
    if (pickingModel) {
        ModelPickerSheet(
            model = state.defaultSelection,
            agentId = state.agents.active.id,
            onSelectModel = viewModel::selectDefaultModel,
            onSelectAgent = viewModel::selectDefaultAgent,
            onDismiss = { pickingModel = false },
        )
    }
    if (pickingEngineMode) {
        EngineModeSheet(
            currentMode = activeEngineMode,
            isCloudConnected = isCloudConnected,
            onSelect = { target ->
                pickingEngineMode = false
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
                            onOpenSettings()
                        }
                    }
                }
            },
            onOpenNetworkSettings = onOpenSettings,
            onDismiss = { pickingEngineMode = false },
        )
    }
}

private fun android.content.Context.shareArchive(file: com.kendoxion.kx3ag.data.files.ViewableFile) = shareFiles(listOf(file))

@Composable
private fun EngineModePill(
    mode: EngineMode,
    showStatusDot: Boolean,
    isOnline: Boolean?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val containerColor = when (mode) {
        EngineMode.GOD_MODE -> MaterialTheme.colorScheme.tertiaryContainer
        EngineMode.HYBRID -> MaterialTheme.colorScheme.secondaryContainer
        EngineMode.GRANDMASTER -> MaterialTheme.colorScheme.primaryContainer
    }
    val contentColor = when (mode) {
        EngineMode.GOD_MODE -> MaterialTheme.colorScheme.onTertiaryContainer
        EngineMode.HYBRID -> MaterialTheme.colorScheme.onSecondaryContainer
        EngineMode.GRANDMASTER -> MaterialTheme.colorScheme.onPrimaryContainer
    }
    val borderColor = when (mode) {
        EngineMode.GOD_MODE -> MaterialTheme.colorScheme.tertiary.copy(alpha = 0.55f)
        EngineMode.HYBRID -> MaterialTheme.colorScheme.secondary.copy(alpha = 0.55f)
        EngineMode.GRANDMASTER -> MaterialTheme.colorScheme.primary.copy(alpha = 0.55f)
    }
    val icon = when (mode) {
        EngineMode.GOD_MODE -> MaterialSymbols.Rounded.Bolt
        EngineMode.HYBRID -> MaterialSymbols.Rounded.Hub
        EngineMode.GRANDMASTER -> MaterialSymbols.Rounded.Key
    }
    val labelRes = when (mode) {
        EngineMode.GOD_MODE -> R.string.engine_mode_god_short
        EngineMode.HYBRID -> R.string.engine_mode_hybrid_short
        EngineMode.GRANDMASTER -> R.string.engine_mode_grandmaster_short
    }
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = containerColor,
        contentColor = contentColor,
        border = BorderStroke(1.dp, borderColor),
        modifier = modifier,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
            modifier = Modifier.padding(horizontal = 11.dp, vertical = 7.dp),
        ) {
            if (showStatusDot) {
                val dotColor = when (isOnline) {
                    true -> Color(0xFF3CE87B)
                    false -> Color(0xFFFF6154)
                    null -> Color(0xFFF5B841)
                }
                Box(
                    modifier = Modifier
                        .size(7.dp)
                        .clip(CircleShape)
                        .background(dotColor),
                )
            }
            Icon(
                imageVector = icon,
                contentDescription = null,
                modifier = Modifier.size(15.dp),
            )
            Text(
                text = stringResource(labelRes),
                style = MaterialTheme.typography.labelMedium,
                maxLines = 1,
            )
        }
    }
}

private fun selectionActions(filter: ChatFilter): List<RowAction> = when (filter) {
    ChatFilter.Trash -> listOf(RowAction.RESTORE, RowAction.DELETE_FOREVER)
    ChatFilter.Archive -> listOf(RowAction.MOVE, RowAction.UNARCHIVE, RowAction.TRASH)
    else -> listOf(RowAction.MOVE, RowAction.ARCHIVE, RowAction.TRASH)
}

@get:StringRes
private val ChatFilter.emptyText: Int
    get() = when (this) {
        ChatFilter.Archive -> R.string.home_archive_empty
        ChatFilter.Trash -> R.string.home_trash_empty
        else -> R.string.home_group_empty
    }

private val SNACKBAR_LIFT = 88.dp

@Composable
private fun BarAction(icon: ImageVector, @StringRes label: Int, onClick: () -> Unit) {
    IconButton(onClick = onClick, shapes = IconButtonDefaults.shapes()) {
        Icon(icon, contentDescription = stringResource(label))
    }
}
