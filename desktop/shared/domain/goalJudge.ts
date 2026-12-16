/**
 * Autonomous Goal Loop & GoalJudge evaluation engine.
 *
 * Ported & hardened from Aether's GoalJudge.kt:
 *  - Uses structured JSON verdict parsing (both fenced and raw JSON objects) instead of
 *    fragile hardcoded English string splitting.
 *  - Guards turn limits, field lengths, part counts, and consecutive judge errors.
 */

export type GoalStatus = "active" | "blocked" | "met" | "limit" | "paused";
export type GoalOutcome = "met" | "continue" | "blocked" | "improve" | "failed";

export interface GoalPart {
  name: string;
  done: boolean;
  doneAtTurn?: number | null;
}

export interface GoalCheckRecord {
  turn: number;
  outcome: GoalOutcome;
  reason: string;
  next: string;
  changed: string;
  at: number;
}

export interface GoalState {
  chatId: string;
  text: string;
  status: GoalStatus;
  turns: number;
  turnLimit: number;
  checkCommand?: string | null;
  keepImproving: boolean;
  reachedAtTurn?: number | null;
  lastReason?: string | null;
  parts: GoalPart[];
  history: GoalCheckRecord[];
  startedAt: number;
  updatedAt: number;
}

export interface GoalVerdict {
  outcome: Exclude<GoalOutcome, "failed">;
  reason: string;
  next: string;
  changed: string;
  parts: Array<{ name: string; done: boolean }>;
}

export const GOAL_DEFAULTS = {
  DEFAULT_TURN_LIMIT: 10,
  MAX_TURN_LIMIT: 40,
  MAX_GOAL_CHARS: 4000,
  MAX_FIELD_CHARS: 500,
  MAX_PARTS: 8,
  MAX_HISTORY: 40,
} as const;

export function createInitialGoalState(input: {
  chatId: string;
  text: string;
  turnLimit?: number;
  checkCommand?: string | null;
  keepImproving?: boolean;
}): GoalState {
  const now = Date.now();
  const limit = Math.max(
    1,
    Math.min(GOAL_DEFAULTS.MAX_TURN_LIMIT, Math.floor(input.turnLimit ?? GOAL_DEFAULTS.DEFAULT_TURN_LIMIT)),
  );
  return {
    chatId: input.chatId,
    text: input.text.trim().slice(0, GOAL_DEFAULTS.MAX_GOAL_CHARS),
    status: "active",
    turns: 0,
    turnLimit: limit,
    checkCommand: input.checkCommand?.trim() || null,
    keepImproving: Boolean(input.keepImproving),
    reachedAtTurn: null,
    lastReason: null,
    parts: [],
    history: [],
    startedAt: now,
    updatedAt: now,
  };
}

export function buildGoalKickoffPrompt(goal: string, checkCommand?: string | null): string {
  const lines = [
    goal.trim(),
    "",
    "<autonomous_goal>",
    "This is an autonomous Goal Loop. Keep working methodically until the goal is fully verified.",
    "After your turn finishes, an independent verification check inspects the conversation evidence",
    "(files edited, command outputs, test results) — claims without concrete tool evidence do not count.",
    "If you need a user decision, credential, or missing external file, state clearly what is needed and stop.",
  ];
  if (checkCommand?.trim()) {
    lines.push(
      `Required verification command: \`${checkCommand.trim()}\` — the goal counts as met only after this command passes following your final edit.`,
    );
  }
  lines.push("</autonomous_goal>");
  return lines.join("\n");
}

export function buildGoalJudgePrompt(state: GoalState): string {
  const lines = [
    "<goal_judge>",
    "You are an independent verification judge deciding whether the goal below is reached.",
    "Do NOT continue work, do NOT call tools, do NOT greet the user.",
    "",
    "Goal:",
    state.text,
    "",
    "Judge ONLY from observable evidence in the conversation above (tool outputs, diffs, tests, builds).",
    "A claim without observed output does not prove completion.",
  ];
  if (state.checkCommand) {
    lines.push(
      `Required check command: \`${state.checkCommand}\`. Mark "met" ONLY if this command passed after the final file change.`,
    );
  }
  if (state.parts.length > 0) {
    lines.push("", "Existing goal parts (keep names/order when still relevant):");
    for (const p of state.parts) {
      lines.push(`- ${p.name} [${p.done ? "done" : "pending"}]`);
    }
  }
  lines.push(
    "",
    "Respond with ONE valid JSON object and nothing else:",
    `{"verdict": "met" | "continue" | "blocked"${state.keepImproving ? ' | "improve"' : ""}, "changed": "...", "reason": "...", "next": "...", "parts": [{"name": "...", "done": true | false}]}`,
    "",
    "- met: goal fully completed and verified by evidence.",
    "- continue: autonomous work remains. Put the highest-leverage next step in `next`.",
    "- blocked: requires user input/credentials/external access or stuck on the same unrecoverable error.",
  );
  if (state.keepImproving) {
    lines.push(
      "- improve: goal is reached, pick ONE concrete, user-visible polish/bugfix/performance improvement in `next`.",
    );
  }
  lines.push(
    "- changed: one short sentence describing what actually changed on this turn (empty if nothing changed).",
    `- parts: 2 to ${GOAL_DEFAULTS.MAX_PARTS} concrete milestones (or [] if single-step).`,
    "</goal_judge>",
  );
  return lines.join("\n");
}

