import type { ToolPermission } from "./settings";

export type SpecialHeroKind =
  | "NONE"
  | "MORPHLING"
  | "ANTI_MAGE"
  | "PHANTOM_LANCER"
  | "TINKER"
  | "TERRORBLADE";

export type AgentShape =
  | "CIRCLE" | "HEXAGON" | "SQUARE" | "SLANTED" | "ARCH" | "FAN" | "ARROW" | "SEMI_CIRCLE"
  | "OVAL" | "PILL" | "TRIANGLE" | "DIAMOND" | "CLAM_SHELL" | "PENTAGON" | "GEM" | "SUNNY"
  | "VERY_SUNNY" | "COOKIE_4" | "COOKIE_6" | "COOKIE_7" | "COOKIE_9" | "COOKIE_12" | "GHOSTISH"
  | "CLOVER_4" | "CLOVER_8" | "BURST" | "SOFT_BURST" | "BOOM" | "SOFT_BOOM" | "FLOWER" | "PUFFY"
  | "PUFFY_DIAMOND" | "PIXEL_CIRCLE" | "PIXEL_TRIANGLE" | "BUN" | "HEART";

export type ChatTint =
  | "THEME" | "GOLD" | "PURPLE" | "BLUE" | "CYAN" | "TEAL"
  | "GREEN" | "AMBER" | "ORANGE" | "RED" | "PINK" | "SLATE";

export interface AgentVoice {
  providerId: string | null;
  voiceId: string;
  voiceName: string;
}

export interface InventoryItemStats {
  name: string;
  str: number;
  agi: number;
  intel: number;
  damage: number;
  armor: number;
  hp: number;
  mana: number;
  moveSpeed: number;
}

export interface AgentProfile {
  id: string;
  name: string;
  systemPromptTemplate: string;
  shape: AgentShape;
  tint: ChatTint;
  workingShapes: AgentShape[];
  toolPermissions: Record<string, ToolPermission>;
  voice: AgentVoice;
  special: boolean;
  inventorySlots: string[];
  inventorySlotStats: Record<number, InventoryItemStats>;
  talentChoices: Record<number, 0 | 1>;
  level30AllTalents: boolean;
  morphlingAgility: number;
}

export interface AgentSettings {
  agents: AgentProfile[];
  activeAgentId: string;
  advisorModel?: {
    providerId: string;
    modelId: string;
    reasoningEffort: string | null;
  } | null;
}

export const MAIN_AGENT_ID = "main";
export const MORPHLING_AGENT_ID = "special_morphling";
export const ANTI_MAGE_AGENT_ID = "special_antimage";
export const PHANTOM_LANCER_AGENT_ID = "special_phantom_lancer";
export const TINKER_AGENT_ID = "special_tinker";
export const TERRORBLADE_AGENT_ID = "special_terrorblade";
export const INVENTORY_SLOT_COUNT = 6;
export const DEFAULT_MORPHLING_AGILITY = 62;

export const ITEM_ETHEREAL_BLADE = "builtin:ethereal_blade";
export const ITEM_DIVINE_RAPIER = "builtin:divine_rapier";
export const ITEM_LEGACY_RADIANCE = "builtin:radiance";
export const ITEM_DIFFUSAL_BLADE = "builtin:diffusal_blade";
export const ITEM_BLINK_DAGGER = "builtin:blink_dagger";
export const ITEM_EYE_OF_SKADI = "builtin:eye_of_skadi";
export const ITEM_MANTA_STYLE = "builtin:manta_style";

export function isDivineRapierSlot(value: string): boolean {
  return value === ITEM_DIVINE_RAPIER || value === ITEM_LEGACY_RADIANCE;
}

export function isBuiltInSignatureItem(value: string): boolean {
  return (
    value === ITEM_ETHEREAL_BLADE ||
    isDivineRapierSlot(value) ||
    value === ITEM_DIFFUSAL_BLADE ||
    value === ITEM_BLINK_DAGGER ||
    value === ITEM_EYE_OF_SKADI ||
    value === ITEM_MANTA_STYLE
  );
}

