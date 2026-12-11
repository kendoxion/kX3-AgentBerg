import {
  type AgentProfile,
  type InventoryItemStats,
  type SpecialHeroKind,
  INVENTORY_SLOT_COUNT,
  ITEM_BLINK_DAGGER,
  ITEM_DIFFUSAL_BLADE,
  ITEM_ETHEREAL_BLADE,
  ITEM_EYE_OF_SKADI,
  ITEM_MANTA_STYLE,
  defaultInventorySlotsFor,
  isDivineRapierSlot,
  specialKindOf,
} from "../types/agents";
import { MIN_LEVEL, MAX_LEVEL } from "./profileProgress";

export type PrimaryAttribute = "STRENGTH" | "AGILITY" | "INTELLIGENCE" | "UNIVERSAL";

export interface DotaBaseHeroSpec {
  primary: PrimaryAttribute;
  baseStr: number;
  strGain: number;
  baseAgi: number;
  agiGain: number;
  baseInt: number;
  intGain: number;
  baseDamageAvg: number;
  baseArmor: number;
  baseMoveSpeed: number;
  baseHp: number;
  baseHpRegen: number;
  baseMana: number;
  baseManaRegen: number;
  baseMagicResPct: number;
}

export interface ComputedHeroStats {
  level: number;
  primary: PrimaryAttribute;
  baseStr: number;
  bonusStr: number;
  baseAgi: number;
  bonusAgi: number;
  baseInt: number;
  bonusInt: number;
  totalStr: number;
  totalAgi: number;
  totalInt: number;
  maxHp: number;
  hpRegen: number;
  maxMana: number;
  manaRegen: number;
  attackDamage: number;
  bonusDamage: number;
  attackSpeed: number;
  armor: number;
  magicResPct: number;
  moveSpeed: number;
  shiftedPoints: number;
  signatureBuffActive: boolean;
}

export interface HeroVisualMeta {
  kind: SpecialHeroKind;
  name: string;
  accentHex: string;
  ringColors: string[];
  iconFile: string;
  avatarFile: string;
  cutoutFile: string;
  signatureItemId: string;
  signatureAbilityName: string;
  abilities: Array<{ name: string; file: string; hotkey: string }>;
}

const ATTRIBUTE_BONUS_LEVELS = [17, 19, 21, 22, 23, 24, 26];
const HP_PER_STR = 22;
const HP_REGEN_PER_STR = 0.1;
const MANA_PER_INT = 12;
const MANA_REGEN_PER_INT = 0.05;

export const HERO_SPECS: Record<SpecialHeroKind, DotaBaseHeroSpec> = {
  MORPHLING: {
    primary: "AGILITY",
    baseStr: 16.0, strGain: 2.8,
    baseAgi: 33.0, agiGain: 4.2,
    baseInt: 19.0, intGain: 2.0,
    baseDamageAvg: 16.0, baseArmor: -2.0, baseMoveSpeed: 285,
    baseHp: 120, baseHpRegen: 0.25, baseMana: 75, baseManaRegen: 0.5, baseMagicResPct: 25.0,
  },
  ANTI_MAGE: {
    primary: "AGILITY",
    baseStr: 21.0, strGain: 1.6,
    baseAgi: 25.0, agiGain: 2.8,
    baseInt: 12.0, intGain: 1.8,
    baseDamageAvg: 31.0, baseArmor: 1.0, baseMoveSpeed: 315,
    baseHp: 120, baseHpRegen: 0.75, baseMana: 75, baseManaRegen: 0.0, baseMagicResPct: 25.0,
  },
  PHANTOM_LANCER: {
    primary: "AGILITY",
    baseStr: 21.0, strGain: 2.2,
    baseAgi: 26.0, agiGain: 3.2,
    baseInt: 21.0, intGain: 1.8,
    baseDamageAvg: 28.0, baseArmor: 0.0, baseMoveSpeed: 285,
    baseHp: 120, baseHpRegen: 1.5, baseMana: 75, baseManaRegen: 0.5, baseMagicResPct: 25.0,
  },
  TINKER: {
    primary: "INTELLIGENCE",
    baseStr: 20.0, strGain: 2.3,
    baseAgi: 17.0, agiGain: 1.4,
    baseInt: 30.0, intGain: 3.3,
    baseDamageAvg: 25.0, baseArmor: 2.0, baseMoveSpeed: 305,
    baseHp: 120, baseHpRegen: 0.25, baseMana: 75, baseManaRegen: 0.75, baseMagicResPct: 25.0,
  },
  TERRORBLADE: {
    primary: "AGILITY",
    baseStr: 18.0, strGain: 2.0,
    baseAgi: 23.0, agiGain: 4.0,
    baseInt: 19.0, intGain: 1.6,
    baseDamageAvg: 29.0, baseArmor: 6.0, baseMoveSpeed: 315,
    baseHp: 120, baseHpRegen: 1.5, baseMana: 75, baseManaRegen: 0.0, baseMagicResPct: 25.0,
  },
  NONE: {
    primary: "UNIVERSAL",
    baseStr: 19.0, strGain: 2.4,
    baseAgi: 14.0, agiGain: 1.8,
    baseInt: 22.0, intGain: 4.0,
    baseDamageAvg: 15.0, baseArmor: 1.0, baseMoveSpeed: 285,
    baseHp: 120, baseHpRegen: 0.25, baseMana: 75, baseManaRegen: 0.5, baseMagicResPct: 25.0,
  },
};

