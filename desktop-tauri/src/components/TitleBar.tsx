import { useEffect, useState } from "react";
import {
  Activity,
  Bot,
  ChevronDown,
  Command as CommandIcon,
  Copy,
  Download,
  FileText,
  Folder,
  FolderOpen,
  GitCompare,
  GitPullRequest,
  Globe,
  Loader2,
  Minus,
  PanelLeft,
  Play,
  Plus,
  RotateCw,
  Server,
  Smartphone,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Trophy,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";

export function TitleBar() {
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen);
  const settings = useAppStore((s) => s.settings);
  const saveSettings = useAppStore((s) => s.saveSettings);
  const threads = useAppStore((s) => s.threads);
  const projects = useAppStore((s) => s.projects);
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const rightPanel = useAppStore((s) => s.rightPanel);
  const toggleRightPanel = useAppStore((s) => s.toggleRightPanel);
  const setRightPanel = useAppStore((s) => s.setRightPanel);
  const updateThread = useAppStore((s) => s.updateThread);
  const pickAndAddProject = useAppStore((s) => s.pickAndAddProject);
  const gitSummary = useAppStore((s) => s.gitSummary);
  const updateInfo = useAppStore((s) => s.updateInfo);
  const updateDownloading = useAppStore((s) => s.updateDownloading);
  const updateProgress = useAppStore((s) => s.updateProgress);
  const downloadUpdate = useAppStore((s) => s.downloadUpdate);
  const restartToUpdate = useAppStore((s) => s.restartToUpdate);
  const mainView = useAppStore((s) => s.mainView);
  const setMainView = useAppStore((s) => s.setMainView);
  const appZoom = useAppStore((s) => s.appZoom);
  const setAppZoom = useAppStore((s) => s.setAppZoom);
  const setCommandPaletteOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const openSettings = useAppStore((s) => s.openSettings);
  const pushToast = useAppStore((s) => s.pushToast);

  const [maximized, setMaximized] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [addingScript, setAddingScript] = useState(false);
  const [scriptName, setScriptName] = useState("");
  const [scriptCmd, setScriptCmd] = useState("");

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? null;
  const activeProject = projects.find((p) => p.id === (activeThread?.projectId ?? activeProjectId)) ?? null;
  const hostName = settings?.devices.deviceName || "LOCAL-HOST";
  const projectScripts = (settings?.projectScripts ?? []).filter(
    (s) => !s.projectId || s.projectId === activeProject?.id,
  );

  useEffect(() => {
    void tauriBridge.window.isMaximized().then(setMaximized).catch(() => {});
  }, []);

  const commitTitle = () => {
    setEditingTitle(false);
    const trimmed = draftTitle.trim();
    if (activeThread && trimmed && trimmed !== activeThread.title) {
      void updateThread(activeThread.id, { title: trimmed });
    }
  };

  const handleOpenInExplorer = async () => {
    setQuickMenuOpen(false);
    const target = activeProject?.path ?? ".";
    try {
      await tauriBridge.extras.openInExplorer(target);
    } catch (e) {
      pushToast("Open Explorer failed", String(e), "error");
    }
  };

  const handleSaveScript = async () => {
    if (!settings || !scriptName.trim() || !scriptCmd.trim()) return;
    const next = structuredClone(settings);
    next.projectScripts = [
      ...(next.projectScripts ?? []),
      {
        id: `scr-${Date.now()}`,
        projectId: activeProject?.id ?? null,
        name: scriptName.trim(),
        command: scriptCmd.trim(),
      },
    ];
    await saveSettings(next);
    setScriptName("");
    setScriptCmd("");
    setAddingScript(false);
    pushToast("Project script added", scriptName.trim(), "success");
  };

  const handleDeleteScript = async (id: string) => {
    if (!settings) return;
    const next = structuredClone(settings);
    next.projectScripts = (next.projectScripts ?? []).filter((s) => s.id !== id);
    await saveSettings(next);
  };

  const handleRunScript = async (command: string) => {
    setQuickMenuOpen(false);
    setRightPanel("terminal");
    try {
      const spawned = await tauriBridge.pty.spawn({
        cwd: activeProject?.path ?? null,
        shell: settings?.threads.defaultShell ?? "pwsh",
        cols: 100,
        rows: 26,
      });
      await tauriBridge.pty.write(spawned.sessionId, `${command}\r`);
      pushToast("Script started", command, "info");
    } catch (e) {
      pushToast("Script run failed", String(e), "error");
    }
  };

  return (
    <header
      data-chat-header=""
      data-tauri-drag-region=""
      className="relative flex h-[38px] shrink-0 select-none items-center justify-between border-b border-border/80 bg-background px-3 text-[12.5px]"
    >
      {/* Left breadcrumb matching Screenshot 4 */}
      <div className="flex min-w-0 items-center gap-2">
        {!sidebarOpen && (
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            title="Show sidebar (Ctrl+B)"
            className="no-drag flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>
        )}

        {mainView === "pull_requests" ? (
          <span className="font-medium text-foreground">Pull requests</span>
        ) : mainView === "issues" ? (
          <span className="font-medium text-foreground">Issues</span>
        ) : mainView === "tier_list" ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <Trophy className="h-3.5 w-3.5 text-primary" />
            <span>Tier List Studio</span>
          </span>
        ) : (
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-[18px] items-center justify-center rounded bg-emerald-500/15 px-1 font-mono text-[9.5px] font-bold tracking-tight text-emerald-400">
              KX3
            </span>
            <span className="max-w-[260px] truncate text-foreground/90">
              {activeProject?.name ?? "agentkx3-workspace"}
            </span>
            {gitSummary?.isRepo && gitSummary.branch && (
              <span className="hidden rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground md:inline-block">
                {gitSummary.branch}
              </span>
            )}
            <span className="text-muted-foreground/50">/</span>
            {editingTitle && activeThread ? (
              <input
                autoFocus
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitTitle();
                  if (e.key === "Escape") setEditingTitle(false);
                }}
                className="no-drag h-6 w-48 rounded border border-primary/60 bg-card px-1.5 text-[12.5px] text-foreground outline-none"
              />
            ) : (
              <button
                type="button"
                onDoubleClick={() => {
                  if (!activeThread) return;
                  setDraftTitle(activeThread.title);
                  setEditingTitle(true);
                }}
                title="Double-click to rename thread"
                className="no-drag max-w-[260px] truncate rounded px-1 py-0.5 font-medium text-foreground transition-colors hover:bg-white/[0.05]"
              >
                {activeThread?.title ?? "New thread"}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Right workbench icons + Restart to update button + Windows frameless controls */}
      <div className="no-drag flex items-center gap-1">
        {updateInfo?.updateAvailable && (
          updateDownloading ? (
            <div
              title={`Downloading KX3 Code v${updateInfo.latestVersion} from GitHub Releases`}
              className="mr-1.5 inline-flex h-[26px] items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.06] px-2.5 text-[11.5px] font-medium text-foreground/85"
            >
              <Loader2 className="h-3 w-3 animate-spin text-primary" />
              <span className="tabular-nums">
                Updating v{updateInfo.latestVersion}
                {updateProgress != null ? ` · ${updateProgress}%` : "…"}
              </span>
            </div>
          ) : updateInfo.downloaded ? (
            <button
              type="button"
              onClick={() => void restartToUpdate()}
              title={`Restart KX3 Code to apply v${updateInfo.latestVersion}`}
              className="mr-1.5 inline-flex h-[26px] items-center gap-1.5 rounded-lg border border-primary/55 bg-primary/20 px-2.5 text-[11.5px] font-medium text-white shadow-[0_0_16px_rgba(184,22,91,0.25)] transition-colors hover:bg-primary/35"
            >
              <RotateCw className="h-3 w-3" />
              <span>Restart to update</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (updateInfo.downloadUrl) {
                  void downloadUpdate();
                } else {
                  void tauriBridge.extras.openUrl(updateInfo.releaseUrl);
                }
              }}
              title={
                updateInfo.downloadUrl
                  ? `Download KX3 Code v${updateInfo.latestVersion} from GitHub`
                  : `v${updateInfo.latestVersion} published on GitHub (open release)`
              }
              className="mr-1.5 inline-flex h-[26px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 text-[11.5px] font-medium text-emerald-200 transition-colors hover:bg-emerald-500/25"
            >
              <Download className="h-3 w-3" />
              <span>
                {updateInfo.downloadUrl ? `Update v${updateInfo.latestVersion}` : `v${updateInfo.latestVersion} on GitHub`}
              </span>
            </button>
          )
        )}

        {/* App Zoom indicator when zoomed (click to reset to 100%) */}
        {Math.round(appZoom * 100) !== 100 && (
          <button
            type="button"
            onClick={() => void setAppZoom(1)}
            title="Reset interface zoom to 100% (Ctrl+0)"
            className="mr-1 rounded-md border border-white/[0.1] bg-white/[0.05] px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums text-foreground/90 hover:bg-white/[0.1]"
          >
            {Math.round(appZoom * 100)}%
          </button>
        )}

        {/* Exact 3-icon workbench cluster matching T3 Code Screenshot 1 */}
        <button
          type="button"
          onClick={() => setQuickMenuOpen((v) => !v)}
          title="Thread details & workspace actions (Explorer, Scripts, Preview, GitHub, Ctrl+K)"
          className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
            quickMenuOpen
              ? "bg-white/[0.12] text-foreground"
              : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
          }`}
        >
          <FileText className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => toggleRightPanel("terminal")}
          title="Integrated terminal (Ctrl+`)"
          className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
            rightPanel === "terminal"
              ? "bg-white/[0.12] text-foreground"
              : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
          }`}
        >
          <Terminal className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => toggleRightPanel("diff")}
          title="Source control & diffs (Ctrl+Shift+G)"
          className={`relative flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
            rightPanel === "diff"
              ? "bg-white/[0.12] text-foreground"
              : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
          }`}
        >
          <GitCompare className="h-3.5 w-3.5" />
          {gitSummary && gitSummary.files.length > 0 && (
            <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary" />
          )}
        </button>

        <div className="mx-1.5 h-3.5 w-px bg-border" />

        <button
          type="button"
          onClick={() => void tauriBridge.window.minimize()}
          aria-label="Minimize"
          className="flex h-7 w-8 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void tauriBridge.window.toggleMaximize().then(setMaximized)}
          aria-label={maximized ? "Restore" : "Maximize"}
          className="flex h-7 w-8 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"
        >
          {maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
        </button>
        <button
          type="button"
          onClick={() => void tauriBridge.window.close()}
          aria-label="Close"
          className="flex h-7 w-8 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-red-500/80 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Top-Right Floating Workspace Card matching Screenshot 4 1:1 */}
      {quickMenuOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="no-drag absolute right-3 top-10 z-50 w-[264px] rounded-xl border border-white/[0.1] bg-popover p-2 shadow-[0_16px_48px_rgba(0,0,0,0.65)]"
        >
          <div className="flex items-center justify-between rounded-lg px-2.5 py-2 text-[12px]">
            <div className="flex items-center gap-2 font-mono text-foreground/90">
              <Server className="h-3.5 w-3.5 text-muted-foreground" />
              <span>{hostName}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                void pickAndAddProject();
              }}
              title="Switch workspace folder"
              className="rounded p-1 text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
            >
              <Folder className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleOpenInExplorer()}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] text-foreground/90 transition-colors hover:bg-white/[0.06]"
          >
            <span className="flex items-center gap-2">
              <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
              <span>Open in File Explorer</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </button>

          <div className="my-1 border-t border-white/[0.07] pt-1">
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                setCommandPaletteOpen(true);
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-foreground/85 transition-colors hover:bg-white/[0.06]"
            >
              <span className="flex items-center gap-2">
                <CommandIcon className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Command Palette</span>
              </span>
              <kbd className="rounded border border-white/[0.1] px-1 font-mono text-[10px] text-muted-foreground">
                Ctrl+K
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                toggleRightPanel("files");
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-foreground/85 transition-colors hover:bg-white/[0.06]"
            >
              <FileText className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Browse Files Panel</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                toggleRightPanel("preview");
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-foreground/85 transition-colors hover:bg-white/[0.06]"
            >
              <Globe className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Live Browser & Sandbox Preview</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                toggleRightPanel("github");
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-foreground/85 transition-colors hover:bg-white/[0.06]"
            >
              <GitPullRequest className="h-3.5 w-3.5 text-muted-foreground" />
              <span>GitHub PRs & Issues</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                toggleRightPanel("subagents");
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-foreground/85 transition-colors hover:bg-white/[0.06]"
            >
              <Bot className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Subagents Lineage</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                toggleRightPanel("artifacts");
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-foreground/85 transition-colors hover:bg-white/[0.06]"
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span>Artifacts & Plans</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                toggleRightPanel("tasks");
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-foreground/85 transition-colors hover:bg-white/[0.06]"
            >
              <Activity className="h-3.5 w-3.5 text-sky-400" />
              <span>Background Tasks</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                setMainView("tier_list");
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-foreground/85 transition-colors hover:bg-white/[0.06]"
            >
              <Trophy className="h-3.5 w-3.5 text-amber-400" />
              <span>Tier List Studio</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                openSettings("devices");
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-foreground/85 transition-colors hover:bg-white/[0.06]"
            >
              <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
              <span>Mobile Remote (QR & PIN)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                openSettings("appearance");
              }}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
            >
              <span>Customize thread details…</span>
              <span className="font-mono text-[10px]">
                {(settings?.appearance.threadDetailsItems?.length ?? 11)}/16
              </span>
            </button>
            <div className="mt-1 space-y-1.5 rounded-lg border border-white/[0.07] bg-black/25 px-2.5 py-2 text-[11.5px]">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Scale & Buttons</span>
                <button
                  type="button"
                  onClick={() => void setAppZoom(1)}
                  title="Reset zoom (Ctrl+0)"
                  className="rounded px-1 font-mono text-[11px] font-semibold tabular-nums text-foreground hover:bg-white/[0.08]"
                >
                  {Math.round(appZoom * 100)}%
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void setAppZoom(appZoom - 0.05)}
                  title="Zoom out (Ctrl+-)"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-white/[0.1] hover:text-foreground"
                >
                  <ZoomOut className="h-3 w-3" />
                </button>
                <input
                  type="range"
                  aria-label="Quick interface zoom slider"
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
                  title="Zoom in (Ctrl+=)"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-white/[0.1] hover:text-foreground"
                >
                  <ZoomIn className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>

          {projectScripts.length > 0 && (
            <div className="my-1 border-t border-white/[0.07] pt-1">
              {projectScripts.map((sc) => (
                <div
                  key={sc.id}
                  className="flex items-center justify-between rounded-lg px-2 py-1.5 text-[12px] hover:bg-white/[0.05]"
                >
                  <button
                    type="button"
                    onClick={() => void handleRunScript(sc.command)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left text-foreground/90"
                  >
                    <Play className="h-3 w-3 shrink-0 text-emerald-400" />
                    <span className="truncate">{sc.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteScript(sc.id)}
                    className="rounded p-1 text-muted-foreground hover:text-red-400"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {addingScript ? (
            <div className="mt-1 space-y-1.5 border-t border-white/[0.07] p-2">
              <input
                autoFocus
                value={scriptName}
                onChange={(e) => setScriptName(e.target.value)}
                placeholder="Script name (e.g. Build)"
                className="h-7 w-full rounded-md border border-white/[0.12] bg-black/30 px-2 text-[12px] text-foreground outline-none"
              />
              <input
                value={scriptCmd}
                onChange={(e) => setScriptCmd(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void handleSaveScript()}
                placeholder="Command (e.g. npm run build)"
                className="h-7 w-full rounded-md border border-white/[0.12] bg-black/30 px-2 font-mono text-[11.5px] text-foreground outline-none"
              />
              <div className="flex justify-end gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setAddingScript(false)}
                  className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveScript()}
                  className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-white"
                >
                  Save
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddingScript(true)}
              className="mt-0.5 flex w-full items-center gap-2 rounded-lg border-t border-white/[0.07] px-2.5 py-2 text-left text-[12.5px] text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add project script</span>
            </button>
          )}
        </div>
      )}
    </header>
  );
}
