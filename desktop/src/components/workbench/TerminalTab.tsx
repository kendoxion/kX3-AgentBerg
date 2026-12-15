import React, { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Columns2, ExternalLink, Hand, Plus, Sparkles, X } from "lucide-react";
import { useWorkstationStore } from "@/store/useWorkstationStore";

interface PtySessionMeta {
  id: string;
  label: string;
  cwd: string;
  handoverPending?: boolean;
  handoverPrompt?: string;
}

const FILE_LINE_REGEX = /([a-zA-Z0-9_./\\-]+\.(?:ts|tsx|js|jsx|rs|py|go|cpp|c|h|hpp|json|css|html|md|lua)):(\d+)(?::(\d+))?/g;

const XTermPane: React.FC<{
  sessionId: string;
  codeFont: string;
  workspaceRoot: string;
  onOpenFile: (fp: string) => void;
}> = ({ sessionId, codeFont, workspaceRoot, onOpenFile }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.innerHTML = "";

    const term = new XTerm({
      cursorBlink: true,
      fontFamily: `"${codeFont || "JetBrains Mono"}", "JetBrains Mono", Consolas, monospace`,
      fontSize: 12.5,
      lineHeight: 1.35,
      theme: {
        background: "#08080A",
        foreground: "#F4F4F6",
        cursor: "#A78BFA",
        selectionBackground: "rgba(167,139,250,0.28)",
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon((_ev, uri) => void window.kx3.window.openExternal(uri)));

    // Clickable file:line:col links jumping straight into Monaco EditorDiffTab
    term.registerLinkProvider({
      provideLinks(lineNumber, callback) {
        const line = term.buffer.active.getLine(lineNumber - 1)?.translateToString(true) ?? "";
        const links: Array<{
          range: { start: { x: number; y: number }; end: { x: number; y: number } };
          text: string;
          activate: () => void;
        }> = [];
        FILE_LINE_REGEX.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = FILE_LINE_REGEX.exec(line)) !== null) {
          const rawFile = m[1];
          links.push({
            range: {
              start: { x: m.index + 1, y: lineNumber },
              end: { x: m.index + m[0].length + 1, y: lineNumber },
            },
            text: m[0],
            activate: () => {
              const target = /^[a-zA-Z]:[\\/]|^\//.test(rawFile)
                ? rawFile
                : workspaceRoot
                  ? `${workspaceRoot.replace(/[\\/]+$/, "")}/${rawFile}`
                  : rawFile;
              onOpenFile(target);
            },
          });
        }
        callback(links);
      },
    });

    term.open(host);
    // Activate GPU WebGL renderer with graceful fallback to Canvas if WebGL context drops
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      term.loadAddon(webgl);
    } catch {
      // Canvas renderer remains active automatically
    }

    termRef.current = term;
    fitRef.current = fit;

    // Replay buffered scrollback from persistent PtyManager daemon
    void window.kx3.pty.attach(sessionId).then((res) => {
      if (res?.replay) term.write(res.replay);
    });

    const disposable = term.onData((data) => void window.kx3.pty.write(sessionId, data));
    const offData = window.kx3.pty.onData(({ id, data }) => {
      if (id === sessionId) term.write(data);
    });
    const offExit = window.kx3.pty.onExit(({ id, exitCode }) => {
      if (id === sessionId) term.writeln(`\r\n\x1b[38;2;142;142;154m[process exited with code ${exitCode}]\x1b[0m`);
    });

    const doFit = () => {
      try {
        fit.fit();
        void window.kx3.pty.resize(sessionId, term.cols, term.rows);
      } catch {
        // ignore layout race
      }
    };
    const ro = new ResizeObserver(doFit);
    ro.observe(host);
    const t = setTimeout(doFit, 60);

    return () => {
      clearTimeout(t);
      ro.disconnect();
      disposable.dispose();
      offData();
      offExit();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [sessionId, codeFont, workspaceRoot, onOpenFile]);

  return <div ref={hostRef} className="h-full w-full overflow-hidden p-1" />;
};

