package com.kendoxion.kx3ag.feature.main

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.CompositionLocalProvider
import com.kendoxion.kx3ag.feature.home.ChatFilter
import com.kendoxion.kx3ag.feature.home.FolderEditorSheet
import com.kendoxion.kx3ag.feature.home.HomeViewModel
import kotlinx.coroutines.flow.MutableSharedFlow
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.kendoxion.kx3ag.data.files.LibraryRoot
import com.kendoxion.kx3ag.data.settings.EngineMode
import com.kendoxion.kx3ag.data.settings.ProfileProgress
import com.kendoxion.kx3ag.feature.files.FilesScreen
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.feature.home.HeroesScreen
import com.kendoxion.kx3ag.feature.home.HomeScreen
import com.kendoxion.kx3ag.feature.settings.SettingsDestinations
import com.kendoxion.kx3ag.feature.settings.SettingsScreen
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.components.bottomEdgeFade
import com.kendoxion.kx3ag.ui.navigation.LaunchTarget
import com.kendoxion.kx3ag.ui.haptics.rememberHaptics
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.sign

@Composable
fun MainScreen(
    request: LaunchTarget?,
    onRequestHandled: () -> Unit,
    onOpenChat: (chatId: String?) -> Unit,
    onOpenMessage: (chatId: String, messageId: String) -> Unit,
    onOpenFolder: (LibraryRoot) -> Unit,
    onOpenMedia: () -> Unit,
    onOpenCollection: (ChatFilter) -> Unit,
    settingsDestinations: SettingsDestinations,
) {
    val container = (LocalContext.current.applicationContext as App).container
    val hasProvider by remember(container) { container.settings.settings.map { it.providers.isNotEmpty() } }
        .collectAsStateWithLifecycle(initialValue = true)
    val drawerProfile by remember(container) { container.settings.settings.map { it.profile to it.cloud.effectiveMode } }
        .collectAsStateWithLifecycle(initialValue = ProfileProgress() to EngineMode.GRANDMASTER)
    val pager = rememberPagerState { MainTab.entries.size }
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val tab = MainTab.entries[pager.targetPage]
    val open = { target: MainTab -> scope.launch { pager.animateScrollToPage(target.ordinal) } }
    val home = appViewModel { HomeViewModel(it.chats, it.settings, it.conversations) }
    val homeState by home.state.collectAsStateWithLifecycle()
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    var creatingFolder by remember { mutableStateOf(false) }
    val reselects = remember { MutableSharedFlow<MainTab>(extraBufferCapacity = 1) }
    val openFromDrawer = { filter: ChatFilter ->
        scope.launch { drawerState.close() }
        onOpenCollection(filter)
    }
    val updatePrompt = appViewModel { UpdatePromptViewModel(it.updates, it.settings) }
    val updateOffer by updatePrompt.offer.collectAsStateWithLifecycle()
    var expanded by rememberSaveable { mutableStateOf(true) }
    val thresholdPx = with(LocalDensity.current) { COLLAPSE_DISTANCE.toPx() }
    val collapseOnScroll = remember(thresholdPx) { CollapseOnScroll(thresholdPx) { expanded = it } }

    LaunchedEffect(request) {
        when (request ?: return@LaunchedEffect) {
            LaunchTarget.NEW_CHAT -> if (hasProvider) onOpenChat(null) else open(MainTab.SETTINGS)
            LaunchTarget.FILES -> open(MainTab.FILES)
            LaunchTarget.SETTINGS -> open(MainTab.SETTINGS)
        }
        onRequestHandled()
    }

    LaunchedEffect(pager) {
        snapshotFlow { pager.settledPage }.drop(1).collect {
            haptics.tick()
            expanded = true
        }
    }

    BackHandler(enabled = tab != MainTab.CHATS) { open(MainTab.CHATS) }

    updateOffer?.let { UpdatePromptDialog(it, updatePrompt::dismiss) }

    CompositionLocalProvider(LocalTabReselects provides reselects) {
        ModalNavigationDrawer(
            drawerState = drawerState,
            gesturesEnabled = drawerState.isOpen,
            drawerContent = {
                ChatsDrawer(
                    drawerState = drawerState,
                    folders = homeState.folders,
                    profile = drawerProfile.first,
                    engineMode = drawerProfile.second,
                    onFolder = { openFromDrawer(ChatFilter.Folder(it.id)) },
                    onNewFolder = {
                        scope.launch { drawerState.close() }
                        creatingFolder = true
                    },
                    onArchive = { openFromDrawer(ChatFilter.Archive) },
                    onTrash = { openFromDrawer(ChatFilter.Trash) },
                    onOpenWorkspace = { root ->
                        scope.launch { drawerState.close() }
                        onOpenFolder(root)
                    },
                )
            },
        ) {
            Box(Modifier.fillMaxSize().nestedScroll(collapseOnScroll)) {
                HorizontalPager(state = pager, key = { MainTab.entries[it] }, modifier = Modifier.fillMaxSize().bottomEdgeFade()) { page ->
                    when (MainTab.entries[page]) {
                        MainTab.CHATS -> HomeScreen(
                            onOpenChat = onOpenChat,
                            onOpenMessage = onOpenMessage,
                            onOpenSettings = { open(MainTab.SETTINGS) },
                            onOpenDrawer = { scope.launch { drawerState.open() } },
                            onOpenStudio = { open(MainTab.FILES) },
                        )
                        MainTab.FILES -> FilesScreen(
                            onOpenFolder = onOpenFolder,
                            onOpenMedia = onOpenMedia,
                            onAskAiInChat = { prompt ->
                                container.chats.saveDraft(null, prompt, emptyList())
                                if (hasProvider) onOpenChat(null) else open(MainTab.SETTINGS)
                            },
                        )
                        MainTab.HEROES -> HeroesScreen()
                        MainTab.SETTINGS -> SettingsScreen(destinations = settingsDestinations)
                    }
                }
                MainNavBar(
                    selected = tab,
                    expanded = expanded,
                    onSelect = { target -> if (target == tab) reselects.tryEmit(target) else open(target) },
                    onNewChat = {
                        haptics.tap()
                        if (hasProvider) onOpenChat(null) else open(MainTab.SETTINGS)
                    },
                    modifier = Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(horizontal = 16.dp, vertical = 14.dp),
                )
            }
        }
    }

    if (creatingFolder) {
        FolderEditorSheet(
            folder = null,
            onSave = { name, look -> home.createFolder(name, look); creatingFolder = false },
            onDismiss = { creatingFolder = false },
        )
    }
}

private class CollapseOnScroll(
    private val thresholdPx: Float,
    private val onExpandedChange: (Boolean) -> Unit,
) : NestedScrollConnection {
    private var travelled = 0f

    override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
        val delta = consumed.y
        if (delta == 0f) return Offset.Zero
        if (delta.sign != travelled.sign) travelled = 0f
        travelled += delta
        if (abs(travelled) >= thresholdPx) {
            onExpandedChange(travelled > 0f)
            travelled = 0f
        }
        return Offset.Zero
    }
}

private val COLLAPSE_DISTANCE = 48.dp
