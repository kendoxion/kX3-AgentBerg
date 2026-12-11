import { describe, expect, it } from "vitest";
import { createBuiltInAgents, MORPHLING_AGENT_ID, ANTI_MAGE_AGENT_ID, PHANTOM_LANCER_AGENT_ID, TINKER_AGENT_ID, TERRORBLADE_AGENT_ID } from "../shared/types/agents";
import { computeHeroStats } from "../shared/domain/dotaHeroStats";
import { activeTalentDirectives, CHOICE_LEFT, CHOICE_RIGHT } from "../shared/domain/agentTalents";
import { evaluateProfile, totalXpForLevel, XP_PER_REQUEST } from "../shared/domain/profileProgress";

describe("Dota 2 Patch 7.42 Hero Stats & Talents", () => {
  const agents = createBuiltInAgents();
  const byId = (id: string) => agents.find((a) => a.id === id)!;

  it("computes Morphling Attribute Shift dynamically between AGI and STR", () => {
    const morph = byId(MORPHLING_AGENT_ID);
    const neutral = computeHeroStats({ ...morph, morphlingAgility: 50 }, 15);
    const fullAgi = computeHeroStats({ ...morph, morphlingAgility: 100 }, 15);
    const fullStr = computeHeroStats({ ...morph, morphlingAgility: 0 }, 15);

    expect(fullAgi.totalAgi).toBeGreaterThan(neutral.totalAgi);
    expect(fullAgi.armor).toBeGreaterThan(neutral.armor);
    expect(fullStr.totalStr).toBeGreaterThan(neutral.totalStr);
    expect(fullStr.maxHp).toBeGreaterThan(neutral.maxHp);
    expect(fullAgi.baseStr).toBe(1);
    expect(fullStr.baseAgi).toBe(1);
  });

  it("applies signature buffs accurately for Anti-Mage, PL, Tinker, and Terrorblade", () => {
    const amIdle = computeHeroStats(byId(ANTI_MAGE_AGENT_ID), 10, false);
    const amActive = computeHeroStats(byId(ANTI_MAGE_AGENT_ID), 10, true);
    expect(amActive.magicResPct).toBeGreaterThan(amIdle.magicResPct);
    expect(amIdle.bonusDamage).toBeGreaterThanOrEqual(350); // Divine Rapier

    const plIdle = computeHeroStats(byId(PHANTOM_LANCER_AGENT_ID), 12, false);
    const plRush = computeHeroStats(byId(PHANTOM_LANCER_AGENT_ID), 12, true);
    expect(plRush.totalAgi - plIdle.totalAgi).toBe(36);

    const tinkerIdle = computeHeroStats(byId(TINKER_AGENT_ID), 12, false);
    const tinkerMatrix = computeHeroStats(byId(TINKER_AGENT_ID), 12, true);
    expect(tinkerMatrix.manaRegen - tinkerIdle.manaRegen).toBeCloseTo(4.5, 2);
    expect(tinkerMatrix.magicResPct).toBeGreaterThan(tinkerIdle.magicResPct);

    const tbLv1 = computeHeroStats(byId(TERRORBLADE_AGENT_ID), 1, false);
    // Patch 7.42 Terrorblade Lv.1 base armor ~9.83 + Eye of Skadi (+22 AGI -> +3.67 armor)
    expect(tbLv1.armor).toBeGreaterThan(13);
    const tbMeta = computeHeroStats(byId(TERRORBLADE_AGENT_ID), 10, true);
    const tbBase = computeHeroStats(byId(TERRORBLADE_AGENT_ID), 10, false);
    expect(tbMeta.bonusDamage - tbBase.bonusDamage).toBe(60);
    expect(tbMeta.moveSpeed - tbBase.moveSpeed).toBe(-25);
  });

  it("unlocks all 8 talent directives at Lv. 30 Grandmaster and respects Morphling stance", () => {
    const morph = { ...byId(MORPHLING_AGENT_ID), morphlingAgility: 85, talentChoices: { 10: CHOICE_LEFT, 15: CHOICE_RIGHT } };
    const lv15Directives = activeTalentDirectives(morph, 15);
    expect(lv15Directives.length).toBe(3); // 2 chosen talents + Morphling Agility stance

    const lv30Directives = activeTalentDirectives(morph, 30);
    expect(lv30Directives.length).toBe(9); // all 8 talents + Morphling Agility stance
  });
});

describe("Dota Profile Level Curve (Lv. 1..30)", () => {
  it("matches exact Android milestone XP table (75,475 XP / 151 req for Lv. 30 Grandmaster)", () => {
    expect(totalXpForLevel(1)).toBe(0);
    expect(totalXpForLevel(6)).toBe(3_500);
    expect(totalXpForLevel(12)).toBe(11_000);
    expect(totalXpForLevel(18)).toBe(22_100);
    expect(totalXpForLevel(25)).toBe(48_350);
    expect(totalXpForLevel(30)).toBe(75_475);

    const gm = evaluateProfile(151, 151 * XP_PER_REQUEST);
    expect(gm.level).toBe(30);
    expect(gm.tier.id).toBe("GRANDMASTER");
    expect(gm.isMaxLevel).toBe(true);
  });
});
