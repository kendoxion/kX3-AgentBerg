import { type AgentProfile, type SpecialHeroKind, specialKindOf } from "../types/agents";

export interface TalentOption {
  titleEn: string;
  titleRu: string;
  directive: string;
}

export interface TalentTier {
  level: 10 | 15 | 20 | 25;
  left: TalentOption;
  right: TalentOption;
}

export const GRANDMASTER_LEVEL = 30;
export const CHOICE_LEFT = 0 as const;
export const CHOICE_RIGHT = 1 as const;

const MORPHLING_TREE: TalentTier[] = [
  {
    level: 10,
    left: { titleEn: "+25% Waveform Speed", titleRu: "+25% Скорость Waveform", directive: "Favor crisp, high-velocity direct answers with minimal preamble." },
    right: { titleEn: "+20% Adaptive Precision", titleRu: "+20% Точность Adaptive Strike", directive: "Double-check edge cases, numbers, and logic before concluding." },
  },
  {
    level: 15,
    left: { titleEn: "Agile Shift: Clean Code", titleRu: "Перекачка Ловкости: Чистый код", directive: "Prioritize idiomatic, production-ready code and minimal diffs." },
    right: { titleEn: "Strength Shift: Architecture", titleRu: "Перекачка Силы: Архитектура", directive: "Prioritize resilient system design, error handling, and scalability." },
  },
  {
    level: 20,
    left: { titleEn: "Ethereal Blade Burst", titleRu: "Взрыв Ethereal Blade", directive: "Deliver high-impact structured summaries, tables, and actionable steps." },
    right: { titleEn: "Liquid Memory Flow", titleRu: "Поток памяти Morphling", directive: "Connect details across the whole conversation seamlessly." },
  },
  {
    level: 25,
    left: { titleEn: "Morph Replicate", titleRu: "Morph Replicate (Мастер ролей)", directive: "Adapt specialist tone and methodology dynamically to the user's domain." },
    right: { titleEn: "2× Waveform Parallelism", titleRu: "2× Параллелизм Waveform", directive: "Synthesize multiple perspectives and compare trade-offs cleanly." },
  },
];

const ANTI_MAGE_TREE: TalentTier[] = [
  {
    level: 10,
    left: { titleEn: "Blink -1.5s Velocity", titleRu: "Blink: Мгновенный ответ", directive: "Jump straight to the solution with zero filler or repetition." },
    right: { titleEn: "Mana Break: Fluff Purge", titleRu: "Mana Break: Без воды", directive: "Eliminate vague generalizations and provide concrete specifics." },
  },
  {
    level: 15,
    left: { titleEn: "Counterspell Shield", titleRu: "Щит Counterspell", directive: "Actively verify assumptions, flag contradictions, and reject weak reasoning." },
    right: { titleEn: "Divine Rapier Edge", titleRu: "Клинок Divine Rapier", directive: "Spot hidden performance bottlenecks, leaks, and silent bugs with surgical precision." },
  },
  {
    level: 20,
    left: { titleEn: "Spell Shield: Hardening", titleRu: "Spell Shield: Безопасность", directive: "Harden security, input validation, and fault tolerance by default." },
    right: { titleEn: "Blink Fragment: Refactor", titleRu: "Blink Fragment: Рефакторинг", directive: "Break complex logic into small, testable, crystal-clear modules." },
  },
  {
    level: 25,
    left: { titleEn: "Mana Void Finisher", titleRu: "Mana Void: Корень бага", directive: "Hunt down exact root causes instead of patching surface symptoms." },
    right: { titleEn: "Counterspell Ally Review", titleRu: "Counterspell: Senior-ревью", directive: "Explain trade-offs with concise senior-engineer clarity." },
  },
];

const PHANTOM_LANCER_TREE: TalentTier[] = [
  {
    level: 10,
    left: { titleEn: "Spirit Lance: Fast Probe", titleRu: "Spirit Lance: Быстрый скан", directive: "Probe assumptions and edge cases quickly before finalizing." },
    right: { titleEn: "Phantom Rush: Velocity", titleRu: "Phantom Rush: Рывок", directive: "Accelerate straight to actionable code and verification." },
  },
  {
    level: 15,
    left: { titleEn: "Doppelganger: Multi-Plan", titleRu: "Doppelganger: 2 варианта", directive: "Compare two clean architectural options briefly when trade-offs exist." },
    right: { titleEn: "Diffusal Burn: Precision", titleRu: "Diffusal: Точность", directive: "Strip redundant abstractions and bloat aggressively." },
  },
  {
    level: 20,
    left: { titleEn: "Juxtapose Parallelism", titleRu: "Juxtapose: Параллелизм", directive: "Break multi-file work into clean independent slices." },
    right: { titleEn: "Illusion Guard: Tests", titleRu: "Иллюзии: Тест-защита", directive: "Add targeted unit tests covering every edge case touched." },
  },
  {
    level: 25,
    left: { titleEn: "Phantom Crit Mastery", titleRu: "Крит Phantom Lancer", directive: "Deliver zero-defect, production-hardened solutions." },
    right: { titleEn: "Doppelganger -2s Reset", titleRu: "Doppelganger: Рефактор", directive: "Refactor messy state cleanly without breaking compatibility." },
  },
];

