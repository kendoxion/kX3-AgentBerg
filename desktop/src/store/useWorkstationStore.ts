import { create } from "zustand";
import type {
  Attachment,
  ChatEntity,
  FolderEntity,
  HarnessMode,
  MemoryEntity,
  MessageEntity,
  ReasoningEffort,
  ReminderEntity,
  RevisionEntity,
} from "@shared/types/entities";
import type {
  ApprovalRequest,
  ArtifactPayload,
  AskUserRequest,
  GatewayStatusReport,
  McpRuntimeState,
  SkillEntry,
  StreamDraftUpdate,
  SubagentRun,
} from "@shared/types/harness";
import { type AppSettings, type EngineMode, type ModelDescriptor, shouldAutoOpenSetupWizard } from "@shared/types/settings";
import type { PermissionMode, ScheduledTask, SideChatMessage, ViewDensityMode } from "@shared/types/claudeCode";
import type { GoalState } from "@shared/domain/goalJudge";

export type MainViewId = "chat" | "local_ai" | "multitool" | "telegram" | "heroes" | "servers" | "files" | "skills_mcp" | "memory" | "hooks" | "scheduled" | "settings";
export type WorkbenchTabId = "lineage_overview" | "editor_diff" | "browser_artifacts" | "terminal" | "project_plan" | "media_studio" | "hero_hud";
export type ChatListFilter = "active" | "archived" | "trashed" | "incognito";

interface NavEntry {
  view: MainViewId;
  chatId: string | null;
}

export interface UndoAction {
  id: string;
  label: string;
  undo: () => Promise<void>;
}

interface WorkstationState {
  ready: boolean;
  settings: AppSettings | null;
  folders: FolderEntity[];
  chats: ChatEntity[];
  chatFilter: ChatListFilter;
  activeView: MainViewId;
  activeChatId: string | null;
  activeFolderId: string | null;
  messages: MessageEntity[];
  revisions: RevisionEntity[];

  // Isolated high-frequency SSE streaming map (prevents tree-wide re-renders!)
  streamingDrafts: Record<string, StreamDraftUpdate>;
  activeStreamingChatIds: string[];
  streamingStartedAt: Record<string, number>;
  pendingChats: Record<string, { startedAt: number; label: string }>;
  completedChats: Record<string, { finishedAt: number; unread: boolean; durationMs?: number }>;
  pendingApprovals: ApprovalRequest[];
  pendingAsks: AskUserRequest[];
  artifacts: ArtifactPayload[];
  activeArtifactId: string | null;
  subagents: SubagentRun[];
  goalsByChat: Record<string, GoalState>;
  queuesByChat: Record<string, Array<{ id: string; text: string }>>;
  findInChatOpen: boolean;
  goalModalOpen: boolean;
  doctorReport: {
    ok: boolean;
    summary: string;
    checks: Array<{ status: "ok" | "warn" | "fail"; area: string; detail: string }>;
    markdown: string;
  } | null;

  // Models & Cloud status
  modelsByProvider: Record<string, ModelDescriptor[]>;
  gatewayStatus: GatewayStatusReport | null;
  mcpStates: McpRuntimeState[];
  skills: SkillEntry[];
  memories: MemoryEntity[];
  reminders: ReminderEntity[];
  scheduledTasks: ScheduledTask[];

  // Claude Code Desktop overlays (Side Chat Ctrl+;, Shortcuts Ctrl+/, Usage Popover, Diff comment bridge)
  sideChatOpen: boolean;
  sideChatMessages: SideChatMessage[];
  shortcutsModalOpen: boolean;
  usageModalOpen: boolean;
  composerPrefill: string | null;

  // Layout & Navigation
  sidebarOpen: boolean;
  sidebarWidth: number;
  workbenchOpen: boolean;
  workbenchWidth: number;
  workbenchTab: WorkbenchTabId;
  openEditorFilePath: string | null;
  openEditorLine: number | null;
  openRevisionId: string | null;
  mediaStudioPreset: { backend: string; model: string; mode: "image" | "video" } | null;
  browserUrl: string;
  navHistory: NavEntry[];
  navIndex: number;

  // Overlays & Modals
  commandPaletteOpen: boolean;
  quickSummonOpen: boolean;
  dotaProfileOpen: boolean;
  setupWizardOpen: boolean;
  pendingDeepLink: string | null;
  toast: string | null;
  lastUndoAction: UndoAction | null;
  draftAttachments: Attachment[];
  heroSignatureBuff: boolean;

