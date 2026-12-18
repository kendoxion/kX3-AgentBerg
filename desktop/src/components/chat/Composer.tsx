import React, { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Flame, Sparkles, X } from "lucide-react";
import { PERMISSION_MODES, type PermissionMode } from "@shared/types/claudeCode";
import type { CavemanIntensity } from "@shared/domain/cavemanPolicy";
import type { HarnessMode, ReasoningEffort } from "@shared/types/entities";
import type { OrchestratorModelTarget, OrchestratorStrategy } from "@shared/types/harness";
import type { EngineMode } from "@shared/types/settings";
import { effectiveEngineMode } from "@shared/domain/engineModeSwitcher";
import { resolveModelContextWindow } from "@shared/domain/modelSpecs";
import { BUILTIN_SLASH_COMMANDS, projectNameFromSlash } from "@shared/domain/slashCommands";
import { inferVendorKey, pickBestModelForPrompt } from "@shared/domain/taskModelRouter";
import { useWorkstationStore } from "@/store/useWorkstationStore";
import {
  MENTION_ITEMS,
  type MentionCandidate,
  MentionPopup,
  ModelPickerPopover,
  PermissionModePopover,
  ProjectFolderPopover,
  SlashPopup,
} from "./ComposerPopups";
import { ComposerAttachments } from "./ComposerAttachments";
import { COMPOSER_HARNESS_MODES, ComposerToolbar } from "./ComposerToolbar";
import { NEBULA_EFFORT_STOPS, NebulaEffortPopover } from "./NebulaEffortPopover";
import { OrchestratorPopover } from "./OrchestratorPopover";
import { AnchoredPortal } from "@/components/ui/AnchoredPortal";

