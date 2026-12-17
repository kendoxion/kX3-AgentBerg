import React, { useEffect, useState } from "react";
import {
  Box,
  CalendarClock,
  Camera,
  Cpu,
  ExternalLink,
  Film,
  Folder,
  Gauge,
  Globe,
  Keyboard,
  Layers,
  MessageSquare,
  MessageSquareDashed,
  Palette,
  Search,
  Send,
  Server,
  Shield,
  ShieldCheck,
  Sparkles,
  Star,
  Swords,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import type { ReasoningEffort, SearchHit } from "@shared/types/entities";
import type { AppThemePreset, Landing3dPreset } from "@shared/types/settings";
import { t } from "@/i18n/dict";
import { useWorkstationStore } from "@/store/useWorkstationStore";

export const CommandPalette: React.FC = () => {
  const open = useWorkstationStore((s) => s.commandPaletteOpen);
  const setOpen = useWorkstationStore((s) => s.setCommandPaletteOpen);
  const settings = useWorkstationStore((s) => s.settings);
  const folders = useWorkstationStore((s) => s.folders);
  const chats = useWorkstationStore((s) => s.chats);
  const navigate = useWorkstationStore((s) => s.navigate);
  const setWorkbenchTab = useWorkstationStore((s) => s.setWorkbenchTab);
  const setSideChatOpen = useWorkstationStore((s) => s.setSideChatOpen);
  const setShortcutsModalOpen = useWorkstationStore((s) => s.setShortcutsModalOpen);
  const setUsageModalOpen = useWorkstationStore((s) => s.setUsageModalOpen);
  const openProjectDirectory = useWorkstationStore((s) => s.openProjectDirectory);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setHits([]);
      return;
    }
    if (!query.trim()) {
      setHits([]);
      return;
    }
    const timer = setTimeout(() => {
      void window.kx3.chats.searchMessages(query).then(setHits);
    }, 140);
    return () => clearTimeout(timer);
  }, [open, query]);

  if (!open) return null;
  const locale = settings?.ui.locale ?? "ru";
  const q = query.trim().toLowerCase();

  const matchingFolders = folders.filter((f) => !q || f.name.toLowerCase().includes(q)).slice(0, 5);
  const matchingChats = chats.filter((c) => !q || c.title.toLowerCase().includes(q)).slice(0, 8);
  const matchingFavorites = (settings?.favoriteModels ?? []).filter(
    (f) => !q || f.modelId.toLowerCase().includes(q),
  );

  const activeFolderPath =
    folders.find((f) => f.id === useWorkstationStore.getState().activeFolderId)?.workspacePath ?? undefined;

  const quickActions: Array<{
    id: string;
    label: string;
    keywords: string;
    shortcut?: string;
    icon: React.ReactNode;
    run: () => void;
  }> = [
    {
      id: "setup-wizard",
      label: t(locale, "wizardReopenBtn"),
      keywords: "setup wizard onboarding first launch linux local ai мастер настройки вступной",
      icon: <Sparkles size={14} className="text-[var(--kx-primary)]" />,
      run: () => useWorkstationStore.getState().setSetupWizardOpen(true),
    },
    {
      id: "local-ai",
      label: t(locale, "localAiTitle"),
      keywords: "local offline llm gguf llama huggingface cuda vulkan локальный офлайн модель",
      icon: <Cpu size={14} className="text-[var(--kx-primary)]" />,
      run: () => void navigate("local_ai"),
    },
    {
      id: "multitool-hub",
      label: t(locale, "mtTitle"),
      keywords: "multitool hub diagnostics checkpoints github pat net tls logs мультитул диагностика снимки",
      icon: <Wrench size={14} className="text-[var(--kx-tertiary)]" />,
      run: () => void navigate("multitool"),
    },
    {
      id: "telegram-bridge",
      label: t(locale, "tgTitle"),
      keywords: "telegram bot remote bridge token chat id телеграм бот мост",
      icon: <Send size={14} className="text-sky-400" />,
      run: () => void navigate("telegram"),
    },
    {
      id: "open-folder",
      label: t(locale, "openFolder"),
      keywords: "folder workspace project open папка проект",
      icon: <Folder size={14} className="text-[var(--kx-primary)]" />,
      run: () => void openProjectDirectory(),
    },
    {
      id: "servers-ssh",
      label: locale === "en" ? "Servers (SSH / SFTP / Remote Agent)" : "Серверы (SSH / SFTP / Удаленный агент)",
      keywords: "ssh sftp server remote linux сервер удаленный",
      icon: <Server size={14} className="text-sky-400" />,
      run: () => void navigate("servers"),
    },
    {
      id: "toggle-vpn",
      label: locale === "en" ? "Toggle Built-in VPN / Split-Tunnel" : "Переключить встроенный VPN",
      keywords: "vpn proxy tunnel network впн прокси сеть",
      icon: <Shield size={14} className="text-emerald-400" />,
      run: () => {
        void (async () => {
          const st = await window.kx3.vpn.getStatus();
          if (st.connected) {
            await window.kx3.vpn.disconnect();
            showToast(locale === "en" ? "VPN disconnected" : "VPN отключен");
          } else {
            const res = await window.kx3.vpn.connect();
            showToast(res.connected ? `VPN: ${res.activeNodeName ?? "Connected"}` : res.lastError ?? "Add a VPN node in Settings → Network");
          }
        })();
      },
    },
    {
      id: "browser-design",
      label: locale === "en" ? "Dev Browser & 1-Click Design Cloner" : "Dev-браузер и Клон дизайна",
      keywords: "browser web clone design assets svg браузер дизайн клон",
      icon: <Globe size={14} className="text-[var(--kx-primary)]" />,
      run: () => useWorkstationStore.getState().setWorkbenchOpen(true, "browser_artifacts"),
    },
    {
      id: "media-studio",
      label: locale === "en" ? "Media Studio (Image & Video Generation)" : "Медиа-студия (Генерация фото и видео)",
      keywords: "image video generate flux comfyui veo media фото видео медиа",
      icon: <Film size={14} className="text-violet-400" />,
      run: () => useWorkstationStore.getState().setWorkbenchOpen(true, "media_studio"),
    },
    {
      id: "lineage",
      label: locale === "en" ? "Lineage, Git Worktrees & Parallel Subagents" : "Субагенты, Lineage и Git Worktrees",
      keywords: "lineage subagents worktree git parallel субагенты ветки",
      icon: <Layers size={14} className="text-indigo-400" />,
      run: () => useWorkstationStore.getState().setWorkbenchOpen(true, "lineage_overview"),
    },
    {
      id: "pty-terminal",
      label: locale === "en" ? "Open Persistent PTY Terminal (`kx3` TUI)" : "Открыть PTY-терминал (`kx3` TUI)",
      keywords: "terminal pty shell kx3 tui терминал",
      icon: <Terminal size={14} className="text-[var(--kx-tertiary)]" />,
      run: () => useWorkstationStore.getState().setWorkbenchOpen(true, "terminal"),
    },
    {
      id: "standalone-cli",
      label: locale === "en" ? "Launch Standalone Fast kx3 CLI Window" : "Открыть отдельное окно быстрого kx3 CLI",
      keywords: "cli codex fast terminal window standalone kx3 консольный терминал окно",
      icon: <Terminal size={14} className="text-rose-400" />,
      run: () =>
        void window.kx3.pty.openStandaloneCli(activeFolderPath ?? ".").then((r) => {
          showToast(r.ok ? "Открыто окно kx3 CLI (Fast Mode)" : r.error ?? "Failed to launch CLI");
        }),
    },
    {
      id: "popout-terminal",
      label: locale === "en" ? "Pop-out External Terminal (Windows Terminal)" : "Открыть внешний терминал (Windows Terminal)",
      keywords: "external terminal wt popout powershell внешний терминал",
      icon: <ExternalLink size={14} className="text-[var(--kx-text-muted)]" />,
      run: () => void window.kx3.pty.openExternalTerminal(activeFolderPath ?? "."),
    },
    {
      id: "cycle-effort",
      label: locale === "en" ? "Cycle Reasoning Effort (Off → Auto → Low → Med → High → XHigh → Ultra)" : "Переключить усилие мышления (Effort)",
      keywords: "effort reasoning ultra astra thinking усилие",
      icon: <Sparkles size={14} className="text-violet-400" />,
      run: () => {
        if (!settings?.activeSelection) return;
        const order: Array<ReasoningEffort | null> = ["none", null, "low", "medium", "high", "xhigh", "max"];
        const cur = settings.activeSelection.reasoningEffort ?? null;
        const next = order[(order.indexOf(cur) + 1) % order.length];
        const st = useWorkstationStore.getState();
        st.updateChatEffortLocally(st.activeChatId, next);
        void saveSettings({
          ...settings,
          activeSelection: { ...settings.activeSelection, reasoningEffort: next },
        });
        if (st.activeChatId) {
          void window.kx3.chats.updateChat(st.activeChatId, { reasoningEffort: next }, st.chatFilter === "incognito");
        }
        showToast(`Effort: ${next ?? "Auto"}`);
      },
    },
    {
      id: "cycle-3d",
      label: locale === "en" ? "Cycle Landing Stage (Mentalist / Astra / Nebula / Grid / Off)" : "Сменить сцену (Mentalist / Astra / Nebula / Grid / Выкл)",
      keywords: "3d threejs mentalist patrick jane ascii landing stage сцена",
      icon: <Box size={14} className="text-pink-400" />,
      run: () => {
        if (!settings) return;
        const presets: Landing3dPreset[] = ["mentalist_ascii", "astra_core", "nebula_field", "kinetic_grid", "off"];
        const cur = settings.ui.landing3dPreset === "ascii_eye" ? "mentalist_ascii" : settings.ui.landing3dPreset ?? "mentalist_ascii";
        const next = presets[(presets.indexOf(cur) + 1) % presets.length];
        void saveSettings({ ...settings, ui: { ...settings.ui, landing3dPreset: next } });
        showToast(`Stage: ${next}`);
      },
    },
    {
      id: "cycle-theme",
      label: locale === "en" ? "Cycle Theme (T3 Obsidian / Claude Code / Invoker)" : "Сменить тему (T3 Obsidian / Claude Code / Invoker)",
      keywords: "theme dark obsidian palette color font тема шрифт",
      icon: <Palette size={14} className="text-amber-300" />,
      run: () => {
        if (!settings) return;
        const cycle: AppThemePreset[] = ["T3_OBSIDIAN", "CLAUDE_CODE", "INVOKER_OBSIDIAN", "AMOLED_MONO"];
        const next = cycle[(cycle.indexOf(settings.ui.themePreset) + 1) % cycle.length];
        void saveSettings({ ...settings, ui: { ...settings.ui, themePreset: next } });
        showToast(`Theme: ${next}`);
      },
    },
    {
      id: "scheduled",
      label: locale === "en" ? "Scheduled tasks (Automations)" : "Задачи по расписанию (Automations)",
      keywords: "schedule cron automation расписание задачи",
      icon: <CalendarClock size={14} className="text-[var(--kx-primary)]" />,
      run: () => void navigate("scheduled"),
    },
    {
      id: "hooks",
      label: locale === "en" ? "Hooks & permission modes" : "Хуки и режимы разрешений",
      keywords: "hooks permissions security хуки разрешения",
      icon: <ShieldCheck size={14} className="text-[var(--kx-primary)]" />,
      run: () => void navigate("hooks"),
    },
    {
      id: "side-chat",
      label: locale === "en" ? "Toggle Side Chat" : "Открыть Side Chat в контексте сессии",
      keywords: "side chat panel быстрый чат",
      shortcut: "Ctrl+;",
      icon: <MessageSquareDashed size={14} className="text-[var(--kx-tertiary)]" />,
      run: () => setSideChatOpen(true),
    },
    {
      id: "usage",
      label: locale === "en" ? "Context window & session usage" : "Контекстное окно и расход токенов",
      keywords: "usage tokens context cost токены контекст",
      icon: <Gauge size={14} className="text-[var(--kx-secondary)]" />,
      run: () => setUsageModalOpen(true),
    },
    {
      id: "shortcuts",
      label: locale === "en" ? "Keyboard shortcuts" : "Справка горячих клавиш",
      keywords: "shortcuts keys hotkeys клавиши",
      shortcut: "Ctrl+/",
      icon: <Keyboard size={14} className="text-[var(--kx-text-muted)]" />,
      run: () => setShortcutsModalOpen(true),
    },
    {
      id: "heroes",
      label: "Dota 2 Heroes HUD",
      keywords: "heroes dota invoker tier rank герои дота тир",
      icon: <Swords size={14} className="text-[var(--kx-secondary)]" />,
      run: () => void navigate("heroes"),
    },
  ];

  const matchingActions = quickActions.filter(
    (a) => !q || a.label.toLowerCase().includes(q) || a.keywords.toLowerCase().includes(q),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-[12vh] backdrop-blur-xs"
      onClick={() => setOpen(false)}
    >
      <div
        className="kx-surface-pop w-full max-w-[600px] overflow-hidden rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--kx-hairline)] px-4 py-3">
          <Search size={16} className="text-[var(--kx-primary)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
            }}
            placeholder={t(locale, "searchPlaceholder")}
            className="w-full bg-transparent text-sm text-[var(--kx-text)] outline-none placeholder:text-[var(--kx-text-muted)]/60"
          />
          <button onClick={() => setOpen(false)} className="text-[var(--kx-text-muted)] hover:text-white">
            <X size={15} />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 text-xs">
          {/* Quick Actions (searchable) */}
          {matchingActions.length > 0 && (
            <div className="mb-2 space-y-0.5">
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--kx-text-muted)]">
                {locale === "en" ? "Quick actions" : "Быстрые действия"}
              </div>
              {matchingActions.map((act) => (
                <button
                  key={act.id}
                  onClick={() => {
                    setOpen(false);
                    act.run();
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
                >
                  <span className="flex items-center gap-2">
                    {act.icon}
                    <span>{act.label}</span>
                  </span>
                  {act.shortcut && <kbd className="font-mono text-[10px] text-[var(--kx-text-muted)]">{act.shortcut}</kbd>}
                </button>
              ))}
            </div>
          )}

          {matchingFavorites.length > 0 && settings && (
            <div className="mb-2 space-y-0.5">
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--kx-text-muted)]">
                {locale === "en" ? "Favorite models" : "Избранные модели"}
              </div>
              {matchingFavorites.map((fav) => (
                <button
                  key={`cmd-fav:${fav.providerId}:${fav.modelId}`}
                  onClick={() => {
                    void saveSettings({
                      ...settings,
                      activeSelection: {
                        providerId: fav.providerId,
                        modelId: fav.modelId,
                        reasoningEffort: settings.activeSelection?.reasoningEffort ?? null,
                      },
                    });
                    showToast(`Выбрана модель: ${fav.modelId}`);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
                >
                  <span className="flex items-center gap-2">
                    <Star size={13} className="fill-[var(--kx-primary)] text-[var(--kx-primary)]" />
                    <span className="font-mono font-medium">{fav.modelId}</span>
                  </span>
                  <span className="text-[11px] text-[var(--kx-text-muted)]">
                    {settings.providers.find((p) => p.id === fav.providerId)?.name ?? fav.providerId}
                  </span>
                </button>
              ))}
            </div>
          )}

          {matchingFolders.length > 0 && (
            <div className="mb-2 space-y-0.5">
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--kx-text-muted)]">
                {t(locale, "projects")}
              </div>
              {matchingFolders.map((f) => (
                <button
                  key={f.id}
                  onClick={() => {
                    useWorkstationStore.setState({ activeFolderId: f.id });
                    setWorkbenchTab("project_plan");
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
                >
                  <span className="flex items-center gap-2">
                    <Folder size={14} className="text-[var(--kx-primary)]" />
                    <span className="font-medium">{f.name}</span>
                  </span>
                  <span className="truncate font-mono text-[10px] text-[var(--kx-text-muted)]">{f.workspacePath}</span>
                </button>
              ))}
            </div>
          )}

          {hits.length > 0 ? (
            <div className="space-y-0.5">
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--kx-text-muted)]">
                {locale === "en" ? "Message matches" : "Совпадения в сообщениях"}
              </div>
              {hits.map((h, i) => (
                <button
                  key={`${h.chatId}_${h.messageId}_${i}`}
                  onClick={() => {
                    setOpen(false);
                    void navigate("chat", h.chatId);
                  }}
                  className="flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
                >
                  <span className="font-medium text-[var(--kx-text)]">{h.chatTitle}</span>
                  <span className="line-clamp-1 text-[11px] text-[var(--kx-text-muted)]">{h.snippet}</span>
                </button>
              ))}
            </div>
          ) : (
            matchingChats.length > 0 && (
              <div className="space-y-0.5">
                <div className="px-2 py-1 text-[11px] font-medium text-[var(--kx-text-muted)]">
                  {t(locale, "conversations")}
                </div>
                {matchingChats.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setOpen(false);
                      void navigate("chat", c.id);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
                  >
                    <MessageSquare size={13} className="text-[var(--kx-text-muted)]" />
                    <span className="truncate">{c.title}</span>
                  </button>
                ))}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};

