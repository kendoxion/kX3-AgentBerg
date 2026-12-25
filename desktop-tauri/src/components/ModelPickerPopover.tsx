import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronUp,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Star,
  Zap,
} from "lucide-react";
import { ProviderFormatIcon, shortModelLabel } from "@/components/ProviderIcons";
import type {
  ModelInfo,
  PermissionMode,
  ProviderProfile,
  ReasoningEffort,
  SpeedMode,
} from "@/types";

export const REASONING_LEVELS: Array<{ id: ReasoningEffort; label: string; shortLabel: string }> = [
  { id: "low", label: "Low", shortLabel: "Low" },
  { id: "medium", label: "Medium", shortLabel: "Medium" },
  { id: "high", label: "High", shortLabel: "High" },
  { id: "xhigh", label: "Extra High", shortLabel: "Extra High" },
  { id: "max", label: "Max", shortLabel: "Max" },
  { id: "ultra", label: "Ultra", shortLabel: "Ultra" },
  { id: "persistent", label: "Persistent", shortLabel: "Persistent" },
];

export const PERMISSION_OPTIONS: Array<{
  id: PermissionMode;
  label: string;
  desc: string;
  icon: typeof ShieldOff;
}> = [
  { id: "full_access", label: "Full access", desc: "Auto-approve all workspace tools & commands", icon: ShieldOff },
  { id: "accept_edits", label: "Accept edits", desc: "Auto-approve file edits, ask before shell", icon: ShieldCheck },
  { id: "ask", label: "Ask first", desc: "Require confirmation before edits & shell", icon: ShieldAlert },
  { id: "plan", label: "Plan (read-only)", desc: "Inspect & plan without modifying files", icon: Shield },
];

const FAVORITES_STORAGE_KEY = "kx3:favorite-models";

export function loadFavoriteModels(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return ["codex-cli::gpt-6.3-astra", "codex-cli::gpt-6.2-sol", "codex-cli::gpt-6.1-terra", "codex-cli::gpt-6-luna"];
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return arr.filter((x): x is string => typeof x === "string");
  } catch {
    // ignore storage errors
  }
  return ["codex-cli::gpt-6.3-astra", "codex-cli::gpt-6.2-sol", "codex-cli::gpt-6.1-terra", "codex-cli::gpt-6-luna"];
}

