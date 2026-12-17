package com.kendoxion.kx3ag.feature.home

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.StringRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import com.composables.icons.materialsymbols.rounded.Arrow_drop_down
import com.composables.icons.materialsymbols.rounded.Bolt
import com.composables.icons.materialsymbols.rounded.Chevron_right
import com.composables.icons.materialsymbols.rounded.Close
import com.composables.icons.materialsymbols.rounded.Code
import com.composables.icons.materialsymbols.rounded.Download
import com.composables.icons.materialsymbols.rounded.Edit
import com.composables.icons.materialsymbols.rounded.Folder_open
import com.composables.icons.materialsymbols.rounded.Forum
import com.composables.icons.materialsymbols.rounded.Hub
import com.composables.icons.materialsymbols.rounded.Key
import com.composables.icons.materialsymbols.rounded.Menu
import com.composables.icons.materialsymbols.rounded.Select_all
import com.composables.icons.materialsymbols.rounded.Share
import com.composables.icons.materialsymbols.rounded.Terminal
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.data.settings.EngineMode
import com.kendoxion.kx3ag.data.settings.EngineModeSwitcher
import com.kendoxion.kx3ag.data.settings.InterfaceSettings
import com.kendoxion.kx3ag.data.settings.ModeSwitchResult
import com.kendoxion.kx3ag.feature.chat.ModelDisplayName
import com.kendoxion.kx3ag.feature.main.MainNavBarClearance
import com.kendoxion.kx3ag.feature.models.ModelPickerSheet
import com.kendoxion.kx3ag.llm.models.ModelFamily
import com.kendoxion.kx3ag.llm.models.ModelHeuristics
import com.kendoxion.kx3ag.ui.avatar.AgentLook
import com.kendoxion.kx3ag.ui.components.BackButton
import com.kendoxion.kx3ag.ui.components.VendorGlyph
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.files.shareFiles
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics
import com.kendoxion.kx3ag.ui.theme.Kx3AmbientCanvas
import com.kendoxion.kx3ag.ui.theme.Kx3GlassSurface
import com.kendoxion.kx3ag.ui.theme.LocalStatusColors
import com.kendoxion.kx3ag.ui.theme.TacticalMonoFont
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

private enum class HomeStudioMode { CHAT, CODE }

