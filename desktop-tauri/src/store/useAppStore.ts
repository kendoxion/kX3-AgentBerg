import { create } from "zustand";
import { tauriBridge } from "@/transport/tauriBridge";
import { playCompletionSound, playInputNeededSound } from "@/utils/sounds";
import type {
  AppSettings,
  ApprovalRequestEvent,
  ArtifactSummary,
  AskUserAnswer,
  AskUserPrompt,
  AttachmentItem,
  BackgroundTaskInfo,
  ChatStreamEvent,
  CliProviderStatus,
  ExtensionsStateFile,
  GitSummary,
  HarnessMode,
  HookRule,
  MarketplaceItem,
  McpServerState,
  MemoryEntity,
  MessageEntity,
  ModelInfo,
  PermissionMode,
  PluginItem,
  ProjectEntity,
  ProjectExtensionsConfig,
  ReasoningEffort,
  RemoteHostStatus,
  RightPanelTab,
  ScheduledTask,
  SettingsSectionId,
  SkillItem,
  SnapshotEntry,
  SshHostProfile,
  StepItem,
  SubagentRunEntity,
  SystemDiagnostics,
  ThreadEntity,
  TierListEntity,
  UpdateCheckResult,
  UsageStats,
} from "@/types";

export interface ToastNotice {
  id: string;
  title: string;
  description?: string;
  kind: "info" | "success" | "error";
}

interface AppState {
  initialized: boolean;
  loading: boolean;
  settings: AppSettings | null;
  projects: ProjectEntity[];
  threads: ThreadEntity[];
  archivedThreads: ThreadEntity[];
  activeProjectId: string | null;
  activeThreadId: string | null;
  messagesByThread: Record<string, MessageEntity[]>;
  streamingThreadIds: Record<string, boolean>;
  pendingApprovals: Record<string, ApprovalRequestEvent>;
  modelsByProvider: Record<string, ModelInfo[]>;
  cliStatuses: Record<string, CliProviderStatus>;
  cliCheckedAt: number | null;
  cliProbing: boolean;
  gitSummary: GitSummary | null;
  snapshots: SnapshotEntry[];
  scheduledTasks: ScheduledTask[];
  memories: MemoryEntity[];
  diagnostics: SystemDiagnostics | null;
  usageStats: UsageStats | null;
  skills: SkillItem[];
  plugins: PluginItem[];
  marketplace: MarketplaceItem[];
  mcpServers: McpServerState[];
  extensionsState: ExtensionsStateFile | null;
  projectExtensions: Record<string, ProjectExtensionsConfig>;
  subagentRuns: SubagentRunEntity[];
  hooks: HookRule[];
  sshProfiles: SshHostProfile[];
  artifactsByThread: Record<string, ArtifactSummary[]>;
  stepsByThread: Record<string, StepItem[]>;
  focusByThread: Record<string, string | null>;
  pendingQuestions: AskUserPrompt[];
  backgroundTasks: BackgroundTaskInfo[];
  remoteStatus: RemoteHostStatus | null;
  tierLists: TierListEntity[];
  updateInfo: UpdateCheckResult | null;
  updateChecking: boolean;
  updateDownloading: boolean;
  updateProgress: number | null;

  // Navigation history (<- / -> buttons in sidebar header)
  historyStack: string[];
  historyIndex: number;

  // UI Chrome state
  mainView: "chat" | "pull_requests" | "issues" | "tier_list";
  sidebarOpen: boolean;
  sidebarWidth: number;
  settledCollapsed: boolean;
  searchQuery: string;
  threadFilter: "all" | "active" | "settled" | "pinned";
  rightPanel: RightPanelTab;
  rightPanelMaximized: boolean;
  browserPreviewUrl: string;
  appZoom: number;
  settingsOpen: boolean;
  settingsSection: SettingsSectionId;
  settingsSearch: string;
  settingsHighlightId: string | null;
  settingsHighlightNonce: number;
  draftsByThread: Record<string, string>;
  usagePopoverOpen: boolean;
  commandPaletteOpen: boolean;
  toasts: ToastNotice[];

  // Actions
  bootstrap: () => Promise<void>;
  pushToast: (title: string, description?: string, kind?: ToastNotice["kind"]) => void;
  dismissToast: (id: string) => void;

  setMainView: (view: "chat" | "pull_requests" | "issues" | "tier_list") => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarWidth: (width: number) => void;
  toggleSettledCollapsed: () => void;
  setSearchQuery: (q: string) => void;
  setThreadFilter: (f: AppState["threadFilter"]) => void;
  setRightPanel: (tab: RightPanelTab) => void;
  setRightPanelMaximized: (max: boolean) => void;
  openInAppBrowser: (url: string) => void;
  setAppZoom: (zoom: number) => Promise<void>;
  toggleRightPanel: (tab: Exclude<RightPanelTab, null>) => void;
  openSettings: (section?: SettingsSectionId) => void;
  closeSettings: () => void;
  setSettingsSection: (section: SettingsSectionId) => void;
  setSettingsSearch: (q: string) => void;
  jumpToSetting: (section: SettingsSectionId, settingId: string) => void;
  clearSettingsHighlight: () => void;
  setThreadDraft: (threadId: string, text: string) => void;
  setUsagePopoverOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;

  saveSettings: (next: AppSettings) => Promise<void>;
  restoreDefaultSettings: () => Promise<void>;
  importLegacyKx3Settings: () => Promise<void>;

