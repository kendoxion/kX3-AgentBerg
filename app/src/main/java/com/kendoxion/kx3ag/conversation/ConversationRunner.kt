package com.kendoxion.kx3ag.conversation

import com.kendoxion.kx3ag.ui.text.QuoteMarks
import android.util.Log
import com.kendoxion.kx3ag.data.attachments.Attachment
import com.kendoxion.kx3ag.data.attachments.AttachmentContent
import com.kendoxion.kx3ag.data.attachments.AttachmentStore
import com.kendoxion.kx3ag.data.chat.ChatRepository
import com.kendoxion.kx3ag.data.db.ChatEntity
import com.kendoxion.kx3ag.data.db.MessageEntity
import com.kendoxion.kx3ag.data.db.MessageRole
import com.kendoxion.kx3ag.data.db.MessageStatus
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.AppSettings
import com.kendoxion.kx3ag.data.settings.ChatExecutionMode
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import com.kendoxion.kx3ag.data.settings.SettingsRepository
import com.kendoxion.kx3ag.data.settings.ToolPermission
import com.kendoxion.kx3ag.data.settings.ToolSettings
import com.kendoxion.kx3ag.llm.ChatCompletionClient
import com.kendoxion.kx3ag.llm.ChatTurn
import com.kendoxion.kx3ag.llm.CompletionOptions
import com.kendoxion.kx3ag.llm.models.ModelFamily
import com.kendoxion.kx3ag.prompt.PromptLayer
import com.kendoxion.kx3ag.llm.models.ModelInfo
import com.kendoxion.kx3ag.llm.models.ModelOutput
import com.kendoxion.kx3ag.llm.models.ReasoningEffort
import com.kendoxion.kx3ag.data.models.ModelCatalog
import com.kendoxion.kx3ag.data.settings.ModelSelection
import com.kendoxion.kx3ag.llm.CompletionEvent
import com.kendoxion.kx3ag.llm.CompletionRouter
import com.kendoxion.kx3ag.llm.ProviderException
import com.kendoxion.kx3ag.llm.RouteSwitchEvent
import com.kendoxion.kx3ag.llm.isOfficialOpenAi
import com.kendoxion.kx3ag.data.settings.ApiFormat
import com.kendoxion.kx3ag.data.settings.EngineModeSwitcher
import com.kendoxion.kx3ag.llm.ReasoningBlock
import com.kendoxion.kx3ag.llm.STREAM_LOG_TAG
import com.kendoxion.kx3ag.llm.ReasoningTrace
import com.kendoxion.kx3ag.llm.ToolCall
import com.kendoxion.kx3ag.llm.ToolCallAccumulator
import com.kendoxion.kx3ag.llm.TokenUsage
import com.kendoxion.kx3ag.llm.ToolSpec
import com.kendoxion.kx3ag.llm.carriesReasoning
import com.kendoxion.kx3ag.llm.promptFingerprint
import com.kendoxion.kx3ag.llm.rejectsReplayedReasoning
import com.kendoxion.kx3ag.llm.withoutReasoning
import com.kendoxion.kx3ag.prompt.ExecutionModeDirectives
import com.kendoxion.kx3ag.prompt.SystemPromptRenderer
import com.kendoxion.kx3ag.tools.SecretRedactor
import com.kendoxion.kx3ag.tools.ToolContext
import com.kendoxion.kx3ag.tools.ToolOutcome
import com.kendoxion.kx3ag.tools.ToolRegistry
import com.kendoxion.kx3ag.tools.system.BackgroundCommands
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import com.kendoxion.kx3ag.data.memory.MemoryStore
import com.kendoxion.kx3ag.skills.Skill
import com.kendoxion.kx3ag.skills.SkillStore
import com.kendoxion.kx3ag.tools.UseSkillTool