export const HERO_VISUALS: Record<Exclude<SpecialHeroKind, "NONE">, HeroVisualMeta> = {
  MORPHLING: {
    kind: "MORPHLING",
    name: "Morphling",
    accentHex: "#00E5FF",
    ringColors: ["#00E5FF", "#0EA5E9", "#00FF87", "#00E5FF"],
    iconFile: "icon_hero_morphling.jpg",
    avatarFile: "avatar_morphling.jpg",
    cutoutFile: "hero_morphling_cutout.png",
    signatureItemId: ITEM_ETHEREAL_BLADE,
    signatureAbilityName: "Attribute Shift",
    abilities: [
      { name: "Waveform", file: "ability_morph_waveform.png", hotkey: "Q" },
      { name: "Adaptive Strike (AGI)", file: "ability_morph_adaptive_agi.png", hotkey: "W" },
      { name: "Adaptive Strike (STR)", file: "ability_morph_adaptive_str.png", hotkey: "E" },
      { name: "Morph", file: "ability_morph_ult.png", hotkey: "R" },
    ],
  },
  ANTI_MAGE: {
    kind: "ANTI_MAGE",
    name: "Anti-Mage",
    accentHex: "#C084FC",
    ringColors: ["#B620E0", "#E879F9", "#38BDF8", "#B620E0"],
    iconFile: "icon_hero_antimage.webp",
    avatarFile: "avatar_antimage.jpg",
    cutoutFile: "hero_antimage_cutout.png",
    signatureItemId: "builtin:divine_rapier",
    signatureAbilityName: "Counterspell",
    abilities: [
      { name: "Mana Break", file: "ability_am_manabreak.png", hotkey: "Q" },
      { name: "Blink", file: "ability_am_blink.png", hotkey: "W" },
      { name: "Counterspell", file: "ability_am_counterspell.png", hotkey: "E" },
      { name: "Mana Void", file: "ability_am_manavoid.png", hotkey: "R" },
    ],
  },
  PHANTOM_LANCER: {
    kind: "PHANTOM_LANCER",
    name: "Phantom Lancer",
    accentHex: "#FFB800",
    ringColors: ["#FFB800", "#00F0FF", "#FFD866", "#FFB800"],
    iconFile: "icon_hero_phantom_lancer.jpg",
    avatarFile: "avatar_phantom_lancer.png",
    cutoutFile: "hero_phantom_lancer_cutout.png",
    signatureItemId: ITEM_DIFFUSAL_BLADE,
    signatureAbilityName: "Phantom Rush / Doppelganger",
    abilities: [
      { name: "Spirit Lance", file: "ability_pl_lance.png", hotkey: "Q" },
      { name: "Doppelganger", file: "ability_pl_doppel.png", hotkey: "W" },
      { name: "Phantom Rush", file: "ability_pl_rush.png", hotkey: "E" },
      { name: "Juxtapose", file: "ability_pl_juxtapose.png", hotkey: "R" },
    ],
  },
  TINKER: {
    kind: "TINKER",
    name: "Tinker",
    accentHex: "#00B4FF",
    ringColors: ["#00B4FF", "#FF7A00", "#67E8F9", "#00B4FF"],
    iconFile: "icon_hero_tinker.jpg",
    avatarFile: "avatar_tinker.png",
    cutoutFile: "hero_tinker_cutout.png",
    signatureItemId: ITEM_BLINK_DAGGER,
    signatureAbilityName: "Defense Matrix / Rearm",
    abilities: [
      { name: "Laser", file: "ability_tinker_laser.png", hotkey: "Q" },
      { name: "March of the Machines", file: "ability_tinker_march.png", hotkey: "W" },
      { name: "Defense Matrix", file: "ability_tinker_matrix.png", hotkey: "E" },
      { name: "Rearm", file: "ability_tinker_rearm.png", hotkey: "R" },
    ],
  },
  TERRORBLADE: {
    kind: "TERRORBLADE",
    name: "Terrorblade",
    accentHex: "#FF1E42",
    ringColors: ["#FF1E42", "#7C3AED", "#FF5C77", "#FF1E42"],
    iconFile: "icon_hero_terrorblade.jpg",
    avatarFile: "avatar_terrorblade.png",
    cutoutFile: "hero_terrorblade_cutout.png",
    signatureItemId: ITEM_EYE_OF_SKADI,
    signatureAbilityName: "Metamorphosis",
    abilities: [
      { name: "Reflection", file: "ability_tb_reflection.png", hotkey: "Q" },
      { name: "Conjure Image", file: "ability_tb_conjure.png", hotkey: "W" },
      { name: "Metamorphosis", file: "ability_tb_meta.png", hotkey: "E" },
      { name: "Sunder", file: "ability_tb_sunder.png", hotkey: "R" },
    ],
  },
};

