import React from "react";
import {
  Box,
  Bug,
  FolderGit2,
  FolderPlus,
  GitBranch,
  Globe,
  Layers,
  Server,
  Star,
  Terminal,
} from "lucide-react";
import type { Landing3dPreset } from "@shared/types/settings";
import { inferVendorKey } from "@shared/domain/taskModelRouter";
import { resolvePalette } from "@shared/domain/themes";
import { useWorkstationStore } from "@/store/useWorkstationStore";
import { PatrickJaneAsciiCanvas } from "./PatrickJaneAsciiCanvas";

const ThreeLandingCanvas = React.lazy(() =>
  import("./ThreeLandingCanvas").then((m) => ({ default: m.ThreeLandingCanvas })),
);

const SCENE_PRESETS: Array<{ id: Landing3dPreset; label: string }> = [
  { id: "mentalist_ascii", label: "Mentalist" },
  { id: "astra_core", label: "Astra" },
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
  const favorites = settings.favoriteModels ?? [];
  const recentChats = chats.slice(0, 4);
  const palette = resolvePalette(settings.ui.themePreset, settings.ui.darkTheme);
  const rawPreset = settings.ui.landing3dPreset ?? "mentalist_ascii";
  const preset3d: Landing3dPreset = rawPreset === "ascii_eye" ? "mentalist_ascii" : rawPreset;

  const selectFavorite = async (providerId: string, modelId: string) => {
    const provider = settings.providers.find((p) => p.id === providerId);
    if (!provider) return;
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
    if (!res.ok && res.error) showToast(res.error);
  };

  const actions = [
    {
      icon: <Layers size={14} className="text-pink-300" />,
      title: locale === "en" ? "Orchestrator" : "Оркестратор",
      onClick: () =>
        onSendQuick(
          "/ultra Index this workspace and split implementation across parallel specialist subagents with verification",
        ),
    },
    {
      icon: <Terminal size={14} className="text-sky-300" />,
      title: "kx3 CLI",
      onClick: () => void launchCliWindow(),
    },
    {
      icon: <Globe size={14} className="text-emerald-300" />,
      title: locale === "en" ? "Design Clone" : "Клон дизайна",
      onClick: () => setWorkbenchTab("browser_artifacts"),
    },
    {
      icon: <Box size={14} className="text-violet-300" />,
      title: "3D / UI",
      onClick: () =>
        onSendQuick("Create an interactive Three.js 3D showcase artifact with orbital controls and show_artifact"),
    },
    {
      icon: <Server size={14} className="text-cyan-300" />,
      title: "SSH",
      onClick: () => void navigate("servers"),
    },
    {
      icon: <Bug size={14} className="text-amber-300" />,
      title: locale === "en" ? "Debug" : "Отладка",
      onClick: () => onSendQuick("/debug Inspect git status, recent errors, and failing tests"),
    },
  ];

  return (
    <div className="relative flex min-h-full w-full flex-col items-center justify-center overflow-hidden py-3">
      {/* Lazy-Loaded Three.js WebGL Stage when 3D preset selected */}
      {preset3d !== "off" && preset3d !== "mentalist_ascii" && (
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

      <div className="relative z-10 flex w-full max-w-[880px] flex-col items-center gap-4 px-2">
        {/* Clean Patrick Jane (The Mentalist) Truecolor ASCII Centerpiece — Zero Clutter Text */}
        {preset3d === "mentalist_ascii" && (
          <div className="kx-glass-surface kx-iridescent-frame flex w-full items-center justify-center overflow-hidden rounded-[26px] bg-[#08070C]/92 px-3 py-2.5">
            <PatrickJaneAsciiCanvas
              reducedMotion={settings.ui.motionLevel === "reduced"}
              className="max-h-[300px] w-auto object-contain"
            />
          </div>
        )}

        {/* Compact Control Bar: Active Project + Scene Switcher + Open Folder */}
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {activeFolder && (
              <div className="kx-glass-btn inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] text-white">
                <FolderGit2 size={12} className="text-pink-300" />
                <span className="max-w-[200px] truncate font-medium">{activeFolder.name}</span>
                {activeFolder.gitBranch && (
                  <span className="inline-flex items-center gap-0.5 font-mono text-[10.5px] opacity-70">
                    <GitBranch size={10} />
                    {activeFolder.gitBranch}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-full border border-white/[0.10] bg-black/35 p-1 text-[10.5px] backdrop-blur-md">
            {SCENE_PRESETS.map((sc) => (
              <button
                key={sc.id}
                onClick={() => void saveSettings({ ...settings, ui: { ...settings.ui, landing3dPreset: sc.id } })}
                className={`rounded-full px-2.5 py-1 font-medium transition ${
                  preset3d === sc.id
                    ? "kx-glass-btn-active"
                    : "text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                {sc.label}
              </button>
            ))}
            <button
              onClick={() => void openProjectDirectory()}
              className="kx-glass-btn ml-0.5 flex items-center gap-1.5 rounded-full px-2.5 py-1 text-white"
            >
              <FolderPlus size={11} className="text-pink-300" />
              <span>{locale === "en" ? "Folder" : "Папка"}</span>
            </button>
          </div>
        </div>

        {/* Tactile Liquid Glass Quick Action Tiles (Clean Icon + Label Only) */}
        <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {actions.map((act) => (
            <button
              key={act.title}
              onClick={act.onClick}
              className="kx-glass-btn flex items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-[12px] font-medium text-white"
            >
              {act.icon}
              <span className="truncate">{act.title}</span>
            </button>
          ))}
        </div>

        {/* Pinned Models Strip with Real Vendor SVGs */}
        {favorites.length > 0 && (
          <div className="flex w-full flex-wrap items-center justify-center gap-1.5">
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
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] ${
                    active ? "kx-glass-btn-active" : "kx-glass-btn text-[var(--kx-text)]"
                  }`}
                >
                  <Star size={10} className="fill-pink-300 text-pink-300" />
                  <img src={`./assets/vendors/ic_vendor_${vk}.svg`} alt="" className="h-3.5 w-3.5 object-contain" />
                  <span className="font-mono">{fav.modelId}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Recent Threads */}
        {recentChats.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
            {recentChats.map((c) => (
              <button
                key={c.id}
                onClick={() => void navigate("chat", c.id)}
                className="kx-glass-btn max-w-[210px] truncate rounded-full px-3 py-1 text-[var(--kx-text-muted)] hover:text-white"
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
