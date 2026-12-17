import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  Globe,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Package,
  RefreshCw,
  Rocket,
  Search,
  Shield,
  ShieldCheck,
  Terminal,
  Upload,
  X,
  Zap,
} from "lucide-react";
import {
  type AppLocale,
  type CuratedGgufModel,
  type HfGgufFile,
  type HfRepoSummary,
  type InstalledLocalModel,
  LINUX_PACKAGE_PACKS,
  LOCAL_PROVIDER_ID,
  type LinuxBootstrapState,
  type LinuxPackagePackId,
  type LocalDownloadTask,
  type LocalRuntimeInstallProgress,
  type LocalRuntimeStatus,
  type SystemToolchainProbe,
} from "@shared/types/settings";
import { GlassSwitch } from "@/components/ui/GlassSwitch";
import { t } from "@/i18n/dict";
import { useWorkstationStore } from "@/store/useWorkstationStore";

type WizardStepIdx = 0 | 1 | 2 | 3 | 4;
type SetupAiTab = "local" | "cloud";

const PACK_IDS: LinuxPackagePackId[] = ["BASE_CLI", "PYTHON_DEV", "NODE_JS", "BUILD_SSH"];

const QUICK_CLOUD_TARGETS: Array<{ providerId: string; label: string; placeholder: string }> = [
  { providerId: "openai-default", label: "OpenAI", placeholder: "sk-..." },
  { providerId: "anthropic-default", label: "Claude", placeholder: "sk-ant-..." },
  { providerId: "gemini-default", label: "Gemini", placeholder: "AIza..." },
  { providerId: "deepseek-default", label: "DeepSeek", placeholder: "sk-..." },
  { providerId: "openrouter-default", label: "OpenRouter", placeholder: "sk-or-v1-..." },
];