export const TerminalTab: React.FC = () => {
  const folders = useWorkstationStore((s) => s.folders);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const defaultShell = useWorkstationStore((s) => s.settings?.tools.access.defaultShell ?? "pwsh");
  const codeFont = useWorkstationStore((s) => s.settings?.ui.codeFontFamily ?? "JetBrains Mono");
  const openFileInWorkbench = useWorkstationStore((s) => s.openFileInWorkbench);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [sessions, setSessions] = useState<PtySessionMeta[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [splitId, setSplitId] = useState<string | null>(null);
  const [shellChoice, setShellChoice] = useState<string>(defaultShell);

  const activeFolder = folders.find((f) => f.id === activeFolderId);
  const workspaceRoot = activeFolder?.worktreePath || activeFolder?.workspacePath || "";

  const spawnTerminal = async (shellOverride?: string, autoCommand?: string, asSplit = false) => {
    const created = await window.kx3.pty.create(workspaceRoot, shellOverride || shellChoice);
    const meta: PtySessionMeta = {
      id: created.id,
      label: autoCommand ? "kx3 TUI" : created.label || "shell",
      cwd: created.cwd,
    };
    setSessions((prev) => [...prev, meta]);
    if (asSplit && activeId) {
      setSplitId(created.id);
    } else {
      setActiveId(created.id);
    }
    if (autoCommand) {
      setTimeout(() => void window.kx3.pty.write(created.id, `${autoCommand}\r`), 350);
    }
  };

  useEffect(() => {
    void window.kx3.pty.list().then((existing) => {
      if (existing.length > 0) {
        setSessions(
          existing.map((e) => ({
            id: e.id,
            label: e.label,
            cwd: e.cwd,
            handoverPending: e.handoverPending,
            handoverPrompt: e.handoverPrompt,
          })),
        );
        setActiveId(existing[0].id);
      } else {
        void spawnTerminal();
      }
    });

    const offHandover = window.kx3.pty.onHandover((payload) => {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === payload.id
            ? { ...s, handoverPending: payload.pending, handoverPrompt: payload.prompt }
            : s,
        ),
      );
    });
    return () => offHandover();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const closeTab = async (id: string) => {
    await window.kx3.pty.kill(id);
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeId === id) setActiveId(next[next.length - 1]?.id ?? null);
      if (splitId === id) setSplitId(null);
      return next;
    });
  };

  const activeSession = sessions.find((s) => s.id === activeId);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#08080A]">
      {/* Herdr / Crush Multiplexer Toolbar */}
      <div className="flex items-center justify-between gap-1 border-b border-[var(--kx-hairline)] bg-[#0C0C0F] px-2 py-1 text-xs">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {sessions.map((s) => (
            <div
              key={s.id}
              onClick={() => setActiveId(s.id)}
              className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[11px] transition ${
                s.id === activeId
                  ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                  : s.id === splitId
                    ? "bg-white/[0.08] text-[var(--kx-secondary)]"
                    : "text-[var(--kx-text-muted)] hover:bg-white/[0.05]"
              }`}
            >
              {s.handoverPending && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />}
              <span>{s.label}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  void closeTab(s.id);
                }}
                className="opacity-60 hover:opacity-100"
              >
                <X size={10} />
              </button>
            </div>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <select
            value={shellChoice}
            onChange={(e) => setShellChoice(e.target.value)}
            className="rounded border border-[var(--kx-hairline)] bg-black/50 px-1.5 py-0.5 font-mono text-[10px] text-[var(--kx-text-muted)] outline-none"
          >
            <option value="pwsh" className="bg-[#111]">pwsh</option>
            <option value="bash" className="bg-[#111]">bash</option>
            <option value="cmd" className="bg-[#111]">cmd</option>
            <option value="wsl" className="bg-[#111]">wsl</option>
          </select>

          <button
            onClick={() => void spawnTerminal(shellChoice, "kx3", false)}
            className="flex items-center gap-1 rounded border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/40 px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--kx-primary)] hover:bg-[var(--kx-primary-container)]/70"
            title="Launch native kx3 Terminal TUI inside embedded pane"
          >
            <Sparkles size={10} />
            <span>kx3</span>
          </button>

          <button
            onClick={() =>
              void window.kx3.pty.openStandaloneCli(workspaceRoot || ".").then((r) => {
                showToast(r.ok ? "Standalone Fast kx3 CLI window opened" : r.error ?? "Failed to open CLI");
              })
            }
            className="kx-iridescent-pill flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-semibold text-white hover:brightness-110"
            title="Pop out standalone fast kx3 CLI window (zero-overhead streaming)"
          >
            <ExternalLink size={10} className="text-rose-400" />
            <span>CLI Window</span>
          </button>

          <button
            onClick={() => {
              if (splitId) setSplitId(null);
              else void spawnTerminal(shellChoice, undefined, true);
            }}
            className={`rounded p-1 transition ${
              splitId ? "bg-[var(--kx-secondary)]/20 text-[var(--kx-secondary)]" : "text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-white"
            }`}
            title={splitId ? "Close split pane" : "Split terminal pane"}
          >
            <Columns2 size={12} />
          </button>

          <button
            onClick={() =>
              void window.kx3.pty.openExternalTerminal(workspaceRoot, shellChoice).then((r) => {
                if (!r.ok && r.error) showToast(r.error);
              })
            }
            className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-white"
            title="Open Windows Terminal in active workspace"
          >
            <ExternalLink size={12} />
          </button>

          <button
            onClick={() => void spawnTerminal()}
            className="flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-white"
            title="New PTY Terminal"
          >
            <Plus size={12} />
          </button>
        </div>
      </div>

      {/* Crush-Style Interactive Handover Banner */}
      {activeSession?.handoverPending && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/12 px-3 py-1.5 text-[11px] text-amber-200">
          <div className="flex min-w-0 items-center gap-2">
            <Hand size={13} className="shrink-0 text-amber-300" />
            <span className="truncate">
              Interactive prompt detected — type directly below, then hand control back to the agent.
            </span>
          </div>
          <button
            onClick={() => void window.kx3.pty.handBackToAgent(activeSession.id)}
            className="shrink-0 rounded-md bg-amber-400 px-2.5 py-0.5 text-[11px] font-semibold text-black hover:brightness-110"
          >
            Hand Back to Agent
          </button>
        </div>
      )}

      {/* Single or Split Multiplexed Panes */}
      <div className={`flex flex-1 overflow-hidden ${splitId ? "divide-x divide-[var(--kx-hairline)]" : ""}`}>
        {activeId && (
          <div className="h-full min-w-0 flex-1 overflow-hidden">
            <XTermPane
              sessionId={activeId}
              codeFont={codeFont}
              workspaceRoot={workspaceRoot}
              onOpenFile={openFileInWorkbench}
            />
          </div>
        )}
        {splitId && splitId !== activeId && (
          <div className="h-full min-w-0 flex-1 overflow-hidden">
            <XTermPane
              sessionId={splitId}
              codeFont={codeFont}
              workspaceRoot={workspaceRoot}
              onOpenFile={openFileInWorkbench}
            />
          </div>
        )}
      </div>
    </div>
  );
};
