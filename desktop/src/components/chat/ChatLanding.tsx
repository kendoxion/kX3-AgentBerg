import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Box,
  Bug,
  FolderGit2,
  FolderPlus,
  GitBranch,
  Globe,
  ImagePlus,
  Layers,
  RotateCcw,
  Server,
  Star,
  Terminal,
} from "lucide-react";
import type { CustomAsciiArt, CustomAsciiCharset, CustomAsciiPaletteMode } from "@shared/types/ascii";
import type { Landing3dPreset } from "@shared/types/settings";
import { inferVendorKey } from "@shared/domain/taskModelRouter";
import { resolvePalette } from "@shared/domain/themes";
import { useWorkstationStore } from "@/store/useWorkstationStore";
import { convertImageDataUrlToCustomAscii } from "@/utils/imageToAscii";
import { PatrickJaneAsciiCanvas } from "./PatrickJaneAsciiCanvas";

const ThreeLandingCanvas = React.lazy(() =>
  import("./ThreeLandingCanvas").then((m) => ({ default: m.ThreeLandingCanvas })),
);

const SCENE_PRESETS: Array<{ id: Landing3dPreset; label: string }> = [
  { id: "mentalist_ascii", label: "ASCII" },
  { id: "astra_core", label: "Astra" },
  { id: "nebula_field", label: "Nebula" },
  { id: "kinetic_grid", label: "Grid" },
  { id: "off", label: "Off" },
];

const ASCII_PALETTES: Array<{ id: CustomAsciiPaletteMode; label: string }> = [
  { id: "truecolor", label: "Color" },
  { id: "mono", label: "Mono" },
  { id: "crimson", label: "Crimson" },
  { id: "mentalist", label: "Noir" },
  { id: "matrix", label: "Matrix" },
];

