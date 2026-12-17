package com.kendoxion.kx3ag

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import com.kendoxion.kx3ag.data.files.ChatSentFiles
import com.kendoxion.kx3ag.data.files.FileLibrary
import com.kendoxion.kx3ag.data.files.RemovalFallback
import com.kendoxion.kx3ag.data.chat.SearchHistory
import com.kendoxion.kx3ag.ui.haptics.HapticEngine
import com.kendoxion.kx3ag.artifacts.ArtifactStore
import com.kendoxion.kx3ag.automation.AutomationManager
import com.kendoxion.kx3ag.automation.ScheduleAutomationTool
import com.kendoxion.kx3ag.ssh.SshExecTool
import com.kendoxion.kx3ag.ssh.SshManager
import com.kendoxion.kx3ag.telegram.TelegramBridgeManager
import com.kendoxion.kx3ag.terminal.TerminalSessionManager
import com.kendoxion.kx3ag.tools.multitool.AgentBrowserTool
import com.kendoxion.kx3ag.tools.multitool.BgShellTool
import com.kendoxion.kx3ag.tools.multitool.EnvStatusTool
import com.kendoxion.kx3ag.tools.multitool.GitHubApiTool
import com.kendoxion.kx3ag.tools.multitool.GitHubTokenStore
import com.kendoxion.kx3ag.tools.multitool.GitTool
import com.kendoxion.kx3ag.tools.multitool.LogcatTool
import com.kendoxion.kx3ag.tools.multitool.NetDiagTool
import com.kendoxion.kx3ag.tools.multitool.PkgInstallTool
import com.kendoxion.kx3ag.tools.multitool.RenderArtifactTool
import com.kendoxion.kx3ag.tools.multitool.SubagentSpawnTool
import com.kendoxion.kx3ag.tools.multitool.WorkspaceCheckpointTool
import com.kendoxion.kx3ag.assistant.AssistantPresence
import com.kendoxion.kx3ag.assistant.ScreenContextStore
import com.kendoxion.kx3ag.conversation.BackgroundWorkService
import com.kendoxion.kx3ag.conversation.ChatSpace
import com.kendoxion.kx3ag.conversation.ConversationRunner
import com.kendoxion.kx3ag.conversation.GoalStore
import com.kendoxion.kx3ag.data.changes.ChangeRollback
import com.kendoxion.kx3ag.data.changes.FileHistory
import com.kendoxion.kx3ag.data.changes.FileSnapshots
import com.kendoxion.kx3ag.data.changes.RevisionBlobs
import com.kendoxion.kx3ag.system.lifecycle.AppVisibility
import com.kendoxion.kx3ag.conversation.GeneratedImages
import com.kendoxion.kx3ag.conversation.UserPrompts
import com.kendoxion.kx3ag.tools.TodoWriteTool
import com.kendoxion.kx3ag.tools.ToolOutputOverflow
import com.kendoxion.kx3ag.tools.files.EditFileTool
import com.kendoxion.kx3ag.tools.AskUserTool
import com.kendoxion.kx3ag.data.models.ModelCatalog
import com.kendoxion.kx3ag.conversation.ToolApprovals
import com.kendoxion.kx3ag.data.attachments.AttachmentStore
import com.kendoxion.kx3ag.data.backup.Kx3BackupManager
import com.kendoxion.kx3ag.data.chat.ChatDrafts
import com.kendoxion.kx3ag.tools.chats.ExportChatTool
import com.kendoxion.kx3ag.tools.chats.ListChatsTool
import com.kendoxion.kx3ag.tools.chats.ReadChatTool
import com.kendoxion.kx3ag.tools.chats.SearchMessagesTool
import com.kendoxion.kx3ag.data.updates.UpdateChecker
import com.kendoxion.kx3ag.data.chat.ChatRepository
import com.kendoxion.kx3ag.data.db.AppDatabase
import com.kendoxion.kx3ag.data.memory.MemoryMetaStore
import com.kendoxion.kx3ag.data.memory.MemoryStore
import com.kendoxion.kx3ag.llm.EmbeddingClient
import com.kendoxion.kx3ag.tools.memory.MemoryDeleteTool
import com.kendoxion.kx3ag.tools.memory.MemorySaveTool
import com.kendoxion.kx3ag.tools.memory.MemorySearchTool
import com.kendoxion.kx3ag.tools.memory.MemoryUpdateTool
import com.kendoxion.kx3ag.data.settings.AssistantSettings
import com.kendoxion.kx3ag.data.settings.ImageQuality
import com.kendoxion.kx3ag.feature.mode.ModeController
import com.kendoxion.kx3ag.data.settings.LockGuard
import com.kendoxion.kx3ag.data.settings.ShellMode
import com.kendoxion.kx3ag.data.settings.SecretCipher
import com.kendoxion.kx3ag.data.settings.SettingsRepository
import com.kendoxion.kx3ag.llm.ChatCompletionClient
import com.kendoxion.kx3ag.llm.ToolCall
import com.kendoxion.kx3ag.mcp.McpToolbox
import com.kendoxion.kx3ag.mcp.auth.McpOAuth
import com.kendoxion.kx3ag.mcp.auth.McpSignIn
import com.kendoxion.kx3ag.data.settings.McpOAuthSession
import com.kendoxion.kx3ag.llm.ModelCatalogClient
import com.kendoxion.kx3ag.local.HuggingFaceClient
import com.kendoxion.kx3ag.local.LocalLlamaEngine
import com.kendoxion.kx3ag.local.LocalModelStore
import com.kendoxion.kx3ag.data.settings.ModelSelection
import com.kendoxion.kx3ag.data.settings.ProviderProfile
import com.kendoxion.kx3ag.llm.auth.ChatGptAuthClient
import com.kendoxion.kx3ag.llm.auth.ChatGptTokenAuthorizer
import com.kendoxion.kx3ag.llm.TranscriptionClient
import com.kendoxion.kx3ag.llm.VoiceListClient
import com.kendoxion.kx3ag.net.HttpClientProvider
import com.kendoxion.kx3ag.net.Kx3GatewayClient
import com.kendoxion.kx3ag.prompt.DeviceInfoProvider
import com.kendoxion.kx3ag.prompt.SystemPromptRenderer
import com.kendoxion.kx3ag.tools.ReadScreenTool
import com.kendoxion.kx3ag.system.control.PhoneControl
import com.kendoxion.kx3ag.system.control.PhoneUseSounds
import com.kendoxion.kx3ag.tools.phone.PhoneActionTool
import com.kendoxion.kx3ag.tools.phone.PhoneScreenTool
import com.kendoxion.kx3ag.system.lock.DeviceLock
import com.kendoxion.kx3ag.tools.phone.PhoneHandoffTool
import com.kendoxion.kx3ag.tools.phone.PhoneScreenshotTool
import com.kendoxion.kx3ag.tools.ShowChartTool
import com.kendoxion.kx3ag.tools.ShowDiagramTool
import com.kendoxion.kx3ag.tools.ShowUiTool
import com.kendoxion.kx3ag.tools.UseSkillTool
import com.kendoxion.kx3ag.tools.harness.AutoDebugTool
import com.kendoxion.kx3ag.tools.harness.CreateSkillTool
import com.kendoxion.kx3ag.tools.harness.DoctorTool
import com.kendoxion.kx3ag.tools.harness.GitDiffTool
import com.kendoxion.kx3ag.tools.harness.GrepFilesTool
import com.kendoxion.kx3ag.tools.harness.HttpRequestTool
import com.kendoxion.kx3ag.tools.harness.IndexProjectTool
import com.kendoxion.kx3ag.tools.harness.ProgressTrackerTool
import com.kendoxion.kx3ag.skills.SkillInstaller
import com.kendoxion.kx3ag.skills.SkillSearchClient
import com.kendoxion.kx3ag.skills.SkillStore
import com.kendoxion.kx3ag.tools.system.RunCommandTool
import com.kendoxion.kx3ag.tools.system.StopCommandTool
import com.kendoxion.kx3ag.tools.system.RunPythonTool
import com.kendoxion.kx3ag.system.health.DeviceHealth
import com.kendoxion.kx3ag.system.health.NetworkWatch
import com.kendoxion.kx3ag.system.health.WorkKeepAlive
import com.kendoxion.kx3ag.system.shell.AccessStatus
import com.kendoxion.kx3ag.system.shell.ShellAccess
import com.kendoxion.kx3ag.tools.ToolRegistry
import com.kendoxion.kx3ag.data.reminders.ReminderRepository
import com.kendoxion.kx3ag.system.reminders.ClockApp
import com.kendoxion.kx3ag.system.reminders.ReminderAlarms
import com.kendoxion.kx3ag.tools.reminders.CancelReminderTool
import com.kendoxion.kx3ag.tools.reminders.ListRemindersTool
import com.kendoxion.kx3ag.tools.reminders.SetAlarmTool
import com.kendoxion.kx3ag.tools.reminders.SetReminderTool
import com.kendoxion.kx3ag.tools.reminders.SetTimerTool
import com.kendoxion.kx3ag.system.files.DeviceFiles
import com.kendoxion.kx3ag.system.files.ShellRemoval
import com.kendoxion.kx3ag.system.python.PythonRuntime
import com.kendoxion.kx3ag.tools.files.ListFilesTool
import com.kendoxion.kx3ag.tools.files.ReadFileTool
import com.kendoxion.kx3ag.tools.files.SendFilesTool
import com.kendoxion.kx3ag.tools.files.WriteFileTool
import com.kendoxion.kx3ag.tools.weather.WeatherTool
import com.kendoxion.kx3ag.tools.web.PageFetcher
import com.kendoxion.kx3ag.tools.web.ReadWebpageTool
import com.kendoxion.kx3ag.tools.web.WebSearchTool
import com.kendoxion.kx3ag.tools.web.WebSearcher
import com.kendoxion.kx3ag.data.settings.AgentProfile
import com.kendoxion.kx3ag.data.settings.VoiceSettings
import com.kendoxion.kx3ag.data.media.InlineMedia
import com.kendoxion.kx3ag.voice.ProviderSpeechSynthesizer
import com.kendoxion.kx3ag.voice.SpeechSynthesizer
import com.kendoxion.kx3ag.voice.SystemSpeechSynthesizer
import com.kendoxion.kx3ag.voice.VoicePreviewPlayer
import com.kendoxion.kx3ag.voice.VoiceRecorder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import java.io.File

