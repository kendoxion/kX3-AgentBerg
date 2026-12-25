import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  BarChart2,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Download,
  FolderPlus,
  GitBranch,
  ListFilter,
  PanelLeftClose,
  Pin,
  Search,
  Server,
  Settings,
  SlidersHorizontal,
  SquarePen,
  Trash2,
  Trophy,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { evaluateProfile } from "@/domain/profileProgress";
import { ProviderFormatIcon } from "@/components/ProviderIcons";
import { NightlyStageArt } from "@/components/NightlyStageArt";
import type { ThreadEntity } from "@/types";

function formatThreadTimestamp(ts: number, mode: "relative" | "24h" | "12h" = "relative"): string {
  if (mode === "24h") {
    return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  }
  if (mode === "12h") {
    return new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

export function Sidebar() {
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen);
  const sidebarWidth = useAppStore((s) => s.sidebarWidth);
  const setSidebarWidth = useAppStore((s) => s.setSidebarWidth);
  const settings = useAppStore((s) => s.settings);
  const projects = useAppStore((s) => s.projects);
  const threads = useAppStore((s) => s.threads);
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const streamingThreadIds = useAppStore((s) => s.streamingThreadIds);
  const settledCollapsed = useAppStore((s) => s.settledCollapsed);
  const toggleSettledCollapsed = useAppStore((s) => s.toggleSettledCollapsed);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const threadFilter = useAppStore((s) => s.threadFilter);
  const setThreadFilter = useAppStore((s) => s.setThreadFilter);
  const historyIndex = useAppStore((s) => s.historyIndex);
  const historyStack = useAppStore((s) => s.historyStack);
  const mainView = useAppStore((s) => s.mainView);
  const setMainView = useAppStore((s) => s.setMainView);
  const cliStatuses = useAppStore((s) => s.cliStatuses);
  const draftsByThread = useAppStore((s) => s.draftsByThread);
  const updateInfo = useAppStore((s) => s.updateInfo);
  const downloadUpdate = useAppStore((s) => s.downloadUpdate);
  const restartToUpdate = useAppStore((s) => s.restartToUpdate);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);
  const usagePopoverOpen = useAppStore((s) => s.usagePopoverOpen);
  const setUsagePopoverOpen = useAppStore((s) => s.setUsagePopoverOpen);

  const selectThread = useAppStore((s) => s.selectThread);
  const createNewThread = useAppStore((s) => s.createNewThread);
  const updateThread = useAppStore((s) => s.updateThread);
  const deleteThread = useAppStore((s) => s.deleteThread);
  const navigateBack = useAppStore((s) => s.navigateBack);
  const navigateForward = useAppStore((s) => s.navigateForward);
  const openSettings = useAppStore((s) => s.openSettings);
  const pickAndAddProject = useAppStore((s) => s.pickAndAddProject);
  const appZoom = useAppStore((s) => s.appZoom);
  const setAppZoom = useAppStore((s) => s.setAppZoom);
  const saveSettings = useAppStore((s) => s.saveSettings);

  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [scalePopoverOpen, setScalePopoverOpen] = useState(false);

  const hasEnabledProvider = useMemo(() => {
    if (!settings) return false;
    return settings.providers.some((p) => {
      if (!p.enabled) return false;
      if (p.format === "CLAUDE_CLI" || p.format === "CODEX_CLI") {
        return cliStatuses[p.id]?.status === "ready";
      }
      return p.apiKey.trim().length > 0 || p.format === "LOCAL_OPENAI" || /localhost|127\.0\.0\.1/.test(p.baseUrl);
    });
  }, [settings, cliStatuses]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads.filter((t) => {
      if (threadFilter === "active" && t.settled) return false;
      if (threadFilter === "settled" && !t.settled) return false;
      if (threadFilter === "pinned" && !t.pinned) return false;
      if (!q) return true;
      const proj = projects.find((p) => p.id === t.projectId);
      return (
        t.title.toLowerCase().includes(q) ||
        (proj?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [threads, projects, searchQuery, threadFilter]);

  const activeThreads = useMemo(
    () => filteredThreads.filter((t) => !t.settled),
    [filteredThreads],
  );
  const settledThreads = useMemo(
    () => filteredThreads.filter((t) => t.settled),
    [filteredThreads],
  );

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

  if (!sidebarOpen) return null;

  const showGlow = settings?.appearance.showNightlyGlow ?? true;
  const sidebarBackdrop = settings?.appearance.sidebarBackdrop ?? "morphling";
  const showDotaBar = settings?.appearance.showDotaSidebarBadge ?? false;
  const showProject = settings?.appearance.sidebarShowProject ?? true;
  const showHostname = settings?.appearance.sidebarShowHostname ?? true;
  const showProvider = settings?.appearance.sidebarShowProvider ?? true;
  const showDrafts = settings?.appearance.sidebarShowDrafts ?? true;
  const navEntries = settings?.general.navigationEntries ?? { git: true, connections: true, usage: true };
  const timeFormat = settings?.general.timeFormat ?? "relative";
  const hostName = settings?.devices.deviceName || "LOCAL-HOST";
  const profile = evaluateProfile(
    settings?.profile?.totalRequests ?? 0,
    settings?.profile?.totalXp ?? 0,
  );

  /**
   * 3-row Active Thread Card matching T3 Code Nightly Screenshots 1 & 7 1:1:
   * Row 1: [AmberDraftPen?] [KX] workspace-name...      4h
   * Row 2: Thread title (bright white)
   * Row 3: [Server] WIN-HOSTNAME    [ProviderIcon]
   */
  const renderActiveThreadCard = (thread: ThreadEntity) => {
    const isSelected = thread.id === activeThreadId;
    const isStreaming = Boolean(streamingThreadIds[thread.id]);
    const hasDraft = showDrafts && Boolean(draftsByThread[thread.id]?.trim());
    const proj = projects.find((p) => p.id === thread.projectId) ?? projects[0] ?? null;
    const prov =
      settings?.providers.find((p) => p.id === (thread.providerId ?? settings.activeProviderId)) ??
      settings?.providers.find((p) => p.enabled) ??
      settings?.providers[0];

    return (
      <div
        key={thread.id}
        onClick={() => {
          setMainView("chat");
          void selectThread(thread.id);
        }}
        className={`group relative cursor-pointer rounded-xl border px-3 py-2.5 transition-colors ${
          isSelected
            ? "border-white/[0.08] bg-[#251e29] text-foreground"
            : "border-transparent bg-transparent text-sidebar-muted hover:border-white/[0.05] hover:bg-white/[0.04] hover:text-sidebar-foreground"
        }`}
      >
        {/* Row 1: [DraftIcon?] [KX] project name + timestamp */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            {hasDraft && (
              <span title="Unsent draft in composer" className="shrink-0 text-amber-400">
                <SquarePen className="h-3 w-3" />
              </span>
            )}
            {showProject && (
              <>
                <span
                  className={`inline-flex h-[18px] shrink-0 items-center justify-center rounded px-1 font-mono text-[9px] font-bold tracking-tight ${
                    isStreaming
                      ? "animate-pulse bg-primary/25 text-primary"
                      : "bg-emerald-500/15 text-emerald-400"
                  }`}
                >
                  KX
                </span>
                <span className="truncate text-[12px] text-foreground/85">
                  {proj?.name ?? "agentkx3-workspace"}
                </span>
              </>
            )}
          </div>

          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground/80 group-hover:hidden">
            {formatThreadTimestamp(thread.updatedAt, timeFormat)}
          </span>

          {/* Hover quick action bar */}
          <div
            className="hidden shrink-0 items-center gap-0.5 group-hover:flex"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              title="Mark as Settled"
              onClick={() => void updateThread(thread.id, { settled: true })}
              className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-white/10 hover:text-foreground"
            >
              <Check className="h-3 w-3" />
            </button>
            <button
              type="button"
              title={thread.pinned ? "Unpin" : "Pin"}
              onClick={() => void updateThread(thread.id, { pinned: !thread.pinned })}
              className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-white/10 hover:text-foreground"
            >
              <Pin className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Archive thread"
              onClick={() => void updateThread(thread.id, { archived: true })}
              className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-white/10 hover:text-foreground"
            >
              <Archive className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Delete thread"
              onClick={() => void deleteThread(thread.id)}
              className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-red-500/20 hover:text-red-400"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Row 2: Crisp thread title */}
        <div className="mt-1 flex items-center gap-1.5">
          {thread.pinned && <Pin className="h-2.5 w-2.5 shrink-0 text-primary" />}
          <span className="truncate text-[13px] font-medium leading-snug text-foreground">
            {thread.title}
          </span>
        </div>

        {/* Row 3: [Server] HOSTNAME + right-aligned Provider logo */}
        {(showHostname || showProvider) && (
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground/85">
            {showHostname ? (
              <div className="flex min-w-0 items-center gap-1.5 font-mono">
                <Server className="h-3 w-3 shrink-0 opacity-75" />
                <span className="truncate">{hostName}</span>
              </div>
            ) : (
              <span />
            )}
            {showProvider && (
              <div
                className="flex shrink-0 items-center gap-1 text-[10.5px] opacity-85"
                title={`${prov?.name ?? "Provider"}${thread.modelId ? ` · ${thread.modelId}` : ""}`}
              >
                <span className="max-w-[74px] truncate text-muted-foreground/85">
                  {prov?.name ?? ""}
                </span>
                <ProviderFormatIcon
                  format={prov?.format}
                  modelId={thread.modelId}
                  baseUrl={prov?.baseUrl}
                  className="h-3.5 w-3.5"
                />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  /** Compact 1-line Settled row matching Screenshot 4 bottom-left */
  const renderSettledRow = (thread: ThreadEntity) => {
    const isSelected = thread.id === activeThreadId;
    return (
      <div
        key={thread.id}
        onClick={() => {
          setMainView("chat");
          void selectThread(thread.id);
        }}
        className={`group flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] transition-colors ${
          isSelected
            ? "bg-[#251e29] text-foreground"
            : "text-sidebar-muted hover:bg-white/[0.05] hover:text-sidebar-foreground"
        }`}
      >
        <span className="flex h-4 w-5 shrink-0 items-center justify-center rounded border border-white/10 bg-white/[0.04] font-mono text-[8.5px] font-semibold text-muted-foreground">
          KX
        </span>
        <span className="min-w-0 flex-1 truncate">{thread.title}</span>
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground/70 group-hover:hidden">
          {formatThreadTimestamp(thread.updatedAt, timeFormat)}
        </span>
        <div
          className="hidden shrink-0 items-center gap-0.5 group-hover:flex"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            title="Move back to Active"
            onClick={() => void updateThread(thread.id, { settled: false })}
            className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-white/10 hover:text-foreground"
          >
            <Check className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="Delete thread"
            onClick={() => void deleteThread(thread.id)}
            className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-red-500/20 hover:text-red-400"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <aside
      data-app-sidebar=""
      style={{ width: sidebarWidth }}
      className={`relative flex h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar select-none ${
        showGlow ? "kx3-sidebar-aurora" : ""
      }`}
    >
      {/* Morphling Ocean Backdrop (default) or T3 Code Nightly starfield */}
      {showGlow && sidebarBackdrop !== "off" && (
        <NightlyStageArt mode={sidebarBackdrop} />
      )}

      {/* Top Bar with new Nano Banana KX3 Blue Waves Icon */}
      <div
        data-tauri-drag-region=""
        className="relative z-10 flex h-[38px] items-center justify-between px-3"
      >
        <div className="no-drag flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            title="Collapse sidebar (Ctrl+B)"
            className="flex h-6 w-6 items-center justify-center rounded-md text-sidebar-foreground/85 transition-colors hover:bg-white/10 hover:text-white"
          >
            <PanelLeftClose className="h-3.5 w-3.5" />
          </button>

          <span className="flex items-center gap-1.5 text-[13px] font-semibold tracking-tight text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
            <img
              src="/kx3-icon.png"
              alt="KX3"
              className="h-[18px] w-[18px] shrink-0 rounded-[4px] shadow-[0_1px_6px_rgba(14,165,233,0.45)]"
            />
            <span>KX3</span>
            <span className="font-normal text-sky-100/85">Code</span>
          </span>

          <div className="ml-1 flex items-center gap-0.5">
            <button
              type="button"
              disabled={historyIndex <= 0}
              onClick={() => void navigateBack()}
              title="Previous thread"
              className="flex h-5 w-5 items-center justify-center rounded text-white/65 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30"
            >
              <ArrowLeft className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={historyIndex >= historyStack.length - 1}
              onClick={() => void navigateForward()}
              title="Next thread"
              className="flex h-5 w-5 items-center justify-center rounded text-white/65 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-30"
            >
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Search + Filter + New Thread row */}
      <div className="relative z-10 flex items-center gap-1 px-2.5 pb-2 pt-1">
        <div className="relative flex flex-1 items-center">
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-muted-foreground/75" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search"
            className="h-7 w-full rounded-md bg-transparent pl-7 pr-2 text-[12.5px] text-foreground placeholder:text-muted-foreground/70 outline-none transition-colors focus:bg-white/[0.05]"
          />
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setFilterMenuOpen((v) => !v)}
            title="Filter threads"
            className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
              threadFilter !== "all"
                ? "bg-primary/20 text-primary"
                : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
            }`}
          >
            <ListFilter className="h-3.5 w-3.5" />
          </button>

          {filterMenuOpen && (
            <div className="absolute right-0 top-8 z-40 w-44 rounded-lg border border-border bg-popover p-1 shadow-2xl">
              {(["all", "active", "settled", "pinned"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setThreadFilter(mode);
                    setFilterMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[12px] capitalize transition-colors ${
                    threadFilter === mode
                      ? "bg-white/[0.08] text-foreground"
                      : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
                  }`}
                >
                  <span>{mode}</span>
                  {threadFilter === mode && <Check className="h-3 w-3 text-primary" />}
                </button>
              ))}
              <div className="my-1 h-px bg-border" />
              <button
                type="button"
                onClick={() => {
                  setFilterMenuOpen(false);
                  void pickAndAddProject();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
              >
                <FolderPlus className="h-3 w-3" />
                <span>Add workspace…</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => void createNewThread()}
          title="New thread (Ctrl+N)"
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
        >
          <SquarePen className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Main thread list: 3-row Active Cards on top, compact Settled list below */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2">
        <div className="space-y-1.5">
          {activeThreads.map(renderActiveThreadCard)}
        </div>

        <div className="mt-auto pt-4">
          <button
            type="button"
            onClick={toggleSettledCollapsed}
            className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[11.5px] font-medium text-muted-foreground/80 transition-colors hover:text-foreground"
          >
            <span>Settled</span>
            <span className="flex items-center gap-1 font-mono text-[11px] tabular-nums">
              <span>{settledThreads.length}</span>
              {settledCollapsed ? (
                <ChevronRight className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </span>
          </button>

          {!settledCollapsed && settledThreads.length > 0 && (
            <div className="mt-1 space-y-0.5">
              {settledThreads.map(renderSettledRow)}
            </div>
          )}
        </div>
      </div>

      {/* Optional Dota Tier & Level Badge (toggleable in Appearance → Sidebar thread rows → Customize) */}
      {showDotaBar && (
        <div className="relative z-10 px-2 pb-2">
          <button
            type="button"
            onClick={() => openSettings("threads")}
            title="View Dota Rank, Tiers & Hero Agents"
            className="flex w-full items-center gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.025] px-2.5 py-1.5 text-left transition-colors hover:border-white/[0.15] hover:bg-white/[0.05]"
          >
            <img
              src={profile.tier.iconUrl}
              alt={profile.tier.nameEn}
              className="h-7 w-7 shrink-0 object-contain"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span
                  className="truncate text-[11.5px] font-semibold"
                  style={{ color: profile.tier.secondaryHex }}
                >
                  Lvl {profile.level} · {profile.tier.nameEn}
                </span>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground">
                  {profile.totalRequests} req
                </span>
              </div>
              <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(4, Math.round(profile.progressFraction * 100))}%`,
                    background: `linear-gradient(90deg, ${profile.tier.accentHex}, ${profile.tier.secondaryHex})`,
                  }}
                />
              </div>
            </div>
          </button>
        </div>
      )}

      {/* Clean Bottom Utility Bar matching Screenshots 1, 3, 4 & 7 1:1 */}
      <div className="relative z-10 flex h-10 shrink-0 items-center justify-between border-t border-sidebar-border/80 px-2.5">
        {mainView !== "chat" ? (
          <button
            type="button"
            onClick={() => setMainView("chat")}
            className="mr-2 flex h-7 flex-1 items-center gap-2 rounded-lg bg-white/[0.05] px-2.5 text-[12px] font-medium text-foreground transition-colors hover:bg-white/[0.1]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </button>
        ) : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => openSettings("general")}
              title="Settings (Ctrl+,)"
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>

            {navEntries.git && (
              <button
                type="button"
                onClick={() => setMainView("pull_requests")}
                title="Pull requests"
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
              >
                <GitBranch className="h-3.5 w-3.5" />
              </button>
            )}

            {navEntries.connections && (
              <button
                type="button"
                onClick={() => setMainView("issues")}
                title="Issues"
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
              >
                <CircleDot className="h-3.5 w-3.5" />
              </button>
            )}

            {navEntries.usage && (
              <button
                type="button"
                onClick={() => setUsagePopoverOpen(!usagePopoverOpen)}
                title="Usage (Cost, Tokens, Limits)"
                className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                  usagePopoverOpen
                    ? "bg-white/[0.08] text-foreground"
                    : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
                }`}
              >
                <BarChart2 className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setMainView("tier_list")}
              title="Tier List Studio (rank anything)"
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
            >
              <Trophy className="h-3.5 w-3.5" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setScalePopoverOpen((v) => !v)}
                title={`UI & Button Scale (${Math.round(appZoom * 100)}%)`}
                className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                  scalePopoverOpen || Math.round(appZoom * 100) !== 100
                    ? "bg-white/[0.08] text-primary"
                    : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>

              {scalePopoverOpen && (
                <div className="absolute bottom-9 left-0 z-50 w-[238px] rounded-xl border border-white/[0.12] bg-popover p-3 shadow-[0_16px_48px_rgba(0,0,0,0.72)]">
                  <div className="mb-2 flex items-center justify-between text-[11.5px]">
                    <span className="font-semibold text-foreground">UI & Buttons Scale</span>
                    <button
                      type="button"
                      onClick={() => void setAppZoom(1)}
                      title="Reset to 100% (Ctrl+0)"
                      className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-foreground hover:bg-white/[0.12]"
                    >
                      {Math.round(appZoom * 100)}%
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void setAppZoom(appZoom - 0.05)}
                      title="Scale down (Ctrl+-)"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] text-muted-foreground hover:text-foreground"
                    >
                      <ZoomOut className="h-3 w-3" />
                    </button>
                    <input
                      type="range"
                      aria-label="Sidebar interface scale slider"
                      min={75}
                      max={150}
                      step={5}
                      value={Math.round(appZoom * 100)}
                      onChange={(e) => void setAppZoom(Number(e.target.value) / 100)}
                      className="kx3-range-slider flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => void setAppZoom(appZoom + 0.05)}
                      title="Scale up (Ctrl+=)"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.04] text-muted-foreground hover:text-foreground"
                    >
                      <ZoomIn className="h-3 w-3" />
                    </button>
                  </div>
                  {settings && (
                    <div className="mt-2.5 border-t border-white/[0.07] pt-2">
                      <div className="mb-1.5 text-[10.5px] text-muted-foreground">Button size</div>
                      <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.08] bg-black/30 p-0.5 text-[11px]">
                        {(
                          [
                            { id: "compact", label: "Compact" },
                            { id: "comfortable", label: "Standard" },
                            { id: "large", label: "Large" },
                          ] as const
                        ).map((opt) => {
                          const active = (settings.appearance.buttonDensity ?? "comfortable") === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                const next = structuredClone(settings);
                                next.appearance.buttonDensity = opt.id;
                                void saveSettings(next);
                              }}
                              className={`rounded-md py-1 text-center transition-colors ${
                                active
                                  ? "bg-primary/25 font-medium text-white"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center gap-1">
          {mainView === "chat" && !hasEnabledProvider && (
            <button
              type="button"
              onClick={() => openSettings("providers")}
              title="No LLM provider ready — click to configure"
              className="flex h-7 w-7 items-center justify-center rounded-md text-amber-400 transition-colors hover:bg-white/[0.06]"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (updateInfo?.updateAvailable && updateInfo.downloaded) {
                void restartToUpdate();
              } else if (updateInfo?.updateAvailable && updateInfo.downloadUrl) {
                void downloadUpdate();
              } else {
                void checkForUpdates(false);
              }
            }}
            title={
              updateInfo?.updateAvailable
                ? updateInfo.downloaded
                  ? `Restart to update to v${updateInfo.latestVersion}`
                  : `Download KX3 Code v${updateInfo.latestVersion}`
                : "Check for updates on GitHub"
            }
            className="relative flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.05] text-foreground/85 transition-colors hover:bg-white/[0.11] hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            {updateInfo?.updateAvailable && (
              <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]" />
            )}
          </button>
        </div>
      </div>

      {/* Drag resize handle */}
      <div
        onMouseDown={startResize}
        className="absolute bottom-0 right-0 top-0 z-20 w-1 cursor-col-resize bg-transparent transition-colors hover:bg-primary/40"
      />
    </aside>
  );
}
