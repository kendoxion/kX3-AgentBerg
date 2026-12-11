import React, { useMemo, useState } from "react";
import {
  Archive,
  Brain,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Clock,
  EyeOff,
  Folder,
  FolderKanban,
  FolderPlus,
  HardDrive,
  MessageSquarePlus,
  Puzzle,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Swords,
  Trash2,
} from "lucide-react";
import { evaluateProfile } from "@shared/domain/profileProgress";
import { t } from "@/i18n/dict";
import { type ChatListFilter, type MainViewId, useWorkstationStore } from "@/store/useWorkstationStore";

function relativeTime(ms: number): string {
  const diff = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "сейчас";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

export const Sidebar: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const sidebarWidth = useWorkstationStore((s) => s.sidebarWidth);
  const setSidebarWidth = useWorkstationStore((s) => s.setSidebarWidth);
  const activeView = useWorkstationStore((s) => s.activeView);
  const activeChatId = useWorkstationStore((s) => s.activeChatId);
  const folders = useWorkstationStore((s) => s.folders);
  const chats = useWorkstationStore((s) => s.chats);
  const chatFilter = useWorkstationStore((s) => s.chatFilter);
  const setChatFilter = useWorkstationStore((s) => s.setChatFilter);
  const streamingDrafts = useWorkstationStore((s) => s.streamingDrafts);
  const completedChats = useWorkstationStore((s) => s.completedChats);
  const pendingApprovals = useWorkstationStore((s) => s.pendingApprovals);
  const scheduledTasks = useWorkstationStore((s) => s.scheduledTasks);
  const skills = useWorkstationStore((s) => s.skills);
  const navigate = useWorkstationStore((s) => s.navigate);
  const startNewChat = useWorkstationStore((s) => s.startNewChat);
  const openProjectDirectory = useWorkstationStore((s) => s.openProjectDirectory);
  const relocateFolderWorkspace = useWorkstationStore((s) => s.relocateFolderWorkspace);
  const refreshFoldersAndChats = useWorkstationStore((s) => s.refreshFoldersAndChats);
  const setDotaProfileOpen = useWorkstationStore((s) => s.setDotaProfileOpen);
  const pushUndoAction = useWorkstationStore((s) => s.pushUndoAction);

  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [sessionFilter, setSessionFilter] = useState("");

  const locale = settings?.ui.locale ?? "ru";
  const groupByProject = settings?.ui.groupSidebarByProject !== false;
  const profile = evaluateProfile(settings?.profile.totalRequests ?? 0, settings?.profile.totalXp ?? 0);

  const activeTasksCount = useMemo(() => scheduledTasks.filter((tk) => tk.enabled).length, [scheduledTasks]);
  const activeHooksCount = useMemo(() => (settings?.tools.hooks ?? []).filter((h) => h.enabled).length, [settings?.tools.hooks]);

  const query = sessionFilter.trim().toLowerCase();
  const filteredChats = useMemo(
    () => (query ? chats.filter((c) => c.title.toLowerCase().includes(query)) : chats),
    [chats, query],
  );
  const standaloneChats = useMemo(() => filteredChats.filter((c) => !c.folderId), [filteredChats]);
  const sortedRecentChats = useMemo(
    () => [...filteredChats].sort((a, b) => b.updatedAt - a.updatedAt),
    [filteredChats],
  );

  const toggleGrouping = () => {
    if (!settings) return;
    void saveSettings({
      ...settings,
      ui: { ...settings.ui, groupSidebarByProject: !groupByProject },
    });
  };

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (ev: MouseEvent) => setSidebarWidth(startW + (ev.clientX - startX));
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const navItems: Array<{ id: MainViewId; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: "scheduled", label: locale === "en" ? "Scheduled tasks" : "Расписание", icon: <CalendarClock size={14} />, badge: activeTasksCount || undefined },
    { id: "hooks", label: locale === "en" ? "Hooks & permissions" : "Хуки и права", icon: <ShieldCheck size={14} />, badge: activeHooksCount || undefined },
    { id: "skills_mcp", label: t(locale, "skillsMcp"), icon: <Puzzle size={14} />, badge: skills.length || undefined },
    { id: "heroes", label: t(locale, "heroes"), icon: <Swords size={14} /> },
    { id: "memory", label: t(locale, "memory"), icon: <Brain size={14} /> },
    { id: "files", label: t(locale, "files"), icon: <HardDrive size={14} /> },
  ];

  const renderStatusDot = (chatId: string) => {
    const waitingApproval = pendingApprovals.some((a) => a.chatId === chatId);
    if (waitingApproval) {
      return <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-400" title="Ожидает подтверждения" />;
    }
    if (streamingDrafts[chatId]) {
      return <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[var(--kx-primary)]" title="Агент работает" />;
    }
    const doneInfo = completedChats[chatId];
    if (doneInfo) {
      return (
        <span
          className={`h-2 w-2 shrink-0 rounded-full bg-emerald-400 ${
            doneInfo.unread ? "shadow-[0_0_8px_#34d399]" : "opacity-85"
          }`}
          title="Работа завершена"
        />
      );
    }
    return null;
  };

  const renderDonePill = (chatId: string) => {
    const doneInfo = completedChats[chatId];
    if (!doneInfo || streamingDrafts[chatId]) return null;
    return (
      <span
        className={`shrink-0 rounded-full border px-1.5 py-0.2 text-[9.5px] font-semibold ${
          doneInfo.unread
            ? "border-emerald-400/60 bg-emerald-500/25 text-emerald-300 shadow-[0_0_8px_rgba(52,211,153,0.45)]"
            : "border-emerald-500/35 bg-emerald-500/15 text-emerald-300/90"
        }`}
      >
        Готово
      </span>
    );
  };

  const trashWithUndo = (chatId: string, title: string) => {
    void window.kx3.chats.trashChat(chatId).then(async () => {
      await refreshFoldersAndChats();
      pushUndoAction(`Сессия «${title.slice(0, 26)}» в корзине`, async () => {
        await window.kx3.chats.restoreChat(chatId);
        await refreshFoldersAndChats();
      });
    });
  };

  return (
    <aside
      className="relative flex h-full shrink-0 select-none flex-col"
      style={{
        width: sidebarWidth,
        background: "var(--kx-sidebar)",
        borderRight: "1px solid var(--kx-hairline)",
      }}
    >
      {/* Top + New Session button (Claude Code Studio rhythm) */}
      <div className="space-y-1.5 p-2.5 pb-1.5">
        <button
          onClick={() => void startNewChat(null)}
          className="flex w-full items-center justify-between rounded-lg border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] px-3 py-2 text-[13px] font-medium text-[var(--kx-text)] transition hover:border-[var(--kx-primary)]/45 hover:bg-[var(--kx-surface)]"
        >
          <span className="flex items-center gap-2">
            <MessageSquarePlus size={15} className="text-[var(--kx-primary)]" />
            <span>{locale === "en" ? "New session" : "Новая сессия"}</span>
          </span>
          <span className="font-mono text-[10px] text-[var(--kx-text-muted)]">Ctrl+N</span>
        </button>

        {/* Inline session filter */}
        <div className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-black/15 px-2.5 py-1">
          <Search size={12} className="shrink-0 text-[var(--kx-text-muted)]" />
          <input
            value={sessionFilter}
            onChange={(e) => setSessionFilter(e.target.value)}
            placeholder={locale === "en" ? "Filter sessions…" : "Фильтр сессий…"}
            className="w-full bg-transparent text-[12px] text-[var(--kx-text)] outline-none placeholder:text-[var(--kx-text-muted)]/60"
          />
        </div>
      </div>

      {/* Claude Code + InvokerKX3 Workspace Navigation */}
      <nav className="space-y-0.5 border-b border-[var(--kx-hairline)] px-2 pb-2">
        {navItems.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              onClick={() => void navigate(item.id)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] transition ${
                active
                  ? "bg-[var(--kx-surface-high)] font-medium text-[var(--kx-primary)]"
                  : "text-[var(--kx-text-muted)] hover:bg-white/[0.04] hover:text-[var(--kx-text)]"
              }`}
            >
              <span className="flex items-center gap-2">
                {item.icon}
                <span>{item.label}</span>
              </span>
              {item.badge != null && (
                <span className="rounded bg-white/[0.06] px-1.5 py-0.2 font-mono text-[10px] text-[var(--kx-text-muted)]">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Parallel Sessions Controls: Group by Project vs Recent + Filters */}
      <div className="flex items-center justify-between px-3 pb-1 pt-2">
        <button
          onClick={toggleGrouping}
          className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium text-[var(--kx-text-muted)] transition hover:bg-white/[0.05] hover:text-[var(--kx-text)]"
          title="Переключить: по проектам / хронология"
        >
          {groupByProject ? <FolderKanban size={12} className="text-[var(--kx-primary)]" /> : <Clock size={12} className="text-[var(--kx-primary)]" />}
          <span>{groupByProject ? (locale === "en" ? "By project" : "По проектам") : locale === "en" ? "Recent" : "Недавние"}</span>
        </button>

        <div className="flex items-center gap-0.5">
          {(
            [
              { id: "active", icon: null, title: "Активные" },
              { id: "incognito", icon: <EyeOff size={11} />, title: t(locale, "incognito") },
              { id: "archived", icon: <Archive size={11} />, title: t(locale, "archive") },
              { id: "trashed", icon: <Trash2 size={11} />, title: t(locale, "trash") },
            ] as Array<{ id: ChatListFilter; icon: React.ReactNode; title: string }>
          ).map((f) => (
            <button
              key={f.id}
              onClick={() => void setChatFilter(f.id)}
              className={`rounded px-1.5 py-0.5 text-[10px] transition ${
                chatFilter === f.id
                  ? "bg-[var(--kx-surface-high)] text-[var(--kx-primary)]"
                  : "text-[var(--kx-text-muted)]/65 hover:bg-white/[0.04] hover:text-[var(--kx-text)]"
              }`}
              title={f.title}
            >
              {f.icon ?? "All"}
            </button>
          ))}
          <button
            onClick={() => void openProjectDirectory()}
            className="ml-0.5 rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
            title={t(locale, "openFolder")}
          >
            <FolderPlus size={12} />
          </button>
        </div>
      </div>

      {/* Scrollable Sessions Area */}
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {groupByProject ? (
          <>
            {/* Grouped by Project Folders */}
            <div className="space-y-0.5">
              {folders.map((folder) => {
                const folderChats = filteredChats.filter((c) => c.folderId === folder.id);
                const collapsed = Boolean(collapsedFolders[folder.id]);
                if (query && folderChats.length === 0 && !folder.name.toLowerCase().includes(query)) return null;
                return (
                  <div key={folder.id}>
                    <div className="group flex items-center justify-between rounded-md px-1.5 py-1 text-[12.5px] text-[var(--kx-text-muted)] hover:bg-white/[0.04] hover:text-[var(--kx-text)]">
                      <button
                        onClick={() => setCollapsedFolders((prev) => ({ ...prev, [folder.id]: !prev[folder.id] }))}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        title={folder.workspacePath ?? folder.name}
                      >
                        {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                        <Folder size={13} className="shrink-0 text-[var(--kx-primary)]/85" />
                        <span className="truncate font-medium">{folder.name}</span>
                      </button>
                      <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                        <button
                          onClick={() => void relocateFolderWorkspace(folder.id)}
                          className="rounded p-0.5 hover:bg-white/[0.08]"
                          title="Выбрать другую папку на ПК для этого проекта"
                        >
                          <FolderPlus size={12} />
                        </button>
                        <button
                          onClick={() => void startNewChat(folder.id)}
                          className="rounded p-0.5 hover:bg-white/[0.08]"
                          title="Новая сессия в проекте"
                        >
                          <MessageSquarePlus size={12} />
                        </button>
                      </div>
                    </div>

                    {!collapsed && (
                      <div className="ml-3.5 space-y-0.5 border-l border-[var(--kx-hairline)] pl-2">
                        {folderChats.map((chat) => {
                          const active = activeView === "chat" && activeChatId === chat.id;
                          const isFinished = Boolean(completedChats[chat.id]) && !streamingDrafts[chat.id];
                          return (
                            <div
                              key={chat.id}
                              className={`group flex w-full items-center justify-between gap-1 rounded-md px-2 py-1 text-[12.5px] transition ${
                                active
                                  ? "bg-[var(--kx-surface-high)] text-[var(--kx-text)]"
                                  : isFinished
                                    ? "bg-emerald-500/[0.08] text-emerald-100 hover:bg-emerald-500/[0.14]"
                                    : "text-[var(--kx-text-muted)] hover:bg-white/[0.04] hover:text-[var(--kx-text)]"
                              }`}
                            >
                              <button
                                onClick={() => void navigate("chat", chat.id)}
                                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                              >
                                {renderStatusDot(chat.id)}
                                <span className="truncate">{chat.title}</span>
                              </button>
                              {renderDonePill(chat.id)}
                              <span className="shrink-0 font-mono text-[10px] opacity-55">{relativeTime(chat.updatedAt)}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {standaloneChats.length > 0 && (
              <div className="mt-3">
                <div className="px-2 py-1 text-[11px] font-medium text-[var(--kx-text-muted)]/75">
                  {locale === "en" ? "General sessions" : "Общие сессии"}
                </div>
                <div className="space-y-0.5">
                  {standaloneChats.map((chat) => {
                    const active = activeView === "chat" && activeChatId === chat.id;
                    const isFinished = Boolean(completedChats[chat.id]) && !streamingDrafts[chat.id];
                    return (
                      <div
                        key={chat.id}
                        className={`group flex items-center justify-between gap-1 rounded-md px-2 py-1.5 text-[12.5px] transition ${
                          active
                            ? "bg-[var(--kx-surface-high)] text-[var(--kx-text)]"
                            : isFinished
                              ? "bg-emerald-500/[0.08] text-emerald-100 hover:bg-emerald-500/[0.14]"
                              : "text-[var(--kx-text-muted)] hover:bg-white/[0.04] hover:text-[var(--kx-text)]"
                        }`}
                      >
                        <button
                          onClick={() => void navigate("chat", chat.id)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          {renderStatusDot(chat.id)}
                          <span className="truncate">{chat.title}</span>
                        </button>
                        <div className="flex shrink-0 items-center gap-1">
                          {renderDonePill(chat.id)}
                          {chatFilter === "trashed" ? (
                            <button
                              onClick={() => void window.kx3.chats.restoreChat(chat.id).then(refreshFoldersAndChats)}
                              className="rounded p-0.5 opacity-70 hover:bg-white/10 hover:opacity-100"
                              title="Восстановить"
                            >
                              <RotateCcw size={11} />
                            </button>
                          ) : (
                            <button
                              onClick={() => trashWithUndo(chat.id, chat.title)}
                              className="rounded p-0.5 opacity-0 transition hover:bg-white/10 group-hover:opacity-70 hover:!opacity-100"
                              title="В корзину"
                            >
                              <Trash2 size={11} />
                            </button>
                          )}
                          <span className="font-mono text-[10px] opacity-50">{relativeTime(chat.updatedAt)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : (
          /* Flat Chronological Parallel Sessions View (Claude Code Desktop Recent Mode) */
          <div className="space-y-0.5">
            {sortedRecentChats.map((chat) => {
              const active = activeView === "chat" && activeChatId === chat.id;
              const isFinished = Boolean(completedChats[chat.id]) && !streamingDrafts[chat.id];
              const folder = folders.find((f) => f.id === chat.folderId);
              return (
                <div
                  key={chat.id}
                  className={`group flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-[12.5px] transition ${
                    active
                      ? "bg-[var(--kx-surface-high)] text-[var(--kx-text)]"
                      : isFinished
                        ? "bg-emerald-500/[0.08] text-emerald-100 hover:bg-emerald-500/[0.14]"
                        : "text-[var(--kx-text-muted)] hover:bg-white/[0.04] hover:text-[var(--kx-text)]"
                  }`}
                >
                  <button onClick={() => void navigate("chat", chat.id)} className="min-w-0 flex-1 text-left">
                    <div className="flex items-center gap-1.5">
                      {renderStatusDot(chat.id)}
                      <span className="truncate font-medium">{chat.title}</span>
                    </div>
                    {folder && (
                      <div className="mt-0.5 flex items-center gap-1 text-[10.5px] text-[var(--kx-text-muted)]/75">
                        <Folder size={10} className="text-[var(--kx-primary)]/70" />
                        <span className="truncate">{folder.name}</span>
                      </div>
                    )}
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    {renderDonePill(chat.id)}
                    {chatFilter === "trashed" ? (
                      <button
                        onClick={() => void window.kx3.chats.restoreChat(chat.id).then(refreshFoldersAndChats)}
                        className="rounded p-0.5 opacity-70 hover:bg-white/10"
                        title="Восстановить"
                      >
                        <RotateCcw size={11} />
                      </button>
                    ) : (
                      <button
                        onClick={() => trashWithUndo(chat.id, chat.title)}
                        className="rounded p-0.5 opacity-0 transition hover:bg-white/10 group-hover:opacity-70 hover:!opacity-100"
                        title="В корзину"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                    <span className="font-mono text-[10px] opacity-55">{relativeTime(chat.updatedAt)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pinned Bottom: Dota Profile Level Bar + Settings */}
      <div className="space-y-1 p-2" style={{ borderTop: "1px solid var(--kx-hairline)" }}>
        <button
          onClick={() => setDotaProfileOpen(true)}
          className="flex w-full items-center gap-2.5 rounded-lg bg-white/[0.025] px-2.5 py-2 text-left transition hover:bg-white/[0.055]"
        >
          <img
            src={`./assets/heroes/${profile.tier.iconFile}`}
            alt={profile.tier.nameEn}
            className="h-6 w-6 shrink-0 object-contain"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold" style={{ color: profile.tier.accentHex }}>
                {locale === "en" ? profile.tier.nameEn : profile.tier.nameRu} · {t(locale, "level")} {profile.level}
              </span>
              <span className="font-mono text-[10px] text-[var(--kx-text-muted)]">
                {profile.totalXp.toLocaleString()} XP
              </span>
            </div>
            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.round(profile.progressFraction * 100)}%`,
                  background: `linear-gradient(90deg, ${profile.tier.accentHex}, ${profile.tier.secondaryHex})`,
                }}
              />
            </div>
          </div>
        </button>

        <button
          onClick={() => void navigate("settings")}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12.5px] transition ${
            activeView === "settings"
              ? "bg-[var(--kx-surface-high)] font-medium text-[var(--kx-primary)]"
              : "text-[var(--kx-text-muted)] hover:bg-white/[0.04] hover:text-[var(--kx-text)]"
          }`}
        >
          <Settings size={14} />
          <span>{t(locale, "settings")}</span>
        </button>
      </div>

      {/* Right drag-resize handle */}
      <div
        onMouseDown={startResize}
        className="absolute right-0 top-0 h-full w-1 cursor-col-resize hover:bg-[var(--kx-primary)]/40"
      />
    </aside>
  );
};