export const BUILTIN_ITEMS: Array<{ id: string; file: string; stats: InventoryItemStats }> = [
  { id: ITEM_ETHEREAL_BLADE, file: "item_ethereal_blade.png", stats: { name: "Ethereal Blade", str: 25, agi: 25, intel: 25, damage: 0, armor: 0, hp: 0, mana: 0, moveSpeed: 0 } },
  { id: "builtin:divine_rapier", file: "item_divine_rapier.png", stats: { name: "Divine Rapier", str: 0, agi: 0, intel: 0, damage: 350, armor: 0, hp: 0, mana: 0, moveSpeed: 0 } },
  { id: ITEM_DIFFUSAL_BLADE, file: "item_diffusal_blade.png", stats: { name: "Diffusal Blade", str: 0, agi: 15, intel: 10, damage: 0, armor: 0, hp: 0, mana: 0, moveSpeed: 0 } },
  { id: ITEM_BLINK_DAGGER, file: "item_blink_dagger.png", stats: { name: "Blink Dagger", str: 0, agi: 0, intel: 0, damage: 0, armor: 0, hp: 0, mana: 0, moveSpeed: 25 } },
  { id: ITEM_EYE_OF_SKADI, file: "item_eye_of_skadi.png", stats: { name: "Eye of Skadi", str: 22, agi: 22, intel: 22, damage: 0, armor: 0, hp: 220, mana: 220, moveSpeed: 0 } },
  { id: ITEM_MANTA_STYLE, file: "item_manta_style.png", stats: { name: "Manta Style", str: 10, agi: 26, intel: 10, damage: 0, armor: 0, hp: 0, mana: 0, moveSpeed: 24 } },
];

export function emptyItemStats(): InventoryItemStats {
  return { name: "", str: 0, agi: 0, intel: 0, damage: 0, armor: 0, hp: 0, mana: 0, moveSpeed: 0 };
}

