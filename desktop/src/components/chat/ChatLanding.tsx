import React from "react";
import {
  Box,
  Bug,
  Eye,
  FolderGit2,
  FolderPlus,
  GitBranch,
  Globe,
  Layers,
  Server,
  Sparkles,
  Star,
  Terminal,
} from "lucide-react";
import type { Landing3dPreset } from "@shared/types/settings";
import { effectiveEngineMode } from "@shared/domain/engineModeSwitcher";
import { inferVendorKey } from "@shared/domain/taskModelRouter";
import { resolvePalette } from "@shared/domain/themes";
import { useWorkstationStore } from "@/store/useWorkstationStore";
import { AsciiEyeCanvas } from "./AsciiEyeCanvas";

const ThreeLandingCanvas = React.lazy(() =>
  import("./ThreeLandingCanvas").then((m) => ({ default: m.ThreeLandingCanvas })),
);

const SCENE_PRESETS: Array<{ id: Landing3dPreset; label: string }> = [
  { id: "ascii_eye", label: "Red Eye" },
  { id: "astra_core", label: "Astra 3D" },
  { id: "nebula_field", label: "Nebula" },
  { id: "kinetic_grid", label: "Grid" },
  { id: "off", label: "Off" },
];

interface Props {
  onSendQuick: (prompt: string) => void;
}

