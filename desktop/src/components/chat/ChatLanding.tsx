import React from "react";
import {
  Box,
  Bug,
  Code2,
  FolderGit2,
  FolderPlus,
  GitBranch,
  Globe,
  Server,
  Sparkles,
  Star,
  Zap,
} from "lucide-react";
import type { Landing3dPreset } from "@shared/types/settings";
import { effectiveEngineMode } from "@shared/domain/engineModeSwitcher";
import { inferVendorKey } from "@shared/domain/taskModelRouter";
import { resolvePalette } from "@shared/domain/themes";
import { useWorkstationStore } from "@/store/useWorkstationStore";

const ThreeLandingCanvas = React.lazy(() =>
  import("./ThreeLandingCanvas").then((m) => ({ default: m.ThreeLandingCanvas })),
);

const SCENE_PRESETS: Array<{ id: Landing3dPreset; label: string }> = [
  { id: "astra_core", label: "Astra 3D" },
  { id: "nebula_field", label: "Nebula" },
  { id: "kinetic_grid", label: "Grid" },
  { id: "off", label: "2D Off" },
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
  const preset3d: Landing3dPreset = settings.ui.landing3dPreset ?? "astra_core";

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

  const workflows = [
    {
      icon: <Zap size={14} className="text-[var(--kx-primary)]" />,
      title: "Ultra Codex",
      desc: locale === "en" ? "Parallel worktree subagents + LSP gate + test loop" : "Параллельные субагенты, LSP и автопроверка",
      onClick: () => onSendQuick("/ultra Index this workspace and propose a parallel implementation plan"),
    },
    {
      icon: <Box size={14} className="text-[var(--kx-secondary)]" />,
      title: locale === "en" ? "3D & UI Studio" : "3D и UI Студия",
      desc: locale === "en" ? "Build Three.js scenes or bespoke non-slop interfaces" : "Сцены Three.js, анимации и чистые интерфейсы",
      onClick: () => onSendQuick("Create an interactive Three.js 3D showcase artifact with smooth orbital controls and show_artifact"),
    },
    {
      icon: <Globe size={14} className="text-emerald-400" />,
      title: locale === "en" ? "Clone Web Design" : "Клонировать дизайн",
      desc: locale === "en" ? "Open Dev Browser to extract tokens, SVGs & layout DNA" : "Открыть браузер для извлечения токенов и SVG",
      onClick: () => setWorkbenchTab("browser_artifacts"),
    },
    {
      icon: <Server size={14} className="text-sky-400" />,
      title: locale === "en" ? "SSH Remote Server" : "Удалённый SSH сервер",
      desc: locale === "en" ? "Edit remote files via SFTP & run remote AI agents" : "SFTP файлы, терминал и агент на сервере",
      onClick: () => void navigate("servers"),
    },
    {
      icon: <Code2 size={14} className="text-amber-300" />,
      title: locale === "en" ? "Read-Only Plan" : "План без правок",
      desc: locale === "en" ? "Inspect symbols & risks before touching files" : "Инспекция кода до внесения изменений",
      onClick: () => onSendQuick("/plan Audit the architecture and list prioritized improvements"),
    },
    {
      icon: <Bug size={14} className="text-red-400" />,
      title: locale === "en" ? "Deep Debug" : "Поиск бага",
      desc: locale === "en" ? "Correlate stack traces, LSP errors & git diff" : "Анализ стектрейса, LSP и git diff",
      onClick: () => onSendQuick("/debug Inspect git status, recent errors, and failing tests"),
    },
  ];

  return (
    <div className="relative flex min-h-full w-full flex-col items-center justify-center overflow-hidden py-6">
      {/* Lazy-Loaded Interactive Three.js WebGL Stage (0% GPU once chat begins) */}
      {preset3d !== "off" && (
        <React.Suspense fallback={null}>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[340px] opacity-65 [mask-image:radial-gradient(ellipse_at_center,black_40%,transparent_80%)]">
            <ThreeLandingCanvas
              preset={preset3d}
              primaryHex={palette.primary}
              secondaryHex={palette.secondary}
              reducedMotion={settings.ui.motionLevel === "reduced"}
            />
          </div>
        </React.Suspense>
      )}

      <div className="relative z-10 flex w-full max-w-[860px] flex-col gap-5 px-2">
        {/* Top Stage Header + 3D Scene Switcher */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="mb-1.5 inline-flex items-center gap-2 rounded-full border border-[var(--kx-hairline)] bg-[var(--kx-surface)]/80 px-2.5 py-0.5 text-[11px] text-[var(--kx-text-muted)] backdrop-blur-xs">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--kx-primary)]" />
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
            <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.03em] text-[var(--kx-text)]">
              {activeFolder
                ? locale === "en"
                  ? `Ready in ${activeFolder.name}`
                  : `Проект: ${activeFolder.name}`
                : locale === "en"
                  ? "What are we building?"
                  : "Что собираем?"}
            </h1>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-[var(--kx-hairline)] bg-[var(--kx-surface)]/85 p-0.5 text-[10.5px] backdrop-blur-xs">
            {SCENE_PRESETS.map((sc) => (
              <button
                key={sc.id}
                onClick={() => void saveSettings({ ...settings, ui: { ...settings.ui, landing3dPreset: sc.id } })}
                className={`rounded-md px-2 py-1 font-medium transition ${
                  preset3d === sc.id
                    ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                    : "text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                }`}
              >
                {sc.label}
              </button>
            ))}
            <button
              onClick={() => void openProjectDirectory()}
              className="ml-1 flex items-center gap-1 rounded-md border border-[var(--kx-hairline)] bg-white/[0.03] px-2 py-1 text-[var(--kx-text)] hover:bg-white/[0.07]"
            >
              <FolderPlus size={11} className="text-[var(--kx-primary)]" />
              <span>{locale === "en" ? "Open Folder" : "Папка"}</span>
            </button>
          </div>
        </div>

        {/* 6 Crisp Workflow Cards (No AI Slop) */}
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {workflows.map((wf) => (
            <button
              key={wf.title}
              onClick={wf.onClick}
              className="group flex flex-col items-start rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface)]/85 p-3.5 text-left backdrop-blur-xs transition hover:border-[var(--kx-primary)]/45 hover:bg-[var(--kx-surface-high)]"
            >
              <div className="mb-2 flex items-center gap-2 text-[12.5px] font-semibold text-[var(--kx-text)]">
                {wf.icon}
                <span>{wf.title}</span>
              </div>
              <p className="text-[11.5px] leading-relaxed text-[var(--kx-text-muted)]">{wf.desc}</p>
            </button>
          ))}
        </div>

        {/* Favorite Models Strip with Real Vendor SVGs */}
        {favorites.length > 0 && (
          <div className="rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface)]/75 p-3 backdrop-blur-xs">
            <div className="mb-2 flex items-center justify-between text-[11px] text-[var(--kx-text-muted)]">
              <span className="flex items-center gap-1.5 font-medium">
                <Star size={11} className="fill-[var(--kx-primary)] text-[var(--kx-primary)]" />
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
                        ? "border-[var(--kx-primary)]/60 bg-[var(--kx-primary-container)]/55 text-[var(--kx-primary)]"
                        : "border-[var(--kx-hairline)] bg-black/30 text-[var(--kx-text)] hover:border-white/25"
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
              <Sparkles size={11} className="text-[var(--kx-secondary)]" />
              <span>{locale === "en" ? "Recent:" : "Недавние:"}</span>
            </span>
            {recentChats.map((c) => (
              <button
                key={c.id}
                onClick={() => void navigate("chat", c.id)}
                className="max-w-[210px] truncate rounded-full border border-[var(--kx-hairline)] bg-[var(--kx-surface)]/80 px-2.5 py-0.5 text-[var(--kx-text-muted)] transition hover:border-[var(--kx-primary)]/40 hover:text-[var(--kx-text)]"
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