  // Actions
  bootstrap: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  saveSettings: (next: AppSettings) => Promise<void>;
  switchEngineMode: (mode: EngineMode) => Promise<boolean>;
  refreshFoldersAndChats: () => Promise<void>;
  setChatFilter: (filter: ChatListFilter) => Promise<void>;
  navigate: (view: MainViewId, chatId?: string | null) => Promise<void>;
  goBack: () => Promise<void>;
  goForward: () => Promise<void>;
  selectChat: (chatId: string | null) => Promise<void>;
  startNewChat: (folderId?: string | null) => Promise<ChatEntity>;
  openProjectDirectory: () => Promise<FolderEntity | null>;
  bindActiveChatToFolder: (folderId: string | null) => Promise<void>;
  relocateFolderWorkspace: (folderId: string) => Promise<void>;
  createManagedProject: (name: string) => Promise<FolderEntity | null>;
  loadModelsForProvider: (providerId: string) => Promise<void>;
  refreshGatewayStatus: () => Promise<void>;
  refreshSkillsMcp: () => Promise<void>;
  refreshMemories: () => Promise<void>;
  refreshScheduledTasks: () => Promise<void>;
  setPermissionMode: (mode: PermissionMode) => Promise<void>;
  setViewMode: (mode: ViewDensityMode) => Promise<void>;
  setSideChatOpen: (open: boolean) => void;
  sendSideChat: (question: string) => Promise<void>;
  clearSideChat: () => void;
  setShortcutsModalOpen: (open: boolean) => void;
  setUsageModalOpen: (open: boolean) => void;
  setComposerPrefill: (text: string | null) => void;

  setSidebarOpen: (open: boolean) => void;
  setSidebarWidth: (w: number) => void;
  setWorkbenchOpen: (open: boolean, tab?: WorkbenchTabId) => void;
  setWorkbenchWidth: (w: number) => void;
  setWorkbenchTab: (tab: WorkbenchTabId) => void;
  openFileInWorkbench: (filePath: string, line?: number) => void;
  openRevisionInWorkbench: (revisionId: string) => void;
  openMediaStudioWithPreset: (preset: { backend: string; model: string; mode: "image" | "video" }) => void;
  clearMediaStudioPreset: () => void;
  setBrowserUrl: (url: string) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setQuickSummonOpen: (open: boolean) => void;
  setDotaProfileOpen: (open: boolean) => void;
  setSetupWizardOpen: (open: boolean) => void;
  setFindInChatOpen: (open: boolean) => void;
  setGoalModalOpen: (open: boolean) => void;
  setDoctorReport: (report: WorkstationState["doctorReport"]) => void;
  setPendingDeepLink: (link: string | null) => void;
  showToast: (msg: string) => void;
  dismissCompleted: (chatId: string) => void;
  pushUndoAction: (label: string, undo: () => Promise<void>) => void;
  runUndoAction: () => Promise<void>;
  markChatPending: (chatId: string, label?: string) => void;
  clearChatPending: (chatId: string) => void;
  updateChatEffortLocally: (chatId: string | null, effort: ReasoningEffort | null) => void;
  cancelActiveAction: () => Promise<void>;
  toggleFavoriteModel: (providerId: string, modelId: string) => Promise<void>;
  setUiScale: (scale: number) => Promise<void>;
  addDraftAttachments: (items: Attachment[]) => void;
  removeDraftAttachment: (id: string) => void;
  clearDraftAttachments: () => void;
  toggleHeroSignatureBuff: () => void;
  setHarnessModeForActiveChat: (mode: HarnessMode) => Promise<void>;

  // Internal IPC event handlers
  _onStreamUpdate: (upd: StreamDraftUpdate) => void;
  _onChatChanged: (chatId: string) => Promise<void>;
  _onApproval: (req: ApprovalRequest) => void;
  _removeApproval: (id: string) => void;
  _onAskUser: (req: AskUserRequest) => void;
  _removeAskUser: (id: string) => void;
  _onArtifact: (artifact: ArtifactPayload) => void;
  _onSubagent: (run: SubagentRun) => void;
  _onGoalUpdate: (chatId: string, goal: GoalState | null) => void;
  _onQueueUpdate: (chatId: string, items: Array<{ id: string; text: string }>) => void;
}