const EMPTY_QUEUE: Array<{ id: string; text: string }> = [];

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
  const setFindInChatOpen = useWorkstationStore((s) => s.setFindInChatOpen);
  const setGoalModalOpen = useWorkstationStore((s) => s.setGoalModalOpen);
  const setDoctorReport = useWorkstationStore((s) => s.setDoctorReport);
  const mcpStates = useWorkstationStore((s) => s.mcpStates);
  const queuedMessages = useWorkstationStore((s) =>
    s.activeChatId ? s.queuesByChat[s.activeChatId] ?? EMPTY_QUEUE : EMPTY_QUEUE,
  );
  const composerPrefill = useWorkstationStore((s) => s.composerPrefill);
  const setComposerPrefill = useWorkstationStore((s) => s.setComposerPrefill);
  const revisions = useWorkstationStore((s) => s.revisions);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [text, setText] = useState("");
  const [dragOver, setDragOver] = useState(false);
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
  const extrasBtnRef = useRef<HTMLButtonElement | null>(null);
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

  const { totalTokens, cacheHitPct } = useMemo(() => {
    const lastUsage = [...messages].reverse().find((m) => m.promptTokens != null);
    const p = lastUsage?.promptTokens ?? 0;
    const c = lastUsage?.completionTokens ?? 0;
    const cached = lastUsage?.cachedTokens ?? 0;
    return {
      totalTokens: p + c,
      cacheHitPct: p > 0 && cached > 0 ? Math.min(100, Math.round((cached / p) * 100)) : null,
    };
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
    const match = /(?:^|\s)@([^\s@]*)$/.exec(text);
    return match ? match[1] : null;
  }, [text]);

  const [fileMentionResults, setFileMentionResults] = useState<string[]>([]);

  useEffect(() => {
    if (mentionQuery === null) {
      setFileMentionResults([]);
      return;
    }
    let cancelled = false;
    const root = activeFolder?.workspacePath ?? "";
    void window.kx3.workspace
      .searchFiles(root, mentionQuery, 10)
      .then((files) => {
        if (!cancelled) setFileMentionResults(files);
      })
      .catch(() => {
        if (!cancelled) setFileMentionResults([]);
      });
    return () => {
      cancelled = true;
    };
  }, [mentionQuery, activeFolder?.workspacePath]);

  const mentionMatches = useMemo<MentionCandidate[]>(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    const presets: MentionCandidate[] = MENTION_ITEMS.filter((m) =>
      m.token.slice(1).toLowerCase().includes(q),
    ).map((m) => ({
      token: m.token,
      label: m.token.trim(),
      desc: m.desc,
      kind: "preset",
    }));
    const files: MentionCandidate[] = fileMentionResults.map((fp) => ({
      token: `@${fp} `,
      label: `@${fp}`,
      desc: "file",
      kind: "file",
    }));
    return [...files, ...presets].slice(0, 12);
  }, [mentionQuery, fileMentionResults]);

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed && draftAttachments.length === 0) return;

    if (trimmed === "/compact" && activeChatId) {
      setText("");
      const res = await window.kx3.chats.compactChat(activeChatId, chatFilter === "incognito");
      showToast(res.ok ? "Контекст сжат" : res.error ?? "Ошибка сжатия");
      return;
    }
    if (trimmed === "/doctor") {
      setText("");
      const rep = await window.kx3.chats.runDoctor(activeFolder?.workspacePath ?? null);
      setDoctorReport(rep);
      return;
    }
    if (trimmed === "/goal" || trimmed.toLowerCase().startsWith("/goal ")) {
      const goalBody = trimmed.slice(5).trim();
      setText("");
      if (!goalBody) {
        setGoalModalOpen(true);
        return;
      }
      let target = activeChatId;
      if (!target) {
        const created = await startNewChat();
        target = created.id;
      }
      await window.kx3.chats.startGoal({
        chatId: target,
        text: goalBody,
        incognito: chatFilter === "incognito",
        folderId: activeFolder?.id ?? null,
      });
      showToast(locale === "en" ? "Autonomous Goal Loop started" : "Автономная цель (/goal) запущена");
      return;
    }
    const cavemanMatch = /^\/caveman(?:\s+(off|lite|full|ultra))?$/i.exec(trimmed);
    if (cavemanMatch && settings) {
      setText("");
      const order: CavemanIntensity[] = ["off", "lite", "full", "ultra"];
      const cur = settings.chat.cavemanIntensity ?? "off";
      const next = (cavemanMatch[1]?.toLowerCase() as CavemanIntensity | undefined) ?? order[(order.indexOf(cur) + 1) % order.length];
      await saveSettings({ ...settings, chat: { ...settings.chat, cavemanIntensity: next } });
      showToast(`Caveman mode: ${next.toUpperCase()}`);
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

    // Immediate 0ms preemptive cancel indicator BEFORE awaiting IPC (skip if queuing onto active run)
    if (!isRunning) {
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
    } else {
      showToast(locale === "en" ? "Queued for next turn" : "Добавлено в очередь сообщений");
    }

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
    if (e.key === "Tab" && e.shiftKey) {
      e.preventDefault();
      const idx = COMPOSER_HARNESS_MODES.findIndex((m) => m.id === harnessMode);
      const nextMode = COMPOSER_HARNESS_MODES[(idx + 1) % COMPOSER_HARNESS_MODES.length];
      setLocalHarness(nextMode.id);
      void setHarnessModeForActiveChat(nextMode.id);
      showToast(`Mode: ${nextMode.label}`);
      return;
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
        if (picked) setText((prev) => prev.replace(/@[^\s@]*$/, picked.token));
        setPopupIndex(0);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && settings?.chat.enterToSend !== false) {
      e.preventDefault();
      void handleSend();
    }
  };

  /** Single entry point for drop / paste / picker: uses disk path when available, raw bytes otherwise. */
  const ingestFiles = async (files: File[]) => {
    if (files.length === 0) return;
    try {
      const withPath: string[] = [];
      const buffers: Array<{ name: string; mimeType: string; bytes: Uint8Array }> = [];
      for (const f of files) {
        const p = window.kx3.window.getPathForFile(f);
        if (p) withPath.push(p);
        else buffers.push({ name: f.name, mimeType: f.type, bytes: new Uint8Array(await f.arrayBuffer()) });
      }
      const atts = [
        ...(withPath.length ? await window.kx3.chats.prepareAttachments(withPath) : []),
        ...(buffers.length ? await window.kx3.chats.prepareAttachmentBuffers(buffers) : []),
      ];
      if (atts.length < files.length) showToast(`Не удалось прикрепить файлов: ${files.length - atts.length} (пустой или слишком большой)`);
      if (atts.length) addDraftAttachments(atts);
    } catch (err) {
      showToast(`Ошибка вложения: ${err instanceof Error ? err.message : String(err)}`);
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
          className="kx-surface-pop absolute bottom-full left-5 right-5 z-30 mb-2 max-w-[520px] overflow-hidden rounded-xl p-1.5"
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
        matches={mentionMatches}
        activeIndex={popupIndex % Math.max(1, mentionMatches.length)}
        onPick={(token) => setText((prev) => prev.replace(/@[^\s@]*$/, token))}
      />

      {/* Aether-Inspired Micro-Telemetry Strip (Live Active Tool + Prompt Cache Hit Rate + Caveman Pill) */}
      {(cacheHitPct !== null && cacheHitPct > 0 || streamingDraft?.activeToolName || (settings?.chat.cavemanIntensity && settings.chat.cavemanIntensity !== "off")) && (
        <div className="mx-auto mb-1 flex w-full max-w-[980px] items-center justify-between gap-2 px-2 text-[11px]">
          <div className="flex min-w-0 items-center gap-2">
            {streamingDraft?.activeToolName && (
              <span className="flex min-w-0 items-center gap-1.5 truncate font-mono text-[10.5px] text-zinc-400">
                <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-400" />
                <span className="truncate">Running {streamingDraft.activeToolName}…</span>
              </span>
            )}
            {settings?.chat.cavemanIntensity && settings.chat.cavemanIntensity !== "off" && (
              <button
                type="button"
                onClick={() => {
                  const order: CavemanIntensity[] = ["off", "lite", "full", "ultra"];
                  const cur = settings.chat.cavemanIntensity ?? "off";
                  const next = order[(order.indexOf(cur) + 1) % order.length];
                  void saveSettings({ ...settings, chat: { ...settings.chat, cavemanIntensity: next } });
                  showToast(`Caveman: ${next.toUpperCase()}`);
                }}
                className="inline-flex items-center gap-1 rounded-full border border-amber-400/25 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-200 hover:bg-amber-500/20"
              >
                <Flame size={10} />
                <span>Caveman · {settings.chat.cavemanIntensity}</span>
              </button>
            )}
          </div>
          {cacheHitPct !== null && cacheHitPct > 0 && (
            <button
              type="button"
              onClick={() => setUsageModalOpen(true)}
              className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] text-emerald-300/95 transition hover:bg-white/[0.06]"
              title={locale === "en" ? "Prompt cache hit rate" : "Попадание в кэш промпта"}
            >
              <CheckCircle2 size={11} className="text-emerald-400" />
              <span>Cache hit · {cacheHitPct}%</span>
            </button>
          )}
        </div>
      )}

      {/* Queued Messages Strip (Aether Queue-While-Running) */}
      {queuedMessages.length > 0 && activeChatId && (
        <div className="mx-auto mb-1.5 flex w-full max-w-[980px] flex-wrap items-center gap-1.5 px-1">
          {queuedMessages.map((q, idx) => (
            <div
              key={q.id}
              className="kx-glass-btn inline-flex max-w-[320px] items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] text-zinc-200"
            >
              <span className="font-mono text-[9.5px] text-pink-300">#{idx + 1}</span>
              <span className="truncate">{q.text}</span>
              <button
                type="button"
                onClick={() => void window.kx3.chats.removeQueued(activeChatId, q.id)}
                className="rounded-full p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                title={locale === "en" ? "Remove from queue" : "Убрать из очереди"}
              >
                <X size={10} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Familiar Compact Obsidian Composer Card */}
      <div
        className={`mx-auto w-full max-w-[980px] rounded-2xl border bg-[var(--kx-surface-2)] transition focus-within:border-white/[0.24] ${dragOver ? "border-[var(--kx-primary)]" : "border-white/[0.11]"}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragOver) setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void ingestFiles(Array.from(e.dataTransfer.files));
        }}
        onPaste={(e) => {
          const files = Array.from(e.clipboardData.files);
          if (files.length === 0) return;
          e.preventDefault();
          void ingestFiles(files);
        }}
      >
        <ComposerAttachments attachments={draftAttachments} onRemove={removeDraftAttachment} />

        {/* Suggested Follow-Up Prompt Strip (Tab-to-accept) */}
        {suggestedFollowUp && (
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-3.5 py-1 text-[11.5px]">
            <button
              onClick={() => setText(suggestedFollowUp)}
              className="flex min-w-0 items-center gap-1.5 text-left text-[var(--kx-text-muted)] transition hover:text-[var(--kx-text)]"
            >
              <Sparkles size={11} className="shrink-0 text-[var(--kx-primary)]" />
              <span className="truncate">{suggestedFollowUp}</span>
            </button>
            <kbd className="shrink-0 rounded border border-white/[0.08] bg-black/30 px-1.5 py-0.2 font-mono text-[10px] text-zinc-400">
              Tab
            </kbd>
          </div>
        )}

        {/* Borderless Auto-Comfortable Textarea */}
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setPopupIndex(0);
            const cid = useWorkstationStore.getState().activeChatId;
            if (cid) useWorkstationStore.getState().dismissCompleted(cid);
          }}
          onKeyDown={handleKeyDown}
          rows={2}
          placeholder={
            isRunning
              ? locale === "en"
                ? "Queue follow-up message (Enter queues for next turn)…"
                : "Очередь сообщений… (Enter добавит в очередь на следующий ход)"
              : locale === "en"
                ? "Ask, edit, or type / for commands (/goal, /doctor), @ for files…"
                : "Спросите, измените код, / команды (/goal, /doctor), @ файлы…"
          }
          className="max-h-48 w-full resize-none bg-transparent px-4 py-2.5 text-[14.5px] leading-relaxed text-[var(--kx-text)] outline-none placeholder:text-[var(--kx-text-muted)]/45"
        />
        {autoRoutePreview?.pick && (
          <div className="flex items-center gap-1.5 px-4 pb-1.5 text-[10.5px] text-zinc-400">
            <Sparkles size={10} className="text-[var(--kx-primary)]" />
            <span className="font-mono text-zinc-300">{autoRoutePreview.pick.model.id}</span>
          </div>
        )}

        <ComposerToolbar
          settings={settings}
          locale={locale}
          harnessMode={harnessMode}
          onSelectHarnessMode={(hm) => {
            setLocalHarness(hm);
            void setHarnessModeForActiveChat(hm);
          }}
          activeFolder={activeFolder ?? null}
          engineMode={engineMode}
          onCycleEngineMode={cycleEngineMode}
          activeAgentId={activeAgent?.id ?? "main"}
          onChangeAgent={(id) => void changeAgent(id)}
          permissionMode={permissionMode}
          permMeta={permMeta}
          activeSelection={activeSelection}
          activeVendorKey={activeVendorKey}
          isCurrentFavorite={isCurrentFavorite}
          onToggleFavorite={() => {
            if (activeSelection) void toggleFavoriteModel(activeSelection.providerId, activeSelection.modelId);
          }}
          thinkingLabel={thinkingLabel}
          orchestratorEnabled={orchestratorEnabled}
          orchestratorCount={orchestratorTargets.length}
          totalTokens={totalTokens}
          cacheHitPct={cacheHitPct}
          messages={messages}
          modelContextLimit={resolveModelContextWindow({
            modelId: activeSelection?.modelId,
            apiContextWindow: modelsByProvider[activeSelection?.providerId ?? ""]?.find((m) => m.id === activeSelection?.modelId)?.contextWindow,
            userOverrides: settings?.chat.contextWindows,
          })}
          mcpToolCount={mcpStates.reduce((acc, st) => acc + (st.status === "connected" ? st.toolCount : 0), 0)}
          cavemanIntensity={settings?.chat.cavemanIntensity ?? "off"}
          recording={recording}
          isRunning={isRunning}
          canSend={Boolean(text.trim() || draftAttachments.length > 0)}
          extrasBtnRef={extrasBtnRef}
          folderBtnRef={folderBtnRef}
          permBtnRef={permBtnRef}
          modelBtnRef={modelBtnRef}
          effortBtnRef={effortBtnRef}
          orchBtnRef={orchBtnRef}
          onOpenFolderPicker={() => {
            setModelPickerOpen(false);
            setThinkingPickerOpen(false);
            setOrchestratorOpen(false);
            setPermPickerOpen(false);
            setFolderPickerOpen((v) => !v);
          }}
          onOpenPermPicker={() => {
            setModelPickerOpen(false);
            setThinkingPickerOpen(false);
            setOrchestratorOpen(false);
            setFolderPickerOpen(false);
            setPermPickerOpen((v) => !v);
          }}
          onOpenModelPicker={() => {
            setThinkingPickerOpen(false);
            setPermPickerOpen(false);
            setOrchestratorOpen(false);
            setFolderPickerOpen(false);
            setModelPickerOpen((v) => !v);
            if (activeSelection?.providerId) void loadModelsForProvider(activeSelection.providerId);
          }}
          onOpenEffortPicker={() => {
            setModelPickerOpen(false);
            setPermPickerOpen(false);
            setOrchestratorOpen(false);
            setFolderPickerOpen(false);
            setThinkingPickerOpen((v) => !v);
          }}
          onOpenOrchestrator={() => {
            setModelPickerOpen(false);
            setPermPickerOpen(false);
            setThinkingPickerOpen(false);
            setFolderPickerOpen(false);
            setOrchestratorOpen((v) => !v);
          }}
          onOpenGoalModal={() => setGoalModalOpen(true)}
          onOpenFindInChat={() => setFindInChatOpen(true)}
          onRunDoctor={() => {
            void window.kx3.chats.runDoctor(activeFolder?.workspacePath ?? null).then(setDoctorReport);
          }}
          onCycleCaveman={() => {
            if (!settings) return;
            const order: CavemanIntensity[] = ["off", "lite", "full", "ultra"];
            const cur = settings.chat.cavemanIntensity ?? "off";
            const next = order[(order.indexOf(cur) + 1) % order.length];
            void saveSettings({ ...settings, chat: { ...settings.chat, cavemanIntensity: next } });
            showToast(`Caveman mode: ${next.toUpperCase()}`);
          }}
          onCompactChat={() => {
            if (!activeChatId) return;
            void window.kx3.chats.compactChat(activeChatId, chatFilter === "incognito").then((res) => {
              showToast(res.ok ? (locale === "en" ? "History compacted" : "Контекст сжат") : res.error ?? "Compact failed");
            });
          }}
          onAttachFiles={() => void handleAttachFiles()}
          onScreenshot={() => void handleScreenshot()}
          onOpenUsage={() => setUsageModalOpen(true)}
          onToggleVoice={() => void toggleVoice()}
          onCancel={() => void cancelActiveAction()}
          onSend={() => void handleSend()}
        />
      </div>

      {/* Portal-Anchored Floating Popovers — Guaranteed Above Trigger, Never Clipped */}
      <AnchoredPortal open={folderPickerOpen} anchorRef={folderBtnRef} fallbackAnchorRef={extrasBtnRef} align="left" onClose={() => setFolderPickerOpen(false)}>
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

      <AnchoredPortal open={permPickerOpen} anchorRef={permBtnRef} fallbackAnchorRef={extrasBtnRef} align="left" onClose={() => setPermPickerOpen(false)}>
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

      <AnchoredPortal open={orchestratorOpen && Boolean(settings)} anchorRef={orchBtnRef} fallbackAnchorRef={extrasBtnRef} align="left" onClose={() => setOrchestratorOpen(false)}>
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
