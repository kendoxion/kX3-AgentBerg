import React, { useState } from "react";
import { Image as ImageIcon, Trash2, X } from "lucide-react";
import type { AgentProfile, InventoryItemStats } from "@shared/types/agents";
import { specialKindOf } from "@shared/types/agents";
import { activeTalentDirectives, CHOICE_LEFT, CHOICE_RIGHT, isAllTalentsUnlocked, talentTreeFor } from "@shared/domain/agentTalents";
import { BUILTIN_ITEMS, defaultItemStatsFor, emptyItemStats, resolvedInventorySlots } from "@shared/domain/dotaHeroStats";

export const HeroArsenalModal: React.FC<{
  agent: AgentProfile;
  slotIndex: number | null;
  onClose: () => void;
  onSave: (slotIndex: number, value: string, stats?: InventoryItemStats) => void;
}> = ({ agent, slotIndex, onClose, onSave }) => {
  const curVal = slotIndex != null ? resolvedInventorySlots(agent)[slotIndex] ?? "" : "";
  const curStats = slotIndex != null ? agent.inventorySlotStats?.[slotIndex] ?? defaultItemStatsFor(curVal) : emptyItemStats();
  const [stats, setStats] = useState<InventoryItemStats>(curStats);

  if (slotIndex === null) return null;

  const pickCustomImage = async () => {
    const files = await window.kx3.window.pickFiles([{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }]);
    if (!files[0]) return;
    onSave(slotIndex, files[0], stats);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs" onClick={onClose}>
      <div className="chamfer-panel w-full max-w-[520px] border border-white/15 bg-[#080A10] p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-tactical text-sm tracking-wider text-[var(--kx-primary)]">ARSENAL SLOT #{slotIndex + 1}</h3>
          <button onClick={onClose} className="text-[var(--kx-text-muted)] hover:text-white">
            <X size={16} />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {BUILTIN_ITEMS.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                onSave(slotIndex, item.id, item.stats);
                onClose();
              }}
              className={`chamfer-tile flex flex-col items-center gap-1 border p-2 text-center text-[11px] transition ${
                curVal === item.id ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)]/40" : "border-white/10 bg-black/50 hover:border-white/30"
              }`}
            >
              <img src={`./assets/heroes/${item.file}`} alt={item.stats.name} className="h-10 w-14 rounded object-cover" />
              <span className="font-medium text-white">{item.stats.name}</span>
            </button>
          ))}
        </div>

        <div className="mt-4 border-t border-white/10 pt-3">
          <div className="mb-2 font-mono text-[10.5px] uppercase text-[var(--kx-text-muted)]">Custom Slot Stats</div>
          <div className="grid grid-cols-4 gap-2 font-mono text-[11px]">
            {(["str", "agi", "intel", "damage", "armor", "hp", "mana", "moveSpeed"] as const).map((field) => (
              <label key={field} className="flex flex-col gap-0.5 text-[10px] text-[var(--kx-text-muted)]">
                <span>{field.toUpperCase()}</span>
                <input
                  type="number"
                  value={stats[field]}
                  onChange={(e) => setStats((s) => ({ ...s, [field]: Number(e.target.value) || 0 }))}
                  className="rounded border border-white/10 bg-black/60 px-2 py-1 text-white outline-none"
                />
              </label>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <button
                onClick={() => void pickCustomImage()}
                className="flex items-center gap-1 rounded border border-white/15 bg-white/5 px-3 py-1.5 text-xs hover:bg-white/10"
              >
                <ImageIcon size={13} />
                <span>Custom Icon</span>
              </button>
              <button
                onClick={() => { onSave(slotIndex, "", emptyItemStats()); onClose(); }}
                className="flex items-center gap-1 rounded border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/20"
              >
                <Trash2 size={13} />
                <span>Clear</span>
              </button>
            </div>
            <button
              onClick={() => { onSave(slotIndex, curVal || "custom", stats); onClose(); }}
              className="rounded px-4 py-1.5 text-xs font-semibold"
              style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
            >
              Apply Stats
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const TalentTreeModal: React.FC<{
  agent: AgentProfile;
  profileLevel: number;
  isRu: boolean;
  open: boolean;
  onClose: () => void;
  onToggleTalent: (level: number, choice: 0 | 1) => void;
  onToggleLv30All: () => void;
}> = ({ agent, profileLevel, isRu, open, onClose, onToggleTalent, onToggleLv30All }) => {
  if (!open) return null;
  const kind = specialKindOf(agent);
  const tree = [...talentTreeFor(kind)].reverse(); // Lv. 25 down to Lv. 10 like Dota 2!
  const allUnlocked = isAllTalentsUnlocked(agent, profileLevel);
  const directives = activeTalentDirectives(agent, profileLevel);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs" onClick={onClose}>
      <div className="chamfer-panel w-full max-w-[680px] border border-amber-400/30 bg-[#080A10] p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="font-tactical text-base tracking-wider text-amber-300">{agent.name.toUpperCase()} · TALENT TREE</h3>
            <p className="text-xs text-[var(--kx-text-muted)]">Active talents steer the hero&apos;s live system prompt directives</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onToggleLv30All}
              className={`rounded border px-2.5 py-1 font-mono text-[11px] font-semibold ${
                allUnlocked ? "border-amber-400 bg-amber-400/20 text-amber-300" : "border-white/15 bg-white/5 text-[var(--kx-text-muted)]"
              }`}
            >
              LV. 30 GRANDMASTER ALL: {allUnlocked ? "ON" : "OFF"}
            </button>
            <button onClick={onClose} className="text-[var(--kx-text-muted)] hover:text-white">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="space-y-2.5">
          {tree.map((tier) => {
            const leftOn = allUnlocked || agent.talentChoices[tier.level] === CHOICE_LEFT;
            const rightOn = allUnlocked || agent.talentChoices[tier.level] === CHOICE_RIGHT;
            return (
              <div key={tier.level} className="grid grid-cols-[1fr_54px_1fr] items-center gap-2">
                <button
                  onClick={() => onToggleTalent(tier.level, CHOICE_LEFT)}
                  className={`chamfer-tile border px-3 py-2.5 text-right text-xs transition ${
                    leftOn
                      ? "border-amber-400/70 bg-amber-400/15 text-amber-100"
                      : "border-white/10 bg-black/50 text-[var(--kx-text-muted)] hover:border-white/25"
                  }`}
                >
                  <div className="font-semibold">{isRu ? tier.left.titleRu : tier.left.titleEn}</div>
                </button>
                <div className="flex h-10 w-10 items-center justify-center justify-self-center rounded-full border border-amber-400/50 bg-black font-mono text-xs font-bold text-amber-300">
                  {tier.level}
                </div>
                <button
                  onClick={() => onToggleTalent(tier.level, CHOICE_RIGHT)}
                  className={`chamfer-tile border px-3 py-2.5 text-left text-xs transition ${
                    rightOn
                      ? "border-amber-400/70 bg-amber-400/15 text-amber-100"
                      : "border-white/10 bg-black/50 text-[var(--kx-text-muted)] hover:border-white/25"
                  }`}
                >
                  <div className="font-semibold">{isRu ? tier.right.titleRu : tier.right.titleEn}</div>
                </button>
              </div>
            );
          })}
        </div>

        {directives.length > 0 && (
          <div className="mt-4 max-h-28 overflow-y-auto rounded-lg border border-white/10 bg-black/40 p-2.5 font-mono text-[11px] text-[var(--kx-text-muted)]">
            {directives.map((d, i) => (
              <div key={i}>• {d}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