const pendingStreamUpdates = new Map<string, StreamDraftUpdate>();
let streamRafId: number | null = null;
const chatChangedTimers = new Map<string, ReturnType<typeof setTimeout>>();

export const useWorkstationStore = create<WorkstationState>((set, get) => {
  const applyStreamBatch = (batch: StreamDraftUpdate[]) => {
    if (batch.length === 0) return;
    let anyDone = false;

    set((s) => {
      let nextDrafts = s.streamingDrafts;
      let nextPending = s.pendingChats;
      let nextCompleted = s.completedChats;
      let nextStartedAt = s.streamingStartedAt;
      let activeIdsChanged = false;
      const activeSet = new Set(s.activeStreamingChatIds);

      for (const upd of batch) {
        if (nextPending[upd.chatId]) {
          if (nextPending === s.pendingChats) nextPending = { ...s.pendingChats };
          delete nextPending[upd.chatId];
        }

        if (upd.status === "done" || upd.status === "error") {
          if (upd.status === "done") anyDone = true;
          if (upd.chatId in nextDrafts) {
            if (nextDrafts === s.streamingDrafts) nextDrafts = { ...s.streamingDrafts };
            delete nextDrafts[upd.chatId];
          }
          if (activeSet.delete(upd.chatId)) {
            activeIdsChanged = true;
          }
          if (upd.chatId in nextStartedAt) {
            if (nextStartedAt === s.streamingStartedAt) nextStartedAt = { ...s.streamingStartedAt };
            delete nextStartedAt[upd.chatId];
          }
          if (nextCompleted === s.completedChats) nextCompleted = { ...s.completedChats };
          if (upd.status === "done" && upd.errorText !== "Cancelled") {
            const startedAt = s.streamingStartedAt[upd.chatId];
            nextCompleted[upd.chatId] = {
              finishedAt: Date.now(),
              unread: upd.chatId !== s.activeChatId,
              durationMs: startedAt ? Date.now() - startedAt : undefined,
            };
          } else {
            delete nextCompleted[upd.chatId];
          }
        } else {
          if (nextDrafts === s.streamingDrafts) nextDrafts = { ...s.streamingDrafts };
          nextDrafts[upd.chatId] = upd;
          if (!activeSet.has(upd.chatId)) {
            activeSet.add(upd.chatId);
            activeIdsChanged = true;
          }
          if (!(upd.chatId in nextStartedAt)) {
            if (nextStartedAt === s.streamingStartedAt) nextStartedAt = { ...s.streamingStartedAt };
            nextStartedAt[upd.chatId] = upd.reasoningStartedAt ?? Date.now();
          }
          if (nextCompleted[upd.chatId]) {
            if (nextCompleted === s.completedChats) nextCompleted = { ...s.completedChats };
            delete nextCompleted[upd.chatId];
          }
        }
      }

      return {
        streamingDrafts: nextDrafts,
        activeStreamingChatIds: activeIdsChanged ? Array.from(activeSet) : s.activeStreamingChatIds,
        streamingStartedAt: nextStartedAt,
        pendingChats: nextPending,
        completedChats: nextCompleted,
      };
    });

    if (anyDone) {
      void get().refreshSettings();
    }
  };

  const flushQueuedStreams = () => {
    streamRafId = null;
    if (pendingStreamUpdates.size === 0) return;
    const batch = Array.from(pendingStreamUpdates.values());
    pendingStreamUpdates.clear();
    applyStreamBatch(batch);
  };

  return {
  ready: false,
  settings: null,
  folders: [],
  chats: [],
  chatFilter: "active",
  activeView: "chat",
  activeChatId: null,
  activeFolderId: null,
  messages: [],
  revisions: [],

  streamingDrafts: {},
  activeStreamingChatIds: [],
  streamingStartedAt: {},
  pendingChats: {},
  completedChats: {},
  pendingApprovals: [],
  pendingAsks: [],
  artifacts: [],
  activeArtifactId: null,
  subagents: [],
  goalsByChat: {},
  queuesByChat: {},
  findInChatOpen: false,
  goalModalOpen: false,
  doctorReport: null,

  modelsByProvider: {},
  gatewayStatus: null,
  mcpStates: [],
  skills: [],
  memories: [],
  reminders: [],
  scheduledTasks: [],

  sideChatOpen: false,
  sideChatMessages: [],
  shortcutsModalOpen: false,
  usageModalOpen: false,
  composerPrefill: null,

  sidebarOpen: true,
  sidebarWidth: 256,
  workbenchOpen: false,
  workbenchWidth: 460,
  workbenchTab: "lineage_overview",
  openEditorFilePath: null,
  openEditorLine: null,
  openRevisionId: null,
  mediaStudioPreset: null,
  browserUrl: "https://github.com/kendoxion/kX3-AgentBerg",
  navHistory: [{ view: "chat", chatId: null }],
  navIndex: 0,

  commandPaletteOpen: false,
  quickSummonOpen: false,
  dotaProfileOpen: false,
  setupWizardOpen: false,
  pendingDeepLink: null,
  toast: null,
  lastUndoAction: null,
  draftAttachments: [],
  heroSignatureBuff: false,

  bootstrap: async () => {
    const [settings, folders, chats, skills, mcpStates, memories, reminders, scheduledTasks, localState] = await Promise.all([
      window.kx3.settings.get(),
      window.kx3.chats.listFolders(),
      window.kx3.chats.listChats(),
      window.kx3.skills.list(),
      window.kx3.mcp.listStates(),
      window.kx3.memory.list(),
      window.kx3.memory.listReminders(),
      window.kx3.claude.listScheduledTasks(),
      window.kx3.local?.getState().catch(() => null) ?? Promise.resolve(null),
    ]);

    const autoOpenWizard = shouldAutoOpenSetupWizard(settings, localState?.models.length ?? 0);

    set({
      ready: true,
      settings,
      folders,
      chats,
      skills,
      mcpStates,
      memories,
      reminders,
      scheduledTasks,
      setupWizardOpen: autoOpenWizard,
      activeFolderId: folders[0]?.id ?? null,
    });

    if (settings.ui.uiScale && settings.ui.uiScale !== 1) {
      window.kx3.window.setZoomFactor(settings.ui.uiScale);
    }

    if (settings.activeSelection?.providerId) {
      void get().loadModelsForProvider(settings.activeSelection.providerId);
    }
    // Preload configured BYOK & Local GGUF providers so favorites & model picker are ready instantly
    for (const p of settings.providers) {
      if (p.id !== settings.activeSelection?.providerId && (p.apiKey.trim() || p.format === "LOCAL_GGUF")) {
        void get().loadModelsForProvider(p.id);
      }
    }
    void get().refreshGatewayStatus();
  },

  refreshSettings: async () => {
    const settings = await window.kx3.settings.get();
    set({ settings });
  },

  saveSettings: async (next) => {
    const saved = await window.kx3.settings.save(next);
    set({ settings: saved });
  },

  switchEngineMode: async (mode) => {
    const res = await window.kx3.settings.switchEngineMode(mode);
    set({ settings: res.settings });
    if (!res.ok && res.needsBackendSetup) {
      get().showToast("Подключите Cloudflare God Mode в Настройки → Сеть");
      await get().navigate("settings");
      return false;
    }
    if (res.settings.activeSelection?.providerId) {
      void get().loadModelsForProvider(res.settings.activeSelection.providerId);
    }
    void get().refreshGatewayStatus();
    return true;
  },

  refreshFoldersAndChats: async () => {
    const filter = get().chatFilter;
    const [folders, chats] = await Promise.all([
      window.kx3.chats.listFolders(),
      window.kx3.chats.listChats({
        archived: filter === "archived",
        trashed: filter === "trashed",
        incognito: filter === "incognito",
      }),
    ]);
    set({ folders, chats });
  },

  setChatFilter: async (chatFilter) => {
    set({ chatFilter });
    await get().refreshFoldersAndChats();
  },

  navigate: async (view, chatId) => {
    const targetChatId = chatId !== undefined ? chatId : get().activeChatId;
    const { navHistory, navIndex } = get();
    const nextHist = [...navHistory.slice(0, navIndex + 1), { view, chatId: targetChatId }].slice(-40);
    set({ activeView: view, navHistory: nextHist, navIndex: nextHist.length - 1 });
    if (view === "chat" && chatId !== undefined) {
      await get().selectChat(chatId);
    }
  },

  goBack: async () => {
    const { navHistory, navIndex } = get();
    if (navIndex <= 0) return;
    const nextIdx = navIndex - 1;
    const entry = navHistory[nextIdx];
    set({ activeView: entry.view, navIndex: nextIdx });
    if (entry.view === "chat") await get().selectChat(entry.chatId);
  },

  goForward: async () => {
    const { navHistory, navIndex } = get();
    if (navIndex >= navHistory.length - 1) return;
    const nextIdx = navIndex + 1;
    const entry = navHistory[nextIdx];
    set({ activeView: entry.view, navIndex: nextIdx });
    if (entry.view === "chat") await get().selectChat(entry.chatId);
  },

  selectChat: async (chatId) => {
    const incognito = get().chatFilter === "incognito";
    if (!chatId) {
      set({ activeChatId: null, messages: [], revisions: [] });
      return;
    }
    const [messages, revisions] = await Promise.all([
      window.kx3.chats.getMessages(chatId, incognito),
      incognito ? Promise.resolve([]) : window.kx3.workspace.listRevisions(chatId),
    ]);
    const chat = get().chats.find((c) => c.id === chatId);
    set((s) => {
      const nextCompleted = { ...s.completedChats };
      if (nextCompleted[chatId]?.unread) {
        nextCompleted[chatId] = { ...nextCompleted[chatId], unread: false };
      }
      return {
        activeChatId: chatId,
        activeFolderId: chat?.folderId ?? s.activeFolderId,
        messages,
        revisions,
        completedChats: nextCompleted,
      };
    });
  },

  startNewChat: async (folderId) => {
    const s = get().settings;
    const incognito = get().chatFilter === "incognito";
    const resolvedFolderId = folderId !== undefined ? folderId : get().activeFolderId;
    const chat = await window.kx3.chats.createChat({
      folderId: incognito ? null : resolvedFolderId,
      agentId: s?.agents.activeAgentId ?? "main",
      selection: s?.activeSelection ?? null,
      incognito,
    });
    await get().refreshFoldersAndChats();
    await get().navigate("chat", chat.id);
    return chat;
  },

  openProjectDirectory: async () => {
    const dir = await window.kx3.window.pickDirectory();
    if (!dir) return null;
    const norm = dir.replace(/[\\/]+$/, "").toLowerCase();
    const existing = get().folders.find((f) => (f.workspacePath ?? "").replace(/[\\/]+$/, "").toLowerCase() === norm);
    const name = dir.split(/[\\/]/).filter(Boolean).pop() || "Project";
    const folder = existing ?? (await window.kx3.chats.createFolder({ name, workspacePath: dir }));
    const activeChatId = get().activeChatId;
    const incognito = get().chatFilter === "incognito";
    if (activeChatId && !incognito) {
      await window.kx3.chats.updateChat(activeChatId, { folderId: folder.id }, false);
    }
    await get().refreshFoldersAndChats();
    set({ activeFolderId: folder.id });
    get().showToast(`Папка проекта: ${dir}`);
    return folder;
  },

  bindActiveChatToFolder: async (folderId) => {
    const activeChatId = get().activeChatId;
    const incognito = get().chatFilter === "incognito";
    if (activeChatId && !incognito) {
      await window.kx3.chats.updateChat(activeChatId, { folderId }, false);
      await get().refreshFoldersAndChats();
    }
    set({ activeFolderId: folderId });
    const f = get().folders.find((x) => x.id === folderId);
    get().showToast(f?.workspacePath ? `Сохранение файлов → ${f.workspacePath}` : "Папка проекта отвязана");
  },

  relocateFolderWorkspace: async (folderId) => {
    const dir = await window.kx3.window.pickDirectory();
    if (!dir) return;
    await window.kx3.chats.bindFolderWorkspace(folderId, dir);
    await get().refreshFoldersAndChats();
    get().showToast(`Путь проекта изменён → ${dir}`);
  },

  createManagedProject: async (name) => {
    const picked = await window.kx3.window.pickDirectory();
    if (!picked) return null;
    const folder = await window.kx3.chats.createFolder({ name, workspacePath: picked });
    const activeChatId = get().activeChatId;
    const incognito = get().chatFilter === "incognito";
    if (activeChatId && !incognito) {
      await window.kx3.chats.updateChat(activeChatId, { folderId: folder.id }, false);
    }
    await get().refreshFoldersAndChats();
    set({ activeFolderId: folder.id });
    get().showToast(`Проект «${folder.name}» → ${picked}`);
    return folder;
  },

  loadModelsForProvider: async (providerId) => {
    const list = await window.kx3.gateway.listModels(providerId);
    set((s) => ({ modelsByProvider: { ...s.modelsByProvider, [providerId]: list } }));
  },

  refreshGatewayStatus: async () => {
    const status = await window.kx3.gateway.fetchStatus();
    set({ gatewayStatus: status });
  },

  refreshSkillsMcp: async () => {
    const [skills, mcpStates] = await Promise.all([window.kx3.skills.list(), window.kx3.mcp.listStates()]);
    set({ skills, mcpStates });
  },

  refreshMemories: async () => {
    const [memories, reminders] = await Promise.all([window.kx3.memory.list(), window.kx3.memory.listReminders()]);
    set({ memories, reminders });
  },
  refreshScheduledTasks: async () => {
    const scheduledTasks = await window.kx3.claude.listScheduledTasks();
    set({ scheduledTasks });
  },
  setPermissionMode: async (permissionMode) => {
    const cur = get().settings;
    if (!cur) return;
    await get().saveSettings({ ...cur, tools: { ...cur.tools, permissionMode } });
  },
  setViewMode: async (viewMode) => {
    const cur = get().settings;
    if (!cur) return;
    await get().saveSettings({ ...cur, chat: { ...cur.chat, viewMode } });
  },
  setSideChatOpen: (sideChatOpen) => set({ sideChatOpen }),
  sendSideChat: async (question) => {
    const trimmed = question.trim();
    if (!trimmed) return;
    const userMsg: SideChatMessage = { id: `sc_u_${Date.now()}`, role: "user", content: trimmed, createdAt: Date.now() };
    set((s) => ({ sideChatMessages: [...s.sideChatMessages, userMsg] }));
    const res = await window.kx3.chats.askSideQuestion(get().activeChatId, trimmed, get().chatFilter === "incognito");
    const reply: SideChatMessage = {
      id: `sc_a_${Date.now()}`,
      role: "assistant",
      content: res.ok ? res.answer ?? "" : `Ошибка: ${res.error ?? "Не удалось получить ответ"}`,
      createdAt: Date.now(),
    };
    set((s) => ({ sideChatMessages: [...s.sideChatMessages, reply] }));
  },
  clearSideChat: () => set({ sideChatMessages: [] }),
  setShortcutsModalOpen: (shortcutsModalOpen) => set({ shortcutsModalOpen }),
  setUsageModalOpen: (usageModalOpen) => set({ usageModalOpen }),
  setComposerPrefill: (composerPrefill) => set({ composerPrefill }),

  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setSidebarWidth: (w) => set({ sidebarWidth: Math.max(200, Math.min(360, w)) }),
  setWorkbenchOpen: (open, tab) => set((s) => ({ workbenchOpen: open, workbenchTab: tab ?? s.workbenchTab })),
  setWorkbenchWidth: (w) => set({ workbenchWidth: Math.max(360, Math.min(820, w)) }),
  setWorkbenchTab: (workbenchTab) => set({ workbenchTab, workbenchOpen: true }),
  openFileInWorkbench: (filePath, line) =>
    set({ openEditorFilePath: filePath, openEditorLine: line ?? null, openRevisionId: null, workbenchTab: "editor_diff", workbenchOpen: true }),
  openRevisionInWorkbench: (revisionId) =>
    set({ openRevisionId: revisionId, workbenchTab: "editor_diff", workbenchOpen: true }),
  openMediaStudioWithPreset: (mediaStudioPreset) =>
    set({ mediaStudioPreset, workbenchOpen: true, workbenchTab: "media_studio" }),
  clearMediaStudioPreset: () => set({ mediaStudioPreset: null }),
  setBrowserUrl: (browserUrl) => set({ browserUrl }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setQuickSummonOpen: (quickSummonOpen) => set({ quickSummonOpen }),
  setDotaProfileOpen: (dotaProfileOpen) => set({ dotaProfileOpen }),
  setSetupWizardOpen: (setupWizardOpen) => set({ setupWizardOpen }),
  setFindInChatOpen: (findInChatOpen) => set({ findInChatOpen }),
  setGoalModalOpen: (goalModalOpen) => set({ goalModalOpen }),
  setDoctorReport: (doctorReport) => set({ doctorReport }),
  setPendingDeepLink: (pendingDeepLink) => set({ pendingDeepLink }),
  dismissCompleted: (chatId) =>
    set((s) => {
      if (!s.completedChats[chatId]) return s;
      const next = { ...s.completedChats };
      delete next[chatId];
      return { completedChats: next };
    }),
  showToast: (msg) => {
    set({ toast: msg });
    setTimeout(() => {
      if (get().toast === msg) set({ toast: null });
    }, 4500);
  },
  pushUndoAction: (label, undo) => {
    const id = `undo_${Date.now()}`;
    set({ lastUndoAction: { id, label, undo }, toast: label });
    setTimeout(() => {
      if (get().toast === label) set({ toast: null });
    }, 6000);
  },
  runUndoAction: async () => {
    const action = get().lastUndoAction;
    if (action) {
      set({ lastUndoAction: null, toast: null });
      await action.undo();
      get().showToast(`Отменено: ${action.label}`);
      return;
    }
    // Fallback: undo latest non-rolled-back agent file revision in active chat
    const revs = get().revisions;
    const latest = [...revs].reverse().find((r) => !r.rolledBack);
    if (latest) {
      const outcomes = await window.kx3.workspace.rollbackRevisions([latest.id], "undo", false);
      const done = outcomes.filter((o) => o.status === "done").length;
      const cid = get().activeChatId;
      if (cid) await get().selectChat(cid);
      get().showToast(done > 0 ? `Отменена правка: ${latest.path.split(/[\\/]/).pop()}` : "Файл изменён вручную — откройте Diff");
    }
  },
  markChatPending: (chatId, label = "Подключение к модели...") =>
    set((s) => ({
      pendingChats: { ...s.pendingChats, [chatId]: { startedAt: Date.now(), label } },
    })),
  clearChatPending: (chatId) =>
    set((s) => {
      if (!s.pendingChats[chatId]) return s;
      const next = { ...s.pendingChats };
      delete next[chatId];
      return { pendingChats: next };
    }),
  updateChatEffortLocally: (chatId, effort) =>
    set((s) => ({
      chats: chatId
        ? s.chats.map((c) => (c.id === chatId ? { ...c, reasoningEffort: effort } : c))
        : s.chats,
      settings: s.settings
        ? {
            ...s.settings,
            activeSelection: s.settings.activeSelection
              ? { ...s.settings.activeSelection, reasoningEffort: effort }
              : s.settings.activeSelection,
          }
        : s.settings,
    })),
  cancelActiveAction: async () => {
    const cid = get().activeChatId;
    if (!cid) return;
    const approvals = get().pendingApprovals.filter((a) => a.chatId === cid);
    const asks = get().pendingAsks.filter((a) => a.chatId === cid);
    // Clear UI immediately (0ms perceived cancel latency) before awaiting IPC
    pendingStreamUpdates.delete(cid);
    set((s) => {
      const nextDrafts = { ...s.streamingDrafts };
      delete nextDrafts[cid];
      const nextStartedAt = { ...s.streamingStartedAt };
      delete nextStartedAt[cid];
      const nextPending = { ...s.pendingChats };
      delete nextPending[cid];
      const nextCompleted = { ...s.completedChats };
      delete nextCompleted[cid];
      const hasActive = s.activeStreamingChatIds.includes(cid);
      return {
        streamingDrafts: nextDrafts,
        activeStreamingChatIds: hasActive ? s.activeStreamingChatIds.filter((id) => id !== cid) : s.activeStreamingChatIds,
        streamingStartedAt: nextStartedAt,
        pendingChats: nextPending,
        completedChats: nextCompleted,
        pendingApprovals: s.pendingApprovals.filter((a) => a.chatId !== cid),
        pendingAsks: s.pendingAsks.filter((a) => a.chatId !== cid),
      };
    });
    for (const a of approvals) {
      void window.kx3.chats.resolveApproval(a.id, "deny");
    }
    for (const a of asks) {
      void window.kx3.chats.resolveAskUser(a.id, { chosen: [], skipped: true });
    }
    await window.kx3.chats.cancelStream(cid);
    get().showToast("Запрос отменён");
  },
  toggleFavoriteModel: async (providerId, modelId) => {
    const cur = get().settings;
    if (!cur) return;
    const list = cur.favoriteModels ?? [];
    const exists = list.some((f) => f.providerId === providerId && f.modelId === modelId);
    const nextFavs = exists
      ? list.filter((f) => !(f.providerId === providerId && f.modelId === modelId))
      : [{ providerId, modelId }, ...list].slice(0, 12);
    await get().saveSettings({ ...cur, favoriteModels: nextFavs });
  },
  setUiScale: async (scale) => {
    const clamped = Math.round(Math.max(0.75, Math.min(1.5, scale)) * 100) / 100;
    window.kx3.window.setZoomFactor(clamped);
    const cur = get().settings;
    if (!cur) return;
    await get().saveSettings({ ...cur, ui: { ...cur.ui, uiScale: clamped } });
  },
  addDraftAttachments: (items) => set((s) => ({ draftAttachments: [...s.draftAttachments, ...items] })),
  removeDraftAttachment: (id) => set((s) => ({ draftAttachments: s.draftAttachments.filter((a) => a.id !== id) })),
  clearDraftAttachments: () => set({ draftAttachments: [] }),
  toggleHeroSignatureBuff: () => set((s) => ({ heroSignatureBuff: !s.heroSignatureBuff })),
  setHarnessModeForActiveChat: async (mode) => {
    const id = get().activeChatId;
    if (!id) return;
    await window.kx3.chats.updateChat(id, { harnessMode: mode }, get().chatFilter === "incognito");
    await get().refreshFoldersAndChats();
  },

  _onStreamUpdate: (upd) => {
    const isTerminalOrFirst =
      upd.status === "done" ||
      upd.status === "error" ||
      upd.status === "awaiting_approval" ||
      !get().streamingDrafts[upd.chatId];

    if (isTerminalOrFirst || typeof requestAnimationFrame !== "function") {
      // Flush any queued update for this chat along with this immediate event (0ms TTFT / terminal flush)
      pendingStreamUpdates.set(upd.chatId, upd);
      if (streamRafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(streamRafId);
        streamRafId = null;
      }
      flushQueuedStreams();
      return;
    }

    pendingStreamUpdates.set(upd.chatId, upd);
    if (streamRafId === null) {
      streamRafId = requestAnimationFrame(flushQueuedStreams);
    }
  },

  _onChatChanged: async (chatId) => {
    const existing = chatChangedTimers.get(chatId);
    if (existing) clearTimeout(existing);
    await new Promise<void>((resolve) => {
      const timer = setTimeout(async () => {
        chatChangedTimers.delete(chatId);
        await get().refreshFoldersAndChats();
        if (get().activeChatId === chatId) {
          await get().selectChat(chatId);
        }
        resolve();
      }, 80);
      chatChangedTimers.set(chatId, timer);
    });
  },

  _onApproval: (req) => set((s) => ({ pendingApprovals: [...s.pendingApprovals, req] })),
  _removeApproval: (id) => set((s) => ({ pendingApprovals: s.pendingApprovals.filter((r) => r.id !== id) })),
  _onAskUser: (req) => set((s) => ({ pendingAsks: [...s.pendingAsks, req] })),
  _removeAskUser: (id) => set((s) => ({ pendingAsks: s.pendingAsks.filter((r) => r.id !== id) })),
  _onArtifact: (artifact) =>
    set((s) => ({
      artifacts: [artifact, ...s.artifacts.filter((a) => a.id !== artifact.id)].slice(0, 20),
      activeArtifactId: artifact.id,
      workbenchOpen: true,
      workbenchTab: "browser_artifacts",
    })),
  _onSubagent: (run) =>
    set((s) => ({
      subagents: [run, ...s.subagents.filter((r) => r.id !== run.id)].slice(0, 20),
    })),
  _onGoalUpdate: (chatId, goal) =>
    set((s) => {
      const next = { ...s.goalsByChat };
      if (goal) next[chatId] = goal;
      else delete next[chatId];
      return { goalsByChat: next };
    }),
  _onQueueUpdate: (chatId, items) =>
    set((s) => {
      const next = { ...s.queuesByChat };
      if (items.length > 0) next[chatId] = items;
      else delete next[chatId];
      return { queuesByChat: next };
    }),
};
});
