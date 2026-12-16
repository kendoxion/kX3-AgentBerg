import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Ban, Camera, ChevronDown, FolderGit2, Layers, Mic, MicOff, Paperclip, ShieldAlert, ShieldCheck, Sparkles, Star, X, Zap } from "lucide-react";
import { PERMISSION_MODES, type PermissionMode } from "@shared/types/claudeCode";
import type { HarnessMode, ReasoningEffort } from "@shared/types/entities";
import type { OrchestratorModelTarget, OrchestratorStrategy } from "@shared/types/harness";
import type { EngineMode } from "@shared/types/settings";
import { specialKindOf } from "@shared/types/agents";
import { HERO_VISUALS } from "@shared/domain/dotaHeroStats";
import { effectiveEngineMode } from "@shared/domain/engineModeSwitcher";
import { BUILTIN_SLASH_COMMANDS, projectNameFromSlash } from "@shared/domain/slashCommands";
import { inferVendorKey, pickBestModelForPrompt } from "@shared/domain/taskModelRouter";
import { t } from "@/i18n/dict";
import { useWorkstationStore } from "@/store/useWorkstationStore";
import {
  MENTION_ITEMS,
  MentionPopup,
  ModelPickerPopover,
  PermissionModePopover,
  ProjectFolderPopover,
  SlashPopup,
} from "./ComposerPopups";
import { NEBULA_EFFORT_STOPS, NebulaEffortPopover } from "./NebulaEffortPopover";
import { OrchestratorPopover } from "./OrchestratorPopover";
import { AnchoredPortal } from "@/components/ui/AnchoredPortal";

const HARNESS_MODES: Array<{ id: HarnessMode; label: string }> = [
  { id: "chat", label: "Chat" },
  { id: "plan", label: "Plan" },
  { id: "build", label: "Build" },
  { id: "ultra_codex", label: "Ultra Codex" },
  { id: "debug", label: "Debug" },
  { id: "design_3d", label: "3D/UI" },
  { id: "creator", label: "Creator" },
];