class AppContainer(context: Context) {
    val appContext: Context = context.applicationContext
    val applicationScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val visibility = AppVisibility()
    val assistant = AssistantPresence()

    private val secretCipher = SecretCipher()
    val settings = SettingsRepository(context, secretCipher, applicationScope)
    val mode = ModeController(settings)
    val assistantSettings: StateFlow<AssistantSettings?> = settings.settings.map { it.assistant }.distinctUntilChanged()
        .stateIn(applicationScope, SharingStarted.Eagerly, null)
    val hapticEngine = HapticEngine(appContext)
    val httpClients = HttpClientProvider(settings.networkSettings, applicationScope)
    val gateway = Kx3GatewayClient(httpClients)

    private val database = AppDatabase.build(context)
    private val imageQuality: suspend () -> ImageQuality = { settings.settings.first().chat.imageQuality }
    val attachments = AttachmentStore(context, imageQuality = imageQuality)
    val chats = ChatRepository(database.chatDao(), database.messageDao(), database.folderDao(), attachments, ChatDrafts(appContext), forgetChanges = { fileHistory.forget(it) })
    private val incognitoDirectory = File(appContext.cacheDir, INCOGNITO_DIR)
    private val incognitoDatabase by lazy { AppDatabase.buildInMemory(appContext) }
    private val incognitoAttachments by lazy { AttachmentStore(appContext, incognitoDirectory, imageQuality) }
    private val incognitoChats by lazy {
        ChatRepository(
            incognitoDatabase.chatDao(), incognitoDatabase.messageDao(), incognitoDatabase.folderDao(), incognitoAttachments, ChatDrafts(appContext, persisted = false),
        )
    }
    val searchHistory = SearchHistory(appContext)
    val reminders = ReminderRepository(database.reminderDao(), ReminderAlarms(appContext))
    val memoryMeta = MemoryMetaStore(File(appContext.filesDir, MEMORY_META_FILE))
    val memories = MemoryStore(database.memoryDao(), EmbeddingClient(httpClients), settings.settings.map { it.tools.memory }, metaStore = memoryMeta)

