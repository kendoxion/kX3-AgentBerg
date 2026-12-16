/**
 * Terse output compression policy inspired by Aether's CavemanPolicy.
 * Reduces output token bloat while preserving 100% of code, paths, errors, and user language.
 */

export type CavemanIntensity = "off" | "lite" | "full" | "ultra";

export interface CavemanLevelMeta {
  id: CavemanIntensity;
  label: string;
  descEn: string;
  descRu: string;
}

export const CAVEMAN_LEVELS: CavemanLevelMeta[] = [
  { id: "off", label: "Off", descEn: "Normal replies", descRu: "Обычный стиль ответов" },
  { id: "lite", label: "Lite", descEn: "Concise, zero filler", descRu: "Кратко, без воды" },
  { id: "full", label: "Full", descEn: "Short fragments, all facts", descRu: "Телеграфный стиль, все факты" },
  { id: "ultra", label: "Ultra", descEn: "Minimum tokens, answer first", descRu: "Минимум токенов, сразу суть" },
];

const LEVEL_RULES: Record<Exclude<CavemanIntensity, "off">, string> = {
  lite: [
    "## How Lite reads",
    "Complete sentences, normal grammar. Remove only words carrying zero information.",
    "- Cut filler and hedging (just, really, basically, actually, simply, perhaps).",
    "- Cut pleasantries and closers ('Sure!', 'Great question', 'Let me know if you need more').",
    "- No preamble before tool calls, no narration of tool calls.",
  ].join("\n"),
  full: [
    "## How Full reads",
    "Short direct fragments. Keep every technical fact; drop empty glue words.",
    "- Cut filler, pleasantries, passive voice, and decorative headings/tables for short answers.",
    "- No tool-call narration: go directly to the next action or final result.",
    "- Pattern: [target] [action] [reason]. [next step].",
  ].join("\n"),
  ultra: [
    "## How Ultra reads",
    "Minimum tokens carrying every required fact. Answer first, nothing after it.",
    "- Imperative voice. State each fact once; never restate the prompt or add closing offers.",
    "- Delete redundant sentences rather than mangling code or clarity.",
  ].join("\n"),
};

const SHARED_GUARDRAILS = [
  "## Never compress these",
  "Code, commands, paths, URLs, API/symbol names, quoted errors, numbers, units, versions: verbatim.",
  "Never drop negations (not, never, no, only, except, unless).",
  "Compress prose replies only — files written, code comments, and commit messages stay clean standard prose.",
  "Keep the user's dominant language; compress the style, not the language.",
].join("\n");

export function buildCavemanPromptBlock(intensity?: CavemanIntensity | null): string {
  if (!intensity || intensity === "off") return "";
  const label = intensity[0].toUpperCase() + intensity.slice(1);
  return [
    `# Reply style: Caveman ${label} (active)`,
    "Applies to every assistant reply until turned off or the user says 'stop caveman'.",
    "",
    LEVEL_RULES[intensity],
    "",
    SHARED_GUARDRAILS,
  ].join("\n");
}