export const Composer: React.FC<{ onSendOverride?: (text: string) => void }> = ({ onSendOverride }) => {
  const settings = useWorkstationStore((s) => s.settings);
  const activeChatId = useWorkstationStore((s) => s.activeChatId);
  const chats = useWorkstationStore((s) => s.chats);
  const folders = useWorkstationStore((s) => s.folders);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const chatFilter = useWorkstationStore((s) => s.chatFilter);
  const skills = useWorkstationStore((s) => s.skills);
  const messages = useWorkstationStore((s) => s.messages);
  const streamingDraft = useWorkstationStore((s) => (s.activeChatId ? s.streamingDrafts[s.activeChatId] : undefined));
  const pendingChat = useWorkstationStore((s) => (s.activeChatId ? s.pendingChats[s.activeChatId] : undefined));
  const draftAttachments = useWorkstationStore((s) => s.draftAttachments);
  const addDraftAttachments = useWorkstationStore((s) => s.addDraftAttachments);
  const removeDraftAttachment = useWorkstationStore((s) => s.removeDraftAttachment);
  const clearDraftAttachments = useWorkstationStore((s) => s.clearDraftAttachments);
  const startNewChat = useWorkstationStore((s) => s.startNewChat);
  const switchEngineMode = useWorkstationStore((s) => s.switchEngineMode);
  const openProjectDirectory = useWorkstationStore((s) => s.openProjectDirectory);
  const bindActiveChatToFolder = useWorkstationStore((s) => s.bindActiveChatToFolder);
  const relocateFolderWorkspace = useWorkstationStore((s) => s.relocateFolderWorkspace);
  const createManagedProject = useWorkstationStore((s) => s.createManagedProject);
  const modelsByProvider = useWorkstationStore((s) => s.modelsByProvider);
  const loadModelsForProvider = useWorkstationStore((s) => s.loadModelsForProvider);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const setWorkbenchTab = useWorkstationStore((s) => s.setWorkbenchTab);
  const setHarnessModeForActiveChat = useWorkstationStore((s) => s.setHarnessModeForActiveChat);
  const toggleFavoriteModel = useWorkstationStore((s) => s.toggleFavoriteModel);
  const markChatPending = useWorkstationStore((s) => s.markChatPending);
  const clearChatPending = useWorkstationStore((s) => s.clearChatPending);
  const updateChatEffortLocally = useWorkstationStore((s) => s.updateChatEffortLocally);
  const cancelActiveAction = useWorkstationStore((s) => s.cancelActiveAction);
  const setPermissionMode = useWorkstationStore((s) => s.setPermissionMode);
  const setUsageModalOpen = useWorkstationStore((s) => s.setUsageModalOpen);
  const composerPrefill = useWorkstationStore((s) => s.composerPrefill);
  const setComposerPrefill = useWorkstationStore((s) => s.setComposerPrefill);
  const revisions = useWorkstationStore((s) => s.revisions);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [text, setText] = useState("");
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [thinkingPickerOpen, setThinkingPickerOpen] = useState(false);
  const [orchestratorOpen, setOrchestratorOpen] = useState(false);
  const [orchestratorEnabled, setOrchestratorEnabled] = useState(false);
  const [orchestratorStrategy, setOrchestratorStrategy] = useState<OrchestratorStrategy>("parallel_swarm");
  const [orchestratorTargets, setOrchestratorTargets] = useState<OrchestratorModelTarget[]>([]);
  const [permPickerOpen, setPermPickerOpen] = useState(false);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [popupIndex, setPopupIndex] = useState(0);
  const [recording, setRecording] = useState(false);
  const [localHarness, setLocalHarness] = useState<HarnessMode>("chat");
  const isRunning = Boolean(streamingDraft || pendingChat);
  const folderBtnRef = useRef<HTMLButtonElement | null>(null);
  const permBtnRef = useRef<HTMLButtonElement | null>(null);
  const modelBtnRef = useRef<HTMLDivElement | null>(null);
  const effortBtnRef = useRef<HTMLButtonElement | null>(null);
  const orchBtnRef = useRef<HTMLButtonElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const recorder = mediaRecRef.current;
      mediaRecRef.current = null;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state !== "inactive") {
          try { recorder.stop(); } catch { /* ignore shutdown races */ }
        }
      }
      const stream = mediaStreamRef.current;
      mediaStreamRef.current = null;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!composerPrefill) return;
    setText((prev) => (prev.trim() ? `${prev}\n${composerPrefill}` : composerPrefill));
    setComposerPrefill(null);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [composerPrefill, setComposerPrefill]);

  const locale = settings?.ui.locale ?? "ru";
  const activeChat = chats.find((c) => c.id === activeChatId);
  const activeFolder = folders.find((f) => f.id === (activeChat?.folderId ?? activeFolderId));
  const engineMode: EngineMode = settings ? effectiveEngineMode(settings.cloud) : "GRANDMASTER";
  const harnessMode: HarnessMode = activeChat?.harnessMode ?? localHarness;

  const activeAgent =
    settings?.agents.agents.find((a) => a.id === (activeChat?.agentId ?? settings.agents.activeAgentId)) ??
    settings?.agents.agents[0];
  const heroKind = activeAgent ? specialKindOf(activeAgent) : "NONE";
  const heroMeta = heroKind !== "NONE" ? HERO_VISUALS[heroKind] : null;

  const activeSelection =
    activeChat?.providerId && activeChat?.modelId
      ? { providerId: activeChat.providerId, modelId: activeChat.modelId, reasoningEffort: activeChat.reasoningEffort }
      : settings?.activeSelection ?? null;

  const isCurrentFavorite = Boolean(
    activeSelection &&
      settings?.favoriteModels?.some(
        (f) => f.providerId === activeSelection.providerId && f.modelId === activeSelection.modelId,
      ),
  );

  const thinkingLabel = useMemo(() => {
    const cur = activeSelection?.reasoningEffort ?? "";
    const meta = NEBULA_EFFORT_STOPS.find((l) => l.value === cur) ?? NEBULA_EFFORT_STOPS[1];
    return meta.tierWord;
  }, [activeSelection?.reasoningEffort]);

  const activeVendorKey = useMemo(() => {
    const prov = settings?.providers.find((p) => p.id === activeSelection?.providerId);
    return inferVendorKey(activeSelection?.modelId ?? "", prov?.name ?? "", prov?.format ?? "");
  }, [settings?.providers, activeSelection?.providerId, activeSelection?.modelId]);

  const skillTriggerMatches = useMemo(() => {
    const m = /(?:^|\s)\$([a-zA-Z0-9_-]*)$/.exec(text);
    if (!m) return [];
    const q = m[1].toLowerCase();
    return skills
      .filter((s) => s.enabled && s.name.toLowerCase().includes(q))
      .slice(0, 7)
      .map((s) => ({ name: s.name, desc: s.description }));
  }, [text, skills]);

  const autoRoutePreview = useMemo(() => {
    if (!settings?.chat.autoTaskRouting || !text.trim()) return null;
    return pickBestModelForPrompt(text, settings, modelsByProvider, {
      harnessMode,
      hasImages: draftAttachments.some((a) => Boolean(a.previewDataUrl)),
    });
  }, [settings, text, modelsByProvider, harnessMode, draftAttachments]);

  const permissionMode: PermissionMode = settings?.tools.permissionMode ?? "acceptEdits";
  const permMeta = PERMISSION_MODES.find((p) => p.id === permissionMode) ?? PERMISSION_MODES[1];

  const suggestedFollowUp = useMemo(() => {
    if (settings?.chat.promptSuggestions === false || messages.length === 0 || streamingDraft || text.trim()) return null;
    if (revisions.length > 0) {
      return locale === "en" ? "Run tests and verify git diff" : "Прогони тесты и проверь git diff";
    }
    if (harnessMode === "plan") {
      return locale === "en" ? "Implement the approved plan step by step" : "Перейди к реализации плана по шагам";
    }
    return locale === "en" ? "Check edge cases and summarize risks" : "Проверь граничные случаи и возможные риски";
  }, [settings?.chat.promptSuggestions, messages.length, streamingDraft, text, revisions.length, harnessMode, locale]);

  const totalTokens = useMemo(() => {
    const lastUsage = [...messages].reverse().find((m) => m.promptTokens != null);
    return (lastUsage?.promptTokens ?? 0) + (lastUsage?.completionTokens ?? 0);
  }, [messages]);

  const slashMatches = useMemo(() => {
    if (!text.startsWith("/") || /\s/.test(text)) return [];
    const typed = text.slice(1).toLowerCase();
    const all = [
      ...BUILTIN_SLASH_COMMANDS.map((c) => ({ name: c.name, desc: locale === "en" ? c.descEn : c.descRu })),
      ...skills.filter((s) => s.enabled).map((s) => ({ name: s.name, desc: s.description })),
    ];
    return all.filter((e) => e.name.startsWith(typed)).slice(0, 7);
  }, [text, skills, locale]);

  const mentionQuery = useMemo(() => {
    const match = /(?:^|\s)@([a-zA-Z]*)$/.exec(text);
    return match ? match[1] : null;
  }, [text]);

  const mentionMatches = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return MENTION_ITEMS.filter((m) => m.token.slice(1).toLowerCase().startsWith(q));
  }, [mentionQuery]);

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed && draftAttachments.length === 0) return;

    if (trimmed === "/compact" && activeChatId) {
      setText("");
      const res = await window.kx3.chats.compactChat(activeChatId, chatFilter === "incognito");
      showToast(res.ok ? "Контекст сжат" : res.error ?? "Ошибка сжатия");
      return;
    }
    if (trimmed === "/revert") {
      setText("");
      setWorkbenchTab("editor_diff");
      return;
    }
    const projName = projectNameFromSlash(trimmed);
    if (projName) {
      setText("");
      await createManagedProject(projName);
      return;
    }
    if (onSendOverride) {
      setText("");
      onSendOverride(trimmed);
      return;
    }

    let targetChatId = activeChatId;
    if (!targetChatId) {
      const created = await startNewChat();
      targetChatId = created.id;
    }

    const slashOrchMatch = /^\/orch(?:\s+([\s\S]+))?$/i.exec(trimmed);
    const shouldOrchestrate = Boolean(slashOrchMatch) || (orchestratorEnabled && orchestratorTargets.length >= 2);
    const effectivePrompt = slashOrchMatch ? (slashOrchMatch[1] ?? "").trim() : trimmed;
    if (slashOrchMatch && !effectivePrompt) {
      setOrchestratorOpen(true);
      setText("");
      return;
    }

    // Immediate 0ms preemptive cancel indicator BEFORE awaiting IPC
    markChatPending(
      targetChatId,
      shouldOrchestrate
        ? locale === "en"
          ? `Orchestrator launching ${Math.max(2, orchestratorTargets.length)} models…`
          : `Оркестратор запускает ${Math.max(2, orchestratorTargets.length)} модели…`
        : locale === "en"
          ? "Connecting to model…"
          : "Подключение к модели…",
    );

    const atts = [...draftAttachments];
    setText("");
    clearDraftAttachments();

    try {
      if (shouldOrchestrate) {
        await window.kx3.chats.runMultiModel({
          chatId: targetChatId,
          prompt: effectivePrompt,
          strategy: orchestratorStrategy,
          targets: orchestratorTargets,
          incognito: chatFilter === "incognito",
          harnessMode: harnessMode === "chat" ? "ultra_codex" : harnessMode,
          folderId: activeFolder?.id ?? null,
        });
        return;
      }

      // Automatic Task-Based Model Router when enabled
      if (settings?.chat.autoTaskRouting && autoRoutePreview?.pick) {
        const pick = autoRoutePreview.pick;
        await window.kx3.chats.updateChat(
          targetChatId,
          {
            providerId: pick.providerId,
            modelId: pick.model.id,
            reasoningEffort: activeSelection?.reasoningEffort ?? null,
          },
          chatFilter === "incognito",
        );
      }

      await window.kx3.chats.sendMessage({
        chatId: targetChatId,
        text: trimmed,
        attachments: atts,
        incognito: chatFilter === "incognito",
        harnessMode,
        folderId: activeFolder?.id ?? null,
      });
    } catch (err) {
      clearChatPending(targetChatId);
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      if (modelPickerOpen || thinkingPickerOpen || orchestratorOpen || permPickerOpen || folderPickerOpen) {
        e.preventDefault();
        setModelPickerOpen(false);
        setThinkingPickerOpen(false);
        setOrchestratorOpen(false);
        setPermPickerOpen(false);
        setFolderPickerOpen(false);
        return;
      }
      if (isRunning) {
        e.preventDefault();
        void cancelActiveAction();
        return;
      }
    }
    if (e.key === "Tab" && !text.trim() && suggestedFollowUp && slashMatches.length === 0 && mentionMatches.length === 0) {
      e.preventDefault();
      setText(suggestedFollowUp);
      return;
    }
    if (slashMatches.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setPopupIndex((i) => (i + 1) % slashMatches.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setPopupIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        const picked = slashMatches[popupIndex % slashMatches.length];
        if (picked) setText(`/${picked.name} `);
        setPopupIndex(0);
        return;
      }
    }
    if (mentionMatches.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setPopupIndex((i) => (i + 1) % mentionMatches.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setPopupIndex((i) => (i - 1 + mentionMatches.length) % mentionMatches.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        const picked = mentionMatches[popupIndex % mentionMatches.length];
        if (picked) setText((prev) => prev.replace(/@[a-zA-Z]*$/, picked.token));
        setPopupIndex(0);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && settings?.chat.enterToSend !== false) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleAttachFiles = async () => {
    const paths = await window.kx3.window.pickFiles();
    if (paths.length === 0) return;
    addDraftAttachments(await window.kx3.chats.prepareAttachments(paths));
  };

  const handleScreenshot = async () => {
    const shot = await window.kx3.window.captureScreen();
    if (!shot) return;
    addDraftAttachments([
      { id: `shot_${Date.now()}`, name: shot.name, mimeType: "image/png", sizeBytes: 0, localPath: shot.localPath, previewDataUrl: shot.dataUrl },
    ]);
    showToast("Скриншот экрана прикреплён");
  };

  const toggleVoice = async () => {
    if (recording) {
      mediaRecRef.current?.stop();
      setRecording(false);
      return;
    }
    let stream: MediaStream | null = null;
    let recorder: MediaRecorder | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      mediaStreamRef.current = stream;
      recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = async () => {
        stream?.getTracks().forEach((track) => track.stop());
        if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
        if (mediaRecRef.current === recorder) mediaRecRef.current = null;
        if (mountedRef.current) setRecording(false);
        if (!mountedRef.current) return;
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const buf = await blob.arrayBuffer();
        const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
        const res = await window.kx3.voice.transcribe(b64);
        if (!mountedRef.current) return;
        if (res.ok && res.text) setText((prev) => (prev ? `${prev} ${res.text}` : res.text!));
        else if (res.error) showToast(res.error);
      };
      mediaRecRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      if (recorder && recorder.state !== "inactive") {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        try { recorder.stop(); } catch { /* ignore recorder startup failures */ }
      }
      if (mediaRecRef.current === recorder) mediaRecRef.current = null;
      stream?.getTracks().forEach((track) => track.stop());
      if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
      if (mountedRef.current) {
        setRecording(false);
        showToast("Нет доступа к микрофону");
      }
    }
  };

  const cycleEngineMode = () => {
    const next: EngineMode = engineMode === "GRANDMASTER" ? "HYBRID" : engineMode === "HYBRID" ? "GOD_MODE" : "GRANDMASTER";
    void switchEngineMode(next);
  };

  const selectModel = async (providerId: string, modelId: string) => {
    if (!settings) return;
    const sel = { providerId, modelId, reasoningEffort: activeSelection?.reasoningEffort ?? null };
    await saveSettings({
      ...settings,
      activeSelection: sel,
      rememberedModels: { ...settings.rememberedModels, [providerId]: { modelId, reasoningEffort: sel.reasoningEffort } },
    });
    if (activeChatId) {
      await window.kx3.chats.updateChat(activeChatId, { providerId, modelId, reasoningEffort: sel.reasoningEffort }, chatFilter === "incognito");
      await useWorkstationStore.getState().refreshFoldersAndChats();
    }
    setModelPickerOpen(false);
  };

  const setReasoningEffort = async (val: string) => {
    const effort = (val || null) as ReasoningEffort | null;
    // Update Zustand synchronously so the slider & pill respond with 0ms latency!
    updateChatEffortLocally(activeChatId, effort);
    const cur = useWorkstationStore.getState().settings;
    if (cur) {
      const sel = activeSelection ?? cur.activeSelection;
      if (sel) {
        await saveSettings({ ...cur, activeSelection: { ...sel, reasoningEffort: effort } });
      }
    }
    if (activeChatId) {
      await window.kx3.chats.updateChat(activeChatId, { reasoningEffort: effort }, chatFilter === "incognito");
    }
    const stop = NEBULA_EFFORT_STOPS.find((s) => s.value === val);
    showToast(`Усилие мышления: ${stop?.tierWord ?? (val || "Auto")}`);
  };

  const changeAgent = async (agentId: string) => {
    if (!settings) return;
    await saveSettings({ ...settings, agents: { ...settings.agents, activeAgentId: agentId } });
    if (activeChatId) {
      await window.kx3.chats.updateChat(activeChatId, { agentId }, chatFilter === "incognito");
      await useWorkstationStore.getState().refreshFoldersAndChats();
    }
  };

  return (
    <div className="relative px-5 pb-3 pt-1.5">
      <SlashPopup matches={slashMatches} activeIndex={popupIndex % Math.max(1, slashMatches.length)} onPick={(name) => setText(`/${name} `)} />
      {skillTriggerMatches.length > 0 && (
        <div
          className="kx-glass-surface absolute bottom-full left-5 right-5 z-30 mb-2 max-w-[520px] overflow-hidden rounded-xl p-1.5"
        >
          <div className="px-2.5 py-0.5 text-[10px] font-medium text-[var(--kx-text-muted)]">$ Skills</div>
          {skillTriggerMatches.map((entry) => (
            <button
              key={entry.name}
              onClick={() => setText((prev) => prev.replace(/\$[a-zA-Z0-9_-]*$/, `$${entry.name} `))}
              className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1 text-left text-xs transition hover:bg-white/[0.08]"
            >
              <span className="font-mono font-semibold text-[var(--kx-secondary)]">${entry.name}</span>
              <span className="truncate text-[var(--kx-text-muted)]">{entry.desc}</span>
            </button>
          ))}
        </div>
      )}
      <MentionPopup
        query={mentionQuery}
        activeIndex={popupIndex % Math.max(1, mentionMatches.length)}
        onPick={(token) => setText((prev) => prev.replace(/@[a-zA-Z]*$/, token))}
      />

      {/* Compact Iridescent Liquid Glass Composer Capsule */}
      <div
        className="kx-glass-surface kx-iridescent-frame w-full max-w-[1120px] rounded-2xl transition"
        onDragOver={(e) => e.preventDefault()}
        onDrop={async (e) => {
          e.preventDefault();
          const files = Array.from(e.dataTransfer.files)
            .map((f) => (f as File & { path?: string }).path)
            .filter((p): p is string => Boolean(p));
          if (files.length > 0) addDraftAttachments(await window.kx3.chats.prepareAttachments(files));
        }}
      >
        {/* Top Micro-Bar (Compact) */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-white/[0.07] px-2.5 py-1 text-[11px]">
          <div className="flex flex-wrap items-center gap-1">
            <button
              onClick={cycleEngineMode}
              className="kx-glass-btn flex h-[22px] items-center rounded-full px-2 text-[10.5px] font-medium text-white"
            >
              {engineMode === "GOD_MODE" ? "God Mode" : engineMode === "HYBRID" ? "Hybrid" : "GrandMaster"}
            </button>

            <button
              ref={folderBtnRef}
              onClick={() => {
                setModelPickerOpen(false);
                setThinkingPickerOpen(false);
                setOrchestratorOpen(false);
                setPermPickerOpen(false);
                setFolderPickerOpen((v) => !v);
              }}
              className={`flex h-[22px] items-center gap-1 rounded-full px-2 text-[10.5px] ${
                activeFolder ? "kx-glass-btn-active" : "kx-glass-btn text-[var(--kx-text-muted)] hover:text-white"
              }`}
              title={activeFolder?.workspacePath ?? undefined}
            >
              <FolderGit2 size={11} className="text-pink-200" />
              <span className="max-w-[150px] truncate">{activeFolder?.name ?? (locale === "en" ? "Folder" : "Папка")}</span>
              {activeFolder?.gitBranch && <span className="font-mono text-[10px] opacity-75">/{activeFolder.gitBranch}</span>}
              <ChevronDown size={10} className="opacity-70" />
            </button>

            {settings && (
              <div className="kx-glass-btn flex h-[22px] items-center gap-1 rounded-full px-2">
                {heroMeta && <img src={`./assets/heroes/${heroMeta.iconFile}`} alt="" className="h-3 w-3 rounded-sm object-cover" />}
                <select
                  value={activeAgent?.id ?? "main"}
                  onChange={(e) => void changeAgent(e.target.value)}
                  className="bg-transparent text-[10.5px] text-[var(--kx-text)] outline-none"
                >
                  {settings.agents.agents.map((a) => (
                    <option key={a.id} value={a.id} className="bg-[#111]">
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex items-center gap-0.5 rounded-full border border-white/[0.08] bg-black/30 p-0.5">
            {HARNESS_MODES.map((hm) => (
              <button
                key={hm.id}
                onClick={() => {
                  setLocalHarness(hm.id);
                  void setHarnessModeForActiveChat(hm.id);
                }}
                className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium transition ${
                  harnessMode === hm.id
                    ? "kx-glass-btn-active"
                    : "text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                {hm.label}
              </button>
            ))}
          </div>
        </div>

        {/* Attachments Strip */}
        {draftAttachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-2.5">
            {draftAttachments.map((att) => (
              <div key={att.id} className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-black/35 px-2 py-1 text-xs">
                {att.previewDataUrl && <img src={att.previewDataUrl} alt="" className="h-5 w-5 rounded object-cover" />}
                <span className="max-w-[150px] truncate font-mono text-[11px]">{att.name}</span>
                <button onClick={() => removeDraftAttachment(att.id)} className="text-[var(--kx-text-muted)] hover:text-white">
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Suggested Follow-Up Prompt Strip (Claude Code Tab-to-accept) */}
        {suggestedFollowUp && (
          <div className="flex items-center justify-between gap-2 border-b border-[var(--kx-hairline)] bg-black/15 px-3.5 py-1 text-[11.5px]">
            <button
              onClick={() => setText(suggestedFollowUp)}
              className="flex min-w-0 items-center gap-1.5 text-left text-[var(--kx-text-muted)] transition hover:text-[var(--kx-text)]"
            >
              <Sparkles size={11} className="shrink-0 text-[var(--kx-primary)]" />
              <span className="truncate">{suggestedFollowUp}</span>
            </button>
            <kbd className="shrink-0 rounded border border-[var(--kx-hairline)] bg-black/25 px-1.5 py-0.2 font-mono text-[10px] text-[var(--kx-text-muted)]">
              Tab
            </kbd>
          </div>
        )}

        {/* Input */}
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setPopupIndex(0);
          }}
          onKeyDown={handleKeyDown}
          rows={2}
          placeholder={locale === "en" ? "Message…" : "Сообщение…"}
          className="max-h-48 w-full resize-none bg-transparent px-4 py-2.5 text-[14.5px] leading-relaxed text-[var(--kx-text)] outline-none placeholder:text-[var(--kx-text-muted)]/45"
        />
        {autoRoutePreview?.pick && (
          <div className="flex items-center gap-1.5 px-4 pb-1 text-[10.5px] text-pink-300/90">
            <Sparkles size={10} />
            <span className="font-mono">{autoRoutePreview.pick.model.id}</span>
          </div>
        )}

        {/* Bottom Controls Row: Compact Liquid Glass Buttons + Portal Popovers */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 pb-2">
          <div className="flex flex-wrap items-center gap-1">
            <button
              onClick={() => void handleAttachFiles()}
              className="kx-glass-icon h-[26px] w-[26px] text-[var(--kx-text-muted)] hover:text-white"
              title={locale === "en" ? "Attach" : "Файлы"}
            >
              <Paperclip size={13} />
            </button>
            <button
              onClick={() => void handleScreenshot()}
              className="kx-glass-icon h-[26px] w-[26px] text-[var(--kx-text-muted)] hover:text-white"
              title={locale === "en" ? "Screenshot" : "Скриншот"}
            >
              <Camera size={13} />
            </button>

            {/* Permission Mode Button */}
            <button
              ref={permBtnRef}
              onClick={() => {
                setModelPickerOpen(false);
                setThinkingPickerOpen(false);
                setOrchestratorOpen(false);
                setFolderPickerOpen(false);
                setPermPickerOpen((v) => !v);
              }}
              className={`flex h-[26px] items-center gap-1 rounded-full px-2 text-[11px] font-medium ${
                permMeta.danger
                  ? "kx-glass-danger"
                  : permissionMode === "plan"
                    ? "kx-glass-btn-active"
                    : "kx-glass-btn text-[var(--kx-text)]"
              }`}
            >
              {permMeta.danger ? <ShieldAlert size={11} className="text-rose-200" /> : <ShieldCheck size={11} className="text-pink-300" />}
              <span>{permMeta.shortRu}</span>
              <ChevronDown size={10} className="opacity-65" />
            </button>

            {/* Model Picker + Favorite Star */}
            <div ref={modelBtnRef} className="kx-glass-btn flex h-[26px] items-center overflow-hidden rounded-full">
              <button
                onClick={() => {
                  setThinkingPickerOpen(false);
                  setPermPickerOpen(false);
                  setOrchestratorOpen(false);
                  setFolderPickerOpen(false);
                  setModelPickerOpen((v) => !v);
                  if (activeSelection?.providerId) void loadModelsForProvider(activeSelection.providerId);
                }}
                className="flex h-full items-center gap-1.5 px-2.5 text-[11px] text-[var(--kx-text)] transition hover:bg-white/[0.06]"
              >
                <img src={`./assets/vendors/ic_vendor_${activeVendorKey}.svg`} alt="" className="h-3.5 w-3.5 shrink-0 object-contain" />
                <span className="max-w-[175px] truncate font-mono text-[11px]">
                  {settings?.chat.autoTaskRouting
                    ? `Auto · ${activeSelection?.modelId ?? "Smart"}`
                    : activeSelection?.modelId ?? (locale === "en" ? "Model" : "Модель")}
                </span>
                <ChevronDown size={11} className="opacity-65" />
              </button>
              {activeSelection && (
                <button
                  onClick={() => void toggleFavoriteModel(activeSelection.providerId, activeSelection.modelId)}
                  className={`flex h-full w-6 items-center justify-center border-l border-white/[0.12] transition hover:bg-white/[0.08] ${
                    isCurrentFavorite ? "text-pink-300" : "text-[var(--kx-text-muted)]/70 hover:text-pink-300"
                  }`}
                >
                  <Star size={11} className={isCurrentFavorite ? "fill-current" : ""} />
                </button>
              )}
            </div>

            {/* Effort Pill */}
            <button
              ref={effortBtnRef}
              onClick={() => {
                setModelPickerOpen(false);
                setPermPickerOpen(false);
                setOrchestratorOpen(false);
                setFolderPickerOpen(false);
                setThinkingPickerOpen((v) => !v);
              }}
              className={`flex h-[26px] items-center gap-1 rounded-full px-2 text-[11px] font-medium ${
                activeSelection?.reasoningEffort && activeSelection.reasoningEffort !== "none"
                  ? "kx-glass-btn-active"
                  : "kx-glass-btn text-[var(--kx-text-muted)] hover:text-white"
              }`}
            >
              <Zap size={10} className="fill-current text-pink-200" />
              <span>{thinkingLabel}</span>
              <ChevronDown size={10} className="opacity-65" />
            </button>

            {/* Orchestrator Pill */}
            <button
              ref={orchBtnRef}
              onClick={() => {
                setModelPickerOpen(false);
                setPermPickerOpen(false);
                setThinkingPickerOpen(false);
                setFolderPickerOpen(false);
                setOrchestratorOpen((v) => !v);
              }}
              className={`flex h-[26px] items-center gap-1 rounded-full px-2 text-[11px] font-medium ${
                orchestratorEnabled && orchestratorTargets.length >= 2
                  ? "kx-glass-btn-active"
                  : "kx-glass-btn text-[var(--kx-text-muted)] hover:text-white"
              }`}
            >
              <Layers size={10} className="text-pink-200" />
              <span>
                {orchestratorEnabled && orchestratorTargets.length >= 2
                  ? `Orch ×${orchestratorTargets.length}`
                  : "Orch"}
              </span>
              <ChevronDown size={10} className="opacity-65" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            {totalTokens > 0 && (
              <button
                onClick={() => setUsageModalOpen(true)}
                className="kx-glass-btn h-[26px] rounded-full px-2 font-mono text-[10.5px] text-[var(--kx-text-muted)] hover:text-white"
              >
                {Math.round(totalTokens / 1000)}k tok
              </button>
            )}
            <button
              onClick={() => void toggleVoice()}
              className={`h-[26px] w-[26px] ${recording ? "kx-glass-danger flex items-center justify-center rounded-[8px]" : "kx-glass-icon text-[var(--kx-text-muted)] hover:text-white"}`}
            >
              {recording ? <MicOff size={13} /> : <Mic size={13} />}
            </button>

            {isRunning ? (
              <button
                onClick={() => void cancelActiveAction()}
                className="kx-glass-danger flex h-[26px] items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold"
                title="Esc"
              >
                <Ban size={12} />
                <span>{locale === "en" ? "Cancel" : "Отменить"}</span>
              </button>
            ) : (
              <button
                onClick={() => void handleSend()}
                disabled={!text.trim() && draftAttachments.length === 0}
                className="kx-glass-btn-active flex h-[26px] w-[28px] items-center justify-center rounded-[8px] disabled:opacity-35"
                title={t(locale, "send")}
              >
                <ArrowUp size={14} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Portal-Anchored Floating Popovers — Guaranteed Above Trigger, Never Clipped */}
      <AnchoredPortal open={folderPickerOpen} anchorRef={folderBtnRef} align="left" onClose={() => setFolderPickerOpen(false)}>
        <ProjectFolderPopover
          folders={folders}
          activeFolder={activeFolder ?? null}
          onPickNewPcFolder={() => void openProjectDirectory()}
          onSelectFolder={(fid) => void bindActiveChatToFolder(fid)}
          onRelocateFolder={(fid) => void relocateFolderWorkspace(fid)}
          onOpenInExplorer={(dirPath) => void window.kx3.window.openFolderPath(dirPath)}
          onClose={() => setFolderPickerOpen(false)}
        />
      </AnchoredPortal>

      <AnchoredPortal open={permPickerOpen} anchorRef={permBtnRef} align="left" onClose={() => setPermPickerOpen(false)}>
        <PermissionModePopover
          mode={permissionMode}
          locale={locale}
          onSelect={(m) => {
            void setPermissionMode(m);
            const meta = PERMISSION_MODES.find((p) => p.id === m);
            if (meta) showToast(meta.labelRu);
          }}
          onClose={() => setPermPickerOpen(false)}
        />
      </AnchoredPortal>

      <AnchoredPortal open={modelPickerOpen && Boolean(settings)} anchorRef={modelBtnRef} align="left" onClose={() => setModelPickerOpen(false)}>
        {settings && (
          <ModelPickerPopover
            settings={settings}
            activeSelection={activeSelection}
            modelsByProvider={modelsByProvider}
            onLoadProvider={(id) => void loadModelsForProvider(id)}
            onSelectModel={(pid, mid) => void selectModel(pid, mid)}
            onToggleFavorite={(pid, mid) => void toggleFavoriteModel(pid, mid)}
            onToggleAutoRoute={(enabled) => {
              void saveSettings({ ...settings, chat: { ...settings.chat, autoTaskRouting: enabled } });
              showToast(enabled ? "Auto-Router ON" : "Auto-Router OFF");
            }}
            onRepairModel={async (pid, mid) => {
              showToast(`Diagnosing ${mid}…`);
              const rep = await window.kx3.providers.diagnoseAndRepairModel(pid, mid);
              await loadModelsForProvider(pid);
              showToast(
                rep.ok
                  ? `${mid} OK (${rep.ttftMs ?? "?"}ms)`
                  : `Repair failed: ${rep.error}`,
              );
            }}
            onClose={() => setModelPickerOpen(false)}
          />
        )}
      </AnchoredPortal>

      <AnchoredPortal open={thinkingPickerOpen} anchorRef={effortBtnRef} align="center" onClose={() => setThinkingPickerOpen(false)}>
        <NebulaEffortPopover
          effort={activeSelection?.reasoningEffort ?? null}
          modelName={activeSelection?.modelId ?? "Astra"}
          locale={locale}
          soundEffects={settings?.ui.soundEffects !== false}
          onChangeEffort={(val) => void setReasoningEffort(val)}
          onOpenModelPicker={() => setModelPickerOpen(true)}
          onClose={() => setThinkingPickerOpen(false)}
        />
      </AnchoredPortal>

      <AnchoredPortal open={orchestratorOpen && Boolean(settings)} anchorRef={orchBtnRef} align="center" onClose={() => setOrchestratorOpen(false)}>
        {settings && (
          <OrchestratorPopover
            settings={settings}
            modelsByProvider={modelsByProvider}
            enabled={orchestratorEnabled}
            strategy={orchestratorStrategy}
            targets={orchestratorTargets}
            locale={locale}
            onSetEnabled={setOrchestratorEnabled}
            onSetStrategy={setOrchestratorStrategy}
            onSetTargets={setOrchestratorTargets}
            onLoadProvider={(id) => void loadModelsForProvider(id)}
            onClose={() => setOrchestratorOpen(false)}
          />
        )}
      </AnchoredPortal>
    </div>
  );
};
