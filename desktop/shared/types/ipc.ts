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
  GitWorktreeInfo,
  McpRuntimeState,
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
  EngineMode,
  McpServerConfig,
  ModelDescriptor,
  ModelSelection,
  ProviderProfile,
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
  };
  settings: {
    get: () => Promise<AppSettings>;
    save: (next: AppSettings) => Promise<AppSettings>;
    switchEngineMode: (mode: EngineMode) => Promise<{ ok: boolean; needsBackendSetup?: boolean; settings: AppSettings }>;
    applySetupDeepLink: (rawLink: string) => Promise<{ ok: boolean; error?: string; mode?: EngineMode; latencyMs?: number | null; settings?: AppSettings }>;
    exportEncryptedKeys: (passphrase: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
    importEncryptedKeys: (passphrase: string) => Promise<{ ok: boolean; settings?: AppSettings; error?: string }>;
    getRuntimeInfo: () => Promise<{ node: string; python: string; git: string; rgPath: string; userDataDir: string; osLabel: string }>;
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
    editMessage: (chatId: string, messageId: string, text: string, incognito?: boolean) => Promise<void>;
    regenerateMessage: (chatId: string, messageId: string, incognito?: boolean) => Promise<void>;
    cancelStream: (chatId: string) => Promise<void>;
    compactChat: (chatId: string, incognito?: boolean) => Promise<{ ok: boolean; error?: string }>;
    prepareAttachments: (filePaths: string[]) => Promise<Attachment[]>;
    onStreamUpdate: (cb: (update: StreamDraftUpdate) => void) => () => void;
    onChatChanged: (cb: (chatId: string) => void) => () => void;
    onApprovalRequest: (cb: (req: ApprovalRequest) => void) => () => void;
    resolveApproval: (requestId: string, decision: ApprovalDecision) => Promise<void>;
    onAskUser: (cb: (req: AskUserRequest) => void) => () => void;
    resolveAskUser: (requestId: string, response: AskUserResponse) => Promise<void>;
    onArtifact: (cb: (payload: { chatId: string; artifact: ArtifactPayload }) => void) => () => void;
    onSubagentUpdate: (cb: (run: SubagentRun) => void) => () => void;
    askSideQuestion: (chatId: string | null, question: string, incognito?: boolean) => Promise<{ ok: boolean; answer?: string; error?: string }>;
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
    getProgressMd: (rootPath: string) => Promise<string | null>;
    listRevisions: (chatId: string) => Promise<RevisionEntity[]>;
    getRevisionDiff: (revisionId: string) => Promise<RevisionDiffPayload | null>;
    rollbackRevisions: (revisionIds: string[], direction: "undo" | "redo", overwrite?: boolean) => Promise<Array<{ path: string; status: string; message?: string }>>;
    gitStatus: (rootPath: string) => Promise<{ branch: string | null; status: string; worktrees: GitWorktreeInfo[] }>;
    gitCreateWorktree: (rootPath: string, branchName: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
    gitRemoveWorktree: (rootPath: string, worktreePath: string) => Promise<{ ok: boolean; error?: string }>;
    listAppFiles: () => Promise<Array<{ name: string; path: string; size: number; modifiedAt: number; category: "upload" | "workspace" | "artifact" }>>;
  };
  pty: {
    create: (cwd: string, shell?: string) => Promise<{ id: string; shell: string; cwd: string }>;
    write: (id: string, data: string) => Promise<void>;
    resize: (id: string, cols: number, rows: number) => Promise<void>;
    kill: (id: string) => Promise<void>;
    onData: (cb: (payload: { id: string; data: string }) => void) => () => void;
    onExit: (cb: (payload: { id: string; exitCode: number }) => void) => () => void;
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
    connectFirecrawl: () => Promise<{
      ok: boolean;
      authenticated: boolean;
      status: McpRuntimeState["status"];
      toolCount: number;
      skillsCount: number;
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
  };
}

declare global {
  interface Window {
    kx3: Kx3DesktopApi;
  }
}
