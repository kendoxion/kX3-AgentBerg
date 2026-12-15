import React, { useEffect, useMemo, useState } from "react";
import { Bug, Download, Eye, Layers, Monitor, RotateCw, Smartphone, Sparkles, X } from "lucide-react";
import { injectOfflineThreeImportMap } from "@shared/domain/browserScripts";
import { useWorkstationStore } from "@/store/useWorkstationStore";

export const ArtifactSandboxPane: React.FC = () => {
  const artifacts = useWorkstationStore((s) => s.artifacts);
  const activeArtifactId = useWorkstationStore((s) => s.activeArtifactId);
  const setDraftPrompt = useWorkstationStore((s) => s.setComposerPrefill);
  const addDraftAttachments = useWorkstationStore((s) => s.addDraftAttachments);
  const showToast = useWorkstationStore((s) => s.showToast);

  const activeArtifact = artifacts.find((a) => a.id === activeArtifactId) ?? artifacts[0] ?? null;

  const [viewport, setViewport] = useState<"fluid" | "desktop" | "mobile">("fluid");
  const [fps, setFps] = useState<number | null>(null);
  const [consoleMsgs, setConsoleMsgs] = useState<Array<{ level: string; text: string }>>([]);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data as { __kx3Sandbox?: number; kind?: string; fps?: number; level?: string; text?: string } | null;
      if (!data || data.__kx3Sandbox !== 1) return;
      if (data.kind === "fps" && typeof data.fps === "number") {
        setFps(data.fps);
      } else if (data.kind === "console" && data.text) {
        setConsoleMsgs((prev) => [...prev.slice(-40), { level: data.level || "error", text: data.text! }]);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    setConsoleMsgs([]);
    setFps(null);
  }, [activeArtifact?.id, reloadNonce]);

  const threeModuleUrl = useMemo(() => {
    try {
      return new URL("./vendor/three.module.js", window.location.href).href;
    } catch {
      return "/vendor/three.module.js";
    }
  }, []);

  const preparedSrcDoc = useMemo(() => {
    if (!activeArtifact) return "";
    if (activeArtifact.kind === "svg") {
      return injectOfflineThreeImportMap(
        `<!doctype html><html><body style="margin:0;background:#08080A;display:flex;align-items:center;justify-content:center;min-height:100vh">${activeArtifact.content}</body></html>`,
        threeModuleUrl,
        true,
      );
    }
    if (activeArtifact.kind === "html") {
      return injectOfflineThreeImportMap(activeArtifact.content, threeModuleUrl, true);
    }
    return "";
  }, [activeArtifact, threeModuleUrl]);

  const downloadHtml = () => {
    if (!activeArtifact) return;
    const blob = new Blob([activeArtifact.content], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeArtifact.title.replace(/[^a-z0-9_-]+/gi, "_").toLowerCase() || "artifact"}.${activeArtifact.kind === "svg" ? "svg" : "html"}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runVisualCritique = async () => {
    const shot = await window.kx3.window.captureScreen();
    if (shot) {
      addDraftAttachments([
        {
          id: `critique_${Date.now()}`,
          name: shot.name,
          mimeType: "image/png",
          sizeBytes: 0,
          localPath: shot.localPath,
          previewDataUrl: shot.dataUrl,
        },
      ]);
    }
    setDraftPrompt(
      `Perform a visual critique on the rendered "${activeArtifact?.title ?? "artifact"}" scene/UI: inspect lighting, contrast, typography hierarchy, spacing rhythm, and interactive polish. Upgrade it with concrete improvements via show_artifact (zero AI slop).`,
    );
    showToast("Visual critique ready in Chat Composer");
  };

  const frameWidth = viewport === "mobile" ? "390px" : viewport === "desktop" ? "1280px" : "100%";

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-[#060608]">
      {/* Artifact Picker + Sandbox HUD */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] px-2.5 py-1.5">
        <div className="flex items-center gap-1 overflow-x-auto">
          {artifacts.map((a) => (
            <button
              key={a.id}
              onClick={() => useWorkstationStore.setState({ activeArtifactId: a.id })}
              className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-medium transition ${
                a.id === activeArtifact?.id
                  ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                  : "bg-white/[0.04] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
              }`}
            >
              {a.title}
            </button>
          ))}
        </div>

        {activeArtifact && (
          <div className="flex items-center gap-1">
            {fps !== null && (
              <span className="rounded border border-[var(--kx-hairline)] bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-emerald-400">
                {fps} FPS
              </span>
            )}
            <button
              type="button"
              onClick={() => setViewport(viewport === "fluid" ? "mobile" : viewport === "mobile" ? "desktop" : "fluid")}
              className="rounded border border-[var(--kx-hairline)] p-1 text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
              title={`Viewport: ${viewport}`}
            >
              {viewport === "mobile" ? <Smartphone size={11} /> : <Monitor size={11} />}
            </button>
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              className="rounded border border-[var(--kx-hairline)] p-1 text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
              title="Reload Sandbox"
            >
              <RotateCw size={11} />
            </button>
            <button
              type="button"
              onClick={() => setConsoleOpen((v) => !v)}
              className={`rounded border p-1 ${
                consoleMsgs.length > 0
                  ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                  : "border-[var(--kx-hairline)] text-[var(--kx-text-muted)]"
              }`}
              title="Sandbox Console"
            >
              <Bug size={11} />
            </button>
            <button
              type="button"
              onClick={downloadHtml}
              className="rounded border border-[var(--kx-hairline)] p-1 text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
              title="Download HTML/SVG"
            >
              <Download size={11} />
            </button>
            <button
              type="button"
              onClick={() => void runVisualCritique()}
              className="flex items-center gap-1 rounded border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--kx-primary)]"
              title="Snap artifact & ask vision model for visual refinement"
            >
              <Eye size={11} />
              <span>Critique</span>
            </button>
          </div>
        )}
      </div>

      {/* Stage */}
      {activeArtifact ? (
        activeArtifact.kind === "html" || activeArtifact.kind === "svg" ? (
          <div className="flex flex-1 justify-center overflow-auto bg-[#060608]">
            <iframe
              key={`${activeArtifact.id}_${reloadNonce}`}
              title={activeArtifact.title}
              sandbox="allow-scripts allow-same-origin"
              srcDoc={preparedSrcDoc}
              style={{ width: frameWidth, maxWidth: "100%" }}
              className="h-full flex-1 border-0 bg-[#08080A]"
            />
          </div>
        ) : (
          <pre className="flex-1 overflow-auto p-4 font-mono text-xs text-[var(--kx-text)]">{activeArtifact.content}</pre>
        )
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-[var(--kx-text-muted)]">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface)]">
            <Layers size={20} className="text-[var(--kx-primary)]" />
          </div>
          <p className="font-medium text-[var(--kx-text)]">3D (Three.js) & Interactive Artifact Sandbox</p>
          <p className="mt-1 max-w-xs opacity-75">
            Offline Three.js ES module import-map is pre-wired. Ask the agent in <b>3D/UI</b> mode to build an interactive Three.js scene, landing page, or SVG prototype via <code>show_artifact</code>.
          </p>
          <button
            type="button"
            onClick={() =>
              setDraftPrompt(
                "Build a crisp interactive Three.js 3D architectural glass-and-obsidian scene with smooth orbit inertia, rim lighting, and shader grid using `import * as THREE from 'three'` and render it via show_artifact.",
              )
            }
            className="mt-3 flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-3 py-1.5 text-[11px] text-[var(--kx-text)] hover:bg-white/[0.08]"
          >
            <Sparkles size={12} className="text-[var(--kx-primary)]" />
            <span>Try 3D Three.js Scene Prompt</span>
          </button>
        </div>
      )}

      {consoleOpen && (
        <div className="flex h-32 flex-col border-t border-[var(--kx-hairline)] bg-[#09090B]">
          <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] px-2.5 py-1 text-[10.5px] text-[var(--kx-text-muted)]">
            <span>Sandbox Console ({consoleMsgs.length})</span>
            <button onClick={() => setConsoleOpen(false)} className="hover:text-white">
              <X size={11} />
            </button>
          </div>
          <div className="flex-1 space-y-0.5 overflow-y-auto p-2 font-mono text-[10.5px]">
            {consoleMsgs.length === 0 ? (
              <div className="text-[var(--kx-text-muted)]">Clean run — zero sandbox console errors.</div>
            ) : (
              consoleMsgs.map((m, i) => (
                <div key={i} className={m.level === "error" ? "text-rose-300" : "text-amber-200"}>
                  [{m.level}] {m.text}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
