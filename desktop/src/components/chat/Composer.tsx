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
  const composerRootRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Native desktop click-outside dismissal for all anchored popovers
  useEffect(() => {
    if (!modelPickerOpen && !thinkingPickerOpen && !orchestratorOpen && !permPickerOpen && !folderPickerOpen) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (composerRootRef.current && !composerRootRef.current.contains(ev.target as Node)) {
        setModelPickerOpen(false);
        setThinkingPickerOpen(false);
        setOrchestratorOpen(false);
        setPermPickerOpen(false);
        setFolderPickerOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [modelPickerOpen, thinkingPickerOpen, orchestratorOpen, permPickerOpen, folderPickerOpen]);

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
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const buf = await blob.arrayBuffer();
        const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
        const res = await window.kx3.voice.transcribe(b64);
        if (res.ok && res.text) setText((prev) => (prev ? `${prev} ${res.text}` : res.text!));
        else if (res.error) showToast(res.error);
      };
      rec.start();
      mediaRecRef.current = rec;
      setRecording(true);
    } catch {
      showToast("Нет доступа к микрофону");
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
    <div ref={composerRootRef} className="relative px-6 pb-4 pt-2">
      <SlashPopup matches={slashMatches} activeIndex={popupIndex % Math.max(1, slashMatches.length)} onPick={(name) => setText(`/${name} `)} />
      {skillTriggerMatches.length > 0 && (
        <div
          className="kx-glass-surface absolute bottom-full left-6 right-6 z-30 mb-2 max-w-[540px] overflow-hidden rounded-2xl p-1.5"
        >
          <div className="px-3 py-1 text-[10.5px] font-medium text-[var(--kx-text-muted)]">$ Skills</div>
          {skillTriggerMatches.map((entry) => (
            <button
              key={entry.name}
              onClick={() => setText((prev) => prev.replace(/\$[a-zA-Z0-9_-]*$/, `$${entry.name} `))}
              className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-left text-xs transition hover:bg-white/[0.08]"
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

      {/* Fluid Left-Aligned Iridescent Liquid Glass Composer Capsule */}
      <div
        className="kx-glass-surface kx-iridescent-frame w-full max-w-[1120px] rounded-[22px] transition"
        onDragOver={(e) => e.preventDefault()}
        onDrop={async (e) => {
          e.preventDefault();
          const files = Array.from(e.dataTransfer.files)
            .map((f) => (f as File & { path?: string }).path)
            .filter((p): p is string => Boolean(p));
          if (files.length > 0) addDraftAttachments(await window.kx3.chats.prepareAttachments(files));
        }}
      >
        {/* Top Micro-Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-3 py-1.5 text-[12px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={cycleEngineMode}
              className="kx-glass-btn rounded-full px-2.5 py-0.5 text-[11px] font-medium text-white"
            >
              {engineMode === "GOD_MODE" ? "God Mode" : engineMode === "HYBRID" ? "Hybrid" : "GrandMaster"}
            </button>

            <div className="relative">
              <button
                onClick={() => {
                  setModelPickerOpen(false);
                  setThinkingPickerOpen(false);
                  setOrchestratorOpen(false);
                  setPermPickerOpen(false);
                  setFolderPickerOpen(!folderPickerOpen);
                }}
                className={`flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] ${
                  activeFolder ? "kx-glass-btn-active" : "kx-glass-btn text-[var(--kx-text-muted)] hover:text-white"
                }`}
                title={activeFolder?.workspacePath ?? undefined}
              >
                <FolderGit2 size={12} className="text-pink-200" />
                <span className="max-w-[165px] truncate">{activeFolder?.name ?? (locale === "en" ? "Folder" : "Папка")}</span>
                {activeFolder?.gitBranch && <span className="font-mono text-[10.5px] opacity-75">/{activeFolder.gitBranch}</span>}
                <ChevronDown size={11} className="opacity-70" />
              </button>
              {folderPickerOpen && (
                <ProjectFolderPopover
                  folders={folders}
                  activeFolder={activeFolder ?? null}
                  onPickNewPcFolder={() => void openProjectDirectory()}
                  onSelectFolder={(fid) => void bindActiveChatToFolder(fid)}
                  onRelocateFolder={(fid) => void relocateFolderWorkspace(fid)}
                  onOpenInExplorer={(dirPath) => void window.kx3.window.openFolderPath(dirPath)}
                  onClose={() => setFolderPickerOpen(false)}
                />
              )}
            </div>

            {settings && (
              <div className="kx-glass-btn flex items-center gap-1.5 rounded-full px-2.5 py-0.5">
                {heroMeta && <img src={`./assets/heroes/${heroMeta.iconFile}`} alt="" className="h-3.5 w-3.5 rounded-sm object-cover" />}
                <select
                  value={activeAgent?.id ?? "main"}
                  onChange={(e) => void changeAgent(e.target.value)}
                  className="bg-transparent text-[11.5px] text-[var(--kx-text)] outline-none"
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

          <div className="flex items-center gap-0.5 rounded-full border border-white/[0.09] bg-black/30 p-0.5">
            {HARNESS_MODES.map((hm) => (
              <button
                key={hm.id}
                onClick={() => {
                  setLocalHarness(hm.id);
                  void setHarnessModeForActiveChat(hm.id);
                }}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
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

        {/* Bottom Controls Row: Liquid Glass Buttons with Directly Anchored Popovers */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => void handleAttachFiles()}
              className="kx-glass-icon h-8 w-8 text-[var(--kx-text-muted)] hover:text-white"
              title={locale === "en" ? "Attach" : "Файлы"}
            >
              <Paperclip size={14} />
            </button>
            <button
              onClick={() => void handleScreenshot()}
              className="kx-glass-icon h-8 w-8 text-[var(--kx-text-muted)] hover:text-white"
              title={locale === "en" ? "Screenshot" : "Скриншот"}
            >
              <Camera size={14} />
            </button>

            {/* Permission Mode Button + Anchored Popover */}
            <div className="relative">
              <button
                onClick={() => {
                  setModelPickerOpen(false);
                  setThinkingPickerOpen(false);
                  setOrchestratorOpen(false);
                  setFolderPickerOpen(false);
                  setPermPickerOpen(!permPickerOpen);
                }}
                className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium ${
                  permMeta.danger
                    ? "kx-glass-danger"
                    : permissionMode === "plan"
                      ? "kx-glass-btn-active"
                      : "kx-glass-btn text-[var(--kx-text)]"
                }`}
              >
                {permMeta.danger ? <ShieldAlert size={12} className="text-rose-200" /> : <ShieldCheck size={12} className="text-pink-300" />}
                <span>{permMeta.shortRu}</span>
                <ChevronDown size={11} className="opacity-65" />
              </button>
              {permPickerOpen && (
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
              )}
            </div>

            {/* Model Picker + Favorite Star + Anchored Popover */}
            <div className="relative flex items-center">
              <div className="kx-glass-btn flex h-8 items-center overflow-hidden rounded-full">
                <button
                  onClick={() => {
                    setThinkingPickerOpen(false);
                    setPermPickerOpen(false);
                    setOrchestratorOpen(false);
                    setFolderPickerOpen(false);
                    setModelPickerOpen(!modelPickerOpen);
                    if (activeSelection?.providerId) void loadModelsForProvider(activeSelection.providerId);
                  }}
                  className="flex h-full items-center gap-1.5 px-3 text-[12px] text-[var(--kx-text)] transition hover:bg-white/[0.06]"
                >
                  <img src={`./assets/vendors/ic_vendor_${activeVendorKey}.svg`} alt="" className="h-3.5 w-3.5 shrink-0 object-contain" />
                  <span className="max-w-[185px] truncate font-mono text-[11.5px]">
                    {settings?.chat.autoTaskRouting
                      ? `Auto · ${activeSelection?.modelId ?? "Smart"}`
                      : activeSelection?.modelId ?? (locale === "en" ? "Model" : "Модель")}
                  </span>
                  <ChevronDown size={12} className="opacity-65" />
                </button>
                {activeSelection && (
                  <button
                    onClick={() => void toggleFavoriteModel(activeSelection.providerId, activeSelection.modelId)}
                    className={`flex h-full w-8 items-center justify-center border-l border-white/[0.12] transition hover:bg-white/[0.08] ${
                      isCurrentFavorite ? "text-pink-300" : "text-[var(--kx-text-muted)]/70 hover:text-pink-300"
                    }`}
                  >
                    <Star size={12} className={isCurrentFavorite ? "fill-current" : ""} />
                  </button>
                )}
              </div>
              {modelPickerOpen && settings && (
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
            </div>

            {/* Effort Pill + Directly Anchored Effort Slider Popover */}
            <div className="relative">
              <button
                onClick={() => {
                  setModelPickerOpen(false);
                  setPermPickerOpen(false);
                  setOrchestratorOpen(false);
                  setFolderPickerOpen(false);
                  setThinkingPickerOpen(!thinkingPickerOpen);
                }}
                className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium ${
                  activeSelection?.reasoningEffort && activeSelection.reasoningEffort !== "none"
                    ? "kx-glass-btn-active"
                    : "kx-glass-btn text-[var(--kx-text-muted)] hover:text-white"
                }`}
              >
                <Zap size={11} className="fill-current text-pink-200" />
                <span>{thinkingLabel}</span>
                <ChevronDown size={11} className="opacity-65" />
              </button>
              {thinkingPickerOpen && (
                <NebulaEffortPopover
                  effort={activeSelection?.reasoningEffort ?? null}
                  modelName={activeSelection?.modelId ?? "Astra"}
                  locale={locale}
                  soundEffects={settings?.ui.soundEffects !== false}
                  onChangeEffort={(val) => void setReasoningEffort(val)}
                  onOpenModelPicker={() => setModelPickerOpen(true)}
                  onClose={() => setThinkingPickerOpen(false)}
                />
              )}
            </div>

            {/* Orchestrator Pill + Directly Anchored Popover */}
            <div className="relative">
              <button
                onClick={() => {
                  setModelPickerOpen(false);
                  setPermPickerOpen(false);
                  setThinkingPickerOpen(false);
                  setFolderPickerOpen(false);
                  setOrchestratorOpen(!orchestratorOpen);
                }}
                className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium ${
                  orchestratorEnabled && orchestratorTargets.length >= 2
                    ? "kx-glass-btn-active"
                    : "kx-glass-btn text-[var(--kx-text-muted)] hover:text-white"
                }`}
              >
                <Layers size={11} className="text-pink-200" />
                <span>
                  {orchestratorEnabled && orchestratorTargets.length >= 2
                    ? `Orch ×${orchestratorTargets.length}`
                    : "Orch"}
                </span>
                <ChevronDown size={11} className="opacity-65" />
              </button>
              {orchestratorOpen && settings && (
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
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {totalTokens > 0 && (
              <button
                onClick={() => setUsageModalOpen(true)}
                className="kx-glass-btn rounded-full px-2.5 py-1 font-mono text-[11px] text-[var(--kx-text-muted)] hover:text-white"
              >
                {Math.round(totalTokens / 1000)}k tok
              </button>
            )}
            <button
              onClick={() => void toggleVoice()}
              className={`h-8 w-8 ${recording ? "kx-glass-danger rounded-xl" : "kx-glass-icon text-[var(--kx-text-muted)] hover:text-white"}`}
            >
              {recording ? <MicOff size={14} /> : <Mic size={14} />}
            </button>

            {isRunning ? (
              <button
                onClick={() => void cancelActiveAction()}
                className="kx-glass-danger flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
                title="Esc"
              >
                <Ban size={13} />
                <span>{locale === "en" ? "Cancel" : "Отменить"}</span>
              </button>
            ) : (
              <button
                onClick={() => void handleSend()}
                disabled={!text.trim() && draftAttachments.length === 0}
                className="kx-glass-btn-active flex h-8 w-9 items-center justify-center rounded-xl disabled:opacity-35"
                title={t(locale, "send")}
              >
                <ArrowUp size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