class ConversationRunner(
    private val chats: ChatRepository,
    private val settings: SettingsRepository,
    private val completions: ChatCompletionClient,
    private val systemPrompt: SystemPromptRenderer,
    private val tools: ToolRegistry,
    private val attachments: AttachmentStore,
    private val approvals: ToolApprovals,
    private val prompts: UserPrompts,
    private val catalog: ModelCatalog,
    private val generatedImages: GeneratedImages,
    private val memories: MemoryStore,
    private val skills: SkillStore,
    private val scope: CoroutineScope,
    private val gate: ToolGate = ToolGate.Open,
    private val incognito: Boolean = false,
    private val clock: () -> Long = System::currentTimeMillis,
    private val goalStore: GoalStore? = null,
    private val verifyRunner: (suspend (command: String) -> Pair<Int?, String>)? = null,
) {
    private val jobs = ConcurrentHashMap<String, Job>()
    private val titler = ChatTitler(chats, completions, catalog)
    private val _drafts = MutableStateFlow<Map<String, StreamingDraft>>(emptyMap())
    private val queueLock = Any()
    private val _queues = MutableStateFlow<Map<String, List<QueuedMessage>>>(emptyMap())
    private val background = BackgroundCommands(scope)

    private val _compacting = MutableStateFlow<Set<String>>(emptySet())
    private val _compactFailures = MutableSharedFlow<CompactFailure>(extraBufferCapacity = 1)
    private val _routeNotices = MutableSharedFlow<RouteSwitchNotice>(extraBufferCapacity = 4)
    private val router = CompletionRouter()
    private val emptyGoals = MutableStateFlow<Map<String, GoalState>>(emptyMap())

    val drafts: StateFlow<Map<String, StreamingDraft>> = _drafts.asStateFlow()

    val compacting: StateFlow<Set<String>> = _compacting.asStateFlow()

    val compactFailures: SharedFlow<CompactFailure> = _compactFailures.asSharedFlow()

    val routeNotices: SharedFlow<RouteSwitchNotice> = _routeNotices.asSharedFlow()

    val queues: StateFlow<Map<String, List<QueuedMessage>>> = _queues.asStateFlow()

    val goals: StateFlow<Map<String, GoalState>> = goalStore?.states ?: emptyGoals.asStateFlow()

    val activity: Flow<Map<String, ChatActivity>> = combine(_drafts, prompts.pending, background.running) { drafts, asked, backgrounded ->
        (drafts.keys + backgrounded).associateWith { chatId ->
            if (drafts[chatId]?.awaitingCallId != null || chatId in asked) ChatActivity.NEEDS_INPUT else ChatActivity.WORKING
        }
    }.distinctUntilChanged()

    init {
        scope.launch { chats.recoverInterruptedStreams() }
        scope.launch { background.finished.collect(::receiveBackgroundReport) }
    }

    private suspend fun receiveBackgroundReport(report: BackgroundCommands.Report) {
        if (chats.chat(report.chatId) != null) {
            val redact = settings.current().network.secretRedactionEnabled
            send(report.chatId, SecretRedactor.redact(report.text, redact), emptyList(), countForProfile = false)
        }
    }

    suspend fun startGoal(
        chatId: String?,
        goal: String,
        maxTurns: Int = GoalLoop.DEFAULT_MAX_TURNS,
        verifyCommand: String = "",
        milestones: List<String> = emptyList(),
        keepImproving: Boolean = false,
        selection: ModelSelection? = null,
        agentId: String? = null,
    ): String {
        val current = settings.current()
        val chosen = selection ?: current.activeSelection ?: throw NoModelConfiguredException()
        val targetChatId = chatId ?: chats.createChat(titleFrom("/goal $goal", emptyList()), chosen, current.agent(agentId).id).id
        val state = GoalLoop.start(
            chatId = targetChatId,
            goal = goal,
            maxTurns = maxTurns,
            verifyCommand = verifyCommand,
            milestones = milestones,
            keepImproving = keepImproving,
            now = clock(),
        )
        goalStore?.save(state)
        send(targetChatId, GoalLoop.initialPrompt(state), emptyList())
        return targetChatId
    }

    fun pauseGoal(chatId: String) {
        val current = goalStore?.get(chatId) ?: return
        goalStore.save(GoalLoop.pause(current, clock()))
        cancel(chatId)
    }

    fun resumeGoal(chatId: String) {
        val current = goalStore?.get(chatId) ?: return
        val resumed = GoalLoop.resume(current, clock())
        goalStore.save(resumed)
        scope.launch {
            if (chats.chat(chatId) != null) {
                send(chatId, GoalLoop.continuationPrompt(resumed), emptyList(), countForProfile = false)
            }
        }
    }

    fun stopGoal(chatId: String) {
        val current = goalStore?.get(chatId)
        if (current != null) goalStore.save(GoalLoop.stop(current, clock()))
        cancel(chatId)
    }

    fun dismissGoal(chatId: String) {
        goalStore?.remove(chatId)
    }

    suspend fun startChat(
        text: String,
        attached: List<Attachment>,
        selection: ModelSelection? = null,
        agentId: String? = null,
        screenNote: String? = null,
    ): ChatEntity {
        val current = settings.current()
        val chosen = selection ?: current.activeSelection ?: throw NoModelConfiguredException()
        val chat = chats.createChat(titleFrom(text, attached), chosen, current.agent(agentId).id)
        send(chat.id, text, attached, screenNote)
        return chat
    }

    suspend fun send(
        chatId: String,
        text: String,
        attached: List<Attachment>,
        screenNote: String? = null,
        countForProfile: Boolean = true,
    ) {
        if (countForProfile) runCatching { settings.recordUserRequest() }
        if (enqueueIfBusy(chatId, QueuedMessage(UUID.randomUUID().toString(), text.trim(), attached))) return
        chats.appendUserMessage(chatId, text.trim(), attached, systemPrompt.contextNote(withSkillNote(text, screenNote)))
        launchReply(chatId)
    }

    fun withdraw(chatId: String, messageId: String): QueuedMessage? = synchronized(queueLock) {
        val queued = _queues.value[chatId].orEmpty()
        val message = queued.firstOrNull { it.id == messageId } ?: return null
        setQueue(chatId, queued - message)
        message
    }

    private fun enqueueIfBusy(chatId: String, message: QueuedMessage): Boolean = synchronized(queueLock) {
        if (!jobs.containsKey(chatId)) return false
        setQueue(chatId, _queues.value[chatId].orEmpty() + message)
        true
    }

    private fun takeQueue(chatId: String, release: Job? = null): List<QueuedMessage> = synchronized(queueLock) {
        val queued = _queues.value[chatId].orEmpty()
        if (queued.isNotEmpty()) setQueue(chatId, emptyList()) else if (release != null) jobs.remove(chatId, release)
        queued
    }

    private fun setQueue(chatId: String, messages: List<QueuedMessage>) =
        _queues.update { if (messages.isEmpty()) it - chatId else it + (chatId to messages) }

    private suspend fun appendQueued(chatId: String, queued: List<QueuedMessage>) =
        queued.forEach { chats.appendUserMessage(chatId, it.text, it.attachments, systemPrompt.contextNote(withSkillNote(it.text, null))) }

    private fun deliverQueuedLater(chatId: String, queued: List<QueuedMessage>) {
        if (queued.isEmpty()) return
        scope.launch {
            appendQueued(chatId, queued)
            launchReply(chatId)
        }
    }

    private suspend fun withSkillNote(text: String, screenNote: String?): String? {
        val invoked = skills.invoked(text)?.takeIf { tools.permission(UseSkillTool.NAME, settings.current().tools) != ToolPermission.OFF }
        val note = invoked?.let { "The user invoked the skill \"${it.name}\" with a slash command. Call use_skill with this name first and follow its instructions." }
        return listOfNotNull(screenNote, note).joinToString("\n").ifEmpty { null }
    }

    suspend fun edit(chatId: String, messageId: String, text: String, added: List<Attachment>) {
        chats.editUserMessage(messageId, text, added) ?: return
        launchReply(chatId)
    }

    suspend fun regenerate(assistantMessage: MessageEntity) {
        cancel(assistantMessage.chatId)
        val history = chats.history(assistantMessage.chatId)
        val prompt = history.lastOrNull { it.role == MessageRole.USER && it.createdAt < assistantMessage.createdAt } ?: return
        chats.truncateAfter(prompt)
        launchReply(assistantMessage.chatId)
    }

    fun continueReply(chatId: String) = launchReply(chatId, resuming = true)

    fun compact(chatId: String) {
        val job = scope.launch(start = CoroutineStart.LAZY) { runCompaction(chatId) }
        if (jobs.putIfAbsent(chatId, job) != null) return job.cancel()
        job.invokeOnCompletion { jobs.remove(chatId, job) }
        job.start()
    }

    private suspend fun runCompaction(chatId: String) {
        _compacting.update { it + chatId }
        try {
            summarize(chatId)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _compactFailures.tryEmit(CompactFailure(chatId, e.message ?: e.javaClass.simpleName))
        } finally {
            _compacting.update { it - chatId }
            deliverQueuedLater(chatId, takeQueue(chatId))
        }
    }

    private suspend fun summarize(chatId: String) {
        val current = settings.current()
        val model = resolveModel(chatId, current) ?: throw IllegalStateException(NO_MODEL_SELECTED)
        val agent = current.agents.forChat(chats.chat(chatId)?.agentId)
        val toolSettings = agent.tools(current.tools)
        tools.awaitReady()
        val info = catalog.infoLoaded(model.provider.id, model.modelId)
        val history = Compaction.effective(chats.history(chatId))
        check(history.any { it.role == MessageRole.USER || it.role == MessageRole.ASSISTANT }) { "Nothing to compact yet" }
        val turns = buildTurns(agent, toolSettings, history, continuing = "", family = info.family, visionCapable = info.traits.vision) + ChatTurn(ChatTurn.Role.USER, Compaction.INSTRUCTION)
        val options = CompletionOptions(
            reasoningEffort = null,
            reasoningControl = info.traits.reasoningControl,
            output = info.traits.output,
            explicitCaching = info.family == ModelFamily.CLAUDE,
            nativeImageTool = false,
        )
        val summary = StringBuilder()
        var usage: TokenUsage? = null
        streamResilient(chatId, current, model, turns, toolSpecsFor(info, toolSettings), options).collect { event ->
            when (event) {
                is CompletionEvent.ContentDelta -> summary.append(event.text)
                is CompletionEvent.Usage -> usage = event.usage.pricedWith(info.pricing)
                else -> Unit
            }
        }
        val text = summary.toString().trim()
        check(text.isNotEmpty()) { "The model returned an empty summary" }
        chats.appendCompaction(chatId, model.modelId, text, usage ?: estimatedUsage(turns, text))
    }

    private fun estimatedUsage(turns: List<ChatTurn>, summary: String) =
        TokenUsage(turns.sumOf { it.content.length } / CHARS_PER_TOKEN, summary.length / CHARS_PER_TOKEN)

    fun cancel(chatId: String) {
        takeQueue(chatId)
        jobs.remove(chatId)?.cancel()
    }

    fun interrupt(chatId: String) {
        val queued = takeQueue(chatId)
        jobs.remove(chatId)?.cancel()
        deliverQueuedLater(chatId, queued)
    }

    suspend fun cancelAndWait(chatId: String) {
        takeQueue(chatId)
        jobs.remove(chatId)?.cancelAndJoin()
    }

    fun cancelAll() {
        jobs.keys.toList().forEach(::cancel)
    }

    private fun launchReply(chatId: String, resuming: Boolean = false) {
        cancel(chatId)
        val job = scope.launch(start = CoroutineStart.LAZY) { generateReply(chatId, resuming) }
        jobs[chatId] = job
        job.invokeOnCompletion { jobs.remove(chatId, job) }
        job.start()
    }

    private suspend fun generateReply(chatId: String, resuming: Boolean) {
        val current = settings.current()
        val model = resolveModel(chatId, current) ?: return chats.save(errorMessage(chatId, NO_MODEL_SELECTED))
        val agent = current.agents.forChat(chats.chat(chatId)?.agentId)
        val toolSettings = agent.tools(current.tools)
        val self = currentCoroutineContext()[Job]
        try {
            var activeModel = model
            var usedHybridFallback = false
            var failedRound = if (resuming) chats.history(chatId).lastOrNull()?.takeIf(::isFailedRound) else null
            var failures = 0
            while (true) {
                when (val outcome = streamRound(chatId, activeModel, agent, toolSettings, failedRound)) {
                    is RoundOutcome.Failed -> {
                        val fallback = if (!usedHybridFallback && outcome.draft.content.isBlank()) {
                            EngineModeSwitcher.resolveHybridFallback(settings.current(), activeModel.provider.id)
                        } else {
                            null
                        }
                        if (fallback != null) {
                            usedHybridFallback = true
                            activeModel = ResolvedModel(fallback.provider, fallback.modelId, fallback.reasoningEffort)
                            failedRound = outcome.row
                            failures = 0
                            Log.i(STREAM_LOG_TAG, "Hybrid mode fallback -> ${fallback.provider.name} (${fallback.modelId})")
                            continue
                        }
                        val plan = retryPlan(outcome.failure, ++failures) ?: return
                        failedRound = outcome.row
                        waitBeforeRetry(chatId, outcome, failures, plan)
                    }
                    is RoundOutcome.Finished -> {
                        failures = 0
                        failedRound = null
                        val answered = outcome.draft.toolCalls.isEmpty()
                        val endsTurn = !answered && runTools(chatId, outcome.draft, toolSettings)
                        val finishing = answered || endsTurn
                        val queued = takeQueue(chatId, release = null)
                        if (queued.isNotEmpty()) {
                            appendQueued(chatId, queued)
                        } else if (finishing) {
                            if (answered && advanceGoalIfActive(chatId, outcome.draft.content)) {
                                continue
                            }
                            if (answered) labelLater(chatId, activeModel, current)
                            if (self != null) jobs.remove(chatId, self)
                            return
                        }
                    }
                }
            }
        } finally {
            _drafts.update { drafts -> if (jobs[chatId].let { it == null || it === self }) drafts - chatId else drafts }
            deliverQueuedLater(chatId, takeQueue(chatId))
        }
    }

    private fun isFailedRound(message: MessageEntity) = message.role == MessageRole.ASSISTANT && message.status == MessageStatus.ERROR

    private suspend fun retryPlan(failure: Exception, attempt: Int): ReplyRetry.Plan? =
        ReplyRetry.plan(failure, attempt)?.takeIf { settings.current().chat.autoRetry }

    private suspend fun waitBeforeRetry(chatId: String, failed: RoundOutcome.Failed, attempt: Int, plan: ReplyRetry.Plan) {
        publish(chatId, failed.draft.copy(retry = RetryWait(attempt, plan.limit, clock() + plan.delayMs, failed.error)))
        delay(plan.delayMs)
    }

    private fun labelLater(chatId: String, model: ResolvedModel, current: AppSettings) {
        if (!incognito && current.chat.autoTitle) scope.launch { titler.labelIfNeeded(chatId, model) }
    }

    private suspend fun streamRound(
        chatId: String,
        model: ResolvedModel,
        agent: AgentProfile,
        toolSettings: ToolSettings,
        resumed: MessageEntity?,
    ): RoundOutcome {
        tools.awaitReady()
        val info = catalog.infoLoaded(model.provider.id, model.modelId)
        val traits = info.traits
        val options = CompletionOptions(
            reasoningEffort = model.reasoningEffort?.takeIf { traits.reasoning },
            reasoningControl = traits.reasoningControl,
            output = traits.output,
            explicitCaching = info.family == ModelFamily.CLAUDE,
            nativeImageTool = model.provider.format == ApiFormat.OPENAI_RESPONSES && model.provider.isOfficialOpenAi,
        )
        val toolSpecs = toolSpecsFor(info, toolSettings)
        val message = resumed?.let { chats.reopen(it, model.modelId) } ?: chats.startAssistantMessage(chatId, model.modelId)
        val written = resumed?.content.orEmpty()
        val turns = buildTurns(agent, toolSettings, chats.history(chatId).filterNot { it.id == message.id }, continuing = written, family = info.family, visionCapable = traits.vision)
        val prompt = promptFingerprint(turns, toolSpecs)
        val accumulator = ToolCallAccumulator()
        val contentBuf = StringBuilder(written)
        val reasoningBuf = StringBuilder()
        var draft = StreamingDraft(message.id, content = written, reasoning = "", toolCalls = emptyList(), runningCallIds = emptySet(), awaitingCallId = null, usage = null)
        var lastPublishAt = 0L
        var dirtyText = false
        fun syncDraft(): StreamingDraft {
            if (!dirtyText) return draft
            dirtyText = false
            draft = draft.copy(content = contentBuf.toString(), reasoning = reasoningBuf.toString())
            return draft
        }
        publish(chatId, draft)
        try {
            val activeSettings = settings.current()
            streamResilient(chatId, activeSettings, model, turns, toolSpecs, options).collect { event ->
                val urgent = when (event) {
                    is CompletionEvent.ContentDelta -> {
                        contentBuf.append(event.text)
                        dirtyText = true
                        false
                    }
                    is CompletionEvent.ReasoningDelta -> {
                        reasoningBuf.append(event.text)
                        dirtyText = true
                        false
                    }
                    is CompletionEvent.ReasoningBlockDone -> {
                        draft = syncDraft().copy(reasoningBlocks = draft.reasoningBlocks + event.block)
                        true
                    }
                    is CompletionEvent.ImageOutput -> {
                        draft = syncDraft().copy(images = draft.images + event.url)
                        true
                    }
                    is CompletionEvent.ToolCallDelta -> {
                        draft = syncDraft().copy(toolCalls = accumulator.apply { add(event) }.calls())
                        true
                    }
                    is CompletionEvent.Finished -> {
                        syncDraft()
                        true
                    }
                    is CompletionEvent.Usage -> {
                        draft = syncDraft().copy(usage = event.usage.pricedWith(info.pricing))
                        true
                    }
                }
                val now = clock()
                if (urgent || now - lastPublishAt >= STREAM_PUBLISH_INTERVAL_MS) {
                    publish(chatId, syncDraft())
                    lastPublishAt = now
                }
            }
            val finalDraft = syncDraft()
            publish(chatId, finalDraft)
            persist(message, finalDraft, MessageStatus.COMPLETE, errorText = null, trace = reasoningTrace(model, prompt, finalDraft))
            return RoundOutcome.Finished(finalDraft)
        } catch (e: CancellationException) {
            val finalDraft = syncDraft()
            withContext(NonCancellable) { persist(message, finalDraft, MessageStatus.CANCELLED, errorText = null, trace = reasoningTrace(model, prompt, finalDraft)) }
            throw e
        } catch (e: Exception) {
            val finalDraft = syncDraft()
            val error = ReplyErrors.encode(e)
            return RoundOutcome.Failed(finalDraft, persist(message, finalDraft, MessageStatus.ERROR, errorText = error, trace = null), e, error)
        }
    }

    suspend fun previewPrompt(chatId: String): PromptPreview? {
        val current = settings.current()
        val model = resolveModel(chatId, current) ?: return null
        val agent = current.agents.forChat(chats.chat(chatId)?.agentId)
        val toolSettings = agent.tools(current.tools)
        tools.awaitReady()
        val info = catalog.infoLoaded(model.provider.id, model.modelId)
        return PromptPreview(buildTurns(agent, toolSettings, chats.history(chatId), continuing = "", family = info.family, visionCapable = info.traits.vision), toolSpecsFor(info, toolSettings))
    }

    private fun toolSpecsFor(info: ModelInfo, toolSettings: ToolSettings): List<ToolSpec> =
        if (info.traits.output == ModelOutput.IMAGE || info.toolUse == false) emptyList() else tools.specs(toolSettings)

    private suspend fun advanceGoalIfActive(chatId: String, assistantText: String): Boolean {
        val store = goalStore ?: return false
        val activeGoal = store.get(chatId)?.takeIf { it.status == GoalStatus.RUNNING } ?: return false
        var verifyCode: Int? = null
        var verifyOutput = ""
        val verify = verifyRunner
        if (activeGoal.verifyCommand.isNotBlank() && verify != null) {
            val result = runCatching { verify(activeGoal.verifyCommand) }.getOrNull()
            if (result != null) {
                verifyCode = result.first
                val redact = settings.current().network.secretRedactionEnabled
                verifyOutput = SecretRedactor.redact(result.second, redact)
            }
        }
        val judgment = GoalLoop.parseJudgment(assistantText, verifyCode)
        val updated = GoalLoop.advance(activeGoal, judgment, verifyCode, verifyOutput, clock())
        store.save(updated)
        if (updated.status != GoalStatus.RUNNING) return false
        chats.appendUserMessage(chatId, GoalLoop.continuationPrompt(updated), emptyList(), systemPrompt.contextNote(null))
        return true
    }

    private suspend fun runTools(chatId: String, round: StreamingDraft, toolSettings: ToolSettings): Boolean {
        val planMode = settings.current().chat.executionMode == ChatExecutionMode.PLAN
        for (call in round.toolCalls) {
            val outcome = if (planMode && ExecutionModeDirectives.isToolBlockedInPlanMode(call.name, call.arguments)) {
                ToolOutcome.error(PLAN_MODE_REFUSAL)
            } else if (isApproved(chatId, round, call, toolSettings)) {
                publish(chatId, round.copy(runningCallIds = setOf(call.id)))
                if (gate.admit(call.name)) tools.run(call, toolSettings, ToolContext(chatId, background, call.id.takeUnless { incognito })) else ToolOutcome.error(LOCKED_REFUSAL)
            } else {
                ToolOutcome.denied()
            }
            chats.appendToolResult(chatId, call.id, outcome.content, outcome.messageStatus, outcome.attachments)
        }
        return round.toolCalls.all(tools::endsTurn)
    }

    private suspend fun isApproved(chatId: String, round: StreamingDraft, call: ToolCall, settings: ToolSettings): Boolean {
        if (tools.permission(call.name, settings) != ToolPermission.ASK || approvals.isAllowedForSession(chatId, call.name)) return true
        publish(chatId, round.copy(awaitingCallId = call.id))
        return approvals.request(chatId, call)
    }

    private suspend fun buildTurns(
        agent: AgentProfile,
        toolSettings: ToolSettings,
        fullHistory: List<MessageEntity>,
        continuing: String,
        family: ModelFamily?,
        visionCapable: Boolean = true,
    ): List<ChatTurn> {
        val history = Compaction.effective(fullHistory)
        val contents = mutableMapOf<String, AttachmentContent>()
        history.flatMap { Attachment.decode(it.attachmentsJson) }.forEach { attachment ->
            attachments.contentFor(attachment, visionCapable = visionCapable)?.let { contents[attachment.id] = it }
        }
        val currentSettings = settings.current()
        val profileLevel = currentSettings.profile.status().level
        val latestUserText = history.lastOrNull { it.role == MessageRole.USER }?.content.orEmpty()
        return TurnAssembler.assemble(systemPrompt.render(
                agent,
                tools.promptNotes(toolSettings),
                if (gate.privateContextAllowed()) memories.relevantMemories(latestUserText) else emptyList(),
                activeSkills(toolSettings),
                layer = PromptLayer.text(family),
                profileLevel = profileLevel,
                executionMode = currentSettings.chat.executionMode,
                cavemanLevel = currentSettings.chat.cavemanLevel,
            ), history, contents, continuing)
    }

    private fun activeSkills(toolSettings: ToolSettings): List<Skill> =
        if (tools.permission(UseSkillTool.NAME, toolSettings) == ToolPermission.OFF) emptyList() else skills.enabled()

    private suspend fun resolveModel(chatId: String, current: AppSettings): ResolvedModel? {
        val chat = chats.chat(chatId)
        val chatProvider = current.provider(chat?.providerId)
        if (chatProvider != null && !chat?.modelId.isNullOrBlank()) {
            return ResolvedModel(chatProvider, chat.modelId, chat.reasoningEffort?.let(ReasoningEffort::fromWire))
        }
        val active = current.activeSelection ?: return null
        val provider = current.provider(active.providerId) ?: return null
        return ResolvedModel(provider, active.modelId, active.reasoningEffort)
    }

    private fun streamResilient(
        chatId: String,
        currentSettings: AppSettings,
        model: ResolvedModel,
        turns: List<ChatTurn>,
        toolSpecs: List<ToolSpec>,
        options: CompletionOptions,
    ): Flow<CompletionEvent> {
        val attempts = router.planAttempts(
            primary = model.provider,
            primaryModelId = model.modelId,
            primaryEffort = model.reasoningEffort,
            fallbackChain = currentSettings.fallbackChain,
            resolveProvider = currentSettings::provider,
        )
        return router.streamWithResilience(
            attempts = attempts,
            openStream = { attempt ->
                val resolved = ResolvedModel(attempt.providerWithKey, attempt.modelId, attempt.reasoningEffort)
                streamWithReplayFallback(resolved, turns, toolSpecs, options).retryWhileSilent(onRetry = ::logRetry)
            },
            onRouteSwitched = { event ->
                Log.i(STREAM_LOG_TAG, "Route switched on HTTP ${event.httpCode}: ${event.fromProviderName}/${event.fromModelId} -> ${event.toProviderName}/${event.toModelId} (key #${event.toKeyIndex + 1})")
                _routeNotices.tryEmit(RouteSwitchNotice(chatId, event))
            },
        )
    }

    private fun logRetry(attempt: Int, failure: ProviderException.Network, delayMs: Long) {
        Log.i(STREAM_LOG_TAG, "nothing received yet, retry $attempt in $delayMs ms after ${failure.kind}")
    }

    private fun streamWithReplayFallback(model: ResolvedModel, turns: List<ChatTurn>, toolSpecs: List<ToolSpec>, options: CompletionOptions): Flow<CompletionEvent> =
        completions.stream(model.provider, model.modelId, turns, toolSpecs, options).catch { failure ->
            if (failure !is ProviderException.Http || !failure.rejectsReplayedReasoning() || !turns.carriesReasoning()) throw failure
            emitAll(completions.stream(model.provider, model.modelId, turns.withoutReasoning(), toolSpecs, options))
        }

    private fun reasoningTrace(model: ResolvedModel, prompt: String, draft: StreamingDraft): ReasoningTrace? =
        draft.reasoningBlocks.takeIf { it.isNotEmpty() }?.let { ReasoningTrace(model.provider.format, model.modelId, prompt, it) }

    private suspend fun persist(message: MessageEntity, draft: StreamingDraft, status: MessageStatus, errorText: String?, trace: ReasoningTrace?): MessageEntity {
        val images = if (draft.images.isEmpty()) emptyList() else generatedImages.store(draft.images)
        val saved = message.copy(
            attachmentsJson = Attachment.encode(images),
            content = draft.content,
            reasoning = draft.reasoning.ifEmpty { null },
            reasoningTraceJson = trace?.let(TurnAssembler::encodeTrace),
            status = status,
            errorText = errorText,
            toolCallsJson = TurnAssembler.encodeToolCalls(draft.toolCalls),
            finishedAt = clock(),
            promptTokens = draft.usage?.promptTokens,
            completionTokens = draft.usage?.completionTokens,
            cachedTokens = draft.usage?.cachedTokens?.takeIf { it > 0 },
            costUsd = draft.usage?.costUsd,
        )
        chats.save(saved)
        return saved
    }

    private suspend fun errorMessage(chatId: String, text: String): MessageEntity =
        chats.startAssistantMessage(chatId, modelId = "").copy(status = MessageStatus.ERROR, errorText = text)

    private fun publish(chatId: String, draft: StreamingDraft) = _drafts.update { it + (chatId to draft) }

    private fun titleFrom(text: String, attached: List<Attachment>): String {
        val singleLine = QuoteMarks.plain(text).trim().replace(WHITESPACE, " ").ifEmpty { attached.firstOrNull()?.name.orEmpty() }
        return if (singleLine.length <= TITLE_MAX_CHARS) singleLine else singleLine.take(TITLE_MAX_CHARS).trimEnd() + "…"
    }

    private companion object {
        const val TITLE_MAX_CHARS = 48
        const val CHARS_PER_TOKEN = 4
        const val NO_MODEL_SELECTED = "No model selected. Add a provider in settings."
        const val LOCKED_REFUSAL = "The phone is locked and the user did not confirm it, so this tool did not run. Do not retry it; tell the user to unlock the phone or confirm when asked, then try again."
        const val PLAN_MODE_REFUSAL = "PLAN mode (read-only) is active: mutating tools and destructive shell commands are blocked. Use read-only inspection tools and present your step-by-step plan so the user can approve and execute it."
        val WHITESPACE = Regex("""\s+""")
        const val STREAM_PUBLISH_INTERVAL_MS = 32L
    }
}

