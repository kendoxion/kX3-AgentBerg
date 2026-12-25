import { useEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleDot,
  Code2,
  Copy,
  ExternalLink,
  File,
  Folder,
  GitBranch,
  GitCommit,
  GitPullRequest,
  Globe,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  Plus,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Sparkles,
  Tablet,
  Terminal as TerminalIcon,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { isTauriRuntime, tauriBridge } from "@/transport/tauriBridge";
import { SubagentsLineagePanel } from "@/components/HooksAndLineagePanels";
import { ArtifactsWorkbenchPanel, BackgroundTasksPanel } from "@/components/AntigravityAndRemotePanels";
import type { FileEntry, FileRevisionEntity, GitHubRepoFeed, GitHubWorkItem } from "@/types";

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "svg", "ico"]);

function getExt(filePath: string): string {
  const dot = filePath.lastIndexOf(".");
  return dot === -1 ? "" : filePath.slice(dot + 1).toLowerCase();
}

function FilesPanel({ rootPath }: { rootPath: string | null }) {
  const [currentDir, setCurrentDir] = useState(rootPath ?? "");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [selectedFile, setSelectedFile] = useState<{
    path: string;
    kind: "code" | "markdown" | "json" | "image";
    content?: string;
    dataUrl?: string;
  } | null>(null);
  const [mdRawMode, setMdRawMode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (rootPath) setCurrentDir(rootPath);
  }, [rootPath]);

  useEffect(() => {
    if (!currentDir) return;
    setError(null);
    void tauriBridge.files
      .listDir(currentDir)
      .then(setEntries)
      .catch((e) => setError(String(e)));
  }, [currentDir]);

  const openFile = async (entry: FileEntry) => {
    if (entry.isDir) {
      setCurrentDir(entry.path);
      return;
    }
    setError(null);
    setMdRawMode(false);
    const ext = getExt(entry.path);
    try {
      if (IMAGE_EXTS.has(ext)) {
        const res = await tauriBridge.files.readFileDataUrl(entry.path);
        setSelectedFile({ path: entry.path, kind: "image", dataUrl: res.dataUrl });
      } else {
        const res = await tauriBridge.files.readFile(entry.path);
        let content = res.content;
        let kind: "code" | "markdown" | "json" = "code";
        if (ext === "md" || ext === "mdx") kind = "markdown";
        else if (ext === "json") {
          kind = "json";
          try {
            content = JSON.stringify(JSON.parse(res.content), null, 2);
          } catch {
            // keep original invalid json
          }
        }
        setSelectedFile({ path: entry.path, kind, content });
      }
    } catch (e) {
      setError(String(e));
    }
  };

  const renderedMd = useMemo(() => {
    if (selectedFile?.kind !== "markdown" || !selectedFile.content) return "";
    try {
      return marked.parse(selectedFile.content) as string;
    } catch {
      return selectedFile.content;
    }
  }, [selectedFile]);

  const goParent = () => {
    const normalized = currentDir.replace(/[\\/]+$/, "");
    const idx = Math.max(normalized.lastIndexOf("\\"), normalized.lastIndexOf("/"));
    if (idx > 2) setCurrentDir(normalized.slice(0, idx));
  };

  if (!rootPath) {
    return (
      <div className="p-4 text-[12.5px] text-muted-foreground">
        Select a workspace folder to browse files.
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1.5 border-b border-border/70 px-3 py-2 text-[11.5px] text-muted-foreground">
        <button
          type="button"
          onClick={goParent}
          className="rounded px-1.5 py-0.5 hover:bg-white/[0.06] hover:text-foreground"
        >
          ..
        </button>
        <span className="min-w-0 flex-1 truncate font-mono">{currentDir}</span>
      </div>

      {error && <div className="p-3 text-[12px] text-red-400">{error}</div>}

      {selectedFile ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-card px-3 py-1.5 text-[11.5px]">
            <span className="min-w-0 flex-1 truncate font-mono text-foreground">
              {selectedFile.path.split(/[\\/]/).pop()}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {selectedFile.kind === "markdown" && (
                <button
                  type="button"
                  onClick={() => setMdRawMode((v) => !v)}
                  className="rounded px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-white/10 hover:text-foreground"
                >
                  {mdRawMode ? "Preview" : "Raw"}
                </button>
              )}
              {selectedFile.content && (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(selectedFile.content!);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1400);
                  }}
                  className="rounded p-1 text-muted-foreground hover:bg-white/10 hover:text-foreground"
                  title="Copy file contents"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedFile(null)}
                className="rounded p-1 text-muted-foreground hover:bg-white/10 hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {selectedFile.kind === "image" && selectedFile.dataUrl ? (
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[#0b090d] p-4">
              <img
                src={selectedFile.dataUrl}
                alt={selectedFile.path}
                className="max-h-full max-w-full rounded-lg border border-white/10 object-contain shadow-xl"
              />
            </div>
          ) : selectedFile.kind === "markdown" && !mdRawMode ? (
            <div
              className="kx3-prose min-h-0 flex-1 overflow-auto p-4"
              dangerouslySetInnerHTML={{ __html: renderedMd }}
            />
          ) : (
            <div
              style={{ fontSize: "var(--font-size-code, 13px)" }}
              className="min-h-0 flex-1 overflow-auto bg-[#0b090e] p-2 font-mono leading-5 text-foreground/90"
            >
              {(selectedFile.content ?? "").split("\n").map((line, idx) => (
                <div key={idx} className="flex gap-3 px-1 hover:bg-white/[0.03]">
                  <span className="w-9 shrink-0 select-none text-right text-muted-foreground/45 tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="kx3-code-wrap whitespace-pre">{line || " "}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {entries.map((entry) => {
            const isImg = !entry.isDir && IMAGE_EXTS.has(getExt(entry.name));
            return (
              <button
                key={entry.path}
                type="button"
                onClick={() => void openFile(entry)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-foreground/85 transition-colors hover:bg-white/[0.06]"
              >
                {entry.isDir ? (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-primary" />
                ) : isImg ? (
                  <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <File className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                {entry.isDir && <ChevronRight className="h-3 w-3 text-muted-foreground/60" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DiffPanel({ rootPath }: { rootPath: string | null }) {
  const gitSummary = useAppStore((s) => s.gitSummary);
  const refreshGit = useAppStore((s) => s.refreshGit);
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const pushToast = useAppStore((s) => s.pushToast);

  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [diffText, setDiffText] = useState("");
  const [commitMsg, setCommitMsg] = useState("");
  const [copiedDiff, setCopiedDiff] = useState(false);
  const [revisions, setRevisions] = useState<FileRevisionEntity[]>([]);
  const [subTab, setSubTab] = useState<"git" | "revisions">("git");

  useEffect(() => {
    if (!rootPath) return;
    void refreshGit();
    void tauriBridge.git
      .diff(rootPath, selectedFile, false)
      .then(setDiffText)
      .catch(() => setDiffText(""));
  }, [rootPath, selectedFile, refreshGit]);

  useEffect(() => {
    if (!activeThreadId) return;
    void tauriBridge.files
      .listRevisions(activeThreadId)
      .then(setRevisions)
      .catch(() => setRevisions([]));
  }, [activeThreadId, gitSummary]);

  const handleCommit = async () => {
    if (!rootPath || !commitMsg.trim()) return;
    try {
      const out = await tauriBridge.git.commit(rootPath, commitMsg.trim(), true);
      setCommitMsg("");
      pushToast("Committed", out.slice(0, 120), "success");
      await refreshGit();
    } catch (e) {
      pushToast("Commit failed", String(e), "error");
    }
  };

  const handleRollback = async (revId: string) => {
    try {
      const res = await tauriBridge.files.rollbackRevision(revId);
      pushToast("Revision rolled back", res, "success");
      if (activeThreadId) {
        setRevisions(await tauriBridge.files.listRevisions(activeThreadId));
      }
      await refreshGit();
    } catch (e) {
      pushToast("Rollback failed", String(e), "error");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSubTab("git")}
            className={`rounded-md px-2 py-1 text-[11.5px] font-medium ${
              subTab === "git" ? "bg-white/[0.08] text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Git Diff ({gitSummary?.files.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("revisions")}
            className={`rounded-md px-2 py-1 text-[11.5px] font-medium ${
              subTab === "revisions" ? "bg-white/[0.08] text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Revisions ({revisions.length})
          </button>
        </div>
        <div className="flex items-center gap-1">
          {diffText && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(diffText);
                setCopiedDiff(true);
                setTimeout(() => setCopiedDiff(false), 1500);
              }}
              title="Copy complete diff (including off-screen lines)"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
            >
              {copiedDiff ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              <span>{copiedDiff ? "Copied" : "Copy diff"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void refreshGit()}
            className="rounded p-1 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {subTab === "revisions" ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-2">
          {revisions.length === 0 ? (
            <div className="text-[12px] text-muted-foreground">
              No file edits recorded in this thread yet.
            </div>
          ) : (
            revisions.map((rev) => (
              <div
                key={rev.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-[12px]"
              >
                <div className="min-w-0">
                  <div className="truncate font-mono text-foreground">{rev.path}</div>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="capitalize">{rev.operation}</span>
                    <span className="text-emerald-400">+{rev.added}</span>
                    <span className="text-red-400">-{rev.removed}</span>
                    {rev.rolledBack && <span className="text-amber-400">(rolled back)</span>}
                  </div>
                </div>
                {!rev.rolledBack && (
                  <button
                    type="button"
                    onClick={() => void handleRollback(rev.id)}
                    title="Undo this edit"
                    className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] text-foreground hover:bg-white/[0.07]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Undo
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {gitSummary?.isRepo ? (
            <>
              <div className="flex items-center gap-2 border-b border-border/60 px-3 py-1.5 text-[11.5px] text-muted-foreground">
                <GitBranch className="h-3.5 w-3.5 text-primary" />
                <span className="font-mono text-foreground">{gitSummary.branch}</span>
                <span className="ml-auto font-mono text-[11px]">
                  {gitSummary.worktrees.length} worktree(s)
                </span>
              </div>

              <div className="max-h-40 overflow-y-auto border-b border-border/60 p-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedFile(null)}
                  className={`mb-0.5 flex w-full items-center justify-between rounded px-2 py-1 text-[12px] ${
                    selectedFile === null ? "bg-white/[0.08] text-foreground" : "text-muted-foreground hover:bg-white/[0.04]"
                  }`}
                >
                  <span>All workspace changes</span>
                  <span className="font-mono text-[11px]">{gitSummary.files.length}</span>
                </button>
                {gitSummary.files.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => setSelectedFile(f.path)}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left font-mono text-[11.5px] ${
                      selectedFile === f.path
                        ? "bg-white/[0.08] text-foreground"
                        : "text-muted-foreground hover:bg-white/[0.04]"
                    }`}
                  >
                    <span className="w-4 shrink-0 text-amber-400">{f.status}</span>
                    <span className="min-w-0 flex-1 truncate">{f.path}</span>
                  </button>
                ))}
              </div>

              <div className="min-h-0 flex-1 overflow-auto bg-[#060608] p-2.5 font-mono text-[11.5px] leading-5">
                {diffText ? (
                  diffText.split("\n").map((line, i) => {
                    const cls =
                      line.startsWith("+") && !line.startsWith("+++")
                        ? "bg-emerald-500/15 text-emerald-300"
                        : line.startsWith("-") && !line.startsWith("---")
                          ? "bg-red-500/15 text-red-300"
                          : line.startsWith("@@")
                            ? "text-indigo-400"
                            : "text-foreground/75";
                    return (
                      <div
                        key={i}
                        style={{ fontSize: "var(--font-size-code, 13px)" }}
                        className={`kx3-code-wrap whitespace-pre px-1.5 ${cls}`}
                      >
                        {line || " "}
                      </div>
                    );
                  })
                ) : (
                  <div className="p-2 text-muted-foreground">Working tree clean.</div>
                )}
              </div>

              <div className="flex items-center gap-1.5 border-t border-border/70 p-2.5">
                <input
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void handleCommit()}
                  placeholder="Commit message…"
                  className="h-8 flex-1 rounded-lg border border-border bg-card px-2.5 text-[12px] text-foreground outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={() => void handleCommit()}
                  disabled={!commitMsg.trim()}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-[12px] font-medium text-white disabled:opacity-40"
                >
                  <GitCommit className="h-3.5 w-3.5" />
                  Commit
                </button>
              </div>
            </>
          ) : (
            <div className="p-4 text-[12.5px] text-muted-foreground">
              Active workspace is not a Git repository.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Live Browser & HTML Artifact Preview Panel powered by a native Tauri v2 child WebView2
 * so ANY website (google.com, github.com, youtube.com, localhost, etc.) loads natively
 * with zero X-Frame-Options / CSP frame-ancestors blocks, full zoom, and fullscreen toggle.
 */
function PreviewPanel() {
  const settings = useAppStore((s) => s.settings);
  const browserPreviewUrl = useAppStore((s) => s.browserPreviewUrl);
  const openInAppBrowser = useAppStore((s) => s.openInAppBrowser);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const usagePopoverOpen = useAppStore((s) => s.usagePopoverOpen);
  const commandPaletteOpen = useAppStore((s) => s.commandPaletteOpen);
  const rightPanelMaximized = useAppStore((s) => s.rightPanelMaximized);

  const [mode, setMode] = useState<"url" | "sandbox">("url");
  const [urlInput, setUrlInput] = useState(browserPreviewUrl || "https://www.google.com");
  const [activeUrl, setActiveUrl] = useState(browserPreviewUrl || "https://www.google.com");
  const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">(
    settings?.browser.viewport ?? "desktop",
  );
  const [zoomPct, setZoomPct] = useState<number>(settings?.browser.zoomPercent ?? 100);
  const [navNonce, setNavNonce] = useState(0);
  const [sandboxHtml, setSandboxHtml] = useState(
    `<!doctype html><html><body style="margin:0;background:#18131a;color:#f5f5f5;font-family:Inter,system-ui,sans-serif;display:grid;place-items:center;height:100vh"><div style="text-align:center;padding:24px;border:1px solid rgba(255,255,255,0.12);border-radius:16px;background:#211b24"><h2 style="margin:0 0 8px">KX3 Live Sandbox</h2><p style="margin:0;color:#9c92a3;font-size:13px">Paste HTML/CSS/JS or switch to URL mode to browse any site natively.</p></div></body></html>`,
  );

  const hostRef = useRef<HTMLDivElement | null>(null);
  const lastNavUrlRef = useRef<string>("");
  const lastNavNonceRef = useRef<number>(-1);
  const tauriNative = isTauriRuntime();
  const modalObscuring = settingsOpen || usagePopoverOpen || commandPaletteOpen;
  const appZoom = useAppStore((s) => s.appZoom);

  // React to store-driven URL opens (e.g. clicking a link in Chat / PRs / Issues)
  useEffect(() => {
    if (browserPreviewUrl && browserPreviewUrl !== activeUrl) {
      setMode("url");
      setUrlInput(browserPreviewUrl);
      setActiveUrl(browserPreviewUrl);
      setNavNonce((n) => n + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [browserPreviewUrl]);

  // Sync defaults from Settings -> Browser
  useEffect(() => {
    if (settings?.browser.viewport) setViewport(settings.browser.viewport);
  }, [settings?.browser.viewport]);

  useEffect(() => {
    if (settings?.browser.zoomPercent) setZoomPct(settings.browser.zoomPercent);
  }, [settings?.browser.zoomPercent]);

  const navigateTo = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setActiveUrl(trimmed);
    openInAppBrowser(trimmed);
    setNavNonce((n) => n + 1);
  };

  // Sync native WebView2 child window geometry, URL, zoom, and visibility
  useEffect(() => {
    if (!tauriNative) return;
    const syncNative = () => {
      const el = hostRef.current;
      if (!el || mode !== "url" || modalObscuring) {
        void tauriBridge.browserPreview
          .sync({
            url: activeUrl,
            navigate: false,
            x: 0,
            y: 0,
            width: 300,
            height: 300,
            zoom: zoomPct / 100,
            visible: false,
          })
          .catch(() => {});
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;
      const shouldNav =
        lastNavUrlRef.current !== activeUrl || lastNavNonceRef.current !== navNonce;
      lastNavUrlRef.current = activeUrl;
      lastNavNonceRef.current = navNonce;

      void tauriBridge.browserPreview
        .sync({
          url: activeUrl,
          navigate: shouldNav,
          x: Math.round(rect.left * appZoom),
          y: Math.round(rect.top * appZoom),
          width: Math.round(rect.width * appZoom),
          height: Math.round(rect.height * appZoom),
          zoom: zoomPct / 100,
          visible: true,
        })
        .then((normalized) => {
          if (shouldNav && normalized && normalized !== urlInput) {
            setUrlInput(normalized);
          }
        })
        .catch(() => {});
    };

    const raf = requestAnimationFrame(syncNative);
    const el = hostRef.current;
    const ro = el ? new ResizeObserver(syncNative) : null;
    if (el && ro) ro.observe(el);
    window.addEventListener("resize", syncNative);

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("resize", syncNative);
    };
  }, [tauriNative, mode, activeUrl, navNonce, zoomPct, viewport, modalObscuring, rightPanelMaximized, appZoom]);

  // Destroy child WebView2 cleanly when closing or switching away from PreviewPanel
  useEffect(() => {
    if (!tauriNative) return;
    return () => {
      void tauriBridge.browserPreview.close().catch(() => {});
    };
  }, [tauriNative]);

  const frameWidth = viewport === "mobile" ? "390px" : viewport === "tablet" ? "768px" : "100%";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border/70 bg-card px-2.5 py-2">
        <div className="inline-flex rounded-lg bg-black/30 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setMode("url")}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${
              mode === "url" ? "bg-white/[0.1] text-foreground font-medium" : "text-muted-foreground"
            }`}
          >
            <Globe className="h-3 w-3" />
            <span>Browser</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("sandbox")}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${
              mode === "sandbox" ? "bg-white/[0.1] text-foreground font-medium" : "text-muted-foreground"
            }`}
          >
            <Code2 className="h-3 w-3" />
            <span>HTML Sandbox</span>
          </button>
        </div>

        {/* Zoom controls (- 100% +) */}
        <div className="ml-auto flex items-center gap-0.5">
          <div className="mr-1 inline-flex items-center rounded-md border border-white/[0.08] bg-black/25 px-0.5">
            <button
              type="button"
              title="Zoom out"
              onClick={() => setZoomPct((z) => Math.max(50, z - 10))}
              className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground"
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Reset zoom to 100%"
              onClick={() => setZoomPct(100)}
              className="px-1 font-mono text-[10.5px] tabular-nums text-foreground/85 hover:text-white"
            >
              {zoomPct}%
            </button>
            <button
              type="button"
              title="Zoom in"
              onClick={() => setZoomPct((z) => Math.min(200, z + 10))}
              className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground"
            >
              <ZoomIn className="h-3 w-3" />
            </button>
          </div>

          {(
            [
              { id: "desktop", icon: Monitor },
              { id: "tablet", icon: Tablet },
              { id: "mobile", icon: Smartphone },
            ] as const
          ).map((vp) => {
            const Icon = vp.icon;
            return (
              <button
                key={vp.id}
                type="button"
                title={vp.id}
                onClick={() => setViewport(vp.id)}
                className={`flex h-6 w-6 items-center justify-center rounded ${
                  viewport === vp.id ? "bg-white/[0.12] text-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            );
          })}
          {mode === "url" && (
            <button
              type="button"
              onClick={() =>
                void tauriBridge.extras.openUrl(
                  activeUrl.startsWith("http") ? activeUrl : `https://${activeUrl}`,
                )
              }
              title="Open in default Windows browser"
              className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {mode === "url" ? (
        <div className="flex items-center gap-1 border-b border-border/60 px-2 py-1.5">
          <button
            type="button"
            title="Back"
            onClick={() => void tauriBridge.browserPreview.eval("window.history.back()").catch(() => {})}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Forward"
            onClick={() => void tauriBridge.browserPreview.eval("window.history.forward()").catch(() => {})}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Reload"
            onClick={() => {
              if (tauriNative) {
                void tauriBridge.browserPreview.eval("window.location.reload()").catch(() => {});
              } else {
                setNavNonce((n) => n + 1);
              }
            }}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <input
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") navigateTo(urlInput);
            }}
            placeholder="URL or search (e.g. google.com, github.com, localhost:5173)"
            className="h-7 min-w-0 flex-1 rounded-md border border-white/[0.1] bg-[#111114] px-2 font-mono text-[11.5px] text-foreground outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={() => navigateTo(urlInput)}
            className="h-7 shrink-0 rounded-md bg-primary/90 px-2.5 text-[11px] font-medium text-white hover:bg-primary"
          >
            Go
          </button>
        </div>
      ) : (
        <div className="border-b border-border/60 p-2">
          <textarea
            value={sandboxHtml}
            onChange={(e) => setSandboxHtml(e.target.value)}
            rows={4}
            className="w-full rounded-lg border border-white/[0.1] bg-[#0b090e] p-2 font-mono text-[11px] text-foreground outline-none focus:border-primary"
          />
        </div>
      )}

      <div className="flex min-h-0 flex-1 justify-center overflow-hidden bg-[#0b090e] p-2">
        {mode === "url" && tauriNative ? (
          <div
            ref={hostRef}
            style={{ width: frameWidth }}
            className="relative flex h-full items-center justify-center rounded-lg border border-white/[0.08] bg-[#120e15] text-[12px] text-muted-foreground transition-all"
          >
            {modalObscuring ? "Embedded WebView2 paused while modal is open" : "Loading native WebView2…"}
          </div>
        ) : (
          <iframe
            key={`${mode}:${activeUrl}:${navNonce}`}
            title="KX3 Preview"
            src={mode === "url" ? (activeUrl.startsWith("http") ? activeUrl : `https://${activeUrl}`) : undefined}
            srcDoc={mode === "sandbox" ? sandboxHtml : undefined}
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
            style={{
              width: frameWidth,
              transform: zoomPct !== 100 ? `scale(${zoomPct / 100})` : undefined,
              transformOrigin: "top left",
            }}
            className="h-full rounded-lg border border-white/[0.08] bg-white transition-all"
          />
        )}
      </div>
    </div>
  );
}

/** Live GitHub Pull Requests & Issues Panel (T3 Code `_chat.pull-requests` / `_chat.issues` parity) */
function GitHubWorkPanel({ rootPath }: { rootPath: string | null }) {
  const createNewThread = useAppStore((s) => s.createNewThread);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const setRightPanel = useAppStore((s) => s.setRightPanel);

  const [tab, setTab] = useState<"prs" | "issues">("prs");
  const [loading, setLoading] = useState(false);
  const [feed, setFeed] = useState<GitHubRepoFeed | null>(null);

  const loadFeed = async () => {
    if (!rootPath) return;
    setLoading(true);
    try {
      const res = await tauriBridge.github.repoFeed(rootPath);
      setFeed(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFeed();
  }, [rootPath]);

  const workOnItem = async (item: GitHubWorkItem) => {
    await createNewThread();
    setRightPanel(null);
    const kind = item.isPr ? "Pull Request" : "Issue";
    await sendMessage(
      `Inspect GitHub ${kind} #${item.number}: "${item.title}" (${item.htmlUrl}).\n\nContext:\n${item.bodyPreview || "(no description)"}\n\nAnalyze the relevant files in this workspace and propose or implement the solution.`,
    );
  };

  const items = tab === "prs" ? feed?.pullRequests ?? [] : feed?.issues ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab("prs")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11.5px] font-medium ${
              tab === "prs" ? "bg-white/[0.08] text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <GitPullRequest className="h-3 w-3 text-emerald-400" />
            <span>PRs ({feed?.pullRequests.length ?? 0})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("issues")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11.5px] font-medium ${
              tab === "issues" ? "bg-white/[0.08] text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <CircleDot className="h-3 w-3 text-amber-400" />
            <span>Issues ({feed?.issues.length ?? 0})</span>
          </button>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadFeed()}
          className="rounded p-1 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
        </button>
      </div>

      {feed?.repoSlug && (
        <div className="flex items-center justify-between border-b border-border/60 px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
          <span>github.com/{feed.repoSlug}</span>
          <button
            type="button"
            onClick={() => void tauriBridge.extras.openUrl(`https://github.com/${feed.repoSlug}`)}
            className="text-primary hover:underline"
          >
            Open
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5 space-y-2">
        {feed?.error && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11.5px] text-amber-200">
            {feed.error}
          </div>
        )}
        {!loading && items.length === 0 && !feed?.error && (
          <div className="p-4 text-center text-[12px] text-muted-foreground">
            No open {tab === "prs" ? "pull requests" : "issues"} found.
          </div>
        )}
        {items.map((it) => (
          <div
            key={`${it.isPr ? "pr" : "iss"}-${it.number}`}
            className="rounded-xl border border-white/[0.08] bg-card p-3 space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-foreground">
                  <span className="mr-1.5 font-mono text-muted-foreground">#{it.number}</span>
                  {it.title}
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">
                  by @{it.author}
                  {it.headRef ? ` · ${it.headRef}` : ""}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void tauriBridge.extras.openUrl(it.htmlUrl)}
                className="shrink-0 rounded p-1 text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
                title="Open on GitHub"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            </div>
            {it.labels.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {it.labels.map((lb) => (
                  <span key={lb} className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] text-foreground/80">
                    {lb}
                  </span>
                ))}
              </div>
            )}
            <div className="flex justify-end pt-0.5">
              <button
                type="button"
                onClick={() => void workOnItem(it)}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary/90 px-2.5 text-[11px] font-medium text-white hover:bg-primary"
              >
                <Sparkles className="h-3 w-3" />
                <span>Work in new thread</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface PtyTab {
  sessionId: string;
  title: string;
  shell: string;
}

function TerminalPanel({ rootPath }: { rootPath: string | null }) {
  const settings = useAppStore((s) => s.settings);
  const pushToast = useAppStore((s) => s.pushToast);

  const [tabs, setTabs] = useState<PtyTab[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termsRef = useRef<Map<string, { term: XTerm; fit: FitAddon }>>(new Map());
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;

  const effectiveTerminalFont =
    (settings?.appearance.separateFonts ?? true)
      ? settings?.appearance.terminalFont || "Consolas, JetBrains Mono, monospace"
      : settings?.appearance.codeFont || "Consolas, JetBrains Mono, monospace";
  const effectiveTerminalSize =
    (settings?.appearance.separateFonts ?? true)
      ? settings?.appearance.terminalFontSizePx ?? 12
      : settings?.appearance.codeFontSizePx ?? 13;

  // Live update open xterm instances when Terminal font or size changes in Appearance Settings
  useEffect(() => {
    termsRef.current.forEach(({ term, fit }) => {
      term.options.fontFamily = effectiveTerminalFont;
      term.options.fontSize = effectiveTerminalSize;
      try {
        fit.fit();
      } catch {
        // ignore resize race
      }
    });
  }, [effectiveTerminalFont, effectiveTerminalSize]);

  const spawnTab = async () => {
    try {
      const shell = settings?.threads.defaultShell ?? "pwsh";
      const spawned = await tauriBridge.pty.spawn({
        cwd: rootPath,
        shell,
        cols: 100,
        rows: 28,
      });
      const term = new XTerm({
        cursorBlink: true,
        fontFamily: effectiveTerminalFont,
        fontSize: effectiveTerminalSize,
        theme: {
          background: "#000000",
          foreground: "#f5f5f5",
          cursor: "#b4cbff",
          selectionBackground: "#b4cbff40",
        },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.loadAddon(new WebLinksAddon());
      term.onData((data) => {
        void tauriBridge.pty.write(spawned.sessionId, data);
      });
      termsRef.current.set(spawned.sessionId, { term, fit });
      setTabs((prev) => [
        ...prev,
        { sessionId: spawned.sessionId, title: `${spawned.shell} #${prev.length + 1}`, shell: spawned.shell },
      ]);
      setActiveId(spawned.sessionId);
    } catch (e) {
      pushToast("Terminal spawn failed", String(e), "error");
    }
  };

  useEffect(() => {
    let unData: (() => void) | undefined;
    let unExit: (() => void) | undefined;

    void tauriBridge.pty
      .onData((ev) => {
        termsRef.current.get(ev.sessionId)?.term.write(ev.data);
      })
      .then((u) => {
        unData = u;
      });

    void tauriBridge.pty
      .onExit((ev) => {
        const entry = termsRef.current.get(ev.sessionId);
        entry?.term.writeln(`\r\n\x1b[90m[Process exited with code ${ev.exitCode ?? 0}]\x1b[0m`);
      })
      .then((u) => {
        unExit = u;
      });

    return () => {
      unData?.();
      unExit?.();
    };
  }, []);

  useEffect(() => {
    if (tabs.length === 0) {
      void spawnTab();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !activeId) return;
    const entry = termsRef.current.get(activeId);
    if (!entry) return;

    container.innerHTML = "";
    entry.term.open(container);
    const syncSize = () => {
      try {
        entry.fit.fit();
        void tauriBridge.pty.resize(activeId, entry.term.cols, entry.term.rows);
      } catch {
        // ignore layout race
      }
    };
    const raf = requestAnimationFrame(syncSize);
    const ro = new ResizeObserver(syncSize);
    ro.observe(container);
    entry.term.focus();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [activeId]);

  const closeTab = async (sessionId: string) => {
    await tauriBridge.pty.kill(sessionId).catch(() => {});
    const entry = termsRef.current.get(sessionId);
    entry?.term.dispose();
    termsRef.current.delete(sessionId);
    setTabs((prev) => {
      const remaining = prev.filter((t) => t.sessionId !== sessionId);
      if (activeIdRef.current === sessionId) {
        setActiveId(remaining[0]?.sessionId ?? null);
      }
      return remaining;
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-black">
      <div className="flex items-center gap-1 border-b border-border/70 bg-card px-2 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => (
            <div
              key={tab.sessionId}
              onClick={() => setActiveId(tab.sessionId)}
              className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[11.5px] ${
                activeId === tab.sessionId
                  ? "bg-white/[0.1] text-foreground"
                  : "text-muted-foreground hover:bg-white/[0.04]"
              }`}
            >
              <TerminalIcon className="h-3 w-3" />
              <span>{tab.title}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void closeTab(tab.sessionId);
                }}
                className="rounded hover:bg-white/10"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void spawnTab()}
          title="New terminal session"
          className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      <div ref={containerRef} className="min-h-0 flex-1 overflow-hidden bg-black" />
    </div>
  );
}

export function RightWorkbench() {
  const rightPanel = useAppStore((s) => s.rightPanel);
  const setRightPanel = useAppStore((s) => s.setRightPanel);
  const rightPanelMaximized = useAppStore((s) => s.rightPanelMaximized);
  const setRightPanelMaximized = useAppStore((s) => s.setRightPanelMaximized);
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);

  const [width, setWidth] = useState(520);

  if (!rightPanel) return null;

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
  const titles: Record<Exclude<typeof rightPanel, null>, string> = {
    files: "Workspace Files & Previewer",
    diff: "Source Control & Diffs",
    terminal: "Terminal (portable-pty)",
    preview: "Live Browser & Sandbox Preview",
    github: "GitHub Pull Requests & Issues",
    subagents: "Subagents Lineage",
    artifacts: "Antigravity Artifacts & Plans",
    tasks: "Background Tasks & Timers",
  };

  const startResize = (e: React.MouseEvent) => {
    if (rightPanelMaximized) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const onMove = (ev: MouseEvent) => {
      setWidth(Math.max(360, Math.min(1300, startW - (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <aside
      style={rightPanelMaximized ? undefined : { width }}
      className={`relative flex h-full flex-col border-l border-border bg-background ${
        rightPanelMaximized ? "min-w-0 flex-1" : "shrink-0"
      }`}
    >
      {/* Left resize handle */}
      {!rightPanelMaximized && (
        <div
          onMouseDown={startResize}
          className="absolute bottom-0 left-0 top-0 z-20 w-1 cursor-col-resize bg-transparent transition-colors hover:bg-primary/45"
        />
      )}

      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border/70 px-3">
        <span className="text-[12px] font-medium text-foreground">{titles[rightPanel]}</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setRightPanelMaximized(!rightPanelMaximized)}
            title={rightPanelMaximized ? "Restore split view" : "Maximize panel"}
            className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
          >
            {rightPanelMaximized ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setRightPanel(null)}
            title="Close panel"
            className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {rightPanel === "files" && <FilesPanel rootPath={activeProject?.path ?? null} />}
      {rightPanel === "diff" && <DiffPanel rootPath={activeProject?.path ?? null} />}
      {rightPanel === "terminal" && <TerminalPanel rootPath={activeProject?.path ?? null} />}
      {rightPanel === "preview" && <PreviewPanel />}
      {rightPanel === "github" && <GitHubWorkPanel rootPath={activeProject?.path ?? null} />}
      {rightPanel === "subagents" && <SubagentsLineagePanel />}
      {rightPanel === "artifacts" && <ArtifactsWorkbenchPanel />}
      {rightPanel === "tasks" && <BackgroundTasksPanel rootPath={activeProject?.path ?? null} />}
    </aside>
  );
}
