import { useEffect } from "react";
import { X } from "lucide-react";
import { Sidebar } from "@/components/Sidebar";
import { TitleBar } from "@/components/TitleBar";
import { ThreadView } from "@/components/ThreadView";
import { RightWorkbench } from "@/components/RightWorkbench";
import { SettingsModal } from "@/components/SettingsModal";
import { CommandPalette } from "@/components/CommandPalette";
import { IssuesView, PullRequestsView, UsageModal } from "@/components/WorkspaceViews";
import { TierListView } from "@/components/TierListView";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import { playSnapshotSound } from "@/utils/sounds";

export function App() {
  const bootstrap = useAppStore((s) => s.bootstrap);
  const handleStreamEvent = useAppStore((s) => s.handleStreamEvent);
  const refreshExtensions = useAppStore((s) => s.refreshExtensions);
  const refreshSubagents = useAppStore((s) => s.refreshSubagents);
  const upsertArtifactEvent = useAppStore((s) => s.upsertArtifactEvent);
  const setStepsForThread = useAppStore((s) => s.setStepsForThread);
  const setFocusForThread = useAppStore((s) => s.setFocusForThread);
  const pushAskUserPrompt = useAppStore((s) => s.pushAskUserPrompt);
  const removeAskUserPrompt = useAppStore((s) => s.removeAskUserPrompt);
  const upsertBackgroundTaskEvent = useAppStore((s) => s.upsertBackgroundTaskEvent);
  const openInAppBrowser = useAppStore((s) => s.openInAppBrowser);
  const refreshTierLists = useAppStore((s) => s.refreshTierLists);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);
  const setUpdateProgress = useAppStore((s) => s.setUpdateProgress);
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen);
  const createNewThread = useAppStore((s) => s.createNewThread);
  const openSettings = useAppStore((s) => s.openSettings);
  const closeSettings = useAppStore((s) => s.closeSettings);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const toggleRightPanel = useAppStore((s) => s.toggleRightPanel);
  const rightPanel = useAppStore((s) => s.rightPanel);
  const rightPanelMaximized = useAppStore((s) => s.rightPanelMaximized);
  const mainView = useAppStore((s) => s.mainView);
  const usagePopoverOpen = useAppStore((s) => s.usagePopoverOpen);
  const setUsagePopoverOpen = useAppStore((s) => s.setUsagePopoverOpen);
  const appZoom = useAppStore((s) => s.appZoom);
  const setAppZoom = useAppStore((s) => s.setAppZoom);
  const commandPaletteOpen = useAppStore((s) => s.commandPaletteOpen);
  const setCommandPaletteOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const refreshExtras = useAppStore((s) => s.refreshExtras);
  const pushToast = useAppStore((s) => s.pushToast);

  useEffect(() => {
    void bootstrap();
    let unlisten: (() => void) | undefined;
    let unlistenExt: (() => void) | undefined;
    let unlistenUpd: (() => void) | undefined;
    let unlistenSub: (() => void) | undefined;
    const agUnsubs: Array<() => void> = [];
    void tauriBridge.subagents
      .onUpdated(() => {
        void refreshSubagents();
      })
      .then((u) => {
        unlistenSub = u;
      })
      .catch(() => {});
    void tauriBridge.antigravity
      .onArtifact((art) => upsertArtifactEvent(art))
      .then((u) => agUnsubs.push(u))
      .catch(() => {});
    void tauriBridge.antigravity
      .onSteps((ev) => setStepsForThread(ev.threadId, ev.steps))
      .then((u) => agUnsubs.push(u))
      .catch(() => {});
    void tauriBridge.antigravity
      .onFocus((ev) => setFocusForThread(ev.threadId, ev.focus))
      .then((u) => agUnsubs.push(u))
      .catch(() => {});
    void tauriBridge.antigravity
      .onAskUser((prompt) => pushAskUserPrompt(prompt))
      .then((u) => agUnsubs.push(u))
      .catch(() => {});
    void tauriBridge.antigravity
      .onAskUserResolved((ev) => removeAskUserPrompt(ev.requestId))
      .then((u) => agUnsubs.push(u))
      .catch(() => {});
    void tauriBridge.antigravity
      .onTask((task) => upsertBackgroundTaskEvent(task))
      .then((u) => agUnsubs.push(u))
      .catch(() => {});
    void tauriBridge.antigravity
      .onScheduleFired((s) => pushToast("Scheduled timer fired", s.prompt, "info"))
      .then((u) => agUnsubs.push(u))
      .catch(() => {});
    void tauriBridge.antigravity
      .onBrowserOpen((ev) => openInAppBrowser(ev.url))
      .then((u) => agUnsubs.push(u))
      .catch(() => {});
    void tauriBridge.tierLists
      .onUpdated(() => {
        void refreshTierLists();
      })
      .then((u) => agUnsubs.push(u))
      .catch(() => {});
    void tauriBridge.chat
      .onStreamEvent((ev) => handleStreamEvent(ev))
      .then((u) => {
        unlisten = u;
      })
      .catch(() => {});
    void tauriBridge.extensions
      .onUpdated(() => {
        void refreshExtensions();
      })
      .then((u) => {
        unlistenExt = u;
      })
      .catch(() => {});
    void tauriBridge.updater
      .onProgress((ev) => setUpdateProgress(ev.percent))
      .then((u) => {
        unlistenUpd = u;
      })
      .catch(() => {});

    // Silent GitHub Releases check 3s after launch + every 15 minutes
    const startupTimer = window.setTimeout(() => {
      void checkForUpdates(true);
    }, 3000);
    const pollInterval = window.setInterval(() => {
      void checkForUpdates(true);
    }, 15 * 60 * 1000);

    return () => {
      window.clearTimeout(startupTimer);
      window.clearInterval(pollInterval);
      unlisten?.();
      unlistenExt?.();
      unlistenUpd?.();
      unlistenSub?.();
      agUnsubs.forEach((fn) => fn());
    };
  }, [
    bootstrap,
    handleStreamEvent,
    refreshExtensions,
    refreshSubagents,
    upsertArtifactEvent,
    setStepsForThread,
    setFocusForThread,
    pushAskUserPrompt,
    removeAskUserPrompt,
    upsertBackgroundTaskEvent,
    openInAppBrowser,
    refreshTierLists,
    pushToast,
    checkForUpdates,
    setUpdateProgress,
  ]);

  // Global keyboard shortcuts matching T3 Code
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      } else if (mod && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSidebarOpen(!sidebarOpen);
      } else if (mod && e.key.toLowerCase() === "n") {
        e.preventDefault();
        void createNewThread();
      } else if (mod && e.key === ",") {
        e.preventDefault();
        if (settingsOpen) closeSettings();
        else openSettings("general");
      } else if (mod && e.key === "`") {
        e.preventDefault();
        toggleRightPanel("terminal");
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "g") {
        e.preventDefault();
        toggleRightPanel("diff");
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        toggleRightPanel("files");
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        const label = `SnapShot ${new Date().toLocaleTimeString()}`;
        void tauriBridge.extras
          .createSnapshot(activeProjectId, activeThreadId, label)
          .then(() => {
            playSnapshotSound();
            void refreshExtras();
            pushToast("SnapShot captured", label, "success");
          })
          .catch(() => {});
      } else if (mod && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        void setAppZoom(appZoom + 0.1);
      } else if (mod && e.key === "-") {
        e.preventDefault();
        void setAppZoom(appZoom - 0.1);
      } else if (mod && e.key === "0") {
        e.preventDefault();
        void setAppZoom(1);
      } else if (e.key === "Escape" && usagePopoverOpen) {
        e.preventDefault();
        setUsagePopoverOpen(false);
      } else if (e.key === "Escape" && commandPaletteOpen) {
        e.preventDefault();
        setCommandPaletteOpen(false);
      } else if (e.key === "Escape" && settingsOpen) {
        e.preventDefault();
        closeSettings();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    sidebarOpen,
    setSidebarOpen,
    createNewThread,
    openSettings,
    closeSettings,
    settingsOpen,
    toggleRightPanel,
    appZoom,
    setAppZoom,
    usagePopoverOpen,
    setUsagePopoverOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
    activeProjectId,
    activeThreadId,
    refreshExtras,
    pushToast,
  ]);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <Sidebar />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TitleBar />
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {!(rightPanelMaximized && rightPanel !== null) && (
            mainView === "pull_requests" ? (
              <PullRequestsView />
            ) : mainView === "issues" ? (
              <IssuesView />
            ) : mainView === "tier_list" ? (
              <TierListView />
            ) : (
              <ThreadView />
            )
          )}
          <RightWorkbench />
        </div>
      </div>

      <SettingsModal />
      <UsageModal />
      <CommandPalette />

      {/* Toast stack */}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed bottom-4 right-4 z-[90] flex flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto flex w-80 items-start gap-2.5 rounded-xl border px-3.5 py-2.5 shadow-2xl backdrop-blur-md ${
                t.kind === "error"
                  ? "border-red-500/40 bg-[#1a0d0f]/95 text-red-100"
                  : t.kind === "success"
                    ? "border-emerald-500/35 bg-[#0c1611]/95 text-emerald-100"
                    : "border-border bg-popover/95 text-foreground"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] font-medium">{t.title}</div>
                {t.description && (
                  <div className="mt-0.5 break-words text-[11.5px] text-muted-foreground">
                    {t.description}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