    private val networkWatch = NetworkWatch(appContext)
    val health = DeviceHealth(appContext, networkWatch, { visibility.isVisible.value }, { BackgroundWorkService.running })
    val keepAlive = WorkKeepAlive(appContext, networkWatch, health)

    val chatGptAuth = ChatGptAuthClient(httpClients)
    private val chatGptAuthorizer = ChatGptTokenAuthorizer(settings, chatGptAuth)
    val skills = SkillStore(File(appContext.filesDir, SKILLS_DIR))
    val skillInstaller = SkillInstaller(httpClients, skills)
    val skillSearch by lazy { SkillSearchClient(httpClients) }
    val hfClient = HuggingFaceClient(httpClients)
    val localModels = LocalModelStore(
        context = appContext,
        httpClients = httpClients,
        scope = applicationScope,
        onModelReady = { installed ->
            val current = settings.current()
            if (current.provider(ProviderProfile.LOCAL_PROVIDER_ID) == null) {
                settings.upsertProvider(ProviderProfile.localDefault())
            }
            if (current.activeSelection == null) {
                settings.setActiveSelection(ModelSelection(ProviderProfile.LOCAL_PROVIDER_ID, installed.id))
            }
        },
    )
    val localEngine = LocalLlamaEngine(appContext, localModels)
    val completions = ChatCompletionClient(httpClients, health.streamDiagnostics(), chatGptAuthorizer, localEngine)
    val modelCatalogClient = ModelCatalogClient(httpClients, chatGptAuthorizer, localModels)
    val voiceList = VoiceListClient(httpClients)
    val modelCatalog = ModelCatalog(modelCatalogClient, File(appContext.filesDir, MODEL_CATALOG_DIR))
    val transcriptions = TranscriptionClient(httpClients)
    val voicePreviews by lazy { VoicePreviewPlayer(httpClients, appContext.cacheDir, applicationScope) }
    val inlineMedia = InlineMedia(appContext, visibility, applicationScope)
    val systemPrompt = SystemPromptRenderer(DeviceInfoProvider(context))

