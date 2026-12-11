import React from "react";
import { Sparkles, Zap } from "lucide-react";
import type { AgentProfile } from "@shared/types/agents";
import {
  BUILTIN_ITEMS,
  compactItemBadge,
  type ComputedHeroStats,
  defaultItemStatsFor,
  type HeroVisualMeta,
  resolvedInventorySlots,
} from "@shared/domain/dotaHeroStats";

interface Props {
  agent: AgentProfile;
  meta: HeroVisualMeta;
  stats: ComputedHeroStats;
  signatureActive: boolean;
  onToggleSignature: () => void;
  onMorphShift: (agility: number) => void;
  onOpenSlot: (slotIndex: number) => void;
  onOpenTalents: () => void;
  onActivateHero: () => void;
  isActiveAgent: boolean;
}

export const HeroCombatConsole: React.FC<Props> = ({
  agent,
  meta,
  stats,
  signatureActive,
  onToggleSignature,
  onMorphShift,
  onOpenSlot,
  onOpenTalents,
  onActivateHero,
  isActiveAgent,
}) => {
  const slots = resolvedInventorySlots(agent);

  const resolveItemImg = (val: string): string | null => {
    if (!val) return null;
    const built = BUILTIN_ITEMS.find((i) => i.id === val || (val === "builtin:radiance" && i.id === "builtin:divine_rapier"));
    if (built) return `./assets/heroes/${built.file}`;
    if (val.startsWith("file:///") || val.startsWith("data:")) return val;
    return `file:///${val.replace(/\\/g, "/")}`;
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Header Title + Deploy Hero CTA */}
      <div className="chamfer-panel flex items-center justify-between border border-white/[0.08] bg-[#080A10] px-4 py-3">
        <div>
          <div className="font-tactical text-xl tracking-wider" style={{ color: meta.accentHex }}>
            {meta.name.toUpperCase()}
          </div>
          <div className="font-mono text-xs text-[var(--kx-text-muted)]">
            LV. {stats.level} · {stats.primary} · PATCH 7.42 ENGINE
          </div>
        </div>
        <button
          onClick={onActivateHero}
          className="chamfer-tile px-4 py-2 font-tactical text-xs tracking-wider transition"
          style={{
            background: isActiveAgent ? "rgba(60,232,123,0.18)" : meta.accentHex,
            color: isActiveAgent ? "#3CE87B" : "#040508",
            border: isActiveAgent ? "1px solid rgba(60,232,123,0.45)" : "none",
          }}
        >
          {isActiveAgent ? "ACTIVE IN CHAT" : "DEPLOY HERO"}
        </button>
      </div>

      {/* HP & Mana Blades */}
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="chamfer-tile border border-emerald-500/30 bg-gradient-to-r from-emerald-950/80 to-emerald-900/20 px-3.5 py-2 font-mono">
          <div className="flex items-center justify-between text-xs text-emerald-300">
            <span className="font-bold">{stats.maxHp} HP</span>
            <span>+{stats.hpRegen.toFixed(1)}/s</span>
          </div>
          <div className="mt-1 h-1.5 w-full bg-black/50">
            <div className="h-full w-full bg-emerald-400" />
          </div>
        </div>
        <div className="chamfer-tile border border-sky-500/30 bg-gradient-to-r from-sky-950/80 to-sky-900/20 px-3.5 py-2 font-mono">
          <div className="flex items-center justify-between text-xs text-sky-300">
            <span className="font-bold">{stats.maxMana} MP</span>
            <span>+{stats.manaRegen.toFixed(1)}/s</span>
          </div>
          <div className="mt-1 h-1.5 w-full bg-black/50">
            <div className="h-full w-full bg-sky-400" />
          </div>
        </div>
      </div>

      {/* STR / AGI / INT + Combat Telemetry */}
      <div className="chamfer-panel border border-white/[0.08] bg-[#080A10] p-3.5">
        <div className="grid grid-cols-3 gap-2 font-mono">
          <div className="chamfer-tile border border-red-500/25 bg-red-500/[0.06] px-3 py-2 text-center">
            <div className="text-[10px] font-semibold text-red-400">STRENGTH</div>
            <div className="mt-0.5 text-lg font-bold text-white">
              {stats.baseStr}
              {stats.bonusStr > 0 && <span className="text-xs text-emerald-400"> +{stats.bonusStr}</span>}
            </div>
          </div>
          <div className="chamfer-tile border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2 text-center">
            <div className="text-[10px] font-semibold text-emerald-400">AGILITY</div>
            <div className="mt-0.5 text-lg font-bold text-white">
              {stats.baseAgi}
              {stats.bonusAgi > 0 && <span className="text-xs text-emerald-400"> +{stats.bonusAgi}</span>}
            </div>
          </div>
          <div className="chamfer-tile border border-sky-500/25 bg-sky-500/[0.06] px-3 py-2 text-center">
            <div className="text-[10px] font-semibold text-sky-400">INTELLIGENCE</div>
            <div className="mt-0.5 text-lg font-bold text-white">
              {stats.baseInt}
              {stats.bonusInt > 0 && <span className="text-xs text-emerald-400"> +{stats.bonusInt}</span>}
            </div>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-5 gap-1.5 text-center font-mono text-[11px]">
          <div className="rounded bg-white/[0.03] py-1.5">
            <div className="text-[9.5px] text-[var(--kx-text-muted)]">DMG</div>
            <div className="font-bold text-white">
              {stats.attackDamage}
              {stats.bonusDamage ? <span className="text-emerald-400">+{stats.bonusDamage}</span> : ""}
            </div>
          </div>
          <div className="rounded bg-white/[0.03] py-1.5">
            <div className="text-[9.5px] text-[var(--kx-text-muted)]">ARMOR</div>
            <div className="font-bold text-white">{stats.armor.toFixed(1)}</div>
          </div>
          <div className="rounded bg-white/[0.03] py-1.5">
            <div className="text-[9.5px] text-[var(--kx-text-muted)]">ATK SPD</div>
            <div className="font-bold text-white">{stats.attackSpeed}</div>
          </div>
          <div className="rounded bg-white/[0.03] py-1.5">
            <div className="text-[9.5px] text-[var(--kx-text-muted)]">MAG RES</div>
            <div className="font-bold text-white">{stats.magicResPct}%</div>
          </div>
          <div className="rounded bg-white/[0.03] py-1.5">
            <div className="text-[9.5px] text-[var(--kx-text-muted)]">SPEED</div>
            <div className="font-bold text-white">{stats.moveSpeed}</div>
          </div>
        </div>
      </div>

      {/* 4 Abilities Strip + Talent Tree Button */}
      <div className="chamfer-panel flex items-center justify-between gap-2 border border-white/[0.08] bg-[#080A10] p-3">
        <div className="flex items-center gap-2">
          <button
            onClick={onOpenTalents}
            className="chamfer-tile flex h-14 w-14 flex-col items-center justify-center border border-amber-400/40 bg-amber-500/10 transition hover:bg-amber-500/20"
            title="Level 30 Hero Talent Tree"
          >
            <img src="./assets/heroes/ic_dota_talents.png" alt="Talents" className="h-8 w-8 object-contain" />
            <span className="font-mono text-[9px] text-amber-300">TALENTS</span>
          </button>

          {meta.abilities.map((ab) => (
            <div
              key={ab.name}
              className="chamfer-tile relative h-14 w-14 overflow-hidden border border-white/15 bg-black"
              title={`${ab.hotkey}: ${ab.name}`}
            >
              <img src={`./assets/heroes/${ab.file}`} alt={ab.name} className="h-full w-full object-cover" />
              <span className="absolute left-1 top-0.5 rounded bg-black/75 px-1 font-mono text-[9px] font-bold text-white">
                {ab.hotkey}
              </span>
            </div>
          ))}
        </div>

        <button
          onClick={onToggleSignature}
          className="chamfer-tile flex items-center gap-1.5 border px-3 py-2 font-mono text-xs font-semibold transition"
          style={{
            borderColor: signatureActive ? meta.accentHex : "rgba(255,255,255,0.12)",
            background: signatureActive ? `${meta.accentHex}28` : "rgba(255,255,255,0.03)",
            color: signatureActive ? meta.accentHex : "#B8B1C7",
          }}
        >
          {signatureActive ? <Zap size={14} /> : <Sparkles size={14} />}
          <span>{meta.signatureAbilityName}</span>
        </button>
      </div>

      {/* Morphling Live Attribute Shift Bar */}
      {meta.kind === "MORPHLING" && (
        <div className="chamfer-panel border border-cyan-500/30 bg-[#071118] p-3">
          <div className="mb-1.5 flex items-center justify-between font-mono text-xs">
            <span className="flex items-center gap-1.5 text-red-400">
              <img src="./assets/heroes/skill_morph_str.png" alt="" className="h-5 w-5 rounded-sm" />
              STR {100 - agent.morphlingAgility}%
            </span>
            <span className="text-[11px] text-cyan-300">
              SHIFT {stats.shiftedPoints >= 0 ? `+${stats.shiftedPoints} AGI` : `+${-stats.shiftedPoints} STR`}
            </span>
            <span className="flex items-center gap-1.5 text-emerald-400">
              AGI {agent.morphlingAgility}%
              <img src="./assets/heroes/skill_morph_agi.png" alt="" className="h-5 w-5 rounded-sm" />
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={agent.morphlingAgility}
            onChange={(e) => onMorphShift(Number(e.target.value))}
            className="w-full accent-cyan-400"
          />
        </div>
      )}

      {/* 6-Slot Arsenal */}
      <div className="chamfer-panel border border-white/[0.08] bg-[#080A10] p-3">
        <div className="mb-2 flex items-center justify-between font-mono text-[10.5px] uppercase tracking-wider text-[var(--kx-text-muted)]">
          <span>6-Slot Tactical Arsenal</span>
          <span>Click slot to equip / edit stats</span>
        </div>
        <div className="grid grid-cols-6 gap-2">
          {slots.map((slotVal, idx) => {
            const img = resolveItemImg(slotVal);
            const st = slotVal ? agent.inventorySlotStats?.[idx] ?? defaultItemStatsFor(slotVal) : null;
            const badge = st ? compactItemBadge(st) : "";
            return (
              <button
                key={idx}
                onClick={() => onOpenSlot(idx)}
                className="chamfer-tile relative flex aspect-[4/3] flex-col items-center justify-center overflow-hidden border border-white/15 bg-black/70 transition hover:border-[var(--kx-primary)]"
                title={st?.name || `Empty Slot ${idx + 1}`}
              >
                {img ? (
                  <>
                    <img src={img} alt={st?.name ?? ""} className="h-full w-full object-cover" />
                    {badge && (
                      <span className="absolute bottom-0.5 right-0.5 rounded bg-black/80 px-1 font-mono text-[9px] font-bold text-amber-300">
                        {badge}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="font-mono text-[10px] text-white/25">SLOT {idx + 1}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
