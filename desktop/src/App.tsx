import React, { useEffect } from "react";
import { RotateCcw } from "lucide-react";
import { resolvePalette } from "@shared/domain/themes";
import type { UiFontPreset } from "@shared/types/settings";
import { ChatView } from "./components/chat/ChatView";
import { SideChatDrawer } from "./components/chat/SideChatDrawer";
const HeroesView = React.lazy(() => import("./components/heroes/HeroesView").then((m) => ({ default: m.HeroesView })));
import { CommandPalette, QuickSummonOverlay } from "./components/layout/CommandPalette";
import { ShortcutsModal, UsageModal } from "./components/layout/ShortcutsAndUsageModals";
import { Sidebar } from "./components/layout/Sidebar";
import { TopBar } from "./components/layout/TopBar";
import { GlobalSetupWizard } from "./components/onboarding/GlobalSetupWizard";
import { DotaProfileModal } from "./components/views/DotaProfileModal";
const FilesView = React.lazy(() => import("./components/views/FilesView").then((m) => ({ default: m.FilesView })));
const LocalModelsView = React.lazy(() => import("./components/views/LocalModelsView").then((m) => ({ default: m.LocalModelsView })));
const MultitoolHubView = React.lazy(() => import("./components/views/MultitoolHubView").then((m) => ({ default: m.MultitoolHubView })));
const TelegramBridgeView = React.lazy(() => import("./components/views/TelegramBridgeView").then((m) => ({ default: m.TelegramBridgeView })));
const ServersView = React.lazy(() => import("./components/views/ServersView").then((m) => ({ default: m.ServersView })));
const HooksView = React.lazy(() => import("./components/views/HooksView").then((m) => ({ default: m.HooksView })));
const MemoryRemindersView = React.lazy(() => import("./components/views/MemoryRemindersView").then((m) => ({ default: m.MemoryRemindersView })));
const ScheduledTasksView = React.lazy(() => import("./components/views/ScheduledTasksView").then((m) => ({ default: m.ScheduledTasksView })));
const SettingsView = React.lazy(() => import("./components/views/SettingsView").then((m) => ({ default: m.SettingsView })));
const SkillsMcpView = React.lazy(() => import("./components/views/SkillsMcpView").then((m) => ({ default: m.SkillsMcpView })));
const RightWorkbench = React.lazy(() => import("./components/workbench/RightWorkbench").then((m) => ({ default: m.RightWorkbench })));
import { useWorkstationStore } from "./store/useWorkstationStore";
import { RobloxStudioPopup } from "./components/layout/RobloxStudioPopup";

export const FONT_STACKS: Record<UiFontPreset, string> = {
  onest: '"Onest", "Golos Text", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  golos: '"Golos Text", "Onest", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  manrope: '"Manrope", "Onest", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  plex: '"IBM Plex Sans", "Onest", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  exo2: '"Exo 2", "Onest", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  custom: '"Onest", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
};

