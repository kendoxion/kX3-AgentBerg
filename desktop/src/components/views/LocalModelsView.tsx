import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  FolderOpen,
  Gauge,
  HardDrive,
  KeyRound,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
  Zap,
} from "lucide-react";
import {
  type CuratedGgufModel,
  type HfGgufFile,
  type HfRepoSummary,
  type InstalledLocalModel,
  LOCAL_PROVIDER_ID,
  type LocalDownloadTask,
  type LocalEngineSettings,
  type LocalGpuBackend,
  type LocalRuntimeInstallProgress,
  type LocalRuntimeStatus,
} from "@shared/types/settings";
import { GlassSwitch } from "@/components/ui/GlassSwitch";
import { t } from "@/i18n/dict";
import { useWorkstationStore } from "@/store/useWorkstationStore";

type LocalTabId = "installed" | "hub" | "runtime";

const QUICK_SEARCH_CHIPS = ["Qwen 2.5", "Qwen 2.5 Coder", "DeepSeek R1", "Llama 3.2", "Gemma 3", "Mistral"];
const CONTEXT_PRESETS = [2048, 4096, 8192, 16384, 32768];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx <= 1 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export const LocalModelsView: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const refreshSettings = useWorkstationStore((s) => s.refreshSettings);
  const loadModelsForProvider = useWorkstationStore((s) => s.loadModelsForProvider);
  const navigate = useWorkstationStore((s) => s.navigate);
  const showToast = useWorkstationStore((s) => s.showToast);

  const locale = settings?.ui.locale ?? "ru";

  const [tab, setTab] = useState<LocalTabId>("installed");
  const [loadingInit, setLoadingInit] = useState(true);
  const [status, setStatus] = useState<LocalRuntimeStatus | null>(null);
  const [models, setModels] = useState<InstalledLocalModel[]>([]);
  const [downloads, setDownloads] = useState<LocalDownloadTask[]>([]);
  const [engineSettings, setEngineSettings] = useState<LocalEngineSettings | null>(null);
  const [curated, setCurated] = useState<CuratedGgufModel[]>([]);
  const [resolvedModelsDir, setResolvedModelsDir] = useState("");

  // Runtime install
  const [installBackend, setInstallBackend] = useState<LocalGpuBackend>("auto");
  const [installProgress, setInstallProgress] = useState<LocalRuntimeInstallProgress | null>(null);
  const [installingRuntime, setInstallingRuntime] = useState(false);

  // Drag & drop + import
  const [draggingOver, setDraggingOver] = useState(false);
  const [importing, setImporting] = useState(false);
  const [busyModelId, setBusyModelId] = useState<string | null>(null);

  // Hugging Face search & quant picker
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<HfRepoSummary[]>([]);

  const [inspectedRepo, setInspectedRepo] = useState<HfRepoSummary | null>(null);
  const [repoFiles, setRepoFiles] = useState<HfGgufFile[]>([]);
  const [loadingRepoFiles, setLoadingRepoFiles] = useState(false);
  const [repoFilesError, setRepoFilesError] = useState<string | null>(null);

  // HF token local input
  const [hfTokenInput, setHfTokenInput] = useState("");
  const [probingHw, setProbingHw] = useState(false);

  useEffect(() => {
    let alive = true;
    void window.kx3.local
      .getState()
      .then((res) => {
        if (!alive) return;
        setStatus(res.status);
        setModels(res.models);
        setDownloads(res.downloads);
        setEngineSettings(res.settings);
        setHfTokenInput(res.settings.hfToken ?? "");
        setCurated(res.curated);
        setResolvedModelsDir(res.resolvedModelsDir);
        if (res.models.length === 0) {
          setTab("hub");
        }
      })
      .finally(() => {
        if (alive) setLoadingInit(false);
      });

    const offs = [
      window.kx3.local.onDownloadUpdate((list) => setDownloads(list)),
      window.kx3.local.onRuntimeStatus((st) => setStatus(st)),
      window.kx3.local.onRuntimeInstallProgress((p) => setInstallProgress(p)),
      window.kx3.local.onModelsChanged((list) => {
        setModels(list);
        void refreshSettings();
        void loadModelsForProvider(LOCAL_PROVIDER_ID);
      }),
    ];
    return () => {
      alive = false;
      offs.forEach((off) => off());
    };
  }, [loadModelsForProvider, refreshSettings]);

  const threadOptions = useMemo(() => {
    const cores = status?.cpuCores ?? 8;
    const base = [0, 2, 4, 6, 8, 12, 16, 24].filter((n) => n === 0 || n <= cores);
    return base.length > 0 ? base : [0, 2, 4];
  }, [status?.cpuCores]);

  const updateEnginePatch = async (patch: Partial<LocalEngineSettings>) => {
    const next = await window.kx3.local.updateSettings(patch);
    setEngineSettings(next);
    if (patch.modelsDir !== undefined) {
      const state = await window.kx3.local.getState();
      setModels(state.models);
      setResolvedModelsDir(state.resolvedModelsDir);
    }
    void refreshSettings();
  };

  const handleInstallRuntime = async (backend?: LocalGpuBackend) => {
    setInstallingRuntime(true);
    try {
      const target = backend ?? installBackend;
      const res = await window.kx3.local.installRuntime(target);
      if (res.ok && res.status) {
        setStatus(res.status);
        showToast(`llama-server ${res.status.llamaServerVersion ?? ""} (${res.status.llamaServerBackend?.toUpperCase() ?? "OK"})`);
      } else {
        showToast(res.error ?? "Failed to install llama-server");
      }
    } finally {
      setInstallingRuntime(false);
    }
  };

  const handleProbeHw = async () => {
    setProbingHw(true);
    try {
      const st = await window.kx3.local.probeHardware();
      setStatus(st);
    } finally {
      setProbingHw(false);
    }
  };

  const handleImportDialog = async () => {
    setImporting(true);
    try {
      const res = await window.kx3.local.importGgufDialog();
      if (res.ok && res.models && res.models.length > 0) {
        setTab("installed");
        await refreshSettings();
        await loadModelsForProvider(LOCAL_PROVIDER_ID);
        showToast(`Imported ${res.models.map((m) => m.displayName).join(", ")}`);
      } else if (res.errors && res.errors.length > 0) {
        showToast(res.errors[0]);
      } else if (res.error) {
        showToast(res.error);
      }
    } finally {
      setImporting(false);
    }
  };

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingOver(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;

    const paths: string[] = [];
    for (const file of files) {
      const p = window.kx3.local.getPathForFile(file) || (file as File & { path?: string }).path || "";
      if (p) paths.push(p);
    }
    if (paths.length === 0) {
      showToast("Could not resolve dropped file path. Use the Import .gguf button.");
      return;
    }

    setImporting(true);
    try {
      const res = await window.kx3.local.importGgufPaths(paths);
      if (res.ok && res.models && res.models.length > 0) {
        setTab("installed");
        await refreshSettings();
        await loadModelsForProvider(LOCAL_PROVIDER_ID);
        showToast(`Imported ${res.models.length} GGUF model(s)`);
      }
      if (res.errors && res.errors.length > 0) {
        showToast(res.errors[0]);
      }
    } finally {
      setImporting(false);
    }
  };

  const handleActivateModel = async (model: InstalledLocalModel) => {
    const res = await window.kx3.local.activateModel(model.id);
    if (res.ok && res.settings) {
      useWorkstationStore.setState({ settings: res.settings });
      await loadModelsForProvider(LOCAL_PROVIDER_ID);
      showToast(`${t(locale, "localModelActivated")}: ${model.displayName}`);
      void navigate("chat");
    } else if (res.error) {
      showToast(res.error);
    }
  };

  const handleLoadModel = async (model: InstalledLocalModel) => {
    setBusyModelId(model.id);
    try {
      const res = await window.kx3.local.loadModel(model.id);
      if (res.ok && res.status) {
        setStatus(res.status);
        showToast(`${model.displayName} → ${res.status.activeBackend || "Ready"}`);
      } else {
        showToast(res.error ?? "Failed to load local model");
      }
    } finally {
      setBusyModelId(null);
    }
  };

  const handleUnloadModel = async () => {
    const res = await window.kx3.local.unloadModel();
    setStatus(res.status);
  };

  const handleDeleteModel = async (model: InstalledLocalModel) => {
    const res = await window.kx3.local.deleteModel(model.id);
    setModels(res.models);
    await loadModelsForProvider(LOCAL_PROVIDER_ID);
    showToast(`Deleted ${model.displayName}`);
  };

  const runHfSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? searchQuery).trim();
    if (overrideQuery !== undefined) setSearchQuery(overrideQuery);
    setSearching(true);
    setSearchError(null);
    try {
      const res = await window.kx3.local.searchHf(q, 24);
      if (res.ok && res.repos) {
        setSearchResults(res.repos);
      } else {
        setSearchError(res.error ?? "Hugging Face search failed");
      }
    } finally {
      setSearching(false);
    }
  };

  const openRepoPicker = async (repo: HfRepoSummary) => {
    setInspectedRepo(repo);
    setRepoFiles([]);
    setRepoFilesError(null);
    setLoadingRepoFiles(true);
    try {
      const res = await window.kx3.local.listHfFiles(repo.repoId);
      if (res.ok && res.files) {
        setRepoFiles(res.files);
      } else {
        setRepoFilesError(res.error ?? "Failed to list GGUF files");
      }
    } finally {
      setLoadingRepoFiles(false);
    }
  };

  const startCuratedDownload = async (starter: CuratedGgufModel) => {
    const res = await window.kx3.local.startDownload({
      repoId: starter.repoId,
      fileName: starter.fileName,
      displayName: starter.displayName,
      downloadUrl: starter.downloadUrl,
      expectedSizeBytes: starter.sizeMb * 1024 * 1024,
      thinkingCapable: starter.thinkingCapable,
    });
    if (!res.ok && res.error) showToast(res.error);
  };

  const startHfFileDownload = async (file: HfGgufFile) => {
    const modelShort = file.repoId.includes("/") ? file.repoId.split("/")[1] : file.repoId;
    const res = await window.kx3.local.startDownload({
      repoId: file.repoId,
      fileName: file.fileName,
      displayName: `${modelShort} ${file.quantization}`.trim(),
      downloadUrl: file.downloadUrl,
      expectedSizeBytes: file.sizeBytes,
      thinkingCapable: /r1|qwq|think/i.test(`${file.repoId} ${file.fileName}`),
    });
    setInspectedRepo(null);
    if (res.ok) showToast(`${t(locale, "localDownloadingLabel")} ${file.fileName}`);
    else if (res.error) showToast(res.error);
  };

  const pickModelsFolder = async () => {
    const dir = await window.kx3.window.pickDirectory();
    if (!dir) return;
    await updateEnginePatch({ modelsDir: dir });
    showToast(`Models folder → ${dir}`);
  };

  const totalRamGb = status ? status.totalRamMb / 1024 : 0;
  const freeRamGb = status ? status.freeRamMb / 1024 : 0;
  const ramUsedPct = totalRamGb > 0 ? Math.min(100, Math.round(((totalRamGb - freeRamGb) / totalRamGb) * 100)) : 0;

  if (loadingInit) {
    return (
      <section className="flex flex-1 items-center justify-center font-mono text-xs text-[var(--kx-text-muted)]" style={{ background: "var(--kx-canvas)" }}>
        <Loader2 size={16} className="mr-2 animate-spin text-[var(--kx-primary)]" />
        <span>Loading Local Offline AI…</span>
      </section>
    );
  }

  return (
    <section
      className="flex h-full flex-1 flex-col overflow-hidden"
      style={{ background: "var(--kx-canvas)" }}
      onDragOver={(e) => {
        e.preventDefault();
        setDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingOver(false);
      }}
      onDrop={(e) => void handleDropFiles(e)}
    >
      {/* Top Header + Telemetry Summary + 3-Tab Switcher */}
      <header className="shrink-0 border-b border-[var(--kx-hairline)] px-6 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--kx-primary)]/35 bg-[var(--kx-primary-container)]/50 text-[var(--kx-primary)]">
              <Cpu size={20} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold text-[var(--kx-text)]">{t(locale, "localAiTitle")}</h1>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                    status?.llamaServerRunning
                      ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                      : status?.llamaServerInstalled
                        ? "border-sky-400/35 bg-sky-500/10 text-sky-300"
                        : "border-amber-400/40 bg-amber-500/15 text-amber-300"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      status?.llamaServerRunning ? "bg-emerald-400" : status?.llamaServerInstalled ? "bg-sky-400" : "bg-amber-400"
                    }`}
                  />
                  {status?.llamaServerRunning
                    ? `${t(locale, "localRuntimeRunning")} · :${status.serverPort}`
                    : status?.llamaServerInstalled
                      ? `${t(locale, "localRuntimeInstalled")} (${(status.llamaServerBackend ?? "cpu").toUpperCase()})`
                      : t(locale, "localRuntimeMissing")}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--kx-text-muted)]">{t(locale, "localAiSubtitle")}</p>
            </div>
          </div>

          {status && (
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              <div className="rounded-lg border border-[var(--kx-hairline)] bg-white/[0.03] px-2.5 py-1.5 text-[var(--kx-text-muted)]">
                <span className="text-[var(--kx-text)]">{status.gpuName || "CPU Only"}</span>
                {status.gpuVramMb > 0 && <span className="ml-1.5 text-[var(--kx-primary)]">{(status.gpuVramMb / 1024).toFixed(1)} GB VRAM</span>}
              </div>
              <div className="rounded-lg border border-[var(--kx-hairline)] bg-white/[0.03] px-2.5 py-1.5 text-[var(--kx-text-muted)]">
                RAM: <span className="text-[var(--kx-text)]">{freeRamGb.toFixed(1)}</span> / {totalRamGb.toFixed(0)} GB
              </div>
            </div>
          )}
        </div>

        {/* 3-Tab Switcher */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "installed", label: `${t(locale, "localTabInstalled")} (${models.length})` },
              { id: "hub", label: t(locale, "localTabHub") },
              { id: "runtime", label: t(locale, "localTabRuntime"), alert: !status?.llamaServerInstalled },
            ] as Array<{ id: LocalTabId; label: string; alert?: boolean }>
          ).map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`relative flex items-center gap-2 rounded-lg border px-3.5 py-1.5 text-xs font-medium transition ${
                tab === item.id
                  ? "border-[var(--kx-primary)]/60 bg-[var(--kx-primary-container)]/60 text-[var(--kx-primary)]"
                  : "border-[var(--kx-hairline)] bg-white/[0.025] text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
              }`}
            >
              <span>{item.label}</span>
              {item.alert && <span className="h-2 w-2 rounded-full bg-amber-400" />}
            </button>
          ))}
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-[1040px] space-y-4">
          {/* Runtime Not Installed Banner */}
          {status && !status.llamaServerInstalled && tab !== "runtime" && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/35 bg-amber-500/10 p-3.5 text-xs">
              <div className="flex items-center gap-2.5 text-amber-200">
                <AlertTriangle size={16} className="shrink-0 text-amber-300" />
                <span>{t(locale, "localRuntimeMissingBanner")}</span>
              </div>
              <button
                disabled={installingRuntime}
                onClick={() => {
                  setTab("runtime");
                  void handleInstallRuntime("auto");
                }}
                className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition hover:brightness-110 disabled:opacity-50"
                style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
              >
                {installingRuntime ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                <span>{installingRuntime ? t(locale, "localInstallingRuntime") : t(locale, "localInstallRuntimeBtn")}</span>
              </button>
            </div>
          )}

          {/* Active Downloads Strip (visible across all tabs) */}
          {downloads.length > 0 && (
            <div className="space-y-2">
              {downloads.map((task) => {
                const pct = Math.round((task.progress || 0) * 100);
                return (
                  <div
                    key={task.key}
                    className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.03] p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[var(--kx-text)]">{task.displayName}</div>
                        <div className="truncate font-mono text-[10.5px] text-[var(--kx-text-muted)]">{task.fileName}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {task.status === "downloading" && (
                          <button
                            onClick={() => void window.kx3.local.cancelDownload(task.key)}
                            className="flex items-center gap-1 rounded-md border border-rose-400/40 bg-rose-500/15 px-2 py-1 text-[11px] text-rose-200 hover:bg-rose-500/25"
                          >
                            <Square size={10} />
                            <span>{t(locale, "stop")}</span>
                          </button>
                        )}
                        {(task.status === "cancelled" || task.status === "error") && (
                          <button
                            onClick={() =>
                              void window.kx3.local.startDownload({
                                repoId: task.repoId,
                                fileName: task.fileName,
                                displayName: task.displayName,
                                downloadUrl: `https://huggingface.co/${task.repoId}/resolve/main/${encodeURIComponent(task.fileName)}?download=true`,
                                expectedSizeBytes: task.totalBytes,
                              })
                            }
                            className="flex items-center gap-1 rounded-md border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/50 px-2 py-1 text-[11px] text-[var(--kx-primary)]"
                          >
                            <Download size={10} />
                            <span>{t(locale, "localResumeBtn")}</span>
                          </button>
                        )}
                        {task.status !== "downloading" && task.status !== "verifying" && (
                          <button
                            onClick={() => void window.kx3.local.dismissDownload(task.key)}
                            className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]"
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    {(task.status === "downloading" || task.status === "verifying") && (
                      <div className="mt-2.5 space-y-1">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full transition-all duration-200"
                            style={{ width: `${Math.max(2, pct)}%`, background: "var(--kx-primary)" }}
                          />
                        </div>
                        <div className="flex items-center justify-between font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                          <span>
                            {task.status === "verifying"
                              ? t(locale, "localVerifying")
                              : `${formatBytes(task.downloadedBytes)} / ${formatBytes(task.totalBytes)}${
                                  task.bytesPerSec > 0 ? ` · ${formatBytes(task.bytesPerSec)}/s` : ""
                                }`}
                          </span>
                          <span>{pct}%</span>
                        </div>
                      </div>
                    )}

                    {task.status === "done" && (
                      <div className="mt-1.5 flex items-center gap-1.5 text-emerald-300">
                        <CheckCircle2 size={13} />
                        <span>{t(locale, "localDownloadDone")}</span>
                      </div>
                    )}
                    {task.status === "cancelled" && (
                      <div className="mt-1.5 text-[var(--kx-text-muted)]">{t(locale, "localDownloadCancelled")}</div>
                    )}
                    {task.status === "error" && (
                      <div className="mt-1.5 text-rose-300">{task.error || "Download failed"}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* ==================== TAB 1: INSTALLED MODELS ==================== */}
          {tab === "installed" && (
            <div className="space-y-4">
              {/* Drag-and-drop & File Picker Dropzone */}
              <div
                className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-dashed p-5 transition ${
                  draggingOver
                    ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)]/35"
                    : "border-[var(--kx-hairline)] bg-white/[0.02]"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.05] text-[var(--kx-primary)]">
                    {importing ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />}
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[var(--kx-text)]">{t(locale, "localDropTitle")}</div>
                    <div className="mt-0.5 text-[11px] text-[var(--kx-text-muted)]">{t(locale, "localDropHint")}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    disabled={importing}
                    onClick={() => void handleImportDialog()}
                    className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition hover:brightness-110 disabled:opacity-50"
                    style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                  >
                    <Upload size={13} />
                    <span>{t(locale, "localImportBtn")}</span>
                  </button>
                  <button
                    onClick={() => void window.kx3.local.openModelsDir()}
                    className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-3 py-1.5 text-[var(--kx-text)] hover:bg-white/[0.08]"
                  >
                    <FolderOpen size={13} />
                    <span>{t(locale, "localOpenFolderBtn")}</span>
                  </button>
                  <button
                    onClick={() => setTab("hub")}
                    className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-3 py-1.5 text-[var(--kx-text)] hover:bg-white/[0.08]"
                  >
                    <Download size={13} />
                    <span>{t(locale, "localBrowseHubBtn")}</span>
                  </button>
                </div>
              </div>

              {/* Loading Stage Banner */}
              {status?.stage && (
                <div className="flex items-center gap-2 rounded-xl border border-[var(--kx-primary)]/35 bg-[var(--kx-primary-container)]/30 px-3.5 py-2.5 font-mono text-xs text-[var(--kx-primary)]">
                  <Loader2 size={14} className="animate-spin" />
                  <span>{status.stage}</span>
                </div>
              )}

              {models.length === 0 ? (
                <div className="rounded-2xl border border-[var(--kx-hairline)] bg-white/[0.02] p-8 text-center">
                  <HardDrive size={28} className="mx-auto mb-2.5 text-[var(--kx-text-muted)] opacity-60" />
                  <h2 className="text-sm font-semibold text-[var(--kx-text)]">{t(locale, "localEmptyTitle")}</h2>
                  <p className="mx-auto mt-1 max-w-[460px] text-xs text-[var(--kx-text-muted)]">{t(locale, "localEmptyBody")}</p>
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {models.map((m) => {
                    const isActive =
                      settings?.activeSelection?.providerId === LOCAL_PROVIDER_ID &&
                      settings?.activeSelection?.modelId === m.id;
                    const isLoaded = status?.loadedModelId === m.id && status?.llamaServerRunning;
                    const isBusy = busyModelId === m.id || status?.busy;

                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition ${
                          isActive
                            ? "border-[var(--kx-primary)]/70 bg-[var(--kx-primary-container)]/20"
                            : "border-[var(--kx-hairline)] bg-white/[0.025]"
                        }`}
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-bold text-[var(--kx-text)]">{m.displayName}</div>
                              <div className="truncate font-mono text-[10.5px] text-[var(--kx-text-muted)]">{m.fileName}</div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {m.thinkingCapable && (
                                <span className="rounded bg-violet-500/20 px-1.5 py-0.5 font-mono text-[9.5px] text-violet-300">
                                  THINK
                                </span>
                              )}
                              {isLoaded && (
                                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9.5px] text-emerald-300">
                                  {t(locale, "localLoadedBadge")}
                                </span>
                              )}
                              {isActive && (
                                <CheckCircle2 size={16} className="text-emerald-400" />
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[var(--kx-text)]">{m.quantization}</span>
                            <span>{formatBytes(m.sizeBytes)}</span>
                            <span>·</span>
                            <span>{m.architecture}</span>
                            <span>·</span>
                            <span>ctx {m.contextLength.toLocaleString()}</span>
                            <span>·</span>
                            <span>~{(m.estimatedRamMb / 1024).toFixed(1)} GB RAM</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 text-xs">
                          <button
                            onClick={() => void handleActivateModel(m)}
                            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition hover:brightness-110"
                            style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                          >
                            <Play size={12} />
                            <span>{isActive ? t(locale, "localInUse") : t(locale, "localUseInChat")}</span>
                          </button>

                          {isLoaded ? (
                            <button
                              onClick={() => void handleUnloadModel()}
                              className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 font-medium text-amber-200 hover:bg-amber-500/25"
                            >
                              {t(locale, "localUnloadBtn")}
                            </button>
                          ) : (
                            <button
                              disabled={Boolean(isBusy)}
                              onClick={() => void handleLoadModel(m)}
                              className="flex items-center gap-1 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.05] px-3 py-1.5 font-medium text-[var(--kx-text)] hover:bg-white/[0.1] disabled:opacity-40"
                            >
                              {busyModelId === m.id && <Loader2 size={11} className="animate-spin" />}
                              <span>{t(locale, "localLoadBtn")}</span>
                            </button>
                          )}

                          <button
                            onClick={() => void handleDeleteModel(m)}
                            className="rounded-lg border border-transparent p-1.5 text-rose-400/80 hover:border-rose-500/30 hover:bg-rose-500/15"
                            title={t(locale, "localDeleteBtn")}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 2: HUGGING FACE HUB ==================== */}
          {tab === "hub" && (
            <div className="space-y-5">
              {/* Search Card */}
              <div className="rounded-2xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex flex-1 items-center gap-2 rounded-xl border border-[var(--kx-hairline)] bg-black/40 px-3 py-2">
                    <Search size={14} className="shrink-0 text-[var(--kx-text-muted)]" />
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void runHfSearch();
                      }}
                      placeholder={t(locale, "localSearchPlaceholder")}
                      className="w-full bg-transparent text-xs text-[var(--kx-text)] outline-none placeholder:text-[var(--kx-text-muted)]/60"
                    />
                  </div>
                  <button
                    disabled={searching}
                    onClick={() => void runHfSearch()}
                    className="flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition hover:brightness-110 disabled:opacity-50"
                    style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                  >
                    {searching ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                    <span>{t(locale, "localSearchBtn")}</span>
                  </button>
                  <button
                    disabled={importing}
                    onClick={() => void handleImportDialog()}
                    className="flex items-center gap-1.5 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.04] px-3 py-2 text-xs text-[var(--kx-text)] hover:bg-white/[0.08]"
                  >
                    <Upload size={13} />
                    <span>{t(locale, "localImportBtn")}</span>
                  </button>
                </div>

                {/* Quick search chips */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {QUICK_SEARCH_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      onClick={() => void runHfSearch(chip)}
                      className="rounded-lg border border-[var(--kx-hairline)] bg-white/[0.03] px-2.5 py-1 text-[11px] text-[var(--kx-text-muted)] transition hover:border-[var(--kx-primary)]/45 hover:text-[var(--kx-text)]"
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                {searchError && <div className="text-xs text-rose-300">{searchError}</div>}
              </div>

              {/* Search Results */}
              {searchResults.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--kx-primary)]">
                      {t(locale, "localSearchResults")} ({searchResults.length})
                    </h2>
                  </div>
                  <div className="grid gap-2.5 md:grid-cols-2">
                    {searchResults.map((repo) => (
                      <button
                        key={repo.repoId}
                        onClick={() => void openRepoPicker(repo)}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-3.5 text-left transition hover:border-[var(--kx-primary)]/50 hover:bg-white/[0.05]"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[var(--kx-text)]">{repo.modelName}</div>
                          <div className="mt-0.5 truncate font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                            {repo.author} · ↓ {formatCompact(repo.downloads)} · ♥ {repo.likes}
                            {repo.gated && <span className="ml-1.5 rounded bg-amber-500/20 px-1 text-amber-300">GATED</span>}
                          </div>
                        </div>
                        <Download size={15} className="shrink-0 text-[var(--kx-primary)]" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Curated PC Starter GGUF Models */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--kx-primary)]">
                  <Sparkles size={13} />
                  <span>{t(locale, "localCuratedTitle")}</span>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {curated.map((starter) => {
                    const installed = models.some((m) => m.fileName.toLowerCase() === starter.fileName.toLowerCase());
                    const dlKey = `${starter.repoId}/${starter.fileName}`;
                    const activeDl = downloads.find((d) => d.key === dlKey);
                    const downloading = activeDl?.status === "downloading" || activeDl?.status === "verifying";
                    const ramOk = totalRamGb <= 0 || Math.round(totalRamGb) >= starter.minRamGb;

                    return (
                      <div
                        key={starter.id}
                        className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-[var(--kx-text)]">{starter.displayName}</div>
                              <div className="truncate font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                                {starter.repoId} · {starter.quantization} · ~{(starter.sizeMb / 1024).toFixed(1)} GB
                              </div>
                            </div>
                            <span className="shrink-0 rounded-md bg-[var(--kx-primary-container)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--kx-primary)]">
                              {starter.badge}
                            </span>
                          </div>
                          <p className="text-[11.5px] leading-relaxed text-[var(--kx-text-muted)]">{starter.tagline}</p>
                          {!ramOk && (
                            <div className="flex items-center gap-1.5 text-[11px] text-amber-300">
                              <AlertTriangle size={12} />
                              <span>
                                {t(locale, "localRamWarning")} {starter.minRamGb} GB RAM
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-xs">
                          <button
                            disabled={installed || downloading}
                            onClick={() => void startCuratedDownload(starter)}
                            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition hover:brightness-110 disabled:opacity-50"
                            style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                          >
                            {installed ? (
                              <CheckCircle2 size={13} />
                            ) : downloading ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Download size={13} />
                            )}
                            <span>
                              {installed
                                ? t(locale, "localAlreadyInstalled")
                                : downloading
                                  ? t(locale, "localDownloadingLabel")
                                  : t(locale, "localDownloadBtn")}
                            </span>
                          </button>
                          <button
                            onClick={() =>
                              void openRepoPicker({
                                repoId: starter.repoId,
                                author: starter.repoId.split("/")[0],
                                modelName: starter.repoId.split("/")[1] ?? starter.repoId,
                                downloads: 0,
                                likes: 0,
                                tags: ["gguf"],
                                gated: false,
                              })
                            }
                            className="rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-3 py-1.5 text-[var(--kx-text)] hover:bg-white/[0.09]"
                          >
                            {t(locale, "localOtherQuants")}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ==================== TAB 3: ENGINE & RUNTIME ==================== */}
          {tab === "runtime" && status && engineSettings && (
            <div className="space-y-4 text-xs">
              {/* Hardware Telemetry Card */}
              <div className="rounded-2xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-sm text-[var(--kx-text)]">
                    <Gauge size={16} className="text-[var(--kx-primary)]" />
                    <span>{t(locale, "localHardwareTitle")}</span>
                  </div>
                  <button
                    disabled={probingHw}
                    onClick={() => void handleProbeHw()}
                    className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1 text-[11px] text-[var(--kx-text)] hover:bg-white/[0.09]"
                  >
                    <RefreshCw size={11} className={probingHw ? "animate-spin" : ""} />
                    <span>{t(locale, "localRefreshHw")}</span>
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-[var(--kx-hairline)] bg-black/30 p-3">
                    <div className="text-[10.5px] uppercase text-[var(--kx-text-muted)]">GPU / Accelerators</div>
                    <div className="mt-1 truncate font-semibold text-[var(--kx-text)]">{status.gpuName || "Integrated / CPU"}</div>
                    <div className="mt-1.5 flex flex-wrap gap-1 font-mono text-[10px]">
                      {status.gpuVramMb > 0 && (
                        <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[var(--kx-primary)]">
                          {(status.gpuVramMb / 1024).toFixed(1)} GB VRAM
                        </span>
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          status.cudaAvailable ? "bg-emerald-500/20 text-emerald-300" : "bg-white/[0.05] text-zinc-500"
                        }`}
                      >
                        CUDA {status.cudaAvailable ? "ON" : "OFF"}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          status.vulkanAvailable ? "bg-sky-500/20 text-sky-300" : "bg-white/[0.05] text-zinc-500"
                        }`}
                      >
                        Vulkan {status.vulkanAvailable ? "ON" : "OFF"}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--kx-hairline)] bg-black/30 p-3">
                    <div className="text-[10.5px] uppercase text-[var(--kx-text-muted)]">System Memory (RAM)</div>
                    <div className="mt-1 font-mono font-semibold text-[var(--kx-text)]">
                      {freeRamGb.toFixed(1)} GB free / {totalRamGb.toFixed(1)} GB
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div className="h-full rounded-full bg-[var(--kx-primary)]" style={{ width: `${ramUsedPct}%` }} />
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--kx-hairline)] bg-black/30 p-3">
                    <div className="text-[10.5px] uppercase text-[var(--kx-text-muted)]">CPU & Runtime</div>
                    <div className="mt-1 truncate font-semibold text-[var(--kx-text)]">{status.cpuCores} Threads · {status.cpuModel}</div>
                    <div className="mt-1.5 font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                      {status.llamaServerRunning
                        ? `Active: ${status.activeBackend} (:${status.serverPort})`
                        : `Recommended: ${status.recommendedBackend.toUpperCase()}`}
                    </div>
                  </div>
                </div>

                {status.llamaServerRunning && status.loadedModelId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-2">
                    <span className="font-mono text-[11px] text-emerald-300">
                      {t(locale, "localLoadedBadge")}: {status.loadedModelId} ({status.activeBackend})
                    </span>
                    <button
                      onClick={() => void handleUnloadModel()}
                      className="rounded-lg border border-emerald-400/40 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20"
                    >
                      {t(locale, "localUnloadBtn")}
                    </button>
                  </div>
                )}
              </div>

              {/* 1-Click Managed llama-server.exe Installer */}
              <div className="rounded-2xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-[var(--kx-text)]">
                      <Zap size={15} className="text-[var(--kx-primary)]" />
                      <span>Managed llama.cpp Runtime (llama-server.exe)</span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[var(--kx-text-muted)]">
                      {status.llamaServerInstalled
                        ? `${status.llamaServerVersion ?? "Installed"} · ${(status.llamaServerBackend ?? "cpu").toUpperCase()} · ${status.llamaServerPath}`
                        : "Official Windows x64 binaries from ggml-org/llama.cpp GitHub Releases"}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={installBackend}
                      onChange={(e) => setInstallBackend(e.target.value as LocalGpuBackend)}
                      className="rounded-lg border border-[var(--kx-hairline)] bg-black/50 px-2.5 py-1.5 font-mono text-xs outline-none"
                    >
                      <option value="auto" className="bg-[#111]">Auto ({status.recommendedBackend.toUpperCase()})</option>
                      <option value="cuda" className="bg-[#111]">NVIDIA CUDA</option>
                      <option value="vulkan" className="bg-[#111]">Vulkan GPU (AMD/NVIDIA/Intel)</option>
                      <option value="cpu" className="bg-[#111]">CPU AVX2</option>
                    </select>
                    <button
                      disabled={installingRuntime}
                      onClick={() => void handleInstallRuntime()}
                      className="flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-semibold transition hover:brightness-110 disabled:opacity-50"
                      style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                    >
                      {installingRuntime ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                      <span>
                        {installingRuntime
                          ? t(locale, "localInstallingRuntime")
                          : status.llamaServerInstalled
                            ? t(locale, "localReinstallRuntimeBtn")
                            : t(locale, "localInstallRuntimeBtn")}
                      </span>
                    </button>
                  </div>
                </div>

                {installProgress && installProgress.status !== "idle" && (
                  <div className="space-y-1.5 rounded-xl border border-[var(--kx-hairline)] bg-black/35 p-3">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className={installProgress.status === "error" ? "text-rose-300" : "text-[var(--kx-text)]"}>
                        {installProgress.error || installProgress.message || installProgress.status}
                      </span>
                      {typeof installProgress.progress === "number" && (
                        <span className="text-[var(--kx-primary)]">{Math.round(installProgress.progress * 100)}%</span>
                      )}
                    </div>
                    {(installProgress.status === "downloading" || installProgress.status === "extracting") && (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${Math.max(4, Math.round((installProgress.progress ?? 0) * 100))}%`, background: "var(--kx-primary)" }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Engine Tuning Controls */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4 space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--kx-text)]">
                    <Layers size={15} className="text-[var(--kx-primary)]" />
                    <span>Inference Tuning</span>
                  </div>

                  {/* GPU Backend */}
                  <div className="space-y-1.5">
                    <div className="font-medium text-[var(--kx-text-muted)]">{t(locale, "localBackendLabel")}</div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(["auto", "cuda", "vulkan", "cpu"] as LocalGpuBackend[]).map((b) => (
                        <button
                          key={b}
                          onClick={() => void updateEnginePatch({ gpuBackend: b })}
                          className={`rounded-lg border py-1.5 font-mono text-[11px] uppercase transition ${
                            engineSettings.gpuBackend === b
                              ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                              : "border-[var(--kx-hairline)] bg-black/30 text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                          }`}
                        >
                          {b}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* GPU Layers */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[var(--kx-text-muted)]">
                      <span>{t(locale, "localGpuLayersLabel")}</span>
                      <span className="font-mono text-[var(--kx-text)]">
                        {engineSettings.gpuLayers < 0 ? "ALL (99)" : engineSettings.gpuLayers}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => void updateEnginePatch({ gpuLayers: -1 })}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] ${
                          engineSettings.gpuLayers < 0
                            ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                            : "border-[var(--kx-hairline)] bg-black/30 text-[var(--kx-text-muted)]"
                        }`}
                      >
                        {t(locale, "localGpuLayersAll")}
                      </button>
                      <button
                        onClick={() => void updateEnginePatch({ gpuLayers: 0 })}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] ${
                          engineSettings.gpuLayers === 0
                            ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                            : "border-[var(--kx-hairline)] bg-black/30 text-[var(--kx-text-muted)]"
                        }`}
                      >
                        {t(locale, "localGpuLayersCpu")}
                      </button>
                      <input
                        type="number"
                        min={-1}
                        max={200}
                        value={engineSettings.gpuLayers}
                        onChange={(e) => void updateEnginePatch({ gpuLayers: Number(e.target.value) })}
                        className="w-20 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-xs text-[var(--kx-text)] outline-none"
                      />
                    </div>
                  </div>

                  {/* Context Window */}
                  <div className="space-y-1.5">
                    <div className="font-medium text-[var(--kx-text-muted)]">{t(locale, "localContextLabel")}</div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {CONTEXT_PRESETS.map((ctx) => (
                        <button
                          key={ctx}
                          onClick={() => void updateEnginePatch({ contextSize: ctx })}
                          className={`rounded-lg border py-1.5 font-mono text-[11px] transition ${
                            engineSettings.contextSize === ctx
                              ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                              : "border-[var(--kx-hairline)] bg-black/30 text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                          }`}
                        >
                          {ctx / 1024}K
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* CPU Threads */}
                  <div className="space-y-1.5">
                    <div className="font-medium text-[var(--kx-text-muted)]">{t(locale, "localThreadsLabel")}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {threadOptions.map((th) => (
                        <button
                          key={th}
                          onClick={() => void updateEnginePatch({ threads: th })}
                          className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] transition ${
                            engineSettings.threads === th
                              ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                              : "border-[var(--kx-hairline)] bg-black/30 text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                          }`}
                        >
                          {th === 0 ? "Auto" : th}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Sampling, Thinking, Storage & Encrypted HF Token */}
                <div className="rounded-2xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4 space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--kx-text)]">
                    <KeyRound size={15} className="text-[var(--kx-primary)]" />
                    <span>Sampling, Storage & Hugging Face Auth</span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1 text-[11px] text-[var(--kx-text-muted)]">
                      <span className="flex justify-between">
                        <span>{t(locale, "localTempLabel")}</span>
                        <strong className="font-mono text-[var(--kx-text)]">{engineSettings.temperature.toFixed(2)}</strong>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={1.5}
                        step={0.05}
                        value={engineSettings.temperature}
                        onChange={(e) => void updateEnginePatch({ temperature: Number(e.target.value) })}
                        className="w-full accent-[var(--kx-primary)]"
                      />
                    </label>
                    <label className="space-y-1 text-[11px] text-[var(--kx-text-muted)]">
                      <span className="flex justify-between">
                        <span>{t(locale, "localTopPLabel")}</span>
                        <strong className="font-mono text-[var(--kx-text)]">{engineSettings.topP.toFixed(2)}</strong>
                      </span>
                      <input
                        type="range"
                        min={0.1}
                        max={1.0}
                        step={0.05}
                        value={engineSettings.topP}
                        onChange={(e) => void updateEnginePatch({ topP: Number(e.target.value) })}
                        className="w-full accent-[var(--kx-primary)]"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--kx-hairline)] bg-black/30 p-3">
                    <div>
                      <div className="font-medium text-[var(--kx-text)]">{t(locale, "localThinkingLabel")}</div>
                      <div className="text-[11px] text-[var(--kx-text-muted)]">{t(locale, "localThinkingHint")}</div>
                    </div>
                    <GlassSwitch
                      checked={engineSettings.enableThinking}
                      onChange={(checked) => void updateEnginePatch({ enableThinking: checked })}
                      label={t(locale, "localThinkingLabel")}
                    />
                  </div>

                  {/* Models directory */}
                  <div className="space-y-1.5">
                    <div className="font-medium text-[var(--kx-text-muted)]">{t(locale, "localModelsDirLabel")}</div>
                    <div className="flex items-center gap-1.5">
                      <input
                        readOnly
                        value={resolvedModelsDir}
                        className="flex-1 truncate rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1.5 font-mono text-[11px] text-[var(--kx-text-muted)] outline-none"
                      />
                      <button
                        onClick={() => void pickModelsFolder()}
                        className="rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-[var(--kx-text)] hover:bg-white/[0.09]"
                      >
                        {t(locale, "localChangeDirBtn")}
                      </button>
                      <button
                        onClick={() => void window.kx3.local.openModelsDir()}
                        className="rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] p-1.5 text-[var(--kx-text)] hover:bg-white/[0.09]"
                        title={t(locale, "localOpenFolderBtn")}
                      >
                        <FolderOpen size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Encrypted HF Token */}
                  <div className="space-y-1.5">
                    <div className="font-medium text-[var(--kx-text-muted)]">{t(locale, "localHfTokenLabel")}</div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="password"
                        value={hfTokenInput}
                        onChange={(e) => setHfTokenInput(e.target.value)}
                        placeholder="hf_..."
                        className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1.5 font-mono text-xs text-[var(--kx-text)] outline-none"
                      />
                      <button
                        onClick={() => {
                          void updateEnginePatch({ hfToken: hfTokenInput.trim() }).then(() =>
                            showToast(t(locale, "localTokenSaved")),
                          );
                        }}
                        className="rounded-lg px-3 py-1.5 font-semibold"
                        style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                      >
                        {t(locale, "localSaveTokenBtn")}
                      </button>
                    </div>
                    <div className="text-[10.5px] text-[var(--kx-text-muted)]">{t(locale, "localHfTokenHint")}</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Repo GGUF Quantization Picker Modal */}
      {inspectedRepo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => setInspectedRepo(null)}
        >
          <div
            className="flex max-h-[82vh] w-full max-w-[640px] flex-col overflow-hidden rounded-2xl border border-[var(--kx-hairline)] shadow-2xl"
            style={{ background: "var(--kx-surface)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[var(--kx-hairline)] px-5 py-4">
              <div className="min-w-0">
                <div className="truncate font-mono text-sm font-bold text-[var(--kx-text)]">{inspectedRepo.repoId}</div>
                <div className="mt-0.5 text-xs text-[var(--kx-text-muted)]">{t(locale, "localPickQuantSubtitle")}</div>
              </div>
              <button
                onClick={() => setInspectedRepo(null)}
                className="rounded-lg p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2 text-xs">
              {loadingRepoFiles ? (
                <div className="flex items-center justify-center py-10 text-[var(--kx-text-muted)]">
                  <Loader2 size={18} className="mr-2 animate-spin text-[var(--kx-primary)]" />
                  <span>Loading .gguf files…</span>
                </div>
              ) : repoFilesError ? (
                <div className="space-y-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-rose-200">
                  <div>{repoFilesError}</div>
                  <button
                    onClick={() => void openRepoPicker(inspectedRepo)}
                    className="rounded-lg border border-white/20 px-3 py-1 text-xs hover:bg-white/10"
                  >
                    Retry
                  </button>
                </div>
              ) : repoFiles.length === 0 ? (
                <div className="py-8 text-center text-[var(--kx-text-muted)]">{t(locale, "localNoGgufFound")}</div>
              ) : (
                repoFiles.map((file) => {
                  const fits = !status || status.totalRamMb === 0 || file.estimatedRamMb <= status.totalRamMb * 0.85;
                  return (
                    <button
                      key={file.path}
                      disabled={file.isSplitShard}
                      onClick={() => void startHfFileDownload(file)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--kx-hairline)] bg-black/30 p-3 text-left transition hover:border-[var(--kx-primary)]/50 hover:bg-white/[0.06] disabled:opacity-45"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono text-xs text-[var(--kx-text)]">{file.fileName}</div>
                        <div className={`mt-0.5 font-mono text-[10.5px] ${fits ? "text-emerald-300" : "text-amber-300"}`}>
                          {file.quantization} · {formatBytes(file.sizeBytes)} · ~{(file.estimatedRamMb / 1024).toFixed(1)} GB RAM
                          {file.isSplitShard && " · split shard"}
                        </div>
                      </div>
                      {!file.isSplitShard && <Download size={15} className="shrink-0 text-[var(--kx-primary)]" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