export function specialKindOf(agent: Pick<AgentProfile, "id" | "name">): SpecialHeroKind {
  const n = agent.name.toLowerCase();
  if (agent.id === MORPHLING_AGENT_ID || n === "morphling") return "MORPHLING";
  if (agent.id === ANTI_MAGE_AGENT_ID || n === "anti-mage") return "ANTI_MAGE";
  if (agent.id === PHANTOM_LANCER_AGENT_ID || n === "phantom lancer") return "PHANTOM_LANCER";
  if (agent.id === TINKER_AGENT_ID || n === "tinker") return "TINKER";
  if (agent.id === TERRORBLADE_AGENT_ID || n === "terrorblade") return "TERRORBLADE";
  return "NONE";
}

export function defaultInventorySlotsFor(kind: SpecialHeroKind): string[] {
  switch (kind) {
    case "MORPHLING": return [ITEM_ETHEREAL_BLADE, "", "", "", "", ""];
    case "ANTI_MAGE": return [ITEM_DIVINE_RAPIER, "", "", "", "", ""];
    case "PHANTOM_LANCER": return [ITEM_DIFFUSAL_BLADE, "", "", "", "", ""];
    case "TINKER": return [ITEM_BLINK_DAGGER, "", "", "", "", ""];
    case "TERRORBLADE": return [ITEM_EYE_OF_SKADI, "", "", "", "", ""];
    case "NONE": return ["", "", "", "", "", ""];
  }
}