    val screenContext = ScreenContextStore()
    val shellAccess = ShellAccess(appContext)
    private val uploads = File(appContext.filesDir, UPLOADS_DIR)
    val deviceFiles = DeviceFiles(
        workspace = shellAccess.workspace,
        attachments = attachments.directory,
        staging = File(appContext.cacheDir, FILE_STAGING_DIR),
        uploads = uploads,
        hasLegacyStorageAccess = {
            ContextCompat.checkSelfPermission(appContext, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED &&
                ContextCompat.checkSelfPermission(appContext, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
        },
    )
    private val revisionBlobs = RevisionBlobs(File(appContext.filesDir, REVISIONS_DIR))
    private val fileSnapshots = FileSnapshots(deviceFiles)
    val fileHistory = FileHistory(database.revisionDao(), revisionBlobs, fileSnapshots)
    val changeRollback = ChangeRollback(database.revisionDao(), revisionBlobs, deviceFiles, fileSnapshots)
    val library = FileLibrary(
        appContext.contentResolver,
        uploads,
        shellAccess.workspace,
        ChatSentFiles(database.messageDao(), attachments),
        removalFallback = RemovalFallback.firstOf(
            ShellRemoval(appContext.filesDir) { shellAccess.shell(ShellMode.SANDBOX) },
            ShellRemoval(appContext.filesDir) { shellAccess.privilegedShell(settings.current().tools.access) },
        ),
    )

    val python = PythonRuntime(appContext)
    val phoneControl = PhoneControl(appContext, assistant) {
        when {
            shellAccess.shizuku.status() == AccessStatus.READY -> shellAccess.shizuku
            shellAccess.root.status() == AccessStatus.READY -> shellAccess.root
            else -> null
        }
    }
    val phoneSounds = PhoneUseSounds(appContext)

    val prompts = UserPrompts()
    private val clockApp = ClockApp(appContext) { visibility.isVisible.value }
    private val mcpOAuth = McpOAuth(httpClients::current)
    val mcpSignIn = McpSignIn(mcpOAuth, settings)
    val mcp = McpToolbox(httpClients, attachments, prompts, mcpOAuth, ::saveMcpSession, applicationScope)

    private val isRedactionEnabled: suspend () -> Boolean = { settings.current().network.secretRedactionEnabled }

    val doctorTool = DoctorTool(settings, gateway, python, shellAccess, mcp, chats, memories, isRedactionEnabled)

    val terminals = TerminalSessionManager(shellAccess, applicationScope)
    val artifacts = ArtifactStore(File(appContext.filesDir, ARTIFACTS_DIR))
    val sshManager = SshManager(File(appContext.filesDir, SSH_PROFILES_FILE), secretCipher)
    val telegramBridge = TelegramBridgeManager(File(appContext.filesDir, TELEGRAM_CONFIG_FILE), secretCipher, httpClients)
    val githubTokens = GitHubTokenStore(File(appContext.filesDir, GITHUB_TOKEN_FILE), secretCipher)
    val automations = AutomationManager(
        storeFile = File(appContext.filesDir, AUTOMATIONS_FILE),
        shellAccess = shellAccess,
        settings = settings,
        completions = completions,
        scope = applicationScope,
        isRedactionEnabled = isRedactionEnabled,
    )

    val tools = ToolRegistry(
        listOf(
            WebSearchTool(WebSearcher(httpClients)),
            ReadWebpageTool(PageFetcher(httpClients)),
            WeatherTool(httpClients),
            ReadScreenTool(screenContext),
            PhoneScreenTool(phoneControl),
            PhoneScreenshotTool(phoneControl, attachments),
            PhoneActionTool(phoneControl, attachments),
            PhoneHandoffTool(phoneControl, prompts, phoneSounds, appContext),
            ShowUiTool(),
            ShowChartTool(),
            ShowDiagramTool(),
            AskUserTool(prompts),
            UseSkillTool(skills),
            CreateSkillTool(skills),
            TodoWriteTool(),
            ProgressTrackerTool(deviceFiles),
            AutoDebugTool(deviceFiles, isRedactionEnabled),
            doctorTool,
            MemorySaveTool(memories),
            MemoryUpdateTool(memories),
            MemoryDeleteTool(memories),
            MemorySearchTool(memories),
            RunCommandTool(shellAccess, isRedactionEnabled),
            StopCommandTool(),
            RunPythonTool(python, shellAccess.workspace, phoneControl, isRedactionEnabled),
            ListFilesTool(deviceFiles),
            IndexProjectTool(deviceFiles),
            GrepFilesTool(deviceFiles),
            GitDiffTool(deviceFiles, shellAccess),
            ReadFileTool(deviceFiles, attachments),
            WriteFileTool(deviceFiles, fileHistory),
            EditFileTool(deviceFiles, fileHistory),
            SendFilesTool(deviceFiles, attachments),
            HttpRequestTool(httpClients, isRedactionEnabled),
            SetReminderTool(reminders),
            ListRemindersTool(reminders),
            CancelReminderTool(reminders),
            SetAlarmTool(clockApp),
            SetTimerTool(clockApp),
            ListChatsTool(chats),
            ReadChatTool(chats),
            SearchMessagesTool(chats),
            ExportChatTool(chats, deviceFiles, isRedactionEnabled),
            PkgInstallTool(shellAccess, isRedactionEnabled),
            BgShellTool(terminals, isRedactionEnabled),
            EnvStatusTool(shellAccess, localModels, localEngine, terminals),
            RenderArtifactTool(artifacts),
            AgentBrowserTool(httpClients, artifacts, isRedactionEnabled),
            SshExecTool(sshManager, isRedactionEnabled),
            ScheduleAutomationTool(automations),
            GitTool(shellAccess, isRedactionEnabled),
            GitHubApiTool(httpClients, githubTokens, isRedactionEnabled),
            LogcatTool(shellAccess, isRedactionEnabled),
            NetDiagTool(),
            WorkspaceCheckpointTool(shellAccess.workspace, File(appContext.filesDir, CHECKPOINTS_DIR)),
            SubagentSpawnTool(settings, completions),
        ),
        sources = listOf(mcp),
        overflow = ToolOutputOverflow(File(shellAccess.workspace, ToolOutputOverflow.DIRECTORY)),
    )

    private suspend fun saveMcpSession(serverId: String, session: McpOAuthSession) = settings.updateTools { tools ->
        tools.copy(mcpServers = tools.mcpServers.map { if (it.id == serverId) it.copy(oauth = session) else it })
    }

    fun newVoiceRecorder() = VoiceRecorder(appContext)

    fun newSpeechSynthesizer(voice: VoiceSettings, agent: AgentProfile): SpeechSynthesizer {
        val provider = voice.speechProviderFor(agent.voice)
        return if (provider != null) {
            ProviderSpeechSynthesizer(httpClients, provider, appContext.cacheDir)
        } else {
            SystemSpeechSynthesizer(appContext, voice.language)
        }
    }

    val updates by lazy {
        UpdateChecker(httpClients, BuildConfig.VERSION_NAME) {
            settings.current().cloud.updateUrl()
        }
    }

    val approvals = ToolApprovals()

    val deviceLock = DeviceLock(appContext, { assistantSettings.value?.lockGuard ?: LockGuard.BIOMETRIC })

    val goalStore = GoalStore(File(File(appContext.filesDir, GOALS_DIR), "goals.json"))

    val backupManager = Kx3BackupManager(chats, settings, memories, skills)

    private val goalVerifyRunner: suspend (String) -> Pair<Int?, String> = { command ->
        val mode = settings.current().tools.access.shell
        val res = shellAccess.shell(mode).run(command, 60_000L)
        val combined = listOf(res.stdout, res.stderr).filter { it.isNotBlank() }.joinToString("\n")
        res.exitCode to combined
    }

    val conversations = ConversationRunner(
        chats, settings, completions, systemPrompt, tools, attachments, approvals, prompts,
        modelCatalog, GeneratedImages(attachments, httpClients), memories, skills, applicationScope, deviceLock,
        goalStore = goalStore,
        verifyRunner = goalVerifyRunner,
    )

    private val incognitoConversations by lazy {
        ConversationRunner(
            incognitoChats, settings, completions, systemPrompt, tools, incognitoAttachments, approvals, prompts,
            modelCatalog, GeneratedImages(incognitoAttachments, httpClients), memories, skills, applicationScope, deviceLock, incognito = true,
        ).also(::observeForegroundActivity)
    }

    fun chatSpace(incognito: Boolean): ChatSpace =
        if (incognito) ChatSpace(incognitoChats, incognitoConversations, incognitoAttachments) else ChatSpace(chats, conversations, attachments)

    private fun observeForegroundActivity(runner: ConversationRunner) {
        applicationScope.launch {
            runner.activity.map { it.isNotEmpty() }.distinctUntilChanged().collect { busy ->
                if (busy) withContext(Dispatchers.Main) { BackgroundWorkService.start(appContext) }
            }
        }
    }

    init {
        applicationScope.launch {
            settings.settings.map { it.tools.mcpServers }.distinctUntilChanged().collect(mcp::sync)
        }
        applicationScope.launch {
            settings.settings.map { it.tools.phoneUse }.distinctUntilChanged().collect { phoneControl.session.settings.value = it }
        }
        applicationScope.launch {
            conversations.drafts.collect { drafts ->
                drafts.forEach { (chatId, draft) ->
                    val awaiting = draft.toolCalls.firstOrNull { it.id == draft.awaitingCallId }
                    if (awaiting != null && awaiting.drivesPhone()) phoneControl.session.begin(chatId)
                }
                val active = phoneControl.session.chatId.value
                if (active != null && active !in drafts) phoneControl.session.end()
            }
        }
        observeForegroundActivity(conversations)
        applicationScope.launch(Dispatchers.IO) { incognitoDirectory.deleteRecursively() }
    }

    private fun ToolCall.drivesPhone(): Boolean = name in PHONE_TOOLS || (name == RunPythonTool.NAME && runCatching { RunPythonTool.usesPhone(Json.parseToJsonElement(arguments).jsonObject) }.getOrDefault(false))

    private companion object {
        val PHONE_TOOLS = setOf(PhoneScreenTool.NAME, PhoneScreenshotTool.NAME, PhoneActionTool.NAME, PhoneHandoffTool.NAME)
        const val FILE_STAGING_DIR = "file-staging"
        const val UPLOADS_DIR = "uploads"
        const val REVISIONS_DIR = "revisions"
        const val MODEL_CATALOG_DIR = "model-catalog"
        const val SKILLS_DIR = "skills"
        const val GOALS_DIR = "goals"
        const val MEMORY_META_FILE = "memory_meta.json"
        const val INCOGNITO_DIR = "incognito"
        const val ARTIFACTS_DIR = "artifacts"
        const val CHECKPOINTS_DIR = "checkpoints"
        const val SSH_PROFILES_FILE = "ssh_profiles.enc"
        const val TELEGRAM_CONFIG_FILE = "telegram_config.enc"
        const val GITHUB_TOKEN_FILE = "github_token.enc"
        const val AUTOMATIONS_FILE = "automations.json"
    }
}
