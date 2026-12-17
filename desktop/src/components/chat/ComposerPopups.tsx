import React, { useEffect, useState } from "react";
import { Brain, Check, Clapperboard, ExternalLink, FolderGit2, FolderOpen, FolderPlus, KeyRound, Loader2, RefreshCw, ShieldAlert, ShieldCheck, Sparkles, Star, Wrench, X } from "lucide-react";
import { PERMISSION_MODES, type PermissionMode } from "@shared/types/claudeCode";
import type { FolderEntity, ReasoningEffort } from "@shared/types/entities";
import type { AppSettings, ModelDescriptor, ModelPolicyKind, ModelSelection, ModelTaskStrength } from "@shared/types/settings";
import { formatContextWindowLabel, resolveModelContextWindow } from "@shared/domain/modelSpecs";
import { inferModelPolicy, inferTaskStrengths, inferVendorKey } from "@shared/domain/taskModelRouter";
import { GlassSwitch } from "@/components/ui/GlassSwitch";
import { useWorkstationStore } from "@/store/useWorkstationStore";

export const THINKING_LEVELS: Array<{ value: ReasoningEffort | ""; labelRu: string; labelEn: string; descRu: string }> = [
  { value: "", labelRu: "Авто", labelEn: "Auto", descRu: "По умолчанию для модели" },
  { value: "none", labelRu: "Выкл", labelEn: "Off", descRu: "Без цепочки размышлений" },
  { value: "low", labelRu: "Low", labelEn: "Low", descRu: "Быстрые короткие рассуждения" },
  { value: "medium", labelRu: "Medium", labelEn: "Medium", descRu: "Сбалансированная глубина" },
  { value: "high", labelRu: "High", labelEn: "High", descRu: "Глубокий анализ и код" },
  { value: "xhigh", labelRu: "XHigh", labelEn: "XHigh", descRu: "Максимальный бюджет на сложные задачи" },
  { value: "max", labelRu: "Max", labelEn: "Max", descRu: "Предельный reasoning budget" },
];

export const MENTION_ITEMS = [
  { token: "@git ", desc: "Добавить git status, ветку и diff" },
  { token: "@diff ", desc: "Вставить текущий рабочий git diff" },
  { token: "@errors ", desc: "Прикрепить ошибки LSP / сборки" },
  { token: "@tree ", desc: "Вставить карту репозитория (repo_map)" },
  { token: "@memory ", desc: "Поиск по 2 уровням памяти" },
  { token: "@web ", desc: "Выполнить живой веб-поиск" },
];

export interface MentionCandidate {
  token: string;
  label: string;
  desc: string;
  kind: "preset" | "file";
}

