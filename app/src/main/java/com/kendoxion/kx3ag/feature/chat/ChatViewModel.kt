package com.kendoxion.kx3ag.feature.chat

import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.kendoxion.kx3ag.R
import com.kendoxion.kx3ag.conversation.ApprovalDecision
import com.kendoxion.kx3ag.conversation.ConversationRunner
import com.kendoxion.kx3ag.conversation.GoalLoop
import com.kendoxion.kx3ag.conversation.GoalState
import com.kendoxion.kx3ag.conversation.NoModelConfiguredException
import com.kendoxion.kx3ag.conversation.StreamingDraft
import com.kendoxion.kx3ag.conversation.ToolApprovals
import com.kendoxion.kx3ag.conversation.PendingPrompt
import com.kendoxion.kx3ag.conversation.PromptAnswer
import com.kendoxion.kx3ag.conversation.QueuedMessage
import com.kendoxion.kx3ag.conversation.UserPrompts
import com.kendoxion.kx3ag.data.attachments.Attachment
import com.kendoxion.kx3ag.data.attachments.AttachmentStore
import com.kendoxion.kx3ag.data.attachments.AttachmentTooLargeException
import com.kendoxion.kx3ag.data.changes.ChangeDirection
import com.kendoxion.kx3ag.data.changes.ChangeOutcome
import com.kendoxion.kx3ag.data.changes.ChangePlan
import com.kendoxion.kx3ag.data.changes.ChangeRollback
import com.kendoxion.kx3ag.data.changes.DiffLine
import com.kendoxion.kx3ag.data.changes.FileChange
import com.kendoxion.kx3ag.data.changes.FileHistory
import com.kendoxion.kx3ag.data.changes.ReplyChanges
import com.kendoxion.kx3ag.data.chat.ChatBranch
import com.kendoxion.kx3ag.data.chat.ChatLook
import com.kendoxion.kx3ag.data.chat.ChatRepository
import com.kendoxion.kx3ag.data.chat.FolderLook
import com.kendoxion.kx3ag.data.db.ChatEntity
import com.kendoxion.kx3ag.data.db.selection
import com.kendoxion.kx3ag.data.files.LibraryLocation
import com.kendoxion.kx3ag.data.files.LibraryRoot
import com.kendoxion.kx3ag.data.files.ViewableFile
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.AgentSettings
import com.kendoxion.kx3ag.data.settings.AttachMenuStyle
import com.kendoxion.kx3ag.data.settings.CavemanLevel
import com.kendoxion.kx3ag.data.settings.ChangesStyle
import com.kendoxion.kx3ag.data.settings.ChatExecutionMode
import com.kendoxion.kx3ag.data.settings.ChatHeaderStyle
import com.kendoxion.kx3ag.data.settings.ChatSettings
import com.kendoxion.kx3ag.data.settings.ContextDisplay
import com.kendoxion.kx3ag.data.settings.HeaderDecoration
import com.kendoxion.kx3ag.data.models.ModelCatalog
import com.kendoxion.kx3ag.data.settings.ModelSelection
import com.kendoxion.kx3ag.llm.models.ModelFamily
import com.kendoxion.kx3ag.llm.models.ReasoningEffort
import com.kendoxion.kx3ag.data.settings.SettingsRepository
import com.kendoxion.kx3ag.data.settings.SpeakReplies
import com.kendoxion.kx3ag.data.settings.TypingStyle
import com.kendoxion.kx3ag.data.settings.VoiceSettings
import com.kendoxion.kx3ag.ui.text.UiText
import com.kendoxion.kx3ag.voice.ReplySpeaker
import com.kendoxion.kx3ag.voice.SpeechSynthesizer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.withContext
import java.io.File
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import java.io.IOException