export const ChatLanding: React.FC<Props> = ({ onSendQuick }) => {
  const settings = useWorkstationStore((s) => s.settings);
  const folders = useWorkstationStore((s) => s.folders);
  const chats = useWorkstationStore((s) => s.chats);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const openProjectDirectory = useWorkstationStore((s) => s.openProjectDirectory);
  const navigate = useWorkstationStore((s) => s.navigate);
  const setWorkbenchTab = useWorkstationStore((s) => s.setWorkbenchTab);
  const loadModelsForProvider = useWorkstationStore((s) => s.loadModelsForProvider);
  const showToast = useWorkstationStore((s) => s.showToast);

  if (!settings) return null;

  const locale = settings.ui.locale;
  const activeFolder = folders.find((f) => f.id === activeFolderId) ?? null;
  const mode = effectiveEngineMode(settings.cloud);
  const modeLabel = mode === "GOD_MODE" ? "God Mode" : mode === "HYBRID" ? "Hybrid" : "BYOK";
  const favorites = settings.favoriteModels ?? [];
  const recentChats = chats.slice(0, 4);
  const palette = resolvePalette(settings.ui.themePreset, settings.ui.darkTheme);
  const preset3d: Landing3dPreset = settings.ui.landing3dPreset ?? "ascii_eye";

  const selectFavorite = async (providerId: string, modelId: string) => {
    const provider = settings.providers.find((p) => p.id === providerId);
    if (!provider) {
      showToast(locale === "en" ? "Provider not found" : "Провайдер не найден");
      return;
    }
    const sel = { providerId, modelId, reasoningEffort: settings.activeSelection?.reasoningEffort ?? null };
    await saveSettings({
      ...settings,
      activeSelection: sel,
      rememberedModels: { ...settings.rememberedModels, [providerId]: { modelId, reasoningEffort: sel.reasoningEffort } },
    });
    void loadModelsForProvider(providerId);
    showToast(`${provider.name}: ${modelId}`);
  };

  const launchCliWindow = async () => {
    const cwd = activeFolder?.workspacePath ?? ".";
    const res = await window.kx3.pty.openStandaloneCli(cwd);
    showToast(res.ok ? "Launched standalone kx3 CLI window" : res.error || "Failed to open CLI window");
  };

  const workflows = [
    {
      icon: <Layers size={14} className="text-rose-400" />,
      title: locale === "en" ? "Multi-Model Orchestrator" : "Оркестратор моделей",
      desc:
        locale === "en"
          ? "Run 2–5 models in parallel (Swarm / Council / Coder+Critic) and fuse the best result"
          : "Параллельный запуск 2–5 моделей (Swarm / Council / Coder+Critic) с синтезом",
      onClick: () =>
        onSendQuick(
          "/ultra Index this workspace and split implementation across parallel specialist subagents with full test verification",
        ),
    },
    {
      icon: <Terminal size={14} className="text-sky-400" />,
      title: locale === "en" ? "Standalone kx3 CLI Window" : "Отдельное окно kx3 CLI",
      desc:
        locale === "en"
          ? "Zero-overhead truecolor terminal window — faster streaming than Codex CLI"
          : "Быстрый нативный терминал без нагрузки UI — быстрее Codex CLI",
      onClick: () => void launchCliWindow(),
    },
    {
      icon: <Globe size={14} className="text-emerald-400" />,
      title: locale === "en" ? "Clone Web Design" : "Клонировать дизайн",
      desc:
        locale === "en"
          ? "Open Dev Browser to extract CSS tokens, SVGs & layout DNA"
          : "Открыть Dev-браузер для извлечения токенов, макета и SVG",
      onClick: () => setWorkbenchTab("browser_artifacts"),
    },
    {
      icon: <Box size={14} className="text-violet-400" />,
      title: locale === "en" ? "3D & UI Studio" : "3D и UI Студия",
      desc:
        locale === "en"
          ? "Build offline Three.js scenes or bespoke liquid-glass interfaces"
          : "Сцены Three.js, анимации и чистые интерфейсы",
      onClick: () =>
        onSendQuick("Create an interactive Three.js 3D showcase artifact with smooth orbital controls and show_artifact"),
    },
    {
      icon: <Server size={14} className="text-cyan-400" />,
      title: locale === "en" ? "SSH Remote Server" : "Удалённый SSH сервер",
      desc:
        locale === "en"
          ? "Edit remote files via SFTP & run remote AI agents"
          : "SFTP файлы, терминал и агент на удалённом сервере",
      onClick: () => void navigate("servers"),
    },
    {
      icon: <Bug size={14} className="text-amber-300" />,
      title: locale === "en" ? "Deep Debug & Plan" : "Отладка и План",
      desc:
        locale === "en"
          ? "Correlate stack traces, live LSP diagnostics & git diff"
          : "Анализ стектрейса, живые ошибки LSP и git diff",
      onClick: () => onSendQuick("/debug Inspect git status, recent errors, and failing tests"),
    },
  ];

  return (
    <div className="relative flex min-h-full w-full flex-col items-center justify-center overflow-hidden py-4">
      {/* Lazy-Loaded Three.js WebGL Stage when 3D preset selected */}
      {preset3d !== "off" && preset3d !== "ascii_eye" && (
        <React.Suspense fallback={null}>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[340px] opacity-70 [mask-image:radial-gradient(ellipse_at_center,black_40%,transparent_80%)]">
            <ThreeLandingCanvas
              preset={preset3d}
              primaryHex={palette.primary}
              secondaryHex={palette.secondary}
              reducedMotion={settings.ui.motionLevel === "reduced"}
            />
          </div>
        </React.Suspense>
      )}

      <div className="relative z-10 flex w-full max-w-[900px] flex-col gap-4 px-2">
        {/* Flagship Mouse-Tracking Red ASCII Eye Centerpiece */}
        {preset3d === "ascii_eye" && (
          <div className="kx-iridescent-frame relative mx-auto flex w-full flex-col items-center justify-center overflow-hidden rounded-2xl bg-[#07060A]/90 px-4 py-3 shadow-[0_24px_64px_rgba(0,0,0,0.65)] backdrop-blur-md">
            <div className="mb-1 flex w-full items-center justify-between text-[10.5px] text-[var(--kx-text-muted)]">
              <span className="inline-flex items-center gap-1.5 font-mono uppercase tracking-[0.16em] text-rose-400/90">
                <Eye size={11} className="text-rose-500" />
                <span>INVOKER KX3 · OPTIC CORE</span>
              </span>
              <span className="font-mono text-[10px] text-white/40">
                {locale === "en" ? "tracking cursor · 60fps" : "следит за курсором · 60fps"}
              </span>
            </div>
            <div className="flex w-full items-center justify-center overflow-hidden">
              <AsciiEyeCanvas
                reducedMotion={settings.ui.motionLevel === "reduced"}
                className="max-h-[225px] w-auto object-contain"
              />
            </div>
          </div>
        )}

        {/* Top Stage Header + Visual Preset Switcher */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="mb-1.5 inline-flex items-center gap-2 rounded-full border border-white/[0.10] bg-[var(--kx-surface)]/80 px-2.5 py-0.5 text-[11px] text-[var(--kx-text-muted)] backdrop-blur-xs">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-500" />
              <span className="font-mono">{modeLabel}</span>
              {activeFolder && (
                <>
                  <span className="opacity-35">·</span>
                  <span className="inline-flex items-center gap-1 text-[var(--kx-text)]">
                    <FolderGit2 size={11} className="text-[var(--kx-primary)]" />
                    {activeFolder.name}
                  </span>
                </>
              )}
              {activeFolder?.gitBranch && (
                <span className="inline-flex items-center gap-0.5 font-mono text-[10.5px] opacity-75">
                  <GitBranch size={10} />
                  {activeFolder.gitBranch}
                </span>
              )}
            </div>
            <h1 className="text-[25px] font-semibold leading-tight tracking-[-0.03em] text-[var(--kx-text)]">
              {activeFolder ? (
                <>
                  <span>{locale === "en" ? "Ready in " : "Проект: "}</span>
                  <span className="kx-iridescent-text">{activeFolder.name}</span>
                </>
              ) : (
                <span className="kx-iridescent-text">
                  {locale === "en" ? "What are we building?" : "Что собираем?"}
                </span>
              )}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.10] bg-[var(--kx-surface)]/85 p-1 text-[10.5px] backdrop-blur-md">
            {SCENE_PRESETS.map((sc) => (
              <button
                key={sc.id}
                onClick={() => void saveSettings({ ...settings, ui: { ...settings.ui, landing3dPreset: sc.id } })}
                className={`rounded-lg px-2 py-1 font-medium transition ${
                  preset3d === sc.id
                    ? "kx-iridescent-pill border text-white"
                    : "text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                }`}
              >
                {sc.label}
              </button>
            ))}
            <button
              onClick={() => void openProjectDirectory()}
              className="ml-1 flex items-center gap-1 rounded-lg border border-white/[0.10] bg-white/[0.04] px-2 py-1 text-[var(--kx-text)] transition hover:bg-white/[0.09]"
            >
              <FolderPlus size={11} className="text-rose-400" />
              <span>{locale === "en" ? "Open Folder" : "Папка"}</span>
            </button>
          </div>
        </div>

        {/* 6 Iridescent Obsidian Workflow Cards */}
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {workflows.map((wf) => (
            <button
              key={wf.title}
              onClick={wf.onClick}
              className="kx-iridescent-card group flex flex-col items-start rounded-xl p-3.5 text-left"
            >
              <div className="mb-1.5 flex items-center gap-2 text-[12.5px] font-semibold text-[var(--kx-text)]">
                {wf.icon}
                <span>{wf.title}</span>
              </div>
              <p className="text-[11.5px] leading-relaxed text-[var(--kx-text-muted)]">{wf.desc}</p>
            </button>
          ))}
        </div>

        {/* Favorite Models Strip with Real Vendor SVGs */}
        {favorites.length > 0 && (
          <div className="kx-iridescent-card rounded-xl p-3">
            <div className="mb-2 flex items-center justify-between text-[11px] text-[var(--kx-text-muted)]">
              <span className="flex items-center gap-1.5 font-medium">
                <Star size={11} className="fill-rose-400 text-rose-400" />
                <span>{locale === "en" ? "Pinned models" : "Избранные модели"}</span>
              </span>
              <button onClick={() => void navigate("settings")} className="hover:text-[var(--kx-primary)]">
                {locale === "en" ? "Configure providers" : "Настроить провайдеры"}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {favorites.map((fav) => {
                const prov = settings.providers.find((p) => p.id === fav.providerId);
                const vk = inferVendorKey(fav.modelId, prov?.name, prov?.format);
                const active =
                  settings.activeSelection?.providerId === fav.providerId &&
                  settings.activeSelection?.modelId === fav.modelId;
                return (
                  <button
                    key={`${fav.providerId}:${fav.modelId}`}
                    onClick={() => void selectFavorite(fav.providerId, fav.modelId)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] transition ${
                      active
                        ? "kx-iridescent-pill text-white"
                        : "border-[var(--kx-hairline)] bg-black/35 text-[var(--kx-text)] hover:border-white/25"
                    }`}
                  >
                    <img src={`./assets/vendors/ic_vendor_${vk}.svg`} alt="" className="h-3.5 w-3.5 object-contain" />
                    <span className="font-mono text-[11px]">{fav.modelId}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Recent Threads Quick Jump */}
        {recentChats.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
            <span className="flex items-center gap-1 text-[var(--kx-text-muted)]">
              <Sparkles size={11} className="text-violet-400" />
              <span>{locale === "en" ? "Recent:" : "Недавние:"}</span>
            </span>
            {recentChats.map((c) => (
              <button
                key={c.id}
                onClick={() => void navigate("chat", c.id)}
                className="max-w-[210px] truncate rounded-full border border-white/[0.09] bg-[var(--kx-surface)]/80 px-2.5 py-0.5 text-[var(--kx-text-muted)] transition hover:border-rose-400/45 hover:text-[var(--kx-text)]"
              >
                {c.title}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
