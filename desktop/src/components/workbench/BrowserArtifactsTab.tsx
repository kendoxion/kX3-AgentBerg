import React, { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Camera, Globe, Layers, RotateCw } from "lucide-react";
import { useWorkstationStore } from "@/store/useWorkstationStore";

export const BrowserArtifactsTab: React.FC = () => {
  const browserUrl = useWorkstationStore((s) => s.browserUrl);
  const setBrowserUrl = useWorkstationStore((s) => s.setBrowserUrl);
  const artifacts = useWorkstationStore((s) => s.artifacts);
  const activeArtifactId = useWorkstationStore((s) => s.activeArtifactId);
  const addDraftAttachments = useWorkstationStore((s) => s.addDraftAttachments);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [subTab, setSubTab] = useState<"browser" | "artifacts">(artifacts.length > 0 ? "artifacts" : "browser");
  const [urlInput, setUrlInput] = useState(browserUrl);
  const webviewRef = useRef<HTMLElement & { goBack?: () => void; goForward?: () => void; reload?: () => void; loadURL?: (u: string) => void }>(null);

  const activeArtifact = artifacts.find((a) => a.id === activeArtifactId) ?? artifacts[0] ?? null;

  const openDevServer = (url: string) => {
    setUrlInput(url);
    setBrowserUrl(url);
    webviewRef.current?.loadURL?.(url);
  };

  const navigateUrl = (e: React.FormEvent) => {
    e.preventDefault();
    let target = urlInput.trim();
    if (!target) return;
    if (!/^https?:\/\//i.test(target)) target = `https://${target}`;
    setBrowserUrl(target);
    webviewRef.current?.loadURL?.(target);
  };

  const captureToChat = async () => {
    const shot = await window.kx3.window.captureScreen();
    if (shot) {
      addDraftAttachments([
        { id: `web_${Date.now()}`, name: shot.name, mimeType: "image/png", sizeBytes: 0, localPath: shot.localPath, previewDataUrl: shot.dataUrl },
      ]);
      showToast("Attached screen snapshot to Composer");
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] px-3 py-1.5 text-xs">
        <div className="flex items-center gap-1 rounded-md bg-black/30 p-0.5">
          <button
            onClick={() => setSubTab("browser")}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium ${
              subTab === "browser" ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)]"
            }`}
          >
            <Globe size={12} />
            <span>Live Browser</span>
          </button>
          <button
            onClick={() => setSubTab("artifacts")}
            className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium ${
              subTab === "artifacts" ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)]"
            }`}
          >
            <Layers size={12} />
            <span>Artifacts ({artifacts.length})</span>
          </button>
        </div>

        <button
          onClick={() => void captureToChat()}
          className="flex items-center gap-1 rounded border border-[var(--kx-hairline)] px-2 py-0.5 text-[11px] text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-white"
          title="Capture visual context to chat"
        >
          <Camera size={12} />
          <span>Snap</span>
        </button>
      </div>

      {subTab === "browser" ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          <form onSubmit={navigateUrl} className="flex items-center gap-1.5 border-b border-[var(--kx-hairline)] bg-black/25 px-2.5 py-1.5">
            <button type="button" onClick={() => webviewRef.current?.goBack?.()} className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10">
              <ArrowLeft size={13} />
            </button>
            <button type="button" onClick={() => webviewRef.current?.goForward?.()} className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10">
              <ArrowRight size={13} />
            </button>
            <button type="button" onClick={() => webviewRef.current?.reload?.()} className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10">
              <RotateCw size={13} />
            </button>
            <input
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="http://localhost:3000 or https://..."
              className="flex-1 rounded-md border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1 font-mono text-[11.5px] text-[var(--kx-text)] outline-none focus:border-[var(--kx-primary)]/50"
            />
          </form>
          {/* Claude Code Desktop Dev Servers Quick-Preview Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] px-2.5 py-1 text-[10.5px]">
            <span className="shrink-0 text-[var(--kx-text-muted)]">Dev preview:</span>
            {[
              { label: "Vite :5173", url: "http://localhost:5173" },
              { label: "Next/React :3000", url: "http://localhost:3000" },
              { label: "API :8080", url: "http://localhost:8080" },
              { label: "Astro :4321", url: "http://localhost:4321" },
            ].map((srv) => (
              <button
                key={srv.url}
                type="button"
                onClick={() => openDevServer(srv.url)}
                className={`shrink-0 rounded border px-1.5 py-0.5 font-mono transition ${
                  browserUrl === srv.url
                    ? "border-[var(--kx-primary)]/50 bg-[var(--kx-primary-container)]/50 text-[var(--kx-primary)]"
                    : "border-[var(--kx-hairline)] bg-white/[0.03] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                }`}
              >
                {srv.label}
              </button>
            ))}
          </div>
          {/* Embedded Chromium <webview> enabled by Electron webviewTag: true */}
          {React.createElement("webview", {
            ref: webviewRef,
            src: browserUrl,
            className: "flex-1 w-full h-full bg-[var(--kx-canvas)]",
            allowpopups: "true",
          })}
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          {artifacts.length > 1 && (
            <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--kx-hairline)] px-2.5 py-1.5">
              {artifacts.map((a) => (
                <button
                  key={a.id}
                  onClick={() => useWorkstationStore.setState({ activeArtifactId: a.id })}
                  className={`shrink-0 rounded px-2 py-0.5 text-[11px] ${
                    a.id === activeArtifact?.id ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "bg-white/[0.04] text-[var(--kx-text-muted)]"
                  }`}
                >
                  {a.title}
                </button>
              ))}
            </div>
          )}
          {activeArtifact ? (
            activeArtifact.kind === "html" || activeArtifact.kind === "svg" ? (
              <iframe
                title={activeArtifact.title}
                sandbox="allow-scripts"
                srcDoc={
                  activeArtifact.kind === "svg"
                    ? `<!doctype html><html><body style="margin:0;background:#050507;display:flex;align-items:center;justify-content:center;min-height:100vh">${activeArtifact.content}</body></html>`
                    : activeArtifact.content
                }
                className="h-full w-full flex-1 border-0 bg-[#050507]"
              />
            ) : (
              <pre className="flex-1 overflow-auto p-4 font-mono text-xs text-[var(--kx-text)]">{activeArtifact.content}</pre>
            )
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-[var(--kx-text-muted)]">
              <Layers size={26} className="mb-2 opacity-40" />
              <p className="font-medium text-[var(--kx-text)]">Live Interactive Artifacts</p>
              <p className="mt-1 max-w-xs opacity-75">
                Ask the agent to render an HTML app, SVG diagram, chart, or UI prototype via show_artifact.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