function saveFavoriteModels(list: string[]) {
  try {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

interface ModelPickerPopoverProps {
  open: boolean;
  onClose: () => void;
  providers: ProviderProfile[];
  modelsByProvider: Record<string, ModelInfo[]>;
  isProviderReady: (p: ProviderProfile) => boolean;
  activeProvider: ProviderProfile | null;
  activeModelId: string | null;
  currentEffort: ReasoningEffort;
  speedMode: SpeedMode;
  permissionMode: PermissionMode;
  onFetchModels: (providerId: string) => void;
  onSelectModel: (providerId: string, modelId: string) => void;
  onSelectEffort: (effort: ReasoningEffort) => void;
  onSelectSpeedMode: (mode: SpeedMode) => void;
  onSelectPermission: (mode: PermissionMode) => void;
  onOpenProvidersSettings: () => void;
}

interface DisplayModelEntry {
  provider: ProviderProfile;
  model: ModelInfo;
  key: string;
}

export function ModelPickerPopover({
  open,
  onClose,
  providers,
  modelsByProvider,
  isProviderReady,
  activeProvider,
  activeModelId,
  currentEffort,
  speedMode,
  permissionMode,
  onFetchModels,
  onSelectModel,
  onSelectEffort,
  onSelectSpeedMode,
  onSelectPermission,
  onOpenProvidersSettings,
}: ModelPickerPopoverProps) {
  const [selectedRail, setSelectedRail] = useState<string>(() => activeProvider?.id ?? providers[0]?.id ?? "favorites");
  const [search, setSearch] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [permOpen, setPermOpen] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(() => loadFavoriteModels());

  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Sync rail to active provider whenever popover opens
  useEffect(() => {
    if (!open) return;
    const target = activeProvider?.id ?? providers[0]?.id ?? "favorites";
    setSelectedRail(target);
    setSearch("");
    setShowMore(false);
    setPermOpen(false);
    if (target !== "favorites") {
      onFetchModels(target);
    }
    const timer = setTimeout(() => searchInputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [open, activeProvider?.id]);

  // Close on click outside or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const railProviders = useMemo(() => {
    // Always show Codex & Claude first, plus any enabled/configured providers (and show all when Show more is expanded)
    const primary = providers.filter(
      (p) => p.format === "CODEX_CLI" || p.format === "CLAUDE_CLI" || p.enabled || isProviderReady(p),
    );
    return primary.length > 0 ? primary : providers;
  }, [providers, isProviderReady]);

  const inspectedProvider = useMemo(() => {
    if (selectedRail === "favorites") return null;
    return providers.find((p) => p.id === selectedRail) ?? activeProvider ?? providers[0] ?? null;
  }, [selectedRail, providers, activeProvider]);

  const rawEntries = useMemo<DisplayModelEntry[]>(() => {
    const getModelsFor = (p: ProviderProfile): ModelInfo[] => {
      const loaded = modelsByProvider[p.id];
      if (loaded && loaded.length > 0) return loaded;
      return [{ id: p.defaultModel, name: p.defaultModel, providerId: p.id }];
    };

    if (selectedRail === "favorites") {
      const entries: DisplayModelEntry[] = [];
      for (const favKey of favorites) {
        const [pid, mid] = favKey.split("::");
        const prov = providers.find((p) => p.id === pid);
        if (!prov) continue;
        const models = getModelsFor(prov);
        const found = models.find((m) => m.id === mid) ?? { id: mid, name: mid, providerId: pid };
        entries.push({ provider: prov, model: found, key: favKey });
      }
      if (entries.length > 0) return entries;
      // Fallback: show default models from top providers
      return railProviders.slice(0, 4).map((p) => {
        const m = getModelsFor(p)[0];
        return { provider: p, model: m, key: `${p.id}::${m.id}` };
      });
    }

    if (!inspectedProvider) return [];
    return getModelsFor(inspectedProvider).map((m) => ({
      provider: inspectedProvider,
      model: m,
      key: `${inspectedProvider.id}::${m.id}`,
    }));
  }, [selectedRail, favorites, providers, railProviders, inspectedProvider, modelsByProvider]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rawEntries;
    // When searching, search across ALL providers if no hits in current rail
    const inCurrent = rawEntries.filter(
      (e) =>
        e.model.name.toLowerCase().includes(q) ||
        e.model.id.toLowerCase().includes(q) ||
        e.provider.name.toLowerCase().includes(q),
    );
    if (inCurrent.length > 0) return inCurrent;

    const acrossAll: DisplayModelEntry[] = [];
    for (const p of providers) {
      const list = modelsByProvider[p.id] ?? [{ id: p.defaultModel, name: p.defaultModel, providerId: p.id }];
      for (const m of list) {
        if (
          m.name.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q)
        ) {
          acrossAll.push({ provider: p, model: m, key: `${p.id}::${m.id}` });
        }
      }
    }
    return acrossAll;
  }, [rawEntries, search, providers, modelsByProvider]);

  const visibleEntries = showMore || search.trim().length > 0 ? filteredEntries : filteredEntries.slice(0, 4);
  const hiddenCount = Math.max(0, filteredEntries.length - 4);

  const toggleFavorite = (key: string) => {
    setFavorites((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      saveFavoriteModels(next);
      return next;
    });
  };

  if (!open) return null;

  const permMeta = PERMISSION_OPTIONS.find((p) => p.id === permissionMode) ?? PERMISSION_OPTIONS[0];
  const PermIcon = permMeta.icon;

  return (
    <div
      ref={containerRef}
      className="absolute bottom-9 right-0 z-50 w-[min(668px,calc(100vw-2rem))] overflow-visible rounded-2xl border border-white/[0.1] bg-[#0e1726] text-foreground shadow-[0_24px_70px_rgba(0,0,0,0.85)]"
    >
      {/* Top 3-column section with readable Provider Names + Auto Model Icons */}
      <div className="flex min-h-[312px] max-h-[372px]">
        {/* Left Provider Rail (Icon + Provider Name + Status dot) */}
        <div className="flex w-[168px] shrink-0 flex-col border-r border-white/[0.07] bg-black/25 p-2">
          {/* Favorites Star */}
          <button
            type="button"
            title="Favorite models"
            onClick={() => {
              setSelectedRail("favorites");
              setShowMore(false);
            }}
            className={`relative flex h-8 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-left text-[12px] transition-colors ${
              selectedRail === "favorites"
                ? "bg-primary/20 font-medium text-white"
                : "text-foreground/75 hover:bg-white/[0.05] hover:text-white"
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Star
                className={`h-3.5 w-3.5 shrink-0 ${
                  selectedRail === "favorites" ? "fill-amber-300 text-amber-300" : "text-amber-300/80"
                }`}
              />
              <span className="truncate">Favorites</span>
            </span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
              {favorites.length}
            </span>
          </button>

          <div className="my-1.5 h-px w-full bg-white/[0.07]" />

          {/* Vertical Provider List with Names */}
          <div className="flex min-h-0 flex-1 w-full flex-col gap-0.5 overflow-y-auto pr-0.5">
            {railProviders.map((prov) => {
              const selected = selectedRail === prov.id;
              const ready = isProviderReady(prov);
              return (
                <button
                  key={prov.id}
                  type="button"
                  title={`${prov.name}${ready ? " · Ready" : " · Needs setup"}`}
                  onClick={() => {
                    setSelectedRail(prov.id);
                    setShowMore(false);
                    onFetchModels(prov.id);
                  }}
                  className={`relative flex h-8 w-full shrink-0 items-center justify-between gap-2 rounded-lg px-2 text-left text-[12px] transition-colors ${
                    selected
                      ? "bg-white/[0.09] font-medium text-white"
                      : "text-foreground/75 hover:bg-white/[0.05] hover:text-white"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <ProviderFormatIcon
                      format={prov.format}
                      baseUrl={prov.baseUrl}
                      className="h-4 w-4 shrink-0"
                    />
                    <span className="truncate">{prov.name}</span>
                  </span>
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      ready ? "bg-emerald-400" : "bg-amber-400/50"
                    }`}
                  />
                </button>
              );
            })}
          </div>

          {/* Bottom + Add/Configure Provider */}
          <button
            type="button"
            title="Add or configure providers in Settings"
            onClick={() => {
              onClose();
              onOpenProvidersSettings();
            }}
            className="mt-1.5 flex h-8 w-full shrink-0 items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 text-[11.5px] text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Providers…</span>
          </button>
        </div>

        {/* Middle Models Column */}
        <div className="flex min-w-0 flex-1 flex-col border-r border-white/[0.06]">
          {/* Search models... + Active Provider Label */}
          <div className="flex h-[44px] shrink-0 items-center gap-2 border-b border-white/[0.06] px-3">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground/75" />
            <input
              ref={searchInputRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                inspectedProvider
                  ? `Search ${inspectedProvider.name} models…`
                  : "Search all models…"
              }
              className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground/70 outline-none"
            />
            {inspectedProvider && (
              <span className="shrink-0 rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                {inspectedProvider.name}
              </span>
            )}
          </div>

          {/* Models list */}
          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
            {inspectedProvider && !isProviderReady(inspectedProvider) && (
              <div className="mb-1.5 flex items-center justify-between rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-2.5 py-1.5 text-[11px] text-amber-200">
                <span className="truncate">
                  {inspectedProvider.format === "CLAUDE_CLI" || inspectedProvider.format === "CODEX_CLI"
                    ? `${inspectedProvider.name} not signed in`
                    : `${inspectedProvider.name} needs API key`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenProvidersSettings();
                  }}
                  className="ml-2 shrink-0 font-medium text-primary hover:underline"
                >
                  Setup
                </button>
              </div>
            )}

            <div className="space-y-0.5">
              {visibleEntries.length === 0 ? (
                <div className="px-2.5 py-4 text-[12px] text-muted-foreground">
                  No models match &ldquo;{search}&rdquo;.
                </div>
              ) : (
                visibleEntries.map((entry, idx) => {
                  const isCurrent =
                    activeProvider?.id === entry.provider.id && activeModelId === entry.model.id;
                  const isFav = favorites.includes(entry.key);
                  return (
                    <div
                      key={entry.key}
                      onClick={() => {
                        onSelectModel(entry.provider.id, entry.model.id);
                      }}
                      className={`group flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-[7px] transition-colors ${
                        isCurrent
                          ? "bg-white/[0.06] text-white"
                          : "text-foreground/85 hover:bg-white/[0.05] hover:text-white"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <ProviderFormatIcon
                          format={entry.provider.format}
                          modelId={entry.model.id}
                          baseUrl={entry.provider.baseUrl}
                          className="h-[16px] w-[16px] shrink-0"
                        />
                        <span className="truncate text-[13px] font-normal">
                          {entry.model.name || entry.model.id}
                        </span>
                        {(selectedRail === "favorites" || search.trim()) && (
                          <span className="shrink-0 rounded bg-white/[0.07] px-1.5 py-0.5 text-[9.5px] text-muted-foreground">
                            {entry.provider.name}
                          </span>
                        )}
                        {entry.model.contextWindow && entry.model.contextWindow >= 1_000_000 && (
                          <span className="shrink-0 rounded bg-emerald-500/15 px-1 py-0.5 font-mono text-[9.5px] font-medium text-emerald-300">
                            1M
                          </span>
                        )}
                        {isCurrent && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-foreground/90" />
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          title={isFav ? "Remove from favorites" : "Pin to favorites"}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavorite(entry.key);
                          }}
                          className={`rounded p-0.5 transition-opacity ${
                            isFav
                              ? "text-amber-300 opacity-0 group-hover:opacity-100"
                              : "text-muted-foreground opacity-0 hover:text-foreground group-hover:opacity-100"
                          }`}
                        >
                          <Star className={`h-3 w-3 ${isFav ? "fill-current" : ""}`} />
                        </button>
                        {idx < 4 && !search.trim() && (
                          <kbd className="rounded-md bg-white/[0.08] px-1.5 py-0.5 font-sans text-[11px] font-medium text-foreground/80">
                            Ctrl+{idx + 1}
                          </kbd>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {!search.trim() && hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                className="mt-1 w-full rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-foreground/80 transition-colors hover:bg-white/[0.04] hover:text-white"
              >
                {showMore ? "Show less" : "Show more"}
              </button>
            )}
          </div>
        </div>

        {/* Right Reasoning Column */}
        <div className="flex w-[184px] shrink-0 flex-col">
          {/* Reasoning + active short model name */}
          <div className="flex h-[44px] shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] px-3.5 text-[13px]">
            <span className="text-foreground/85">Reasoning</span>
            <span className="truncate text-[12.5px] text-foreground/75">
              {shortModelLabel(activeModelId)}
            </span>
          </div>

          {/* 7 Reasoning levels matching screenshot 1:1 */}
          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
            <div className="space-y-0.5">
              {REASONING_LEVELS.map((lvl) => {
                const selected = currentEffort === lvl.id;
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => onSelectEffort(lvl.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-[6.5px] text-left text-[13px] transition-colors ${
                      selected
                        ? "bg-white/[0.06] font-medium text-white"
                        : "text-foreground/80 hover:bg-white/[0.04] hover:text-white"
                    }`}
                  >
                    <span>{lvl.label}</span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0 text-foreground/90" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Footer Bar: Standard / ⚡ Fast + Full access ^ */}
      <div className="flex items-center justify-between rounded-b-2xl border-t border-white/[0.06] bg-[#17121b] px-3 py-2">
        {/* Standard | ⚡ Fast segmented toggle */}
        <div className="inline-flex items-center rounded-lg bg-white/[0.03] p-0.5">
          <button
            type="button"
            onClick={() => onSelectSpeedMode("standard")}
            className={`rounded-md px-2.5 py-1 text-[12px] transition-colors ${
              speedMode === "standard"
                ? "bg-white/[0.09] font-medium text-white"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Standard
          </button>
          <button
            type="button"
            onClick={() => onSelectSpeedMode("fast")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[12px] transition-colors ${
              speedMode === "fast"
                ? "bg-white/[0.09] font-medium text-white"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Zap className="h-3 w-3 fill-current" />
            <span>Fast</span>
          </button>
        </div>

        {/* Right Permission mode trigger (`Full access ^`) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setPermOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] text-foreground/85 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <PermIcon className="h-3.5 w-3.5 opacity-85" />
            <span>{permMeta.label}</span>
            <ChevronUp className={`h-3.5 w-3.5 opacity-75 transition-transform ${permOpen ? "rotate-180" : ""}`} />
          </button>

          {permOpen && (
            <div className="absolute bottom-9 right-0 z-[60] w-64 rounded-xl border border-white/[0.11] bg-[#1e1822] p-1.5 shadow-[0_16px_48px_rgba(0,0,0,0.85)]">
              {PERMISSION_OPTIONS.map((pm) => {
                const Icon = pm.icon;
                const active = permissionMode === pm.id;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => {
                      setPermOpen(false);
                      onSelectPermission(pm.id);
                    }}
                    className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      active
                        ? "bg-white/[0.08] text-white"
                        : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
                    }`}
                  >
                    <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-medium text-foreground">{pm.label}</div>
                      <div className="text-[11px] text-muted-foreground">{pm.desc}</div>
                    </div>
                    {active && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
