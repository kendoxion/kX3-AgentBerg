import React, { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Plus, X } from "lucide-react";
import { useWorkstationStore } from "@/store/useWorkstationStore";

interface PtySessionMeta {
  id: string;
  label: string;
  cwd: string;
}

export const TerminalTab: React.FC = () => {
  const folders = useWorkstationStore((s) => s.folders);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const defaultShell = useWorkstationStore((s) => s.settings?.tools.access.defaultShell ?? "pwsh");

  const [sessions, setSessions] = useState<PtySessionMeta[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const xtermsRef = useRef<Map<string, { term: XTerm; fit: FitAddon }>>(new Map());

  const activeFolder = folders.find((f) => f.id === activeFolderId);

  const spawnTerminal = async () => {
    const cwd = activeFolder?.worktreePath || activeFolder?.workspacePath || "";
    const created = await window.kx3.pty.create(cwd, defaultShell);
    const meta: PtySessionMeta = {
      id: created.id,
      label: created.shell.split(/[\\/]/).pop()?.replace(/\.exe$/i, "") || "shell",
      cwd: created.cwd,
    };
    setSessions((prev) => [...prev, meta]);
    setActiveId(created.id);
  };

  useEffect(() => {
    const offData = window.kx3.pty.onData(({ id, data }) => {
      xtermsRef.current.get(id)?.term.write(data);
    });
    const offExit = window.kx3.pty.onExit(({ id, exitCode }) => {
      xtermsRef.current.get(id)?.term.writeln(`\r\n[process exited with code ${exitCode}]`);
    });
    return () => {
      offData();
      offExit();
    };
  }, []);

  useEffect(() => {
    if (sessions.length === 0) {
      void spawnTerminal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!activeId || !containerRef.current) return;
    const host = containerRef.current;
    host.innerHTML = "";

    let entry = xtermsRef.current.get(activeId);
    if (!entry) {
      const term = new XTerm({
        cursorBlink: true,
        fontFamily: "JetBrains Mono, Consolas, monospace",
        fontSize: 12.5,
        theme: {
          background: "#050508",
          foreground: "#F4EFE6",
          cursor: "#F2C96B",
          selectionBackground: "rgba(242,201,107,0.28)",
        },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.onData((data) => void window.kx3.pty.write(activeId, data));
      entry = { term, fit };
      xtermsRef.current.set(activeId, entry);
      term.open(host);
    } else if (entry.term.element) {
      host.appendChild(entry.term.element);
    }

    const doFit = () => {
      if (!entry) return;
      try {
        entry.fit.fit();
        void window.kx3.pty.resize(activeId, entry.term.cols, entry.term.rows);
      } catch {
        // ignore layout race
      }
    };
    const ro = new ResizeObserver(doFit);
    ro.observe(host);
    setTimeout(doFit, 60);
    return () => ro.disconnect();
  }, [activeId]);

  const closeTab = async (id: string) => {
    await window.kx3.pty.kill(id);
    xtermsRef.current.get(id)?.term.dispose();
    xtermsRef.current.delete(id);
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeId === id) setActiveId(next[next.length - 1]?.id ?? null);
      return next;
    });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#050508]">
      <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] bg-black/40 px-2 py-1 text-xs">
        <div className="flex items-center gap-1 overflow-x-auto">
          {sessions.map((s) => (
            <div
              key={s.id}
              onClick={() => setActiveId(s.id)}
              className={`flex cursor-pointer items-center gap-1.5 rounded px-2 py-0.5 font-mono text-[11px] ${
                s.id === activeId ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)] hover:bg-white/[0.05]"
              }`}
            >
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
        <button
          onClick={() => void spawnTerminal()}
          className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-white"
          title="New PTY Terminal"
        >
          <Plus size={12} />
          <span>New</span>
        </button>
      </div>
      <div ref={containerRef} className="flex-1 overflow-hidden p-1.5" />
    </div>
  );
};
