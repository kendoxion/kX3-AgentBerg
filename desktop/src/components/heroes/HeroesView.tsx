import React, { useState } from "react";
import { Image as ImageIcon, RotateCcw } from "lucide-react";
import {
  ANTI_MAGE_AGENT_ID,
  type InventoryItemStats,
  MORPHLING_AGENT_ID,
  PHANTOM_LANCER_AGENT_ID,
  specialKindOf,
  TERRORBLADE_AGENT_ID,
  TINKER_AGENT_ID,
} from "@shared/types/agents";
import { computeHeroStats, HERO_VISUALS, resolvedInventorySlots } from "@shared/domain/dotaHeroStats";
import { evaluateProfile } from "@shared/domain/profileProgress";
import { useWorkstationStore } from "@/store/useWorkstationStore";
import { HeroCombatConsole } from "./HeroCombatConsole";
import { HeroArsenalModal, TalentTreeModal } from "./HeroModals";
import { HeroSpotlightStage } from "./HeroSpotlightStage";

const SPECIAL_IDS = [
  MORPHLING_AGENT_ID,
  ANTI_MAGE_AGENT_ID,
  PHANTOM_LANCER_AGENT_ID,
  TINKER_AGENT_ID,
  TERRORBLADE_AGENT_ID,
];

export const HeroesView: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const heroSignatureBuff = useWorkstationStore((s) => s.heroSignatureBuff);
  const toggleHeroSignatureBuff = useWorkstationStore((s) => s.toggleHeroSignatureBuff);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [previewLevel, setPreviewLevel] = useState<number>(0);
  const [editingSlot, setEditingSlot] = useState<number | null>(null);
  const [talentsOpen, setTalentsOpen] = useState(false);

  if (!settings) return null;
  const profile = evaluateProfile(settings.profile.totalRequests, settings.profile.totalXp);
  const effectiveLevel = previewLevel >= 1 && previewLevel <= 30 ? previewLevel : profile.level;

  const selectedHero =
    settings.agents.agents.find((a) => a.id === settings.ui.lobbyAgentId) ??
    settings.agents.agents.find((a) => a.id === MORPHLING_AGENT_ID) ??
    settings.agents.agents[0];

  const kind = specialKindOf(selectedHero);
  const meta = kind !== "NONE" ? HERO_VISUALS[kind] : HERO_VISUALS.MORPHLING;
  const stats = computeHeroStats(selectedHero, effectiveLevel, heroSignatureBuff);
  const isRu = settings.ui.locale !== "en";

  const updateHero = (fn: (cur: typeof selectedHero) => typeof selectedHero) => {
    const nextAgents = settings.agents.agents.map((a) => (a.id === selectedHero.id ? fn(a) : a));
    void saveSettings({ ...settings, agents: { ...settings.agents, agents: nextAgents } });
  };

  const selectHeroId = (id: string) => {
    void saveSettings({ ...settings, ui: { ...settings.ui, lobbyAgentId: id } });
  };

  const handleSaveSlot = (slotIdx: number, val: string, itemStats?: InventoryItemStats) => {
    updateHero((h) => {
      const slots = [...resolvedInventorySlots(h)];
      slots[slotIdx] = val;
      const slotStats = { ...(h.inventorySlotStats ?? {}) };
      if (!val) delete slotStats[slotIdx];
      else if (itemStats) slotStats[slotIdx] = itemStats;
      return { ...h, inventorySlots: slots, inventorySlotStats: slotStats };
    });
  };

  const pickLobbyBg = async () => {
    const files = await window.kx3.window.pickFiles([{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }]);
    if (!files[0]) return;
    await saveSettings({ ...settings, ui: { ...settings.ui, lobbyBackgroundPath: files[0] } });
    showToast("Lobby background updated");
  };

  return (
    <section className="flex h-full flex-1 flex-col overflow-hidden bg-[#040508] p-4">
      {/* Top Icon-Only Chamfered Hero Selector Rail (ZERO hero name clutter, ZERO emojis!) */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
        <div className="flex items-center gap-2">
          {SPECIAL_IDS.map((id) => {
            const hero = settings.agents.agents.find((a) => a.id === id);
            if (!hero) return null;
            const k = specialKindOf(hero);
            if (k === "NONE") return null;
            const m = HERO_VISUALS[k];
            const selected = hero.id === selectedHero.id;
            return (
              <button
                key={id}
                onClick={() => selectHeroId(id)}
                className="chamfer-tile relative h-12 w-20 overflow-hidden border-2 transition-all"
                style={{
                  borderColor: selected ? m.accentHex : "rgba(255,255,255,0.12)",
                  boxShadow: selected ? `0 0 18px ${m.accentHex}55` : "none",
                  opacity: selected ? 1 : 0.65,
                }}
                aria-label={m.name}
              >
                <img src={`./assets/heroes/${m.iconFile}`} alt="" className="h-full w-full object-cover" />
              </button>
            );
          })}
        </div>

        {/* Preview Level & Lobby Controls */}
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--kx-text-muted)]">
          <label className="flex items-center gap-2">
            <span>LV. {effectiveLevel}</span>
            <input
              type="range"
              min={1}
              max={30}
              value={effectiveLevel}
              onChange={(e) => setPreviewLevel(Number(e.target.value))}
              className="w-24 accent-[var(--kx-primary)]"
            />
          </label>
          <label className="flex items-center gap-2">
            <span>SCALE</span>
            <input
              type="range"
              min={0.65}
              max={1.55}
              step={0.05}
              value={settings.ui.lobbyHeroScale}
              onChange={(e) =>
                void saveSettings({ ...settings, ui: { ...settings.ui, lobbyHeroScale: Number(e.target.value) } })
              }
              className="w-20 accent-[var(--kx-primary)]"
            />
          </label>
          <button
            onClick={() => void pickLobbyBg()}
            className="flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2.5 py-1 hover:bg-white/10"
          >
            <ImageIcon size={12} />
            <span>BG</span>
          </button>
          {settings.ui.lobbyBackgroundPath && (
            <button
              onClick={() => void saveSettings({ ...settings, ui: { ...settings.ui, lobbyBackgroundPath: "" } })}
              className="rounded border border-white/15 p-1 hover:bg-white/10"
              title="Reset background"
            >
              <RotateCcw size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Asymmetric Desktop 2-Column Tactical Arena */}
      <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto lg:grid-cols-[minmax(360px,1.05fr)_minmax(440px,1.2fr)]">
        <HeroSpotlightStage
          meta={meta}
          heroScale={settings.ui.lobbyHeroScale}
          signatureActive={heroSignatureBuff}
          morphAgility={selectedHero.morphlingAgility}
          customBgPath={settings.ui.lobbyBackgroundPath}
        />

        <HeroCombatConsole
          agent={selectedHero}
          meta={meta}
          stats={stats}
          signatureActive={heroSignatureBuff}
          onToggleSignature={toggleHeroSignatureBuff}
          onMorphShift={(agility) => updateHero((h) => ({ ...h, morphlingAgility: agility }))}
          onOpenSlot={(idx) => setEditingSlot(idx)}
          onOpenTalents={() => setTalentsOpen(true)}
          isActiveAgent={settings.agents.activeAgentId === selectedHero.id}
          onActivateHero={() => {
            void saveSettings({ ...settings, agents: { ...settings.agents, activeAgentId: selectedHero.id } });
            showToast(`${selectedHero.name} deployed as active chat hero`);
          }}
        />
      </div>

      <HeroArsenalModal
        agent={selectedHero}
        slotIndex={editingSlot}
        onClose={() => setEditingSlot(null)}
        onSave={handleSaveSlot}
      />

      <TalentTreeModal
        agent={selectedHero}
        profileLevel={effectiveLevel}
        isRu={isRu}
        open={talentsOpen}
        onClose={() => setTalentsOpen(false)}
        onToggleTalent={(lvl, choice) =>
          updateHero((h) => {
            const next = { ...h.talentChoices };
            if (next[lvl] === choice) delete next[lvl];
            else next[lvl] = choice;
            return { ...h, talentChoices: next };
          })
        }
        onToggleLv30All={() => updateHero((h) => ({ ...h, level30AllTalents: !h.level30AllTalents }))}
      />
    </section>
  );
};