export function defaultItemStatsFor(slotValue: string): InventoryItemStats {
  if (slotValue === ITEM_ETHEREAL_BLADE) return { ...BUILTIN_ITEMS[0].stats };
  if (isDivineRapierSlot(slotValue)) return { ...BUILTIN_ITEMS[1].stats };
  if (slotValue === ITEM_DIFFUSAL_BLADE) return { ...BUILTIN_ITEMS[2].stats };
  if (slotValue === ITEM_BLINK_DAGGER) return { ...BUILTIN_ITEMS[3].stats };
  if (slotValue === ITEM_EYE_OF_SKADI) return { ...BUILTIN_ITEMS[4].stats };
  if (slotValue === ITEM_MANTA_STYLE) return { ...BUILTIN_ITEMS[5].stats };
  return emptyItemStats();
}

export function compactItemBadge(stats: InventoryItemStats): string {
  if (stats.str > 0 && stats.str === stats.agi && stats.agi === stats.intel) return `+${stats.str} ALL`;
  if (stats.damage !== 0) return `+${stats.damage} DMG`;
  if (stats.agi !== 0) return `+${stats.agi} AGI`;
  if (stats.str !== 0) return `+${stats.str} STR`;
  if (stats.intel !== 0) return `+${stats.intel} INT`;
  if (stats.hp !== 0) return `+${stats.hp} HP`;
  if (stats.mana !== 0) return `+${stats.mana} MP`;
  if (stats.armor !== 0) return `+${stats.armor} ARM`;
  if (stats.moveSpeed !== 0) return `+${stats.moveSpeed} MS`;
  return "";
}