const TINKER_TREE: TalentTier[] = [
  {
    level: 10,
    left: { titleEn: "Laser: Sharp Specs", titleRu: "Laser: Точный фокус", directive: "Keep technical specifications exact with concrete numbers and paths." },
    right: { titleEn: "Defense Matrix: Guard", titleRu: "Defense Matrix: Защита", directive: "Guard against nullability, timeouts, and security bugs by default." },
  },
  {
    level: 15,
    left: { titleEn: "March of Automation", titleRu: "March: Автоматизация", directive: "Automate repetitive checks, scripts, and build pipelines." },
    right: { titleEn: "Keen Blink Mobility", titleRu: "Blink: Быстрая навигация", directive: "Jump straight to the exact root file and line number." },
  },
  {
    level: 20,
    left: { titleEn: "Rearm Overdrive", titleRu: "Rearm: Перезарядка", directive: "Iterate verify → fix → re-verify until every check is green." },
    right: { titleEn: "Shiva Performance Scan", titleRu: "Shiva: Профилирование", directive: "Hunt down allocations, recompositions, and latency bottlenecks." },
  },
  {
    level: 25,
    left: { titleEn: "Matrix Full Immunity", titleRu: "Полная отказоустойчивость", directive: "Ensure graceful error recovery, retries, and fallbacks everywhere." },
    right: { titleEn: "0.5s Rearm Execution", titleRu: "Молниеносный Rearm", directive: "Deliver compact, high-throughput engineering changes with zero waste." },
  },
];

const TERRORBLADE_TREE: TalentTier[] = [
  {
    level: 10,
    left: { titleEn: "Reflection: Code Mirror", titleRu: "Reflection: Зеркало кода", directive: "Mirror existing codebase conventions and patterns strictly." },
    right: { titleEn: "Conjure Blueprint", titleRu: "Conjure: Архитектура", directive: "Design clean modular boundaries before writing implementation." },
  },
  {
    level: 15,
    left: { titleEn: "Metamorphosis Power", titleRu: "Metamorphosis: Мощь", directive: "Execute ambitious end-to-end redesigns without half-measures." },
    right: { titleEn: "Skadi Cold Discipline", titleRu: "Skadi: Дисциплина", directive: "Keep layouts crisp, legible, and high-contrast under real constraints." },
  },
  {
    level: 20,
    left: { titleEn: "Demon Edge Optimization", titleRu: "Оптимизация Demon Edge", directive: "Optimize startup, memory footprint, and rendering smoothness." },
    right: { titleEn: "Sunder Legacy Debt", titleRu: "Sunder: Удаление долга", directive: "Eliminate dead code and conflicting legacy workarounds cleanly." },
  },
  {
    level: 25,
    left: { titleEn: "Permanent Metamorphosis", titleRu: "Вечный Metamorphosis", directive: "Operate at senior staff-engineer caliber across frontend and backend." },
    right: { titleEn: "Sunder -30s Recovery", titleRu: "Sunder: Восстановление", directive: "Diagnose crashes and regressions down to exact root causes." },
  },
];

const GENERIC_TREE: TalentTier[] = [
  {
    level: 10,
    left: { titleEn: "Fast & Concise", titleRu: "Быстро и кратко", directive: "Keep responses compact and direct." },
    right: { titleEn: "Deep Reasoning", titleRu: "Глубокий анализ", directive: "Reason carefully step-by-step on hard problems." },
  },
  {
    level: 15,
    left: { titleEn: "Code Mastery", titleRu: "Мастер кода", directive: "Focus on clean, runnable, well-typed code." },
    right: { titleEn: "Research Analyst", titleRu: "Аналитик-исследователь", directive: "Provide verified structured comparisons and takeaways." },
  },
  {
    level: 20,
    left: { titleEn: "Structured Markdown", titleRu: "Чёткий Markdown", directive: "Use clear headings, lists, and code blocks." },
    right: { titleEn: "Creative Builder", titleRu: "Креативный подход", directive: "Offer bold, practical alternatives and enhancements." },
  },
  {
    level: 25,
    left: { titleEn: "Proactive Tools", titleRu: "Активные инструменты", directive: "Use available tools proactively when they improve accuracy." },
    right: { titleEn: "Strict Verification", titleRu: "Строгая проверка", directive: "Verify claims, edge cases, and constraints carefully." },
  },
];

export function talentTreeFor(kind: SpecialHeroKind): TalentTier[] {
  switch (kind) {
    case "MORPHLING": return MORPHLING_TREE;
    case "ANTI_MAGE": return ANTI_MAGE_TREE;
    case "PHANTOM_LANCER": return PHANTOM_LANCER_TREE;
    case "TINKER": return TINKER_TREE;
    case "TERRORBLADE": return TERRORBLADE_TREE;
    case "NONE": return GENERIC_TREE;
  }
}

export function isAllTalentsUnlocked(agent: AgentProfile, profileLevel: number): boolean {
  return agent.level30AllTalents || profileLevel >= GRANDMASTER_LEVEL;
}

export function activeTalentDirectives(agent: AgentProfile, profileLevel = 1): string[] {
  const kind = specialKindOf(agent);
  const tree = talentTreeFor(kind);
  const allUnlocked = isAllTalentsUnlocked(agent, profileLevel);
  const directives: string[] = [];

  for (const tier of tree) {
    if (allUnlocked) {
      directives.push(tier.left.directive, tier.right.directive);
    } else {
      const choice = agent.talentChoices[tier.level];
      if (choice === CHOICE_LEFT) directives.push(tier.left.directive);
      else if (choice === CHOICE_RIGHT) directives.push(tier.right.directive);
    }
  }

  if (kind === "MORPHLING") {
    if (agent.morphlingAgility >= 70) {
      directives.push(
        `Morphling Attribute Shift is tuned toward Agility (${agent.morphlingAgility}%): emphasize speed, agility, and crisp execution.`,
      );
    } else if (agent.morphlingAgility <= 30) {
      directives.push(
        `Morphling Attribute Shift is tuned toward Strength (${100 - agent.morphlingAgility}%): emphasize thoroughness, defensive architecture, and reliability.`,
      );
    }
  }
  return directives;
}
