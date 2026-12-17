package com.kendoxion.kx3ag.ui.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.feature.onboarding.GlobalSetupWizardScreen
import com.kendoxion.kx3ag.feature.onboarding.OnboardingScreen
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import com.kendoxion.kx3ag.feature.chat.ChatScreen
import com.kendoxion.kx3ag.feature.main.MainScreen
import com.kendoxion.kx3ag.feature.mode.ModeScreen
import com.kendoxion.kx3ag.data.settings.VoicePurpose
import com.kendoxion.kx3ag.feature.settings.AgentEditorScreen
import com.kendoxion.kx3ag.feature.settings.VoicePageScreen
import com.kendoxion.kx3ag.feature.settings.MemoryPageScreen
import com.kendoxion.kx3ag.feature.settings.AgentPageScreen
import com.kendoxion.kx3ag.feature.settings.AssistantInvokeSettingsScreen
import com.kendoxion.kx3ag.feature.settings.AgentsScreen
import com.kendoxion.kx3ag.data.files.LibraryLocation
import com.kendoxion.kx3ag.data.files.LibraryRoot
import com.kendoxion.kx3ag.feature.files.FolderScreen
import com.kendoxion.kx3ag.feature.files.MediaScreen
import com.kendoxion.kx3ag.feature.playground.PlaygroundScreen
import com.kendoxion.kx3ag.feature.settings.AboutScreen
import com.kendoxion.kx3ag.feature.settings.AppearanceScreen
import com.kendoxion.kx3ag.feature.settings.ChatSettingsScreen
import com.kendoxion.kx3ag.feature.settings.ModelsScreen
import com.kendoxion.kx3ag.feature.settings.RemindersScreen
import com.kendoxion.kx3ag.feature.settings.DeviceAccessScreen
import com.kendoxion.kx3ag.feature.settings.PhoneUsePageScreen
import com.kendoxion.kx3ag.feature.settings.PhoneUseSettingsScreen
import com.kendoxion.kx3ag.feature.settings.MemorySettingsScreen
import com.kendoxion.kx3ag.feature.settings.SkillsScreen
import com.kendoxion.kx3ag.feature.settings.UsageScreen
import com.kendoxion.kx3ag.feature.settings.NetworkSettingsScreen
import com.kendoxion.kx3ag.feature.settings.NotificationSettingsScreen
import com.kendoxion.kx3ag.feature.settings.ProviderEditorScreen
import com.kendoxion.kx3ag.feature.settings.SettingsDestinations
import com.kendoxion.kx3ag.feature.settings.ToolSettingsScreen
import com.kendoxion.kx3ag.feature.settings.McpServerEditorScreen
import com.kendoxion.kx3ag.feature.settings.McpServersScreen
import com.kendoxion.kx3ag.feature.settings.VoiceProviderEditorScreen
import com.kendoxion.kx3ag.feature.settings.VoiceSettingsScreen
import com.kendoxion.kx3ag.ui.haptics.clickHaptics
import androidx.compose.ui.Modifier
import com.kendoxion.kx3ag.feature.home.ChatFilter
import com.kendoxion.kx3ag.feature.home.HomeScreen
import com.kendoxion.kx3ag.feature.local.LocalModelsScreen
import com.kendoxion.kx3ag.feature.multitool.AutomationsScreen
import com.kendoxion.kx3ag.feature.multitool.MultitoolHubScreen
import com.kendoxion.kx3ag.feature.multitool.SshServersScreen
import com.kendoxion.kx3ag.feature.multitool.TelegramBridgeScreen
import com.kendoxion.kx3ag.feature.multitool.WebSandboxScreen
import com.kendoxion.kx3ag.feature.terminal.InteractiveTerminalScreen
import com.kendoxion.kx3ag.feature.chat.lightbox.LocalShowInChat
import androidx.compose.runtime.CompositionLocalProvider

