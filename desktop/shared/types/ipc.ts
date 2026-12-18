import type {
  Attachment,
  ChatEntity,
  FolderEntity,
  HarnessMode,
  MemoryEntity,
  MemoryTier,
  MessageEntity,
  ReminderEntity,
  RevisionEntity,
  SearchHit,
} from "./entities";
import type {
  ApprovalDecision,
  ApprovalRequest,
  ArtifactPayload,
  AskUserRequest,
  AskUserResponse,
  FileTreeNode,
  GatewayProbeReport,
  GatewayStatusReport,
  GitWorktreeDiffStats,
  GitWorktreeInfo,
  McpRuntimeState,
  MultiModelRunRequest,
  RevisionDiffPayload,
  SkillEntry,
  StreamDraftUpdate,
  SubagentRun,
} from "./harness";
import type {
  HookExecutionLog,
  PermissionMode,
  ScheduleCadence,
  ScheduledTask,
} from "./claudeCode";
import type {
  AppSettings,
  BgShellJobInfo,
  CuratedGgufModel,
  EngineMode,
  HfGgufFile,
  HfRepoSummary,
  InstalledLocalModel,
  LinuxBootstrapState,
  LinuxPackagePackId,
  LocalDownloadTask,
  LocalEngineSettings,
  LocalGpuBackend,
  LocalRuntimeInstallProgress,
  LocalRuntimeStatus,
  McpServerConfig,
  ModelDescriptor,
  ModelSelection,
  ProviderProfile,
  SshServerConfig,
  SystemToolchainProbe,
  TelegramBridgeConfig,
  TelegramBridgeStatus,
  VpnNodeConfig,
  VpnSettings,
  WorkspaceCheckpointInfo,
} from "./settings";

