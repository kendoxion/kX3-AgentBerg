package com.kendoxion.kx3ag.feature.chat

import android.Manifest
import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.DisposableEffect
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import com.kendoxion.kx3ag.data.changes.ReplyChanges
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import com.kendoxion.kx3ag.feature.models.ModelPickerSheet
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imeNestedScroll
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.drop
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.composables.icons.materialsymbols.MaterialSymbols
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import com.composables.icons.materialsymbols.rounded.Folder_open
import com.kendoxion.kx3ag.data.chat.FolderLook
import com.kendoxion.kx3ag.feature.home.FolderEditorSheet
import com.composables.icons.materialsymbols.rounded.Add
import com.kendoxion.kx3ag.App
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.assistant.AttachMenuLayer
import com.kendoxion.kx3ag.assistant.AttachMenuState
import com.kendoxion.kx3ag.assistant.AttachPage
import com.kendoxion.kx3ag.conversation.GoalStatus
import com.kendoxion.kx3ag.data.settings.AttachMenuStyle
import com.kendoxion.kx3ag.data.settings.CavemanLevel
import com.kendoxion.kx3ag.data.settings.ChangesStyle
import com.kendoxion.kx3ag.data.settings.ChatDensity
import com.kendoxion.kx3ag.data.settings.ChatExecutionMode
import com.kendoxion.kx3ag.data.settings.ChatHeaderStyle
import com.kendoxion.kx3ag.data.settings.InterfaceSettings
import com.kendoxion.kx3ag.data.settings.TypingStyle
import com.kendoxion.kx3ag.feature.home.DeleteChatsDialog
import com.kendoxion.kx3ag.feature.home.NameDialog
import com.kendoxion.kx3ag.ui.files.shareFiles
import com.kendoxion.kx3ag.ui.theme.Kx3AmbientCanvas
import com.kendoxion.kx3ag.ui.theme.LocalChatDensity
import androidx.compose.ui.graphics.Color
import java.io.File
import kotlinx.coroutines.flow.map
import com.kendoxion.kx3ag.conversation.ApprovalDecision
import com.kendoxion.kx3ag.feature.chat.lightbox.LightboxHost
import com.kendoxion.kx3ag.data.files.LibraryLocation
import com.kendoxion.kx3ag.ui.text.QuoteMarks
import com.kendoxion.kx3ag.ui.components.AgentAvatar
import com.kendoxion.kx3ag.ui.components.appViewModel
import com.kendoxion.kx3ag.ui.navigation.SlideBackHandler
import com.kendoxion.kx3ag.ui.text.UiText
import com.kendoxion.kx3ag.ui.text.asString
import com.kendoxion.kx3ag.ui.text.resolve
import com.kendoxion.kx3ag.voice.DictationState
import com.kendoxion.kx3ag.voice.DictationViewModel
import com.kendoxion.kx3ag.ui.avatar.AvatarHandoff
import com.kendoxion.kx3ag.ui.avatar.KnockoutStage
import com.kendoxion.kx3ag.ui.avatar.ProvideAgentLook
import com.kendoxion.kx3ag.ui.avatar.TypingAttention
import com.kendoxion.kx3ag.ui.avatar.knockoutArea
import com.kendoxion.kx3ag.ui.avatar.knockoutObstacle
import kotlinx.coroutines.launch