export function resolveUiFontStack(preset: UiFontPreset | undefined, customName?: string): string {
  if (preset === "custom" && customName?.trim()) {
    const safe = customName.replace(/["\\]/g, "");
    return `"${safe}", "Onest", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  }
  return FONT_STACKS[preset ?? "onest"] ?? FONT_STACKS.onest;
}

export const App: React.FC = () => {
  const ready = useWorkstationStore((s) => s.ready);
  const settings = useWorkstationStore((s) => s.settings);
  const activeView = useWorkstationStore((s) => s.activeView);
  const sidebarOpen = useWorkstationStore((s) => s.sidebarOpen);
  const toast = useWorkstationStore((s) => s.toast);
  const lastUndoAction = useWorkstationStore((s) => s.lastUndoAction);
  const runUndoAction = useWorkstationStore((s) => s.runUndoAction);
  const pendingDeepLink = useWorkstationStore((s) => s.pendingDeepLink);
  const setPendingDeepLink = useWorkstationStore((s) => s.setPendingDeepLink);
  const showToast = useWorkstationStore((s) => s.showToast);

  // Bootstrap + Electron IPC listeners
  useEffect(() => {
    const store = useWorkstationStore.getState();
    void store.bootstrap();

    const offs = [
      window.kx3.chats.onStreamUpdate((u) => useWorkstationStore.getState()._onStreamUpdate(u)),
      window.kx3.chats.onChatChanged((id) => void useWorkstationStore.getState()._onChatChanged(id)),
      window.kx3.chats.onApprovalRequest((req) => useWorkstationStore.getState()._onApproval(req)),
      window.kx3.chats.onAskUser((req) => useWorkstationStore.getState()._onAskUser(req)),
      window.kx3.chats.onArtifact(({ artifact }) => useWorkstationStore.getState()._onArtifact(artifact)),
      window.kx3.chats.onSubagentUpdate((run) => useWorkstationStore.getState()._onSubagent(run)),
      window.kx3.chats.onGoalUpdate(({ chatId, goal }) => useWorkstationStore.getState()._onGoalUpdate(chatId, goal)),
      window.kx3.chats.onQueueUpdate(({ chatId, items }) => useWorkstationStore.getState()._onQueueUpdate(chatId, items)),
      window.kx3.mcp.onStatesChanged((states) => useWorkstationStore.setState({ mcpStates: states })),
      window.kx3.window.onQuickSummon(() => useWorkstationStore.getState().setQuickSummonOpen(true)),
      window.kx3.window.onDeepLink((url) => useWorkstationStore.getState().setPendingDeepLink(url)),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  // Apply BrandColors theme tokens + Aether Obsidian Glass attributes
  useEffect(() => {
    if (!settings) return;
    const amoled = Boolean(settings.ui.trueAmoledOverride && settings.ui.darkTheme);
    const pal = resolvePalette(settings.ui.themePreset, settings.ui.darkTheme, amoled);
    const docEl = document.documentElement;
    const root = docEl.style;
    docEl.dataset.kxGlass = (settings.ui.glassMode ?? "LIQUID").toLowerCase();
    docEl.dataset.kxAmoled = amoled ? "true" : "false";
    docEl.dataset.kxProgress = (settings.ui.progressBarStyle ?? "WAVY").toLowerCase();
    root.setProperty("--kx-bg", pal.bg);
    root.setProperty("--kx-sidebar", pal.sidebar);
    root.setProperty("--kx-canvas", pal.canvas);
    root.setProperty("--kx-surface", pal.surface);
    root.setProperty("--kx-surface-low", pal.surfaceLow);
    root.setProperty("--kx-surface-high", pal.surfaceHigh);
    root.setProperty("--kx-surface-highest", pal.surfaceHighest);
    root.setProperty("--kx-primary", pal.primary);
    root.setProperty("--kx-on-primary", pal.onPrimary);
    root.setProperty("--kx-primary-container", pal.primaryContainer);
    root.setProperty("--kx-secondary", pal.secondary);
    root.setProperty("--kx-tertiary", pal.tertiary);
    root.setProperty("--kx-text", pal.text);
    root.setProperty("--kx-text-muted", pal.textMuted);
    root.setProperty("--kx-outline", pal.outline);
    root.setProperty("--kx-hairline", pal.hairline);
    root.setProperty("--kx-error", pal.error);
    root.setProperty("--font-sans", resolveUiFontStack(settings.ui.fontFamily, settings.ui.customUiFontName));
    const codeFont = (settings.ui.codeFontFamily ?? "JetBrains Mono").replace(/["\\]/g, "");
    root.setProperty("--font-mono", `"${codeFont}", "JetBrains Mono", Consolas, monospace`);
    root.setProperty("--kx-prose-size", `${Math.max(12, Math.min(18, settings.ui.uiFontSizePx ?? 14))}px`);
    root.setProperty("--kx-prose-lh", String(Math.max(1.35, Math.min(1.9, settings.ui.lineHeight ?? 1.62))));
    window.kx3?.window.setZoomFactor(settings.ui.uiScale ?? 1.0);

    // Register user-imported custom fonts dynamically via FontFace API
    for (const cf of settings.ui.customFonts ?? []) {
      if (!cf.dataUrl || typeof FontFace === "undefined") continue;
      const alreadyLoaded = Array.from(document.fonts).some((f) => f.family.replace(/^"|"$/g, "") === cf.name);
      if (!alreadyLoaded) {
        const ff = new FontFace(cf.name, `url(${cf.dataUrl})`);
        void ff.load().then((loaded) => document.fonts.add(loaded)).catch(() => undefined);
      }
    }
  }, [
    settings?.ui.themePreset,
    settings?.ui.darkTheme,
    settings?.ui.trueAmoledOverride,
    settings?.ui.glassMode,
    settings?.ui.progressBarStyle,
    settings?.ui.fontFamily,
    settings?.ui.customUiFontName,
    settings?.ui.codeFontFamily,
    settings?.ui.customFonts,
    settings?.ui.uiFontSizePx,
    settings?.ui.lineHeight,
    settings?.ui.uiScale,
  ]);

  // Keyboard-first shortcuts (Zoom, Undo, Cancel, Navigation)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useWorkstationStore.getState();
      const target = e.target as HTMLElement | null;
      const inEditable = Boolean(
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable),
      );
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        s.setCommandPaletteOpen(!s.commandPaletteOpen);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        s.setSidebarOpen(!s.sidebarOpen);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        void s.startNewChat();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "\\" || e.key.toLowerCase() === "j")) {
        e.preventDefault();
        s.setWorkbenchOpen(!s.workbenchOpen);
      } else if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        void s.navigate("settings");
      } else if ((e.ctrlKey || e.metaKey) && (e.key === ";" || e.code === "Semicolon")) {
        e.preventDefault();
        s.setSideChatOpen(!s.sideChatOpen);
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "/" || e.code === "Slash")) {
        e.preventDefault();
        s.setShortcutsModalOpen(!s.shortcutsModalOpen);
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        const cur = s.settings?.ui.uiScale ?? 1;
        void s.setUiScale(Math.min(1.5, Math.round((cur + 0.1) * 100) / 100));
      } else if ((e.ctrlKey || e.metaKey) && e.key === "-") {
        e.preventDefault();
        const cur = s.settings?.ui.uiScale ?? 1;
        void s.setUiScale(Math.max(0.75, Math.round((cur - 0.1) * 100) / 100));
      } else if ((e.ctrlKey || e.metaKey) && e.key === "0") {
        e.preventDefault();
        void s.setUiScale(1.0);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && s.activeView === "chat") {
        e.preventDefault();
        s.setFindInChatOpen(!s.findInChatOpen);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey && !inEditable) {
        if (s.lastUndoAction || s.revisions.some((r) => !r.rolledBack)) {
          e.preventDefault();
          void s.runUndoAction();
        }
      } else if (e.key === "Escape") {
        if (s.shortcutsModalOpen) {
          e.preventDefault();
          s.setShortcutsModalOpen(false);
        } else if (s.usageModalOpen) {
          e.preventDefault();
          s.setUsageModalOpen(false);
        } else if (s.sideChatOpen && !inEditable) {
          e.preventDefault();
          s.setSideChatOpen(false);
        } else if (!inEditable && s.activeChatId && s.streamingDrafts[s.activeChatId]) {
          e.preventDefault();
          void s.cancelActiveAction();
        }
      } else if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        void s.goBack();
      } else if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        void s.goForward();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const confirmDeepLink = async () => {
    if (!pendingDeepLink) return;
    const res = await window.kx3.settings.applySetupDeepLink(pendingDeepLink);
    setPendingDeepLink(null);
    if (res.ok && res.settings) {
      useWorkstationStore.setState({ settings: res.settings });
      void useWorkstationStore.getState().refreshGatewayStatus();
      showToast(`Signed kx3://setup applied (${res.mode})`);
    } else {
      showToast(`Setup link rejected: ${res.error}`);
    }
  };

  if (!ready) {
    return (
      <div
        className="flex h-full w-full items-center justify-center font-mono text-xs"
        style={{ background: "var(--kx-canvas)", color: "var(--kx-text-muted)" }}
      >
        Запуск InvokerKX3 Studio…
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden" style={{ background: "var(--kx-bg)", color: "var(--kx-text)" }}>
      <TopBar />

      {/* Full-bleed non-centered 3-pane desktop layout */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {sidebarOpen && <Sidebar />}

        <main className="flex min-w-0 flex-1 overflow-hidden">
          <React.Suspense fallback={<div className="flex-1" />}>
          {activeView === "chat" && <ChatView />}
          {activeView === "local_ai" && <LocalModelsView />}
          {activeView === "multitool" && <MultitoolHubView />}
          {activeView === "telegram" && <TelegramBridgeView />}
          {activeView === "scheduled" && <ScheduledTasksView />}
          {activeView === "hooks" && <HooksView />}
          {activeView === "heroes" && (
          <React.Suspense fallback={<div className="flex flex-1 items-center justify-center font-mono text-xs opacity-60">Loading Heroes…</div>}>
            <HeroesView />
          </React.Suspense>
        )}
          {activeView === "servers" && <ServersView />}
          {activeView === "files" && <FilesView />}
          {activeView === "skills_mcp" && <SkillsMcpView />}
          {activeView === "memory" && <MemoryRemindersView />}
          {activeView === "settings" && <SettingsView />}
          </React.Suspense>
        </main>

        <React.Suspense fallback={null}><RightWorkbench /></React.Suspense>
      </div>

      {/* Overlays & Modals */}
      <SideChatDrawer />
      <ShortcutsModal />
      <UsageModal />
      <CommandPalette />
      <QuickSummonOverlay />
      <DotaProfileModal />
      <GlobalSetupWizard />

      {/* Signed kx3://setup Deep Link Confirmation Dialog */}
      {pendingDeepLink && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-[480px] rounded-xl border border-[var(--kx-primary)]/45 p-5 shadow-2xl" style={{ background: "var(--kx-surface)" }}>
            <h3 className="font-tactical text-sm tracking-wide text-[var(--kx-primary)]">SIGNED KX3://SETUP LINK DETECTED</h3>
            <p className="mt-2 text-xs text-[var(--kx-text-muted)]">
              Constant-time HMAC-SHA256 verification will validate the gateway URL & access key and encrypt credentials via Windows DPAPI.
            </p>
            <div className="mt-2 break-all rounded-lg bg-black/40 p-2 font-mono text-[10.5px] text-[var(--kx-text-muted)]">
              {pendingDeepLink.slice(0, 140)}…
            </div>
            <div className="mt-4 flex justify-end gap-2 text-xs">
              <button onClick={() => setPendingDeepLink(null)} className="rounded-lg px-3 py-1.5 text-[var(--kx-text-muted)] hover:bg-white/10">
                Cancel
              </button>
              <button
                onClick={() => void confirmDeepLink()}
                className="rounded-lg px-4 py-1.5 font-semibold"
                style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
              >
                Verify & Connect
              </button>
            </div>
          </div>
        </div>
      )}

      <RobloxStudioPopup />

      {/* Action Toast with optional 1-click Undo button */}
      {toast && (
        <div
          className="fixed bottom-4 right-5 z-50 flex items-center gap-3 rounded-xl border border-[var(--kx-primary)]/40 px-3.5 py-2 text-xs font-medium text-[var(--kx-text)] shadow-2xl"
          style={{ background: "var(--kx-surface-high)" }}
        >
          <span>{toast}</span>
          {lastUndoAction && (
            <button
              onClick={() => void runUndoAction()}
              className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-semibold transition hover:brightness-110"
              style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
            >
              <RotateCcw size={11} />
              <span>Отменить</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