  pickAndAddProject: () => Promise<void>;
  addProjectPath: (path: string) => Promise<void>;
  removeProject: (projectId: string) => Promise<void>;
  selectProject: (projectId: string | null) => Promise<void>;

  selectThread: (threadId: string, recordHistory?: boolean) => Promise<void>;
  createNewThread: (projectId?: string | null) => Promise<ThreadEntity>;
  updateThread: (
    threadId: string,
    patch: Partial<{
      title: string;
      projectId: string | null;
      providerId: string | null;
      modelId: string | null;
      harnessMode: HarnessMode;
      permissionMode: PermissionMode;
      reasoningEffort: ReasoningEffort;
      agentId: string;
      settled: boolean;
      pinned: boolean;
      archived: boolean;
    }>,
  ) => Promise<void>;
  deleteThread: (threadId: string) => Promise<void>;
  navigateBack: () => Promise<void>;
  navigateForward: () => Promise<void>;

  sendMessage: (content: string, attachments?: AttachmentItem[]) => Promise<void>;
  cancelGeneration: (threadId?: string) => Promise<void>;
  resolveApproval: (approvalId: string, approved: boolean) => Promise<void>;
  handleStreamEvent: (ev: ChatStreamEvent) => void;

  fetchModelsForProvider: (providerId: string) => Promise<ModelInfo[]>;
  refreshCliStatuses: () => Promise<void>;
  refreshGit: () => Promise<void>;
  refreshExtras: () => Promise<void>;
  refreshExtensions: () => Promise<void>;
  saveProjectExtensions: (cfg: ProjectExtensionsConfig) => Promise<void>;
  compactActiveThread: () => Promise<void>;
  refreshSubagents: () => Promise<void>;
  refreshHooksAndSsh: () => Promise<void>;
  refreshAntigravityThread: (threadId: string) => Promise<void>;
  refreshBackgroundTasks: () => Promise<void>;
  upsertArtifactEvent: (art: ArtifactSummary) => void;
  setStepsForThread: (threadId: string, steps: StepItem[]) => void;
  setFocusForThread: (threadId: string, focus: string | null) => void;
  pushAskUserPrompt: (prompt: AskUserPrompt) => void;
  removeAskUserPrompt: (requestId: string) => void;
  answerAskUser: (requestId: string, answer: AskUserAnswer) => Promise<void>;
  approveArtifact: (threadId: string, name: string) => Promise<void>;
  upsertBackgroundTaskEvent: (task: BackgroundTaskInfo) => void;
  refreshRemoteStatus: () => Promise<void>;
  startRemote: (bindMode: string, port: number) => Promise<void>;
  stopRemote: () => Promise<void>;
  rotateRemotePin: () => Promise<void>;
  revokeRemoteDevice: (deviceId: string) => Promise<void>;
  refreshTierLists: () => Promise<void>;
  saveTierList: (input: {
    id?: string | null;
    title: string;
    category: string;
    dataJson: string;
  }) => Promise<TierListEntity | null>;
  deleteTierList: (id: string) => Promise<void>;
  checkForUpdates: (silent?: boolean) => Promise<void>;
  downloadUpdate: () => Promise<void>;
  restartToUpdate: () => Promise<void>;
  setUpdateProgress: (percent: number | null) => void;
}

function resolveFontStack(name: string | undefined, kind: "ui" | "mono"): string {
  const raw = (name ?? "").trim();
  if (!raw) {
    return kind === "mono"
      ? `Consolas, "JetBrains Mono", "Cascadia Code", monospace`
      : `"Inter Variable", "Inter", "Segoe UI", system-ui, sans-serif`;
  }
  if (raw.includes(",")) return raw;
  const quoted = /\s/.test(raw) ? `"${raw}"` : raw;
  return kind === "mono"
    ? `${quoted}, Consolas, "JetBrains Mono", monospace`
    : `${quoted}, "Inter Variable", "Segoe UI", system-ui, sans-serif`;
}

