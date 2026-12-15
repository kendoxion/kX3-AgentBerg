import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Code2,
  FileDiff,
  FolderGit2,
  GitBranch,
  Globe,
  Layers,
  Minus,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Square,
  Terminal,
  X,
} from "lucide-react";
import { effectiveEngineMode } from "@shared/domain/engineModeSwitcher";
import { t } from "@/i18n/dict";
import { type MainViewId, useWorkstationStore, type WorkbenchTabId } from "@/store/useWorkstationStore";

export const TopBar: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const activeView = useWorkstationStore((s) => s.activeView);
  const activeChatId = useWorkstationStore((s) => s.activeChatId);
  const chats = useWorkstationStore((s) => s.chats);
  const sidebarOpen = useWorkstationStore((s) => s.sidebarOpen);
  const setSidebarOpen = useWorkstationStore((s) => s.setSidebarOpen);
  const workbenchOpen = useWorkstationStore((s) => s.workbenchOpen);
  const workbenchTab = useWorkstationStore((s) => s.workbenchTab);
  const setWorkbenchOpen = useWorkstationStore((s) => s.setWorkbenchOpen);
  const setWorkbenchTab = useWorkstationStore((s) => s.setWorkbenchTab);
  const goBack = useWorkstationStore((s) => s.goBack);
  const goForward = useWorkstationStore((s) => s.goForward);
  const navIndex = useWorkstationStore((s) => s.navIndex);
  const navHistory = useWorkstationStore((s) => s.navHistory);
  const setCommandPaletteOpen = useWorkstationStore((s) => s.setCommandPaletteOpen);
  const folders = useWorkstationStore((s) => s.folders);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const gatewayStatus = useWorkstationStore((s) => s.gatewayStatus);
  const lastUndoAction = useWorkstationStore((s) => s.lastUndoAction);
  const revisions = useWorkstationStore((s) => s.revisions);
  const runUndoAction = useWorkstationStore((s) => s.runUndoAction);
  const navigate = useWorkstationStore((s) => s.navigate);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [maximized, setMaximized] = useState(false);
  const [vpnStatus, setVpnStatus] = useState<{ connected: boolean; activeNodeName: string | null } | null>(null);

  useEffect(() => {
    void window.kx3?.window.isMaximized().then(setMaximized);
    void window.kx3?.vpn?.getStatus().then((st) => setVpnStatus({ connected: st.connected, activeNodeName: st.activeNodeName })).catch(() => undefined);
    const offVpn = window.kx3?.vpn?.onStatusChanged((st) => {
      const s = st as { connected?: boolean; activeNodeName?: string | null } | null;
      if (s) setVpnStatus({ connected: Boolean(s.connected), activeNodeName: s.activeNodeName ?? null });
    });
    return () => offVpn?.();
  }, []);

  const locale = settings?.ui.locale ?? "ru";
  const canUndo = Boolean(lastUndoAction) || revisions.some((r) => !r.rolledBack);
  const activeFolder = folders.find((f) => f.id === activeFolderId);
  const activeChat = chats.find((c) => c.id === activeChatId);
  const mode = settings ? effectiveEngineMode(settings.cloud) : "GRANDMASTER";

  // Note: Heroes intentionally REMOVED from TopBar and kept in Sidebar panel!
  const modeTabs: Array<{ id: MainViewId; label: string; icon: React.ReactNode }> = [
    { id: "chat", label: locale === "en" ? "Code" : "Код", icon: <Code2 size={12} /> },
    { id: "scheduled", label: locale === "en" ? "Tasks" : "Задачи", icon: <CalendarClock size={12} /> },
    { id: "hooks", label: locale === "en" ? "Hooks" : "Хуки", icon: <ShieldCheck size={12} /> },
  ];

  const workbenchButtons: Array<{ id: WorkbenchTabId; icon: React.ReactNode; label: string }> = [
    { id: "lineage_overview", icon: <Layers size={13} />, label: "Workspace & Lineage" },
    { id: "editor_diff", icon: <FileDiff size={13} />, label: t(locale, "workbenchDiff") },
    { id: "browser_artifacts", icon: <Globe size={13} />, label: t(locale, "workbenchBrowser") },
    { id: "terminal", icon: <Terminal size={13} />, label: t(locale, "workbenchTerminal") },
  ];

  const toggleVpnQuick = async () => {
    if (vpnStatus?.connected) {
      await window.kx3.vpn.disconnect();
      setVpnStatus({ connected: false, activeNodeName: null });
      showToast("VPN OFF");
    } else {
      const st = await window.kx3.vpn.connect(settings?.network.vpn);
      setVpnStatus({ connected: st.connected, activeNodeName: st.activeNodeName });
      if (st.connected) showToast(`VPN: ${st.activeNodeName}`);
      else {
        showToast(st.lastError ?? "Configure a VPN node in Settings -> Network");
        void navigate("settings");
      }
    }
  };

  return (
    <header
      className="kx-iridescent-bar drag-region flex h-[38px] shrink-0 select-none items-center justify-between gap-2 px-2.5"
      style={{
        background: "var(--kx-bg)",
        borderBottom: "1px solid var(--kx-hairline)",
      }}
    >
      {/* Left: Brand, Sidebar/Nav, Clean T3-Style Breadcrumb */}
      <div className="no-drag flex min-w-0 items-center gap-1">
        <button
          onClick={() => void navigate("chat", null)}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-white/[0.06]"
          title="InvokerKX3 v4"
        >
          <img src="./assets/invoker-icon.png" alt="KX3" className="h-4 w-4 rounded-sm object-contain" />
        </button>

        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
          title="Sidebar (Ctrl+B)"
        >
          <PanelLeft size={14} />
        </button>

        <button
          onClick={() => void goBack()}
          disabled={navIndex <= 0}
          className="hidden h-7 w-6 shrink-0 items-center justify-center rounded-md text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-[var(--kx-text)] disabled:opacity-30 sm:flex"
          title="Back (Alt+←)"
        >
          <ArrowLeft size={12} />
        </button>
        <button
          onClick={() => void goForward()}
          disabled={navIndex >= navHistory.length - 1}
          className="hidden h-7 w-6 shrink-0 items-center justify-center rounded-md text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-[var(--kx-text)] disabled:opacity-30 sm:flex"
          title="Forward (Alt+→)"
        >
          <ArrowRight size={12} />
        </button>

        {/* Minimal Mode Switcher (Code / Tasks / Hooks — Heroes stays cleanly in Sidebar) */}
        <div
          className="ml-1 hidden items-center gap-0.5 rounded-lg border border-[var(--kx-hairline)] p-0.5 md:flex"
          style={{ background: "var(--kx-surface-low)" }}
        >
          {modeTabs.map((tab) => {
            const active = activeView === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => void navigate(tab.id)}
                className={`flex h-5.5 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition ${
                  active
                    ? "bg-[var(--kx-surface-high)] text-[var(--kx-text)]"
                    : "text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                }`}
              >
                <span className={active ? "text-[var(--kx-primary)]" : ""}>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* T3 Code Breadcrumb: Project / Active Thread */}
        <div className="ml-2 flex min-w-0 items-center gap-1.5 text-[12px]">
          {activeFolder && (
            <button
              onClick={() => setWorkbenchTab("lineage_overview")}
              className="flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[var(--kx-text-muted)] transition hover:bg-white/[0.05] hover:text-[var(--kx-text)]"
              title={activeFolder.workspacePath ?? activeFolder.name}
            >
              <FolderGit2 size={12} className="text-[var(--kx-primary)]" />
              <span className="max-w-[140px] truncate font-medium text-[var(--kx-text)]">{activeFolder.name}</span>
              {activeFolder.gitBranch && (
                <span className="hidden items-center gap-0.5 font-mono text-[10.5px] opacity-65 xl:flex">
                  <GitBranch size={10} />
                  {activeFolder.gitBranch}
                </span>
              )}
            </button>
          )}
          {activeChat && activeView === "chat" && (
            <>
              {activeFolder && <span className="text-[var(--kx-text-muted)]/40">/</span>}
              <span className="max-w-[260px] truncate font-medium text-[var(--kx-text)]/90">{activeChat.title}</span>
            </>
          )}
        </div>
      </div>

      {/* Right: Search, Undo, VPN Pill, Engine Status, Compact Workbench Toggles, Window Controls */}
      <div className="no-drag flex shrink-0 items-center gap-1">
        <button
          onClick={() => setCommandPaletteOpen(true)}
          className="flex h-6 shrink-0 items-center gap-1.5 rounded-md border border-[var(--kx-hairline)] bg-white/[0.02] px-2 text-[11px] text-[var(--kx-text-muted)] transition hover:bg-white/[0.05] hover:text-[var(--kx-text)]"
          title="Command Palette (Ctrl+K)"
        >
          <Search size={12} />
          <span className="hidden xl:inline">Ctrl+K</span>
        </button>

        {canUndo && (
          <button
            onClick={() => void runUndoAction()}
            className="flex h-6 items-center gap-1 rounded-md border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/40 px-2 text-[11px] font-medium text-[var(--kx-primary)] transition hover:bg-[var(--kx-primary-container)]/70"
            title="Undo (Ctrl+Z)"
          >
            <RotateCcw size={11} />
          </button>
        )}

        {/* 1-Click Standalone Fast kx3 CLI Window */}
        <button
          onClick={() =>
            void window.kx3.pty.openStandaloneCli(activeFolder?.workspacePath ?? ".").then((res) => {
              showToast(res.ok ? "Открыто окно kx3 CLI (Fast Mode)" : res.error ?? "Не удалось открыть CLI");
            })
          }
          className="kx-iridescent-pill flex h-6 items-center gap-1 rounded-full border px-2 text-[10.5px] font-semibold text-white transition hover:brightness-110"
          title={locale === "en" ? "Open Standalone Fast kx3 CLI Window" : "Открыть быстрое отдельное окно kx3 CLI"}
        >
          <Terminal size={11} className="text-rose-400" />
          <span className="hidden lg:inline">CLI</span>
        </button>

        {/* Quick Built-in VPN Status Pill */}
        <button
          onClick={() => void toggleVpnQuick()}
          className={`flex h-6 items-center gap-1.5 rounded-full border px-2 text-[10.5px] font-medium transition ${
            vpnStatus?.connected
              ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300"
              : "border-[var(--kx-hairline)] bg-white/[0.02] text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
          }`}
          title={vpnStatus?.connected ? `VPN active: ${vpnStatus.activeNodeName}` : "Toggle Built-in VPN"}
        >
          <Shield size={11} />
          <span className="hidden lg:inline">{vpnStatus?.connected ? vpnStatus.activeNodeName?.slice(0, 14) || "VPN" : "VPN"}</span>
        </button>

        {settings?.ui.showBackendStatus && (
          <button
            onClick={() => void navigate("settings")}
            className="flex h-6 items-center gap-1.5 rounded-full border border-[var(--kx-hairline)] bg-white/[0.02] px-2 text-[10.5px] font-medium transition hover:bg-white/[0.06]"
            title="Engine mode & Gateway"
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                background:
                  mode === "GRANDMASTER"
                    ? "var(--kx-primary)"
                    : gatewayStatus?.online
                      ? "#34D399"
                      : "#F87171",
              }}
            />
            <span>{mode === "GOD_MODE" ? "God" : mode === "HYBRID" ? "Hybrid" : "BYOK"}</span>
          </button>
        )}

        {/* Workbench Inspector Toggles */}
        <div className="mx-0.5 hidden items-center gap-0.5 rounded-md border border-[var(--kx-hairline)] bg-white/[0.02] p-0.5 md:flex">
          {workbenchButtons.map((b) => {
            const active = workbenchOpen && workbenchTab === b.id;
            return (
              <button
                key={b.id}
                onClick={() => (active ? setWorkbenchOpen(false) : setWorkbenchTab(b.id))}
                className={`flex h-5.5 items-center gap-1 rounded px-1.5 text-[11px] transition ${
                  active
                    ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                    : "text-[var(--kx-text-muted)] hover:bg-white/[0.05] hover:text-[var(--kx-text)]"
                }`}
                title={b.label}
              >
                {b.icon}
              </button>
            );
          })}
        </div>

        <button
          onClick={() => setWorkbenchOpen(!workbenchOpen)}
          className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-[var(--kx-text)] md:hidden"
          title="Inspector (Ctrl+\)"
        >
          <PanelRight size={14} />
        </button>

        <div className="ml-0.5 flex items-center">
          <button
            onClick={() => void window.kx3.window.minimize()}
            className="flex h-7 w-8 items-center justify-center rounded text-[var(--kx-text-muted)] hover:bg-white/[0.08] hover:text-[var(--kx-text)]"
          >
            <Minus size={12} />
          </button>
          <button
            onClick={() => void window.kx3.window.toggleMaximize().then(setMaximized)}
            className="flex h-7 w-8 items-center justify-center rounded text-[var(--kx-text-muted)] hover:bg-white/[0.08] hover:text-[var(--kx-text)]"
            title={maximized ? "Restore" : "Maximize"}
          >
            <Square size={10} />
          </button>
          <button
            onClick={() => void window.kx3.window.close()}
            className="flex h-7 w-8 items-center justify-center rounded text-[var(--kx-text-muted)] hover:bg-red-500/80 hover:text-white"
          >
            <X size={13} />
          </button>
        </div>
      </div>
    </header>
  );
};
