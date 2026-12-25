import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  ActiveScheduleTimer,
  AgentBusMessage,
  AntigravityImportReport,
  AppSettings,
  ArtifactDetail,
  ArtifactSummary,
  AskUserAnswer,
  AskUserPrompt,
  AttachmentItem,
  BackgroundTaskInfo,
  ChatStreamEvent,
  CliInstallResult,
  CliProviderStatus,
  ExtensionsStateFile,
  FileDataUrlResult,
  FileEntry,
  FileRevisionEntity,
  GatewayHealthReport,
  GitHubRepoFeed,
  GitSummary,
  HarnessMode,
  HookRule,
  LegacyImportReport,
  MarketplaceItem,
  McpConnectReport,
  McpServerConfig,
  McpServerState,
  MemoryEntity,
  MessageEntity,
  ModelIconResult,
  ModelInfo,
  PermissionMode,
  PluginItem,
  ProjectEntity,
  ProjectExtensionsConfig,
  PtyDataEvent,
  PtyExitEvent,
  ReasoningEffort,
  RemoteHostStatus,
  ScheduledTask,
  SecretEntry,
  SkillDetail,
  SkillItem,
  SnapshotEntry,
  SshHostProfile,
  StepItem,
  SubagentDefinition,
  SubagentRunEntity,
  SystemDiagnostics,
  ThreadEntity,
  TierListEntity,
  TierPickedImage,
  UpdateCheckResult,
  UpdateProgressEvent,
  UsageStats,
  WorkflowDefinition,
  WorkspaceFileMatch,
} from "@/types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export const tauriBridge = {
  // Window controls (frameless Windows chrome)
  window: {
    minimize: async () => {
      if (!isTauriRuntime()) return;
      await getCurrentWindow().minimize();
    },
    toggleMaximize: async (): Promise<boolean> => {
      if (!isTauriRuntime()) return false;
      const win = getCurrentWindow();
      const maxed = await win.isMaximized();
      if (maxed) {
        await win.unmaximize();
        return false;
      } else {
        await win.maximize();
        return true;
      }
    },
    isMaximized: async (): Promise<boolean> => {
      if (!isTauriRuntime()) return false;
      return getCurrentWindow().isMaximized();
    },
    close: async () => {
      if (!isTauriRuntime()) return;
      await getCurrentWindow().close();
    },
    startDragging: async () => {
      if (!isTauriRuntime()) return;
      await getCurrentWindow().startDragging();
    },
    setZoom: async (zoom: number): Promise<number> => {
      if (!isTauriRuntime()) return zoom;
      return invoke<number>("app_set_zoom", { zoom });
    },
  },

  // Native Embedded WebView2 Browser Preview (zero X-Frame-Options blocks)
  browserPreview: {
    sync: (args: {
      url: string;
      navigate: boolean;
      x: number;
      y: number;
      width: number;
      height: number;
      zoom: number;
      visible: boolean;
    }) => invoke<string>("browser_preview_sync", args),
    eval: (script: string) => invoke<void>("browser_preview_eval", { script }),
    close: () => invoke<void>("browser_preview_close"),
  },

  // Settings
  settings: {
    get: () => invoke<AppSettings>("settings_get"),
    save: (settings: AppSettings) => invoke<AppSettings>("settings_save", { settings }),
    restoreDefaults: () => invoke<AppSettings>("settings_restore_defaults"),
    importLegacyKx3: () => invoke<LegacyImportReport>("settings_import_legacy_kx3"),
  },

  // Projects / Workspaces
  projects: {
    list: () => invoke<ProjectEntity[]>("projects_list"),
    pickAndAdd: () => invoke<ProjectEntity | null>("projects_pick_and_add"),
    addPath: (path: string) => invoke<ProjectEntity>("projects_add_path", { path }),
    remove: (projectId: string) => invoke<void>("projects_remove", { projectId }),
    update: (projectId: string, patch: { name?: string; pinned?: boolean; archived?: boolean }) =>
      invoke<ProjectEntity>("projects_update", { projectId, patch }),
  },

  // Threads & Messages
  threads: {
    list: (includeArchived = false) => invoke<ThreadEntity[]>("threads_list", { includeArchived }),
    create: (input: {
      projectId?: string | null;
      title?: string;
      providerId?: string | null;
      modelId?: string | null;
      harnessMode?: HarnessMode;
      permissionMode?: PermissionMode;
      reasoningEffort?: ReasoningEffort;
      agentId?: string;
    }) => invoke<ThreadEntity>("threads_create", { input }),
    update: (
      threadId: string,
      patch: {
        title?: string;
        projectId?: string | null;
        providerId?: string | null;
        modelId?: string | null;
        harnessMode?: HarnessMode;
        permissionMode?: PermissionMode;
        reasoningEffort?: ReasoningEffort;
        agentId?: string;
        settled?: boolean;
        pinned?: boolean;
        archived?: boolean;
      },
    ) => invoke<ThreadEntity>("threads_update", { threadId, patch }),
    delete: (threadId: string) => invoke<void>("threads_delete", { threadId }),
    messages: (threadId: string) => invoke<MessageEntity[]>("threads_messages", { threadId }),
    search: (query: string) =>
      invoke<Array<{ threadId: string; title: string; snippet: string; updatedAt: number }>>("threads_search", {
        query,
      }),
  },

  // LLM / Agent Harness
  chat: {
    send: (input: {
      threadId: string;
      content: string;
      attachments?: AttachmentItem[];
    }) => invoke<{ userMessageId: string; assistantMessageId: string }>("chat_send", { input }),
    cancel: (threadId: string) => invoke<void>("chat_cancel", { threadId }),
    resolveApproval: (approvalId: string, approved: boolean) =>
      invoke<void>("chat_resolve_approval", { approvalId, approved }),
    listModels: (providerId: string) => invoke<ModelInfo[]>("llm_list_models", { providerId }),
    testProvider: (providerId: string) =>
      invoke<{ ok: boolean; latencyMs: number; message: string; modelCount: number }>("llm_test_provider", {
        providerId,
      }),
    pickAttachments: () => invoke<AttachmentItem[]>("chat_pick_attachments"),
    saveClipboardImage: (dataBase64: string, mimeType: string, name?: string) =>
      invoke<AttachmentItem>("chat_save_clipboard_image", {
        dataBase64,
        mimeType,
        name: name ?? null,
      }),
    onStreamEvent: (handler: (ev: ChatStreamEvent) => void): Promise<UnlistenFn> =>
      listen<ChatStreamEvent>("chat:event", (e) => handler(e.payload)),
  },

  // Direct Claude Code CLI & Codex CLI
  cli: {
    probeAll: () => invoke<CliProviderStatus[]>("cli_probe_all"),
    probeOne: (providerId: string) => invoke<CliProviderStatus>("cli_probe_one", { providerId }),
    install: (providerId: string) => invoke<CliInstallResult>("cli_install", { providerId }),
    startSignin: (providerId: string) =>
      invoke<{ sessionId: string; shell: string; cwd: string }>("cli_start_signin", { providerId }),
    signout: (providerId: string) => invoke<CliProviderStatus>("cli_signout", { providerId }),
  },

  // Workspace Files & Revisions
  files: {
    listDir: (dirPath: string) => invoke<FileEntry[]>("fs_list_dir", { dirPath }),
    readFile: (filePath: string) => invoke<{ content: string; lines: number; sizeBytes: number }>("fs_read_file", { filePath }),
    readFileDataUrl: (filePath: string) => invoke<FileDataUrlResult>("fs_read_file_data_url", { filePath }),
    searchFiles: (root: string, query: string, limit = 15) =>
      invoke<WorkspaceFileMatch[]>("fs_search_files", { root, query, limit }),
    listRevisions: (threadId: string) => invoke<FileRevisionEntity[]>("revisions_list", { threadId }),
    rollbackRevision: (revisionId: string) => invoke<string>("revisions_rollback", { revisionId }),
  },

  // Git & Worktrees
  git: {
    summary: (cwd: string) => invoke<GitSummary>("git_summary", { cwd }),
    diff: (cwd: string, filePath?: string | null, staged?: boolean) =>
      invoke<string>("git_diff", { cwd, filePath: filePath ?? null, staged: Boolean(staged) }),
    commit: (cwd: string, message: string, stageAll: boolean) =>
      invoke<string>("git_commit", { cwd, message, stageAll }),
    createWorktree: (cwd: string, branch: string, targetDir?: string | null) =>
      invoke<string>("git_create_worktree", { cwd, branch, targetDir: targetDir ?? null }),
    removeWorktree: (cwd: string, worktreePath: string) =>
      invoke<void>("git_remove_worktree", { cwd, worktreePath }),
  },

  // PTY Terminal
  pty: {
    spawn: (input: { cwd?: string | null; shell?: string | null; cols: number; rows: number }) =>
      invoke<{ sessionId: string; shell: string; cwd: string }>("pty_spawn", { input }),
    write: (sessionId: string, data: string) => invoke<void>("pty_write", { sessionId, data }),
    resize: (sessionId: string, cols: number, rows: number) => invoke<void>("pty_resize", { sessionId, cols, rows }),
    kill: (sessionId: string) => invoke<void>("pty_kill", { sessionId }),
    onData: (handler: (ev: PtyDataEvent) => void): Promise<UnlistenFn> =>
      listen<PtyDataEvent>("pty:data", (e) => handler(e.payload)),
    onExit: (handler: (ev: PtyExitEvent) => void): Promise<UnlistenFn> =>
      listen<PtyExitEvent>("pty:exit", (e) => handler(e.payload)),
  },

  // Snapshots, Scheduled Tasks, Memories, Diagnostics, Maintenance
  extras: {
    listSnapshots: () => invoke<SnapshotEntry[]>("snapshots_list"),
    createSnapshot: (projectId: string | null, threadId: string | null, name: string) =>
      invoke<SnapshotEntry>("snapshots_create", { projectId, threadId, name }),
    deleteSnapshot: (snapshotId: string) => invoke<void>("snapshots_delete", { snapshotId }),

    listScheduledTasks: () => invoke<ScheduledTask[]>("scheduled_tasks_list"),
    upsertScheduledTask: (task: Omit<ScheduledTask, "id" | "lastRunAt" | "nextRunAt"> & { id?: string }) =>
      invoke<ScheduledTask>("scheduled_tasks_upsert", { task }),
    deleteScheduledTask: (taskId: string) => invoke<void>("scheduled_tasks_delete", { taskId }),
    runScheduledTaskNow: (taskId: string) => invoke<string>("scheduled_tasks_run_now", { taskId }),

    listMemories: () => invoke<MemoryEntity[]>("memories_list"),
    saveMemory: (tier: "instant" | "long_term", title: string, content: string) =>
      invoke<MemoryEntity>("memories_save", { tier, title, content }),
    deleteMemory: (memoryId: string) => invoke<void>("memories_delete", { memoryId }),

    diagnostics: () => invoke<SystemDiagnostics>("system_diagnostics"),
    usageStats: () => invoke<UsageStats>("system_usage_stats"),
    vacuumDb: () => invoke<{ reclaimedBytes: number; dbSizeBytes: number }>("maintenance_vacuum_db"),
    clearArchived: () => invoke<number>("maintenance_clear_archived"),
    openInExplorer: (path: string) => invoke<void>("shell_open_in_explorer", { path }),
    openUrl: (url: string) => invoke<void>("shell_open_url", { url }),
  },

  // GitHub Releases Auto-Updater
  updater: {
    check: () => invoke<UpdateCheckResult>("updater_check"),
    download: (version: string, downloadUrl: string) =>
      invoke<string>("updater_download", { version, downloadUrl }),
    restartAndApply: (stagedPath: string) =>
      invoke<void>("updater_restart_and_apply", { stagedPath }),
    onProgress: (handler: (ev: UpdateProgressEvent) => void): Promise<UnlistenFn> =>
      listen<UpdateProgressEvent>("updater:progress", (e) => handler(e.payload)),
  },

  // Antigravity-style Skills, Plugins, Marketplace & Live MCP Servers
  extensions: {
    listSkills: (workspace?: string | null) =>
      invoke<SkillItem[]>("skills_list", { workspace: workspace ?? null }),
    readSkill: (skillId: string, workspace?: string | null) =>
      invoke<SkillDetail>("skills_read", { skillId, workspace: workspace ?? null }),
    saveSkill: (input: {
      name: string;
      description: string;
      body: string;
      scope: "global" | "workspace";
      workspace?: string | null;
    }) => invoke<SkillItem>("skills_save", { input: { ...input, workspace: input.workspace ?? null } }),
    toggleSkill: (skillId: string, enabled: boolean) =>
      invoke<void>("skills_toggle", { skillId, enabled }),
    deleteSkill: (skillId: string, workspace?: string | null) =>
      invoke<void>("skills_delete", { skillId, workspace: workspace ?? null }),

    listPlugins: (workspace?: string | null) =>
      invoke<PluginItem[]>("plugins_list", { workspace: workspace ?? null }),
    togglePlugin: (pluginId: string, enabled: boolean) =>
      invoke<void>("plugins_toggle", { pluginId, enabled }),
    installPlugin: (presetId: string, workspace?: string | null) =>
      invoke<PluginItem>("plugins_install", { presetId, workspace: workspace ?? null }),
    uninstallPlugin: (pluginId: string) => invoke<void>("plugins_uninstall", { pluginId }),

    listMarketplace: (workspace?: string | null) =>
      invoke<MarketplaceItem[]>("marketplace_list", { workspace: workspace ?? null }),
    getState: () => invoke<ExtensionsStateFile>("extensions_get_state"),
    setSyncAntigravity: (enabled: boolean) =>
      invoke<ExtensionsStateFile>("extensions_set_sync_antigravity", { enabled }),
    importFromAntigravity: (workspace?: string | null) =>
      invoke<AntigravityImportReport>("extensions_import_antigravity", { workspace: workspace ?? null }),

    onUpdated: (handler: () => void): Promise<UnlistenFn> =>
      listen("extensions:updated", () => handler()),
  },

  mcp: {
    listServers: (workspace?: string | null) =>
      invoke<McpServerState[]>("mcp_list_servers", { workspace: workspace ?? null }),
    upsertServer: (
      name: string,
      config: McpServerConfig,
      autoConnect = true,
      workspace?: string | null,
    ) =>
      invoke<McpServerState>("mcp_upsert_server", {
        name,
        config,
        autoConnect,
        workspace: workspace ?? null,
      }),
    removeServer: (name: string) => invoke<void>("mcp_remove_server", { name }),
    toggleServer: (name: string, enabled: boolean) =>
      invoke<void>("mcp_toggle_server", { name, enabled }),
    connectServer: (name: string, workspace?: string | null) =>
      invoke<McpServerState>("mcp_connect_server", { name, workspace: workspace ?? null }),
    disconnectServer: (name: string) => invoke<void>("mcp_disconnect_server", { name }),
    oauthSignin: (name: string, workspace?: string | null) =>
      invoke<McpServerState>("mcp_oauth_signin", { name, workspace: workspace ?? null }),
    oauthSignout: (name: string, workspace?: string | null) =>
      invoke<void>("mcp_oauth_signout", { name, workspace: workspace ?? null }),
    setHttpAuth: (
      name: string,
      headerName: string,
      headerValue: string,
      workspace?: string | null,
    ) =>
      invoke<McpServerState>("mcp_set_http_auth", {
        name,
        headerName,
        headerValue,
        workspace: workspace ?? null,
      }),
    setAutoConnect: (name: string, enabled: boolean) =>
      invoke<void>("mcp_set_auto_connect", { name, enabled }),
    setAutoConnectOnPrompt: (enabled: boolean) =>
      invoke<ExtensionsStateFile>("mcp_set_auto_connect_on_prompt", { enabled }),
    reconnectSaved: (workspace?: string | null) =>
      invoke<string[]>("mcp_reconnect_saved", { workspace: workspace ?? null }),
    autoConnect: (
      spec: string,
      name?: string | null,
      env?: Record<string, string> | null,
      workspace?: string | null,
    ) =>
      invoke<McpConnectReport>("mcp_auto_connect", {
        spec,
        name: name ?? null,
        env: env ?? null,
        workspace: workspace ?? null,
      }),
    callTool: (
      serverName: string,
      toolName: string,
      args: Record<string, unknown>,
      workspace?: string | null,
    ) =>
      invoke<string>("mcp_call_tool", {
        serverName,
        toolName,
        arguments: args,
        workspace: workspace ?? null,
      }),
    readRawConfig: () => invoke<string>("mcp_read_raw_config"),
    saveRawConfig: (raw: string) => invoke<void>("mcp_save_raw_config", { raw }),
  },

  // Secrets Vault, Workflows & GitHub PRs/Issues
  secrets: {
    list: () => invoke<SecretEntry[]>("secrets_list"),
    upsert: (key: string, value: string, scope = "global") =>
      invoke<SecretEntry[]>("secrets_upsert", { key, value, scope }),
    delete: (key: string) => invoke<SecretEntry[]>("secrets_delete", { key }),
  },
  workflows: {
    list: () => invoke<WorkflowDefinition[]>("workflows_list"),
    upsert: (workflow: WorkflowDefinition) =>
      invoke<WorkflowDefinition[]>("workflows_upsert", { workflow }),
    delete: (workflowId: string) => invoke<WorkflowDefinition[]>("workflows_delete", { workflowId }),
    run: (workflowId: string, projectId?: string | null) =>
      invoke<string>("workflows_run", { workflowId, projectId: projectId ?? null }),
  },
  github: {
    repoFeed: (cwd: string) => invoke<GitHubRepoFeed>("github_repo_feed", { cwd }),
  },

  // KX3 v20 Full Parity: Per-Project Skills/MCP, Compaction, Subagents, Hooks, SSH, Gateway
  projectExtensions: {
    get: (projectId: string) =>
      invoke<ProjectExtensionsConfig>("project_extensions_get", { projectId }),
    list: () => invoke<ProjectExtensionsConfig[]>("project_extensions_list"),
    save: (config: ProjectExtensionsConfig) =>
      invoke<ProjectExtensionsConfig>("project_extensions_save", { config }),
  },
  compact: {
    thread: (threadId: string, keepTail = 4) =>
      invoke<{ removed: number; remaining: number }>("thread_compact", { threadId, keepTail }),
  },
  subagents: {
    list: (threadId?: string | null) =>
      invoke<SubagentRunEntity[]>("subagents_list", { threadId: threadId ?? null }),
    onUpdated: (handler: () => void): Promise<UnlistenFn> =>
      listen("subagents:updated", () => handler()),
  },
  hooks: {
    list: () => invoke<HookRule[]>("hooks_list"),
    upsert: (rule: HookRule) => invoke<HookRule[]>("hooks_upsert", { rule }),
    delete: (hookId: string) => invoke<HookRule[]>("hooks_delete", { hookId }),
  },
  ssh: {
    listProfiles: () => invoke<SshHostProfile[]>("ssh_list_profiles"),
  },
  gateway: {
    checkHealth: () => invoke<GatewayHealthReport>("gateway_check_health"),
  },

  // KX3 v21 Antigravity Engine (Artifacts + Proceed, Live Steps/Focus, AskUser, Background Tasks, Schedules, Swarm)
  antigravity: {
    listArtifacts: (threadId: string) =>
      invoke<ArtifactSummary[]>("antigravity_list_artifacts", { threadId }),
    readArtifact: (threadId: string, name: string) =>
      invoke<ArtifactDetail>("antigravity_read_artifact", { threadId, name }),
    writeArtifact: (input: {
      threadId: string;
      name: string;
      content: string;
      summary: string;
      userFacing?: boolean;
      requestFeedback?: boolean;
    }) => invoke<ArtifactSummary>("antigravity_write_artifact", input),
    approveArtifact: (threadId: string, name: string) =>
      invoke<ArtifactSummary>("antigravity_approve_artifact", { threadId, name }),
    getSteps: (threadId: string) => invoke<StepItem[]>("antigravity_get_steps", { threadId }),
    getFocus: (threadId: string) => invoke<string | null>("antigravity_get_focus", { threadId }),
    listPendingQuestions: (threadId?: string | null) =>
      invoke<AskUserPrompt[]>("antigravity_list_pending_questions", { threadId: threadId ?? null }),
    answerQuestion: (requestId: string, answer: AskUserAnswer) =>
      invoke<boolean>("antigravity_answer_question", { requestId, answer }),
    listTasks: () => invoke<BackgroundTaskInfo[]>("antigravity_list_tasks"),
    spawnTask: (input: { threadId?: string | null; label: string; command: string; cwd: string }) =>
      invoke<BackgroundTaskInfo>("antigravity_spawn_task", {
        threadId: input.threadId ?? null,
        label: input.label,
        command: input.command,
        cwd: input.cwd,
      }),
    sendTaskInput: (taskId: string, input: string) =>
      invoke<void>("antigravity_task_send_input", { taskId, input }),
    killTask: (taskId: string) => invoke<BackgroundTaskInfo>("antigravity_kill_task", { taskId }),
    listSchedules: () => invoke<ActiveScheduleTimer[]>("antigravity_list_schedules"),
    createSchedule: (input: {
      threadId?: string | null;
      prompt: string;
      durationSeconds?: number | null;
      cronExpression?: string | null;
    }) =>
      invoke<ActiveScheduleTimer>("antigravity_create_schedule", {
        threadId: input.threadId ?? null,
        prompt: input.prompt,
        durationSeconds: input.durationSeconds ?? null,
        cronExpression: input.cronExpression ?? null,
      }),
    listSubagentDefs: () => invoke<SubagentDefinition[]>("antigravity_list_subagent_defs"),
    listAgentMessages: (threadId?: string | null) =>
      invoke<AgentBusMessage[]>("antigravity_list_agent_messages", { threadId: threadId ?? null }),

    onArtifact: (handler: (art: ArtifactSummary) => void): Promise<UnlistenFn> =>
      listen<ArtifactSummary>("antigravity:artifact", (e) => handler(e.payload)),
    onSteps: (handler: (ev: { threadId: string; steps: StepItem[] }) => void): Promise<UnlistenFn> =>
      listen<{ threadId: string; steps: StepItem[] }>("antigravity:steps", (e) => handler(e.payload)),
    onFocus: (handler: (ev: { threadId: string; focus: string }) => void): Promise<UnlistenFn> =>
      listen<{ threadId: string; focus: string }>("antigravity:focus", (e) => handler(e.payload)),
    onAskUser: (handler: (prompt: AskUserPrompt) => void): Promise<UnlistenFn> =>
      listen<AskUserPrompt>("antigravity:ask_user", (e) => handler(e.payload)),
    onAskUserResolved: (handler: (ev: { requestId: string; threadId: string }) => void): Promise<UnlistenFn> =>
      listen<{ requestId: string; threadId: string }>("antigravity:ask_user_resolved", (e) => handler(e.payload)),
    onTask: (handler: (task: BackgroundTaskInfo) => void): Promise<UnlistenFn> =>
      listen<BackgroundTaskInfo>("antigravity:task", (e) => handler(e.payload)),
    onScheduleFired: (handler: (s: ActiveScheduleTimer) => void): Promise<UnlistenFn> =>
      listen<ActiveScheduleTimer>("antigravity:schedule_fired", (e) => handler(e.payload)),
    onBrowserOpen: (handler: (ev: { url: string }) => void): Promise<UnlistenFn> =>
      listen<{ url: string }>("antigravity:browser_open", (e) => handler(e.payload)),
  },

  // KX3 v21 Rust Mobile Remote Server + Pairing
  remote: {
    status: () => invoke<RemoteHostStatus>("remote_status"),
    start: (bindMode: string, port: number) =>
      invoke<RemoteHostStatus>("remote_start", { bindMode, port }),
    stop: () => invoke<RemoteHostStatus>("remote_stop"),
    rotatePin: () => invoke<RemoteHostStatus>("remote_rotate_pin"),
    revokeDevice: (deviceId: string) =>
      invoke<RemoteHostStatus>("remote_revoke_device", { deviceId }),
    deleteDevice: (deviceId: string) =>
      invoke<RemoteHostStatus>("remote_delete_device", { deviceId }),
  },

  // KX3 v22 Auto Model Icon Resolver & Disk Cache
  modelIcons: {
    resolve: (modelId: string, providerFormat?: string | null, baseUrl?: string | null) =>
      invoke<ModelIconResult>("model_icon_resolve", {
        modelId,
        providerFormat: providerFormat ?? null,
        baseUrl: baseUrl ?? null,
      }),
    resolveBatch: (
      items: Array<{ modelId: string; providerFormat?: string | null; baseUrl?: string | null }>,
    ) =>
      invoke<ModelIconResult[]>("model_icons_resolve_batch", {
        items: items.map((x) => ({
          modelId: x.modelId,
          providerFormat: x.providerFormat ?? null,
          baseUrl: x.baseUrl ?? null,
        })),
      }),
    clearCache: () => invoke<number>("model_icons_clear_cache"),
  },

  // KX3 v22 Universal Tier List Studio
  tierLists: {
    list: () => invoke<TierListEntity[]>("tier_lists_list"),
    upsert: (input: { id?: string | null; title: string; category: string; dataJson: string }) =>
      invoke<TierListEntity>("tier_lists_upsert", {
        id: input.id ?? null,
        title: input.title,
        category: input.category,
        dataJson: input.dataJson,
      }),
    delete: (id: string) => invoke<void>("tier_lists_delete", { id }),
    pickImages: () => invoke<TierPickedImage[]>("tier_lists_pick_images"),
    onUpdated: (handler: (item: TierListEntity) => void): Promise<UnlistenFn> =>
      listen<TierListEntity>("tier_list:updated", (e) => handler(e.payload)),
  },
};
