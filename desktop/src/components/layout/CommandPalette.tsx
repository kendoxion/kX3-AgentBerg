import React, { useEffect, useState } from "react";
import { CalendarClock, Camera, Folder, Gauge, Keyboard, MessageSquare, MessageSquareDashed, Search, Send, ShieldCheck, Star, Swords, Terminal, X } from "lucide-react";
import type { SearchHit } from "@shared/types/entities";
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-[12vh] backdrop-blur-xs"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-[600px] overflow-hidden rounded-xl border border-[var(--kx-hairline)] shadow-2xl"
        style={{ background: "var(--kx-surface)" }}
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
          {/* Quick Actions */}
          {!q && (
            <div className="mb-2 space-y-0.5">
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--kx-text-muted)]">
                {locale === "en" ? "Quick actions" : "Быстрые действия"}
              </div>
              <button
                onClick={() => { setOpen(false); void openProjectDirectory(); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
              >
                <Folder size={14} className="text-[var(--kx-primary)]" />
                <span>{t(locale, "openFolder")}</span>
              </button>
              <button
                onClick={() => { setOpen(false); void navigate("scheduled"); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
              >
                <CalendarClock size={14} className="text-[var(--kx-primary)]" />
                <span>{locale === "en" ? "Scheduled tasks (Automations)" : "Задачи по расписанию (Automations)"}</span>
              </button>
              <button
                onClick={() => { setOpen(false); void navigate("hooks"); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
              >
                <ShieldCheck size={14} className="text-[var(--kx-primary)]" />
                <span>{locale === "en" ? "Hooks & permission modes" : "Хуки и режимы разрешений"}</span>
              </button>
              <button
                onClick={() => { setOpen(false); setSideChatOpen(true); }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
              >
                <span className="flex items-center gap-2">
                  <MessageSquareDashed size={14} className="text-[var(--kx-tertiary)]" />
                  <span>{locale === "en" ? "Toggle Side Chat" : "Открыть Side Chat в контексте сессии"}</span>
                </span>
                <kbd className="font-mono text-[10px] text-[var(--kx-text-muted)]">Ctrl+;</kbd>
              </button>
              <button
                onClick={() => { setOpen(false); setUsageModalOpen(true); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
              >
                <Gauge size={14} className="text-[var(--kx-secondary)]" />
                <span>{locale === "en" ? "Context window & session usage" : "Контекстное окно и расход токенов"}</span>
              </button>
              <button
                onClick={() => { setOpen(false); setShortcutsModalOpen(true); }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
              >
                <span className="flex items-center gap-2">
                  <Keyboard size={14} className="text-[var(--kx-text-muted)]" />
                  <span>{locale === "en" ? "Keyboard shortcuts" : "Справка горячих клавиш"}</span>
                </span>
                <kbd className="font-mono text-[10px] text-[var(--kx-text-muted)]">Ctrl+/</kbd>
              </button>
              <button
                onClick={() => { setOpen(false); void navigate("heroes"); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
              >
                <Swords size={14} className="text-[var(--kx-secondary)]" />
                <span>Dota 2 Heroes HUD</span>
              </button>
              <button
                onClick={() => { setOpen(false); setWorkbenchTab("terminal"); }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]"
              >
                <Terminal size={14} className="text-[var(--kx-tertiary)]" />
                <span>{locale === "en" ? "Open PTY Terminal" : "Открыть PTY-терминал"}</span>
              </button>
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
        className="w-full max-w-[640px] rounded-2xl border border-[var(--kx-primary)]/40 p-3 shadow-2xl"
        style={{ background: "var(--kx-surface)" }}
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