private val ToolOutcome.messageStatus: MessageStatus
    get() = when {
        isDenied -> MessageStatus.CANCELLED
        isError -> MessageStatus.ERROR
        else -> MessageStatus.COMPLETE
    }

enum class ChatActivity { WORKING, NEEDS_INPUT }

class CompactFailure(val chatId: String, val reason: String)

class RouteSwitchNotice(val chatId: String, val event: RouteSwitchEvent)

data class QueuedMessage(val id: String, val text: String, val attachments: List<Attachment>)

data class StreamingDraft(
    val messageId: String,
    val content: String,
    val reasoning: String,
    val toolCalls: List<ToolCall>,
    val runningCallIds: Set<String>,
    val awaitingCallId: String?,
    val usage: TokenUsage?,
    val images: List<String> = emptyList(),
    val reasoningBlocks: List<ReasoningBlock> = emptyList(),
    val retry: RetryWait? = null,
)

data class RetryWait(val attempt: Int, val limit: Int, val resumesAt: Long, val error: String)

private sealed interface RoundOutcome {
    class Finished(val draft: StreamingDraft) : RoundOutcome

    class Failed(val draft: StreamingDraft, val row: MessageEntity, val failure: Exception, val error: String) : RoundOutcome
}

data class PromptPreview(val turns: List<ChatTurn>, val tools: List<ToolSpec>)

data class ResolvedModel(val provider: ProviderProfile, val modelId: String, val reasoningEffort: ReasoningEffort?)

class NoModelConfiguredException : IllegalStateException("Add a provider and choose a model in settings first")
