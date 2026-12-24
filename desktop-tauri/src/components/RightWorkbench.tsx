import { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import {
  Check,
  ChevronRight,
  Copy,
  File,
  Folder,
  GitBranch,
  GitCommit,
  Plus,
  RefreshCw,
  RotateCcw,
  Terminal as TerminalIcon,
  X,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import type { FileEntry, FileRevisionEntity } from "@/types";

function FilesPanel({ rootPath }: { rootPath: string | null }) {
  const [currentDir, setCurrentDir] = useState(rootPath ?? "");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [selectedFile, setSelectedFile] = useState<{ path: string; content: string } | null>(null);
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
    try {
      const res = await tauriBridge.files.readFile(entry.path);
      setSelectedFile({ path: entry.path, content: res.content });
    } catch (e) {
      setError(String(e));
    }
  };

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
          <div className="flex items-center justify-between border-b border-border/70 bg-card px-3 py-1.5 text-[11.5px]">
            <span className="truncate font-mono text-foreground">{selectedFile.path}</span>
            <button
              type="button"
              onClick={() => setSelectedFile(null)}
              className="rounded p-1 text-muted-foreground hover:bg-white/10 hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <pre className="min-h-0 flex-1 overflow-auto bg-[#060608] p-3 font-mono text-[11.5px] leading-relaxed text-foreground/90">
            {selectedFile.content}
          </pre>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {entries.map((entry) => (
            <button
              key={entry.path}
              type="button"
              onClick={() => void openFile(entry)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-foreground/85 transition-colors hover:bg-white/[0.06]"
            >
              {entry.isDir ? (
                <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              ) : (
                <File className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className="min-w-0 flex-1 truncate">{entry.name}</span>
              {entry.isDir && <ChevronRight className="h-3 w-3 text-muted-foreground/60" />}
            </button>
          ))}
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

              {/* Changed files list */}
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

              {/* Unified Diff Viewer */}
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
                      <div key={i} className={`whitespace-pre px-1.5 ${cls}`}>
                        {line || " "}
                      </div>
                    );
                  })
                ) : (
                  <div className="p-2 text-muted-foreground">Working tree clean.</div>
                )}
              </div>

              {/* Quick Commit Footer */}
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
        fontFamily: settings?.appearance.terminalFont || "JetBrains Mono, Cascadia Code, Consolas, monospace",
        fontSize: 12.5,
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

  // Subscribe to Rust PTY events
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

  // Spawn initial PTY on mount
  useEffect(() => {
    if (tabs.length === 0) {
      void spawnTab();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mount active xterm instance and sync resize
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
  const projects = useAppStore((s) => s.projects);
  const activeProjectId = useAppStore((s) => s.activeProjectId);

  if (!rightPanel) return null;

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
  const titles: Record<Exclude<typeof rightPanel, null>, string> = {
    files: "Workspace Files",
    diff: "Source Control & Diffs",
    terminal: "Terminal (portable-pty)",
  };

  return (
    <aside className="flex h-full w-[440px] shrink-0 flex-col border-l border-border bg-background">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border/70 px-3">
        <span className="text-[12px] font-medium text-foreground">{titles[rightPanel]}</span>
        <button
          type="button"
          onClick={() => setRightPanel(null)}
          className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {rightPanel === "files" && <FilesPanel rootPath={activeProject?.path ?? null} />}
      {rightPanel === "diff" && <DiffPanel rootPath={activeProject?.path ?? null} />}
      {rightPanel === "terminal" && <TerminalPanel rootPath={activeProject?.path ?? null} />}
    </aside>
  );
}
