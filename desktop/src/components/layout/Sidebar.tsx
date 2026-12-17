import React, { useEffect, useMemo, useState } from "react";
import {
  Archive,
  Brain,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  EyeOff,
  Folder,
  FolderKanban,
  FolderPlus,
  Gauge,
  GitBranch,
  HardDrive,
  Keyboard,
  Loader2,
  MessageSquarePlus,
  Puzzle,
  RotateCcw,
  Search,
  Send,
  Server,
  Settings,
  ShieldCheck,
  Swords,
  Trash2,
  Wrench,
} from "lucide-react";
import { evaluateProfile } from "@shared/domain/profileProgress";
import { t } from "@/i18n/dict";
import { type ChatListFilter, type MainViewId, useWorkstationStore } from "@/store/useWorkstationStore";

function relativeTime(ms: number): string {
  const diff = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "now";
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
  const activeStreamingChatIds = useWorkstationStore((s) => s.activeStreamingChatIds);
  const streamingStartedAt = useWorkstationStore((s) => s.streamingStartedAt);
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
  const setUsageModalOpen = useWorkstationStore((s) => s.setUsageModalOpen);
  const setShortcutsModalOpen = useWorkstationStore((s) => s.setShortcutsModalOpen);
  const pushUndoAction = useWorkstationStore((s) => s.pushUndoAction);

  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [sessionFilter, setSessionFilter] = useState("");
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [settledCollapsed, setSettledCollapsed] = useState(true);
  const [nowTick, setNowTick] = useState(Date.now());

  const activeStreamingSet = useMemo(() => new Set(activeStreamingChatIds), [activeStreamingChatIds]);

  useEffect(() => {
    if (activeStreamingChatIds.length === 0) return;
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [activeStreamingChatIds.length]);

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
  const workingChats = useMemo(
    () => chats.filter((c) => activeStreamingSet.has(c.id)),
    [chats, activeStreamingSet],
  );
  const settledCount = Math.max(0, chats.length - workingChats.length);

  const toggleGrouping = () => {
    if (!settings) return;
    void saveSettings({ ...settings, ui: { ...settings.ui, groupSidebarByProject: !groupByProject } });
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

  // Heroes stays cleanly inside the Sidebar navigation panel, alongside Servers (SSH)
  const navItems: Array<{ id: MainViewId; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: "local_ai", label: t(locale, "localAi"), icon: <Cpu size={13} /> },
    { id: "multitool", label: t(locale, "multitool"), icon: <Wrench size={13} /> },
    { id: "telegram", label: t(locale, "telegram"), icon: <Send size={13} /> },
    { id: "heroes", label: t(locale, "heroes"), icon: <Swords size={13} /> },
    { id: "servers", label: t(locale, "servers"), icon: <Server size={13} /> },
    { id: "skills_mcp", label: t(locale, "skillsMcp"), icon: <Puzzle size={13} />, badge: skills.length || undefined },
    { id: "scheduled", label: locale === "en" ? "Tasks" : locale === "uk" ? "Розклад" : "Расписание", icon: <CalendarClock size={13} />, badge: activeTasksCount || undefined },
    { id: "hooks", label: locale === "en" ? "Hooks" : locale === "uk" ? "Хуки" : "Хуки", icon: <ShieldCheck size={13} />, badge: activeHooksCount || undefined },
    { id: "memory", label: t(locale, "memory"), icon: <Brain size={13} /> },
    { id: "files", label: t(locale, "files"), icon: <HardDrive size={13} /> },
  ];

  const renderStatusBadge = (chatId: string) => {
    if (pendingApprovals.some((a) => a.chatId === chatId)) {
      return <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-amber-300" title="Awaiting approval" />;
    }
    if (activeStreamingSet.has(chatId)) {
      return <Loader2 size={10} className="shrink-0 animate-spin text-zinc-200" />;
    }
    if (completedChats[chatId]) {
      return (
        <span className="shrink-0 rounded border border-white/15 bg-white/[0.08] px-1.5 py-0.2 text-[9px] font-medium text-zinc-200">
          {locale === "en" ? "Done" : "Готово"}
        </span>
      );
    }
    return null;
  };

  const trashWithUndo = (chatId: string, title: string) => {
    void window.kx3.chats.trashChat(chatId).then(async () => {
      await refreshFoldersAndChats();
      pushUndoAction(`Session "${title.slice(0, 26)}" moved to trash`, async () => {
        await window.kx3.chats.restoreChat(chatId);
        await refreshFoldersAndChats();
      });
    });
  };

  return (
    <aside
      className="kx-sidebar-mono relative flex h-full shrink-0 select-none flex-col text-zinc-100"
      style={{ width: sidebarWidth }}
    >
      {/* Monochrome Black & White Glow Search & Compact Actions */}
      <div className="p-2 pb-1.5">
        <div className="flex items-center gap-1">
          <div className="kx-mono-search flex h-[26px] flex-1 items-center gap-1.5 rounded-lg px-2">
            <Search size={11} className="shrink-0 text-zinc-400" />
            <input
              value={sessionFilter}
              onChange={(e) => setSessionFilter(e.target.value)}
              placeholder={locale === "en" ? "Search" : "Поиск…"}
              className="w-full bg-transparent text-[11.5px] text-white outline-none placeholder:text-zinc-500"
            />
          </div>
          <button
            onClick={() => void openProjectDirectory()}
            className="kx-mono-btn flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-lg"
            title={t(locale, "openFolder")}
          >
            <FolderPlus size={12} />
          </button>
          <button
            onClick={() => void startNewChat(null)}
            className="kx-mono-btn-active flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-lg"
            title="Ctrl+N"
          >
            <MessageSquarePlus size={12} />
          </button>
        </div>
      </div>

      {/* Collapsible Monochrome Workspace Panel (keeps Heroes & Servers) */}
      <div className="border-b border-white/[0.07] px-2 pb-1.5">
        <button
          onClick={() => setNavCollapsed((v) => !v)}
          className="mb-1 flex w-full items-center justify-between px-1 py-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500 hover:text-zinc-200"
        >
          <span>{locale === "en" ? "Workspace" : "Панель"}</span>
          {navCollapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
        </button>
        {!navCollapsed && (
          <nav className="grid grid-cols-2 gap-1">
            {navItems.map((item) => {
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => void navigate(item.id)}
                  className={`flex h-[26px] items-center justify-between gap-1 rounded-lg px-2 text-[11px] transition ${
                    active
                      ? "kx-mono-btn-active font-medium text-white"
                      : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge != null && (
                    <span className="rounded bg-white/[0.07] px-1 font-mono text-[9px] text-zinc-400">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        )}
      </div>

      {/* Monochrome Grouping + Filter Bar */}
      <div className="flex items-center justify-between px-2.5 pb-1 pt-1.5">
        <button
          onClick={toggleGrouping}
          className="flex items-center gap-1 rounded-md px-1 py-0.5 text-[10.5px] font-medium text-zinc-400 transition hover:text-zinc-100"
        >
          {groupByProject ? <FolderKanban size={11} className="text-zinc-300" /> : <Clock size={11} className="text-zinc-300" />}
          <span>{groupByProject ? (locale === "en" ? "Projects" : "Проекты") : locale === "en" ? "Recent" : "Недавние"}</span>
        </button>

        <div className="flex items-center gap-0.5">
          {(
            [
              { id: "active", icon: null, title: "Active" },
              { id: "incognito", icon: <EyeOff size={10} />, title: t(locale, "incognito") },
              { id: "archived", icon: <Archive size={10} />, title: t(locale, "archive") },
              { id: "trashed", icon: <Trash2 size={10} />, title: t(locale, "trash") },
            ] as Array<{ id: ChatListFilter; icon: React.ReactNode; title: string }>
          ).map((f) => (
            <button
              key={f.id}
              onClick={() => void setChatFilter(f.id)}
              className={`rounded-md px-1.5 py-0.5 text-[10px] transition ${
                chatFilter === f.id
                  ? "kx-mono-btn-active text-white"
                  : "text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200"
              }`}
              title={f.title}
            >
              {f.icon ?? "All"}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Monochrome Threads List */}
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {groupByProject ? (
          <>
            <div className="space-y-1">
              {folders.map((folder) => {
                const folderChats = filteredChats.filter((c) => c.folderId === folder.id);
                const collapsed = Boolean(collapsedFolders[folder.id]);
                if (query && folderChats.length === 0 && !folder.name.toLowerCase().includes(query)) return null;
                return (
                  <div key={folder.id}>
                    <div className="group flex items-center justify-between rounded-md px-1.5 py-0.5 text-[11.5px] text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100">
                      <button
                        onClick={() => setCollapsedFolders((prev) => ({ ...prev, [folder.id]: !prev[folder.id] }))}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        title={folder.workspacePath ?? folder.name}
                      >
                        {collapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                        <Folder size={11} className="shrink-0 text-zinc-400" />
                        <span className="truncate font-medium">{folder.name}</span>
                      </button>
                      <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                        <button
                          onClick={() => void relocateFolderWorkspace(folder.id)}
                          className="rounded p-0.5 hover:bg-white/[0.08]"
                          title="Relocate workspace folder"
                        >
                          <FolderPlus size={10} />
                        </button>
                        <button
                          onClick={() => void startNewChat(folder.id)}
                          className="rounded p-0.5 hover:bg-white/[0.08]"
                          title="New thread in project"
                        >
                          <MessageSquarePlus size={10} />
                        </button>
                      </div>
                    </div>

                    {!collapsed && (
                      <div className="ml-2.5 space-y-0.5 border-l border-white/[0.07] pl-2">
                        {folderChats.map((chat) => {
                          const active = activeView === "chat" && activeChatId === chat.id;
                          return (
                            <div
                              key={chat.id}
                              className={`group rounded-lg px-2 py-1 transition ${
                                active
                                  ? "kx-mono-btn-active text-white"
                                  : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <button
                                  onClick={() => void navigate("chat", chat.id)}
                                  className="min-w-0 flex-1 truncate text-left text-[11.5px] font-medium"
                                >
                                  {chat.title}
                                </button>
                                {renderStatusBadge(chat.id)}
                                <span className="shrink-0 font-mono text-[9.5px] text-zinc-500">{relativeTime(chat.updatedAt)}</span>
                              </div>
                              {folder.gitBranch && (
                                <div className="mt-0.5 flex items-center gap-1 font-mono text-[9.5px] text-zinc-500">
                                  <GitBranch size={9} />
                                  <span className="truncate">{folder.gitBranch}</span>
                                </div>
                              )}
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
              <div className="mt-2.5">
                <div className="px-2 py-0.5 text-[10px] font-medium text-zinc-500">
                  {locale === "en" ? "No project" : "Без проекта"}
                </div>
                <div className="space-y-0.5">
                  {standaloneChats.map((chat) => {
                    const active = activeView === "chat" && activeChatId === chat.id;
                    return (
                      <div
                        key={chat.id}
                        className={`group flex items-center justify-between gap-1 rounded-lg px-2 py-1 text-[11.5px] transition ${
                          active
                            ? "kx-mono-btn-active text-white"
                            : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
                        }`}
                      >
                        <button onClick={() => void navigate("chat", chat.id)} className="min-w-0 flex-1 truncate text-left">
                          {chat.title}
                        </button>
                        <div className="flex shrink-0 items-center gap-1">
                          {renderStatusBadge(chat.id)}
                          {chatFilter === "trashed" ? (
                            <button
                              onClick={() => void window.kx3.chats.restoreChat(chat.id).then(refreshFoldersAndChats)}
                              className="rounded p-0.5 opacity-70 hover:bg-white/10"
                              title="Restore"
                            >
                              <RotateCcw size={10} />
                            </button>
                          ) : (
                            <button
                              onClick={() => trashWithUndo(chat.id, chat.title)}
                              className="rounded p-0.5 opacity-0 transition hover:bg-white/10 group-hover:opacity-70 hover:!opacity-100"
                              title="Trash"
                            >
                              <Trash2 size={10} />
                            </button>
                          )}
                          <span className="font-mono text-[9.5px] text-zinc-500">{relativeTime(chat.updatedAt)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-0.5">
            {sortedRecentChats.map((chat) => {
              const active = activeView === "chat" && activeChatId === chat.id;
              const folder = folders.find((f) => f.id === chat.folderId);
              return (
                <div
                  key={chat.id}
                  className={`group rounded-lg px-2 py-1 transition ${
                    active
                      ? "kx-mono-btn-active text-white"
                      : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <button onClick={() => void navigate("chat", chat.id)} className="min-w-0 flex-1 truncate text-left text-[11.5px] font-medium">
                      {chat.title}
                    </button>
                    {renderStatusBadge(chat.id)}
                    <span className="font-mono text-[9.5px] text-zinc-500">{relativeTime(chat.updatedAt)}</span>
                  </div>
                  {folder && (
                    <div className="mt-0.5 flex items-center gap-1 font-mono text-[9.5px] text-zinc-500">
                      <span className="truncate">{folder.name}</span>
                      {folder.gitBranch && <span>· {folder.gitBranch}</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Monochrome Sticky Working / Settled Section */}
      <div className="border-t border-white/[0.07] px-2.5 py-1.5 text-[10.5px]">
        <div className="flex items-center justify-between text-zinc-500">
          <span className="font-medium">Working</span>
          <span className="font-mono text-[10px]">{workingChats.length}</span>
        </div>
        {workingChats.length > 0 && (
          <div className="mt-1 space-y-1">
            {workingChats.slice(0, 3).map((wc) => {
              const startedAt = streamingStartedAt[wc.id] ?? wc.updatedAt;
              const folder = folders.find((f) => f.id === wc.folderId);
              const secs = Math.max(1, Math.floor((nowTick - startedAt) / 1000));
              return (
                <button
                  key={wc.id}
                  onClick={() => void navigate("chat", wc.id)}
                  className="kx-mono-btn w-full rounded-lg px-2 py-1 text-left"
                >
                  <div className="flex items-center justify-between text-[9.5px] text-zinc-400">
                    <span className="truncate">{folder?.name ?? "session"}</span>
                    <span className="flex items-center gap-1 font-mono text-zinc-200">
                      <Loader2 size={9} className="animate-spin" />
                      {secs}s
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] font-medium text-zinc-100">{wc.title}</div>
                </button>
              );
            })}
          </div>
        )}
        <button
          onClick={() => setSettledCollapsed((v) => !v)}
          className="mt-1 flex w-full items-center justify-between text-zinc-500 hover:text-zinc-200"
        >
          <span>Settled</span>
          <span className="flex items-center gap-0.5 font-mono text-[10px]">
            {settledCount}
            {settledCollapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
          </span>
        </button>
      </div>

      {/* Preserved Dota Tier Progression Bar + Monochrome Utility Dock */}
      <div className="space-y-1.5 border-t border-white/[0.07] p-2">
        <button
          onClick={() => setDotaProfileOpen(true)}
          className="kx-mono-btn flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left"
        >
          <img
            src={`./assets/heroes/${profile.tier.iconFile}`}
            alt={profile.tier.nameEn}
            className="h-5 w-5 shrink-0 object-contain grayscale contrast-125"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-semibold text-zinc-100">
                {locale === "en" ? profile.tier.nameEn : profile.tier.nameRu} · Lv.{profile.level}
              </span>
              <span className="font-mono text-[9px] text-zinc-400">
                {profile.totalXp.toLocaleString()} XP
              </span>
            </div>
            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="kx-mono-bar h-full rounded-full transition-all duration-300"
                style={{ width: `${Math.round(profile.progressFraction * 100)}%` }}
              />
            </div>
          </div>
        </button>

        {/* Compact Monochrome Utility Bar */}
        <div className="flex items-center justify-between px-0.5">
          <div className="flex items-center gap-1">
            <button
              onClick={() => void navigate("settings")}
              className={`flex h-[24px] w-[24px] items-center justify-center rounded-md ${
                activeView === "settings" ? "kx-mono-btn-active" : "kx-mono-btn"
              }`}
              title={t(locale, "settings")}
            >
              <Settings size={12} />
            </button>
            <button
              onClick={() => setUsageModalOpen(true)}
              className="kx-mono-btn flex h-[24px] w-[24px] items-center justify-center rounded-md"
              title="Usage"
            >
              <Gauge size={12} />
            </button>
            <button
              onClick={() => setShortcutsModalOpen(true)}
              className="kx-mono-btn flex h-[24px] w-[24px] items-center justify-center rounded-md"
              title="Ctrl+/"
            >
              <Keyboard size={12} />
            </button>
          </div>
          <button
            onClick={() => void startNewChat(null)}
            className="kx-mono-btn-active flex h-[24px] w-[24px] items-center justify-center rounded-full"
            title="Ctrl+N"
          >
            <MessageSquarePlus size={11} />
          </button>
        </div>
      </div>

      {/* Right drag-resize handle */}
      <div
        onMouseDown={startResize}
        className="absolute right-0 top-0 h-full w-1 cursor-col-resize hover:bg-white/25"
      />
    </aside>
  );
};