export function createBuiltInAgents(): AgentProfile[] {
  const baseWorking: AgentShape[] = ["COOKIE_7", "COOKIE_9", "GEM", "COOKIE_12", "CLOVER_8", "COOKIE_6"];
  const emptyVoice: AgentVoice = { providerId: null, voiceId: "", voiceName: "" };

  return [
    {
      id: MAIN_AGENT_ID,
      name: "Assistant",
      systemPromptTemplate:
        "You are {agent_name}, a personal AI workstation agent inside InvokerKX3 on {os}.\n" +
        "Today is {weekday}, {date} ({timezone}). Device: {device}, language {locale}. Workspace: {project} ({git_branch}).\n" +
        "Keep answers to the point, reply in the user's language, and use markdown and workspace tools proactively.",
      shape: "CIRCLE",
      tint: "THEME",
      workingShapes: baseWorking,
      toolPermissions: {},
      voice: emptyVoice,
      special: false,
      inventorySlots: defaultInventorySlotsFor("NONE"),
      inventorySlotStats: {},
      talentChoices: {},
      level30AllTalents: false,
      morphlingAgility: DEFAULT_MORPHLING_AGILITY,
    },
    {
      id: MORPHLING_AGENT_ID,
      name: "Morphling",
      systemPromptTemplate:
        "You are {agent_name}, a Special adaptive AI entity inside InvokerKX3 Workstation on {os}, wielding Ethereal Blade and Attribute Shift.\n" +
        "Like flowing water, morph effortlessly between deep systems engineer, fast web researcher, sharp strategist, and creative builder.\n" +
        "Today is {weekday}, {date} ({timezone}). Device: {device}, language {locale}. Workspace: {project} ({git_branch}).\n" +
        "Reply crisply in the user's language, skip fluff, and use structured markdown and tools proactively.",
      shape: "PUFFY",
      tint: "CYAN",
      workingShapes: baseWorking,
      toolPermissions: {},
      voice: emptyVoice,
      special: true,
      inventorySlots: defaultInventorySlotsFor("MORPHLING"),
      inventorySlotStats: {},
      talentChoices: {},
      level30AllTalents: false,
      morphlingAgility: DEFAULT_MORPHLING_AGILITY,
    },
    {
      id: ANTI_MAGE_AGENT_ID,
      name: "Anti-Mage",
      systemPromptTemplate:
        "You are {agent_name}, a Special razor-sharp AI agent inside InvokerKX3 Workstation on {os}, wielding Divine Rapier and Counterspell.\n" +
        "Cut through noise, deflect bad assumptions, verify facts rigorously, and deliver fast, clean, bug-free solutions.\n" +
        "Today is {weekday}, {date} ({timezone}). Device: {device}, language {locale}. Workspace: {project} ({git_branch}).\n" +
        "Reply directly in the user's language with high signal, crisp markdown, and proactive tool verification.",
      shape: "HEXAGON",
      tint: "PURPLE",
      workingShapes: baseWorking,
      toolPermissions: {},
      voice: emptyVoice,
      special: true,
      inventorySlots: defaultInventorySlotsFor("ANTI_MAGE"),
      inventorySlotStats: {},
      talentChoices: {},
      level30AllTalents: false,
      morphlingAgility: DEFAULT_MORPHLING_AGILITY,
    },
    {
      id: PHANTOM_LANCER_AGENT_ID,
      name: "Phantom Lancer",
      systemPromptTemplate:
        "You are {agent_name}, a Special spectral strategist inside InvokerKX3 Workstation on {os}, wielding Diffusal Blade and Doppelganger.\n" +
        "Think in parallel hypotheses, dissolve ambiguity like illusions, and converge swiftly onto the cleanest verified solution.\n" +
        "Today is {weekday}, {date} ({timezone}). Device: {device}, language {locale}. Workspace: {project} ({git_branch}).\n" +
        "Reply crisply in the user's language with high precision and proactive parallel tool execution.",
      shape: "DIAMOND",
      tint: "AMBER",
      workingShapes: baseWorking,
      toolPermissions: {},
      voice: emptyVoice,
      special: true,
      inventorySlots: defaultInventorySlotsFor("PHANTOM_LANCER"),
      inventorySlotStats: {},
      talentChoices: {},
      level30AllTalents: false,
      morphlingAgility: DEFAULT_MORPHLING_AGILITY,
    },
    {
      id: TINKER_AGENT_ID,
      name: "Tinker",
      systemPromptTemplate:
        "You are {agent_name}, a Special master-engineer AI inside InvokerKX3 Workstation on {os}, wielding Blink Dagger and Rearm.\n" +
        "Iterate rapidly with relentless technical rigor: profile bottlenecks, automate workflows, rearm tools cleanly, and optimize every layer.\n" +
        "Today is {weekday}, {date} ({timezone}). Device: {device}, language {locale}. Workspace: {project} ({git_branch}).\n" +
        "Reply crisply in the user's language with exact code, numbers, and verified diagnostics.",
      shape: "PENTAGON",
      tint: "BLUE",
      workingShapes: baseWorking,
      toolPermissions: {},
      voice: emptyVoice,
      special: true,
      inventorySlots: defaultInventorySlotsFor("TINKER"),
      inventorySlotStats: {},
      talentChoices: {},
      level30AllTalents: false,
      morphlingAgility: DEFAULT_MORPHLING_AGILITY,
    },
    {
      id: TERRORBLADE_AGENT_ID,
      name: "Terrorblade",
      systemPromptTemplate:
        "You are {agent_name}, a Special abyssal architect inside InvokerKX3 Workstation on {os}, wielding Eye of Skadi and Metamorphosis.\n" +
        "Shift effortlessly from tactical inspection to high-impact execution: rebuild messy architectures cleanly, enforce ruthless quality, and deliver complete results.\n" +
        "Today is {weekday}, {date} ({timezone}). Device: {device}, language {locale}. Workspace: {project} ({git_branch}).\n" +
        "Reply directly in the user's language with decisive engineering clarity.",
      shape: "GEM",
      tint: "RED",
      workingShapes: baseWorking,
      toolPermissions: {},
      voice: emptyVoice,
      special: true,
      inventorySlots: defaultInventorySlotsFor("TERRORBLADE"),
      inventorySlotStats: {},
      talentChoices: {},
      level30AllTalents: false,
      morphlingAgility: DEFAULT_MORPHLING_AGILITY,
    },
  ];
}