@Composable
fun ChatScreen(
    chatId: String?,
    onBack: () -> Unit,
    onOpenChat: (String) -> Unit,
    onOpenFolder: (LibraryLocation) -> Unit,
    focusMessageId: String? = null,
) {
    var incognito by rememberSaveable { mutableStateOf(false) }
    val viewModel = appViewModel(key = "chat-$chatId-$incognito") { container ->
        val space = container.chatSpace(incognito)
        ChatViewModel(
            chatId, focusMessageId, space.chats, space.runner, space.attachments, container.approvals, container.prompts, container.settings,
            container.modelCatalog, container.applicationScope, container::newSpeechSynthesizer, incognito = incognito,
            history = container.fileHistory, rollback = container.changeRollback,
        )
    }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val error by viewModel.errors.collectAsStateWithLifecycle()
    val notice by viewModel.notices.collectAsStateWithLifecycle()
    val speechError by viewModel.speechError.collectAsStateWithLifecycle()
    val speakingId by viewModel.speakingId.collectAsStateWithLifecycle()
    val changes by viewModel.changes.collectAsStateWithLifecycle()
    var reviewing by remember { mutableStateOf<String?>(null) }
    var lastReviewed by remember { mutableStateOf<String?>(null) }
    if (reviewing != null) lastReviewed = reviewing
    var askingAboutFiles by remember { mutableStateOf<Pair<String, String>?>(null) }
    val prompt by viewModel.pendingPrompt.collectAsStateWithLifecycle()
    val snackbarHost = remember { SnackbarHostState() }
    val context = LocalContext.current
    var input by rememberSaveable { mutableStateOf(viewModel.draft()) }
    val updateInput = { text: String ->
        input = text
        viewModel.saveDraft(text)
    }
    var pickingModel by rememberSaveable { mutableStateOf(false) }
    var pickingBuilderModel by rememberSaveable { mutableStateOf(false) }
    var showingOptions by rememberSaveable { mutableStateOf(false) }
    var renamingFromOptions by rememberSaveable { mutableStateOf(false) }
    var lookingFromOptions by rememberSaveable { mutableStateOf(false) }
    var deletingFromOptions by rememberSaveable { mutableStateOf(false) }
    var creatingProjectFolder by rememberSaveable { mutableStateOf(false) }
    var reverting by rememberSaveable { mutableStateOf(false) }
    var sendCount by remember { mutableIntStateOf(0) }
    var revertingTo by rememberSaveable { mutableStateOf<String?>(null) }
    var showingContext by rememberSaveable { mutableStateOf(false) }
    var editingId by rememberSaveable { mutableStateOf<String?>(null) }
    var stashedDraft by rememberSaveable { mutableStateOf("") }
    val attachMenu = remember { AttachMenuState() }
    val keyboard = LocalSoftwareKeyboardController.current
    val focusManager = LocalFocusManager.current
    val container = (context.applicationContext as App).container
    val uiSettings by remember(container) { container.settings.settings.map { it.ui } }
        .collectAsStateWithLifecycle(initialValue = InterfaceSettings())
    val library = container.library
    val forkTitle = stringResource(R.string.chat_fork_title, state.title.asString())
    val typingAttention = remember { TypingAttention() }
    val knockout = remember { KnockoutStage() }
    val handoff = remember { AvatarHandoff() }
    val sendEntrance = remember { SendEntrance() }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { knockout.abort() }
    val hasMessages = state.messages.isNotEmpty()
    val density = LocalDensity.current
    var composerHeight by remember { mutableStateOf(ComposerClearance) }
    LaunchedEffect(hasMessages) {
        if (chatId == null && hasMessages && !knockout.isPlaying) handoff.play()
    }
    val pickAttachment = rememberAttachPicker(viewModel::attach)
    val composerFocus = remember { FocusRequester() }
    var showDone by remember { mutableStateOf(false) }
    var wasStreaming by remember { mutableStateOf(false) }
    androidx.compose.runtime.LaunchedEffect(state.isStreaming) {
        showDone = wasStreaming && !state.isStreaming
        wasStreaming = state.isStreaming
    }
    LaunchedEffect(editingId) {
        if (editingId != null) runCatching { composerFocus.requestFocus() }
    }
    val startEdit = { message: ChatItem.User ->
        if (editingId == null) stashedDraft = input
        editingId = message.id
        updateInput(message.content)
    }
    val finishEdit = {
        editingId = null
        updateInput(stashedDraft)
        stashedDraft = ""
    }
    val selectVersion = { messageId: String ->
        if (editingId != null) finishEdit()
        viewModel.selectVersion(messageId)
    }
    val openPanel = {
        keyboard?.hide()
        focusManager.clearFocus()
        attachMenu.open()
    }
    val compactAttachMenu: @Composable ColumnScope.(() -> Unit) -> Unit = { close ->
        CompactAttachItems(
            onSource = { source ->
                close()
                pickAttachment(source)
            },
            onAppFiles = {
                close()
                attachMenu.open(AttachPage.APP_FILES)
            },
        )
    }
    SlideBackHandler(enabled = attachMenu.isOpen, back = attachMenu.slide) {
        attachMenu.back()
        if (attachMenu.isOpen) attachMenu.slide.release()
    }
    BackHandler(enabled = editingId != null && !attachMenu.isOpen) { finishEdit() }
    var confirmingLeave by rememberSaveable { mutableStateOf(false) }
    val needsLeaveConfirmation = state.incognito && hasMessages
    val leave = { if (needsLeaveConfirmation) confirmingLeave = true else onBack() }
    BackHandler(enabled = needsLeaveConfirmation && editingId == null && !attachMenu.isOpen) { confirmingLeave = true }
    if (confirmingLeave) {
        IncognitoLeaveDialog(onConfirm = { confirmingLeave = false; onBack() }, onDismiss = { confirmingLeave = false })
    }
    val activity = LocalActivity.current
    val screenProtected = state.incognito && state.blockScreenshots
    DisposableEffect(screenProtected) {
        if (screenProtected) activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        onDispose { if (screenProtected) activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
    }
    val dictationModel = appViewModel(key = "dictation-$chatId") { DictationViewModel(it.newVoiceRecorder(), it.transcriptions, it.settings) }
    val askMicrophone = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) dictationModel.start() else dictationModel.fail(UiText.Resource(R.string.dictation_error_microphone_denied))
    }
    val dictation = rememberDictationControls(
        model = dictationModel,
        onTranscript = {
            updateInput(appendDictated(input, it))
            viewModel.noteDictation()
        },
        onPermissionMissing = { askMicrophone.launch(Manifest.permission.RECORD_AUDIO) },
    )

    LaunchedEffect(error) {
        error?.let {
            snackbarHost.showSnackbar(it.resolve(context))
            viewModel.consumeError()
        }
    }
    LaunchedEffect(notice) {
        notice?.let {
            snackbarHost.showSnackbar(it.resolve(context))
            viewModel.consumeNotice()
        }
    }

    speechError?.let { SpeechErrorDialog(it, onDismiss = viewModel::consumeSpeechError) }

    askingAboutFiles?.let { (messageId, text) ->
        RewindDialog(
            title = stringResource(R.string.rewind_title_edit),
            changedFiles = PendingFileChanges.countAfter(state.messages, changes, messageId),
            onCancel = { askingAboutFiles = null },
            onKeepFiles = { askingAboutFiles = null; viewModel.edit(messageId, text); finishEdit() },
            onRevertFiles = { askingAboutFiles = null; viewModel.edit(messageId, text, undoFiles = true); finishEdit() },
        )
    }

    revertingTo?.let { messageId ->
        RewindDialog(
            title = stringResource(R.string.rewind_title_revert),
            changedFiles = PendingFileChanges.countAfter(state.messages, changes, messageId),
            onCancel = { revertingTo = null },
            onKeepFiles = { revertingTo = null; viewModel.revert(messageId, restoreFiles = false) { text -> updateInput(text) } },
            onRevertFiles = { revertingTo = null; viewModel.revert(messageId, restoreFiles = true) { text -> updateInput(text) } },
        )
    }

    if (creatingProjectFolder) {
        FolderEditorSheet(
            folder = null,
            onSave = { name, look ->
                creatingProjectFolder = false
                viewModel.createProjectFolder(name, look, container.shellAccess.workspace)
            },
            onDismiss = { creatingProjectFolder = false },
        )
    }

    if (pickingModel) {
        ModelPickerSheet(
            model = state.selection,
            agentId = state.agentId,
            onSelectModel = viewModel::selectModel,
            onSelectAgent = viewModel::selectAgent,
            onDismiss = { pickingModel = false },
        )
    }

    if (pickingBuilderModel) {
        ModelPickerSheet(
            model = state.planBuilderSelection ?: state.selection,
            agentId = null,
            onSelectModel = {
                viewModel.setPlanBuilderModel(it)
                pickingBuilderModel = false
            },
            onSelectAgent = {},
            onDismiss = { pickingBuilderModel = false },
        )
    }

    val contextMeter = state.context
    if (showingContext && contextMeter != null) {
        ContextSheet(contextMeter, load = viewModel::contextBreakdown, onChangeLimit = viewModel::setContextWindow, onDismiss = { showingContext = false })
    }

    if (showingOptions) {
        ChatOptionsSheet(
            state = state,
            onSelectMode = viewModel::setExecutionMode,
            onSelectReasoning = viewModel::setReasoningEffort,
            onSelectCaveman = viewModel::setCavemanLevel,
            onToggleAutoContinue = viewModel::setAutoContinue,
            onLaunchGoal = { goalText, maxTurns, verifyCmd, milestones, keepImproving ->
                sendEntrance.arm()
                sendCount++
                viewModel.startGoal(
                    goal = goalText,
                    maxTurns = maxTurns,
                    verifyCommand = verifyCmd,
                    milestones = milestones,
                    keepImproving = keepImproving,
                )
            },
            onPickBuilderModel = { pickingBuilderModel = true },
            onClearBuilderModel = { viewModel.setPlanBuilderModel(null) },
            onRunDoctor = {
                sendEntrance.arm()
                sendCount++
                viewModel.send("Call the `doctor` tool now and present its full pass/warn/fail diagnostic report clearly.")
            },
            onCreateProjectFolder = { creatingProjectFolder = true },
            onToggleIncognito = { incognito = !incognito }.takeIf { chatId == null && !state.isStarted },
            onExport = {
                viewModel.exportChat(File(context.cacheDir, "exports")) { file -> context.shareFiles(listOf(file)) }
            }.takeIf { state.isStarted && !state.incognito },
            onFork = {
                viewModel.forkLatest(forkTitle, onOpenChat)
            }.takeIf { state.isStarted && !state.incognito && state.messages.any { it is ChatItem.Reply } },
            onRename = { renamingFromOptions = true }.takeIf { state.isStarted },
            onLook = { lookingFromOptions = true }.takeIf { state.isStarted },
            onDelete = { deletingFromOptions = true }.takeIf { state.isStarted },
            onDismiss = { showingOptions = false },
        )
    }

    if (renamingFromOptions) {
        NameDialog(
            title = stringResource(R.string.home_rename_title),
            label = stringResource(R.string.home_chat_name),
            initial = state.title.asString(),
            confirmLabel = stringResource(R.string.settings_save),
            onConfirm = { viewModel.rename(it); renamingFromOptions = false },
            onDismiss = { renamingFromOptions = false },
        )
    }
    if (lookingFromOptions) {
        ChatLookSheet(state.look, onChange = viewModel::setLook, onDismiss = { lookingFromOptions = false })
    }
    if (deletingFromOptions) {
        DeleteChatsDialog(
            count = 1,
            onConfirm = {
                deletingFromOptions = false
                if (state.incognito) onBack() else { viewModel.delete(); onBack() }
            },
            onDismiss = { deletingFromOptions = false },
        )
    }

    val referenceNavigation = remember(onOpenChat, onOpenFolder) { ReferenceNavigation(onOpenChat, onOpenFolder) }
    val latestInput by rememberUpdatedState(input)
    val latestUpdateInput by rememberUpdatedState(updateInput)
    val quoteIntoComposer: (String) -> Unit = remember {
        { quote ->
            latestUpdateInput(QuoteMarks.appended(latestInput, quote))
            composerFocus.requestFocus()
        }
    }
    ProvideAgentLook(state.agentId) {
        LightboxHost {
            CompositionLocalProvider(LocalReferenceNavigation provides referenceNavigation, LocalQuoteSink provides quoteIntoComposer) {
                Box(Modifier.fillMaxSize()) {
                    val compactHeader = state.header == ChatHeaderStyle.COMPACT
                    val headerClearance = if (compactHeader) compactHeaderHeight() else 0.dp
                    val topBar: @Composable (Modifier) -> Unit = { barModifier ->
                        ChatTopBar(
                            title = state.title.asString(),
                            state = state,
                            onBack = leave,
                            onPickModel = { pickingModel = true },
                            onOpenContext = { showingContext = true },
                            onRename = viewModel::rename,
                            onDelete = { if (state.incognito) onBack() else { viewModel.delete(); onBack() } },
                            onLookChange = viewModel::setLook,
                            modifier = barModifier,
                            onCreateProjectFolder = { creatingProjectFolder = true },
                            onToggleIncognito = { incognito = !incognito }.takeIf { chatId == null && !state.isStarted },
                            onOpenOptions = { showingOptions = true },
                        )
                    }
                    Kx3AmbientCanvas(
                        modifier = Modifier.fillMaxSize(),
                        enabled = uiSettings.canvasBackdropEnabled,
                        seed = uiSettings.canvasSeed,
                    ) {
                    Scaffold(
                        containerColor = Color.Transparent,
                        topBar = { if (!compactHeader) topBar(Modifier) },
                        snackbarHost = {
                            SnackbarHost(
                                snackbarHost,
                                Modifier.windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime)),
                            )
                        },
                        contentWindowInsets = if (compactHeader) WindowInsets(0) else WindowInsets.statusBars,
                    ) { padding ->
                        val topInset = padding.calculateTopPadding()
                        Box(
                            Modifier
                                .fillMaxSize()
                                .padding(top = topInset)
                                .consumeWindowInsets(PaddingValues(top = topInset))
                                .windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime))
                                .knockoutArea(knockout),
                        ) {
                            val isEmpty = state.messages.isEmpty()
                            val hasProjectPill = state.folderName != null && state.projectLocation != null
                            val effectiveTopPadding = headerClearance + if (hasProjectPill) 40.dp else 0.dp
                            if (!isEmpty) {
                                MessageList(
                                    messages = state.messages,
                                    showUsage = state.showTokenUsage,
                                    typing = state.typing,
                                    speakingId = speakingId,
                                    onRegenerate = viewModel::regenerate,
                                    onContinue = viewModel::continueReply,
                                    onToggleSpeech = viewModel::toggleSpeech,
                                    onSend = viewModel::send,
                                    onApproval = viewModel::respondToApproval,
                                    bottomPadding = composerHeight + COMPOSER_GAP,
                                    topPadding = effectiveTopPadding,
                                    scrollButtonPadding = composerHeight,
                                    focusItemId = state.focusItemId,
                                    onFocusShown = viewModel::focusShown,
                                    avatarHandoff = handoff,
                                    sendEntrance = sendEntrance,
                                    onEdit = startEdit.takeUnless { state.isStreaming },
                                    onRewind = { userMsg: ChatItem.User ->
                                        if (PendingFileChanges.countAfter(state.messages, changes, userMsg.id) > 0) {
                                            revertingTo = userMsg.id
                                        } else {
                                            viewModel.revert(userMsg.id, restoreFiles = false) { text -> updateInput(text) }
                                        }
                                    }.takeUnless { state.isStreaming },
                                    onSelectVersion = selectVersion.takeUnless { state.isStreaming },
                                    changes = changes,
                                    changesStyle = state.changesStyle,
                                    onOpenChanges = { reviewing = it },
                                    onLoadEarlier = viewModel::loadEarlier,
                                    canSpeak = state.canSpeak,
                                    sendSignal = sendCount,
                                    onFork = { reply: ChatItem.Reply -> viewModel.fork(reply, forkTitle, onOpenChat) }.takeUnless { state.incognito },
                                )
                            }
                            if (isEmpty || handoff.isActive) {
                                EmptyConversation(
                                    Modifier.align(Alignment.Center).padding(top = headerClearance),
                                    interactive = isEmpty,
                                    typing = typingAttention,
                                    listeningLevel = dictation.listeningLevel(),
                                    knockout = knockout,
                                    handoff = handoff,
                                )
                            }
                            val composerModifier = Modifier
                                .align(Alignment.BottomCenter)
                                .onSizeChanged { composerHeight = with(density) { it.height.toDp() } }
                                .knockoutObstacle(knockout, COMPOSER_OBSTACLE)
                                .background(MaterialTheme.colorScheme.background.copy(alpha = 0.88f))
                                .padding(start = 12.dp, end = 12.dp, top = 4.dp, bottom = 12.dp)
                            val asked = prompt
                            if (asked != null) {
                                PromptPanel(asked, onAnswer = { viewModel.answerPrompt(asked, it) }, modifier = composerModifier)
                            } else {
                                Column(composerModifier) {
                                    state.goal?.takeIf { it.status != GoalStatus.STOPPED }?.let { activeGoal ->
                                        GoalProgressPill(
                                            goal = activeGoal,
                                            onPause = viewModel::pauseGoal,
                                            onResume = viewModel::resumeGoal,
                                            onStop = viewModel::stopGoal,
                                            onDismiss = viewModel::dismissGoal,
                                        )
                                    }
                                    if (state.executionMode == ChatExecutionMode.PLAN &&
                                        !state.isStreaming &&
                                        state.messages.lastOrNull() is ChatItem.Reply
                                    ) {
                                        ExecutePlanActionCard(
                                            builderModelShort = state.planBuilderSelection?.let { ModelDisplayName.short(it.modelId) },
                                            onExecutePlan = { useBuilder ->
                                                sendEntrance.arm()
                                                sendCount++
                                                viewModel.executePlan(useBuilderModel = useBuilder)
                                            },
                                            onPickBuilderModel = { pickingBuilderModel = true },
                                        )
                                    }
                                    if (state.isStreaming) {
                                        val activeReply = state.messages.lastOrNull { it is ChatItem.Reply } as? ChatItem.Reply
                                        val activeWork = activeReply?.parts?.lastOrNull { it is ReplyPart.Work } as? ReplyPart.Work
                                        val runningCall = activeWork?.calls?.lastOrNull { it.status == ToolStatus.RUNNING || it.status == ToolStatus.AWAITING_APPROVAL }
                                        if (runningCall != null) {
                                            ActiveTaskPill(
                                                label = runningCall.title().asString(),
                                                stepBadge = pluralStringResource(R.plurals.chat_work_tools_badge, activeWork.calls.size, activeWork.calls.size),
                                                onStop = viewModel::stop,
                                            )
                                        }
                                    }
                                    state.compactOffer?.let { used -> CompactOffer(used, onCompact = viewModel::compact, onDismiss = viewModel::dismissCompactOffer) }
                                    if (showDone && !state.isStreaming) DoneBar(onDismiss = { showDone = false })
                                    if (editingId != null) EditBanner(onCancel = finishEdit)
                                    ChatInput(
                                        text = input,
                                        skills = rememberSlashCommands(),
                                        onTextChange = updateInput,
                                        isStreaming = state.isStreaming,
                                        canSend = state.canSend(input),
                                        onSend = {
                                            val editing = editingId
                                            val projectFromSlash = SlashCommands.projectNameFromCommand(input)
                                            val cavemanArg = SlashCommands.cavemanArgFromCommand(input)
                                            if (editing != null) {
                                                if (PendingFileChanges.countAfter(state.messages, changes, editing) > 0) {
                                                    askingAboutFiles = editing to input
                                                } else {
                                                    viewModel.edit(editing, input)
                                                    finishEdit()
                                                }
                                            } else if (projectFromSlash != null) {
                                                viewModel.createProjectFolder(projectFromSlash, FolderLook.Default, container.shellAccess.workspace)
                                                updateInput("")
                                            } else if (cavemanArg != null) {
                                                val parsedLevel = when (cavemanArg) {
                                                    "off", "0", "normal" -> CavemanLevel.OFF
                                                    "lite" -> CavemanLevel.LITE
                                                    "ultra" -> CavemanLevel.ULTRA
                                                    else -> CavemanLevel.FULL
                                                }
                                                viewModel.setCavemanLevel(parsedLevel)
                                                updateInput("")
                                            } else if (SlashCommands.builtin(input) != null) {
                                                when (SlashCommands.builtin(input)) {
                                                    SlashCommands.COMPACT -> viewModel.compact()
                                                    SlashCommands.PROJECT -> creatingProjectFolder = true
                                                    SlashCommands.CLEAR -> viewModel.clearSession()
                                                    SlashCommands.GOAL -> showingOptions = true
                                                    SlashCommands.CAVEMAN -> {
                                                        val next = if (state.cavemanLevel == CavemanLevel.OFF) CavemanLevel.FULL else CavemanLevel.OFF
                                                        viewModel.setCavemanLevel(next)
                                                    }
                                                    SlashCommands.DOCTOR -> {
                                                        if (!state.isStreaming) sendEntrance.arm()
                                                        sendCount++
                                                        viewModel.send("Call the `doctor` tool now and present its full pass/warn/fail diagnostic report clearly.")
                                                    }
                                                    else -> reverting = true
                                                }
                                                updateInput("")
                                            } else if (input.trim().startsWith("/${SlashCommands.GOAL} ", ignoreCase = true)) {
                                                val goalBody = input.trim().substringAfter(' ').trim()
                                                if (goalBody.isNotEmpty()) {
                                                    if (!state.isStreaming) sendEntrance.arm()
                                                    sendCount++
                                                    viewModel.startGoal(goal = goalBody)
                                                    updateInput("")
                                                } else {
                                                    showingOptions = true
                                                    updateInput("")
                                                }
                                            } else {
                                                if (!state.isStreaming) sendEntrance.arm()
                                                sendCount++
                                                viewModel.send(SlashCommands.expandPrompt(input))
                                                updateInput("")
                                            }
                                        },
                                        onStop = viewModel::stop,
                                        steerable = true,
                                        queue = QueueControls(
                                            items = state.queued,
                                            onEdit = { message -> viewModel.recallQueued(message.id)?.let { updateInput(if (input.isBlank()) it else "$input\n$it") } },
                                            onCancel = { message -> viewModel.discardQueued(message.id) },
                                        ),
                                        attachments = state.pendingAttachments,
                                        isImporting = state.isImporting,
                                        onAttach = openPanel.takeIf { state.attachMenu == AttachMenuStyle.PANEL },
                                        attachIcon = MaterialSymbols.Rounded.Add,
                                        attachMenu = compactAttachMenu.takeIf { state.attachMenu == AttachMenuStyle.COMPACT },
                                        onRemoveAttachment = viewModel::removeAttachment,
                                        onPasteImages = viewModel::attach,
                                        dictation = dictation,
                                        focusRequester = composerFocus,
                                        onLetterTyped = typingAttention::onLetter,
                                        enterToSend = state.enterToSend,
                                    )
                                }
                            }
                            if (compactHeader) topBar(Modifier.align(Alignment.TopCenter))
                            val folderName = state.folderName
                            val projectLoc = state.projectLocation
                            if (folderName != null && projectLoc != null) {
                                Surface(
                                    onClick = {
                                        val slug = state.projectSlug
                                        if (slug != null) {
                                            java.io.File(java.io.File(container.shellAccess.workspace, ChatUiState.PROJECTS_ROOT_DIR), slug).mkdirs()
                                        }
                                        onOpenFolder(projectLoc)
                                    },
                                    shape = CircleShape,
                                    color = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.92f),
                                    contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.secondary.copy(alpha = 0.45f)),
                                    modifier = Modifier
                                        .align(Alignment.TopCenter)
                                        .padding(top = if (compactHeader) headerClearance + 4.dp else 6.dp),
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp),
                                    ) {
                                        Icon(MaterialSymbols.Rounded.Folder_open, contentDescription = null, modifier = Modifier.size(15.dp))
                                        Text(
                                            text = stringResource(R.string.chat_project_folder_pill, folderName),
                                            style = MaterialTheme.typography.labelMedium,
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                        }
                    }
                    }
                    AnimatedVisibility(
                        visible = reviewing != null,
                        enter = slideInHorizontally { it / 3 } + fadeIn(),
                        exit = slideOutHorizontally { it / 3 } + fadeOut(),
                    ) {
                        ChangesReview(
                            changes = lastReviewed?.let(changes::get),
                            loadDiff = viewModel::diffOf,
                            plan = viewModel::planChanges,
                            apply = viewModel::applyChanges,
                            onClose = { reviewing = null },
                        )
                    }
                    if (reverting) {
                        val users = state.messages.filterIsInstance<ChatItem.User>().asReversed()
                        RevertSheet(
                            messages = users,
                            filesAfter = { id -> PendingFileChanges.countAfter(state.messages, changes, id) },
                            loadChanges = viewModel::changesAfter,
                            loadDiff = viewModel::diffOf,
                            onRevert = { id ->
                                reverting = false
                                if (PendingFileChanges.countAfter(state.messages, changes, id) > 0) {
                                    revertingTo = id
                                } else {
                                    viewModel.revert(id, restoreFiles = false) { text -> updateInput(text) }
                                }
                            },
                            onDismiss = { reverting = false },
                        )
                    }
                    AttachMenuLayer(
                        menu = attachMenu,
                        library = library,
                        onSource = { source ->
                            attachMenu.close()
                            pickAttachment(source)
                        },
                        onPickFiles = { files ->
                            attachMenu.close()
                            viewModel.attachFiles(files)
                        },
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MessageList(
    messages: List<ChatItem>,
    showUsage: Boolean,
    typing: TypingStyle,
    speakingId: String?,
    onRegenerate: (ChatItem.Reply) -> Unit,
    onContinue: () -> Unit,
    onToggleSpeech: (ChatItem.Reply) -> Unit,
    onSend: (String) -> Unit,
    onApproval: (ToolCallUi, ApprovalDecision) -> Unit,
    modifier: Modifier = Modifier.fillMaxSize(),
    bottomPadding: Dp = ComposerClearance,
    topPadding: Dp = 0.dp,
    scrollButtonPadding: Dp = bottomPadding,
    focusItemId: String? = null,
    onFocusShown: () -> Unit = {},
    avatarHandoff: AvatarHandoff? = null,
    sendEntrance: SendEntrance? = null,
    onEdit: ((ChatItem.User) -> Unit)? = null,
    onRewind: ((ChatItem.User) -> Unit)? = null,
    onSelectVersion: ((String) -> Unit)? = null,
    onFork: ((ChatItem.Reply) -> Unit)? = null,
    changes: Map<String, ReplyChanges> = emptyMap(),
    changesStyle: ChangesStyle = ChangesStyle.COMPACT,
    onOpenChanges: ((String) -> Unit)? = null,
    onLoadEarlier: (() -> Unit)? = null,
    canSpeak: Boolean = true,
    sendSignal: Int = 0,
) {
    val handoffTargetId = if (avatarHandoff?.isActive == true) messages.firstOrNull { it is ChatItem.Reply }?.id else null
    val newestId = messages.lastOrNull()?.id
    val newestUserId = messages.lastOrNull { it is ChatItem.User }?.id
    val listState = rememberLazyListState()
    val anchor = rememberScrollAnchor(listState)
    val atBottom by remember(anchor) { derivedStateOf { anchor.isAtBottom } }
    val scope = rememberCoroutineScope()
    val flash = remember { Animatable(0f) }
    var flashing by remember { mutableStateOf<String?>(null) }
    var versionJump by remember { mutableStateOf<VersionJump?>(null) }
    val flashColor = MaterialTheme.colorScheme.primaryContainer
    LaunchedEffect(messages, versionJump) {
        val jump = versionJump ?: return@LaunchedEffect
        val index = messages.asReversed().indexOfFirst { it.id == jump.targetId }
        if (index >= 0) {
            listState.scrollToItem(index, -jump.offset)
            versionJump = null
        }
    }
    val newestState = rememberUpdatedState(newestId)
    LaunchedEffect(sendSignal) {
        if (sendSignal == 0 || !anchor.isAtBottom) return@LaunchedEffect
        val following = launch { snapshotFlow { newestState.value }.drop(1).collect { listState.scrollToItem(0) } }
        listState.interactionSource.interactions.first { it is DragInteraction.Start }
        following.cancel()
    }
    suspend fun reveal(target: String) {
        val index = messages.asReversed().indexOfFirst { it.id == target }
        if (index < 0) return
        listState.animateScrollToItem(index)
        flashing = target
        flash.snapTo(1f)
        flash.animateTo(0f, tween(FOCUS_FLASH_MS))
        flashing = null
    }
    LaunchedEffect(focusItemId) {
        val target = focusItemId ?: return@LaunchedEffect
        reveal(target)
        onFocusShown()
    }
    var quoteTarget by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(quoteTarget) {
        val target = quoteTarget ?: return@LaunchedEffect
        reveal(target)
        quoteTarget = null
    }
    val latestMessages by rememberUpdatedState(messages)
    val quoteJump = remember {
        { quote: String, fromId: String ->
            val source = QuoteSource.find(latestMessages, quote, fromId)
            if (source != null) quoteTarget = source
            source != null
        }
    }
    val chatDensity = LocalChatDensity.current
    val itemSpacing = when (chatDensity) {
        ChatDensity.COMPACT -> 12.dp
        ChatDensity.BALANCED -> 18.dp
        ChatDensity.AIRY -> 26.dp
    }
    Box(modifier) {
        CompositionLocalProvider(LocalQuoteJump provides quoteJump) {
        LazyColumn(
            state = listState,
            reverseLayout = true,
            modifier = Modifier.fillMaxSize().imeNestedScroll(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp + topPadding, bottom = bottomPadding),
            verticalArrangement = Arrangement.spacedBy(itemSpacing, Alignment.Bottom),
        ) {
            items(messages.asReversed(), key = { it.id }) { item ->
                val keepingPlace = remember(anchor, item.id) { anchor.keepingPlace(item.id) }
                val placed = Modifier
                    .animateItem(fadeOutSpec = null, placementSpec = null)
                    .then(anchor.shifted)
                    .then(if (item.id == newestId) keepingPlace else Modifier)
                    .then(
                        if (item.id == flashing) {
                            Modifier.drawBehind {
                                drawRoundRect(flashColor.copy(alpha = flash.value), cornerRadius = CornerRadius(FOCUS_CORNER.toPx()))
                            }
                        } else {
                            Modifier
                        },
                    )
                when (item) {
                    is ChatItem.User -> UserMessage(
                        item,
                        placed.sentEntrance(sendEntrance, item.id == newestUserId, item.id),
                        onEdit = onEdit,
                        onRewind = onRewind,
                        onSelectVersion = onSelectVersion?.let { select ->
                            { target ->
                                versionJump = listState.versionJump(from = item.id, target = target)
                                select(target)
                            }
                        },
                    )
                    is ChatItem.Compaction -> CompactionDivider(item, placed)
                    is ChatItem.LoadEarlier -> LoadEarlierRow(onClick = { onLoadEarlier?.invoke() }, modifier = placed)
                    is ChatItem.Reply -> AssistantReply(
                        item,
                        showUsage = showUsage,
                        typing = typing,
                        isSpeaking = item.id == speakingId,
                        canSpeak = canSpeak,
                        onRegenerate = { onRegenerate(item) },
                        onContinue = onContinue,
                        onToggleSpeech = { onToggleSpeech(item) },
                        onSend = onSend,
                        onApproval = onApproval,
                        modifier = placed,
                        avatarHandoff = avatarHandoff.takeIf { item.id == handoffTargetId },
                        onFork = onFork?.let { fork -> { fork(item) } },
                        changes = changes[item.id],
                        changesStyle = changesStyle,
                        onOpenChanges = onOpenChanges?.let { open -> { open(item.id) } },
                    )
                }
            }
        }
        }
        ScrollToBottomButton(
            visible = !atBottom,
            onClick = { scope.launch { listState.animateScrollToItem(0) } },
            modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = scrollButtonPadding + SCROLL_BUTTON_MARGIN),
        )
    }
}