export const QuickSummonOverlay: React.FC = () => {
  const open = useWorkstationStore((s) => s.quickSummonOpen);
  const setOpen = useWorkstationStore((s) => s.setQuickSummonOpen);
  const activeChatId = useWorkstationStore((s) => s.activeChatId);
  const startNewChat = useWorkstationStore((s) => s.startNewChat);
  const addDraftAttachments = useWorkstationStore((s) => s.addDraftAttachments);
  const [text, setText] = useState("");
  const [capturing, setCapturing] = useState(false);

  if (!open) return null;

  const sendQuick = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    let targetId = activeChatId;
    if (!targetId) {
      const c = await startNewChat();
      targetId = c.id;
    }
    const atts = useWorkstationStore.getState().draftAttachments;
    useWorkstationStore.getState().clearDraftAttachments();
    setText("");
    setOpen(false);
    await window.kx3.chats.sendMessage({ chatId: targetId, text: trimmed, attachments: atts });
  };

  const attachScreen = async () => {
    setCapturing(true);
    try {
      const shot = await window.kx3.window.captureScreen();
      if (shot) {
        addDraftAttachments([
          { id: `sc_${Date.now()}`, name: shot.name, mimeType: "image/png", sizeBytes: 0, localPath: shot.localPath, previewDataUrl: shot.dataUrl },
        ]);
      }
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[18vh] backdrop-blur-xs"
      onClick={() => setOpen(false)}
    >
      <div
        className="kx-surface-pop w-full max-w-[640px] rounded-2xl p-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2 flex items-center justify-between px-1 text-[11px] text-[var(--kx-text-muted)]">
          <span className="text-[12px] font-semibold text-[var(--kx-primary)]">InvokerKX3 · Быстрый вызов</span>
          <button
            onClick={() => void attachScreen()}
            disabled={capturing}
            className="flex items-center gap-1 rounded-md border border-[var(--kx-hairline)] px-2 py-0.5 text-[11px] hover:bg-white/[0.06]"
          >
            <Camera size={12} />
            <span>{capturing ? "Capturing…" : "Attach Screen"}</span>
          </button>
        </div>
        <div className="flex items-center gap-2">
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void sendQuick();
              if (e.key === "Escape") setOpen(false);
            }}
            placeholder="Quick prompt to active Hero…"
            className="flex-1 rounded-lg bg-black/30 px-3 py-2.5 text-sm text-[var(--kx-text)] outline-none"
          />
          <button
            onClick={() => void sendQuick()}
            className="flex h-10 w-10 items-center justify-center rounded-lg"
            style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </div>
  );
};