export const SlashPopup: React.FC<{
  matches: Array<{ name: string; desc: string }>;
  activeIndex: number;
  onPick: (name: string) => void;
}> = ({ matches, activeIndex, onPick }) => {
  if (matches.length === 0) return null;
  return (
    <div
      className="absolute bottom-full left-6 right-6 z-30 mb-2 max-w-[540px] overflow-hidden rounded-xl border border-[var(--kx-hairline)] p-1.5 shadow-2xl"
      style={{ background: "var(--kx-surface-high)" }}
    >
      {matches.map((entry, idx) => (
        <button
          key={entry.name}
          onClick={() => onPick(entry.name)}
          className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-left text-xs transition ${
            idx === activeIndex ? "bg-white/[0.1]" : "hover:bg-white/[0.06]"
          }`}
        >
          <span className="font-mono font-semibold text-[var(--kx-primary)]">/{entry.name}</span>
          <span className="truncate text-[var(--kx-text-muted)]">{entry.desc}</span>
        </button>
      ))}
    </div>
  );
};

export const MentionPopup: React.FC<{
  matches: MentionCandidate[];
  activeIndex: number;
  onPick: (token: string) => void;
}> = ({ matches, activeIndex, onPick }) => {
  if (matches.length === 0) return null;
  return (
    <div
      className="kx-surface-pop absolute bottom-full left-6 right-6 z-30 mb-2 max-w-[540px] overflow-hidden rounded-xl p-1.5"
    >
      <div className="px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--kx-text-muted)]">
        @ Context & Files
      </div>
      <div className="max-h-60 overflow-y-auto">
        {matches.map((m, idx) => (
          <button
            key={m.token}
            onClick={() => onPick(m.token)}
            className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
              idx === activeIndex ? "bg-white/[0.1]" : "hover:bg-white/[0.06]"
            }`}
          >
            <span className={`truncate font-mono font-medium ${m.kind === "file" ? "text-zinc-100" : "text-[var(--kx-tertiary)]"}`}>
              {m.label}
            </span>
            <span className="shrink-0 truncate text-[11px] text-[var(--kx-text-muted)]">{m.desc}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

export const ThinkingPopover: React.FC<{
  effort: ReasoningEffort | null;
  locale: string;
  onChangeEffort: (val: string) => void;
  onClose: () => void;
}> = ({ effort, locale, onChangeEffort, onClose }) => (
  <div
    className="absolute bottom-full left-6 z-30 mb-2 w-[310px] overflow-hidden rounded-xl border border-[var(--kx-hairline)] p-2 shadow-2xl"
    style={{ background: "var(--kx-surface-high)" }}
  >
    <div className="mb-1.5 flex items-center justify-between px-2 py-1">
      <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--kx-text)]">
        <Brain size={13} className="text-[var(--kx-secondary)]" />
        <span>{locale === "en" ? "Model thinking depth" : "Глубина размышления модели"}</span>
      </span>
      <button onClick={onClose} className="rounded p-0.5 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]">
        <X size={13} />
      </button>
    </div>
    <div className="space-y-0.5">
      {THINKING_LEVELS.map((lvl) => {
        const active = (effort ?? "") === lvl.value;
        return (
          <button
            key={lvl.labelEn}
            onClick={() => {
              onChangeEffort(lvl.value);
              onClose();
            }}
            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
              active
                ? "bg-[var(--kx-secondary)]/18 text-[var(--kx-secondary)]"
                : "text-[var(--kx-text)] hover:bg-white/[0.06]"
            }`}
          >
            <span className="font-medium">{locale === "en" ? lvl.labelEn : lvl.labelRu}</span>
            <span className="truncate pl-2 text-[11px] text-[var(--kx-text-muted)]">{lvl.descRu}</span>
          </button>
        );
      })}
    </div>
  </div>
);

export const PermissionModePopover: React.FC<{
  mode: PermissionMode;
  locale: string;
  onSelect: (mode: PermissionMode) => void;
  onClose: () => void;
}> = ({ mode, locale, onSelect, onClose }) => (
  <div
    className="kx-surface-pop w-[300px] overflow-hidden rounded-2xl p-2.5"
    onPointerDown={(e) => e.stopPropagation()}
  >
    <div className="mb-1.5 flex items-center justify-between px-2 py-1">
      <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--kx-text)]">
        <ShieldCheck size={13} className="text-[var(--kx-primary)]" />
        <span>{locale === "en" ? "Permission mode" : "Режим разрешений"}</span>
      </span>
      <button onClick={onClose} className="rounded p-0.5 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]">
        <X size={13} />
      </button>
    </div>
    <div className="space-y-0.5">
      {PERMISSION_MODES.map((m) => {
        const active = mode === m.id;
        return (
          <button
            key={m.id}
            onClick={() => {
              onSelect(m.id);
              onClose();
            }}
            className={`flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-left transition ${
              active
                ? m.danger
                  ? "bg-red-500/20 text-red-200"
                  : "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                : "text-[var(--kx-text)] hover:bg-white/[0.06]"
            }`}
          >
            <span className="flex items-center justify-between text-xs font-medium">
              <span>{locale === "en" ? m.labelEn : m.labelRu}</span>
              {m.danger && <ShieldAlert size={12} className="text-red-400" />}
            </span>
            <span className="text-[11px] leading-snug text-[var(--kx-text-muted)]">{m.descRu}</span>
          </button>
        );
      })}
    </div>
  </div>
);

export const ProjectFolderPopover: React.FC<{
  folders: FolderEntity[];
  activeFolder: FolderEntity | null;
  onPickNewPcFolder: () => void;
  onSelectFolder: (folderId: string | null) => void;
  onRelocateFolder: (folderId: string) => void;
  onOpenInExplorer: (dirPath: string) => void;
  onClose: () => void;
}> = ({ folders, activeFolder, onPickNewPcFolder, onSelectFolder, onRelocateFolder, onOpenInExplorer, onClose }) => {
  const isInAppData = Boolean(activeFolder?.workspacePath && /appdata[\\/]+roaming[\\/]+invokerkx3/i.test(activeFolder.workspacePath));
  return (
    <div
      className="kx-surface-pop w-[350px] overflow-hidden rounded-2xl p-2.5"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--kx-text)]">
          <FolderGit2 size={13} className="text-[var(--kx-primary)]" />
          <span>Папка сохранения проекта на ПК</span>
        </span>
        <button onClick={onClose} className="rounded p-0.5 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]">
          <X size={13} />
        </button>
      </div>

      {activeFolder?.workspacePath && (
        <div className="mb-2 rounded-lg border border-[var(--kx-hairline)] bg-black/25 p-2 text-[11px]">
          <div className="truncate font-mono text-[var(--kx-text)]" title={activeFolder.workspacePath}>
            {activeFolder.workspacePath}
          </div>
          {isInAppData && (
            <div className="mt-1 text-[10.5px] text-amber-300">
              Сейчас внутри AppData — выберите удобную папку на диске ниже.
            </div>
          )}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button
              onClick={() => {
                onOpenInExplorer(activeFolder.workspacePath!);
                onClose();
              }}
              className="flex items-center gap-1 rounded border border-[var(--kx-hairline)] bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-[var(--kx-text)] hover:bg-white/[0.09]"
            >
              <ExternalLink size={10} /> Открыть в Проводнике
            </button>
            <button
              onClick={() => {
                onRelocateFolder(activeFolder.id);
                onClose();
              }}
              className="flex items-center gap-1 rounded border border-[var(--kx-primary)]/45 bg-[var(--kx-primary-container)]/50 px-2 py-0.5 text-[10.5px] font-medium text-[var(--kx-primary)] hover:bg-[var(--kx-primary-container)]"
            >
              <FolderOpen size={10} /> Сменить путь на ПК…
            </button>
          </div>
        </div>
      )}

      <button
        onClick={() => {
          onPickNewPcFolder();
          onClose();
        }}
        className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition hover:brightness-110"
        style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
      >
        <FolderPlus size={13} />
        <span>Выбрать любую папку на ПК…</span>
      </button>

      {folders.length > 0 && (
        <div className="max-h-44 space-y-0.5 overflow-y-auto pr-0.5">
          {folders.map((f) => {
            const selected = activeFolder?.id === f.id;
            return (
              <button
                key={f.id}
                onClick={() => {
                  onSelectFolder(f.id);
                  onClose();
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                  selected ? "bg-[var(--kx-primary-container)]/60 text-[var(--kx-primary)]" : "text-[var(--kx-text)] hover:bg-white/[0.06]"
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{f.name}</div>
                  {f.workspacePath && (
                    <div className="truncate font-mono text-[10px] text-[var(--kx-text-muted)]">{f.workspacePath}</div>
                  )}
                </div>
                {selected && <Check size={13} className="shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const ModelPickerPopover: React.FC<{
  settings: AppSettings;
  activeSelection: ModelSelection | null;
  modelsByProvider: Record<string, ModelDescriptor[]>;
  onLoadProvider: (providerId: string) => void;
  onSelectModel: (providerId: string, modelId: string) => void;
  onToggleFavorite: (providerId: string, modelId: string) => void;
  onToggleAutoRoute?: (enabled: boolean) => void;
  onRepairModel?: (providerId: string, modelId: string) => Promise<void>;
  onClose: () => void;
}> = ({
  settings,
  activeSelection,
  modelsByProvider,
  onLoadProvider,
  onSelectModel,
  onToggleFavorite,
  onToggleAutoRoute,
  onRepairModel,
  onClose,
}) => {
  const [search, setSearch] = useState("");
  const [policyFilter, setPolicyFilter] = useState<"all" | ModelPolicyKind>("all");
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [taskFilter, setTaskFilter] = useState<"all" | ModelTaskStrength>("all");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [fixingKey, setFixingKey] = useState<string | null>(null);
  const [hfSnapshot, setHfSnapshot] = useState<{
    connected: boolean;
    requiresAuth: boolean;
    models: Array<{
      id: string;
      name: string;
      category: "image" | "video" | "audio" | "tool";
      toolName?: string;
      description?: string;
      source: "live_mcp" | "mcp_tool";
    }>;
    accountSummary?: string;
    error?: string;
  } | null>(null);
  const [loadingHf, setLoadingHf] = useState(false);
  const [connectingHf, setConnectingHf] = useState(false);

  const openMediaStudioWithPreset = useWorkstationStore((s) => s.openMediaStudioWithPreset);
  const setComposerPrefill = useWorkstationStore((s) => s.setComposerPrefill);
  const showToast = useWorkstationStore((s) => s.showToast);

  const favorites = settings.favoriteModels ?? [];
  const overrides = settings.chat.modelPolicyOverrides ?? {};
  const autoRoute = Boolean(settings.chat.autoTaskRouting);
  const isFav = (pid: string, mid: string) => favorites.some((f) => f.providerId === pid && f.modelId === mid);
  const locale = settings.ui.locale;
  const isRu = locale !== "en";

  const loadHiggsfieldModels = async (forceRefresh = false) => {
    setLoadingHf(true);
    try {
      const snap = await window.kx3.mcp.listHiggsfieldModels(forceRefresh);
      setHfSnapshot(snap);
    } catch {
      // ignore if preload unavailable
    } finally {
      setLoadingHf(false);
    }
  };

  const handleConnectHiggsfield = async (forceReauth = false) => {
    setConnectingHf(true);
    try {
      showToast(isRu ? "Открыт браузер для входа в Higgsfield OAuth…" : "Browser opened for Higgsfield OAuth sign-in…");
      const res = await window.kx3.mcp.connectHiggsfield(forceReauth);
      await useWorkstationStore.getState().refreshSettings();
      await useWorkstationStore.getState().refreshSkillsMcp();
      await loadHiggsfieldModels(true);
      if (res.ok) {
        showToast(isRu ? `Higgsfield подключён (${res.toolCount} инстр.)` : `Higgsfield connected (${res.toolCount} tools)`);
      } else {
        showToast(res.error || `Higgsfield: ${res.status}`);
      }
    } finally {
      setConnectingHf(false);
    }
  };

  // Auto-load models for active / configured providers + Higgsfield MCP on open
  useEffect(() => {
    for (const p of settings.providers) {
      const hasList = (modelsByProvider[p.id]?.length ?? 0) > 0;
      const isConfigured = Boolean(
        p.apiKey?.trim() || p.chatGptAuth?.accessToken || p.format === "LOCAL_GGUF" || p.id === activeSelection?.providerId,
      );
      if (!hasList && isConfigured) {
        onLoadProvider(p.id);
      }
    }
    void loadHiggsfieldModels(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRepair = async (pid: string, mid: string) => {
    const key = `${pid}:${mid}`;
    setFixingKey(key);
    try {
      if (onRepairModel) {
        await onRepairModel(pid, mid);
      } else {
        await window.kx3.providers.diagnoseAndRepairModel(pid, mid);
        onLoadProvider(pid);
      }
    } finally {
      setFixingKey(null);
    }
  };

  const taskChips: Array<{ id: "all" | ModelTaskStrength; label: string }> = [
    { id: "all", label: locale === "en" ? "Any Task" : "Все задачи" },
    { id: "coding", label: "Coding" },
    { id: "reasoning", label: "Reasoning" },
    { id: "vision", label: "Vision" },
    { id: "image", label: "Image" },
    { id: "video", label: "Video" },
    { id: "fast", label: "Fast" },
    { id: "creative", label: "Creative" },
  ];

  return (
    <div
      className="kx-surface-pop w-[520px] max-w-[92vw] overflow-hidden rounded-2xl p-3"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="text-[13px] font-semibold text-[var(--kx-text)]">
            {locale === "en" ? "Models" : "Модели"}
          </span>
          {onToggleAutoRoute && (
            <div className="flex items-center gap-1.5">
              <Sparkles size={11} className="text-[var(--kx-primary)]" />
              <span className="text-[11px] text-[var(--kx-text-muted)]">Auto</span>
              <GlassSwitch
                checked={autoRoute}
                onChange={onToggleAutoRoute}
                label="Auto Task Router"
              />
            </div>
          )}
        </div>
        <button onClick={onClose} className="kx-btn-icon h-6 w-6">
          <X size={13} />
        </button>
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={locale === "en" ? "Search model ID, vendor, or capability…" : "Поиск модели, провайдера…"}
        autoFocus
        className="mb-2 w-full rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1.5 text-xs outline-none focus:border-[var(--kx-primary)]/50"
      />

      {/* Row 1: Policy Filter (All | Uncensored | Censored | Local | Favorites) */}
      <div className="mb-2 flex flex-wrap items-center gap-1 text-[11px]">
        {(
          [
            { id: "all", label: locale === "en" ? "All" : "Все" },
            { id: "uncensored", label: "Uncensored" },
            { id: "censored", label: "Censored" },
            { id: "local", label: "Local" },
          ] as Array<{ id: "all" | ModelPolicyKind; label: string }>
        ).map((pol) => (
          <button
            key={pol.id}
            onClick={() => {
              setPolicyFilter(pol.id);
              setOnlyFavorites(false);
            }}
            className={`rounded-md px-2.5 py-0.5 font-medium ${
              !onlyFavorites && policyFilter === pol.id
                ? "kx-btn-active"
                : "kx-btn"
            }`}
          >
            {pol.label}
          </button>
        ))}
        <button
          onClick={() => setOnlyFavorites((v) => !v)}
          className={`ml-auto flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
            onlyFavorites
              ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
              : "bg-white/[0.04] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
          }`}
        >
          <Star size={11} className={onlyFavorites ? "fill-current" : ""} />
          <span>{favorites.length}</span>
        </button>
      </div>

      {/* Row 2: Provider Filter Strip with real bundled Vendor SVGs */}
      <div className="mb-2 flex items-center gap-1 overflow-x-auto pb-0.5 text-[10.5px]">
        <button
          onClick={() => setProviderFilter("all")}
          className={`shrink-0 rounded-md border px-2 py-0.5 transition ${
            providerFilter === "all"
              ? "border-[var(--kx-primary)]/50 bg-[var(--kx-primary-container)]/50 text-[var(--kx-primary)]"
              : "border-[var(--kx-hairline)] bg-white/[0.025] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
          }`}
        >
          {locale === "en" ? "All Providers" : "Все провайдеры"}
        </button>
        {settings.providers.map((p) => {
          const vk = inferVendorKey("", p.name, p.format);
          const active = providerFilter === p.id;
          return (
            <button
              key={p.id}
              onClick={() => setProviderFilter(p.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 transition ${
                active
                  ? "kx-glass-btn-active"
                  : "border-[var(--kx-hairline)] bg-white/[0.025] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
              }`}
            >
              <img src={`./assets/vendors/ic_vendor_${vk}.svg`} alt="" className="h-3 w-3 object-contain opacity-90" />
              <span>{p.name}</span>
            </button>
          );
        })}
        <button
          onClick={() => setProviderFilter("__higgsfield__")}
          className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 transition ${
            providerFilter === "__higgsfield__"
              ? "kx-glass-btn-active"
              : "border-[var(--kx-hairline)] bg-white/[0.025] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
          }`}
          title="Higgsfield AI MCP (Image & Video Models)"
        >
          <Clapperboard size={11} className="text-pink-300" />
          <span>Higgsfield AI</span>
          <span
            className={`h-1.5 w-1.5 rounded-full ${hfSnapshot?.connected ? "bg-emerald-400" : "bg-amber-400/80"}`}
          />
          {hfSnapshot?.connected && hfSnapshot.models.length > 0 && (
            <span className="font-mono text-[9.5px] opacity-80">{hfSnapshot.models.length}</span>
          )}
        </button>
      </div>

      {/* Row 3: Task / Capability Chips */}
      <div className="mb-2.5 flex flex-wrap items-center gap-1 text-[10.5px]">
        {taskChips.map((chip) => (
          <button
            key={chip.id}
            onClick={() => setTaskFilter(chip.id)}
            className={`rounded-md px-2 py-0.5 font-medium transition ${
              taskFilter === chip.id
                ? "bg-[var(--kx-secondary)]/20 text-[var(--kx-secondary)]"
                : "bg-white/[0.03] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
            }`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <div className="max-h-[380px] space-y-2 overflow-y-auto pr-1">
        {/* Pinned Favorites Section */}
        {favorites.length > 0 && policyFilter === "all" && providerFilter === "all" && taskFilter === "all" && (
          <div className="rounded-lg border border-[var(--kx-primary)]/20 bg-[var(--kx-primary)]/[0.04] p-1.5">
            <div className="mb-1 flex items-center gap-1.5 px-1.5 text-[11px] font-medium text-[var(--kx-primary)]">
              <Star size={11} className="fill-current" />
              <span>{locale === "en" ? "Pinned favorites" : "Избранные модели"}</span>
            </div>
            {favorites
              .filter((f) => !search.trim() || f.modelId.toLowerCase().includes(search.toLowerCase()))
              .map((fav) => {
                const prov = settings.providers.find((p) => p.id === fav.providerId);
                const vk = inferVendorKey(fav.modelId, prov?.name, prov?.format);
                const selected = activeSelection?.providerId === fav.providerId && activeSelection?.modelId === fav.modelId;
                return (
                  <div
                    key={`fav:${fav.providerId}:${fav.modelId}`}
                    className={`flex items-center justify-between gap-1 rounded-md px-2 py-1 transition ${
                      selected ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "hover:bg-white/[0.06]"
                    }`}
                  >
                    <button
                      onClick={() => onSelectModel(fav.providerId, fav.modelId)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <img src={`./assets/vendors/ic_vendor_${vk}.svg`} alt="" className="h-3.5 w-3.5 shrink-0 object-contain" />
                      <span className="truncate font-mono text-[11.5px]">{fav.modelId}</span>
                      <span className="ml-auto shrink-0 text-[10px] text-[var(--kx-text-muted)]">{prov?.name ?? fav.providerId}</span>
                    </button>
                    <button
                      onClick={() => onToggleFavorite(fav.providerId, fav.modelId)}
                      className="rounded p-1 text-[var(--kx-primary)] hover:bg-white/10"
                      title="Убрать из избранного"
                    >
                      <Star size={12} className="fill-current" />
                    </button>
                  </div>
                );
              })}
          </div>
        )}

        {/* Higgsfield AI (MCP · Image & Video Models + OAuth Account Login) */}
        {!onlyFavorites &&
          (providerFilter === "all" || providerFilter === "__higgsfield__") &&
          (policyFilter === "all" || providerFilter === "__higgsfield__") &&
          (taskFilter === "all" || taskFilter === "image" || taskFilter === "video") && (
            <div className="rounded-xl border border-pink-400/20 bg-gradient-to-b from-pink-500/[0.06] to-purple-500/[0.03] p-2">
              <div className="mb-1.5 flex items-center justify-between gap-2 px-1 text-[11px]">
                <span className="flex items-center gap-1.5 font-medium text-zinc-100">
                  <Clapperboard size={12} className="text-pink-300" />
                  <span>Higgsfield AI</span>
                  <span className="rounded bg-white/[0.07] px-1 py-0.2 font-mono text-[9.5px] text-zinc-300">MCP</span>
                  {hfSnapshot?.connected && (
                    <span className="font-mono text-[10px] text-emerald-300">
                      ({hfSnapshot.models.length})
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-1.5">
                  {hfSnapshot?.connected && (
                    <>
                      <button
                        type="button"
                        onClick={() => void loadHiggsfieldModels(true)}
                        disabled={loadingHf}
                        className="text-[10.5px] text-[var(--kx-text-muted)] hover:text-white disabled:opacity-50"
                        title={isRu ? "Обновить модели Higgsfield" : "Refresh Higgsfield models"}
                      >
                        <RefreshCw size={11} className={loadingHf ? "animate-spin" : ""} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleConnectHiggsfield(true)}
                        disabled={connectingHf}
                        className="text-[10.5px] text-pink-300 hover:underline disabled:opacity-50"
                      >
                        {isRu ? "Сменить акк" : "Switch acct"}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {!hfSnapshot?.connected ? (
                <div className="flex flex-col gap-2 rounded-lg border border-white/[0.08] bg-black/30 p-2">
                  <div className="text-[11px] leading-snug text-[var(--kx-text-muted)]">
                    {isRu
                      ? "Войдите в аккаунт Higgsfield (OAuth 2.1), чтобы увидеть доступные модели фото/видео и запускать генерацию прямо из InvokerKX3."
                      : "Sign in to your Higgsfield account (OAuth 2.1) to load available image/video models directly inside InvokerKX3."}
                  </div>
                  {hfSnapshot?.error && (
                    <div className="text-[10.5px] text-rose-300">{hfSnapshot.error}</div>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleConnectHiggsfield(false)}
                    disabled={connectingHf}
                    className="kx-btn-primary flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-50"
                  >
                    {connectingHf ? <Loader2 size={12} className="animate-spin" /> : <KeyRound size={12} />}
                    <span>
                      {connectingHf
                        ? isRu ? "Ожидание входа в браузере…" : "Waiting for browser login…"
                        : isRu ? "Войти в аккаунт Higgsfield (OAuth)" : "Sign in to Higgsfield (OAuth)"}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="space-y-1">
                  {hfSnapshot.accountSummary && (
                    <div className="truncate px-1.5 font-mono text-[10px] text-emerald-300/85">
                      {hfSnapshot.accountSummary}
                    </div>
                  )}
                  {(() => {
                    const filteredHf = hfSnapshot.models.filter((m) => {
                      if (taskFilter === "image" && m.category !== "image" && m.category !== "tool") return false;
                      if (taskFilter === "video" && m.category !== "video" && m.category !== "tool") return false;
                      if (search.trim() && !`${m.id} ${m.name} ${m.description ?? ""} higgsfield`.toLowerCase().includes(search.toLowerCase())) {
                        return false;
                      }
                      return true;
                    });
                    if (filteredHf.length === 0) {
                      return (
                        <div className="px-1.5 py-1 text-[10.5px] text-[var(--kx-text-muted)]">
                          {loadingHf
                            ? isRu ? "Загрузка моделей Higgsfield…" : "Loading Higgsfield models…"
                            : isRu ? "Нет моделей под текущий фильтр." : "No Higgsfield models match this filter."}
                        </div>
                      );
                    }
                    return filteredHf.map((m) => (
                      <div
                        key={`hf:${m.id}`}
                        className="flex items-center justify-between gap-1 rounded-md px-2 py-1 transition hover:bg-white/[0.07]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            openMediaStudioWithPreset({
                              backend: "higgsfield",
                              model: m.id,
                              mode: m.category === "video" ? "video" : "image",
                            });
                            showToast(`Higgsfield Media Studio: ${m.name}`);
                            onClose();
                          }}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          title={m.description || `Open ${m.name} in Media Studio`}
                        >
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                          <span className="truncate font-mono text-[11.5px] text-zinc-100">{m.name}</span>
                          <span className="ml-auto shrink-0 rounded bg-pink-500/20 px-1 py-0.2 font-mono text-[9px] uppercase text-pink-200">
                            {m.category === "video" ? "VID" : m.category === "image" ? "IMG" : m.category === "audio" ? "AUD" : "MCP"}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setComposerPrefill(
                              isRu
                                ? `Сгенерируй через Higgsfield MCP (модель ${m.id}): `
                                : `Generate via Higgsfield MCP (model ${m.id}): `,
                            );
                            showToast(`Higgsfield: ${m.id}`);
                            onClose();
                          }}
                          className="kx-glass-btn shrink-0 rounded px-1.5 py-0.5 text-[9.5px] text-zinc-200"
                          title={isRu ? "Вставить команду в чат" : "Insert prompt in chat"}
                        >
                          {isRu ? "В чат" : "Chat"}
                        </button>
                      </div>
                    ));
                  })()}
                </div>
              )}
            </div>
          )}

        {/* Filtered Providers & Models */}
        {!onlyFavorites &&
          providerFilter !== "__higgsfield__" &&
          settings.providers
            .filter((p) => providerFilter === "all" || p.id === providerFilter)
            .map((p) => {
              const list = modelsByProvider[p.id] ?? [];
              const filtered = list.filter((m) => {
                const pol = m.policy ?? inferModelPolicy(m.id, p.baseUrl, overrides[`${p.id}::${m.id}`]);
                const strengths = m.taskStrengths ?? inferTaskStrengths(m.id, m);
                if (search.trim() && !`${m.id} ${m.name} ${p.name}`.toLowerCase().includes(search.toLowerCase())) return false;
                if (policyFilter !== "all" && pol !== policyFilter) return false;
                if (taskFilter !== "all" && !strengths.includes(taskFilter)) return false;
                return true;
              });
              return (
                <div key={p.id}>
                  <div className="flex items-center justify-between px-1.5 py-0.5 text-[11px] font-medium text-[var(--kx-text-muted)]">
                    <span className="flex items-center gap-1.5">
                      <img
                        src={`./assets/vendors/ic_vendor_${inferVendorKey("", p.name, p.format)}.svg`}
                        alt=""
                        className="h-3.5 w-3.5 object-contain"
                      />
                      <span>{p.name}</span>
                      <span className="font-mono text-[10px] opacity-60">({filtered.length})</span>
                    </span>
                    <button onClick={() => onLoadProvider(p.id)} className="text-[11px] text-[var(--kx-primary)] hover:underline">
                      {list.length ? (locale === "en" ? "Refresh" : "Обновить") : locale === "en" ? "Load models" : "Загрузить"}
                    </button>
                  </div>
                  {filtered.map((m) => {
                    const starred = isFav(p.id, m.id);
                    const selected = activeSelection?.providerId === p.id && activeSelection?.modelId === m.id;
                    const pol = m.policy ?? inferModelPolicy(m.id, p.baseUrl, overrides[`${p.id}::${m.id}`]);
                    const vk = m.vendorKey ?? inferVendorKey(m.id, p.name, p.format);
                    const isFixing = fixingKey === `${p.id}:${m.id}`;
                    const healthColor =
                      m.healthStatus === "working"
                        ? "bg-emerald-400"
                        : m.healthStatus === "repaired"
                          ? "bg-amber-400"
                          : m.healthStatus === "degraded"
                            ? "bg-red-400"
                            : "bg-zinc-600";
                    return (
                      <div
                        key={`${p.id}:${m.id}`}
                        className={`flex items-center justify-between gap-1 rounded-md px-2 py-1 transition ${
                          selected ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "hover:bg-white/[0.06]"
                        }`}
                      >
                        <button
                          onClick={() => onSelectModel(p.id, m.id)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${healthColor}`} title={m.healthStatus ?? "unknown"} />
                          <img src={`./assets/vendors/ic_vendor_${vk}.svg`} alt="" className="h-3.5 w-3.5 shrink-0 object-contain" />
                          <span className="truncate font-mono text-[11.5px]">{m.id}</span>
                          <span className="ml-auto flex shrink-0 items-center gap-1 font-mono text-[9.5px] text-[var(--kx-text-muted)]">
                            {pol === "uncensored" && (
                              <span className="rounded bg-amber-500/15 px-1 text-amber-300">OPEN</span>
                            )}
                            {pol === "local" && (
                              <span className="rounded bg-emerald-500/15 px-1 text-emerald-300">LOCAL</span>
                            )}
                            {(() => {
                              const ctx = resolveModelContextWindow({
                                modelId: m.id,
                                apiContextWindow: m.contextWindow,
                                userOverrides: settings.chat.contextWindows,
                              });
                              return ctx ? <span title={`${ctx.toLocaleString()} tokens`}>{formatContextWindowLabel(ctx)}</span> : null;
                            })()}
                            {m.ttftMs ? <span>{m.ttftMs}ms</span> : null}
                          </span>
                        </button>
                        <button
                          onClick={() => void handleRepair(p.id, m.id)}
                          disabled={isFixing}
                          className="rounded p-1 text-[var(--kx-text-muted)]/60 transition hover:bg-white/10 hover:text-[var(--kx-tertiary)] disabled:animate-spin"
                          title={locale === "en" ? "Auto-Fix / Diagnose Model" : "Авто-диагностика и починка модели"}
                        >
                          <Wrench size={11} />
                        </button>
                        <button
                          onClick={() => onToggleFavorite(p.id, m.id)}
                          className={`rounded p-1 transition hover:bg-white/10 ${
                            starred ? "text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)]/45 hover:text-[var(--kx-primary)]"
                          }`}
                          title={starred ? "Убрать из избранного" : "В избранное"}
                        >
                          <Star size={12} className={starred ? "fill-current" : ""} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })}
      </div>
    </div>
  );
};
