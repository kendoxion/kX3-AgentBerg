import React, { useState } from "react";
import { FileDiff, Film, FolderTree, Globe, Layers, Shield, Terminal, X } from "lucide-react";
import { t } from "@/i18n/dict";
import { useWorkstationStore, type WorkbenchTabId } from "@/store/useWorkstationStore";

const LineageOverviewTab = React.lazy(() => import("./LineageOverviewTab").then((m) => ({ default: m.LineageOverviewTab })));
const BrowserArtifactsTab = React.lazy(() => import("./BrowserArtifactsTab").then((m) => ({ default: m.BrowserArtifactsTab })));
const EditorDiffTab = React.lazy(() => import("./EditorDiffTab").then((m) => ({ default: m.EditorDiffTab })));
const HeroTelemetryTab = React.lazy(() => import("./HeroTelemetryTab").then((m) => ({ default: m.HeroTelemetryTab })));
const MediaStudioTab = React.lazy(() => import("./MediaStudioTab").then((m) => ({ default: m.MediaStudioTab })));
const ProjectPlanTab = React.lazy(() => import("./ProjectPlanTab").then((m) => ({ default: m.ProjectPlanTab })));
const TerminalTab = React.lazy(() => import("./TerminalTab").then((m) => ({ default: m.TerminalTab })));

export const RightWorkbench: React.FC = () => {
  const workbenchOpen = useWorkstationStore((s) => s.workbenchOpen);
  const workbenchWidth = useWorkstationStore((s) => s.workbenchWidth);
  const setWorkbenchWidth = useWorkstationStore((s) => s.setWorkbenchWidth);
  const workbenchTab = useWorkstationStore((s) => s.workbenchTab);
  const setWorkbenchTab = useWorkstationStore((s) => s.setWorkbenchTab);
  const setWorkbenchOpen = useWorkstationStore((s) => s.setWorkbenchOpen);
  const locale = useWorkstationStore((s) => s.settings?.ui.locale ?? "ru");

  // Keep TerminalTab alive once mounted so PTY sessions never drop on tab switch
  const [terminalEverMounted, setTerminalEverMounted] = useState(false);
  if (workbenchOpen && workbenchTab === "terminal" && !terminalEverMounted) {
    setTerminalEverMounted(true);
  }

  if (!workbenchOpen) return null;

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = workbenchWidth;
    const onMove = (ev: MouseEvent) => setWorkbenchWidth(startW - (ev.clientX - startX));
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const tabs: Array<{ id: WorkbenchTabId; icon: React.ReactNode; label: string; title: string }> = [
    { id: "lineage_overview", icon: <Layers size={13} />, label: "Lineage", title: "Workspace, Git & Parallel Subagents" },
    { id: "editor_diff", icon: <FileDiff size={13} />, label: locale === "en" ? "Diff" : "Код", title: t(locale, "workbenchDiff") },
    { id: "browser_artifacts", icon: <Globe size={13} />, label: locale === "en" ? "Web" : "Веб", title: t(locale, "workbenchBrowser") },
    { id: "terminal", icon: <Terminal size={13} />, label: "PTY", title: t(locale, "workbenchTerminal") },
    { id: "project_plan", icon: <FolderTree size={13} />, label: locale === "en" ? "Files" : "Файлы", title: t(locale, "workbenchProject") },
    { id: "media_studio", icon: <Film size={13} />, label: "Media", title: "Image & Video Studio" },
    { id: "hero_hud", icon: <Shield size={13} />, label: locale === "en" ? "Hero" : "Герой", title: t(locale, "workbenchHero") },
  ];

  return (
    <aside
      className="relative flex h-full shrink-0 flex-col overflow-hidden"
      style={{
        width: workbenchWidth,
        background: "var(--kx-sidebar)",
        borderLeft: "1px solid var(--kx-hairline)",
      }}
    >
      {/* Left drag-resize handle */}
      <div
        onMouseDown={startResize}
        className="absolute left-0 top-0 z-10 h-full w-1 cursor-col-resize hover:bg-[var(--kx-primary)]/40"
      />

      {/* Workbench Tab Header */}
      <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] px-2 py-1.5">
        <div className="flex items-center gap-0.5 overflow-x-auto">
          {tabs.map((tb) => {
            const active = workbenchTab === tb.id;
            return (
              <button
                key={tb.id}
                onClick={() => setWorkbenchTab(tb.id)}
                title={tb.title}
                className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  active
                    ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                    : "text-[var(--kx-text-muted)] hover:bg-white/[0.05] hover:text-[var(--kx-text)]"
                }`}
              >
                {tb.icon}
                <span className="hidden 2xl:inline">{tb.label}</span>
              </button>
            );
          })}
        </div>
        <button
          onClick={() => setWorkbenchOpen(false)}
          className="ml-1 rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-white"
        >
          <X size={13} />
        </button>
      </div>

      {/* Active Workbench Body */}
      <div className="relative flex-1 overflow-hidden">
        <React.Suspense fallback={null}>
          {workbenchTab === "lineage_overview" && <LineageOverviewTab />}
          {workbenchTab === "editor_diff" && <EditorDiffTab />}
          {workbenchTab === "browser_artifacts" && <BrowserArtifactsTab />}
          {workbenchTab === "project_plan" && <ProjectPlanTab />}
          {workbenchTab === "hero_hud" && <HeroTelemetryTab />}
          {workbenchTab === "media_studio" && <MediaStudioTab />}
          {terminalEverMounted && (
            <div className={workbenchTab === "terminal" ? "h-full w-full" : "hidden"}>
              <TerminalTab />
            </div>
          )}
        </React.Suspense>
      </div>
    </aside>
  );
};