export interface Kx3DesktopApi {
  window: {
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<boolean>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    setZoomFactor: (factor: number) => void;
    getZoomFactor: () => number;
    openExternal: (url: string) => Promise<void>;
    showInFolder: (filePath: string) => Promise<void>;
    openFolderPath: (dirPath: string) => Promise<void>;
    pickDirectory: () => Promise<string | null>;
    pickFiles: (filters?: Array<{ name: string; extensions: string[] }>) => Promise<string[]>;
    captureScreen: () => Promise<{ dataUrl: string; localPath: string; name: string } | null>;
    onQuickSummon: (cb: () => void) => () => void;
    onDeepLink: (cb: (rawUrl: string) => void) => () => void;
    checkForUpdates: () => Promise<{
      status: "up_to_date" | "available" | "not_published" | "unreachable";
      currentVersion: string;
      latestVersion?: string;
      pageUrl?: string;
      downloadUrl?: string | null;
      error?: string;
    }>;
    downloadAndInstallUpdate: (url: string) => Promise<{ ok: boolean; kind?: "portable" | "installer"; error?: string }>;
    onUpdateProgress: (cb: (p: { received: number; total: number }) => void) => () => void;
    getPathForFile: (file: File) => string;
  };
  settings: {
    get: () => Promise<AppSettings>;
    save: (next: AppSettings) => Promise<AppSettings>;
    switchEngineMode: (mode: EngineMode) => Promise<{ ok: boolean; needsBackendSetup?: boolean; settings: AppSettings }>;
    applySetupDeepLink: (rawLink: string) => Promise<{ ok: boolean; error?: string; mode?: EngineMode; latencyMs?: number | null; settings?: AppSettings }>;
    exportEncryptedKeys: (passphrase: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
    importEncryptedKeys: (passphrase: string) => Promise<{ ok: boolean; settings?: AppSettings; error?: string }>;
    getRuntimeInfo: () => Promise<{ node: string; python: string; git: string; rgPath: string; userDataDir: string; osLabel: string }>;
    probeSystemToolchains: () => Promise<SystemToolchainProbe>;
    relaunchAsAdmin: () => Promise<{ ok: boolean; error?: string }>;
    registerKx3Protocol: () => Promise<{ ok: boolean; registered: boolean }>;
    importCustomFont: (kind: "ui" | "mono") => Promise<{
      ok: boolean;
      font?: import("./settings").CustomFontEntry;
      settings?: AppSettings;
      error?: string;
    }>;
  };
  gateway: {
    pingHealth: (baseUrl: string) => Promise<{ ok: boolean; latencyMs: number; version?: string }>;
    fetchStatus: () => Promise<GatewayStatusReport | null>;
    probeModels: () => Promise<GatewayProbeReport | null>;
    exchangeAccessKey: (baseUrl: string, accessKey: string) => Promise<{ ok: boolean; error?: string; settings?: AppSettings }>;
    listModels: (providerId: string) => Promise<ModelDescriptor[]>;
    detectLocalServers: () => Promise<Array<{ name: string; baseUrl: string; models: string[] }>>;
    startChatGptOAuth: () => Promise<{ userCode: string; verificationUrl: string; deviceAuthId: string; intervalSeconds: number }>;
    pollChatGptOAuth: (providerId: string, deviceAuthId: string, userCode: string, intervalSeconds: number) => Promise<{ ok: boolean; error?: string }>;
  };
  chats: {
    listFolders: () => Promise<FolderEntity[]>;
    createFolder: (input: { name: string; workspacePath?: string | null; colorKey?: string | null; iconKey?: string | null }) => Promise<FolderEntity>;
    bindFolderWorkspace: (folderId: string, workspacePath: string) => Promise<FolderEntity>;
    deleteFolder: (folderId: string) => Promise<void>;
    listChats: (filter?: { archived?: boolean; trashed?: boolean; incognito?: boolean }) => Promise<ChatEntity[]>;
    createChat: (input: { title?: string; folderId?: string | null; agentId?: string | null; selection?: ModelSelection | null; harnessMode?: HarnessMode; incognito?: boolean }) => Promise<ChatEntity>;
    updateChat: (chatId: string, patch: Partial<ChatEntity>, incognito?: boolean) => Promise<ChatEntity | null>;
    trashChat: (chatId: string) => Promise<void>;
    restoreChat: (chatId: string) => Promise<void>;
    archiveChat: (chatId: string, archived: boolean) => Promise<void>;
    deleteChatPermanent: (chatId: string) => Promise<void>;
    getMessages: (chatId: string, incognito?: boolean) => Promise<MessageEntity[]>;
    searchMessages: (query: string) => Promise<SearchHit[]>;
    exportChatMarkdown: (chatId: string) => Promise<{ ok: boolean; path?: string }>;
    sendMessage: (input: {
      chatId: string;
      text: string;
      attachments: Attachment[];
      incognito?: boolean;
      harnessMode?: HarnessMode;
      folderId?: string | null;
    }) => Promise<void>;
    runMultiModel: (req: MultiModelRunRequest) => Promise<void>;
    editMessage: (chatId: string, messageId: string, text: string, incognito?: boolean) => Promise<void>;
    regenerateMessage: (chatId: string, messageId: string, incognito?: boolean) => Promise<void>;
    cancelStream: (chatId: string) => Promise<void>;
    compactChat: (chatId: string, incognito?: boolean) => Promise<{ ok: boolean; error?: string }>;
    prepareAttachments: (filePaths: string[]) => Promise<Attachment[]>;
    prepareAttachmentBuffers: (files: Array<{ name: string; mimeType: string; bytes: Uint8Array }>) => Promise<Attachment[]>;
    onStreamUpdate: (cb: (update: StreamDraftUpdate) => void) => () => void;
    onChatChanged: (cb: (chatId: string) => void) => () => void;
    onApprovalRequest: (cb: (req: ApprovalRequest) => void) => () => void;
    resolveApproval: (requestId: string, decision: ApprovalDecision) => Promise<void>;
    onAskUser: (cb: (req: AskUserRequest) => void) => () => void;
    resolveAskUser: (requestId: string, response: AskUserResponse) => Promise<void>;
    onArtifact: (cb: (payload: { chatId: string; artifact: ArtifactPayload }) => void) => () => void;
    onSubagentUpdate: (cb: (run: SubagentRun) => void) => () => void;
    listSubagents: (chatId?: string | null) => Promise<SubagentRun[]>;
    stopSubagent: (runId: string) => Promise<boolean>;
    sendSubagentFollowUp: (runId: string, instruction: string) => Promise<SubagentRun | null>;
    askSideQuestion: (chatId: string | null, question: string, incognito?: boolean) => Promise<{ ok: boolean; answer?: string; error?: string }>;
    startGoal: (input: {
      chatId: string;
      text: string;
      turnLimit?: number;
      checkCommand?: string | null;
      keepImproving?: boolean;
      incognito?: boolean;
      folderId?: string | null;
    }) => Promise<import("../domain/goalJudge").GoalState>;
    stopGoal: (chatId: string, clear?: boolean) => Promise<import("../domain/goalJudge").GoalState | null>;
    getGoalState: (chatId: string) => Promise<import("../domain/goalJudge").GoalState | null>;
    onGoalUpdate: (cb: (payload: { chatId: string; goal: import("../domain/goalJudge").GoalState | null }) => void) => () => void;
    getQueue: (chatId: string) => Promise<Array<{ id: string; text: string }>>;
    removeQueued: (chatId: string, queueId: string) => Promise<Array<{ id: string; text: string }>>;
    clearQueue: (chatId: string) => Promise<void>;
    onQueueUpdate: (cb: (payload: { chatId: string; items: Array<{ id: string; text: string }> }) => void) => () => void;
    runDoctor: (workspaceRoot?: string | null) => Promise<{
      ok: boolean;
      summary: string;
      checks: Array<{ status: "ok" | "warn" | "fail"; area: string; detail: string }>;
      markdown: string;
    }>;
    getUsageSummary: (period?: import("../domain/usageStats").UsagePeriod) => Promise<import("../domain/usageStats").GlobalUsageSummary>;
    rewindChat: (input: {
      chatId: string;
      messageId: string;
      scope: "both" | "conversation" | "code";
      overwrite?: boolean;
      incognito?: boolean;
    }) => Promise<{ ok: boolean; rewoundTo?: string; rolledBackFiles?: number; error?: string }>;
    forkChat: (chatId: string, messageId?: string | null, incognito?: boolean) => Promise<ChatEntity | null>;
  };
  claude: {
    getHookLogs: () => Promise<HookExecutionLog[]>;
    listScheduledTasks: () => Promise<ScheduledTask[]>;
    createScheduledTask: (input: {
      name: string;
      prompt: string;
      folderId?: string | null;
      agentId?: string | null;
      permissionMode?: PermissionMode;
      cadence: ScheduleCadence;
      intervalMinutes?: number;
    }) => Promise<ScheduledTask>;
    toggleScheduledTask: (id: string, enabled: boolean) => Promise<ScheduledTask[]>;
    deleteScheduledTask: (id: string) => Promise<ScheduledTask[]>;
    runScheduledTaskNow: (id: string) => Promise<ScheduledTask | null>;
  };
  workspace: {
    listTree: (rootPath: string, depth?: number) => Promise<FileTreeNode[]>;
    readFile: (filePath: string) => Promise<{ content: string; truncated: boolean }>;
    writeFile: (filePath: string, content: string) => Promise<void>;
    getIndex: (rootPath: string) => Promise<{ raw: string | null }>;
    searchFiles: (rootPath: string, query?: string, limit?: number) => Promise<string[]>;
    getRepoMap: (rootPath: string, maxBytes?: number) => Promise<{ engine: string; root: string; total_files: number; included_files: number; text: string }>;
    getProgressMd: (rootPath: string) => Promise<string | null>;
    listRevisions: (chatId: string) => Promise<RevisionEntity[]>;
    getRevisionDiff: (revisionId: string) => Promise<RevisionDiffPayload | null>;
    rollbackRevisions: (revisionIds: string[], direction: "undo" | "redo", overwrite?: boolean) => Promise<Array<{ path: string; status: string; message?: string }>>;
    gitStatus: (rootPath: string) => Promise<{ branch: string | null; status: string; worktrees: GitWorktreeInfo[] }>;
    gitDiffStats: (cwd: string) => Promise<GitWorktreeDiffStats>;
    gitCommit: (cwd: string, message: string, stageAll?: boolean) => Promise<{ ok: boolean; hash?: string; output?: string; error?: string }>;
    gitLandWorktree: (mainRepoPath: string, sourceBranch: string, targetBranch?: string, squash?: boolean) => Promise<{ ok: boolean; output?: string; error?: string }>;
    gitCreateWorktree: (rootPath: string, branchName: string) => Promise<{ ok: boolean; path?: string; branch?: string; error?: string }>;
    gitRemoveWorktree: (rootPath: string, worktreePath: string, deleteBranch?: string) => Promise<{ ok: boolean; error?: string }>;
    listAppFiles: () => Promise<Array<{ name: string; path: string; size: number; modifiedAt: number; category: "upload" | "workspace" | "artifact" }>>;
  };
  pty: {
    create: (cwd: string, shell?: string) => Promise<{ id: string; shell: string; cwd: string; label: string }>;
    list: () => Promise<Array<{ id: string; label: string; shell: string; cwd: string; createdAt: number; alive: boolean; handoverPending: boolean; handoverPrompt?: string }>>;
    attach: (id: string) => Promise<{ info: { id: string; label: string; shell: string; cwd: string; handoverPending: boolean; handoverPrompt?: string }; replay: string } | null>;
    write: (id: string, data: string) => Promise<void>;
    resize: (id: string, cols: number, rows: number) => Promise<void>;
    kill: (id: string) => Promise<void>;
    handBackToAgent: (id: string) => Promise<boolean>;
    openExternalTerminal: (cwd: string, shell?: string) => Promise<{ ok: boolean; error?: string }>;
    openStandaloneCli: (cwd: string) => Promise<{ ok: boolean; error?: string; cliPath?: string }>;
    onData: (cb: (payload: { id: string; data: string }) => void) => () => void;
    onExit: (cb: (payload: { id: string; exitCode: number }) => void) => () => void;
    onHandover: (cb: (payload: { id: string; pending: boolean; prompt?: string }) => void) => () => void;
    bgStart: (input: {
      command: string;
      cwd?: string;
      useLinux?: boolean;
      mode?: "linux" | "wsl" | "bash" | "pwsh" | "cmd";
    }) => Promise<BgShellJobInfo>;
    bgPoll: (jobId: string, tailChars?: number, redact?: boolean) => Promise<BgShellJobInfo | null>;
    bgStop: (jobId: string) => Promise<boolean>;
    bgList: (redact?: boolean) => Promise<BgShellJobInfo[]>;
  };
  ssh: {
    importLocalConfig: () => Promise<{ ok: boolean; added: number; servers: SshServerConfig[] }>;
    getStates: () => Promise<Record<string, boolean>>;
    connect: (serverId: string) => Promise<{ ok: boolean; error?: string }>;
    disconnect: (serverId: string) => Promise<void>;
    getTelemetry: (serverId: string) => Promise<{
      serverId: string;
      hostname: string;
      osInfo: string;
      uptime: string;
      loadAvg: string;
      memUsedMb: number;
      memTotalMb: number;
      diskUsage: string;
      gpuSummary: string | null;
      checkedAt: number;
    }>;
    sftpListDir: (serverId: string, remoteDir: string) => Promise<{
      resolvedPath: string;
      entries: Array<{ name: string; path: string; isDir: boolean; size: number; mtime: number; permissions: string }>;
    }>;
    sftpReadFile: (serverId: string, remotePath: string) => Promise<{ content: string }>;
    sftpWriteFile: (serverId: string, remotePath: string, content: string) => Promise<void>;
    sftpUploadDialog: (serverId: string, remoteDir: string) => Promise<{ ok: boolean; count: number; error?: string }>;
    sftpDownloadDialog: (serverId: string, remotePath: string) => Promise<{ ok: boolean; localPath?: string; error?: string }>;
    openShell: (serverId: string, cols?: number, rows?: number) => Promise<{ shellId: string }>;
    writeShell: (shellId: string, data: string) => Promise<void>;
    resizeShell: (shellId: string, cols: number, rows: number) => Promise<void>;
    closeShell: (shellId: string) => Promise<void>;
    onShellData: (cb: (payload: { shellId: string; data: string }) => void) => () => void;
    onShellExit: (cb: (payload: { shellId: string }) => void) => () => void;
  };
  mcp: {
    listStates: () => Promise<McpRuntimeState[]>;
    syncServers: (servers: McpServerConfig[]) => Promise<McpRuntimeState[]>;
    onStatesChanged: (cb: (states: McpRuntimeState[]) => void) => () => void;
    importExternalConfig: () => Promise<{ imported: number; servers: McpServerConfig[]; source?: string }>;
    getFirecrawlStatus: () => Promise<{
      authenticated: boolean;
      source?: string;
      configured: boolean;
      status: McpRuntimeState["status"] | "not_configured";
      toolCount: number;
      firecrawlSkillsCount: number;
      error?: string;
    }>;
    getRobloxStatus: () => Promise<{
      env: {
        studioInstalled: boolean;
        officialLauncherPath: string;
        officialLauncherFound: boolean;
        pluginsDir: string;
        communityPluginInstalled: boolean;
      };
      official: RobloxMcpInfo;
      community: RobloxMcpInfo;
    }>;
    connectRoblox: (kind: "official" | "community") => Promise<{
      ok: boolean;
      status: McpRuntimeState["status"] | "error";
      toolCount: number;
      error?: string;
      hint?: string;
    }>;
    installRobloxPlugin: () => Promise<{ ok: boolean; path?: string; error?: string }>;
    onRobloxStudioEvent: (cb: (e: RobloxStudioEventPayload) => void) => () => void;
    connectFirecrawl: () => Promise<{
      ok: boolean;
      authenticated: boolean;
      status: McpRuntimeState["status"];
      toolCount: number;
      skillsCount: number;
      error?: string;
    }>;
    authorizeOAuth: (serverId: string, forceReauth?: boolean) => Promise<{
      ok: boolean;
      status: McpRuntimeState["status"];
      toolCount: number;
      error?: string;
    }>;
    getHiggsfieldStatus: () => Promise<{
      authenticated: boolean;
      method: "oauth" | "cli" | "api_key" | "none";
      source?: string;
      configured: boolean;
      status: McpRuntimeState["status"] | "not_configured";
      toolCount: number;
      higgsfieldSkillsCount: number;
      error?: string;
    }>;
    connectHiggsfield: (forceReauth?: boolean) => Promise<{
      ok: boolean;
      authenticated: boolean;
      method: "oauth" | "cli" | "api_key" | "none";
      status: McpRuntimeState["status"];
      toolCount: number;
      skillsCount: number;
      error?: string;
    }>;
    listHiggsfieldModels: (forceRefresh?: boolean) => Promise<{
      connected: boolean;
      requiresAuth: boolean;
      models: Array<{
        id: string;
        name: string;
        category: "image" | "video" | "audio" | "tool";
        toolName?: string;
        description?: string;
        source: "live_mcp" | "mcp_tool";
      }>;
      tools: Array<{ prefixedName: string; rawName: string; description: string }>;
      accountSummary?: string;
      error?: string;
    }>;
  };
  skills: {
    list: () => Promise<SkillEntry[]>;
    setEnabled: (name: string, enabled: boolean) => Promise<SkillEntry[]>;
    setBulkEnabled: (names: string[], enabled: boolean) => Promise<SkillEntry[]>;
    remove: (name: string) => Promise<SkillEntry[]>;
    importZip: () => Promise<{ ok: boolean; count: number; error?: string; skills: SkillEntry[] }>;
    importFolder: () => Promise<{ ok: boolean; count: number; error?: string; skills: SkillEntry[] }>;
    importGithub: (url: string) => Promise<{ ok: boolean; count: number; error?: string; skills: SkillEntry[] }>;
  };
  memory: {
    list: () => Promise<MemoryEntity[]>;
    save: (tier: MemoryTier, title: string, content: string) => Promise<MemoryEntity>;
    update: (id: string, patch: { tier?: MemoryTier; title?: string; content?: string }) => Promise<MemoryEntity | null>;
    remove: (id: string) => Promise<boolean>;
    search: (query: string, limit?: number) => Promise<Array<{ item: MemoryEntity; score: number }>>;
    exportZip: () => Promise<{ ok: boolean; path?: string }>;
    importZipOrJson: () => Promise<{ ok: boolean; count: number; error?: string }>;
    cloudSyncPush: (passphrase: string) => Promise<{ ok: boolean; error?: string }>;
    cloudSyncPull: (passphrase: string) => Promise<{ ok: boolean; count?: number; error?: string }>;
    listReminders: () => Promise<ReminderEntity[]>;
    createReminder: (text: string, triggerAt: number, chatId?: string | null) => Promise<ReminderEntity>;
    deleteReminder: (id: string) => Promise<void>;
  };
  voice: {
    transcribe: (wavBase64: string) => Promise<{ ok: boolean; text?: string; error?: string }>;
    speak: (text: string, agentId?: string) => Promise<{ ok: boolean; audioBase64?: string; mimeType?: string; useSystemTts?: boolean; error?: string }>;
  };
  providers: {
    testConnection: (provider: ProviderProfile) => Promise<{ ok: boolean; latencyMs: number; modelsCount?: number; error?: string }>;
    diagnoseAndRepairModel: (
      providerId: string,
      modelId: string,
    ) => Promise<{ ok: boolean; ttftMs: number | null; repairsApplied: string[]; error?: string }>;
  };
  vpn: {
    getStatus: () => Promise<{
      connected: boolean;
      runningEngine: "sing-box" | "direct-proxy" | "none";
      activeNodeId: string | null;
      activeNodeName: string | null;
      routingMode: "AI_AND_BROWSER" | "ALL_APP" | "OFF";
      effectiveProxyUrl: string | null;
      singBoxAvailable: boolean;
      singBoxPath: string | null;
      lastError: string | null;
      connectedSince: number | null;
    }>;
    connect: (vpnSettings?: VpnSettings) => Promise<{
      connected: boolean;
      runningEngine: "sing-box" | "direct-proxy" | "none";
      activeNodeId: string | null;
      activeNodeName: string | null;
      routingMode: "AI_AND_BROWSER" | "ALL_APP" | "OFF";
      effectiveProxyUrl: string | null;
      singBoxAvailable: boolean;
      singBoxPath: string | null;
      lastError: string | null;
      connectedSince: number | null;
    }>;
    disconnect: () => Promise<void>;
    pingAll: (nodes: VpnNodeConfig[]) => Promise<Record<string, number | null>>;
    importUris: (rawText: string) => Promise<{ ok: boolean; added: number; nodes: VpnNodeConfig[] }>;
    onStatusChanged: (cb: (status: unknown) => void) => () => void;
  };
  learning: {
    listTrajectories: (limit?: number) => Promise<Array<{ id: string; taskCategory: string; prompt: string; modelId: string; outcome: string; userRating: number; createdAt: number }>>;
    rateTrajectory: (id: string, rating: number) => Promise<void>;
    exportDataset: (format: "openai_jsonl" | "sharegpt_json" | "dpo_jsonl") => Promise<{ ok: boolean; path?: string; count: number }>;
    exportOllamaModelfile: (baseModel: string) => Promise<{ ok: boolean; path?: string }>;
    exportUnslothScript: (baseModel: string) => Promise<{ ok: boolean; path?: string }>;
  };
  browser: {
    captureWebviewPage: (
      webContentsId: number,
    ) => Promise<{ dataUrl: string; localPath: string; name: string } | null>;
    toggleDevTools: (webContentsId: number) => Promise<boolean>;
    probeLocalDevServers: () => Promise<Array<{ port: number; url: string; label: string; alive: boolean }>>;
    saveDesignCapture: (payload: {
      raw: unknown;
      webContentsId?: number;
      workspaceDir?: string | null;
    }) => Promise<{
      ok: boolean;
      slug?: string;
      dir?: string;
      screenshotPath?: string | null;
      screenshotDataUrl?: string | null;
      tokensPath?: string;
      blueprintPath?: string;
      manifestPath?: string;
      assetCount?: number;
      error?: string;
    }>;
    listCapturedDesigns: (workspaceDir?: string | null) => Promise<
      Array<{
        slug: string;
        dir: string;
        url: string;
        title: string;
        capturedAt: number;
        screenshotPath: string | null;
        assetCount: number;
      }>
    >;
    readCapturedDesign: (
      slug: string,
      workspaceDir?: string | null,
    ) => Promise<{
      slug: string;
      url: string;
      title: string;
      dir: string;
      screenshotPath: string | null;
      tokens: Record<string, unknown>;
      assets: Array<{
        id: string;
        kind: "svg" | "image";
        fileName: string;
        localPath: string;
        width?: number;
        height?: number;
        sizeBytes: number;
        previewSvg?: string;
      }>;
    } | null>;
    reportConsoleEvent: (entry: {
      level: "error" | "warn" | "info" | "network";
      message: string;
      source?: string;
      line?: number;
      url?: string;
    }) => Promise<void>;
    setActiveUrl: (url: string) => Promise<void>;
    listConsole: (errorsOnly?: boolean) => Promise<
      Array<{ id: string; timestamp: number; level: string; message: string; source?: string; line?: number; url?: string }>
    >;
    clearConsole: () => Promise<void>;
  };
  media: {
    generateImage: (req: {
      prompt: string;
      negativePrompt?: string;
      backend?: "auto" | "openai" | "gemini" | "openrouter" | "flux_rest" | "a1111" | "comfyui" | "runway_rest";
      providerId?: string;
      model?: string;
      aspectRatio?: "1:1" | "16:9" | "9:16" | "4:3" | "3:4";
      seed?: number;
      stylePreset?: string;
      referenceImagePath?: string;
      localEndpoint?: string;
      customApiKey?: string;
      workspaceDir?: string | null;
    }) => Promise<{
      ok: boolean;
      entry?: {
        id: string;
        kind: "image" | "video";
        prompt: string;
        backend: string;
        model: string;
        localPath: string;
        fileName: string;
        mimeType: string;
        sizeBytes: number;
        createdAt: number;
        aspectRatio?: string;
        seed?: number;
        dataUrl?: string;
      };
      error?: string;
    }>;
    generateVideo: (req: {
      prompt: string;
      negativePrompt?: string;
      backend?: "auto" | "openai" | "gemini" | "openrouter" | "flux_rest" | "a1111" | "comfyui" | "runway_rest";
      providerId?: string;
      model?: string;
      aspectRatio?: "1:1" | "16:9" | "9:16" | "4:3" | "3:4";
      durationSec?: number;
      seed?: number;
      localEndpoint?: string;
      customApiKey?: string;
      workspaceDir?: string | null;
    }) => Promise<{
      ok: boolean;
      entry?: {
        id: string;
        kind: "image" | "video";
        prompt: string;
        backend: string;
        model: string;
        localPath: string;
        fileName: string;
        mimeType: string;
        sizeBytes: number;
        createdAt: number;
        aspectRatio?: string;
        seed?: number;
        dataUrl?: string;
      };
      error?: string;
    }>;
    generateHiggsfield: (req: {
      kind: "image" | "video";
      prompt: string;
      model?: string;
      aspectRatio?: string;
      durationSec?: number;
      negativePrompt?: string;
      workspaceDir?: string | null;
    }) => Promise<{
      ok: boolean;
      output?: string;
      mediaUrls?: string[];
      toolUsed?: string;
      entry?: {
        id: string;
        kind: "image" | "video";
        prompt: string;
        backend: string;
        model: string;
        localPath: string;
        fileName: string;
        mimeType: string;
        sizeBytes: number;
        createdAt: number;
        aspectRatio?: string;
        seed?: number;
        dataUrl?: string;
      };
      error?: string;
    }>;
    listGenerated: (workspaceDir?: string | null) => Promise<
      Array<{
        id: string;
        kind: "image" | "video";
        prompt: string;
        backend: string;
        model: string;
        localPath: string;
        fileName: string;
        mimeType: string;
        sizeBytes: number;
        createdAt: number;
        aspectRatio?: string;
        seed?: number;
        dataUrl?: string;
      }>
    >;
    onVideoProgress: (
      cb: (p: { jobId: string; status: string; progressPct: number; message: string; error?: string }) => void,
    ) => () => void;
  };
  ascii: {
    get: () => Promise<import("./ascii").CustomAsciiArt | null>;
    save: (art: import("./ascii").CustomAsciiArt) => Promise<{ ok: boolean; art?: import("./ascii").CustomAsciiArt; error?: string }>;
    clear: () => Promise<{ ok: boolean }>;
  };
  local: {
    getState: () => Promise<{
      status: LocalRuntimeStatus;
      models: InstalledLocalModel[];
      downloads: LocalDownloadTask[];
      settings: LocalEngineSettings;
      curated: CuratedGgufModel[];
      resolvedModelsDir: string;
    }>;
    probeHardware: () => Promise<LocalRuntimeStatus>;
    updateSettings: (patch: Partial<LocalEngineSettings>) => Promise<LocalEngineSettings>;
    installRuntime: (backend?: LocalGpuBackend) => Promise<{ ok: boolean; status?: LocalRuntimeStatus; error?: string }>;
    searchHf: (query: string, limit?: number) => Promise<{ ok: boolean; repos?: HfRepoSummary[]; error?: string }>;
    listHfFiles: (repoId: string) => Promise<{ ok: boolean; files?: HfGgufFile[]; error?: string }>;
    startDownload: (input: {
      repoId: string;
      fileName: string;
      displayName: string;
      downloadUrl: string;
      expectedSizeBytes?: number;
      thinkingCapable?: boolean;
    }) => Promise<{ ok: boolean; key?: string; error?: string }>;
    cancelDownload: (key: string) => Promise<void>;
    dismissDownload: (key: string) => Promise<void>;
    importGgufDialog: () => Promise<{ ok: boolean; models?: InstalledLocalModel[]; errors?: string[]; error?: string }>;
    importGgufPaths: (filePaths: string[]) => Promise<{ ok: boolean; models?: InstalledLocalModel[]; errors?: string[] }>;
    getPathForFile: (file: File) => string;
    deleteModel: (modelId: string) => Promise<{ ok: boolean; models: InstalledLocalModel[] }>;
    loadModel: (modelId: string) => Promise<{ ok: boolean; status?: LocalRuntimeStatus; error?: string }>;
    unloadModel: () => Promise<{ ok: boolean; status: LocalRuntimeStatus }>;
    activateModel: (modelId: string) => Promise<{ ok: boolean; settings?: AppSettings; error?: string }>;
    openModelsDir: () => Promise<void>;
    onDownloadUpdate: (cb: (downloads: LocalDownloadTask[]) => void) => () => void;
    onRuntimeStatus: (cb: (status: LocalRuntimeStatus) => void) => () => void;
    onRuntimeInstallProgress: (cb: (progress: LocalRuntimeInstallProgress) => void) => () => void;
    onModelsChanged: (cb: (models: InstalledLocalModel[]) => void) => () => void;
  };
  linux: {
    getState: () => Promise<LinuxBootstrapState>;
    probe: () => Promise<LinuxBootstrapState>;
    install: (packs?: LinuxPackagePackId[]) => Promise<{ ok: boolean; state: LinuxBootstrapState; error?: string }>;
    installPacks: (packs: LinuxPackagePackId[]) => Promise<{ ok: boolean; state: LinuxBootstrapState; error?: string }>;
    installRawPackages: (
      packages: string[],
    ) => Promise<{ ok: boolean; exitCode: number; manager: "apk" | "apt" | "winget"; output: string; error?: string }>;
    runCommand: (command: string, timeoutMs?: number) => Promise<{ ok: boolean; exitCode: number; stdout: string; stderr: string }>;
    remove: () => Promise<{ ok: boolean; state: LinuxBootstrapState; error?: string }>;
    launchWslEnableElevated: () => Promise<{ ok: boolean; command: string; error?: string }>;
    onStateChanged: (cb: (state: LinuxBootstrapState) => void) => () => void;
  };
  telegram: {
    getState: () => Promise<{ config: TelegramBridgeConfig; status: TelegramBridgeStatus }>;
    saveConfig: (patch: Partial<TelegramBridgeConfig>) => Promise<{ config: TelegramBridgeConfig; status: TelegramBridgeStatus }>;
    testConnection: (botToken?: string) => Promise<{ ok: boolean; username?: string; error?: string }>;
    start: () => Promise<{ ok: boolean; status: TelegramBridgeStatus; error?: string }>;
    stop: () => Promise<{ ok: boolean; status: TelegramBridgeStatus }>;
    clearLog: () => Promise<TelegramBridgeStatus>;
    onStatusChanged: (cb: (status: TelegramBridgeStatus) => void) => () => void;
  };
  multitool: {
    getEnvStatus: (workspaceRoot?: string | null) => Promise<{ markdown: string }>;
    runNetDiag: (input: {
      action: "dns" | "tcp_port" | "tls_cert" | "lan_info";
      host?: string;
      port?: number;
    }) => Promise<{ ok: boolean; output: string }>;
    readSystemLogs: (input?: {
      source?: "events" | "app" | "both";
      channel?: "Application" | "System";
      lines?: number;
      level?: string;
      query?: string;
    }) => Promise<{ ok: boolean; output: string }>;
    listCheckpoints: () => Promise<WorkspaceCheckpointInfo[]>;
    saveCheckpoint: (
      workspaceRoot: string,
      name?: string,
    ) => Promise<{ ok: boolean; message: string; checkpoints: WorkspaceCheckpointInfo[] }>;
    restoreCheckpoint: (workspaceRoot: string, name: string) => Promise<{ ok: boolean; message: string }>;
    deleteCheckpoint: (name: string) => Promise<{ ok: boolean; checkpoints: WorkspaceCheckpointInfo[] }>;
    saveGithubToken: (token: string) => Promise<{ ok: boolean; configured: boolean; masked: string }>;
    getGithubStatus: () => Promise<{ configured: boolean; masked: string }>;
  };
}

declare global {
  interface Window {
    kx3: Kx3DesktopApi;
  }
}

export interface RobloxMcpInfo {
  configured: boolean;
  status: McpRuntimeState["status"] | "not_configured";
  toolCount: number;
  error?: string;
  hint?: string;
}

export interface RobloxStudioEventPayload {
  running: boolean;
  kind: "official" | "community" | null;
  result?: { ok: boolean; status: string; toolCount: number; error?: string; hint?: string };
  env: { studioInstalled: boolean; officialLauncherFound: boolean; communityPluginInstalled: boolean };
}