export function effectiveGoalOutcome(
  outcome: GoalVerdict["outcome"],
  keepImproving: boolean,
): GoalVerdict["outcome"] {
  if (outcome === "met" && keepImproving) return "improve";
  if (outcome === "improve" && !keepImproving) return "met";
  return outcome;
}

export function parseGoalVerdict(rawText: string): GoalVerdict | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const candidates: string[] = [];
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fence?.[1]) candidates.push(fence[1].trim());
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }
  candidates.push(trimmed);

  for (const cand of candidates) {
    try {
      const obj = JSON.parse(cand) as Record<string, unknown>;
      const rawVerdict = String(obj.verdict ?? obj.outcome ?? "").trim().toLowerCase();
      if (!["met", "continue", "blocked", "improve"].includes(rawVerdict)) continue;

      const reason = String(obj.reason ?? "").trim().slice(0, GOAL_DEFAULTS.MAX_FIELD_CHARS);
      const next = String(obj.next ?? "").trim().slice(0, GOAL_DEFAULTS.MAX_FIELD_CHARS);
      const changed = String(obj.changed ?? "").trim().slice(0, GOAL_DEFAULTS.MAX_FIELD_CHARS);
      const rawParts = Array.isArray(obj.parts) ? obj.parts : [];
      const parts: Array<{ name: string; done: boolean }> = [];
      for (const item of rawParts) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        const name = String(rec.name ?? "").trim().slice(0, 80);
        if (!name) continue;
        parts.push({ name, done: Boolean(rec.done) });
        if (parts.length >= GOAL_DEFAULTS.MAX_PARTS) break;
      }

      return {
        outcome: rawVerdict as GoalVerdict["outcome"],
        reason: reason || (rawVerdict === "met" ? "Goal verified." : "Continuing goal."),
        next,
        changed,
        parts,
      };
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function foldGoalVerdict(state: GoalState, verdict: GoalVerdict): GoalState {
  const turn = state.turns + 1;
  const eff = effectiveGoalOutcome(verdict.outcome, state.keepImproving);

  const mergedParts: GoalPart[] =
    verdict.parts.length === 0
      ? state.parts
      : verdict.parts.map((vp) => {
          const prev = state.parts.find((p) => p.name.toLowerCase() === vp.name.toLowerCase());
          return {
            name: vp.name,
            done: vp.done,
            doneAtTurn: vp.done ? (prev?.doneAtTurn ?? turn) : null,
          };
        });

  const check: GoalCheckRecord = {
    turn,
    outcome: eff,
    reason: verdict.reason,
    next: verdict.next,
    changed: verdict.changed,
    at: Date.now(),
  };

  let nextStatus: GoalStatus = state.status;
  let reachedAtTurn = state.reachedAtTurn ?? null;

  if (eff === "met") {
    nextStatus = "met";
    reachedAtTurn = reachedAtTurn ?? turn;
  } else if (eff === "blocked") {
    nextStatus = "blocked";
  } else if (eff === "improve") {
    reachedAtTurn = reachedAtTurn ?? turn;
    nextStatus = turn >= state.turnLimit ? "met" : "active";
  } else {
    nextStatus = turn >= state.turnLimit ? "limit" : "active";
  }

  return {
    ...state,
    turns: turn,
    status: nextStatus,
    reachedAtTurn,
    lastReason: verdict.reason,
    parts: mergedParts,
    history: [...state.history, check].slice(-GOAL_DEFAULTS.MAX_HISTORY),
    updatedAt: Date.now(),
  };
}

export function buildGoalContinuationPrompt(state: GoalState, verdict: GoalVerdict): string {
  const improving = effectiveGoalOutcome(verdict.outcome, state.keepImproving) === "improve";
  const lines = [
    `[Goal Loop ${state.turns}/${state.turnLimit} · ${improving ? "reached — polishing" : "continue"}]`,
  ];
  if (verdict.changed) lines.push(`Changed: ${verdict.changed}`);
  if (verdict.reason) lines.push(`Check: ${verdict.reason}`);
  lines.push(
    `Next: ${verdict.next || (improving ? "Review the result and improve its weakest user-visible rough edge." : "Finish the remaining unverified parts of the goal.")}`,
  );
  if (improving) {
    lines.push("Keep everything that already works and verify after your improvement.");
  }
  lines.push("", `Goal: ${state.text}`);
  return lines.join("\n");
}
