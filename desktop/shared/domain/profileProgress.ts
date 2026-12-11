export const MIN_LEVEL = 1;
export const MAX_LEVEL = 30;
export const XP_PER_REQUEST = 500;

const BASE_START_XP = 500;
const BASE_STEP_XP = 100;
const PLATINUM_MULTIPLIER = 1.5;
const MASTER_TO_GRANDMASTER_MULTIPLIER = 1.75;

export type DotaTierId = "BRONZE" | "SILVER" | "GOLD" | "PLATINUM" | "MASTER" | "GRANDMASTER";

export interface DotaTierMeta {
  id: DotaTierId;
  nameEn: string;
  nameRu: string;
  minLevel: number;
  maxLevel: number;
  accentHex: string;
  secondaryHex: string;
  iconFile: string;
}

export const DOTA_TIERS: DotaTierMeta[] = [
  { id: "BRONZE", nameEn: "Bronze", nameRu: "Бронза", minLevel: 1, maxLevel: 5, accentHex: "#CD7F32", secondaryHex: "#F0B27A", iconFile: "tier_bronze.webp" },
  { id: "SILVER", nameEn: "Silver", nameRu: "Серебро", minLevel: 6, maxLevel: 11, accentHex: "#9ACBD0", secondaryHex: "#D9F0F3", iconFile: "tier_silver.webp" },
  { id: "GOLD", nameEn: "Gold", nameRu: "Золото", minLevel: 12, maxLevel: 17, accentHex: "#E8B923", secondaryHex: "#FFE57F", iconFile: "tier_gold.webp" },
  { id: "PLATINUM", nameEn: "Platinum", nameRu: "Платина", minLevel: 18, maxLevel: 24, accentHex: "#5FA8FF", secondaryHex: "#B3D8FF", iconFile: "tier_platinum.webp" },
  { id: "MASTER", nameEn: "Master", nameRu: "Мастер", minLevel: 25, maxLevel: 29, accentHex: "#B06BF5", secondaryHex: "#FF6B6B", iconFile: "tier_master.png" },
  { id: "GRANDMASTER", nameEn: "Grandmaster", nameRu: "Грандмастер", minLevel: 30, maxLevel: 30, accentHex: "#FF5A36", secondaryHex: "#FFD166", iconFile: "tier_grandmaster.png" },
];

export interface ProfileStatus {
  level: number;
  tier: DotaTierMeta;
  totalRequests: number;
  totalXp: number;
  xpInCurrentLevel: number;
  xpRequiredForNextLevel: number;
  progressFraction: number;
  isMaxLevel: boolean;
  nextTier: DotaTierMeta | null;
  levelsUntilNextTier: number;
}

export function tierForLevel(level: number): DotaTierMeta {
  const clamped = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(level)));
  return DOTA_TIERS.find((t) => clamped >= t.minLevel && clamped <= t.maxLevel) ?? DOTA_TIERS[0];
}

export function baseXpForLevel(level: number): number {
  if (level < MIN_LEVEL || level >= MAX_LEVEL) {
    throw new Error(`Level must be in ${MIN_LEVEL}..${MAX_LEVEL - 1}`);
  }
  return BASE_START_XP + (level - 1) * BASE_STEP_XP;
}

export function xpToNextLevel(level: number): number {
  if (level >= MAX_LEVEL) return 0;
  const clamped = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL - 1, Math.floor(level)));
  const base = baseXpForLevel(clamped);
  if (clamped < 18) return base;
  if (clamped < 25) return Math.round(base * PLATINUM_MULTIPLIER);
  return Math.round(base * MASTER_TO_GRANDMASTER_MULTIPLIER);
}

export function totalXpForLevel(targetLevel: number): number {
  const clamped = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(targetLevel)));
  let sum = 0;
  for (let lvl = MIN_LEVEL; lvl < clamped; lvl++) {
    sum += xpToNextLevel(lvl);
  }
  return sum;
}

export function evaluateProfile(totalRequests: number, totalXp: number): ProfileStatus {
  const safeRequests = Math.max(0, Math.floor(totalRequests));
  const safeXp = Math.max(0, Math.floor(totalXp));
  let level = MIN_LEVEL;
  let remaining = safeXp;

  while (level < MAX_LEVEL) {
    const needed = xpToNextLevel(level);
    if (remaining < needed) break;
    remaining -= needed;
    level++;
  }

  const tier = tierForLevel(level);
  const isMax = level >= MAX_LEVEL;
  const required = isMax ? xpToNextLevel(MAX_LEVEL - 1) : xpToNextLevel(level);
  const xpInCurrentLevel = isMax ? required : remaining;
  const progressFraction = isMax || required <= 0 ? 1 : Math.max(0, Math.min(1, xpInCurrentLevel / required));
  const tierIdx = DOTA_TIERS.findIndex((t) => t.id === tier.id);
  const nextTier = DOTA_TIERS[tierIdx + 1] ?? null;
  const levelsUntilNextTier = nextTier ? Math.max(0, nextTier.minLevel - level) : 0;

  return {
    level,
    tier,
    totalRequests: safeRequests,
    totalXp: safeXp,
    xpInCurrentLevel,
    xpRequiredForNextLevel: required,
    progressFraction,
    isMaxLevel: isMax,
    nextTier,
    levelsUntilNextTier,
  };
}