export function resolvedInventorySlots(agent: AgentProfile): string[] {
  if (!agent.inventorySlots || agent.inventorySlots.length === 0) {
    return defaultInventorySlotsFor(specialKindOf(agent));
  }
  return Array.from({ length: INVENTORY_SLOT_COUNT }, (_, idx) => agent.inventorySlots[idx] ?? "");
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function computeHeroStats(
  agent: AgentProfile,
  level: number,
  signatureAbilityActive = false,
): ComputedHeroStats {
  const kind = specialKindOf(agent);
  const clampedLevel = clamp(Math.floor(level), MIN_LEVEL, MAX_LEVEL);
  const spec = HERO_SPECS[kind];
  const levelsGained = clampedLevel - 1;
  const attrBonusPoints = ATTRIBUTE_BONUS_LEVELS.filter((l) => clampedLevel >= l).length * 2;

  let baseStr = Math.floor(spec.baseStr + levelsGained * spec.strGain) + attrBonusPoints;
  let baseAgi = Math.floor(spec.baseAgi + levelsGained * spec.agiGain) + attrBonusPoints;
  const baseInt = Math.floor(spec.baseInt + levelsGained * spec.intGain) + attrBonusPoints;

  let shiftedPoints = 0;
  if (kind === "MORPHLING") {
    const delta = (clamp(agent.morphlingAgility, 0, 100) - 50) / 50.0;
    if (delta > 0) {
      const shift = clamp(Math.round((baseStr - 1) * delta), 0, Math.max(0, baseStr - 1));
      baseStr -= shift;
      baseAgi += shift;
      shiftedPoints = shift;
    } else if (delta < 0) {
      const shift = clamp(Math.round((baseAgi - 1) * -delta), 0, Math.max(0, baseAgi - 1));
      baseAgi -= shift;
      baseStr += shift;
      shiftedPoints = -shift;
    }
  }

  let itemStr = 0, itemAgi = 0, itemInt = 0, itemDmg = 0, itemArmor = 0, itemHp = 0, itemMana = 0, itemMs = 0;
  const slots = resolvedInventorySlots(agent);
  for (let idx = 0; idx < INVENTORY_SLOT_COUNT; idx++) {
    const val = slots[idx];
    if (!val) continue;
    const stats = agent.inventorySlotStats?.[idx] ?? defaultItemStatsFor(val);
    itemStr += stats.str;
    itemAgi += stats.agi;
    itemInt += stats.intel;
    itemDmg += stats.damage;
    itemArmor += stats.armor;
    itemHp += stats.hp;
    itemMana += stats.mana;
    itemMs += stats.moveSpeed;
  }

  const metaBonusDmg = kind === "TERRORBLADE" && signatureAbilityActive ? 60 : 0;
  const metaMsPenalty = kind === "TERRORBLADE" && signatureAbilityActive ? -25 : 0;
  const plRushAgi = kind === "PHANTOM_LANCER" && signatureAbilityActive ? 36 : 0;
  const tinkerMatrixManaRegen = kind === "TINKER" && signatureAbilityActive ? 4.5 : 0.0;
  const tinkerMatrixMr = kind === "TINKER" && signatureAbilityActive ? 20.0 : 0.0;

  const effectiveBonusAgi = itemAgi + plRushAgi;
  const totalStr = Math.max(1, baseStr + itemStr);
  const totalAgi = Math.max(1, baseAgi + effectiveBonusAgi);
  const totalInt = Math.max(1, baseInt + itemInt);

  const maxHp = Math.max(120, spec.baseHp + totalStr * HP_PER_STR + itemHp);
  const hpRegen = Math.max(0.1, spec.baseHpRegen + totalStr * HP_REGEN_PER_STR);
  const maxMana = Math.max(75, spec.baseMana + totalInt * MANA_PER_INT + itemMana);
  const manaRegen = Math.max(0.1, spec.baseManaRegen + totalInt * MANA_REGEN_PER_INT + tinkerMatrixManaRegen);

  const primaryBaseDamage =
    spec.primary === "STRENGTH" ? baseStr
    : spec.primary === "AGILITY" ? baseAgi
    : spec.primary === "INTELLIGENCE" ? baseInt
    : (baseStr + baseAgi + baseInt) * 0.7;

  const primaryItemDamage =
    spec.primary === "STRENGTH" ? itemStr
    : spec.primary === "AGILITY" ? effectiveBonusAgi
    : spec.primary === "INTELLIGENCE" ? itemInt
    : (itemStr + effectiveBonusAgi + itemInt) * 0.7;

  const attackDamage = Math.round(spec.baseDamageAvg + primaryBaseDamage);
  const bonusDamage = Math.round(primaryItemDamage + itemDmg + metaBonusDmg);
  const armor = spec.baseArmor + totalAgi / 6.0 + itemArmor;
  const attackSpeed = 100 + totalAgi;

  let heroMagicResBonus = 0.0;
  if (kind === "ANTI_MAGE") {
    const passive = clampedLevel >= 7 ? 40.0 : clampedLevel >= 5 ? 32.0 : clampedLevel >= 3 ? 24.0 : 16.0;
    heroMagicResBonus = passive + (signatureAbilityActive ? 15.0 : 0.0);
  } else if (kind === "TINKER") {
    heroMagicResBonus = tinkerMatrixMr;
  }

  const intMagicRes = clamp(totalInt * 0.001, 0.0, 0.5);
  const combinedMagicRes =
    1.0 - (1.0 - spec.baseMagicResPct / 100.0) * (1.0 - intMagicRes) * (1.0 - heroMagicResBonus / 100.0);
  const magicResPct = clamp(Math.round(combinedMagicRes * 100.0), 0, 99);
  const moveSpeed = clamp(spec.baseMoveSpeed + itemMs + metaMsPenalty, 100, 650);

  return {
    level: clampedLevel,
    primary: spec.primary,
    baseStr,
    bonusStr: itemStr,
    baseAgi,
    bonusAgi: effectiveBonusAgi,
    baseInt,
    bonusInt: itemInt,
    totalStr,
    totalAgi,
    totalInt,
    maxHp,
    hpRegen,
    maxMana,
    manaRegen,
    attackDamage,
    bonusDamage,
    attackSpeed,
    armor,
    magicResPct,
    moveSpeed,
    shiftedPoints,
    signatureBuffActive: signatureAbilityActive,
  };
}
