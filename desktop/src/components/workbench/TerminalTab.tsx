import React, { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import {
  AlertTriangle,
  CheckCircle2,
  Columns2,
  Download,
  Eraser,
  ExternalLink,
  Hand,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from "lucide-react";
import {
  type BgShellJobInfo,
  LINUX_PACKAGE_PACKS,
  type LinuxBootstrapState,
  type LinuxPackagePackId,
} from "@shared/types/settings";
import { t } from "@/i18n/dict";
import { useWorkstationStore } from "@/store/useWorkstationStore";

interface PtySessionMeta {
  id: string;
  label: string;
  shellProfile: string;
  cwd: string;
  handoverPending?: boolean;
  handoverPrompt?: string;
}

const SHELL_PROFILES: Array<{ id: string; label: string }> = [
  { id: "linux", label: "Linux (Alpine)" },
  { id: "pwsh", label: "PowerShell" },
  { id: "wsl", label: "WSL" },
  { id: "bash", label: "Git Bash" },
  { id: "cmd", label: "CMD" },
];

const QUICK_KEYS: Array<{ label: string; seq: string; title: string }> = [
  { label: "Ctrl+C", seq: "\x03", title: "SIGINT (Interrupt)" },
  { label: "Ctrl+D", seq: "\x04", title: "EOF" },
  { label: "Ctrl+L", seq: "\x0c", title: "Clear screen" },
  { label: "ESC", seq: "\x1b", title: "Escape" },
  { label: "TAB", seq: "\t", title: "Autocomplete" },
];

const PACK_IDS: LinuxPackagePackId[] = ["BASE_CLI", "PYTHON_DEV", "NODE_JS", "BUILD_SSH"];

const FILE_LINE_REGEX = /([a-zA-Z0-9_./\\-]+\.(?:ts|tsx|js|jsx|rs|py|go|cpp|c|h|hpp|json|css|html|md|lua)):(\d+)(?::(\d+))?/g;

const XTermPane: React.FC<{
  sessionId: string;
  codeFont: string;
  workspaceRoot: string;
  clearTick: number;
  onOpenFile: (fp: string) => void;
}> = ({ sessionId, codeFont, workspaceRoot, clearTick, onOpenFile }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);

  useEffect(() => {
    if (clearTick > 0) {
      termRef.current?.clear();
    }
  }, [clearTick]);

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
    const timer = setTimeout(doFit, 60);

    return () => {
      clearTimeout(timer);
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
  const locale = useWorkstationStore((s) => s.settings?.ui.locale ?? "ru");
  const defaultShell = useWorkstationStore((s) => s.settings?.tools.access.defaultShell ?? "pwsh");
  const codeFont = useWorkstationStore((s) => s.settings?.ui.codeFontFamily ?? "JetBrains Mono");
  const openFileInWorkbench = useWorkstationStore((s) => s.openFileInWorkbench);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [sessions, setSessions] = useState<PtySessionMeta[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [splitId, setSplitId] = useState<string | null>(null);
  const [shellChoice, setShellChoice] = useState<string>(defaultShell);
  const [clearTick, setClearTick] = useState(0);

  // Embedded Linux & inline `apk add` package sheet state
  const [linuxState, setLinuxState] = useState<LinuxBootstrapState | null>(null);
  const [showPkgSheet, setShowPkgSheet] = useState(false);
  const [selectedPacks, setSelectedPacks] = useState<LinuxPackagePackId[]>(["BASE_CLI", "PYTHON_DEV"]);
  const [customPkgInput, setCustomPkgInput] = useState("");
  const [installingRawPkg, setInstallingRawPkg] = useState(false);
  const [rawPkgOutput, setRawPkgOutput] = useState<string | null>(null);
  const [bgJobs, setBgJobs] = useState<BgShellJobInfo[]>([]);

  const activeFolder = folders.find((f) => f.id === activeFolderId);
  const workspaceRoot = activeFolder?.worktreePath || activeFolder?.workspacePath || "";

  const spawnTerminal = async (shellOverride?: string, autoCommand?: string, asSplit = false) => {
    const profile = shellOverride || shellChoice;
    const created = await window.kx3.pty.create(workspaceRoot, profile);
    const meta: PtySessionMeta = {
      id: created.id,
      label: autoCommand ? "kx3 TUI" : created.label || "shell",
      shellProfile: profile,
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

  const refreshBgJobs = async () => {
    try {
      const jobs = await window.kx3.pty.bgList(true);
      setBgJobs(jobs);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void window.kx3.pty.list().then((existing) => {
      if (existing.length > 0) {
        setSessions(
          existing.map((e) => ({
            id: e.id,
            label: e.label,
            shellProfile: e.label.toLowerCase().includes("alpine") ? "linux" : defaultShell,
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

    void window.kx3.linux.probe().then(setLinuxState).catch(() => undefined);
    void refreshBgJobs();

    const offHandover = window.kx3.pty.onHandover((payload) => {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === payload.id
            ? { ...s, handoverPending: payload.pending, handoverPrompt: payload.prompt }
            : s,
        ),
      );
    });
    const offLinux = window.kx3.linux.onStateChanged((st) => setLinuxState(st));

    return () => {
      offHandover();
      offLinux();
    };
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

  const handleSelectProfile = async (profileId: string) => {
    setShellChoice(profileId);
    if (profileId === "linux" && linuxState && !linuxState.capabilities.alpineDistroInstalled) {
      setShowPkgSheet(true);
      return;
    }
    await spawnTerminal(profileId);
  };

  const handleRestartActive = async () => {
    if (!activeSession) {
      await spawnTerminal(shellChoice);
      return;
    }
    const prevProfile = activeSession.shellProfile || shellChoice;
    await closeTab(activeSession.id);
    await spawnTerminal(prevProfile);
  };

  const handleClearActive = () => {
    setClearTick((v) => v + 1);
    if (activeId) {
      void window.kx3.pty.write(activeId, "\x0c");
    }
  };

  const togglePack = (packId: LinuxPackagePackId) => {
    setSelectedPacks((prev) => (prev.includes(packId) ? prev.filter((p) => p !== packId) : [...prev, packId]));
  };

  const handleInstallLinux = async () => {
    const res = linuxState?.capabilities.alpineDistroInstalled
      ? await window.kx3.linux.installPacks(selectedPacks)
      : await window.kx3.linux.install(selectedPacks);
    setLinuxState(res.state);
    if (res.ok) {
      showToast(t(locale, "linuxReady"));
      await spawnTerminal("linux");
    } else if (res.error) {
      showToast(res.error);
    }
  };

  const handleInstallRawPackages = async () => {
    const pkgs = customPkgInput
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (pkgs.length === 0) return;
    setInstallingRawPkg(true);
    setRawPkgOutput(null);
    try {
      const res = await window.kx3.linux.installRawPackages(pkgs);
      setRawPkgOutput(res.output || res.error || (res.ok ? `Installed (${res.manager})` : "Failed"));
      if (res.ok) {
        setCustomPkgInput("");
        showToast(`Installed (${res.manager}): ${pkgs.join(", ")}`);
      } else {
        showToast(res.error ?? `Package install failed (${res.manager})`);
      }
    } finally {
      setInstallingRawPkg(false);
    }
  };

  const handleRemoveAlpine = async () => {
    const res = await window.kx3.linux.remove();
    setLinuxState(res.state);
    showToast("InvokerKX3-Alpine removed");
  };

  const alpineReady = Boolean(linuxState?.capabilities.alpineDistroInstalled);
  const activeBgCount = bgJobs.filter((j) => j.running).length;

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-[#08080A]">
      {/* Row 1: Herdr / Crush Multiplexer Session Tabs + Global Actions */}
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
                if (!r.ok && r.error) showToast(r.error);
              })
            }
            className="kx-btn-active flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium"
            title="kx3 CLI Window"
          >
            <ExternalLink size={10} />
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

      {/* Row 2: Shell Profile Switcher Pills (Linux Alpine / PowerShell / WSL / Git Bash / CMD) */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--kx-hairline)] bg-[#0A0A0D] px-2 py-1 text-[10.5px]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {SHELL_PROFILES.map((prof) => {
            const active = shellChoice === prof.id;
            return (
              <button
                key={prof.id}
                onClick={() => void handleSelectProfile(prof.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono transition ${
                  active
                    ? "border-[var(--kx-primary)]/50 bg-[var(--kx-primary-container)]/50 text-[var(--kx-primary)]"
                    : "border-transparent bg-white/[0.03] text-[var(--kx-text-muted)] hover:bg-white/[0.07] hover:text-[var(--kx-text)]"
                }`}
              >
                {prof.id === "linux" && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      linuxState?.busy ? "animate-pulse bg-sky-400" : alpineReady ? "bg-emerald-400" : "bg-amber-400/80"
                    }`}
                  />
                )}
                <span>{prof.label}</span>
              </button>
            );
          })}
        </div>

        {linuxState?.busy && (
          <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-sky-300">
            <Loader2 size={10} className="animate-spin" />
            <span className="max-w-[180px] truncate">{linuxState.statusLine}</span>
          </div>
        )}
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
              clearTick={clearTick}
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
              clearTick={clearTick}
              onOpenFile={openFileInWorkbench}
            />
          </div>
        )}
      </div>

      {/* Bottom Quick-Keys & Control Bar */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--kx-hairline)] bg-[#0C0C0F] px-2 py-1 text-[10.5px]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {QUICK_KEYS.map((qk) => (
            <button
              key={qk.label}
              disabled={!activeId}
              onClick={() => activeId && void window.kx3.pty.write(activeId, qk.seq)}
              title={qk.title}
              className="shrink-0 rounded border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono font-semibold text-zinc-200 transition hover:border-[var(--kx-primary)]/45 hover:bg-white/[0.1] disabled:opacity-35"
            >
              {qk.label}
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            onClick={handleClearActive}
            className="flex items-center gap-1 rounded border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-zinc-300 hover:bg-white/[0.08]"
            title={t(locale, "linuxQuickClear")}
          >
            <Eraser size={11} />
            <span className="hidden sm:inline">{t(locale, "linuxQuickClear")}</span>
          </button>
          <button
            onClick={() => void handleRestartActive()}
            className="flex items-center gap-1 rounded border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-zinc-300 hover:bg-white/[0.08]"
            title={t(locale, "linuxQuickRestart")}
          >
            <RefreshCw size={11} />
            <span className="hidden sm:inline">{t(locale, "linuxQuickRestart")}</span>
          </button>
          <button
            onClick={() => {
              setShowPkgSheet((v) => !v);
              void window.kx3.linux.probe().then(setLinuxState).catch(() => undefined);
              void refreshBgJobs();
            }}
            className={`flex items-center gap-1 rounded border px-2 py-0.5 font-medium transition ${
              showPkgSheet
                ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                : "border-white/[0.1] bg-white/[0.05] text-zinc-200 hover:border-[var(--kx-primary)]/50"
            }`}
          >
            <Package size={11} />
            <span>{t(locale, "linuxQuickPackages")}</span>
            {activeBgCount > 0 && (
              <span className="rounded bg-emerald-500/25 px-1 font-mono text-[9.5px] text-emerald-300">
                {activeBgCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Inline Alpine Linux Environment, apk add Package Sheet & bg_shell Drawer */}
      {showPkgSheet && (
        <div className="absolute inset-x-0 bottom-8 top-16 z-30 flex flex-col overflow-hidden border-t border-[var(--kx-primary)]/35 bg-[#0D0D11]/98 backdrop-blur-md">
          <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--kx-text)]">
              <TerminalIcon size={14} className="text-[var(--kx-primary)]" />
              <span>{t(locale, "linuxPackagesTitle")}</span>
            </div>
            <button
              onClick={() => setShowPkgSheet(false)}
              className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-white"
            >
              <X size={14} />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
            {/* Alpine WSL2 Status Card */}
            <div className="space-y-2.5 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.03] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 font-semibold text-[var(--kx-text)]">
                    <span>{t(locale, "linuxEnvTitle")}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                        alpineReady
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {alpineReady ? t(locale, "linuxReady") : t(locale, "linuxNotInstalled")}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                    {linuxState?.statusLine || "Probing Windows WSL2…"}
                    {linuxState?.activeMirror && ` · ${linuxState.activeMirror}`}
                  </div>
                </div>
                {alpineReady && (
                  <button
                    disabled={linuxState?.busy}
                    onClick={() => void handleRemoveAlpine()}
                    className="flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[10.5px] text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 size={11} />
                    <span>{t(locale, "linuxRemoveBtn")}</span>
                  </button>
                )}
              </div>

              {/* WSL2 disabled guidance + 1-click Admin Enable */}
              {linuxState && !linuxState.capabilities.wsl2Enabled && (
                <div className="space-y-2 rounded-lg border border-amber-400/35 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                  <div className="flex items-start gap-2">
                    <ShieldAlert size={14} className="mt-0.5 shrink-0 text-amber-300" />
                    <span>{t(locale, "linuxWslDisabled")}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() =>
                        void window.kx3.linux.launchWslEnableElevated().then((r) => {
                          showToast(r.ok ? `Launched: ${r.command}` : r.error ?? "Failed to launch WSL installer");
                        })
                      }
                      className="rounded-md bg-amber-400 px-2.5 py-1 font-semibold text-black hover:brightness-110"
                    >
                      {t(locale, "linuxEnableWslBtn")}
                    </button>
                    {(linuxState.capabilities.gitBashPath || linuxState.capabilities.msys2BashPath) && (
                      <button
                        onClick={() => {
                          setShowPkgSheet(false);
                          void spawnTerminal("bash");
                        }}
                        className="rounded-md border border-white/20 px-2.5 py-1 text-zinc-100 hover:bg-white/10"
                      >
                        Use Git Bash Fallback
                      </button>
                    )}
                    <code className="rounded bg-black/50 px-1.5 py-0.5 font-mono text-[10px] text-amber-100">
                      {linuxState.capabilities.enableWslCommand}
                    </code>
                  </div>
                </div>
              )}

              {/* Library Packs Grid */}
              <div className="grid gap-1.5 sm:grid-cols-2">
                {PACK_IDS.map((pid) => {
                  const spec = LINUX_PACKAGE_PACKS[pid];
                  const checked = selectedPacks.includes(pid);
                  const already = linuxState?.installedPacks.includes(pid);
                  return (
                    <label
                      key={pid}
                      className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 transition ${
                        checked
                          ? "border-[var(--kx-primary)]/50 bg-[var(--kx-primary-container)]/30"
                          : "border-[var(--kx-hairline)] bg-black/30 hover:border-white/20"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePack(pid)}
                        className="mt-0.5 accent-[var(--kx-primary)]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1 font-medium text-[var(--kx-text)]">
                          <span>{spec.label}</span>
                          {already && <CheckCircle2 size={12} className="text-emerald-400" />}
                        </div>
                        <div className="truncate font-mono text-[10px] text-[var(--kx-text-muted)]">{spec.description}</div>
                      </div>
                    </label>
                  );
                })}
              </div>

              {/* Progress + Log tail */}
              {linuxState?.busy && (
                <div className="space-y-1">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${Math.max(5, Math.round(linuxState.progress * 100))}%`, background: "var(--kx-primary)" }}
                    />
                  </div>
                  <div className="font-mono text-[10px] text-sky-300">{linuxState.statusLine}</div>
                </div>
              )}
              {linuxState?.logTail && (
                <pre className="max-h-24 overflow-y-auto rounded-lg bg-black/55 p-2 font-mono text-[10px] text-zinc-300">
                  {linuxState.logTail}
                </pre>
              )}
              {linuxState?.error && (
                <div className="flex items-start gap-1.5 text-[11px] text-rose-300">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                  <span>{linuxState.error}</span>
                </div>
              )}

              <button
                disabled={Boolean(linuxState?.busy)}
                onClick={() => void handleInstallLinux()}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition hover:brightness-110 disabled:opacity-45"
                style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
              >
                {linuxState?.busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                <span>
                  {linuxState?.busy
                    ? t(locale, "linuxInstalling")
                    : alpineReady
                      ? t(locale, "linuxInstallPacksBtn")
                      : t(locale, "linuxInstallBtn")}
                </span>
              </button>
            </div>

            {/* Inline `apk add` / raw package installer */}
            <div className="space-y-2 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.03] p-3.5">
              <div className="font-semibold text-[var(--kx-text)]">apk add / apt / winget</div>
              <div className="flex items-center gap-2">
                <input
                  value={customPkgInput}
                  onChange={(e) => setCustomPkgInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleInstallRawPackages();
                  }}
                  placeholder={t(locale, "linuxApkPlaceholder")}
                  className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/45 px-2.5 py-1.5 font-mono text-xs text-[var(--kx-text)] outline-none"
                />
                <button
                  disabled={installingRawPkg || Boolean(linuxState?.busy) || !customPkgInput.trim()}
                  onClick={() => void handleInstallRawPackages()}
                  className="flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold disabled:opacity-40"
                  style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                >
                  {installingRawPkg ? <Loader2 size={12} className="animate-spin" /> : <Package size={12} />}
                  <span>{t(locale, "linuxApkInstallBtn")}</span>
                </button>
              </div>
              {rawPkgOutput && (
                <pre className="max-h-28 overflow-y-auto rounded-lg bg-black/55 p-2 font-mono text-[10px] text-zinc-300">
                  {rawPkgOutput}
                </pre>
              )}
            </div>

            {/* Active Background Shell Jobs (`bg_shell`) */}
            <div className="space-y-2 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.03] p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--kx-text)]">
                  {t(locale, "linuxBgJobsTitle")} ({bgJobs.length})
                </span>
                <button
                  onClick={() => void refreshBgJobs()}
                  className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-white"
                >
                  <RefreshCw size={11} />
                </button>
              </div>
              {bgJobs.length === 0 ? (
                <div className="text-[11px] text-[var(--kx-text-muted)]">{t(locale, "linuxBgEmpty")}</div>
              ) : (
                <div className="space-y-1.5">
                  {bgJobs.map((job) => (
                    <div
                      key={job.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--kx-hairline)] bg-black/35 px-2.5 py-1.5 font-mono text-[10.5px]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[var(--kx-text)]">
                          <span className={job.running ? "text-emerald-400" : "text-zinc-500"}>
                            [{job.running ? "RUN" : `EXIT ${job.exitCode ?? 0}`}]
                          </span>{" "}
                          ({job.mode}) {job.command}
                        </div>
                        {job.outputTail && (
                          <div className="truncate text-[10px] text-[var(--kx-text-muted)]">{job.outputTail}</div>
                        )}
                      </div>
                      {job.running && (
                        <button
                          onClick={() => void window.kx3.pty.bgStop(job.id).then(refreshBgJobs)}
                          className="flex shrink-0 items-center gap-1 rounded bg-rose-500/20 px-2 py-0.5 text-rose-300 hover:bg-rose-500/35"
                        >
                          <Square size={9} />
                          <span>{t(locale, "stop")}</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
