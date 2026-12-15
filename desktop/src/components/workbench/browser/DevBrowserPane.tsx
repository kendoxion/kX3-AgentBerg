import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bug,
  Camera,
  Check,
  Code2,
  Copy,
  Crosshair,
  FolderOpen,
  Layers,
  Laptop,
  Monitor,
  Plus,
  RotateCw,
  Smartphone,
  Sparkles,
  Tablet,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { buildDesignExtractScript, buildElementPickerScript } from "@shared/domain/browserScripts";
import { useWorkstationStore } from "@/store/useWorkstationStore";

interface WebviewElement extends HTMLElement {
  goBack?: () => void;
  goForward?: () => void;
  reload?: () => void;
  loadURL?: (url: string) => void;
  getWebContentsId?: () => number;
  executeJavaScript?: (code: string, userGesture?: boolean) => Promise<unknown>;
  setZoomFactor?: (factor: number) => void;
}

interface BrowserTabItem {
  id: string;
  url: string;
  title: string;
}

type ViewportPreset = "fluid" | "1440" | "1280" | "768" | "390";

interface ConsoleLogItem {
  id: string;
  level: "error" | "warn" | "info" | "network";
  message: string;
  source?: string;
  line?: number;
}

interface CapturedDesignSummary {
  slug: string;
  dir: string;
  url: string;
  title: string;
  capturedAt: number;
  screenshotPath: string | null;
  assetCount: number;
}

interface CapturedDesignDetail {
  slug: string;
  url: string;
  title: string;
  dir: string;
  screenshotPath: string | null;
  tokens: Record<string, unknown>;
  assets: Array<{
    id: string;
    kind: "svg" | "image";
    fileName: string;
    localPath: string;
    width?: number;
    height?: number;
    sizeBytes: number;
    previewSvg?: string;
  }>;
}