export const GlobalSetupWizard: React.FC = () => {
  const open = useWorkstationStore((s) => s.setupWizardOpen);
  const setOpen = useWorkstationStore((s) => s.setSetupWizardOpen);
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const refreshSettings = useWorkstationStore((s) => s.refreshSettings);
  const loadModelsForProvider = useWorkstationStore((s) => s.loadModelsForProvider);
  const navigate = useWorkstationStore((s) => s.navigate);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [step, setStep] = useState<WizardStepIdx>(0);
  const [aiTab, setAiTab] = useState<SetupAiTab>("local");

  // Hardware & Local AI live state
  const [hwStatus, setHwStatus] = useState<LocalRuntimeStatus | null>(null);
  const [localModels, setLocalModels] = useState<InstalledLocalModel[]>([]);
  const [downloads, setDownloads] = useState<LocalDownloadTask[]>([]);
  const [curated, setCurated] = useState<CuratedGgufModel[]>([]);
  const [runtimeInstall, setRuntimeInstall] = useState<LocalRuntimeInstallProgress | null>(null);
  const [installingRuntime, setInstallingRuntime] = useState(false);

  // Step 1 Backup restore
  const [showBackupBox, setShowBackupBox] = useState(false);
  const [backupPass, setBackupPass] = useState("");
  const [restoringBackup, setRestoringBackup] = useState(false);

  // Step 2 System & Toolchains probe
  const [toolchains, setToolchains] = useState<SystemToolchainProbe | null>(null);
  const [probingTools, setProbingTools] = useState(false);

  // Step 3 Embedded Linux
  const [linuxState, setLinuxState] = useState<LinuxBootstrapState | null>(null);
  const [selectedPacks, setSelectedPacks] = useState<LinuxPackagePackId[]>(["BASE_CLI", "PYTHON_DEV"]);

  // Step 4 Local HF search / drag-drop & Quick Cloud / God Mode
  const [draggingGguf, setDraggingGguf] = useState(false);
  const [hfQuery, setHfQuery] = useState("");
  const [hfSearching, setHfSearching] = useState(false);
  const [hfResults, setHfResults] = useState<HfRepoSummary[]>([]);
  const [pickedRepo, setPickedRepo] = useState<HfRepoSummary | null>(null);
  const [pickedFiles, setPickedFiles] = useState<HfGgufFile[]>([]);
  const [loadingPickedFiles, setLoadingPickedFiles] = useState(false);

  const [cloudProviderId, setCloudProviderId] = useState("openai-default");
  const [cloudApiKey, setCloudApiKey] = useState("");
  const [godModeLink, setGodModeLink] = useState("");
  const [applyingGodMode, setApplyingGodMode] = useState(false);

  const runToolchainProbe = async () => {
    setProbingTools(true);
    try {
      const res = await window.kx3.settings.probeSystemToolchains();
      setToolchains(res);
    } catch {
      // ignore
    } finally {
      setProbingTools(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setStep(0);

    void window.kx3.local
      .getState()
      .then((res) => {
        setHwStatus(res.status);
        setLocalModels(res.models);
        setDownloads(res.downloads);
        setCurated(res.curated);
      })
      .catch(() => undefined);

    void window.kx3.linux.probe().then(setLinuxState).catch(() => undefined);
    void runToolchainProbe();

    const offs = [
      window.kx3.local.onRuntimeStatus((st) => setHwStatus(st)),
      window.kx3.local.onModelsChanged((list) => {
        setLocalModels(list);
        void refreshSettings();
        void loadModelsForProvider(LOCAL_PROVIDER_ID);
      }),
      window.kx3.local.onDownloadUpdate((list) => setDownloads(list)),
      window.kx3.local.onRuntimeInstallProgress((p) => setRuntimeInstall(p)),
      window.kx3.linux.onStateChanged((st) => setLinuxState(st)),
    ];
    return () => offs.forEach((off) => off());
  }, [open, loadModelsForProvider, refreshSettings]);

  if (!open || !settings) return null;

  const locale = settings.ui.locale;
  const stepLabels = [
    t(locale, "wizardStep1Label"),
    t(locale, "wizardStep2Label"),
    t(locale, "wizardStep3Label"),
    t(locale, "wizardStep4Label"),
    t(locale, "wizardStep5Label"),
  ];

  const finishWizard = async (targetView: "chat" | "local_ai" = "chat") => {
    await saveSettings({ ...settings, setupV10Completed: true });
    setOpen(false);
    if (targetView === "local_ai") {
      void navigate("local_ai");
    } else {
      void navigate("chat");
    }
  };

  const setLocale = (loc: AppLocale) => {
    void saveSettings({ ...settings, ui: { ...settings.ui, locale: loc } });
  };

  const handleRestoreBackup = async () => {
    if (!backupPass.trim()) return;
    setRestoringBackup(true);
    try {
      const res = await window.kx3.settings.importEncryptedKeys(backupPass.trim());
      if (res.ok && res.settings) {
        useWorkstationStore.setState({ settings: res.settings });
        setBackupPass("");
        setShowBackupBox(false);
        showToast("Backup restored!");
      } else if (res.error) {
        showToast(res.error);
      }
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleInstallRuntime = async () => {
    setInstallingRuntime(true);
    try {
      const res = await window.kx3.local.installRuntime("auto");
      if (res.ok && res.status) {
        setHwStatus(res.status);
        showToast(`llama-server ${res.status.llamaServerVersion ?? ""} ready`);
      } else if (res.error) {
        showToast(res.error);
      }
    } finally {
      setInstallingRuntime(false);
    }
  };

  const handleInstallLinux = async () => {
    const res = linuxState?.capabilities.alpineDistroInstalled
      ? await window.kx3.linux.installPacks(selectedPacks)
      : await window.kx3.linux.install(selectedPacks);
    setLinuxState(res.state);
    if (res.ok) {
      showToast(t(locale, "linuxReady"));
      void runToolchainProbe();
    } else if (res.error) {
      showToast(res.error);
    }
  };

  const handleImportGgufDialog = async () => {
    const res = await window.kx3.local.importGgufDialog();
    if (res.ok && res.models?.length) {
      showToast(`Imported ${res.models.map((m) => m.displayName).join(", ")}`);
    } else if (res.errors?.length) {
      showToast(res.errors[0]);
    }
  };

  const handleDropGguf = async (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingGguf(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    const paths: string[] = [];
    for (const f of files) {
      const p = window.kx3.local.getPathForFile(f) || (f as File & { path?: string }).path || "";
      if (p) paths.push(p);
    }
    if (paths.length === 0) return;
    const res = await window.kx3.local.importGgufPaths(paths);
    if (res.ok && res.models?.length) {
      showToast(`Imported ${res.models.length} GGUF model(s)`);
    } else if (res.errors?.length) {
      showToast(res.errors[0]);
    }
  };

  const runHfSearch = async () => {
    setHfSearching(true);
    try {
      const res = await window.kx3.local.searchHf(hfQuery.trim(), 8);
      if (res.ok && res.repos) setHfResults(res.repos);
      else if (res.error) showToast(res.error);
    } finally {
      setHfSearching(false);
    }
  };

  const inspectRepoFiles = async (repo: HfRepoSummary) => {
    setPickedRepo(repo);
    setPickedFiles([]);
    setLoadingPickedFiles(true);
    try {
      const res = await window.kx3.local.listHfFiles(repo.repoId);
      if (res.ok && res.files) setPickedFiles(res.files.slice(0, 6));
      else if (res.error) showToast(res.error);
    } finally {
      setLoadingPickedFiles(false);
    }
  };

  const handleSaveQuickCloudKey = async () => {
    const cleanKey = cloudApiKey.trim();
    if (!cleanKey) return;
    const target = settings.providers.find((p) => p.id === cloudProviderId);
    if (!target) return;
    const nextProviders = settings.providers.map((p) => (p.id === cloudProviderId ? { ...p, apiKey: cleanKey } : p));
    await saveSettings({ ...settings, providers: nextProviders });
    void loadModelsForProvider(cloudProviderId);
    setCloudApiKey("");
    showToast(`${target.name} API key saved (DPAPI)`);
  };

  const handleApplyGodMode = async () => {
    const link = godModeLink.trim();
    if (!link) return;
    setApplyingGodMode(true);
    try {
      const res = await window.kx3.settings.applySetupDeepLink(link);
      if (res.ok && res.settings) {
        useWorkstationStore.setState({ settings: res.settings });
        setGodModeLink("");
        showToast(`God Mode connected (${res.mode})`);
      } else {
        showToast(res.error ?? "Invalid kx3://setup link");
      }
    } finally {
      setApplyingGodMode(false);
    }
  };

  const cloudConnectedCount =
    settings.providers.filter((p) => p.format !== "LOCAL_GGUF" && (p.apiKey.trim().length > 0 || Boolean(p.chatGptAuth?.accessToken))).length +
    (settings.cloud.accessToken.trim().length > 0 ? 1 : 0);

  const toolchainItems = [
    { label: "Git", value: toolchains?.git, ok: Boolean(toolchains?.git) },
    { label: "Node.js", value: toolchains?.node, ok: Boolean(toolchains?.node) },
    { label: "Python", value: toolchains?.python, ok: Boolean(toolchains?.python) },
    { label: "Ripgrep (rg)", value: toolchains?.ripgrep, ok: Boolean(toolchains?.ripgrep) },
    { label: "Rust kx3-core.exe", value: toolchains?.rustCoreReady ? "Native Ready" : "TS Fallback", ok: Boolean(toolchains?.rustCoreReady) },
    { label: "WSL2", value: toolchains?.wsl2Enabled ? (toolchains.alpineReady ? "WSL2 + Alpine" : "WSL2 Ready") : "Disabled", ok: Boolean(toolchains?.wsl2Enabled) },
  ];
  const readyToolchainCount = toolchainItems.filter((item) => item.ok).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
      onDragOver={(e) => {
        if (step === 3 && aiTab === "local") {
          e.preventDefault();
          setDraggingGguf(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingGguf(false);
      }}
      onDrop={(e) => {
        if (step === 3 && aiTab === "local") void handleDropGguf(e);
      }}
    >
      <div
        className="flex h-[min(780px,92vh)] w-full max-w-[920px] flex-col overflow-hidden rounded-2xl border border-[var(--kx-hairline)] shadow-2xl"
        style={{ background: "var(--kx-canvas)" }}
      >
        {/* Top Progress Header */}
        <header className="shrink-0 border-b border-[var(--kx-hairline)] px-6 py-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <span className="rounded-lg bg-[var(--kx-primary-container)] px-2.5 py-1 font-mono text-[11px] font-bold text-[var(--kx-primary)]">
                {step + 1} / 5
              </span>
              <span className="text-xs font-semibold text-[var(--kx-text)]">{stepLabels[step]}</span>
            </div>

            {/* Step pills */}
            <div className="hidden flex-1 items-center justify-center gap-1.5 sm:flex">
              {stepLabels.map((lbl, idx) => (
                <button
                  key={lbl}
                  onClick={() => setStep(idx as WizardStepIdx)}
                  className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] transition ${
                    idx === step
                      ? "bg-[var(--kx-primary-container)] font-semibold text-[var(--kx-primary)]"
                      : idx < step
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-white/[0.03] text-[var(--kx-text-muted)] hover:bg-white/[0.07]"
                  }`}
                >
                  <span className="font-mono text-[10px]">{idx + 1}</span>
                  <span>{lbl}</span>
                </button>
              ))}
            </div>

            <button
              onClick={() => void finishWizard("chat")}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
            >
              <span>{t(locale, "wizardSkip")}</span>
              <X size={13} />
            </button>
          </div>
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${((step + 1) / 5) * 100}%`, background: "var(--kx-primary)" }}
            />
          </div>
        </header>

        {/* Scrollable Step Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {/* ================= STEP 1: WELCOME ================= */}
          {step === 0 && (
            <div className="mx-auto max-w-[780px] space-y-5">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 rounded-full border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/55 px-3 py-1 font-mono text-[11px] font-bold text-[var(--kx-primary)]">
                  <Zap size={12} />
                  <span>{t(locale, "wizardBadge")}</span>
                </div>
                <h1 className="text-2xl font-extrabold tracking-tight text-[var(--kx-text)]">
                  {t(locale, "wizardWelcomeTitle")}
                </h1>
                <p className="text-sm text-[var(--kx-text-muted)]">{t(locale, "wizardWelcomeSubtitle")}</p>
              </div>

              {/* 4 Feature Cards */}
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { icon: <Cpu size={17} />, title: t(locale, "wizardFeatLocalTitle"), desc: t(locale, "wizardFeatLocalDesc") },
                  { icon: <Terminal size={17} />, title: t(locale, "wizardFeatLinuxTitle"), desc: t(locale, "wizardFeatLinuxDesc") },
                  { icon: <Layers size={17} />, title: t(locale, "wizardFeatToolsTitle"), desc: t(locale, "wizardFeatToolsDesc") },
                  { icon: <Cloud size={17} />, title: t(locale, "wizardFeatCloudTitle"), desc: t(locale, "wizardFeatCloudDesc") },
                ].map((feat) => (
                  <div
                    key={feat.title}
                    className="flex items-start gap-3 rounded-2xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--kx-primary-container)]/60 text-[var(--kx-primary)]">
                      {feat.icon}
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[var(--kx-text)]">{feat.title}</div>
                      <div className="mt-1 text-[11.5px] leading-relaxed text-[var(--kx-text-muted)]">{feat.desc}</div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Live PC Hardware Pill */}
              <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-emerald-400/30 bg-emerald-500/[0.07] px-4 py-3 font-mono text-xs text-emerald-200">
                <ShieldCheck size={16} className="shrink-0 text-emerald-400" />
                {hwStatus ? (
                  <span>
                    PC x64 · {(hwStatus.totalRamMb / 1024).toFixed(1)} GB RAM · {hwStatus.cpuCores} Threads ·{" "}
                    {hwStatus.gpuName
                      ? `${hwStatus.gpuName}${hwStatus.gpuVramMb > 0 ? ` (${(hwStatus.gpuVramMb / 1024).toFixed(1)} GB)` : ""} · ${
                          hwStatus.cudaAvailable ? "CUDA" : hwStatus.vulkanAvailable ? "Vulkan" : "CPU"
                        }`
                      : "CPU AVX2"}
                  </span>
                ) : (
                  <span>Probing PC hardware (CPU / RAM / GPU)…</span>
                )}
              </div>

              {/* Instant EN / RU / UK Language Switcher + Encrypted Backup Restore */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--kx-text)]">
                    <Globe size={14} className="text-[var(--kx-primary)]" />
                    <span>{t(locale, "wizardLangLabel")}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: "en", label: "EN" },
                        { id: "ru", label: "RU" },
                        { id: "uk", label: "UK" },
                      ] as Array<{ id: AppLocale; label: string }>
                    ).map((lang) => (
                      <button
                        key={lang.id}
                        onClick={() => setLocale(lang.id)}
                        className={`rounded-lg border py-1.5 font-mono text-xs font-bold transition ${
                          locale === lang.id
                            ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                            : "border-[var(--kx-hairline)] bg-black/30 text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                        }`}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--kx-text)]">
                      <Upload size={14} className="text-[var(--kx-primary)]" />
                      <span>{t(locale, "wizardRestoreBackup")}</span>
                    </span>
                    {!showBackupBox && (
                      <button
                        onClick={() => setShowBackupBox(true)}
                        className="rounded-lg border border-[var(--kx-hairline)] bg-white/[0.05] px-2.5 py-1 text-[11px] text-[var(--kx-text)] hover:bg-white/[0.1]"
                      >
                        .kx3backup
                      </button>
                    )}
                  </div>
                  {showBackupBox && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="password"
                        value={backupPass}
                        onChange={(e) => setBackupPass(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleRestoreBackup();
                        }}
                        placeholder={t(locale, "wizardRestorePassPlaceholder")}
                        className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1 text-xs outline-none"
                      />
                      <button
                        disabled={!backupPass.trim() || restoringBackup}
                        onClick={() => void handleRestoreBackup()}
                        className="rounded-lg px-3 py-1 text-xs font-semibold disabled:opacity-40"
                        style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                      >
                        {restoringBackup ? "…" : "OK"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ================= STEP 2: PERMISSIONS & TOOLCHAINS ================= */}
          {step === 1 && (
            <div className="mx-auto max-w-[780px] space-y-4 text-xs">
              <div>
                <h2 className="text-lg font-bold text-[var(--kx-text)]">{t(locale, "wizardPermsTitle")}</h2>
                <p className="mt-0.5 text-[var(--kx-text-muted)]">{t(locale, "wizardPermsSubtitle")}</p>
              </div>

              {/* File Scope + Admin Elevation */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4 space-y-2.5">
                  <div className="font-semibold text-[var(--kx-text)]">{t(locale, "wizardFileScopeLabel")}</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: "WORKSPACE", label: t(locale, "wizardScopeWorkspace") },
                        { id: "ALL_FILES", label: t(locale, "wizardScopeAllFiles") },
                      ] as const
                    ).map((sc) => (
                      <button
                        key={sc.id}
                        onClick={() =>
                          void saveSettings({
                            ...settings,
                            tools: { ...settings.tools, access: { ...settings.tools.access, fileScope: sc.id } },
                          })
                        }
                        className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium transition ${
                          settings.tools.access.fileScope === sc.id
                            ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                            : "border-[var(--kx-hairline)] bg-black/30 text-[var(--kx-text-muted)]"
                        }`}
                      >
                        {sc.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--kx-text)]">{t(locale, "wizardAdminLabel")}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                        toolchains?.isAdmin ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {toolchains?.isAdmin ? t(locale, "wizardAdminReady") : t(locale, "wizardAdminStandard")}
                    </span>
                  </div>
                  {!toolchains?.isAdmin && (
                    <button
                      onClick={() =>
                        void window.kx3.settings.relaunchAsAdmin().then((r) => {
                          if (!r.ok && r.error) showToast(r.error);
                        })
                      }
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 py-1.5 font-semibold text-amber-200 hover:bg-amber-500/25"
                    >
                      <Shield size={13} />
                      <span>{t(locale, "wizardRelaunchAdmin")}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Default Shell & kx3:// Protocol */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4 space-y-2">
                  <div className="font-semibold text-[var(--kx-text)]">Default Shell (PTY & run_command)</div>
                  <select
                    value={settings.tools.access.defaultShell}
                    onChange={(e) =>
                      void saveSettings({
                        ...settings,
                        tools: {
                          ...settings.tools,
                          access: {
                            ...settings.tools.access,
                            defaultShell: e.target.value as "linux" | "pwsh" | "powershell" | "cmd" | "bash" | "wsl",
                          },
                        },
                      })
                    }
                    className="w-full rounded-lg border border-[var(--kx-hairline)] bg-black/50 px-2.5 py-1.5 font-mono text-xs outline-none"
                  >
                    <option value="linux" className="bg-[#111]">Linux (Alpine WSL2)</option>
                    <option value="pwsh" className="bg-[#111]">PowerShell 7 / pwsh</option>
                    <option value="powershell" className="bg-[#111]">Windows PowerShell</option>
                    <option value="wsl" className="bg-[#111]">WSL</option>
                    <option value="bash" className="bg-[#111]">Git Bash</option>
                    <option value="cmd" className="bg-[#111]">CMD</option>
                  </select>
                </div>

                <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--kx-text)]">{t(locale, "wizardProtocolLabel")}</span>
                    <span
                      className={`font-mono text-[10.5px] ${
                        toolchains?.kx3ProtocolRegistered ? "text-emerald-300" : "text-amber-300"
                      }`}
                    >
                      {toolchains?.kx3ProtocolRegistered ? "REGISTERED ✓" : "NOT REGISTERED"}
                    </span>
                  </div>
                  <button
                    onClick={() =>
                      void window.kx3.settings.registerKx3Protocol().then((r) => {
                        void runToolchainProbe();
                        showToast(r.registered ? "kx3:// protocol registered" : "Protocol registration attempted");
                      })
                    }
                    className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.05] px-3 py-1.5 text-[11px] hover:bg-white/[0.1]"
                  >
                    <Link2 size={12} />
                    <span>{t(locale, "wizardProtocolRegister")}</span>
                  </button>
                </div>
              </div>

              {/* Live Toolchain Probes */}
              <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--kx-text)]">
                    {t(locale, "wizardToolchainsLabel")} ({readyToolchainCount}/{toolchainItems.length})
                  </span>
                  <button
                    disabled={probingTools}
                    onClick={() => void runToolchainProbe()}
                    className="flex items-center gap-1 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1 text-[11px] hover:bg-white/[0.09]"
                  >
                    <RefreshCw size={11} className={probingTools ? "animate-spin" : ""} />
                    <span>{t(locale, "localRefreshHw")}</span>
                  </button>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {toolchainItems.map((tc) => (
                    <div
                      key={tc.label}
                      className={`rounded-lg border p-2.5 ${
                        tc.ok ? "border-emerald-500/30 bg-emerald-500/[0.06]" : "border-amber-500/25 bg-black/30"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[var(--kx-text)]">{tc.label}</span>
                        {tc.ok ? (
                          <CheckCircle2 size={13} className="text-emerald-400" />
                        ) : (
                          <AlertTriangle size={13} className="text-amber-400" />
                        )}
                      </div>
                      <div className="mt-1 truncate font-mono text-[10px] text-[var(--kx-text-muted)]">
                        {tc.value || "Not found"}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Global Hotkey & Tray Toggle */}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-3.5">
                  <span className="font-semibold text-[var(--kx-text)]">{t(locale, "wizardHotkeyLabel")}</span>
                  <input
                    value={settings.ui.globalShortcut}
                    onChange={(e) =>
                      void saveSettings({ ...settings, ui: { ...settings.ui, globalShortcut: e.target.value } })
                    }
                    placeholder="Alt+Space"
                    className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1.5 font-mono text-xs outline-none"
                  />
                </label>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-3.5">
                  <span className="font-semibold text-[var(--kx-text)]">{t(locale, "wizardTrayLabel")}</span>
                  <GlassSwitch
                    checked={settings.ui.minimizeToTray}
                    onChange={(checked) =>
                      void saveSettings({ ...settings, ui: { ...settings.ui, minimizeToTray: checked } })
                    }
                    label={t(locale, "wizardTrayLabel")}
                  />
                </div>
              </div>
            </div>
          )}

          {/* ================= STEP 3: EMBEDDED LINUX & LIBRARIES ================= */}
          {step === 2 && (
            <div className="mx-auto max-w-[780px] space-y-4 text-xs">
              <div>
                <h2 className="text-lg font-bold text-[var(--kx-text)]">{t(locale, "wizardLinuxTitle")}</h2>
                <p className="mt-0.5 text-[var(--kx-text-muted)]">{t(locale, "wizardLinuxSubtitle")}</p>
              </div>

              <div
                className={`rounded-2xl border p-4 space-y-3 ${
                  linuxState?.capabilities.alpineDistroInstalled
                    ? "border-emerald-400/40 bg-emerald-500/[0.07]"
                    : "border-[var(--kx-hairline)] bg-white/[0.025]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {linuxState?.capabilities.alpineDistroInstalled ? (
                      <CheckCircle2 size={20} className="text-emerald-400" />
                    ) : (
                      <Terminal size={20} className="text-[var(--kx-primary)]" />
                    )}
                    <div>
                      <div className="text-sm font-bold text-[var(--kx-text)]">
                        {linuxState?.capabilities.alpineDistroInstalled
                          ? t(locale, "linuxReady")
                          : t(locale, "linuxNotInstalled")}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--kx-text-muted)]">
                        {linuxState?.statusLine || "Probing WSL2…"}
                        {linuxState?.activeMirror && ` · ${linuxState.activeMirror}`}
                      </div>
                    </div>
                  </div>
                </div>

                {linuxState && !linuxState.capabilities.wsl2Enabled && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 text-amber-200">
                    <span>{t(locale, "linuxWslDisabled")}</span>
                    <button
                      onClick={() =>
                        void window.kx3.linux.launchWslEnableElevated().then((r) => {
                          showToast(r.ok ? `Launched: ${r.command}` : r.error ?? "Failed");
                        })
                      }
                      className="rounded-lg bg-amber-400 px-3 py-1 font-semibold text-black hover:brightness-110"
                    >
                      {t(locale, "linuxEnableWslBtn")}
                    </button>
                  </div>
                )}

                {linuxState?.busy && (
                  <div className="space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.max(5, Math.round(linuxState.progress * 100))}%`,
                          background: "var(--kx-primary)",
                        }}
                      />
                    </div>
                    <div className="font-mono text-[10.5px] text-sky-300">{linuxState.statusLine}</div>
                  </div>
                )}

                {linuxState?.logTail && (
                  <pre className="max-h-28 overflow-y-auto rounded-xl bg-black/50 p-2.5 font-mono text-[10.5px] text-zinc-300">
                    {linuxState.logTail}
                  </pre>
                )}

                {linuxState?.error && (
                  <div className="text-rose-300">{linuxState.error}</div>
                )}

                <button
                  disabled={Boolean(linuxState?.busy)}
                  onClick={() => void handleInstallLinux()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold transition hover:brightness-110 disabled:opacity-45"
                  style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                >
                  {linuxState?.busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                  <span>
                    {linuxState?.busy
                      ? t(locale, "linuxInstalling")
                      : linuxState?.capabilities.alpineDistroInstalled
                        ? t(locale, "linuxInstallPacksBtn")
                        : t(locale, "linuxInstallBtn")}
                  </span>
                </button>
              </div>

              {/* Selectable Library Packs */}
              <div className="grid gap-2.5 sm:grid-cols-2">
                {PACK_IDS.map((pid) => {
                  const spec = LINUX_PACKAGE_PACKS[pid];
                  const checked = selectedPacks.includes(pid);
                  const installed = linuxState?.installedPacks.includes(pid);
                  return (
                    <label
                      key={pid}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                        checked
                          ? "border-[var(--kx-primary)]/50 bg-[var(--kx-primary-container)]/30"
                          : "border-[var(--kx-hairline)] bg-white/[0.02]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked || Boolean(installed)}
                        disabled={Boolean(linuxState?.busy)}
                        onChange={() =>
                          setSelectedPacks((prev) =>
                            prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid],
                          )
                        }
                        className="mt-0.5 accent-[var(--kx-primary)]"
                      />
                      <Package size={15} className="mt-0.5 shrink-0 text-[var(--kx-primary)]" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between font-semibold text-[var(--kx-text)]">
                          <span>{spec.label}</span>
                          {installed && <CheckCircle2 size={13} className="text-emerald-400" />}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-[var(--kx-text-muted)]">{spec.description}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* ================= STEP 4: LOCAL OFFLINE AI & CLOUD ================= */}
          {step === 3 && (
            <div className="mx-auto max-w-[780px] space-y-4 text-xs">
              <div>
                <h2 className="text-lg font-bold text-[var(--kx-text)]">{t(locale, "wizardAiTitle")}</h2>
                <p className="mt-0.5 text-[var(--kx-text-muted)]">{t(locale, "wizardAiSubtitle")}</p>
              </div>

              {/* Segmented Switcher */}
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--kx-hairline)] bg-black/30 p-1">
                <button
                  onClick={() => setAiTab("local")}
                  className={`flex items-center justify-center gap-2 rounded-lg py-2 font-semibold transition ${
                    aiTab === "local"
                      ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                      : "text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                  }`}
                >
                  <Cpu size={14} />
                  <span>{t(locale, "wizardAiTabLocal")}</span>
                  {localModels.length > 0 && (
                    <span className="rounded bg-emerald-500/20 px-1.5 font-mono text-[10px] text-emerald-300">
                      {localModels.length}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => setAiTab("cloud")}
                  className={`flex items-center justify-center gap-2 rounded-lg py-2 font-semibold transition ${
                    aiTab === "cloud"
                      ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                      : "text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                  }`}
                >
                  <Cloud size={14} />
                  <span>{t(locale, "wizardAiTabCloud")}</span>
                  {cloudConnectedCount > 0 && (
                    <span className="rounded bg-emerald-500/20 px-1.5 font-mono text-[10px] text-emerald-300">
                      {cloudConnectedCount}
                    </span>
                  )}
                </button>
              </div>

              {aiTab === "local" ? (
                <div className="space-y-3">
                  {/* llama-server Runtime 1-click installer */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-3.5">
                    <div>
                      <div className="font-semibold text-[var(--kx-text)]">
                        llama-server.exe ({hwStatus?.recommendedBackend.toUpperCase() ?? "AUTO"})
                      </div>
                      <div className="font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                        {hwStatus?.llamaServerInstalled
                          ? `${t(locale, "localRuntimeInstalled")} (${hwStatus.llamaServerVersion ?? "ready"})`
                          : runtimeInstall?.message || t(locale, "localRuntimeMissing")}
                      </div>
                    </div>
                    <button
                      disabled={installingRuntime}
                      onClick={() => void handleInstallRuntime()}
                      className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold disabled:opacity-45"
                      style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                    >
                      {installingRuntime ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                      <span>
                        {installingRuntime
                          ? t(locale, "localInstallingRuntime")
                          : hwStatus?.llamaServerInstalled
                            ? t(locale, "localReinstallRuntimeBtn")
                            : t(locale, "localInstallRuntimeBtn")}
                      </span>
                    </button>
                  </div>

                  {/* Drag-and-drop .gguf + HF Live Search */}
                  <div
                    className={`space-y-2.5 rounded-xl border-2 border-dashed p-3.5 transition ${
                      draggingGguf
                        ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)]/35"
                        : "border-[var(--kx-hairline)] bg-white/[0.02]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => void handleImportGgufDialog()}
                        className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.05] px-3 py-1.5 font-medium text-[var(--kx-text)] hover:bg-white/[0.1]"
                      >
                        <Upload size={13} />
                        <span>{t(locale, "localImportBtn")}</span>
                      </button>
                      <button
                        onClick={() => void finishWizard("local_ai")}
                        className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/35 px-3 py-1.5 font-medium text-[var(--kx-primary)]"
                      >
                        <Cpu size={13} />
                        <span>{t(locale, "wizardOpenFullHub")}</span>
                      </button>
                      <span className="ml-auto text-[11px] text-[var(--kx-text-muted)]">{t(locale, "localDropTitle")}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        value={hfQuery}
                        onChange={(e) => setHfQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void runHfSearch();
                        }}
                        placeholder={t(locale, "localSearchPlaceholder")}
                        className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 text-xs outline-none"
                      />
                      <button
                        disabled={hfSearching}
                        onClick={() => void runHfSearch()}
                        className="flex items-center gap-1 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.06] px-3 py-1.5 hover:bg-white/[0.12]"
                      >
                        {hfSearching ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
                        <span>{t(locale, "localSearchBtn")}</span>
                      </button>
                    </div>

                    {hfResults.length > 0 && (
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {hfResults.slice(0, 4).map((repo) => (
                          <button
                            key={repo.repoId}
                            onClick={() => void inspectRepoFiles(repo)}
                            className="flex items-center justify-between gap-2 rounded-lg border border-[var(--kx-hairline)] bg-black/35 px-2.5 py-2 text-left hover:border-[var(--kx-primary)]/50"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-[var(--kx-text)]">{repo.modelName}</div>
                              <div className="truncate font-mono text-[10px] text-[var(--kx-text-muted)]">{repo.repoId}</div>
                            </div>
                            <Download size={13} className="shrink-0 text-[var(--kx-primary)]" />
                          </button>
                        ))}
                      </div>
                    )}

                    {pickedRepo && (
                      <div className="rounded-lg border border-[var(--kx-primary)]/35 bg-black/50 p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between font-mono text-[11px] text-[var(--kx-primary)]">
                          <span className="truncate">{pickedRepo.repoId}</span>
                          <button onClick={() => setPickedRepo(null)}><X size={12} /></button>
                        </div>
                        {loadingPickedFiles ? (
                          <div className="text-[11px] text-[var(--kx-text-muted)]">Loading .gguf files…</div>
                        ) : (
                          pickedFiles.map((f) => (
                            <button
                              key={f.path}
                              disabled={f.isSplitShard}
                              onClick={() => {
                                void window.kx3.local.startDownload({
                                  repoId: f.repoId,
                                  fileName: f.fileName,
                                  displayName: `${pickedRepo.modelName} ${f.quantization}`,
                                  downloadUrl: f.downloadUrl,
                                  expectedSizeBytes: f.sizeBytes,
                                });
                                setPickedRepo(null);
                              }}
                              className="flex w-full items-center justify-between rounded bg-white/[0.04] px-2 py-1 text-left font-mono text-[10.5px] hover:bg-white/[0.1]"
                            >
                              <span className="truncate">{f.fileName}</span>
                              <span className="shrink-0 text-[var(--kx-primary)]">{f.quantization}</span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {/* Curated Starter GGUF Cards */}
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {curated.slice(0, 4).map((starter) => {
                      const installed = localModels.some((m) => m.fileName.toLowerCase() === starter.fileName.toLowerCase());
                      const dl = downloads.find((d) => d.key === `${starter.repoId}/${starter.fileName}`);
                      const busy = dl?.status === "downloading" || dl?.status === "verifying";
                      return (
                        <div
                          key={starter.id}
                          className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate font-bold text-[var(--kx-text)]">{starter.displayName}</div>
                              <div className="font-mono text-[10px] text-[var(--kx-text-muted)]">
                                {starter.quantization} · ~{(starter.sizeMb / 1024).toFixed(1)} GB · {starter.minRamGb}GB+ RAM
                              </div>
                            </div>
                            <button
                              disabled={installed || busy}
                              onClick={() =>
                                void window.kx3.local.startDownload({
                                  repoId: starter.repoId,
                                  fileName: starter.fileName,
                                  displayName: starter.displayName,
                                  downloadUrl: starter.downloadUrl,
                                  expectedSizeBytes: starter.sizeMb * 1024 * 1024,
                                  thinkingCapable: starter.thinkingCapable,
                                })
                              }
                              className="shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
                              style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                            >
                              {installed
                                ? t(locale, "localAlreadyInstalled")
                                : busy && dl
                                  ? `${Math.round(dl.progress * 100)}%`
                                  : t(locale, "localDownloadBtn")}
                            </button>
                          </div>
                          {busy && dl && (
                            <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${Math.max(4, Math.round(dl.progress * 100))}%`, background: "var(--kx-primary)" }}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Quick Cloud API Key Card */}
                  <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4 space-y-3">
                    <div className="flex items-center gap-2 font-semibold text-[var(--kx-text)]">
                      <KeyRound size={14} className="text-[var(--kx-primary)]" />
                      <span>{t(locale, "wizardCloudQuickTitle")}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_CLOUD_TARGETS.map((ct) => (
                        <button
                          key={ct.providerId}
                          onClick={() => setCloudProviderId(ct.providerId)}
                          className={`rounded-lg border px-3 py-1 font-medium transition ${
                            cloudProviderId === ct.providerId
                              ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                              : "border-[var(--kx-hairline)] bg-black/30 text-[var(--kx-text-muted)]"
                          }`}
                        >
                          {ct.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="password"
                        value={cloudApiKey}
                        onChange={(e) => setCloudApiKey(e.target.value)}
                        placeholder={
                          QUICK_CLOUD_TARGETS.find((c) => c.providerId === cloudProviderId)?.placeholder ?? "API Key…"
                        }
                        className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 font-mono text-xs outline-none"
                      />
                      <button
                        disabled={!cloudApiKey.trim()}
                        onClick={() => void handleSaveQuickCloudKey()}
                        className="rounded-lg px-4 py-1.5 font-semibold disabled:opacity-40"
                        style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                      >
                        Save
                      </button>
                    </div>
                    {cloudConnectedCount > 0 && (
                      <div className="text-emerald-300">
                        {t(locale, "wizardCloudConnectedCount")}: {cloudConnectedCount}
                      </div>
                    )}
                  </div>

                  {/* Quick kx3://setup God Mode Card */}
                  <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-4 space-y-2.5">
                    <div className="flex items-center gap-2 font-semibold text-[var(--kx-text)]">
                      <Link2 size={14} className="text-[var(--kx-secondary)]" />
                      <span>{t(locale, "wizardCloudGodModeTitle")}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        value={godModeLink}
                        onChange={(e) => setGodModeLink(e.target.value)}
                        placeholder={t(locale, "wizardCloudGodModePlaceholder")}
                        className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 font-mono text-xs outline-none"
                      />
                      <button
                        disabled={!godModeLink.trim() || applyingGodMode}
                        onClick={() => void handleApplyGodMode()}
                        className="rounded-lg border border-[var(--kx-secondary)]/50 bg-[var(--kx-secondary)]/15 px-3.5 py-1.5 font-semibold text-[var(--kx-secondary)] disabled:opacity-40"
                      >
                        {applyingGodMode ? "…" : t(locale, "wizardCloudGodModeBtn")}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= STEP 5: READY CHECKLIST & LAUNCH ================= */}
          {step === 4 && (
            <div className="mx-auto max-w-[740px] space-y-5 text-xs">
              <div>
                <h2 className="text-2xl font-extrabold text-[var(--kx-text)]">{t(locale, "wizardReadyTitle")}</h2>
                <p className="mt-1 text-sm text-[var(--kx-text-muted)]">{t(locale, "wizardReadySubtitle")}</p>
              </div>

              <div className="space-y-2.5 rounded-2xl border border-[var(--kx-hairline)] bg-white/[0.025] p-5">
                {[
                  {
                    icon: <ShieldCheck size={18} />,
                    title: t(locale, "wizardPermsTitle"),
                    detail: `${readyToolchainCount}/${toolchainItems.length} toolchains · ${settings.tools.access.fileScope} · ${
                      toolchains?.isAdmin ? t(locale, "wizardAdminReady") : t(locale, "wizardAdminStandard")
                    }`,
                    ok: readyToolchainCount > 0,
                  },
                  {
                    icon: <Terminal size={18} />,
                    title: t(locale, "wizardLinuxTitle"),
                    detail: linuxState?.capabilities.alpineDistroInstalled
                      ? `Alpine ${linuxState.alpineVersion || "v3.22"} (${linuxState.installedPacks.length} pack(s))`
                      : linuxState?.capabilities.gitBashPath
                        ? "Git Bash fallback ready · Alpine optional later"
                        : t(locale, "wizardOptionalLater"),
                    ok: Boolean(linuxState?.capabilities.alpineDistroInstalled),
                  },
                  {
                    icon: <Cpu size={18} />,
                    title: t(locale, "localAiTitle"),
                    detail:
                      localModels.length > 0
                        ? `${localModels.length} GGUF · ${hwStatus?.llamaServerInstalled ? "llama-server ready" : "install llama-server"} · ${
                            hwStatus?.recommendedBackend.toUpperCase() ?? "CPU"
                          }`
                        : t(locale, "wizardOptionalLater"),
                    ok: localModels.length > 0 && Boolean(hwStatus?.llamaServerInstalled),
                  },
                  {
                    icon: <Cloud size={18} />,
                    title: t(locale, "wizardAiTabCloud"),
                    detail:
                      cloudConnectedCount > 0
                        ? `${t(locale, "wizardCloudConnectedCount")}: ${cloudConnectedCount}`
                        : t(locale, "wizardOptionalLater"),
                    ok: cloudConnectedCount > 0,
                  },
                ].map((row) => (
                  <div
                    key={row.title}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 ${
                      row.ok
                        ? "border-emerald-500/35 bg-emerald-500/[0.06]"
                        : "border-amber-500/25 bg-amber-500/[0.04]"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className={row.ok ? "text-emerald-400" : "text-amber-300"}>{row.icon}</span>
                      <div>
                        <div className="font-semibold text-[var(--kx-text)]">{row.title}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-[var(--kx-text-muted)]">{row.detail}</div>
                      </div>
                    </div>
                    {row.ok ? (
                      <CheckCircle2 size={18} className="shrink-0 text-emerald-400" />
                    ) : (
                      <AlertTriangle size={16} className="shrink-0 text-amber-300" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Navigation Footer */}
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--kx-hairline)] px-6 py-4">
          {step > 0 ? (
            <button
              onClick={() => setStep((s) => Math.max(0, s - 1) as WizardStepIdx)}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.04] px-4 py-2 text-xs font-medium text-[var(--kx-text)] hover:bg-white/[0.09]"
            >
              <ArrowLeft size={14} />
              <span>{t(locale, "wizardBack")}</span>
            </button>
          ) : (
            <div />
          )}

          <button
            onClick={() => {
              if (step === 4) {
                void finishWizard("chat");
              } else {
                setStep((s) => Math.min(4, s + 1) as WizardStepIdx);
              }
            }}
            className="flex items-center gap-2 rounded-xl px-6 py-2.5 text-xs font-bold transition hover:brightness-110"
            style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
          >
            <span>
              {step === 0
                ? t(locale, "wizardStart")
                : step === 4
                  ? t(locale, "wizardLaunch")
                  : t(locale, "wizardNext")}
            </span>
            {step === 4 ? <Rocket size={15} /> : <ArrowRight size={15} />}
          </button>
        </footer>
      </div>
    </div>
  );
};
