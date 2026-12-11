import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Code2,
  Eye,
  FileDiff,
  FolderGit2,
  FolderTree,
  Gauge,
  GitBranch,
  Globe,
  Keyboard,
  MessageSquareDashed,
  Minus,
  PanelLeft,
  PanelRight,
  Plus,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Square,
  Swords,
  Terminal,
  X,
} from "lucide-react";
import type { ViewDensityMode } from "@shared/types/claudeCode";
import { effectiveEngineMode } from "@shared/domain/engineModeSwitcher";
import { t } from "@/i18n/dict";
import { type MainViewId, useWorkstationStore, type WorkbenchTabId } from "@/store/useWorkstationStore";

const VIEW_DENSITY_ORDER: ViewDensityMode[] = ["summary", "normal", "verbose"];
const VIEW_DENSITY_LABELS: Record<ViewDensityMode, { ru: string; en: string }> = {
  summary: { ru: "Кратко", en: "Summary" },
  normal: { ru: "Обычно", en: "Normal" },
  verbose: { ru: "Подробно", en: "Verbose" },
};

export const TopBar: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const activeView = useWorkstationStore((s) => s.activeView);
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
  const sideChatOpen = useWorkstationStore((s) => s.sideChatOpen);
  const setSideChatOpen = useWorkstationStore((s) => s.setSideChatOpen);
  const setShortcutsModalOpen = useWorkstationStore((s) => s.setShortcutsModalOpen);
  const setUsageModalOpen = useWorkstationStore((s) => s.setUsageModalOpen);
  const setViewMode = useWorkstationStore((s) => s.setViewMode);
  const folders = useWorkstationStore((s) => s.folders);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const gatewayStatus = useWorkstationStore((s) => s.gatewayStatus);
  const lastUndoAction = useWorkstationStore((s) => s.lastUndoAction);
  const revisions = useWorkstationStore((s) => s.revisions);
  const runUndoAction = useWorkstationStore((s) => s.runUndoAction);
  const setUiScale = useWorkstationStore((s) => s.setUiScale);
  const navigate = useWorkstationStore((s) => s.navigate);

  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    void window.kx3?.window.isMaximized().then(setMaximized);
  }, []);

  const locale = settings?.ui.locale ?? "ru";
  const uiScale = settings?.ui.uiScale ?? 1.0;
  const viewMode: ViewDensityMode = settings?.chat.viewMode ?? "normal";
  const canUndo = Boolean(lastUndoAction) || revisions.some((r) => !r.rolledBack);
  const activeFolder = folders.find((f) => f.id === activeFolderId);
  const mode = settings ? effectiveEngineMode(settings.cloud) : "GRANDMASTER";

  const cycleViewMode = () => {
    const idx = VIEW_DENSITY_ORDER.indexOf(viewMode);
    const next = VIEW_DENSITY_ORDER[(idx + 1) % VIEW_DENSITY_ORDER.length];
    void setViewMode(next);
  };

  const modeTabs: Array<{ id: MainViewId; label: string; icon: React.ReactNode }> = [
    { id: "chat", label: locale === "en" ? "Code" : "Код", icon: <Code2 size={13} /> },
    { id: "scheduled", label: locale === "en" ? "Tasks" : "Задачи", icon: <CalendarClock size={13} /> },
    { id: "hooks", label: locale === "en" ? "Hooks" : "Хуки", icon: <ShieldCheck size={13} /> },
    { id: "heroes", label: locale === "en" ? "Heroes" : "Герои", icon: <Swords size={13} /> },
  ];

  const workbenchButtons: Array<{ id: WorkbenchTabId; icon: React.ReactNode; label: string }> = [
    { id: "editor_diff", icon: <FileDiff size={14} />, label: t(locale, "workbenchDiff") },
    { id: "browser_artifacts", icon: <Globe size={14} />, label: t(locale, "workbenchBrowser") },
    { id: "terminal", icon: <Terminal size={14} />, label: t(locale, "workbenchTerminal") },
    { id: "project_plan", icon: <FolderTree size={14} />, label: t(locale, "workbenchProject") },
    { id: "hero_hud", icon: <Shield size={14} />, label: t(locale, "workbenchHero") },
  ];

  return (
    <header
      className="drag-region flex h-[40px] shrink-0 select-none items-center justify-between gap-2 px-2.5"
      style={{
        background: "var(--kx-bg)",
        borderBottom: "1px solid var(--kx-hairline)",
      }}
    >
      {/* Left: Brand, Sidebar/Nav, Claude Code Segmented Mode Switcher, Active Repo */}
      <div className="no-drag flex min-w-0 items-center gap-1">
        <button
          onClick={() => void navigate("chat", null)}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-white/[0.06]"
          title="InvokerKX3 Studio"
        >
          <img src="./assets/invoker-icon.png" alt="KX3" className="h-4.5 w-4.5 rounded-sm object-contain" />
        </button>

        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
          title="Боковая панель (Ctrl+B)"
        >
          <PanelLeft size={15} />
        </button>

        <button
          onClick={() => void goBack()}
          disabled={navIndex <= 0}
          className="hidden h-7 w-6 shrink-0 items-center justify-center rounded-md text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-[var(--kx-text)] disabled:opacity-30 sm:flex"
          title="Назад (Alt+←)"
        >
          <ArrowLeft size={13} />
        </button>
        <button
          onClick={() => void goForward()}
          disabled={navIndex >= navHistory.length - 1}
          className="hidden h-7 w-6 shrink-0 items-center justify-center rounded-md text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-[var(--kx-text)] disabled:opacity-30 sm:flex"
          title="Вперёд (Alt+→)"
        >
          <ArrowRight size={13} />
        </button>

        {/* Claude Code Desktop Segmented Mode Switcher */}
        <div
          className="ml-1 flex items-center gap-0.5 rounded-lg border border-[var(--kx-hairline)] p-0.5"
          style={{ background: "var(--kx-surface-low)" }}
        >
          {modeTabs.map((tab) => {
            const active = activeView === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => void navigate(tab.id)}
                className={`flex h-6 items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium transition ${
                  active
                    ? "bg-[var(--kx-surface-high)] text-[var(--kx-text)] shadow-xs"
                    : "text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                }`}
              >
                <span className={active ? "text-[var(--kx-primary)]" : ""}>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          onClick={() => setCommandPaletteOpen(true)}
          className="ml-1 flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-[var(--kx-hairline)] bg-white/[0.02] px-2 text-[11.5px] text-[var(--kx-text-muted)] transition hover:bg-white/[0.05] hover:text-[var(--kx-text)]"
          title="Палитра команд и поиск (Ctrl+K)"
        >
          <Search size={13} />
          <span className="hidden xl:inline">Ctrl+K</span>
        </button>

        {activeFolder && (
          <button
            onClick={() => setWorkbenchTab("project_plan")}
            className="ml-1 hidden h-7 max-w-[220px] items-center gap-1.5 rounded-md px-2 text-xs text-[var(--kx-text-muted)] transition hover:bg-white/[0.05] hover:text-[var(--kx-text)] lg:flex"
            title={activeFolder.workspacePath ?? activeFolder.name}
          >
            <FolderGit2 size={13} className="shrink-0 text-[var(--kx-primary)]" />
            <span className="truncate font-medium text-[var(--kx-text)]">{activeFolder.name}</span>
            {activeFolder.gitBranch && (
              <span className="flex shrink-0 items-center gap-0.5 font-mono text-[11px] opacity-75">
                <GitBranch size={11} />
                {activeFolder.gitBranch}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Right: Density, Side Chat, Usage, Undo, Zoom, Engine, Workbench, Window Controls */}
      <div className="no-drag flex shrink-0 items-center gap-1">
        {activeView === "chat" && (
          <button
            onClick={cycleViewMode}
            className="hidden h-6 items-center gap-1 rounded-md border border-[var(--kx-hairline)] bg-white/[0.02] px-2 text-[11px] text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-[var(--kx-text)] md:flex"
            title="Плотность ленты сообщений (Summary / Normal / Verbose)"
          >
            <Eye size={12} className="text-[var(--kx-primary)]" />
            <span>{locale === "en" ? VIEW_DENSITY_LABELS[viewMode].en : VIEW_DENSITY_LABELS[viewMode].ru}</span>
          </button>
        )}

        <button
          onClick={() => setSideChatOpen(!sideChatOpen)}
          className={`flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition ${
            sideChatOpen
              ? "border-[var(--kx-primary)]/60 bg-[var(--kx-primary-container)]/60 text-[var(--kx-primary)]"
              : "border-[var(--kx-hairline)] bg-white/[0.02] text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
          }`}
          title="Side Chat в контексте сессии (Ctrl+;)"
        >
          <MessageSquareDashed size={12} />
          <span className="hidden lg:inline">Side Chat</span>
        </button>

        <button
          onClick={() => setUsageModalOpen(true)}
          className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
          title="Контекстное окно и расход токенов"
        >
          <Gauge size={13} />
        </button>

        <button
          onClick={() => setShortcutsModalOpen(true)}
          className="hidden h-6 w-6 items-center justify-center rounded-md text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-[var(--kx-text)] sm:flex"
          title="Горячие клавиши (Ctrl+/)"
        >
          <Keyboard size={13} />
        </button>

        {canUndo && (
          <button
            onClick={() => void runUndoAction()}
            className="flex h-6 items-center gap-1 rounded-md border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/40 px-2 text-[11px] font-medium text-[var(--kx-primary)] transition hover:bg-[var(--kx-primary-container)]/70"
            title={lastUndoAction ? `Отменить: ${lastUndoAction.label} (Ctrl+Z)` : "Отменить последнюю правку файла (Ctrl+Z)"}
          >
            <RotateCcw size={11} />
            <span className="hidden xl:inline">{locale === "en" ? "Undo" : "Отменить"}</span>
          </button>
        )}

        {/* Quick UI Zoom Control */}
        <div
          className="hidden items-center overflow-hidden rounded-md border border-[var(--kx-hairline)] bg-white/[0.02] xl:flex"
          title="Масштаб интерфейса (Ctrl+ / Ctrl- / Ctrl+0)"
        >
          <button
            onClick={() => void setUiScale(Math.max(0.75, Math.round((uiScale - 0.1) * 100) / 100))}
            className="flex h-6 w-5 items-center justify-center text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
            aria-label="Уменьшить масштаб"
          >
            <Minus size={11} />
          </button>
          <button
            onClick={() => void setUiScale(1.0)}
            className="h-6 px-1.5 font-mono text-[10.5px] text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
            title="Сбросить масштаб до 100%"
          >
            {Math.round(uiScale * 100)}%
          </button>
          <button
            onClick={() => void setUiScale(Math.min(1.5, Math.round((uiScale + 0.1) * 100) / 100))}
            className="flex h-6 w-5 items-center justify-center text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
            aria-label="Увеличить масштаб"
          >
            <Plus size={11} />
          </button>
        </div>

        {settings?.ui.showBackendStatus && (
          <button
            onClick={() => void navigate("settings")}
            className="flex h-6 items-center gap-1.5 rounded-full border border-[var(--kx-hairline)] bg-white/[0.025] px-2 text-[11px] font-medium transition hover:bg-white/[0.06]"
            title="Режим движка и статус облачного шлюза"
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                background:
                  mode === "GRANDMASTER"
                    ? "var(--kx-primary)"
                    : gatewayStatus?.online
                      ? "#3CE87B"
                      : "#FF6154",
              }}
            />
            <span>{mode === "GOD_MODE" ? "God Mode" : mode === "HYBRID" ? "Hybrid" : "BYOK"}</span>
            {mode !== "GRANDMASTER" && gatewayStatus?.latencyMs != null && (
              <span className="hidden font-mono text-[10px] text-[var(--kx-text-muted)] xl:inline">
                {gatewayStatus.latencyMs}ms
              </span>
            )}
          </button>
        )}

        <div className="mx-0.5 hidden items-center gap-0.5 rounded-md border border-[var(--kx-hairline)] bg-white/[0.02] p-0.5 md:flex">
          {workbenchButtons.map((b) => {
            const active = workbenchOpen && workbenchTab === b.id;
            return (
              <button
                key={b.id}
                onClick={() => (active ? setWorkbenchOpen(false) : setWorkbenchTab(b.id))}
                className={`flex h-6 items-center gap-1 rounded px-1.5 text-[11px] transition ${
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
          title="Рабочая панель (Ctrl+\)"
        >
          <PanelRight size={15} />
        </button>

        <div className="ml-0.5 flex items-center">
          <button
            onClick={() => void window.kx3.window.minimize()}
            className="flex h-7 w-8 items-center justify-center rounded text-[var(--kx-text-muted)] hover:bg-white/[0.08] hover:text-[var(--kx-text)]"
          >
            <Minus size={13} />
          </button>
          <button
            onClick={() => void window.kx3.window.toggleMaximize().then(setMaximized)}
            className="flex h-7 w-8 items-center justify-center rounded text-[var(--kx-text-muted)] hover:bg-white/[0.08] hover:text-[var(--kx-text)]"
            title={maximized ? "Восстановить" : "Развернуть"}
          >
            <Square size={11} />
          </button>
          <button
            onClick={() => void window.kx3.window.close()}
            className="flex h-7 w-8 items-center justify-center rounded text-[var(--kx-text-muted)] hover:bg-red-500/80 hover:text-white"
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </header>
  );
};