export const DevBrowserPane: React.FC = () => {
  const browserUrl = useWorkstationStore((s) => s.browserUrl);
  const setBrowserUrl = useWorkstationStore((s) => s.setBrowserUrl);
  const folders = useWorkstationStore((s) => s.folders);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const activeWorkspace = useMemo(
    () => folders.find((f) => f.id === activeFolderId)?.workspacePath ?? null,
    [folders, activeFolderId],
  );
  const addDraftAttachments = useWorkstationStore((s) => s.addDraftAttachments);
  const setDraftPrompt = useWorkstationStore((s) => s.setComposerPrefill);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [tabs, setTabs] = useState<BrowserTabItem[]>([
    { id: "tab_1", url: browserUrl || "http://localhost:5173", title: "Localhost" },
  ]);
  const [activeTabId, setActiveTabId] = useState("tab_1");
  const activeTab = useMemo(() => tabs.find((t) => t.id === activeTabId) ?? tabs[0], [tabs, activeTabId]);

  const [urlInput, setUrlInput] = useState(activeTab.url);
  const [viewport, setViewport] = useState<ViewportPreset>("fluid");
  const [zoom, setZoom] = useState(1);
  const [pickerActive, setPickerActive] = useState(false);
  const [cloning, setCloning] = useState(false);
  const [devServers, setDevServers] = useState<Array<{ port: number; url: string; label: string; alive: boolean }>>([]);
  const [consoleLogs, setConsoleLogs] = useState<ConsoleLogItem[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [assetsOpen, setAssetsOpen] = useState(false);
  const [captures, setCaptures] = useState<CapturedDesignSummary[]>([]);
  const [selectedCapture, setSelectedCapture] = useState<CapturedDesignDetail | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const webviewRefs = useRef<Record<string, WebviewElement | null>>({});

  useEffect(() => {
    setUrlInput(activeTab.url);
    void window.kx3.browser.setActiveUrl(activeTab.url);
  }, [activeTab.id, activeTab.url]);

  // Sync external store browserUrl changes into active tab
  useEffect(() => {
    if (!browserUrl || browserUrl === activeTab.url) return;
    setTabs((prev) => prev.map((t) => (t.id === activeTabId ? { ...t, url: browserUrl } : t)));
    setUrlInput(browserUrl);
  }, [browserUrl]);

  // Probe local dev servers periodically
  useEffect(() => {
    let alive = true;
    const probe = async () => {
      try {
        const res = await window.kx3.browser.probeLocalDevServers();
        if (alive) setDevServers(res);
      } catch {
        // ignore
      }
    };
    void probe();
    const iv = setInterval(() => void probe(), 12_000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, []);

  const refreshCaptures = async () => {
    try {
      const list = await window.kx3.browser.listCapturedDesigns(activeWorkspace);
      setCaptures(list);
      if (list.length > 0 && !selectedCapture) {
        const detail = await window.kx3.browser.readCapturedDesign(list[0].slug, activeWorkspace);
        setSelectedCapture(detail);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (assetsOpen) void refreshCaptures();
  }, [assetsOpen, activeWorkspace]);

  // Attach webview event listeners (console messages, picker events, title/url updates)
  useEffect(() => {
    const wv = webviewRefs.current[activeTabId];
    if (!wv) return;

    const onConsole = (ev: Event) => {
      const ce = ev as unknown as { level?: number; message?: string; sourceId?: string; line?: number };
      const msg = ce.message ?? "";
      if (msg.startsWith("__KX3_PICKER__:")) {
        setPickerActive(false);
        try {
          const parsed = JSON.parse(msg.slice("__KX3_PICKER__:".length)) as {
            cancelled?: boolean;
            tag?: string;
            id?: string;
            classes?: string;
            rect?: { w: number; h: number };
            styles?: Record<string, string>;
            outerHtmlSnippet?: string;
            url?: string;
          };
          if (!parsed.cancelled) {
            const summary = [
              `[Element Blueprint from ${parsed.url || activeTab.url}]`,
              `Element: <${parsed.tag}${parsed.id ? ` id="${parsed.id}"` : ""}${parsed.classes ? ` class="${parsed.classes}"` : ""}> (${parsed.rect?.w}×${parsed.rect?.h}px)`,
              `Computed Styles: ${JSON.stringify(parsed.styles, null, 2)}`,
              `HTML Snippet:\n\`\`\`html\n${parsed.outerHtmlSnippet ?? ""}\n\`\`\``,
              `Rebuild or refine this component faithfully using exact tokens and clean responsive CSS.`,
            ].join("\n");
            setDraftPrompt(summary);
            void captureActiveWebview("Attached picked element blueprint + browser snap to Composer");
          }
        } catch {
          // ignore malformed picker JSON
        }
        return;
      }

      const level: ConsoleLogItem["level"] = ce.level === 3 ? "error" : ce.level === 2 ? "warn" : "info";
      if (level === "error" || level === "warn") {
        const entry: ConsoleLogItem = {
          id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          level,
          message: msg.slice(0, 600),
          source: ce.sourceId,
          line: ce.line,
        };
        setConsoleLogs((prev) => [...prev.slice(-80), entry]);
        void window.kx3.browser.reportConsoleEvent({
          level,
          message: entry.message,
          source: entry.source,
          line: entry.line,
          url: activeTab.url,
        });
      }
    };

    const onDidNavigate = (ev: Event) => {
      const ne = ev as unknown as { url?: string };
      if (!ne.url) return;
      setUrlInput(ne.url);
      setTabs((prev) => prev.map((t) => (t.id === activeTabId ? { ...t, url: ne.url! } : t)));
      void window.kx3.browser.setActiveUrl(ne.url);
    };

    const onTitleUpdated = (ev: Event) => {
      const te = ev as unknown as { title?: string };
      if (!te.title) return;
      setTabs((prev) => prev.map((t) => (t.id === activeTabId ? { ...t, title: te.title!.slice(0, 26) } : t)));
    };

    const onFailLoad = (ev: Event) => {
      const fe = ev as unknown as { errorDescription?: string; validatedURL?: string; errorCode?: number };
      if (fe.errorCode === -3) return; // aborted navigation
      const msg = `Failed to load ${fe.validatedURL || activeTab.url}: ${fe.errorDescription || "network error"}`;
      setConsoleLogs((prev) => [...prev.slice(-80), { id: `net_${Date.now()}`, level: "network", message: msg }]);
      void window.kx3.browser.reportConsoleEvent({ level: "network", message: msg, url: fe.validatedURL });
    };

    wv.addEventListener("console-message", onConsole);
    wv.addEventListener("did-navigate", onDidNavigate);
    wv.addEventListener("did-navigate-in-page", onDidNavigate);
    wv.addEventListener("page-title-updated", onTitleUpdated);
    wv.addEventListener("did-fail-load", onFailLoad);

    return () => {
      wv.removeEventListener("console-message", onConsole);
      wv.removeEventListener("did-navigate", onDidNavigate);
      wv.removeEventListener("did-navigate-in-page", onDidNavigate);
      wv.removeEventListener("page-title-updated", onTitleUpdated);
      wv.removeEventListener("did-fail-load", onFailLoad);
    };
  }, [activeTabId, activeTab.url]);

  const activeWv = () => webviewRefs.current[activeTabId];

  const navigateTo = (rawUrl: string) => {
    let target = rawUrl.trim();
    if (!target) return;
    if (!/^https?:\/\//i.test(target)) target = `https://${target}`;
    setUrlInput(target);
    setBrowserUrl(target);
    setTabs((prev) => prev.map((t) => (t.id === activeTabId ? { ...t, url: target } : t)));
    activeWv()?.loadURL?.(target);
  };

  const addTab = (url = "http://localhost:5173") => {
    const id = `tab_${Date.now()}`;
    setTabs((prev) => [...prev, { id, url, title: "New Tab" }]);
    setActiveTabId(id);
  };

  const closeTab = (id: string) => {
    if (tabs.length <= 1) return;
    const next = tabs.filter((t) => t.id !== id);
    setTabs(next);
    if (activeTabId === id) setActiveTabId(next[next.length - 1].id);
  };

  const captureActiveWebview = async (toastMsg = "Attached clean webview snapshot to Composer") => {
    const wv = activeWv();
    const wcId = wv?.getWebContentsId?.();
    const shot =
      typeof wcId === "number"
        ? await window.kx3.browser.captureWebviewPage(wcId)
        : await window.kx3.window.captureScreen();
    if (shot) {
      addDraftAttachments([
        {
          id: `web_${Date.now()}`,
          name: shot.name,
          mimeType: "image/png",
          sizeBytes: 0,
          localPath: shot.localPath,
          previewDataUrl: shot.dataUrl,
        },
      ]);
      showToast(toastMsg);
    } else {
      showToast("Unable to capture active browser page yet");
    }
  };

  const toggleElementPicker = async () => {
    const wv = activeWv();
    if (!wv?.executeJavaScript) return;
    try {
      const res = (await wv.executeJavaScript(buildElementPickerScript(), true)) as { active?: boolean };
      setPickerActive(Boolean(res?.active));
      if (res?.active) showToast("Hover and click any element on the page (Esc to cancel)");
    } catch {
      showToast("Element picker requires a loaded page");
    }
  };

  const cloneDesignAndAssets = async () => {
    const wv = activeWv();
    if (!wv?.executeJavaScript) return;
    setCloning(true);
    try {
      const raw = await wv.executeJavaScript(buildDesignExtractScript(), true);
      const wcId = wv.getWebContentsId?.();
      const saved = await window.kx3.browser.saveDesignCapture({
        raw,
        webContentsId: typeof wcId === "number" ? wcId : undefined,
        workspaceDir: activeWorkspace,
      });
      if (!saved.ok || !saved.slug) {
        showToast(saved.error || "Design capture failed");
        return;
      }
      if (saved.screenshotPath && saved.screenshotDataUrl) {
        addDraftAttachments([
          {
            id: `design_${Date.now()}`,
            name: `${saved.slug}.png`,
            mimeType: "image/png",
            sizeBytes: 0,
            localPath: saved.screenshotPath,
            previewDataUrl: saved.screenshotDataUrl,
          },
        ]);
      }
      setDraftPrompt(
        `$design-clone-architect Rebuild this captured design faithfully from \`.kx3-design-capture/${saved.slug}/\` (${saved.assetCount ?? 0} extracted SVG/image assets + exact CSS design tokens + layout blueprint). Use real extracted assets and zero AI slop.`,
      );
      showToast(`Design DNA saved (${saved.assetCount ?? 0} assets) → ready in Composer`);
      setAssetsOpen(true);
      await refreshCaptures();
      const detail = await window.kx3.browser.readCapturedDesign(saved.slug, activeWorkspace);
      setSelectedCapture(detail);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to extract page Design DNA");
    } finally {
      setCloning(false);
    }
  };

  const toggleDevTools = async () => {
    const wcId = activeWv()?.getWebContentsId?.();
    if (typeof wcId === "number") {
      await window.kx3.browser.toggleDevTools(wcId);
    }
  };

  const applyZoom = (next: number) => {
    const clamped = Math.max(0.5, Math.min(1.5, Math.round(next * 10) / 10));
    setZoom(clamped);
    activeWv()?.setZoomFactor?.(clamped);
  };

  const sendErrorsToAgent = () => {
    if (consoleLogs.length === 0) return;
    const dump = consoleLogs
      .slice(-20)
      .map((l) => `[${l.level.toUpperCase()}] ${l.message}${l.source ? ` (${l.source}:${l.line ?? 0})` : ""}`)
      .join("\n");
    setDraftPrompt(`Fix these runtime browser console errors observed on ${activeTab.url}:\n\`\`\`\n${dump}\n\`\`\``);
    showToast("Sent console errors to Chat Composer");
  };

  const copyText = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const errorCount = consoleLogs.filter((c) => c.level === "error" || c.level === "network").length;
  const viewportWidth = viewport === "fluid" ? "100%" : `${viewport}px`;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--kx-canvas)]">
      {/* Multi-Tab Strip */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] px-2 py-1">
        {tabs.map((tab) => {
          const active = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              onClick={() => setActiveTabId(tab.id)}
              className={`group flex max-w-[155px] cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] transition ${
                active
                  ? "border-[var(--kx-hairline)] bg-[var(--kx-surface)] text-[var(--kx-text)]"
                  : "border-transparent text-[var(--kx-text-muted)] hover:bg-white/[0.04]"
              }`}
            >
              <span className="truncate">{tab.title || tab.url}</span>
              {tabs.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                  className="rounded p-0.5 opacity-60 hover:bg-white/10 hover:opacity-100"
                >
                  <X size={10} />
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => addTab()}
          className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
          title="New browser tab"
        >
          <Plus size={12} />
        </button>
      </div>

      {/* Navigation & Action Toolbar */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--kx-hairline)] bg-black/25 px-2 py-1.5">
        <button type="button" onClick={() => activeWv()?.goBack?.()} className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10">
          <ArrowLeft size={12} />
        </button>
        <button type="button" onClick={() => activeWv()?.goForward?.()} className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10">
          <ArrowRight size={12} />
        </button>
        <button type="button" onClick={() => activeWv()?.reload?.()} className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10">
          <RotateCw size={12} />
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigateTo(urlInput);
          }}
          className="flex min-w-[140px] flex-1"
        >
          <input
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="http://localhost:5173 or https://..."
            className="w-full rounded-md border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[11px] text-[var(--kx-text)] outline-none focus:border-[var(--kx-primary)]/50"
          />
        </form>

        <button
          type="button"
          onClick={() => void toggleElementPicker()}
          className={`flex items-center gap-1 rounded border px-1.5 py-1 text-[10.5px] font-medium transition ${
            pickerActive
              ? "border-indigo-400/60 bg-indigo-500/20 text-indigo-300"
              : "border-[var(--kx-hairline)] text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
          }`}
          title="Hover & click any DOM element to send computed styles & HTML blueprint to chat"
        >
          <Crosshair size={11} />
          <span className="hidden xl:inline">Inspect</span>
        </button>

        <button
          type="button"
          disabled={cloning}
          onClick={() => void cloneDesignAndAssets()}
          className="flex items-center gap-1 rounded border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)] px-2 py-1 text-[10.5px] font-medium text-[var(--kx-primary)] transition hover:brightness-110 disabled:opacity-50"
          title="Extract Design DNA tokens, layout blueprint, screenshot & SVG/image assets"
        >
          <Sparkles size={11} />
          <span>{cloning ? "Extracting…" : "Clone Design"}</span>
        </button>

        <button
          type="button"
          onClick={() => void captureActiveWebview()}
          className="rounded border border-[var(--kx-hairline)] p-1 text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
          title="Snap clean webview viewport to Chat Composer"
        >
          <Camera size={12} />
        </button>

        <button
          type="button"
          onClick={() => setAssetsOpen((v) => !v)}
          className={`rounded border p-1 transition ${
            assetsOpen
              ? "border-[var(--kx-primary)]/50 bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
              : "border-[var(--kx-hairline)] text-[var(--kx-text-muted)] hover:bg-white/[0.06]"
          }`}
          title="Captured Assets & Tokens Drawer"
        >
          <Layers size={12} />
        </button>

        <button
          type="button"
          onClick={() => setConsoleOpen((v) => !v)}
          className={`relative rounded border p-1 transition ${
            consoleOpen || errorCount > 0
              ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
              : "border-[var(--kx-hairline)] text-[var(--kx-text-muted)] hover:bg-white/[0.06]"
          }`}
          title="Browser Console & Network Errors"
        >
          <Bug size={12} />
          {errorCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-rose-500 px-0.5 text-[9px] font-bold text-white">
              {errorCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => void toggleDevTools()}
          className="rounded border border-[var(--kx-hairline)] p-1 text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
          title="Toggle Chromium DevTools"
        >
          <Code2 size={12} />
        </button>
      </div>

      {/* Dev Servers + Responsive Viewport Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] px-2 py-1 text-[10.5px]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {(devServers.length > 0
            ? devServers
            : [
                { port: 5173, url: "http://localhost:5173", label: "Vite :5173", alive: false },
                { port: 3000, url: "http://localhost:3000", label: "React :3000", alive: false },
                { port: 8080, url: "http://localhost:8080", label: "App :8080", alive: false },
              ]
          ).map((srv) => (
            <button
              key={srv.port}
              type="button"
              onClick={() => navigateTo(srv.url)}
              className={`flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-mono transition ${
                activeTab.url.startsWith(srv.url)
                  ? "border-[var(--kx-primary)]/50 bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                  : "border-[var(--kx-hairline)] bg-white/[0.02] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${srv.alive ? "bg-emerald-400" : "bg-white/20"}`} />
              <span>{srv.label}</span>
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {(
            [
              { id: "fluid", icon: <Monitor size={11} />, title: "Fluid width" },
              { id: "1440", icon: <span className="font-mono text-[9.5px]">1440</span>, title: "Desktop 1440px" },
              { id: "1280", icon: <Laptop size={11} />, title: "Laptop 1280px" },
              { id: "768", icon: <Tablet size={11} />, title: "Tablet 768px" },
              { id: "390", icon: <Smartphone size={11} />, title: "Mobile 390px" },
            ] as const
          ).map((vp) => (
            <button
              key={vp.id}
              type="button"
              onClick={() => setViewport(vp.id)}
              title={vp.title}
              className={`rounded px-1.5 py-0.5 transition ${
                viewport === vp.id
                  ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                  : "text-[var(--kx-text-muted)] hover:bg-white/[0.06]"
              }`}
            >
              {vp.icon}
            </button>
          ))}
          <button
            type="button"
            onClick={() => applyZoom(zoom === 1 ? 0.8 : zoom === 0.8 ? 1.2 : 1)}
            className="ml-1 rounded border border-[var(--kx-hairline)] px-1 py-0.5 font-mono text-[9.5px] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
            title="Cycle zoom (80% / 100% / 120%)"
          >
            {Math.round(zoom * 100)}%
          </button>
        </div>
      </div>

      {/* Main Webview Stage + Optional Captured Assets Drawer */}
      <div className="relative flex flex-1 overflow-hidden">
        <div className="flex flex-1 justify-center overflow-auto bg-[#060608]">
          {tabs.map((tab) => (
            <div
              key={tab.id}
              className={tab.id === activeTabId ? "flex h-full justify-center" : "hidden"}
              style={{ width: viewportWidth, maxWidth: "100%" }}
            >
              {React.createElement("webview", {
                ref: (el: WebviewElement | null) => {
                  webviewRefs.current[tab.id] = el;
                },
                src: tab.url,
                className:
                  viewport === "fluid"
                    ? "h-full w-full bg-[var(--kx-canvas)]"
                    : "h-full w-full border-x border-[var(--kx-hairline)] bg-[var(--kx-canvas)] shadow-2xl",
                allowpopups: "true",
              })}
            </div>
          ))}
        </div>

        {/* Captured Assets & Tokens Drawer */}
        {assetsOpen && (
          <div className="flex w-[250px] shrink-0 flex-col border-l border-[var(--kx-hairline)] bg-[var(--kx-sidebar)] text-xs">
            <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] px-2.5 py-1.5">
              <span className="font-medium text-[var(--kx-text)]">Design DNA & Assets</span>
              <button onClick={() => setAssetsOpen(false)} className="rounded p-0.5 text-[var(--kx-text-muted)] hover:text-white">
                <X size={12} />
              </button>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5">
              {captures.length === 0 ? (
                <p className="text-[11px] text-[var(--kx-text-muted)]">
                  Click <b>Clone Design</b> to capture CSS tokens, layout blueprint, SVGs, and images locally.
                </p>
              ) : (
                <>
                  <select
                    value={selectedCapture?.slug ?? ""}
                    onChange={async (e) => {
                      const d = await window.kx3.browser.readCapturedDesign(e.target.value, activeWorkspace);
                      setSelectedCapture(d);
                    }}
                    className="w-full rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[10.5px] text-[var(--kx-text)]"
                  >
                    {captures.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {c.title.slice(0, 26)} ({c.assetCount})
                      </option>
                    ))}
                  </select>

                  {selectedCapture && (
                    <>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => copyText("tokens", JSON.stringify(selectedCapture.tokens, null, 2))}
                          className="flex flex-1 items-center justify-center gap-1 rounded border border-[var(--kx-hairline)] bg-white/[0.03] px-2 py-1 text-[10.5px] text-[var(--kx-text)] hover:bg-white/[0.07]"
                        >
                          {copiedId === "tokens" ? <Check size={11} /> : <Copy size={11} />}
                          <span>Copy Tokens</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void window.kx3.window.openFolderPath(selectedCapture.dir)}
                          className="rounded border border-[var(--kx-hairline)] px-2 py-1 text-[var(--kx-text-muted)] hover:text-white"
                          title="Open capture folder"
                        >
                          <FolderOpen size={11} />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        {selectedCapture.assets.map((asset) => (
                          <div
                            key={asset.id}
                            className="group relative flex flex-col items-center justify-between rounded-lg border border-[var(--kx-hairline)] bg-black/30 p-2"
                          >
                            {asset.previewSvg ? (
                              <div
                                className="flex h-10 w-10 items-center justify-center overflow-hidden text-[var(--kx-text)] [&>svg]:max-h-full [&>svg]:max-w-full"
                                dangerouslySetInnerHTML={{ __html: asset.previewSvg }}
                              />
                            ) : (
                              <div className="flex h-10 w-10 items-center justify-center rounded bg-white/[0.04] font-mono text-[9.5px] uppercase text-[var(--kx-text-muted)]">
                                {asset.kind}
                              </div>
                            )}
                            <span className="mt-1 w-full truncate text-center font-mono text-[9.5px] text-[var(--kx-text-muted)]">
                              {asset.fileName}
                            </span>
                            <button
                              type="button"
                              onClick={() => copyText(asset.id, asset.previewSvg ?? asset.localPath)}
                              className="mt-1 w-full rounded bg-white/[0.05] py-0.5 text-[9.5px] text-[var(--kx-text)] hover:bg-white/10"
                            >
                              {copiedId === asset.id ? "Copied" : asset.previewSvg ? "Copy SVG" : "Copy Path"}
                            </button>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Live Browser Console Drawer */}
      {consoleOpen && (
        <div className="flex h-36 flex-col border-t border-[var(--kx-hairline)] bg-[#09090B]">
          <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] px-2.5 py-1 text-[10.5px]">
            <div className="flex items-center gap-1.5 text-[var(--kx-text)]">
              <Terminal size={11} />
              <span>Console ({consoleLogs.length})</span>
            </div>
            <div className="flex items-center gap-1.5">
              {consoleLogs.length > 0 && (
                <button
                  type="button"
                  onClick={sendErrorsToAgent}
                  className="rounded border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)] px-1.5 py-0.5 text-[10px] text-[var(--kx-primary)]"
                >
                  Send to Agent
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setConsoleLogs([]);
                  void window.kx3.browser.clearConsole();
                }}
                className="rounded p-0.5 text-[var(--kx-text-muted)] hover:text-white"
                title="Clear console"
              >
                <Trash2 size={11} />
              </button>
              <button type="button" onClick={() => setConsoleOpen(false)} className="rounded p-0.5 text-[var(--kx-text-muted)] hover:text-white">
                <X size={11} />
              </button>
            </div>
          </div>
          <div className="flex-1 space-y-0.5 overflow-y-auto p-2 font-mono text-[10.5px]">
            {consoleLogs.length === 0 ? (
              <div className="text-[var(--kx-text-muted)]">Zero errors or warnings recorded on this page.</div>
            ) : (
              consoleLogs.map((log) => (
                <div
                  key={log.id}
                  className={`rounded px-1.5 py-0.5 ${
                    log.level === "error" || log.level === "network"
                      ? "bg-rose-500/10 text-rose-300"
                      : "bg-amber-500/10 text-amber-200"
                  }`}
                >
                  [{log.level}] {log.message}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
