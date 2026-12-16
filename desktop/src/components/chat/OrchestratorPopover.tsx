import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, Layers, Search, Wand2, X } from "lucide-react";
import type { OrchestratorModelTarget, OrchestratorStrategy } from "@shared/types/harness";
import type { AppSettings, ModelDescriptor } from "@shared/types/settings";
import { inferVendorKey } from "@shared/domain/taskModelRouter";
import { GlassSwitch } from "@/components/ui/GlassSwitch";

const STRATEGIES: Array<{ id: OrchestratorStrategy; label: string }> = [
  { id: "parallel_swarm", label: "Swarm" },
  { id: "council_synthesis", label: "Council" },
  { id: "coder_critic", label: "Coder + Critic" },
];

const ROLES: Array<OrchestratorModelTarget["role"]> = ["coder", "architect", "reviewer", "researcher", "synthesizer"];

interface CandidateModel {
  providerId: string;
  providerName: string;
  providerFormat: string;
  modelId: string;
}

export const OrchestratorPopover: React.FC<{
  settings: AppSettings;
  modelsByProvider: Record<string, ModelDescriptor[]>;
  enabled: boolean;
  strategy: OrchestratorStrategy;
  targets: OrchestratorModelTarget[];
  locale: string;
  onSetEnabled: (enabled: boolean) => void;
  onSetStrategy: (strategy: OrchestratorStrategy) => void;
  onSetTargets: (targets: OrchestratorModelTarget[]) => void;
  onLoadProvider: (providerId: string) => void;
  onClose: () => void;
}> = ({
  settings,
  modelsByProvider,
  enabled,
  strategy,
  targets,
  locale,
  onSetEnabled,
  onSetStrategy,
  onSetTargets,
  onLoadProvider,
  onClose,
}) => {
  const [search, setSearch] = useState("");
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [clampShiftX, setClampShiftX] = useState(0);
  const popoverRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 12;
    if (rect.left < pad) {
      setClampShiftX(Math.round(pad - rect.left));
    } else if (rect.right > window.innerWidth - pad) {
      setClampShiftX(Math.round(window.innerWidth - pad - rect.right));
    }
  }, []);

  const candidates = useMemo<CandidateModel[]>(() => {
    const out: CandidateModel[] = [];
    const seen = new Set<string>();
    const add = (providerId: string, providerName: string, providerFormat: string, modelId: string) => {
      const key = `${providerId}::${modelId}`;
      if (!modelId.trim() || seen.has(key)) return;
      seen.add(key);
      out.push({ providerId, providerName, providerFormat, modelId });
    };

    for (const fav of settings.favoriteModels ?? []) {
      const p = settings.providers.find((x) => x.id === fav.providerId);
      if (p) add(p.id, p.name, p.format, fav.modelId);
    }

    if (settings.activeSelection) {
      const p = settings.providers.find((x) => x.id === settings.activeSelection!.providerId);
      if (p) add(p.id, p.name, p.format, settings.activeSelection.modelId);
    }

    for (const p of settings.providers) {
      const loaded = modelsByProvider[p.id] ?? [];
      for (const m of loaded) add(p.id, p.name, p.format, m.id);
      const rem = settings.rememberedModels?.[p.id]?.modelId;
      if (rem) add(p.id, p.name, p.format, rem);
    }
    return out;
  }, [settings, modelsByProvider]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates
      .filter((c) => (providerFilter === "all" ? true : c.providerId === providerFilter))
      .filter((c) => !q || c.modelId.toLowerCase().includes(q) || c.providerName.toLowerCase().includes(q))
      .slice(0, 60);
  }, [candidates, providerFilter, search]);

  const isSelected = (providerId: string, modelId: string) =>
    targets.some((t) => t.providerId === providerId && t.modelId === modelId);

  const toggleTarget = (c: CandidateModel) => {
    if (isSelected(c.providerId, c.modelId)) {
      const next = targets.filter((t) => !(t.providerId === c.providerId && t.modelId === c.modelId));
      onSetTargets(next);
      if (next.length < 2) onSetEnabled(false);
    } else {
      if (targets.length >= 5) return;
      const defaultRole: OrchestratorModelTarget["role"] =
        targets.length === 0 ? "coder" : targets.length === 1 ? "reviewer" : targets.length === 2 ? "architect" : "researcher";
      const next = [...targets, { providerId: c.providerId, modelId: c.modelId, role: defaultRole }];
      onSetTargets(next);
      if (next.length >= 2) onSetEnabled(true);
    }
  };

  const cycleRole = (idx: number) => {
    const cur = targets[idx];
    if (!cur) return;
    const nextRole = ROLES[(ROLES.indexOf(cur.role) + 1) % ROLES.length];
    onSetTargets(targets.map((t, i) => (i === idx ? { ...t, role: nextRole } : t)));
  };

  const autoPickTop3 = () => {
    const picked: OrchestratorModelTarget[] = [];
    const roleOrder: Array<OrchestratorModelTarget["role"]> = ["coder", "architect", "reviewer"];
    const preferPatterns = [/opus|sonnet|claude/i, /gpt-6|gpt-5|codex|o3/i, /deepseek|gemini-4|gemini-2\.5/i];
    for (const rx of preferPatterns) {
      const match = candidates.find(
        (c) => rx.test(c.modelId) && !picked.some((p) => p.providerId === c.providerId && p.modelId === c.modelId),
      );
      if (match) {
        picked.push({ providerId: match.providerId, modelId: match.modelId, role: roleOrder[picked.length] ?? "researcher" });
      }
    }
    for (const c of candidates) {
      if (picked.length >= 3) break;
      if (!picked.some((p) => p.providerId === c.providerId && p.modelId === c.modelId)) {
        picked.push({ providerId: c.providerId, modelId: c.modelId, role: roleOrder[picked.length] ?? "researcher" });
      }
    }
    if (picked.length >= 2) {
      onSetTargets(picked);
      onSetEnabled(true);
    }
  };

  return (
    <div
      ref={popoverRef}
      className="kx-glass-surface kx-iridescent-frame absolute bottom-full left-1/2 z-50 mb-2.5 w-[440px] max-w-[92vw] overflow-hidden rounded-[22px] p-3.5"
      style={{
        transform: `translateX(calc(-50% + ${clampShiftX}px))`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers size={14} className="text-pink-400" />
          <span className="text-[13px] font-semibold text-[var(--kx-text)]">
            {locale === "en" ? "Orchestrator" : "Оркестратор"}
          </span>
          <span className="rounded-full border border-white/12 bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] text-[var(--kx-text-muted)]">
            {targets.length}/5
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={autoPickTop3}
            className="kx-glass-btn flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium text-white"
          >
            <Wand2 size={10} className="text-pink-300" />
            <span>Top 3</span>
          </button>
          <GlassSwitch
            checked={enabled}
            disabled={targets.length < 2 && !enabled}
            onChange={onSetEnabled}
            label="Toggle Multi-Model Orchestrator"
          />
          <button type="button" onClick={onClose} className="kx-glass-icon h-6 w-6 text-[var(--kx-text-muted)] hover:text-white">
            <X size={12} />
          </button>
        </div>
      </div>

      {/* Strategy Picker */}
      <div className="mb-2.5 grid grid-cols-3 gap-1.5">
        {STRATEGIES.map((st) => (
          <button
            key={st.id}
            type="button"
            onClick={() => onSetStrategy(st.id)}
            className={`rounded-xl px-2 py-1.5 text-[11px] font-medium ${
              strategy === st.id ? "kx-glass-btn-active" : "kx-glass-btn text-[var(--kx-text-muted)] hover:text-white"
            }`}
          >
            {st.label}
          </button>
        ))}
      </div>

      {/* Selected Roster */}
      {targets.length > 0 && (
        <div className="mb-2.5 flex flex-wrap gap-1.5 rounded-xl border border-white/[0.09] bg-black/30 p-2">
          {targets.map((tg, idx) => {
            const prov = settings.providers.find((p) => p.id === tg.providerId);
            const vk = inferVendorKey(tg.modelId, prov?.name, prov?.format);
            return (
              <div
                key={`${tg.providerId}:${tg.modelId}`}
                className="kx-glass-btn flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px]"
              >
                <img src={`./assets/vendors/ic_vendor_${vk}.svg`} alt="" className="h-3.5 w-3.5 object-contain" />
                <span className="max-w-[120px] truncate font-mono text-[var(--kx-text)]">{tg.modelId}</span>
                <button
                  type="button"
                  onClick={() => cycleRole(idx)}
                  className="rounded-full bg-pink-500/25 px-1.5 py-0.2 font-mono text-[9.5px] uppercase text-pink-200 hover:bg-pink-500/40"
                >
                  {tg.role}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSetTargets(targets.filter((x) => !(x.providerId === tg.providerId && x.modelId === tg.modelId)))
                  }
                  className="text-[var(--kx-text-muted)] hover:text-rose-300"
                >
                  <X size={10} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Search + Provider Filter */}
      <div className="mb-2 flex items-center gap-1.5">
        <div className="flex flex-1 items-center gap-1.5 rounded-xl border border-white/[0.12] bg-black/35 px-2.5 py-1.5">
          <Search size={12} className="text-[var(--kx-text-muted)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={locale === "en" ? "Filter models…" : "Поиск моделей…"}
            className="w-full bg-transparent text-[11.5px] text-[var(--kx-text)] outline-none placeholder:text-[var(--kx-text-muted)]/55"
          />
        </div>
        <select
          value={providerFilter}
          onChange={(e) => {
            const v = e.target.value;
            setProviderFilter(v);
            if (v !== "all") onLoadProvider(v);
          }}
          className="max-w-[130px] rounded-xl border border-white/[0.12] bg-black/45 px-2 py-1.5 text-[11px] text-[var(--kx-text)] outline-none"
        >
          <option value="all" className="bg-[#111]">
            {locale === "en" ? "All" : "Все"}
          </option>
          {settings.providers.map((p) => (
            <option key={p.id} value={p.id} className="bg-[#111]">
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* Scrollable Model List */}
      <div className="max-h-[205px] space-y-1 overflow-y-auto pr-1">
        {filtered.map((c) => {
          const checked = isSelected(c.providerId, c.modelId);
          const vk = inferVendorKey(c.modelId, c.providerName, c.providerFormat);
          return (
            <button
              key={`${c.providerId}::${c.modelId}`}
              type="button"
              onClick={() => toggleTarget(c)}
              className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[11.5px] transition ${
                checked
                  ? "kx-glass-btn-active text-white"
                  : "border border-transparent text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-md border ${
                    checked ? "border-white/70 bg-white/25 text-white" : "border-white/20 bg-black/30"
                  }`}
                >
                  {checked && <Check size={10} />}
                </span>
                <img src={`./assets/vendors/ic_vendor_${vk}.svg`} alt="" className="h-3.5 w-3.5 shrink-0 object-contain" />
                <span className="truncate font-mono">{c.modelId}</span>
              </span>
              <span className="shrink-0 text-[10px] opacity-65">{c.providerName}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