data class ChatUiState(
    val chatId: String? = null,
    val title: UiText = NEW_CHAT_TITLE,
    val agentId: String? = null,
    val agentName: String = AgentProfile.DEFAULT_AGENT_NAME,
    val modelId: String? = null,
    val selection: ModelSelection? = null,
    val modelFamily: ModelFamily? = null,
    val modelName: String? = null,
    val messages: List<ChatItem> = emptyList(),
    val showTokenUsage: Boolean = false,
    val showContext: Boolean = false,
    val attachMenu: AttachMenuStyle = AttachMenuStyle.COMPACT,
    val changesStyle: ChangesStyle = ChangesStyle.COMPACT,
    val header: ChatHeaderStyle = ChatHeaderStyle.COMPACT,
    val decoration: HeaderDecoration = HeaderDecoration.OFF,
    val contextDisplay: ContextDisplay = ContextDisplay.NUMBERS,
    val contextTokens: Int? = null,
    val contextLimit: Int = ContextMeter.DEFAULT_LIMIT,
    val customContextLimit: Int? = null,
    val typing: TypingStyle = TypingStyle(),
    val isStreaming: Boolean = false,
    val queued: List<QueuedMessage> = emptyList(),
    val pendingAttachments: List<Attachment> = emptyList(),
    val isImporting: Boolean = false,
    val look: ChatLook = ChatLook.Default,
    val focusItemId: String? = null,
    val incognito: Boolean = false,
    val blockScreenshots: Boolean = false,
    val enterToSend: Boolean = false,
    val compactSuggestAt: Int = 0,
    val isCompacting: Boolean = false,
    val canSpeak: Boolean = false,
    val compactOffer: Int? = null,
    val folderId: String? = null,
    val folderName: String? = null,
    val projectSlug: String? = null,
    val executionMode: ChatExecutionMode = ChatExecutionMode.CHAT,
    val cavemanLevel: CavemanLevel = CavemanLevel.OFF,
    val autoContinue: Boolean = false,
    val planBuilderSelection: ModelSelection? = null,
    val goal: GoalState? = null,
) {
    val projectLocation: LibraryLocation?
        get() = projectSlug?.let { LibraryLocation(LibraryRoot.AGENT, listOf(PROJECTS_ROOT_DIR, it)) }
    val isStarted: Boolean get() = chatId != null

    val context: ContextMeter? get() = contextTokens?.takeIf { showContext }?.let { ContextMeter(it, contextLimit, customContextLimit) }

    fun canSend(text: String): Boolean = (text.isNotBlank() || pendingAttachments.isNotEmpty()) && !isImporting

    companion object {
        val NEW_CHAT_TITLE = UiText.Resource(R.string.home_new_chat)
        const val PROJECTS_ROOT_DIR = "projects"
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class ChatViewModel(
    initialChatId: String?,
    focusMessageId: String?,
    private val chats: ChatRepository,
    private val runner: ConversationRunner,
    private val attachments: AttachmentStore,
    private val approvals: ToolApprovals,
    private val prompts: UserPrompts,
    private val settings: SettingsRepository,
    private val catalog: ModelCatalog,
    private val appScope: CoroutineScope,
    synthesizers: (VoiceSettings, AgentProfile) -> SpeechSynthesizer,
    private val screenNote: () -> String? = { null },
    private val incognito: Boolean = false,
    private val history: FileHistory? = null,
    private val rollback: ChangeRollback? = null,
) : ViewModel() {
    private val chatId = MutableStateFlow(initialChatId)
    private val pendingFocus = MutableStateFlow(focusMessageId)
    private val _errors = MutableStateFlow<UiText?>(null)
    private val _speechError = MutableStateFlow<String?>(null)
    private val pending = MutableStateFlow(PendingAttachments(items = restoredAttachments(initialChatId)))
    private var draftText = chats.draft(initialChatId).text
    private val pendingSelection = MutableStateFlow<ModelSelection?>(null)
    private val earlierPages = MutableStateFlow(0)
    private val offerDismissed = MutableStateFlow(false)
    private val pendingAgentId = MutableStateFlow<String?>(null)
    private val pendingFolderId = MutableStateFlow<String?>(null)
    private val activeProject = MutableStateFlow<Pair<String, String>?>(null) // (displayName, slug)
    private val _notices = MutableStateFlow<UiText?>(null)

    val errors: StateFlow<UiText?> = _errors.asStateFlow()

    val notices: StateFlow<UiText?> = _notices.asStateFlow()

    val speechError: StateFlow<String?> = _speechError.asStateFlow()

    private val appSettings = settings.settings
    private val voice = appSettings.map { it.voice }.stateIn(viewModelScope, SharingStarted.Eagerly, VoiceSettings())
    private val agents = appSettings.map { it.agents }.stateIn(viewModelScope, SharingStarted.Eagerly, AgentSettings())
    private val speaker = ReplySpeaker(viewModelScope) { synthesizers(voice.value, agents.value.forChat(state.value.agentId)) }
    private val narration = ReplyNarration(speaker)
    private var inputFromVoice = false

    val speakingId: StateFlow<String?> = speaker.speakingId

    val pendingPrompt: StateFlow<PendingPrompt?> = combine(chatId, prompts.pending) { id, asked -> id?.let(asked::get) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), null)

    val state: StateFlow<ChatUiState> = chatId
        .flatMapLatest { id ->
            if (id == null) {
                combine(appSettings, pendingSelection, pendingAgentId, pendingFolderId) { current, chosen, chosenAgentId, folderId ->
                    val agent = current.agents.resolve(chosenAgentId)
                    ChatUiState(agentId = agent.id, agentName = agent.name, folderId = folderId)
                        .withChatSettings(current.chat)
                        .withSelection(chosen ?: current.activeSelection, current.chat)
                }
            } else {
                combine(chats.observeChat(id), chats.observeBranch(id), runner.drafts, appSettings, pendingFocus) { chat, branch, drafts, current, focus ->
                    val agent = current.agents.forChat(chat?.agentId)
                    buildState(id, chat, branch, drafts[id], focus)
                        .copy(agentId = agent.id, agentName = agent.name, folderId = chat?.folderId)
                        .withChatSettings(current.chat)
                        .copy(canSpeak = current.voice.hasProviders)
                        .withSelection(chat?.selection ?: current.activeSelection, current.chat)
                }
            }
        }
        .combine(combine(chats.observeFolders(), activeProject) { folders, project -> folders to project }) { state, (folders, project) ->
            val folder = state.folderId?.let { fid -> folders.firstOrNull { it.id == fid } }
            val resolvedName = project?.first ?: folder?.name
            val resolvedSlug = project?.second ?: folder?.name?.let(::projectSlugFor)
            state.copy(folderName = resolvedName, projectSlug = resolvedSlug)
        }
        .combine(runner.queues) { state, queues -> state.copy(queued = queues[state.chatId].orEmpty()) }
        .combine(runner.goals) { state, goals -> state.copy(goal = state.chatId?.let(goals::get)) }
        .combine(runner.compacting) { state, busy -> state.copy(isCompacting = state.chatId in busy) }
        .combine(earlierPages) { state, pages ->
            val shown = ChatTimeline.paginate(state.messages, pages, state.focusItemId)
            state.copy(messages = if (state.isCompacting) shown + ChatItem.Compaction(COMPACTING_ID, null, null) else shown)
        }
        .combine(offerDismissed) { state, dismissed -> state.withOffer(dismissed) }
        .combine(pending) { state, attached -> state.copy(pendingAttachments = attached.items, isImporting = attached.importing > 0, incognito = incognito) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), ChatUiState(chatId = initialChatId))

    val changes: StateFlow<Map<String, ReplyChanges>> = chatId
        .flatMapLatest { id ->
            val log = history
            if (id == null || log == null) {
                flowOf(emptyMap())
            } else {
                combine(state.map { replyCallIds(it.messages) }.distinctUntilChanged(), log.observe(id)) { calls, revisions -> log.replyChanges(calls, revisions) }
            }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), emptyMap())

    private fun replyCallIds(messages: List<ChatItem>): Map<String, Set<String>> =
        messages.filterIsInstance<ChatItem.Reply>().associate { reply -> reply.id to callIdsOf(reply) }.filterValues { it.isNotEmpty() }

    private fun callIdsOf(reply: ChatItem.Reply): Set<String> =
        reply.parts.filterIsInstance<ReplyPart.Work>().flatMap { work -> work.calls.map { it.id } }.toSet()

    suspend fun diffOf(change: FileChange): List<DiffLine>? = history?.diff(change)

    suspend fun planChanges(files: List<FileChange>, direction: ChangeDirection): List<ChangePlan> =
        rollback?.plan(files, direction, fileScope()).orEmpty()

    suspend fun applyChanges(plans: List<ChangePlan>, overwrite: Set<String>, direction: ChangeDirection) {
        val outcomes = rollback?.apply(plans, overwrite, direction, fileScope()).orEmpty()
        reportUnfinished(outcomes)
    }

    private suspend fun fileScope() = settings.current().tools.access.files

    private fun reportUnfinished(outcomes: List<ChangeOutcome>) {
        val unfinished = outcomes.count { it !is ChangeOutcome.Done }
        if (unfinished > 0) _errors.value = UiText.Resource(R.string.changes_not_restored, listOf(unfinished))
    }

    suspend fun changesAfter(messageId: String): ReplyChanges? {
        val id = chatId.value ?: return null
        val log = history ?: return null
        val callIds = state.value.messages.dropWhile { it.id != messageId }.drop(1)
            .filterIsInstance<ChatItem.Reply>().flatMap { callIdsOf(it) }.toSet()
        if (callIds.isEmpty()) return null
        return log.replyChanges(mapOf(AFTER_EDIT to callIds), log.observe(id).first())[AFTER_EDIT]
    }

    private suspend fun undoFilesAfter(messageId: String) {
        val live = changesAfter(messageId)?.files.orEmpty().filterNot { it.rolledBack }
        if (live.isEmpty()) return
        applyChanges(planChanges(live, ChangeDirection.UNDO), emptySet(), ChangeDirection.UNDO)
    }

    fun revert(messageId: String, restoreFiles: Boolean, onReverted: (String) -> Unit) {
        val id = chatId.value ?: return
        val message = state.value.messages.firstOrNull { it.id == messageId } as? ChatItem.User ?: return
        viewModelScope.launch {
            runner.cancelAndWait(id)
            if (restoreFiles) undoFilesAfter(messageId)
            chats.revertBefore(id, messageId)
            pending.update { it.copy(items = it.items + message.attachments) }
            persistDraft()
            onReverted(message.content)
        }
    }

    init {
        viewModelScope.launch {
            state.map { it.messages.lastOrNull() as? ChatItem.Reply }.filterNotNull().distinctUntilChanged().collect(narration::onLatest)
        }
        viewModelScope.launch {
            speaker.failures.collect { _speechError.value = it }
        }
        viewModelScope.launch {
            runner.compactFailures.collect { if (it.chatId == chatId.value) _errors.value = UiText.Resource(R.string.chat_compact_failed, listOf(it.reason)) }
        }
        viewModelScope.launch {
            runner.routeNotices.collect { notice ->
                if (notice.chatId == chatId.value) {
                    val ev = notice.event
                    _notices.value = if (ev.isKeyRotationOnly) {
                        UiText.Resource(R.string.chat_key_rotated_notice, listOf(ev.httpCode, ev.toKeyIndex + 1))
                    } else {
                        UiText.Resource(R.string.chat_fallback_switched_notice, listOf(ev.httpCode, ModelDisplayName.short(ev.toModelId)))
                    }
                }
            }
        }
    }

    fun compact() {
        val id = chatId.value ?: return
        if (state.value.isStreaming || state.value.isCompacting) return
        runner.compact(id)
    }

    fun dismissCompactOffer() {
        offerDismissed.value = true
    }

    fun loadEarlier() = earlierPages.update { it + 1 }

    private fun ChatUiState.withOffer(dismissed: Boolean) = copy(
        compactOffer = contextTokens?.takeIf { used ->
            isStarted && !dismissed && !isStreaming && !isCompacting && compactSuggestAt > 0 && used >= compactSuggestAt
        },
    )

    fun noteDictation() {
        inputFromVoice = true
    }

    fun send(text: String) {
        val current = pending.value
        if ((text.isBlank() && current.items.isEmpty()) || current.importing > 0) return
        val attached = pending.value.items
        pending.update { it.copy(items = emptyList()) }
        if (shouldNarrate(fromVoice = inputFromVoice)) narration.arm(latestReplyId())
        inputFromVoice = false
        viewModelScope.launch {
            val id = chatId.value
            try {
                if (id == null) {
                    val created = runner.startChat(text, attached, pendingSelection.value, state.value.agentId, screenNote())
                    pendingFolderId.value?.let { fid -> chats.moveToFolder(listOf(created.id), fid) }
                    chatId.value = created.id
                } else {
                    runner.send(id, text, attached)
                }
            } catch (e: NoModelConfiguredException) {
                pending.update { it.copy(items = attached + it.items) }
                persistDraft()
                _errors.value = UiText.Resource(R.string.chat_error_no_model)
            }
        }
    }

    fun edit(messageId: String, text: String, undoFiles: Boolean = false) {
        val id = chatId.value ?: return
        if (pending.value.importing > 0) return
        val added = pending.value.items
        pending.update { it.copy(items = emptyList()) }
        if (shouldNarrate(fromVoice = inputFromVoice)) narration.arm(latestReplyId())
        inputFromVoice = false
        viewModelScope.launch {
            if (undoFiles) undoFilesAfter(messageId)
            runner.edit(id, messageId, text, added)
        }
    }

    fun selectVersion(messageId: String) {
        val id = chatId.value ?: return
        viewModelScope.launch { chats.selectVersion(id, messageId) }
    }

    suspend fun contextBreakdown(): ContextBreakdown? {
        val id = chatId.value ?: return null
        val used = state.value.contextTokens ?: return null
        return runner.previewPrompt(id)?.let { ContextBreakdown.of(it.turns, it.tools, used) }
    }

    fun setContextWindow(tokens: Int?) {
        val selection = state.value.selection ?: return
        appScope.launch { settings.updateChat { it.withContextWindow(selection, tokens) } }
    }

    fun fork(reply: ChatItem.Reply, title: String, onForked: (String) -> Unit) {
        val id = chatId.value ?: return
        viewModelScope.launch { chats.fork(id, reply.id, title)?.let { onForked(it.id) } }
    }

    fun draft(): String = draftText

    fun saveDraft(text: String) {
        draftText = text
        persistDraft()
    }

    private fun persistDraft() = chats.saveDraft(chatId.value, draftText, pending.value.items)

    private fun restoredAttachments(id: String?): List<Attachment> =
        chats.draft(id).attachments.filter { attachments.file(it).exists() }

    fun rename(title: String) {
        val id = chatId.value ?: return
        viewModelScope.launch { chats.renameByUser(id, title) }
    }

    fun setLook(look: ChatLook) {
        val id = chatId.value ?: return
        viewModelScope.launch { chats.setLook(id, look) }
    }

    fun createProjectFolder(name: String, look: FolderLook, workspaceRoot: File) {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) return
        viewModelScope.launch {
            val slug = projectSlugFor(trimmed)
            val createdDir = withContext(Dispatchers.IO) {
                val projectDir = File(File(workspaceRoot, ChatUiState.PROJECTS_ROOT_DIR), slug)
                projectDir.mkdirs()
                val readme = File(projectDir, "README.md")
                if (!readme.exists()) {
                    runCatching { readme.writeText("# $trimmed\n\nProject folder created inside InvokerKX3 chat.\n") }
                }
                projectDir
            }
            val folder = if (!incognito) {
                chats.createFolder(trimmed, look).also { created ->
                    val currentId = chatId.value
                    if (currentId != null) {
                        chats.moveToFolder(listOf(currentId), created.id)
                    } else {
                        pendingFolderId.value = created.id
                    }
                }
            } else {
                null
            }
            val folderLabel = folder?.name ?: trimmed
            activeProject.value = folderLabel to slug
            _notices.value = UiText.Resource(R.string.chat_project_folder_created, listOf(folderLabel, createdDir.name))
        }
    }

    fun consumeNotice() {
        _notices.value = null
    }

    fun delete() {
        if (incognito) return
        val id = chatId.value ?: return
        runner.cancel(id)
        appScope.launch { chats.trash(setOf(id)) }
    }

    fun selectModel(selection: ModelSelection) {
        val id = chatId.value
        if (id == null) pendingSelection.value = selection else viewModelScope.launch { chats.setModel(id, selection) }
        appScope.launch { settings.setActiveSelection(selection) }
    }

    fun selectAgent(agentId: String) {
        val id = chatId.value
        if (id == null) pendingAgentId.value = agentId else viewModelScope.launch { chats.setAgent(id, agentId) }
    }

    fun setExecutionMode(mode: ChatExecutionMode) {
        appScope.launch { settings.updateChat { it.copy(executionMode = mode) } }
    }

    fun setCavemanLevel(level: CavemanLevel) {
        appScope.launch { settings.updateChat { it.copy(cavemanLevel = level) } }
    }

    fun setAutoContinue(enabled: Boolean) {
        appScope.launch { settings.updateChat { it.copy(autoContinue = enabled) } }
    }

    fun setPlanBuilderModel(selection: ModelSelection?) {
        appScope.launch { settings.updateChat { it.withPlanBuilder(selection) } }
    }

    fun executePlan(useBuilderModel: Boolean) {
        viewModelScope.launch {
            settings.updateChat { it.copy(executionMode = ChatExecutionMode.CODE) }
            if (useBuilderModel) {
                state.value.planBuilderSelection?.let { builder ->
                    selectModel(builder)
                }
            }
            send("Execute the approved plan above step by step, apply each change carefully, and verify the results.")
        }
    }

    fun startGoal(
        goal: String,
        maxTurns: Int = GoalLoop.DEFAULT_MAX_TURNS,
        verifyCommand: String = "",
        milestones: List<String> = emptyList(),
        keepImproving: Boolean = false,
    ) {
        val trimmed = goal.trim()
        if (trimmed.isEmpty()) return
        viewModelScope.launch {
            try {
                val targetId = runner.startGoal(
                    chatId = chatId.value,
                    goal = trimmed,
                    maxTurns = maxTurns,
                    verifyCommand = verifyCommand,
                    milestones = milestones,
                    keepImproving = keepImproving,
                    selection = pendingSelection.value,
                    agentId = state.value.agentId,
                )
                if (chatId.value == null) {
                    pendingFolderId.value?.let { fid -> chats.moveToFolder(listOf(targetId), fid) }
                    chatId.value = targetId
                }
            } catch (e: NoModelConfiguredException) {
                _errors.value = UiText.Resource(R.string.chat_error_no_model)
            }
        }
    }

    fun pauseGoal() {
        chatId.value?.let(runner::pauseGoal)
    }

    fun resumeGoal() {
        chatId.value?.let(runner::resumeGoal)
    }

    fun stopGoal() {
        chatId.value?.let(runner::stopGoal)
    }

    fun dismissGoal() {
        chatId.value?.let(runner::dismissGoal)
    }

    fun setReasoningEffort(effort: ReasoningEffort?) {
        val current = state.value.selection ?: return
        selectModel(current.copy(reasoningEffort = effort))
    }

    fun exportChat(directory: File, onReady: (ViewableFile) -> Unit) {
        val id = chatId.value ?: return
        val rawTitle = (state.value.title as? UiText.Raw)?.value.orEmpty()
        val safeName = (rawTitle.replace(Regex("[\\\\/:*?\"<>|\\n\\r]"), "_").trim().take(48).ifEmpty { "kx3-chat" }) + ".zip"
        viewModelScope.launch {
            runCatching {
                val redact = settings.current().network.secretRedactionEnabled
                withContext(Dispatchers.IO) {
                    directory.deleteRecursively()
                    directory.mkdirs()
                    File(directory, safeName).also { file -> file.outputStream().use { chats.exportTo(setOf(id), it, redactSecrets = redact) } }
                }
            }.onSuccess { onReady(ViewableFile(it, safeName, "application/zip")) }
                .onFailure { _errors.value = UiText.Resource(R.string.home_transfer_failed) }
        }
    }

    fun forkLatest(title: String, onForked: (String) -> Unit) {
        val latestReply = state.value.messages.lastOrNull { it is ChatItem.Reply } as? ChatItem.Reply ?: return
        fork(latestReply, title, onForked)
    }

    fun clearSession() {
        chatId.value?.let(runner::cancel)
        stopSpeaking()
        chatId.value = null
        draftText = ""
        pending.update { PendingAttachments() }
        persistDraft()
    }

    private fun ChatUiState.withChatSettings(chat: ChatSettings) = copy(
        showTokenUsage = chat.showTokenUsage,
        showContext = chat.showContext,
        attachMenu = chat.attachMenu,
        changesStyle = chat.changesStyle,
        header = chat.header,
        decoration = chat.decoration,
        contextDisplay = chat.contextDisplay,
        typing = chat.typing,
        blockScreenshots = chat.blockIncognitoScreenshots,
        enterToSend = chat.enterToSend,
        compactSuggestAt = chat.compactSuggestAt,
        executionMode = chat.executionMode,
        cavemanLevel = chat.cavemanLevel,
        autoContinue = chat.autoContinue,
        planBuilderSelection = chat.planBuilderSelection,
    )

    private suspend fun ChatUiState.withSelection(selection: ModelSelection?, chat: ChatSettings): ChatUiState {
        if (selection == null) return this
        val info = catalog.infoLoaded(selection.providerId, selection.modelId)
        val customLimit = chat.contextWindow(selection)
        return copy(
            selection = selection,
            modelId = selection.modelId,
            modelFamily = info.family,
            modelName = info.displayName,
            contextLimit = ContextMeter.limitFor(customLimit ?: info.contextLength),
            customContextLimit = customLimit,
        )
    }

    fun attach(uris: List<Uri>): Job = attachAll(uris) { attachments.import(it) }

    fun attachFiles(files: List<ViewableFile>): Job =
        attachAll(files) { attachments.importLocal(it.file, forModel = true, name = it.name, mimeType = it.mimeType) }

    fun attachScreenshot(jpeg: ByteArray): Job {
        val stale = pending.value.items.filter { it.name == SCREENSHOT_NAME }
        if (stale.isNotEmpty()) {
            pending.update { it.copy(items = it.items - stale.toSet()) }
            viewModelScope.launch { attachments.delete(stale) }
        }
        return attachAll(listOf(jpeg)) { attachments.importBytes(SCREENSHOT_NAME, it, forModel = true) }
    }

    private fun <T> attachAll(sources: List<T>, importer: suspend (T) -> Attachment): Job {
        sources.forEach { pending.update { it.copy(importing = it.importing + 1) } }
        return viewModelScope.launch {
            sources.map { source -> launch { attachOne(source, importer) } }.joinAll()
        }
    }

    private suspend fun <T> attachOne(source: T, importer: suspend (T) -> Attachment) {
        try {
            val attachment = importer(source)
            pending.update { it.copy(items = it.items + attachment) }
            persistDraft()
        } catch (e: AttachmentTooLargeException) {
            _errors.value = UiText.Resource(R.string.chat_attachment_too_large, listOf(e.limitMb))
        } catch (e: IOException) {
            _errors.value = UiText.Resource(R.string.chat_attachment_failed)
        } catch (e: SecurityException) {
            _errors.value = UiText.Resource(R.string.chat_attachment_failed)
        } catch (e: IllegalArgumentException) {
            _errors.value = UiText.Resource(R.string.chat_attachment_image_unreadable)
        } finally {
            pending.update { it.copy(importing = it.importing - 1) }
        }
    }

    fun removeAttachment(attachment: Attachment) {
        pending.update { it.copy(items = it.items - attachment) }
        persistDraft()
        viewModelScope.launch { attachments.delete(listOf(attachment)) }
    }

    fun stop() {
        chatId.value?.let(runner::interrupt)
        stopSpeaking()
    }

    fun recallQueued(messageId: String): String? {
        val message = chatId.value?.let { runner.withdraw(it, messageId) } ?: return null
        pending.update { it.copy(items = message.attachments + it.items) }
        persistDraft()
        return message.text
    }

    fun discardQueued(messageId: String) {
        val message = chatId.value?.let { runner.withdraw(it, messageId) } ?: return
        viewModelScope.launch { attachments.delete(message.attachments) }
    }

    fun answerPrompt(prompt: PendingPrompt, answer: PromptAnswer) = prompts.answer(prompt.id, answer)

    fun respondToApproval(call: ToolCallUi, decision: ApprovalDecision) {
        chatId.value?.let { approvals.respond(it, call.id, decision) }
    }

    fun regenerate(reply: ChatItem.Reply) {
        if (shouldNarrate(fromVoice = false)) narration.arm(latestReplyId())
        viewModelScope.launch { runner.regenerate(reply.anchor) }
    }

    fun continueReply() {
        val id = chatId.value ?: return
        if (shouldNarrate(fromVoice = false)) narration.arm(latestReplyId())
        runner.continueReply(id)
    }

    fun toggleSpeech(reply: ChatItem.Reply) {
        if (speakingId.value == reply.id) return stopSpeaking()
        narration.disarm()
        speaker.speak(reply.id, reply.spokenText())
    }

    private fun stopSpeaking() {
        narration.disarm()
        speaker.stop()
    }

    private fun shouldNarrate(fromVoice: Boolean) = when (voice.value.speakReplies) {
        SpeakReplies.NEVER -> false
        SpeakReplies.AFTER_VOICE_INPUT -> fromVoice
        SpeakReplies.ALWAYS -> true
    }

    private fun latestReplyId(): String? = (state.value.messages.lastOrNull() as? ChatItem.Reply)?.id

    fun consumeError() {
        _errors.value = null
    }

    fun consumeSpeechError() {
        _speechError.value = null
    }

    private fun buildState(id: String, chat: ChatEntity?, branch: ChatBranch, draft: StreamingDraft?, focus: String?): ChatUiState {
        val items = ChatTimeline.build(branch.messages, draft, branch.versions)
        return ChatUiState(
            chatId = id,
            title = chat?.title?.let(UiText::Raw) ?: ChatUiState.NEW_CHAT_TITLE,
            modelId = chat?.modelId,
            look = chat?.let { ChatLook.of(it.iconKey, it.colorKey, it.shapeKey) } ?: ChatLook.Default,
            messages = items,
            contextTokens = ContextMeter.usedBy(branch.messages),
            isStreaming = draft != null,
            focusItemId = focus?.let { ChatTimeline.itemFor(it, branch.messages, items) },
        )
    }

    fun focusShown() {
        pendingFocus.value = null
    }

    override fun onCleared() {
        speaker.stop()
        if (incognito) discardIncognito()
    }

    private fun discardIncognito() {
        val id = chatId.value
        val unsent = pending.value.items
        appScope.launch {
            if (id != null) {
                runner.cancelAndWait(id)
                chats.deleteForever(setOf(id))
            }
            attachments.delete(unsent)
        }
    }

    private data class PendingAttachments(val items: List<Attachment> = emptyList(), val importing: Int = 0)

    private companion object {
        const val STOP_TIMEOUT_MS = 5_000L
        const val COMPACTING_ID = "compacting"
        const val AFTER_EDIT = "after-edit"
        const val SCREENSHOT_NAME = "screenshot.jpg"

        fun projectSlugFor(name: String): String {
            val clean = name.trim().lowercase()
                .replace(Regex("[^a-z0-9а-яё_-]+"), "-")
                .trim('-', '_')
                .take(48)
            return clean.ifBlank { "project-${System.currentTimeMillis() % 10_000}" }
        }
    }
}
