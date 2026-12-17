import React, { useEffect, useState } from "react";
import {
  Activity,
  Archive,
  CalendarClock,
  Cpu,
  Globe,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Server,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import type {
  LinuxBootstrapState,
  LocalRuntimeStatus,
  TelegramBridgeStatus,
  WorkspaceCheckpointInfo,
} from "@shared/types/settings";
import { t } from "@/i18n/dict";
import { useWorkstationStore } from "@/store/useWorkstationStore";

type DiagTab = "net" | "logs" | "env";

export const MultitoolHubView: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const folders = useWorkstationStore((s) => s.folders);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const scheduledTasks = useWorkstationStore((s) => s.scheduledTasks);
  const navigate = useWorkstationStore((s) => s.navigate);
  const setWorkbenchOpen = useWorkstationStore((s) => s.setWorkbenchOpen);
  const setSetupWizardOpen = useWorkstationStore((s) => s.setSetupWizardOpen);
  const showToast = useWorkstationStore((s) => s.showToast);

  const locale = settings?.ui.locale ?? "ru";
  const activeWorkspace = folders.find((f) => f.id === activeFolderId)?.workspacePath ?? "";

  const [localStatus, setLocalStatus] = useState<LocalRuntimeStatus | null>(null);
  const [localModelCount, setLocalModelCount] = useState(0);
  const [linuxState, setLinuxState] = useState<LinuxBootstrapState | null>(null);
  const [tgStatus, setTgStatus] = useState<TelegramBridgeStatus | null>(null);
  const [ghStatus, setGhStatus] = useState<{ configured: boolean; masked: string }>({ configured: false, masked: "" });
  const [checkpoints, setCheckpoints] = useState<WorkspaceCheckpointInfo[]>([]);
  const [checkpointName, setCheckpointName] = useState("");
  const [cpBusy, setCpBusy] = useState(false);

  // GitHub PAT Modal
  const [ghModalOpen, setGhModalOpen] = useState(false);
  const [ghDraft, setGhDraft] = useState("");

  // Diagnostics panel
  const [diagTab, setDiagTab] = useState<DiagTab>("net");
  const [diagAction, setDiagAction] = useState<"lan_info" | "dns" | "tcp_port" | "tls_cert">("lan_info");
  const [diagHost, setDiagHost] = useState("api.github.com");
  const [diagPort, setDiagPort] = useState("443");
  const [diagOutput, setDiagOutput] = useState("");
  const [diagBusy, setDiagBusy] = useState(false);

  const [logSource, setLogSource] = useState<"events" | "app" | "both">("both");
  const [logChannel, setLogChannel] = useState<"Application" | "System">("Application");
  const [logQuery, setLogQuery] = useState("");
  const [logsOutput, setLogsOutput] = useState("");
  const [logsBusy, setLogsBusy] = useState(false);

  const [envMarkdown, setEnvMarkdown] = useState("");
  const [envBusy, setEnvBusy] = useState(false);

  const refreshAll = async () => {
    const [local, linux, tg, gh, cps] = await Promise.all([
      window.kx3.local.getState().catch(() => null),
      window.kx3.linux.getState().catch(() => null),
      window.kx3.telegram.getState().catch(() => null),
      window.kx3.multitool.getGithubStatus().catch(() => ({ configured: false, masked: "" })),
      window.kx3.multitool.listCheckpoints().catch(() => []),
    ]);
    if (local) {
      setLocalStatus(local.status);
      setLocalModelCount(local.models.length);
    }
    if (linux) setLinuxState(linux);
    if (tg) setTgStatus(tg.status);
    setGhStatus(gh);
    setCheckpoints(cps);
  };

  useEffect(() => {
    void refreshAll();
    const offTg = window.kx3.telegram.onStatusChanged(setTgStatus);
    const offLinux = window.kx3.linux.onStateChanged(setLinuxState);
    return () => {
      offTg();
      offLinux();
    };
  }, []);

  const runNetDiagnostic = async () => {
    setDiagBusy(true);
    try {
      const res = await window.kx3.multitool.runNetDiag({
        action: diagAction,
        host: diagHost.trim() || undefined,
        port: Number(diagPort) || 443,
      });
      setDiagOutput(res.output);
    } finally {
      setDiagBusy(false);
    }
  };

  const fetchSystemLogs = async () => {
    setLogsBusy(true);
    try {
      const res = await window.kx3.multitool.readSystemLogs({
        source: logSource,
        channel: logChannel,
        lines: 20,
        query: logQuery.trim() || undefined,
      });
      setLogsOutput(res.output);
    } finally {
      setLogsBusy(false);
    }
  };

  const fetchEnvStatus = async () => {
    setEnvBusy(true);
    try {
      const res = await window.kx3.multitool.getEnvStatus(activeWorkspace || null);
      setEnvMarkdown(res.markdown);
    } finally {
      setEnvBusy(false);
    }
  };

  const handleSaveCheckpoint = async () => {
    setCpBusy(true);
    try {
      const res = await window.kx3.multitool.saveCheckpoint(activeWorkspace, checkpointName.trim() || undefined);
      setCheckpoints(res.checkpoints);
      setCheckpointName("");
      showToast(res.message);
    } finally {
      setCpBusy(false);
    }
  };

  const handleRestoreCheckpoint = async (name: string) => {
    setCpBusy(true);
    try {
      const res = await window.kx3.multitool.restoreCheckpoint(activeWorkspace, name);
      showToast(res.message);
    } finally {
      setCpBusy(false);
    }
  };

  const handleDeleteCheckpoint = async (name: string) => {
    const res = await window.kx3.multitool.deleteCheckpoint(name);
    setCheckpoints(res.checkpoints);
  };

  const handleSaveGithubPat = async (tokenValue: string) => {
    const res = await window.kx3.multitool.saveGithubToken(tokenValue);
    setGhStatus({ configured: res.configured, masked: res.masked });
    setGhDraft("");
    setGhModalOpen(false);
    showToast(res.configured ? t(locale, "mtGithubConfigured") : t(locale, "mtGithubNotSet"));
  };

  const activeTasksCount = scheduledTasks.filter((tk) => tk.enabled).length;

  const tiles: Array<{
    id: string;
    title: string;
    badge: string;
    accent: string;
    icon: React.ReactNode;
    onClick: () => void;
  }> = [
    {
      id: "local-ai",
      title: t(locale, "mtLocalAiCard"),
      badge: localStatus?.llamaServerRunning
        ? `RUNNING · ${localModelCount} GGUF`
        : `${localModelCount} GGUF · ${localStatus?.recommendedBackend?.toUpperCase() ?? "CPU"}`,
      accent: "var(--kx-primary)",
      icon: <Cpu size={16} />,
      onClick: () => void navigate("local_ai"),
    },
    {
      id: "linux",
      title: t(locale, "mtLinuxCard"),
      badge: linuxState?.capabilities.alpineDistroInstalled
        ? `Alpine v${linuxState.alpineVersion} · ${linuxState.installedPacks.length} packs`
        : `Fallback: ${linuxState?.capabilities.fallbackShell ?? "pwsh"}`,
      accent: "var(--kx-tertiary)",
      icon: <Terminal size={16} />,
      onClick: () => setWorkbenchOpen(true, "terminal"),
    },
    {
      id: "telegram",
      title: t(locale, "mtTelegramCard"),
      badge: tgStatus?.running
        ? `${t(locale, "tgOnline")} @${tgStatus.botUsername}`
        : t(locale, "tgOffline"),
      accent: "#38bdf8",
      icon: <Send size={16} />,
      onClick: () => void navigate("telegram"),
    },
    {
      id: "browser",
      title: t(locale, "mtBrowserCard"),
      badge: "WebView + Sandbox",
      accent: "#c084fc",
      icon: <Globe size={16} />,
      onClick: () => setWorkbenchOpen(true, "browser_artifacts"),
    },
    {
      id: "servers",
      title: t(locale, "mtServersCard"),
      badge: `${settings?.network.sshServers?.length ?? 0} SSH`,
      accent: "#60a5fa",
      icon: <Server size={16} />,
      onClick: () => void navigate("servers"),
    },
    {
      id: "scheduler",
      title: t(locale, "mtSchedulerCard"),
      badge: `${activeTasksCount} active`,
      accent: "#f59e0b",
      icon: <CalendarClock size={16} />,
      onClick: () => void navigate("scheduled"),
    },
    {
      id: "github",
      title: t(locale, "mtGithubCard"),
      badge: ghStatus.configured ? ghStatus.masked : t(locale, "mtGithubNotSet"),
      accent: "#34d399",
      icon: <KeyRound size={16} />,
      onClick: () => setGhModalOpen(true),
    },
    {
      id: "wizard",
      title: t(locale, "mtSetupWizardCard"),
      badge: "5-Step Onboarding",
      accent: "var(--kx-secondary)",
      icon: <Sparkles size={16} />,
      onClick: () => setSetupWizardOpen(true),
    },
  ];

  return (
    <section className="flex h-full flex-1 flex-col overflow-y-auto p-6" style={{ background: "var(--kx-canvas)" }}>
      <div className="mx-auto w-full max-w-[1080px] space-y-5">
        {/* Hero Header */}
        <div className="kx-surface-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
          <div className="flex items-start gap-3.5">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15"
              style={{ background: "color-mix(in srgb, var(--kx-primary) 18%, transparent)" }}
            >
              <Wrench size={20} className="text-[var(--kx-primary)]" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[var(--kx-text)]">{t(locale, "mtTitle")}</h1>
              <p className="mt-0.5 text-xs text-[var(--kx-text-muted)]">{t(locale, "mtSubtitle")}</p>
            </div>
          </div>
          <button
            onClick={() => void refreshAll()}
            className="flex items-center gap-1.5 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.04] px-3 py-2 text-xs text-[var(--kx-text)] hover:bg-white/[0.08]"
          >
            <RefreshCw size={13} />
            <span>{t(locale, "localRefreshHw")}</span>
          </button>
        </div>

        {/* 8-Tile Bento Command Grid */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tiles.map((tile) => (
            <button
              key={tile.id}
              onClick={tile.onClick}
              className="kx-surface-card group flex flex-col items-start justify-between rounded-2xl p-4 text-left transition hover:-translate-y-0.5"
            >
              <div className="flex w-full items-center justify-between">
                <div
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10"
                  style={{ color: tile.accent, background: "rgba(255,255,255,0.04)" }}
                >
                  {tile.icon}
                </div>
                <span className="text-[10.5px] font-medium text-[var(--kx-text-muted)] opacity-0 transition group-hover:opacity-100">
                  {t(locale, "mtOpenBtn")} →
                </span>
              </div>
              <div className="mt-3">
                <div className="text-[13px] font-semibold text-[var(--kx-text)]">{tile.title}</div>
                <div className="mt-0.5 truncate font-mono text-[10.5px] text-[var(--kx-text-muted)]">{tile.badge}</div>
              </div>
            </button>
          ))}
        </div>

        {/* Workspace Checkpoints + Live Diagnostics */}
        <div className="grid gap-5 lg:grid-cols-5">
          {/* Checkpoints (2 cols) */}
          <div className="kx-surface-card flex flex-col rounded-2xl p-4 lg:col-span-2">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-[var(--kx-text)]">
              <Archive size={14} className="text-[var(--kx-primary)]" />
              <span>{t(locale, "mtCheckpointsTitle")}</span>
            </div>
            <div className="flex gap-1.5">
              <input
                value={checkpointName}
                onChange={(e) => setCheckpointName(e.target.value)}
                placeholder={t(locale, "mtCheckpointPlaceholder")}
                className="min-w-0 flex-1 rounded-xl border border-[var(--kx-hairline)] bg-black/45 px-2.5 py-1.5 font-mono text-[11px] text-[var(--kx-text)] outline-none focus:border-[var(--kx-primary)]"
              />
              <button
                disabled={cpBusy}
                onClick={() => void handleSaveCheckpoint()}
                className="flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-semibold"
                style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
              >
                {cpBusy ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                <span>{t(locale, "mtCheckpointSaveBtn")}</span>
              </button>
            </div>

            <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto max-h-64">
              {checkpoints.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--kx-hairline)] p-3 text-[11px] text-[var(--kx-text-muted)]">
                  {t(locale, "mtCheckpointEmpty")}
                </div>
              ) : (
                checkpoints.map((cp) => (
                  <div
                    key={cp.name}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--kx-hairline)] bg-black/35 px-3 py-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-mono font-semibold text-[var(--kx-text)]">{cp.name}</div>
                      <div className="font-mono text-[10px] text-[var(--kx-text-muted)]">
                        {(cp.sizeBytes / 1024).toFixed(1)} KB · {new Date(cp.modifiedAtMs).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        disabled={cpBusy}
                        onClick={() => void handleRestoreCheckpoint(cp.name)}
                        title={t(locale, "mtCheckpointRestoreBtn")}
                        className="rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2 py-1 text-[10.5px] font-medium text-emerald-300 hover:bg-emerald-500/25"
                      >
                        <RotateCcw size={11} />
                      </button>
                      <button
                        onClick={() => void handleDeleteCheckpoint(cp.name)}
                        title={t(locale, "mtCheckpointDeleteBtn")}
                        className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-1 text-rose-300 hover:bg-rose-500/20"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Live Diagnostics Drawer (3 cols) */}
          <div className="kx-surface-card flex flex-col rounded-2xl p-4 lg:col-span-3">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--kx-text)]">
                <Activity size={14} className="text-[var(--kx-tertiary)]" />
                <span>{t(locale, "mtDiagTitle")}</span>
              </div>
              <div className="flex rounded-xl border border-[var(--kx-hairline)] bg-black/40 p-0.5 text-[11px]">
                {(
                  [
                    { id: "net", label: t(locale, "mtNetDiagTab") },
                    { id: "logs", label: t(locale, "mtLogsTab") },
                    { id: "env", label: t(locale, "mtEnvTab") },
                  ] as const
                ).map((tb) => (
                  <button
                    key={tb.id}
                    onClick={() => {
                      setDiagTab(tb.id);
                      if (tb.id === "env" && !envMarkdown) void fetchEnvStatus();
                    }}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${
                      diagTab === tb.id
                        ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                        : "text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                    }`}
                  >
                    {tb.label}
                  </button>
                ))}
              </div>
            </div>

            {diagTab === "net" && (
              <div className="space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={diagAction}
                    onChange={(e) => setDiagAction(e.target.value as "lan_info" | "dns" | "tcp_port" | "tls_cert")}
                    className="rounded-xl border border-[var(--kx-hairline)] bg-black/50 px-2.5 py-1.5 font-mono text-[11px]"
                  >
                    <option value="lan_info" className="bg-[#111]">lan_info</option>
                    <option value="dns" className="bg-[#111]">dns</option>
                    <option value="tcp_port" className="bg-[#111]">tcp_port</option>
                    <option value="tls_cert" className="bg-[#111]">tls_cert</option>
                  </select>
                  {diagAction !== "lan_info" && (
                    <input
                      value={diagHost}
                      onChange={(e) => setDiagHost(e.target.value)}
                      placeholder="host (e.g. api.github.com)"
                      className="min-w-0 flex-1 rounded-xl border border-[var(--kx-hairline)] bg-black/45 px-2.5 py-1.5 font-mono text-[11px] outline-none"
                    />
                  )}
                  {(diagAction === "tcp_port" || diagAction === "tls_cert") && (
                    <input
                      value={diagPort}
                      onChange={(e) => setDiagPort(e.target.value)}
                      placeholder="443"
                      className="w-20 rounded-xl border border-[var(--kx-hairline)] bg-black/45 px-2.5 py-1.5 font-mono text-[11px] outline-none"
                    />
                  )}
                  <button
                    disabled={diagBusy}
                    onClick={() => void runNetDiagnostic()}
                    className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold"
                    style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                  >
                    {diagBusy && <Loader2 size={12} className="animate-spin" />}
                    <span>{t(locale, "mtRunDiagBtn")}</span>
                  </button>
                </div>
                <pre className="max-h-56 min-h-36 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--kx-hairline)] bg-black/55 p-3 font-mono text-[11px] text-zinc-300">
                  {diagOutput || "Select a network diagnostic (DNS, TCP, TLS X.509, LAN) and click Run."}
                </pre>
              </div>
            )}

            {diagTab === "logs" && (
              <div className="space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={logSource}
                    onChange={(e) => setLogSource(e.target.value as "events" | "app" | "both")}
                    className="rounded-xl border border-[var(--kx-hairline)] bg-black/50 px-2 py-1.5 font-mono text-[11px]"
                  >
                    <option value="both" className="bg-[#111]">Events + App</option>
                    <option value="events" className="bg-[#111]">Windows Events</option>
                    <option value="app" className="bg-[#111]">App Telemetry</option>
                  </select>
                  <select
                    value={logChannel}
                    onChange={(e) => setLogChannel(e.target.value as "Application" | "System")}
                    className="rounded-xl border border-[var(--kx-hairline)] bg-black/50 px-2 py-1.5 font-mono text-[11px]"
                  >
                    <option value="Application" className="bg-[#111]">Application</option>
                    <option value="System" className="bg-[#111]">System</option>
                  </select>
                  <input
                    value={logQuery}
                    onChange={(e) => setLogQuery(e.target.value)}
                    placeholder="Filter query…"
                    className="min-w-0 flex-1 rounded-xl border border-[var(--kx-hairline)] bg-black/45 px-2.5 py-1.5 font-mono text-[11px] outline-none"
                  />
                  <button
                    disabled={logsBusy}
                    onClick={() => void fetchSystemLogs()}
                    className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold"
                    style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                  >
                    {logsBusy && <Loader2 size={12} className="animate-spin" />}
                    <span>{t(locale, "mtRefreshLogsBtn")}</span>
                  </button>
                </div>
                <pre className="max-h-56 min-h-36 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--kx-hairline)] bg-black/55 p-3 font-mono text-[11px] text-zinc-300">
                  {logsOutput || "Click Refresh Logs to read recent Windows Event Logs & runtime metrics."}
                </pre>
              </div>
            )}

            {diagTab === "env" && (
              <div className="space-y-2.5 text-xs">
                <div className="flex justify-end">
                  <button
                    disabled={envBusy}
                    onClick={() => void fetchEnvStatus()}
                    className="flex items-center gap-1.5 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.05] px-3 py-1.5 text-[11px] font-medium text-[var(--kx-text)] hover:bg-white/[0.1]"
                  >
                    {envBusy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                    <span>{t(locale, "mtRefreshEnvBtn")}</span>
                  </button>
                </div>
                <pre className="max-h-56 min-h-36 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--kx-hairline)] bg-black/55 p-3 font-mono text-[11px] text-zinc-300">
                  {envMarkdown || "Loading environment status…"}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Encrypted GitHub PAT Modal */}
      {ghModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="kx-glass-surface w-full max-w-[460px] rounded-2xl p-5 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--kx-text)]">
                <KeyRound size={15} className="text-emerald-400" />
                <span>{t(locale, "mtGithubModalTitle")}</span>
              </div>
              <button onClick={() => setGhModalOpen(false)} className="rounded-lg p-1 text-[var(--kx-text-muted)] hover:bg-white/10">
                <X size={15} />
              </button>
            </div>
            <p className="mt-2 text-[11.5px] text-[var(--kx-text-muted)]">
              {ghStatus.configured ? `${t(locale, "mtGithubConfigured")}: ${ghStatus.masked}` : t(locale, "mtGithubNotSet")}
            </p>
            <input
              type="password"
              value={ghDraft}
              onChange={(e) => setGhDraft(e.target.value)}
              placeholder={t(locale, "mtGithubPlaceholder")}
              className="mt-3 w-full rounded-xl border border-[var(--kx-hairline)] bg-black/50 px-3 py-2 font-mono text-xs text-[var(--kx-text)] outline-none focus:border-[var(--kx-primary)]"
            />
            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                onClick={() => void handleSaveGithubPat("")}
                className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-300 hover:bg-rose-500/20"
              >
                {t(locale, "mtClearPatBtn")}
              </button>
              <div className="flex gap-2">
                <button
                  onClick={() => setGhModalOpen(false)}
                  className="rounded-xl px-3 py-1.5 text-[11px] text-[var(--kx-text-muted)] hover:bg-white/10"
                >
                  {t(locale, "deny")}
                </button>
                <button
                  onClick={() => void handleSaveGithubPat(ghDraft)}
                  className="rounded-xl px-4 py-1.5 text-[11px] font-semibold"
                  style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                >
                  {t(locale, "mtSavePatBtn")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