@Composable
fun EmptyConversation(
    modifier: Modifier = Modifier,
    avatarSize: Dp = 96.dp,
    style: TextStyle = MaterialTheme.typography.displaySmallEmphasized,
    interactive: Boolean = false,
    typing: TypingAttention? = null,
    listeningLevel: Float? = null,
    knockout: KnockoutStage? = null,
    handoff: AvatarHandoff? = null,
) {
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(20.dp)) {
        AgentAvatar(
            isWorking = false,
            size = avatarSize,
            modifier = handoff?.avatarModifier() ?: Modifier,
            interactive = interactive,
            typing = typing,
            listeningLevel = listeningLevel,
            knockout = knockout,
        )
        Text(
            rememberGreeting(),
            style = style,
            textAlign = TextAlign.Center,
            modifier = Modifier
                .padding(horizontal = GREETING_MARGIN)
                .knockoutObstacle(knockout, GREETING_OBSTACLE)
                .graphicsLayer { alpha = handoff?.greetingAlpha ?: 1f },
        )
    }
}

private class VersionJump(val targetId: String, val offset: Int)

private fun LazyListState.versionJump(from: String, target: String): VersionJump? =
    layoutInfo.visibleItemsInfo.firstOrNull { it.key == from }?.let { VersionJump(target, it.offset) }

private fun DictationControls.listeningLevel(): Float? =
    (state as? DictationState.Recording)?.let { it.levels.lastOrNull() ?: 0f }

private const val FOCUS_FLASH_MS = 1_600
private val FOCUS_CORNER = 20.dp
private val SCROLL_BUTTON_MARGIN = 12.dp
private val COMPOSER_GAP = 8.dp

private const val GREETING_OBSTACLE = "greeting"
private val GREETING_MARGIN = 32.dp
private const val COMPOSER_OBSTACLE = "composer"

private val ComposerClearance = 104.dp