@Composable
fun HomeScreen(
    onOpenChat: (chatId: String?) -> Unit,
    onOpenMessage: (chatId: String, messageId: String) -> Unit,
    onOpenSettings: () -> Unit,
    collection: ChatFilter? = null,
    onBack: () -> Unit = {},
    onOpenDrawer: () -> Unit = {},
    onOpenStudio: () -> Unit = {},
) {
    val viewModel = appViewModel { HomeViewModel(it.chats, it.settings, it.conversations, collection ?: ChatFilter.All) }
    val state by viewModel.state.collectAsStateWithLifecycle()
    var pickingModel by remember { mutableStateOf(false) }
    var pickingEngineMode by remember { mutableStateOf(false) }
    var studioMode by rememberSaveable { mutableStateOf(HomeStudioMode.CHAT) }
    val topBarScroll = TopAppBarDefaults.pinnedScrollBehavior()
    var dialog by remember { mutableStateOf<HomeDialog?>(null) }
    val snackbar = remember { SnackbarHostState() }
    val resources = LocalResources.current
    val context = LocalContext.current
    val container = (context.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val homeMeta by remember(container) {
        container.settings.settings.map { Triple(it.cloud, it.ui, it.activeSelection?.let { sel -> sel to it.provider(sel.providerId)?.name }) }
    }.collectAsStateWithLifecycle(initialValue = null)
    val cloud = homeMeta?.first
    val uiSettings = homeMeta?.second ?: InterfaceSettings()
    val activeSelection = homeMeta?.third?.first ?: state.defaultSelection
    val activeProviderName = homeMeta?.third?.second
    val showBackendStatus = uiSettings.showBackendStatus
    val activeEngineMode = cloud?.effectiveMode ?: EngineMode.GRANDMASTER
    val connectedBaseUrl = cloud?.takeIf { it.isConnected }?.normalizedBaseUrl
    val isCloudConnected = connectedBaseUrl != null
    var backendOnline by remember { mutableStateOf<Boolean?>(null) }
    var projects by remember { mutableStateOf<List<String>>(emptyList()) }

    LaunchedEffect(connectedBaseUrl, showBackendStatus) {
        if (!showBackendStatus || connectedBaseUrl == null) {
            backendOnline = null
        } else {
            backendOnline = runCatching { container.gateway.pingHealth(connectedBaseUrl) != null }.getOrDefault(false)
        }
    }
    LaunchedEffect(studioMode) {
        if (studioMode == HomeStudioMode.CODE) {
            projects = withContext(Dispatchers.IO) {
                val root = File(container.shellAccess.workspace, "projects")
                root.listFiles()?.filter { it.isDirectory }?.sortedByDescending { it.lastModified() }?.take(6)?.map { it.name }.orEmpty()
            }
        }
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

    Kx3AmbientCanvas(
        modifier = Modifier.fillMaxSize(),
        enabled = uiSettings.canvasBackdropEnabled,
        seed = uiSettings.canvasSeed,
    ) {
        Scaffold(
            modifier = Modifier.nestedScroll(topBarScroll.nestedScrollConnection),
            containerColor = Color.Transparent,
            topBar = {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = Color.Transparent,
                        scrolledContainerColor = MaterialTheme.colorScheme.surfaceContainerLow.copy(alpha = 0.92f),
                    ),
                    title = {
                        when {
                            state.isSelecting -> Text(
                                pluralStringResource(R.plurals.home_selected, state.selection.size, state.selection.size),
                                maxLines = 1,
                            )
                            collection != null -> {
                                val title = when (collection) {
                                    is ChatFilter.Folder -> state.folders.firstOrNull { it.id == collection.id }?.name.orEmpty()
                                    ChatFilter.Archive -> stringResource(R.string.home_archive)
                                    ChatFilter.Trash -> stringResource(R.string.home_trash)
                                    ChatFilter.All -> stringResource(R.string.home_title)
                                }
                                Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            else -> TacticalModeSegmentPill(
                                mode = studioMode,
                                onSelect = { chosen ->
                                    haptics.tick()
                                    studioMode = chosen
                                },
                            )
                        }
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
                    !state.hasProvider -> Box(
                        Modifier
                            .fillMaxSize()
                            .padding(top = padding.calculateTopPadding(), bottom = padding.calculateBottomPadding() + MainNavBarClearance),
                    ) {
                        SetupPrompt(onOpenSettings)
                    }
                    !state.hasChats -> Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(
                                start = 16.dp,
                                end = 16.dp,
                                top = padding.calculateTopPadding() + 6.dp,
                                bottom = padding.calculateBottomPadding() + MainNavBarClearance,
                            ),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        if (collection == null) {
                            ActiveModelTelemetryStrip(
                                modelId = activeSelection?.modelId,
                                providerName = activeProviderName,
                                onClick = { pickingModel = true },
                            )
                            if (studioMode == HomeStudioMode.CODE) {
                                CodeStudioQuickCard(
                                    projects = projects,
                                    onNewCodeChat = { onOpenChat(null) },
                                    onOpenStudio = onOpenStudio,
                                )
                            }
                        }
                        Box(Modifier.weight(1f).fillMaxWidth()) {
                            EmptyChats()
                        }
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
                                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    ActiveModelTelemetryStrip(
                                        modelId = activeSelection?.modelId,
                                        providerName = activeProviderName,
                                        onClick = { pickingModel = true },
                                    )
                                    if (studioMode == HomeStudioMode.CODE) {
                                        CodeStudioQuickCard(
                                            projects = projects,
                                            onNewCodeChat = { onOpenChat(null) },
                                            onOpenStudio = onOpenStudio,
                                        )
                                    }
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

/**
 * Dual-segment mode pill (`Chat` | `Code`) in the Home Tactical Studio Header with spring-sliding indicator.
 */
@Composable
private fun TacticalModeSegmentPill(
    mode: HomeStudioMode,
    onSelect: (HomeStudioMode) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val segmentWidth = 74.dp
    val indicatorX by animateDpAsState(
        targetValue = if (mode == HomeStudioMode.CHAT) 0.dp else segmentWidth,
        animationSpec = MaterialTheme.motionScheme.fastSpatialSpec(),
        label = "home-mode-pill-x",
    )

    Kx3GlassSurface(
        shape = CircleShape,
        color = scheme.surfaceContainerLow,
        chrome = true,
        modifier = modifier.height(38.dp),
    ) {
        Box(
            modifier = Modifier.padding(3.dp),
            contentAlignment = Alignment.CenterStart,
        ) {
            Box(
                modifier = Modifier
                    .offset(x = indicatorX)
                    .size(width = segmentWidth, height = 32.dp)
                    .clip(CircleShape)
                    .background(scheme.primaryContainer)
                    .border(1.dp, scheme.primary.copy(alpha = 0.45f), CircleShape),
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                ModeSegmentButton(
                    icon = MaterialSymbols.Rounded.Forum,
                    label = stringResource(R.string.home_mode_chat),
                    selected = mode == HomeStudioMode.CHAT,
                    onClick = { onSelect(HomeStudioMode.CHAT) },
                    modifier = Modifier.size(width = segmentWidth, height = 32.dp),
                )
                ModeSegmentButton(
                    icon = MaterialSymbols.Rounded.Code,
                    label = stringResource(R.string.home_mode_code),
                    selected = mode == HomeStudioMode.CODE,
                    onClick = { onSelect(HomeStudioMode.CODE) },
                    modifier = Modifier.size(width = segmentWidth, height = 32.dp),
                )
            }
        }
    }
}

@Composable
private fun ModeSegmentButton(
    icon: ImageVector,
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val tint by animateColorAsState(
        targetValue = if (selected) scheme.onPrimaryContainer else scheme.onSurfaceVariant,
        label = "mode-seg-tint",
    )
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
        modifier = modifier
            .clip(CircleShape)
            .clickable(role = Role.Tab, onClick = onClick)
            .padding(horizontal = 6.dp),
    ) {
        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(14.dp))
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            color = tint,
            maxLines = 1,
        )
    }
}

@Composable
private fun ActiveModelTelemetryStrip(
    modelId: String?,
    providerName: String?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val family = modelId?.let(ModelFamily::detect)
    val shortName = modelId?.let(ModelDisplayName::short) ?: stringResource(R.string.chat_change_model)
    val ctxBadge = modelId?.let { id ->
        when (ModelHeuristics.canonicalContextLength(id)) {
            1_048_576 -> "1M"
            200_000 -> "200K"
            128_000 -> "128K"
            else -> null
        }
    }

    Kx3GlassSurface(
        onClick = onClick,
        shape = RoundedCornerShape(18.dp),
        color = scheme.surfaceContainerLow,
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 13.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(28.dp)
                    .clip(CircleShape)
                    .background(scheme.primaryContainer.copy(alpha = 0.72f)),
            ) {
                VendorGlyph(family = family, size = 16.dp, tint = scheme.onPrimaryContainer)
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(
                    text = shortName,
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (!providerName.isNullOrBlank()) {
                    Text(
                        text = providerName,
                        style = MaterialTheme.typography.labelSmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (ctxBadge != null) {
                Text(
                    text = ctxBadge,
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontFamily = TacticalMonoFont,
                        fontWeight = FontWeight.Bold,
                    ),
                    color = scheme.primary,
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(scheme.primary.copy(alpha = 0.14f))
                        .padding(horizontal = 8.dp, vertical = 3.dp),
                )
            }
            Icon(
                imageVector = MaterialSymbols.Rounded.Arrow_drop_down,
                contentDescription = stringResource(R.string.chat_change_model),
                tint = scheme.onSurfaceVariant,
                modifier = Modifier.size(20.dp),
            )
        }
    }
}

@Composable
private fun CodeStudioQuickCard(
    projects: List<String>,
    onNewCodeChat: () -> Unit,
    onOpenStudio: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Kx3GlassSurface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.surfaceContainer,
        accentBorder = scheme.primary.copy(alpha = 0.35f),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Icon(MaterialSymbols.Rounded.Terminal, contentDescription = null, tint = scheme.primary, modifier = Modifier.size(18.dp))
                Text(
                    text = stringResource(R.string.home_code_studio_title),
                    style = MaterialTheme.typography.titleSmallEmphasized,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f),
                )
                Surface(
                    onClick = onOpenStudio,
                    shape = CircleShape,
                    color = scheme.surfaceContainerHigh,
                    border = BorderStroke(1.dp, scheme.outlineVariant.copy(alpha = 0.6f)),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                    ) {
                        Icon(MaterialSymbols.Rounded.Folder_open, contentDescription = null, tint = scheme.primary, modifier = Modifier.size(14.dp))
                        Text(
                            text = stringResource(R.string.nav_studio),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }
            Text(
                text = stringResource(R.string.home_code_studio_subtitle),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
            )
            if (projects.isNotEmpty()) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                ) {
                    projects.forEach { project ->
                        Surface(
                            onClick = onOpenStudio,
                            shape = RoundedCornerShape(10.dp),
                            color = scheme.surfaceContainerLow,
                            border = BorderStroke(1.dp, scheme.outlineVariant.copy(alpha = 0.55f)),
                        ) {
                            Text(
                                text = project,
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = TacticalMonoFont),
                                color = scheme.onSurface,
                                maxLines = 1,
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
                            )
                        }
                    }
                }
            }
            Surface(
                onClick = onNewCodeChat,
                shape = CircleShape,
                color = scheme.primaryContainer,
                contentColor = scheme.onPrimaryContainer,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(MaterialSymbols.Rounded.Code, contentDescription = null, modifier = Modifier.size(17.dp))
                        Text(
                            text = stringResource(R.string.home_code_new_session),
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                    Icon(MaterialSymbols.Rounded.Chevron_right, contentDescription = null, modifier = Modifier.size(18.dp))
                }
            }
        }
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
    val scheme = MaterialTheme.colorScheme
    val statusColors = LocalStatusColors.current
    val containerColor = when (mode) {
        EngineMode.GOD_MODE -> scheme.tertiaryContainer
        EngineMode.HYBRID -> scheme.secondaryContainer
        EngineMode.GRANDMASTER -> scheme.primaryContainer
    }
    val contentColor = when (mode) {
        EngineMode.GOD_MODE -> scheme.onTertiaryContainer
        EngineMode.HYBRID -> scheme.onSecondaryContainer
        EngineMode.GRANDMASTER -> scheme.onPrimaryContainer
    }
    val borderColor = when (mode) {
        EngineMode.GOD_MODE -> scheme.tertiary.copy(alpha = 0.55f)
        EngineMode.HYBRID -> scheme.secondary.copy(alpha = 0.55f)
        EngineMode.GRANDMASTER -> scheme.primary.copy(alpha = 0.55f)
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

    val pulseAlpha = if (showStatusDot && isOnline == true) {
        val transition = rememberInfiniteTransition(label = "gateway-pulse")
        val anim by transition.animateFloat(
            initialValue = 0.35f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(1300, easing = LinearEasing), RepeatMode.Reverse),
            label = "dot-alpha",
        )
        anim
    } else {
        1f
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
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
        ) {
            if (showStatusDot) {
                val dotColor = when (isOnline) {
                    true -> statusColors.success
                    false -> scheme.error
                    null -> statusColors.warning
                }
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier.size(10.dp),
                ) {
                    if (isOnline == true) {
                        Box(
                            modifier = Modifier
                                .size(10.dp)
                                .graphicsLayer { alpha = (1f - pulseAlpha) * 0.55f }
                                .clip(CircleShape)
                                .background(dotColor),
                        )
                    }
                    Box(
                        modifier = Modifier
                            .size(6.5.dp)
                            .graphicsLayer { alpha = pulseAlpha }
                            .clip(CircleShape)
                            .background(dotColor),
                    )
                }
            }
            Icon(
                imageVector = icon,
                contentDescription = null,
                modifier = Modifier.size(14.dp),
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