function applyThemeToDom(settings: AppSettings) {
  const ap = settings.appearance;
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark = ap.appearanceMode === "system" ? prefersDark : ap.appearanceMode === "dark";
  document.documentElement.classList.toggle("dark", isDark);
  if (ap.themeId && ap.themeId !== "dark" && ap.themeId !== "light") {
    document.documentElement.dataset.themeId = ap.themeId;
  } else {
    delete document.documentElement.dataset.themeId;
  }

  const rootStyle = document.documentElement.style;
  const uiPx = Math.max(12, Math.min(18, ap.fontSizePx || 16));
  // Keep Tailwind rem scaling crisp at 16px while adapting UI base font size smoothly
  const scaledBodyPx = Number((13.5 * (uiPx / 16)).toFixed(2));
  const separate = ap.separateFonts ?? true;
  const codeFont = resolveFontStack(ap.codeFont, "mono");
  const codePx = Math.max(10, Math.min(18, ap.codeFontSizePx ?? 13));
  const promptFont = separate
    ? resolveFontStack(ap.promptFont ?? ap.interfaceFont, "ui")
    : codeFont;
  const promptPx = separate
    ? Math.max(11, Math.min(18, ap.promptFontSizePx ?? 14))
    : codePx;
  const termFont = separate
    ? resolveFontStack(ap.terminalFont, "mono")
    : codeFont;
  const termPx = separate
    ? Math.max(10, Math.min(18, ap.terminalFontSizePx ?? 12))
    : codePx;

  rootStyle.setProperty("--font-ui", resolveFontStack(ap.interfaceFont, "ui"));
  rootStyle.setProperty("--font-prompt", promptFont);
  rootStyle.setProperty("--font-mono", codeFont);
  rootStyle.setProperty("--font-terminal", termFont);
  rootStyle.setProperty("--font-size-ui", `${scaledBodyPx}px`);
  rootStyle.setProperty("--font-size-prompt", `${promptPx}px`);
  rootStyle.setProperty("--font-size-code", `${codePx}px`);
  rootStyle.setProperty("--font-size-terminal", `${termPx}px`);
  document.documentElement.dataset.wordWrap = (ap.wordWrap ?? true) ? "on" : "off";
  document.documentElement.dataset.fontSmoothing = ap.fontSmoothing ? "on" : "off";
  document.documentElement.dataset.buttonDensity = ap.buttonDensity ?? "comfortable";
  const uiScale = Math.max(0.75, Math.min(1.5, ap.uiScale ?? 1.0));
  void tauriBridge.window.setZoom(uiScale).catch(() => {});
  try {
    localStorage.setItem("kx3:theme-id", ap.themeId);
    localStorage.setItem("kx3:appearance-mode", ap.appearanceMode);
  } catch {
    // ignore storage errors
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  loading: false,
  settings: null,
  projects: [],
  threads: [],
  archivedThreads: [],
  activeProjectId: null,
  activeThreadId: null,
  messagesByThread: {},
  streamingThreadIds: {},
  pendingApprovals: {},
  modelsByProvider: {},
  cliStatuses: {},
  cliCheckedAt: null,
  cliProbing: false,
  gitSummary: null,
  snapshots: [],
  scheduledTasks: [],
  memories: [],
  diagnostics: null,
  usageStats: null,
  skills: [],
  plugins: [],
  marketplace: [],
  mcpServers: [],
  extensionsState: null,
  projectExtensions: {},
  subagentRuns: [],
  hooks: [],
  sshProfiles: [],
  artifactsByThread: {},
  stepsByThread: {},
  focusByThread: {},
  pendingQuestions: [],
  backgroundTasks: [],
  remoteStatus: null,
  tierLists: [],
  updateInfo: null,
  updateChecking: false,
  updateDownloading: false,
  updateProgress: null,

  historyStack: [],
  historyIndex: -1,

  mainView: "chat",
  sidebarOpen: true,
  sidebarWidth: 268,
  settledCollapsed: false,
  searchQuery: "",
  threadFilter: "all",
  rightPanel: null,
  rightPanelMaximized: false,
  browserPreviewUrl: "https://www.google.com",
  appZoom: 1,
  settingsOpen: false,
  settingsSection: "general",
  settingsSearch: "",
  settingsHighlightId: null,
  settingsHighlightNonce: 0,
  draftsByThread: {},
  usagePopoverOpen: false,
  commandPaletteOpen: false,
  toasts: [],

  pushToast: (title, description, kind = "info") => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, title, description, kind }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 4200);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  setMainView: (view) => set({ mainView: view }),
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setSidebarWidth: (width) => set({ sidebarWidth: Math.max(220, Math.min(420, width)) }),
  toggleSettledCollapsed: () => set((s) => ({ settledCollapsed: !s.settledCollapsed })),
  setSearchQuery: (q) => set({ searchQuery: q }),
  setThreadFilter: (f) => set({ threadFilter: f }),
  setRightPanel: (tab) =>
    set((s) => ({
      rightPanel: tab,
      rightPanelMaximized: tab === null ? false : s.rightPanelMaximized,
    })),
  setRightPanelMaximized: (max) => set({ rightPanelMaximized: max }),
  openInAppBrowser: (url) =>
    set({
      browserPreviewUrl: url,
      rightPanel: "preview",
      mainView: "chat",
    }),
  setAppZoom: async (zoom) => {
    const clamped = Math.max(0.75, Math.min(1.5, Math.round(zoom * 20) / 20));
    set({ appZoom: clamped });
    try {
      await tauriBridge.window.setZoom(clamped);
    } catch {
      // ignore if outside tauri runtime
    }
    const cur = get().settings;
    if (cur && Math.abs((cur.appearance.uiScale ?? 1) - clamped) > 0.001) {
      const next = structuredClone(cur);
      next.appearance.uiScale = clamped;
      set({ settings: next });
      void tauriBridge.settings.save(next).catch(() => {});
    }
  },
  toggleRightPanel: (tab) =>
    set((s) => ({
      rightPanel: s.rightPanel === tab ? null : tab,
      rightPanelMaximized: s.rightPanel === tab ? false : s.rightPanelMaximized,
    })),
  openSettings: (section) =>
    set((s) => ({
      settingsOpen: true,
      settingsSection: section ?? s.settingsSection,
      settingsSearch: "",
      settingsHighlightId: null,
    })),
  closeSettings: () => set({ settingsOpen: false, settingsHighlightId: null }),
  setSettingsSection: (section) => set({ settingsSection: section, settingsHighlightId: null }),
  setSettingsSearch: (q) => set({ settingsSearch: q }),
  jumpToSetting: (section, settingId) =>
    set((s) => ({
      settingsOpen: true,
      settingsSection: section,
      settingsHighlightId: settingId,
      settingsHighlightNonce: s.settingsHighlightNonce + 1,
    })),
  clearSettingsHighlight: () => set({ settingsHighlightId: null }),
  setThreadDraft: (threadId, text) =>
    set((s) => {
      const next = { ...s.draftsByThread };
      if (text.trim()) next[threadId] = text;
      else delete next[threadId];
      return { draftsByThread: next };
    }),
  setUsagePopoverOpen: (open) => set({ usagePopoverOpen: open }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),

  bootstrap: async () => {
    if (get().initialized) return;
    set({ loading: true });
    try {
      const [settings, projects, allThreads, archivedThreads] = await Promise.all([
        tauriBridge.settings.get(),
        tauriBridge.projects.list(),
        tauriBridge.threads.list(false),
        tauriBridge.threads.list(true),
      ]);
      applyThemeToDom(settings);

      let threads = allThreads;
      const defaultProject = projects[0] ?? null;

      if (threads.length === 0) {
        const created = await tauriBridge.threads.create({
          projectId: defaultProject?.id ?? null,
          title: "New thread",
          providerId: settings.activeProviderId,
          modelId: settings.activeModelId,
          harnessMode: settings.chat.defaultHarnessMode,
          permissionMode: settings.chat.defaultPermissionMode,
          reasoningEffort: settings.chat.defaultReasoningEffort,
          agentId: settings.activeAgentId,
        });
        threads = [created];
      }

      const firstThread = threads[0];
      const msgs = await tauriBridge.threads.messages(firstThread.id);

      set({
        initialized: true,
        loading: false,
        settings,
        projects,
        threads,
        archivedThreads: archivedThreads.filter((t) => t.archivedAt !== null),
        activeProjectId: firstThread.projectId ?? defaultProject?.id ?? null,
        activeThreadId: firstThread.id,
        appZoom: Math.max(0.75, Math.min(1.5, settings.appearance.uiScale ?? 1.0)),
        messagesByThread: { [firstThread.id]: msgs },
        historyStack: [firstThread.id],
        historyIndex: 0,
      });

      // Hydrate secondary data & live Claude/Codex CLI detection without blocking first render
      void get().refreshCliStatuses();
      void get().refreshGit();
      void get().refreshExtras();
      void get().refreshSubagents();
      void get().refreshHooksAndSsh();
      void get().refreshAntigravityThread(firstThread.id);
      void get().refreshBackgroundTasks();
      void get().refreshRemoteStatus();
      void get().refreshTierLists();
      void get()
        .refreshExtensions()
        .then(() => {
          const ws = projects.find((p) => p.id === (firstThread.projectId ?? defaultProject?.id))?.path ?? null;
          return tauriBridge.mcp.reconnectSaved(ws);
        })
        .then((reconnected) => {
          if (reconnected && reconnected.length > 0) {
            void get().refreshExtensions();
          }
        })
        .catch(() => {});
    } catch (err) {
      set({ loading: false, initialized: true });
      get().pushToast("Initialization error", String(err), "error");
    }
  },

  saveSettings: async (next) => {
    try {
      const saved = await tauriBridge.settings.save(next);
      applyThemeToDom(saved);
      set({ settings: saved });
    } catch (err) {
      get().pushToast("Failed to save settings", String(err), "error");
    }
  },

  restoreDefaultSettings: async () => {
    try {
      const defaults = await tauriBridge.settings.restoreDefaults();
      applyThemeToDom(defaults);
      set({ settings: defaults });
      get().pushToast("Device defaults restored", "Settings reset to clean defaults.", "success");
    } catch (err) {
      get().pushToast("Reset failed", String(err), "error");
    }
  },

  importLegacyKx3Settings: async () => {
    try {
      const res = await tauriBridge.settings.importLegacyKx3();
      const [refreshed, projects, threads, allThreads] = await Promise.all([
        tauriBridge.settings.get(),
        tauriBridge.projects.list(),
        tauriBridge.threads.list(false),
        tauriBridge.threads.list(true),
      ]);
      applyThemeToDom(refreshed);
      set({
        settings: refreshed,
        projects,
        threads,
        archivedThreads: allThreads.filter((t) => t.archivedAt !== null),
      });
      void get().refreshExtras();
      void get().refreshCliStatuses();
      get().pushToast("Electron KX3 imported", res.message, "success");
    } catch (err) {
      get().pushToast("Legacy import failed", String(err), "error");
    }
  },

  pickAndAddProject: async () => {
    try {
      const proj = await tauriBridge.projects.pickAndAdd();
      if (!proj) return;
      const projects = await tauriBridge.projects.list();
      set({ projects, activeProjectId: proj.id });
      const activeTid = get().activeThreadId;
      if (activeTid) {
        await get().updateThread(activeTid, { projectId: proj.id });
      }
      await get().refreshGit();
      get().pushToast("Workspace added", proj.path, "success");
    } catch (err) {
      get().pushToast("Could not add workspace", String(err), "error");
    }
  },

  addProjectPath: async (path) => {
    try {
      const proj = await tauriBridge.projects.addPath(path);
      const projects = await tauriBridge.projects.list();
      set({ projects, activeProjectId: proj.id });
      await get().refreshGit();
      get().pushToast("Workspace added", proj.name, "success");
    } catch (err) {
      get().pushToast("Invalid workspace path", String(err), "error");
    }
  },

  removeProject: async (projectId) => {
    try {
      await tauriBridge.projects.remove(projectId);
      const projects = await tauriBridge.projects.list();
      set((s) => ({
        projects,
        activeProjectId: s.activeProjectId === projectId ? projects[0]?.id ?? null : s.activeProjectId,
      }));
    } catch (err) {
      get().pushToast("Could not remove workspace", String(err), "error");
    }
  },

  selectProject: async (projectId) => {
    set({ activeProjectId: projectId });
    const tid = get().activeThreadId;
    if (tid) {
      await get().updateThread(tid, { projectId });
    }
    await get().refreshGit();
    void get().refreshExtensions();
  },

  selectThread: async (threadId, recordHistory = true) => {
    const thread = get().threads.find((t) => t.id === threadId);
    const msgs = await tauriBridge.threads.messages(threadId);
    set((s) => {
      let historyStack = s.historyStack;
      let historyIndex = s.historyIndex;
      if (recordHistory && historyStack[historyIndex] !== threadId) {
        historyStack = [...historyStack.slice(0, historyIndex + 1), threadId].slice(-40);
        historyIndex = historyStack.length - 1;
      }
      return {
        activeThreadId: threadId,
        activeProjectId: thread?.projectId ?? s.activeProjectId,
        messagesByThread: { ...s.messagesByThread, [threadId]: msgs },
        historyStack,
        historyIndex,
      };
    });
    void get().refreshGit();
    void get().refreshAntigravityThread(threadId);
  },

  createNewThread: async (projectId) => {
    const { settings, activeProjectId } = get();
    const targetProjectId = projectId !== undefined ? projectId : activeProjectId;
    const created = await tauriBridge.threads.create({
      projectId: targetProjectId,
      title: "New thread",
      providerId: settings?.activeProviderId ?? null,
      modelId: settings?.activeModelId ?? null,
      harnessMode: settings?.chat.defaultHarnessMode ?? "build",
      permissionMode: settings?.chat.defaultPermissionMode ?? "full_access",
      reasoningEffort: settings?.chat.defaultReasoningEffort ?? "medium",
      agentId: settings?.activeAgentId ?? "main",
    });
    set((s) => {
      const historyStack = [...s.historyStack.slice(0, s.historyIndex + 1), created.id].slice(-40);
      return {
        threads: [created, ...s.threads],
        activeThreadId: created.id,
        activeProjectId: created.projectId ?? s.activeProjectId,
        messagesByThread: { ...s.messagesByThread, [created.id]: [] },
        historyStack,
        historyIndex: historyStack.length - 1,
      };
    });
    return created;
  },

  updateThread: async (threadId, patch) => {
    try {
      const updated = await tauriBridge.threads.update(threadId, patch);
      const [activeList, allList] = await Promise.all([
        tauriBridge.threads.list(false),
        tauriBridge.threads.list(true),
      ]);
      set((s) => {
        const nextActive =
          s.activeThreadId === threadId && updated.archivedAt !== null
            ? activeList[0]?.id ?? null
            : s.activeThreadId;
        return {
          threads: activeList,
          archivedThreads: allList.filter((t) => t.archivedAt !== null),
          activeThreadId: nextActive,
        };
      });
    } catch (err) {
      get().pushToast("Thread update failed", String(err), "error");
    }
  },

  deleteThread: async (threadId) => {
    try {
      await tauriBridge.threads.delete(threadId);
      const [activeList, allList] = await Promise.all([
        tauriBridge.threads.list(false),
        tauriBridge.threads.list(true),
      ]);
      let nextActiveId = get().activeThreadId;
      if (nextActiveId === threadId) {
        nextActiveId = activeList[0]?.id ?? null;
      }
      set({
        threads: activeList,
        archivedThreads: allList.filter((t) => t.archivedAt !== null),
        activeThreadId: nextActiveId,
      });
      if (!nextActiveId) {
        await get().createNewThread();
      }
    } catch (err) {
      get().pushToast("Could not delete thread", String(err), "error");
    }
  },

  navigateBack: async () => {
    const { historyStack, historyIndex } = get();
    if (historyIndex <= 0) return;
    const prevId = historyStack[historyIndex - 1];
    set({ historyIndex: historyIndex - 1 });
    await get().selectThread(prevId, false);
  },

  navigateForward: async () => {
    const { historyStack, historyIndex } = get();
    if (historyIndex >= historyStack.length - 1) return;
    const nextId = historyStack[historyIndex + 1];
    set({ historyIndex: historyIndex + 1 });
    await get().selectThread(nextId, false);
  },

  sendMessage: async (content, attachments = []) => {
    let tid = get().activeThreadId;
    if (!tid) {
      const created = await get().createNewThread();
      tid = created.id;
    }
    const trimmed = content.trim();
    if (!trimmed && attachments.length === 0) return;

    set((s) => ({
      streamingThreadIds: { ...s.streamingThreadIds, [tid!]: true },
    }));

    try {
      await tauriBridge.chat.send({ threadId: tid, content: trimmed, attachments });
      const [msgs, refreshedSettings] = await Promise.all([
        tauriBridge.threads.messages(tid),
        tauriBridge.settings.get(),
      ]);
      set((s) => ({
        messagesByThread: { ...s.messagesByThread, [tid!]: msgs },
        settings: refreshedSettings,
      }));
    } catch (err) {
      set((s) => ({
        streamingThreadIds: { ...s.streamingThreadIds, [tid!]: false },
      }));
      get().pushToast("Send failed", String(err), "error");
    }
  },

  cancelGeneration: async (threadId) => {
    const tid = threadId ?? get().activeThreadId;
    if (!tid) return;
    try {
      await tauriBridge.chat.cancel(tid);
    } catch (err) {
      get().pushToast("Cancel error", String(err), "error");
    }
  },

  resolveApproval: async (approvalId, approved) => {
    try {
      await tauriBridge.chat.resolveApproval(approvalId, approved);
      set((s) => {
        const next = { ...s.pendingApprovals };
        delete next[approvalId];
        return { pendingApprovals: next };
      });
    } catch (err) {
      get().pushToast("Approval error", String(err), "error");
    }
  },

  handleStreamEvent: (ev) => {
    const { threadId, messageId, kind } = ev;
    set((s) => {
      const existing = [...(s.messagesByThread[threadId] ?? [])];
      let idx = existing.findIndex((m) => m.id === messageId);

      if (kind === "start") {
        if (idx === -1) {
          existing.push({
            id: messageId,
            threadId,
            role: "assistant",
            content: "",
            reasoning: null,
            status: "streaming",
            errorText: null,
            modelId: null,
            toolCalls: [],
            attachments: [],
            promptTokens: null,
            completionTokens: null,
            createdAt: Date.now(),
            finishedAt: null,
          });
        }
        return {
          messagesByThread: { ...s.messagesByThread, [threadId]: existing },
          streamingThreadIds: { ...s.streamingThreadIds, [threadId]: true },
        };
      }

      if (kind === "thread_updated") {
        const nextThreads = s.threads.map((t) =>
          t.id === threadId ? { ...t, title: ev.title ?? t.title, updatedAt: Date.now() } : t,
        );
        return { threads: nextThreads };
      }

      if (kind === "approval_request" && ev.approval) {
        return {
          pendingApprovals: {
            ...s.pendingApprovals,
            [ev.approval.approvalId]: ev.approval,
          },
        };
      }

      if (idx === -1 && messageId) {
        existing.push({
          id: messageId,
          threadId,
          role: "assistant",
          content: "",
          reasoning: null,
          status: "streaming",
          errorText: null,
          modelId: null,
          toolCalls: [],
          attachments: [],
          promptTokens: null,
          completionTokens: null,
          createdAt: Date.now(),
          finishedAt: null,
        });
        idx = existing.length - 1;
      }

      if (idx !== -1) {
        const msg = { ...existing[idx] };
        if (kind === "token" && ev.delta) {
          msg.content += ev.delta;
        } else if (kind === "reasoning" && ev.delta) {
          msg.reasoning = (msg.reasoning ?? "") + ev.delta;
        } else if (kind === "tool_start" && ev.toolCall) {
          const calls = [...msg.toolCalls];
          const ci = calls.findIndex((c) => c.id === ev.toolCall!.id);
          if (ci === -1) calls.push(ev.toolCall);
          else calls[ci] = ev.toolCall;
          msg.toolCalls = calls;
        } else if (kind === "tool_result" && ev.toolCall) {
          const calls = [...msg.toolCalls];
          const ci = calls.findIndex((c) => c.id === ev.toolCall!.id);
          if (ci === -1) calls.push(ev.toolCall);
          else calls[ci] = ev.toolCall;
          msg.toolCalls = calls;
        } else if (kind === "done") {
          msg.status = "complete";
          msg.finishedAt = Date.now();
          if (ev.promptTokens != null) msg.promptTokens = ev.promptTokens;
          if (ev.completionTokens != null) msg.completionTokens = ev.completionTokens;
        } else if (kind === "error") {
          msg.status = "error";
          msg.errorText = ev.error ?? "Unknown error";
          msg.finishedAt = Date.now();
        } else if (kind === "cancelled") {
          msg.status = "cancelled";
          msg.finishedAt = Date.now();
        }
        existing[idx] = msg;
      }

      const stillStreaming =
        kind === "done" || kind === "error" || kind === "cancelled"
          ? false
          : s.streamingThreadIds[threadId] ?? true;

      return {
        messagesByThread: { ...s.messagesByThread, [threadId]: existing },
        streamingThreadIds: { ...s.streamingThreadIds, [threadId]: stillStreaming },
      };
    });

    if (kind === "approval_request") {
      const notifMode = get().settings?.general.threadNotifications ?? "off";
      if (notifMode === "sound" || notifMode === "notifications-and-sound") {
        playInputNeededSound();
      }
    }

    if (kind === "done" || kind === "error" || kind === "cancelled") {
      void get().refreshGit();
      void get().refreshExtras();
      const s = get().settings;
      const notifMode = s?.general.threadNotifications ?? "off";
      const playSound = notifMode === "sound" || notifMode === "notifications-and-sound";
      if (playSound) {
        if (kind === "error") {
          playInputNeededSound();
        } else if (kind === "done" && !s?.general.onlyWhenThreadNeedsYou) {
          playCompletionSound();
        }
      }
      if (kind === "done" && s?.general.inAppNotifications) {
        get().pushToast("Turn completed", "KX3 Code finished generating.", "success");
      }
    }
  },

  fetchModelsForProvider: async (providerId) => {
    try {
      const models = await tauriBridge.chat.listModels(providerId);
      set((s) => ({
        modelsByProvider: { ...s.modelsByProvider, [providerId]: models },
      }));
      return models;
    } catch {
      return get().modelsByProvider[providerId] ?? [];
    }
  },

  refreshCliStatuses: async () => {
    set({ cliProbing: true });
    try {
      const list = await tauriBridge.cli.probeAll();
      const map: Record<string, CliProviderStatus> = {};
      const modelsPatch: Record<string, ModelInfo[]> = {};
      for (const st of list) {
        map[st.providerId] = st;
        if (st.models.length > 0) {
          modelsPatch[st.providerId] = st.models;
        }
      }
      set((s) => ({
        cliStatuses: map,
        cliCheckedAt: Date.now(),
        cliProbing: false,
        modelsByProvider: { ...s.modelsByProvider, ...modelsPatch },
      }));
    } catch {
      set({ cliProbing: false });
    }
  },

  refreshGit: async () => {
    const { projects, activeProjectId } = get();
    const proj = projects.find((p) => p.id === activeProjectId);
    if (!proj) {
      set({ gitSummary: null });
      return;
    }
    try {
      const gitSummary = await tauriBridge.git.summary(proj.path);
      set({ gitSummary });
    } catch {
      set({ gitSummary: null });
    }
  },

  refreshExtras: async () => {
    try {
      const [snapshots, scheduledTasks, memories, diagnostics, usageStats] = await Promise.all([
        tauriBridge.extras.listSnapshots(),
        tauriBridge.extras.listScheduledTasks(),
        tauriBridge.extras.listMemories(),
        tauriBridge.extras.diagnostics(),
        tauriBridge.extras.usageStats(),
      ]);
      set({ snapshots, scheduledTasks, memories, diagnostics, usageStats });
    } catch {
      // ignore non-critical refresh errors
    }
  },

  refreshExtensions: async () => {
    try {
      const { projects, activeProjectId } = get();
      const ws = projects.find((p) => p.id === activeProjectId)?.path ?? null;
      const [skills, plugins, marketplace, mcpServers, extensionsState, projExtList] = await Promise.all([
        tauriBridge.extensions.listSkills(ws),
        tauriBridge.extensions.listPlugins(ws),
        tauriBridge.extensions.listMarketplace(ws),
        tauriBridge.mcp.listServers(ws),
        tauriBridge.extensions.getState(),
        tauriBridge.projectExtensions.list().catch(() => [] as ProjectExtensionsConfig[]),
      ]);
      const projectExtensions: Record<string, ProjectExtensionsConfig> = {};
      for (const cfg of projExtList) {
        projectExtensions[cfg.projectId] = cfg;
      }
      set({ skills, plugins, marketplace, mcpServers, extensionsState, projectExtensions });
    } catch {
      // ignore non-critical refresh errors
    }
  },

  saveProjectExtensions: async (cfg) => {
    try {
      const saved = await tauriBridge.projectExtensions.save(cfg);
      set((s) => ({
        projectExtensions: { ...s.projectExtensions, [saved.projectId]: saved },
      }));
      get().pushToast(
        "Project Skills & MCP saved",
        saved.skillMode === "custom"
          ? `Custom: ${saved.enabledSkills.length} skills · ${saved.autoMcpServers.length} MCP`
          : `Inherit global · ${saved.autoMcpServers.length} pinned MCP`,
        "success",
      );
    } catch (err) {
      get().pushToast("Save failed", String(err), "error");
    }
  },

  compactActiveThread: async () => {
    const tid = get().activeThreadId;
    if (!tid) return;
    try {
      const res = await tauriBridge.compact.thread(tid, 4);
      const msgs = await tauriBridge.threads.messages(tid);
      set((s) => ({
        messagesByThread: { ...s.messagesByThread, [tid]: msgs },
      }));
      get().pushToast(
        "Context compacted",
        res.removed > 0
          ? `Condensed ${res.removed} older messages (${res.remaining} kept).`
          : "Thread is already compact.",
        "success",
      );
    } catch (err) {
      get().pushToast("Compact failed", String(err), "error");
    }
  },

  refreshSubagents: async () => {
    try {
      const runs = await tauriBridge.subagents.list(get().activeThreadId);
      set({ subagentRuns: runs });
    } catch {
      // ignore
    }
  },

  refreshHooksAndSsh: async () => {
    try {
      const [hooks, sshProfiles] = await Promise.all([
        tauriBridge.hooks.list(),
        tauriBridge.ssh.listProfiles(),
      ]);
      set({ hooks, sshProfiles });
    } catch {
      // ignore
    }
  },

  refreshAntigravityThread: async (threadId) => {
    try {
      const [artifacts, steps, focus, pending] = await Promise.all([
        tauriBridge.antigravity.listArtifacts(threadId),
        tauriBridge.antigravity.getSteps(threadId),
        tauriBridge.antigravity.getFocus(threadId),
        tauriBridge.antigravity.listPendingQuestions(null),
      ]);
      set((s) => ({
        artifactsByThread: { ...s.artifactsByThread, [threadId]: artifacts },
        stepsByThread: { ...s.stepsByThread, [threadId]: steps },
        focusByThread: { ...s.focusByThread, [threadId]: focus },
        pendingQuestions: pending,
      }));
    } catch {
      // ignore
    }
  },

  refreshBackgroundTasks: async () => {
    try {
      const tasks = await tauriBridge.antigravity.listTasks();
      set({ backgroundTasks: tasks });
    } catch {
      // ignore
    }
  },

  upsertArtifactEvent: (art) =>
    set((s) => {
      const cur = s.artifactsByThread[art.threadId] ?? [];
      const next = [art, ...cur.filter((a) => a.name !== art.name)];
      return {
        artifactsByThread: { ...s.artifactsByThread, [art.threadId]: next },
      };
    }),

  setStepsForThread: (threadId, steps) =>
    set((s) => ({ stepsByThread: { ...s.stepsByThread, [threadId]: steps } })),

  setFocusForThread: (threadId, focus) =>
    set((s) => ({ focusByThread: { ...s.focusByThread, [threadId]: focus } })),

  pushAskUserPrompt: (prompt) =>
    set((s) => ({
      pendingQuestions: [
        ...s.pendingQuestions.filter((q) => q.requestId !== prompt.requestId),
        prompt,
      ],
    })),

  removeAskUserPrompt: (requestId) =>
    set((s) => ({
      pendingQuestions: s.pendingQuestions.filter((q) => q.requestId !== requestId),
    })),

  answerAskUser: async (requestId, answer) => {
    try {
      await tauriBridge.antigravity.answerQuestion(requestId, answer);
      get().removeAskUserPrompt(requestId);
    } catch (err) {
      get().pushToast("Answer failed", String(err), "error");
    }
  },

  approveArtifact: async (threadId, name) => {
    try {
      const updated = await tauriBridge.antigravity.approveArtifact(threadId, name);
      get().upsertArtifactEvent(updated);
      get().pushToast("Plan approved", `${name} marked Proceed`, "success");
    } catch (err) {
      get().pushToast("Approve failed", String(err), "error");
    }
  },

  upsertBackgroundTaskEvent: (task) =>
    set((s) => ({
      backgroundTasks: [task, ...s.backgroundTasks.filter((t) => t.id !== task.id)],
    })),

  refreshRemoteStatus: async () => {
    try {
      const st = await tauriBridge.remote.status();
      set({ remoteStatus: st });
    } catch {
      // ignore
    }
  },

  startRemote: async (bindMode, port) => {
    try {
      const st = await tauriBridge.remote.start(bindMode, port);
      set({ remoteStatus: st });
      get().pushToast("Mobile Remote started", `Listening on :${st.port} (${st.bindMode})`, "success");
    } catch (err) {
      get().pushToast("Remote start failed", String(err), "error");
    }
  },

  stopRemote: async () => {
    try {
      const st = await tauriBridge.remote.stop();
      set({ remoteStatus: st });
      get().pushToast("Mobile Remote stopped", "No longer accepting remote connections", "info");
    } catch (err) {
      get().pushToast("Remote stop failed", String(err), "error");
    }
  },

  rotateRemotePin: async () => {
    try {
      const st = await tauriBridge.remote.rotatePin();
      set({ remoteStatus: st });
      get().pushToast("Pairing PIN rotated", `New PIN: ${st.pairingPin}`, "success");
    } catch (err) {
      get().pushToast("Rotate PIN failed", String(err), "error");
    }
  },

  revokeRemoteDevice: async (deviceId) => {
    try {
      const st = await tauriBridge.remote.revokeDevice(deviceId);
      set({ remoteStatus: st });
      get().pushToast("Device revoked", "Token invalidated immediately (HTTP 401)", "success");
    } catch (err) {
      get().pushToast("Revoke failed", String(err), "error");
    }
  },

  refreshTierLists: async () => {
    try {
      const list = await tauriBridge.tierLists.list();
      set({ tierLists: list });
    } catch {
      // ignore
    }
  },

  saveTierList: async (input) => {
    try {
      const saved = await tauriBridge.tierLists.upsert(input);
      set((s) => ({
        tierLists: [saved, ...s.tierLists.filter((x) => x.id !== saved.id)],
      }));
      return saved;
    } catch (err) {
      get().pushToast("Save tier list failed", String(err), "error");
      return null;
    }
  },

  deleteTierList: async (id) => {
    try {
      await tauriBridge.tierLists.delete(id);
      set((s) => ({ tierLists: s.tierLists.filter((x) => x.id !== id) }));
      get().pushToast("Tier list deleted", undefined, "info");
    } catch (err) {
      get().pushToast("Delete failed", String(err), "error");
    }
  },

  setUpdateProgress: (percent) => set({ updateProgress: percent }),

  checkForUpdates: async (silent = false) => {
    if (get().updateChecking) return;
    set({ updateChecking: true });
    try {
      const info = await tauriBridge.updater.check();
      set({ updateInfo: info, updateChecking: false });
      if (info.updateAvailable && info.downloadUrl && !info.downloaded) {
        // Auto-download in background so "Restart to update" appears ready to click
        void get().downloadUpdate();
      } else if (!silent) {
        if (info.updateAvailable) {
          get().pushToast(
            `Update v${info.latestVersion} available`,
            info.downloaded
              ? "Ready! Click Restart to update in the top bar."
              : "Release published on GitHub (waiting for Windows binary asset).",
            "info",
          );
        } else {
          get().pushToast("Up to date", `KX3 Code v${info.currentVersion} is the latest release.`, "success");
        }
      }
    } catch (err) {
      set({ updateChecking: false });
      if (!silent) {
        get().pushToast("Update check failed", String(err), "error");
      }
    }
  },

  downloadUpdate: async () => {
    const info = get().updateInfo;
    if (!info || !info.downloadUrl || get().updateDownloading) return;
    set({ updateDownloading: true, updateProgress: 0 });
    try {
      const stagedPath = await tauriBridge.updater.download(info.latestVersion, info.downloadUrl);
      set((s) => ({
        updateDownloading: false,
        updateProgress: 100,
        updateInfo: s.updateInfo
          ? { ...s.updateInfo, downloaded: true, stagedPath }
          : null,
      }));
      get().pushToast(
        `KX3 Code v${info.latestVersion} ready`,
        "Click Restart to update in the top bar to apply.",
        "success",
      );
    } catch (err) {
      set({ updateDownloading: false, updateProgress: null });
      get().pushToast("Update download failed", String(err), "error");
    }
  },

  restartToUpdate: async () => {
    const info = get().updateInfo;
    if (!info) return;
    if (info.downloaded && info.stagedPath) {
      try {
        await tauriBridge.updater.restartAndApply(info.stagedPath);
      } catch (err) {
        get().pushToast("Restart update failed", String(err), "error");
      }
    } else if (info.downloadUrl) {
      await get().downloadUpdate();
    } else {
      await tauriBridge.extras.openUrl(info.releaseUrl);
    }
  },
}));