const ASCII_CHARSETS: Array<{ id: CustomAsciiCharset; label: string }> = [
  { id: "detailed", label: "Detail" },
  { id: "blocks", label: "Blocks" },
  { id: "edges", label: "Edges" },
  { id: "minimal", label: "Min" },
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

  const [customArt, setCustomArt] = useState<CustomAsciiArt | null>(null);
  const [asciiStudioOpen, setAsciiStudioOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [paletteMode, setPaletteMode] = useState<CustomAsciiPaletteMode>("truecolor");
  const [charset, setCharset] = useState<CustomAsciiCharset>("detailed");
  const lastImageRef = useRef<{ dataUrl: string; name: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void window.kx3?.ascii?.get?.().then((loaded) => {
      if (loaded) {
        setCustomArt(loaded);
        setPaletteMode(loaded.paletteMode ?? "truecolor");
        setCharset(loaded.charset ?? "detailed");
      }
    });
  }, []);

  const applyImageDataUrl = useCallback(
    async (dataUrl: string, name: string, pal = paletteMode, cs = charset) => {
      try {
        lastImageRef.current = { dataUrl, name };
        const art = await convertImageDataUrlToCustomAscii(dataUrl, name, {
          paletteMode: pal,
          charset: cs,
          contrast: 1.22,
        });
        const saved = await window.kx3.ascii.save(art);
        if (!saved.ok) {
          showToast(saved.error ?? "ASCII save error");
          return;
        }
        setCustomArt(art);
        if (settings && settings.ui.landing3dPreset !== "mentalist_ascii") {
          void saveSettings({ ...settings, ui: { ...settings.ui, landing3dPreset: "mentalist_ascii" } });
        }
        showToast(`ASCII: ${art.name}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Image decode failed");
      }
    },
    [paletteMode, charset, settings, saveSettings, showToast],
  );

  const handleImageFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith("image/")) {
        showToast("PNG / JPG / WebP / GIF");
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          void applyImageDataUrl(reader.result, file.name);
        }
      };
      reader.readAsDataURL(file);
    },
    [applyImageDataUrl, showToast],
  );

  // Support instant Ctrl+V clipboard image paste while ASCII studio is open or landing stage is visible
  useEffect(() => {
    if (!asciiStudioOpen) return;
    const onPaste = (ev: ClipboardEvent) => {
      const items = ev.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) {
            ev.preventDefault();
            handleImageFile(f);
            break;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [asciiStudioOpen, handleImageFile]);

  const handleStyleUpdate = (nextPal: CustomAsciiPaletteMode, nextCs: CustomAsciiCharset) => {
    setPaletteMode(nextPal);
    setCharset(nextCs);
    if (lastImageRef.current) {
      void applyImageDataUrl(lastImageRef.current.dataUrl, lastImageRef.current.name, nextPal, nextCs);
    }
  };

  const resetToPatrick = async () => {
    lastImageRef.current = null;
    await window.kx3.ascii.clear();
    setCustomArt(null);
    showToast("Patrick Jane ASCII");
  };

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
    const res = await window.kx3.pty.openStandaloneCli(activeFolder?.workspacePath ?? "");
    if (!res.ok && res.error) showToast(res.error);
    else showToast("KX3 CLI (Admin cmd.exe)");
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
      {/* Hidden File Picker for Instant Image -> Custom ASCII */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
        className="hidden"
        onChange={(ev) => {
          const f = ev.target.files?.[0];
          if (f) handleImageFile(f);
          ev.target.value = "";
        }}
      />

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

      <div className="relative z-10 flex w-full max-w-[880px] flex-col items-center gap-3.5 px-2">
        {/* Truecolor ASCII Centerpiece (Patrick Jane OR Custom User Image via Drop / Paste / Upload) */}
        {preset3d === "mentalist_ascii" && (
          <div
            onDragOver={(ev) => {
              ev.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(ev) => {
              ev.preventDefault();
              setDragActive(false);
              const f = ev.dataTransfer.files?.[0];
              if (f) handleImageFile(f);
            }}
            className={`kx-glass-surface kx-iridescent-frame group relative flex w-full items-center justify-center overflow-hidden rounded-[26px] bg-[#08070C]/92 px-3 py-2.5 transition ${
              dragActive ? "ring-2 ring-pink-400/80" : ""
            }`}
          >
            <PatrickJaneAsciiCanvas
              reducedMotion={settings.ui.motionLevel === "reduced"}
              customArt={customArt}
              className="max-h-[300px] w-auto object-contain"
            />
            {/* Minimal Hover Action Chip in Corner */}
            <div className="absolute right-2.5 top-2.5 flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="kx-glass-btn flex h-[22px] items-center gap-1 rounded-full px-2 text-[10px] font-medium text-white"
                title={locale === "en" ? "Drop, paste, or upload image → ASCII" : "Загрузить картинку → ASCII"}
              >
                <ImagePlus size={10} className="text-pink-300" />
                <span>{locale === "en" ? "Image" : "Картинка"}</span>
              </button>
              {customArt && (
                <button
                  onClick={() => void resetToPatrick()}
                  className="kx-glass-icon h-[22px] w-[22px] text-[var(--kx-text-muted)] hover:text-white"
                  title="Patrick Jane"
                >
                  <RotateCcw size={10} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Compact Inline Custom ASCII Studio Bar (Upload / Ctrl+V / Drop + Palette + Charset) */}
        {asciiStudioOpen && (
          <div className="kx-glass-surface flex w-full flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2 text-[10.5px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="kx-glass-btn-active flex h-[22px] items-center gap-1 rounded-full px-2.5 font-medium"
              >
                <ImagePlus size={10} />
                <span>{locale === "en" ? "Pick Image / Ctrl+V" : "Выбрать / Ctrl+V"}</span>
              </button>
              <div className="flex items-center gap-0.5 rounded-full border border-white/[0.08] bg-black/40 p-0.5">
                {ASCII_PALETTES.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => handleStyleUpdate(p.id, charset)}
                    className={`h-[18px] rounded-full px-2 text-[10px] transition ${
                      paletteMode === p.id ? "bg-white/18 text-white" : "text-[var(--kx-text-muted)] hover:text-white"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-0.5 rounded-full border border-white/[0.08] bg-black/40 p-0.5">
                {ASCII_CHARSETS.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => handleStyleUpdate(paletteMode, c.id)}
                    className={`h-[18px] rounded-full px-2 text-[10px] transition ${
                      charset === c.id ? "bg-white/18 text-white" : "text-[var(--kx-text-muted)] hover:text-white"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
            {customArt && (
              <button
                onClick={() => void resetToPatrick()}
                className="kx-glass-btn flex h-[22px] items-center gap-1 rounded-full px-2 text-[10px] text-[var(--kx-text-muted)] hover:text-white"
              >
                <RotateCcw size={10} />
                <span>Patrick Jane</span>
              </button>
            )}
          </div>
        )}

        {/* Compact Control Bar: Active Project + Scene Switcher + Custom ASCII + Open Folder */}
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

          <div className="flex flex-wrap items-center gap-0.5 rounded-full border border-white/[0.09] bg-black/35 p-0.5 text-[10px] backdrop-blur-md">
            {SCENE_PRESETS.map((sc) => (
              <button
                key={sc.id}
                onClick={() => void saveSettings({ ...settings, ui: { ...settings.ui, landing3dPreset: sc.id } })}
                className={`h-[22px] rounded-full px-2 font-medium transition ${
                  preset3d === sc.id
                    ? "kx-glass-btn-active"
                    : "text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                {sc.label}
              </button>
            ))}
            <button
              onClick={() => setAsciiStudioOpen((v) => !v)}
              className={`ml-0.5 flex h-[22px] items-center gap-1 rounded-full px-2 font-medium transition ${
                asciiStudioOpen || customArt ? "kx-glass-btn-active" : "kx-glass-btn text-white"
              }`}
              title="Custom Image -> ASCII (Desktop + CLI)"
            >
              <ImagePlus size={10} className="text-pink-300" />
              <span>{customArt ? "Custom" : "+ASCII"}</span>
            </button>
            <button
              onClick={() => void openProjectDirectory()}
              className="kx-glass-btn ml-0.5 flex h-[22px] items-center gap-1 rounded-full px-2 text-white"
            >
              <FolderPlus size={10} className="text-pink-300" />
              <span>{locale === "en" ? "Folder" : "Папка"}</span>
            </button>
          </div>
        </div>

        {/* Compact Tactile Liquid Glass Quick Actions */}
        <div className="flex w-full flex-wrap items-center justify-center gap-1.5">
          {actions.map((act) => (
            <button
              key={act.title}
              onClick={act.onClick}
              className="kx-glass-btn flex h-[28px] items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-medium text-white"
            >
              {act.icon}
              <span className="truncate">{act.title}</span>
            </button>
          ))}
        </div>

        {/* Pinned Models Strip with Real Vendor SVGs */}
        {favorites.length > 0 && (
          <div className="flex w-full flex-wrap items-center justify-center gap-1">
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
                  className={`flex h-[24px] items-center gap-1.5 rounded-full px-2.5 text-[10.5px] ${
                    active ? "kx-glass-btn-active" : "kx-glass-btn text-[var(--kx-text)]"
                  }`}
                >
                  <Star size={9} className="fill-pink-300 text-pink-300" />
                  <img src={`./assets/vendors/ic_vendor_${vk}.svg`} alt="" className="h-3 w-3 object-contain" />
                  <span className="font-mono">{fav.modelId}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Recent Threads Quick Jump */}
        {recentChats.length > 0 && (
          <div className="flex w-full flex-wrap items-center justify-center gap-1 text-[10.5px]">
            {recentChats.map((c) => (
              <button
                key={c.id}
                onClick={() => void navigate("chat", c.id)}
                className="kx-glass-btn max-w-[200px] truncate rounded-full px-2.5 py-0.5 text-[var(--kx-text-muted)] hover:text-white"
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