@Composable
fun AppNavHost(chatToOpen: String?, onChatOpened: () -> Unit, target: LaunchTarget?, onTargetHandled: () -> Unit) {
    val container = (LocalContext.current.applicationContext as App).container
    val onboarded by remember(container) { container.settings.settings.map { it.mode.onboarded }.distinctUntilChanged() }
        .collectAsStateWithLifecycle(initialValue = null)
    val start = remember(onboarded != null) { onboarded?.let { if (it) HomeRoute else GlobalSetupRoute() } }
    if (start == null) {
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface))
        return
    }
    AppNavGraph(start, chatToOpen, onChatOpened, target, onTargetHandled)
}

@Composable
private fun AppNavGraph(start: Any, chatToOpen: String?, onChatOpened: () -> Unit, target: LaunchTarget?, onTargetHandled: () -> Unit) {
    val container = (LocalContext.current.applicationContext as App).container
    val scope = rememberCoroutineScope()
    val navController = rememberNavController()
    val backMotion = rememberBackMotion(navController)
    var homeRequest by remember { mutableStateOf<LaunchTarget?>(null) }
    LaunchedEffect(chatToOpen) {
        val chatId = chatToOpen ?: return@LaunchedEffect
        navController.navigate(ChatRoute(chatId)) { popUpTo(HomeRoute) }
        onChatOpened()
    }
    LaunchedEffect(target) {
        val requested = target ?: return@LaunchedEffect
        navController.popBackStack(HomeRoute, inclusive = false)
        homeRequest = requested
        onTargetHandled()
    }
    CompositionLocalProvider(LocalShowInChat provides { origin -> navController.navigate(ChatRoute(origin.chatId, focusMessageId = origin.messageId)) }) {
    NavHost(
        navController = navController,
        startDestination = start,
        modifier = Modifier.backStage(backMotion).clickHaptics(),
        enterTransition = NavTransitions.enter,
        exitTransition = NavTransitions.exit,
        popEnterTransition = NavTransitions.popEnter,
        popExitTransition = NavTransitions.popExit,
        predictivePopEnterTransition = NavTransitions.predictivePopEnter,
        predictivePopExitTransition = NavTransitions.predictivePopExit,
    ) {
        screen<HomeRoute>(backMotion) {
            MainScreen(
                request = homeRequest,
                onRequestHandled = { homeRequest = null },
                onOpenChat = { navController.navigate(ChatRoute(it)) },
                onOpenMessage = { chatId, messageId -> navController.navigate(ChatRoute(chatId, focusMessageId = messageId)) },
                onOpenFolder = { root -> navController.navigate(FolderRoute(root.name)) },
                onOpenMedia = { navController.navigate(MediaRoute) },
                onOpenCollection = { filter ->
                    when (filter) {
                        is ChatFilter.Folder -> navController.navigate(ChatCollectionRoute(CollectionKind.FOLDER, filter.id))
                        ChatFilter.Archive -> navController.navigate(ChatCollectionRoute(CollectionKind.ARCHIVE))
                        ChatFilter.Trash -> navController.navigate(ChatCollectionRoute(CollectionKind.TRASH))
                        ChatFilter.All -> Unit
                    }
                },
                settingsDestinations = SettingsDestinations(
                    models = { navController.navigate(ModelsRoute) },
                    localModels = { navController.navigate(LocalModelsRoute) },
                    multitool = { navController.navigate(MultitoolHubRoute) },
                    setupWizard = { navController.navigate(GlobalSetupRoute(replay = true)) },
                    appearance = { navController.navigate(AppearanceRoute) },
                    chat = { navController.navigate(ChatSettingsRoute) },
                    about = { navController.navigate(AboutRoute) },
                    agent = { navController.navigate(AgentsRoute) },
                    memory = { navController.navigate(MemorySettingsRoute) },
                    network = { navController.navigate(NetworkSettingsRoute) },
                    tools = { navController.navigate(ToolSettingsRoute) },
                    reminders = { navController.navigate(RemindersRoute) },
                    voice = { navController.navigate(VoiceSettingsRoute) },
                    access = { navController.navigate(DeviceAccessRoute) },
                    notifications = { navController.navigate(NotificationSettingsRoute) },
                    assistantInvoke = { navController.navigate(AssistantInvokeRoute) },
                    phoneUse = { navController.navigate(PhoneUseRoute) },
                    mcp = { navController.navigate(McpServersRoute) },
                    skills = { navController.navigate(SkillsRoute) },
                    usage = { navController.navigate(UsageRoute) },
                    mode = { navController.navigate(ModeRoute) },
                    editAgent = { navController.navigate(AgentEditorRoute(it)) },
                ),
            )
        }
        screen<ChatCollectionRoute>(backMotion) { entry ->
            val route = entry.toRoute<ChatCollectionRoute>()
            HomeScreen(
                onOpenChat = { navController.navigate(ChatRoute(it)) },
                onOpenMessage = { chatId, messageId -> navController.navigate(ChatRoute(chatId, focusMessageId = messageId)) },
                onOpenSettings = navController::popBackStack,
                collection = when (route.kind) {
                    CollectionKind.FOLDER -> ChatFilter.Folder(route.folderId.orEmpty())
                    CollectionKind.ARCHIVE -> ChatFilter.Archive
                    CollectionKind.TRASH -> ChatFilter.Trash
                },
                onBack = navController::popBackStack,
            )
        }
        screen<ChatRoute>(backMotion) { entry ->
            val route = entry.toRoute<ChatRoute>()
            ChatScreen(
                chatId = route.chatId,
                focusMessageId = route.focusMessageId,
                onBack = navController::popBackStack,
                onOpenChat = { navController.navigate(ChatRoute(it)) },
                onOpenFolder = { navController.navigate(it.toRoute()) },
            )
        }
        screen<ProviderEditorRoute>(backMotion) { entry ->
            ProviderEditorScreen(providerId = entry.toRoute<ProviderEditorRoute>().providerId, onDone = navController::popBackStack)
        }
        screen<AgentsRoute>(backMotion) {
            AgentsScreen(onBack = navController::popBackStack, onEditAgent = { navController.navigate(AgentEditorRoute(it)) })
        }
        screen<AgentEditorRoute>(backMotion) { entry ->
            AgentEditorScreen(
                agentId = entry.toRoute<AgentEditorRoute>().agentId,
                onOpenPage = { navController.navigate(AgentPageRoute(it)) },
                onDone = navController::popBackStack,
            )
        }
        screen<AgentPageRoute>(backMotion) { entry ->
            val editor = remember(entry) { navController.getBackStackEntry<AgentEditorRoute>() }
            AgentPageScreen(
                page = entry.toRoute<AgentPageRoute>().page,
                owner = editor,
                onBack = navController::popBackStack,
                onDone = { navController.popBackStack<AgentEditorRoute>(inclusive = true) },
            )
        }
        screen<ModeRoute>(backMotion) {
            ModeScreen(
                onBack = navController::popBackStack,
                onRetakeSurvey = { navController.navigate(OnboardingRoute(retake = true)) },
                onRetakeOnboarding = { navController.navigate(GlobalSetupRoute(replay = true)) },
            )
        }
        screen<GlobalSetupRoute>(backMotion) { entry ->
            val route = entry.toRoute<GlobalSetupRoute>()
            GlobalSetupWizardScreen(
                replay = route.replay,
                onOpenLocalModels = { navController.navigate(LocalModelsRoute) },
                onCustomProvider = { navController.navigate(ProviderEditorRoute()) },
                onFinished = { openChat ->
                    if (route.replay) {
                        navController.popBackStack()
                    } else {
                        navController.navigate(HomeRoute) { popUpTo<GlobalSetupRoute> { inclusive = true } }
                        if (openChat) scope.launch {
                            if (container.settings.current().providers.isNotEmpty() || container.localModels.models.value.isNotEmpty()) {
                                navController.navigate(ChatRoute())
                            }
                        }
                    }
                },
            )
        }
        screen<OnboardingRoute>(backMotion) { entry ->
            val route = entry.toRoute<OnboardingRoute>()
            OnboardingScreen(
                retake = route.retake,
                onCustomProvider = { navController.navigate(ProviderEditorRoute()) },
                onFinished = { openChat ->
                    if (route.retake || route.replay) {
                        navController.popBackStack()
                    } else {
                        navController.navigate(HomeRoute) { popUpTo<OnboardingRoute> { inclusive = true } }
                        if (openChat) scope.launch { if (container.settings.current().providers.isNotEmpty()) navController.navigate(ChatRoute()) }
                    }
                },
            )
        }
        screen<MemorySettingsRoute>(backMotion) {
            MemorySettingsScreen(onBack = navController::popBackStack, onOpenPage = { navController.navigate(MemoryPageRoute(it)) })
        }
        screen<MemoryPageRoute>(backMotion) { entry ->
            val memory = remember(entry) { navController.getBackStackEntry<MemorySettingsRoute>() }
            MemoryPageScreen(
                page = entry.toRoute<MemoryPageRoute>().page,
                owner = memory,
                onBack = navController::popBackStack,
                onDone = { navController.popBackStack<MemorySettingsRoute>(inclusive = true) },
            )
        }
        screen<NetworkSettingsRoute>(backMotion) { NetworkSettingsScreen(onBack = navController::popBackStack) }
        screen<ToolSettingsRoute>(backMotion) { ToolSettingsScreen(onBack = navController::popBackStack) }
        screen<SkillsRoute>(backMotion) { SkillsScreen(onBack = navController::popBackStack) }
        screen<UsageRoute>(backMotion) { UsageScreen(onBack = navController::popBackStack) }
        screen<RemindersRoute>(backMotion) { RemindersScreen(onBack = navController::popBackStack) }
        screen<DeviceAccessRoute>(backMotion) { DeviceAccessScreen(onBack = navController::popBackStack) }
        screen<NotificationSettingsRoute>(backMotion) { NotificationSettingsScreen(onBack = navController::popBackStack) }
        screen<AssistantInvokeRoute>(backMotion) { AssistantInvokeSettingsScreen(onBack = navController::popBackStack) }
        screen<PhoneUseRoute>(backMotion) {
            PhoneUseSettingsScreen(onBack = navController::popBackStack, onOpenPage = { navController.navigate(PhoneUsePageRoute(it)) })
        }
        screen<PhoneUsePageRoute>(backMotion) { entry ->
            val phoneUse = remember(entry) { navController.getBackStackEntry<PhoneUseRoute>() }
            PhoneUsePageScreen(
                page = entry.toRoute<PhoneUsePageRoute>().page,
                owner = phoneUse,
                onBack = navController::popBackStack,
                onDone = { navController.popBackStack<PhoneUseRoute>(inclusive = true) },
            )
        }
        screen<LocalModelsRoute>(backMotion) {
            LocalModelsScreen(
                onBack = navController::popBackStack,
                onOpenChat = { navController.navigate(ChatRoute()) },
            )
        }
        screen<MultitoolHubRoute>(backMotion) {
            MultitoolHubScreen(
                onBack = navController::popBackStack,
                onOpenLocalModels = { navController.navigate(LocalModelsRoute) },
                onOpenTerminal = { navController.navigate(InteractiveTerminalRoute) },
                onOpenWebSandbox = { navController.navigate(WebSandboxRoute) },
                onOpenSsh = { navController.navigate(SshServersRoute) },
                onOpenTelegram = { navController.navigate(TelegramBridgeRoute) },
                onOpenAutomations = { navController.navigate(AutomationsRoute) },
                onOpenSetupWizard = { navController.navigate(GlobalSetupRoute(replay = true)) },
            )
        }
        screen<InteractiveTerminalRoute>(backMotion) { InteractiveTerminalScreen(onBack = navController::popBackStack) }
        screen<WebSandboxRoute>(backMotion) { WebSandboxScreen(onBack = navController::popBackStack) }
        screen<SshServersRoute>(backMotion) { SshServersScreen(onBack = navController::popBackStack) }
        screen<TelegramBridgeRoute>(backMotion) { TelegramBridgeScreen(onBack = navController::popBackStack) }
        screen<AutomationsRoute>(backMotion) { AutomationsScreen(onBack = navController::popBackStack) }
        screen<AppearanceRoute>(backMotion) { AppearanceScreen(onBack = navController::popBackStack) }
        screen<ChatSettingsRoute>(backMotion) { ChatSettingsScreen(onBack = navController::popBackStack) }
        screen<AboutRoute>(backMotion) {
            AboutScreen(
                onBack = navController::popBackStack,
                onSecret = { navController.navigate(PlaygroundRoute) },
            )
        }
        screen<PlaygroundRoute>(backMotion) { PlaygroundScreen() }
        screen<MediaRoute>(backMotion) { MediaScreen(onBack = navController::popBackStack) }
        screen<FolderRoute>(backMotion) { entry ->
            val route = entry.toRoute<FolderRoute>()
            FolderScreen(
                location = route.toLocation(),
                onOpen = { navController.navigate(it.toRoute()) },
                onBack = navController::popBackStack,
            )
        }
        screen<ModelsRoute>(backMotion) {
            ModelsScreen(
                onBack = navController::popBackStack,
                onEditProvider = { navController.navigate(ProviderEditorRoute(it)) },
                onOpenLocalModels = { navController.navigate(LocalModelsRoute) },
            )
        }
        screen<VoiceSettingsRoute>(backMotion) {
            VoiceSettingsScreen(onBack = navController::popBackStack, onOpenPage = { navController.navigate(VoicePageRoute(it)) })
        }
        screen<VoicePageRoute>(backMotion) { entry ->
            VoicePageScreen(
                page = entry.toRoute<VoicePageRoute>().page,
                onBack = navController::popBackStack,
                onEditProvider = { id, purpose -> navController.navigate(VoiceProviderEditorRoute(id, speech = purpose == VoicePurpose.SPEECH)) },
            )
        }
        screen<McpServersRoute>(backMotion) {
            McpServersScreen(
                onBack = navController::popBackStack,
                onEditServer = { navController.navigate(McpServerEditorRoute(it)) },
            )
        }
        screen<McpServerEditorRoute>(backMotion) { entry ->
            McpServerEditorScreen(serverId = entry.toRoute<McpServerEditorRoute>().serverId, onDone = navController::popBackStack)
        }
        screen<VoiceProviderEditorRoute>(backMotion) { entry ->
            val route = entry.toRoute<VoiceProviderEditorRoute>()
            VoiceProviderEditorScreen(providerId = route.providerId, purpose = if (route.speech) VoicePurpose.SPEECH else VoicePurpose.RECOGNITION, onDone = navController::popBackStack)
        }
    }
    }
}

private fun FolderRoute.toLocation() = LibraryLocation(
    root = LibraryRoot.valueOf(root),
    segments = path.split(PATH_SEPARATOR).filter { it.isNotEmpty() },
    fromChats = fromChats,
)

private fun LibraryLocation.toRoute() = FolderRoute(root.name, segments.joinToString(PATH_SEPARATOR), fromChats)

private const val PATH_SEPARATOR = "/"

private inline fun <reified T : Any> NavGraphBuilder.screen(
    motion: BackMotion,
    crossinline content: @Composable (NavBackStackEntry) -> Unit,
) = composable<T> { entry -> BackScreen(entry, motion) { content(entry) } }
