import React from "react";
import { Shield, Swords } from "lucide-react";
import { specialKindOf } from "@shared/types/agents";
import { activeTalentDirectives } from "@shared/domain/agentTalents";
import { computeHeroStats, HERO_VISUALS } from "@shared/domain/dotaHeroStats";
import { evaluateProfile } from "@shared/domain/profileProgress";
import { useWorkstationStore } from "@/store/useWorkstationStore";

export const HeroTelemetryTab: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const heroSignatureBuff = useWorkstationStore((s) => s.heroSignatureBuff);
  const toggleHeroSignatureBuff = useWorkstationStore((s) => s.toggleHeroSignatureBuff);
  const navigate = useWorkstationStore((s) => s.navigate);

  if (!settings) return null;
  const activeAgent =
    settings.agents.agents.find((a) => a.id === settings.agents.activeAgentId) ?? settings.agents.agents[0];
  const kind = specialKindOf(activeAgent);
  const meta = kind !== "NONE" ? HERO_VISUALS[kind] : null;
  const profile = evaluateProfile(settings.profile.totalRequests, settings.profile.totalXp);
  const stats = computeHeroStats(activeAgent, profile.level, heroSignatureBuff);
  const directives = activeTalentDirectives(activeAgent, profile.level);

  const setMorphShift = (val: number) => {
    const nextAgents = settings.agents.agents.map((a) =>
      a.id === activeAgent.id ? { ...a, morphlingAgility: val } : a,
    );
    void saveSettings({ ...settings, agents: { ...settings.agents, agents: nextAgents } });
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-[#040508] p-3.5 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          {meta ? (
            <img src={`./assets/heroes/${meta.iconFile}`} alt={meta.name} className="h-9 w-9 rounded object-cover" />
          ) : (
            <Shield size={24} className="text-[var(--kx-primary)]" />
          )}
          <div>
            <div className="font-tactical text-sm tracking-wide" style={{ color: meta?.accentHex ?? "#F5B841" }}>
              {activeAgent.name.toUpperCase()}
            </div>
            <div className="font-mono text-[10.5px] text-[var(--kx-text-muted)]">
              Lv. {stats.level} · {stats.primary} · {profile.tier.nameEn}
            </div>
          </div>
        </div>
        <button
          onClick={() => void navigate("heroes")}
          className="flex items-center gap-1 rounded border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] hover:bg-white/[0.09]"
        >
          <Swords size={12} />
          <span>Full HUD</span>
        </button>
      </div>

      {/* HP / Mana Blades */}
      <div className="mt-3 space-y-1.5 font-mono text-[11px]">
        <div className="flex items-center justify-between rounded bg-emerald-500/15 px-2.5 py-1 text-emerald-300">
          <span>HP {stats.maxHp}</span>
          <span>+{stats.hpRegen.toFixed(1)}/s</span>
        </div>
        <div className="flex items-center justify-between rounded bg-sky-500/15 px-2.5 py-1 text-sky-300">
          <span>MP {stats.maxMana}</span>
          <span>+{stats.manaRegen.toFixed(1)}/s</span>
        </div>
      </div>

      {/* STR / AGI / INT */}
      <div className="mt-3 grid grid-cols-3 gap-1.5 text-center font-mono">
        <div className="chamfer-tile border border-red-500/25 bg-red-500/[0.07] py-1.5">
          <div className="text-[10px] text-red-400">STR</div>
          <div className="text-sm font-bold text-white">{stats.totalStr}</div>
        </div>
        <div className="chamfer-tile border border-emerald-500/25 bg-emerald-500/[0.07] py-1.5">
          <div className="text-[10px] text-emerald-400">AGI</div>
          <div className="text-sm font-bold text-white">{stats.totalAgi}</div>
        </div>
        <div className="chamfer-tile border border-sky-500/25 bg-sky-500/[0.07] py-1.5">
          <div className="text-[10px] text-sky-400">INT</div>
          <div className="text-sm font-bold text-white">{stats.totalInt}</div>
        </div>
      </div>

      {/* Combat Metrics */}
      <div className="mt-3 grid grid-cols-2 gap-1.5 font-mono text-[11px] text-[var(--kx-text-muted)]">
        <div className="rounded bg-white/[0.03] px-2.5 py-1.5">DMG: <strong className="text-white">{stats.attackDamage}{stats.bonusDamage ? ` +${stats.bonusDamage}` : ""}</strong></div>
        <div className="rounded bg-white/[0.03] px-2.5 py-1.5">ARM: <strong className="text-white">{stats.armor.toFixed(1)}</strong></div>
        <div className="rounded bg-white/[0.03] px-2.5 py-1.5">AS: <strong className="text-white">{stats.attackSpeed}</strong></div>
        <div className="rounded bg-white/[0.03] px-2.5 py-1.5">MR: <strong className="text-white">{stats.magicResPct}%</strong></div>
      </div>

      {/* Live Morphling Shift */}
      {kind === "MORPHLING" && (
        <div className="mt-3 rounded-lg border border-cyan-500/30 bg-cyan-500/[0.05] p-2.5">
          <div className="mb-1 flex justify-between font-mono text-[10.5px]">
            <span className="text-red-400">STR {100 - activeAgent.morphlingAgility}%</span>
            <span className="text-cyan-300">ATTRIBUTE SHIFT</span>
            <span className="text-emerald-400">AGI {activeAgent.morphlingAgility}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={activeAgent.morphlingAgility}
            onChange={(e) => setMorphShift(Number(e.target.value))}
            className="w-full accent-cyan-400"
          />
        </div>
      )}

      {/* Signature Overdrive Toggle */}
      {meta && kind !== "MORPHLING" && (
        <button
          onClick={toggleHeroSignatureBuff}
          className="mt-3 w-full rounded-lg border px-3 py-1.5 font-mono text-[11px] font-semibold transition"
          style={{
            borderColor: heroSignatureBuff ? meta.accentHex : "var(--kx-hairline)",
            background: heroSignatureBuff ? `${meta.accentHex}22` : "rgba(255,255,255,0.03)",
            color: heroSignatureBuff ? meta.accentHex : "var(--kx-text-muted)",
          }}
        >
          {meta.signatureAbilityName}: {heroSignatureBuff ? "ACTIVE" : "IDLE"}
        </button>
      )}

      {/* Active Prompt Directives */}
      <div className="mt-4">
        <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-[var(--kx-text-muted)]">
          Active Prompt Directives ({directives.length})
        </div>
        <div className="space-y-1 text-[11px] text-[var(--kx-text-muted)]">
          {directives.length === 0 ? (
            <div className="opacity-60">Open Heroes HUD to configure Lv. 10–30 talents.</div>
          ) : (
            directives.map((d, i) => (
              <div key={i} className="rounded bg-white/[0.025] px-2 py-1">
                • {d}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
