import type { AgentProfile } from "../types/agents";
import type { HarnessMode, MemoryEntity } from "../types/entities";
import type { SkillEntry } from "../types/harness";
import { activeTalentDirectives } from "./agentTalents";
import { buildCavemanPromptBlock, type CavemanIntensity } from "./cavemanPolicy";

export interface PromptRenderInput {
  agent: AgentProfile;
  profileLevel: number;
  osLabel: string;
  deviceName: string;
  locale: string;
  projectPath?: string | null;
  gitBranch?: string | null;
  projectRulesMd?: string | null;
  harnessMode?: HarnessMode;
  instantMemories?: MemoryEntity[];
  skills?: SkillEntry[];
  mcpPlugins?: Array<{ serverName: string; tools: string[] }>;
  accessNotes?: string[];
  runtimeContextNotes?: string[];
  promptProfile?: "standard" | "direct_unrestricted" | "raw";
  cavemanIntensity?: CavemanIntensity | null;
  now?: Date;
}

export interface RenderedSystemPromptParts {
  /** Cache-stable prefix: zero per-minute timestamps or volatile branch/memory state. */
  stablePrefix: string;
  /** Volatile tail: current date/timezone, active git branch, directory, live instant memories. */
  volatileTail: string;
  /** Combined prompt for single-system-turn providers. */
  full: string;
}

const DISPLAY_NOTES = [
  "How your replies are displayed in InvokerKX3 Desktop:",
  "- Replies render as Markdown with syntax-highlighted code, LaTeX math ($...$ / $$...$$), callouts (> [!tip] Title), <details>, and footnotes.",
  "- Link workspace files with file:/// URLs and chats with chat://chat_id so they render as clickable chips.",
  "- Use show_chart for charts, show_diagram for flowcharts, show_ui for quick-reply buttons, ask_user for multiple-choice decisions, and show_artifact for live HTML/SVG/Mermaid/Three.js previews in the right workbench.",
].join("\n");

const HARNESS_NOTES: Record<HarnessMode, string> = {
  chat: "",
  plan: "HARNESS MODE: PLAN (READ-ONLY). Inspect with index_project, grep_files, read_file, lsp_diagnostics, git_diff; build a clear plan with todo_write & progress_tracker(action='init'); DO NOT edit files until the user approves.",
  build: "HARNESS MODE: BUILD (AUTONOMOUS). Plan -> Inspect -> Hash-anchored Edit -> Check LSP diagnostics & run tests. Track multi-step work in PROGRESS.md via progress_tracker and keep file edits clean and reversible.",
  ultra_codex:
    "HARNESS MODE: ULTRA CODEX (MAXIMUM ENGINEERING RIGOR). Follow strictly: " +
    "1) Survey with index_project, grep_files, and lsp_diagnostics/lsp_symbols; " +
    "2) Decompose independent modules across parallel worktree subagents via spawn_parallel_subagents when 2+ independent tasks exist; " +
    "3) Prefer hash_patch_file / multi_edit_files for collision-safe atomic edits; " +
    "4) Fix every newly introduced LSP diagnostic immediately; " +
    "5) Execute build & test verification commands before declaring completion — never claim success without verified command output.",
  debug: "HARNESS MODE: AUTO-DEBUG. Use auto_debug on stack traces, lsp_diagnostics, and git_diff to pinpoint exact root cause before applying the minimal verified fix.",
  design_3d:
    "HARNESS MODE: DESIGN & 3D STUDIO. Craft bespoke, non-slop interfaces and interactive Three.js / WebGL scenes with disciplined typography, clean visual hierarchy, crisp motion physics, and real visual verification in the Live Browser / Artifact Sandbox.",
  creator: "HARNESS MODE: CREATOR. Design clean reusable SKILL.md workflows and hot-install them via create_skill.",
};

/**
 * Renders the system prompt split into a cache-stable prefix (preserving DeepSeek/Anthropic/OpenAI
 * prompt cache hits >90% across turns) and a volatile runtime tail.
 */
export function renderSystemPromptParts(input: PromptRenderInput): RenderedSystemPromptParts {
  const now = input.now ?? new Date();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const weekday = new Intl.DateTimeFormat(input.locale || "en", { weekday: "long" }).format(now);
  const dateStr = now.toISOString().slice(0, 10);

  // Strip per-minute volatile `{time}` from the static template prefix so prefix cache never busts every 60s.
  const stableVars: Record<string, string> = {
    agent_name: input.agent.name,
    date: "(see Runtime Context below)",
    time: "(see Runtime Context below)",
    weekday: "(see Runtime Context below)",
    timezone: tz,
    device: input.deviceName,
    os: input.osLabel,
    android: input.osLabel,
    battery: "AC/Desktop",
    locale: input.locale || "ru-RU",
    project: "(see Runtime Context below)",
    git_branch: "(see Runtime Context below)",
  };

  const stableParts: string[] = [];

  if (input.promptProfile === "raw") {
    const rawBase = input.agent.systemPromptTemplate.replace(/\{([a-z_]+)\}/g, (match, key: string) => stableVars[key] ?? match);
    stableParts.push(rawBase);
  } else if (input.promptProfile === "direct_unrestricted") {
    stableParts.push(
      `You are ${input.agent.name} running on ${input.osLabel} (${input.deviceName}, locale ${input.locale || "ru-RU"}). ` +
        "Answer directly, completely, and concisely in the user's language without boilerplate preambles. Use workspace tools proactively when helpful.",
    );
  } else {
    const basePrompt = input.agent.systemPromptTemplate.replace(/\{([a-z_]+)\}/g, (match, key: string) => stableVars[key] ?? match);
    stableParts.push(basePrompt);
  }

  const harnessNote = HARNESS_NOTES[input.harnessMode ?? "chat"];
  if (harnessNote) stableParts.push(harnessNote);

  const cavemanBlock = buildCavemanPromptBlock(input.cavemanIntensity);
  if (cavemanBlock) stableParts.push(cavemanBlock);

  if (input.promptProfile !== "raw") {
    const talents = activeTalentDirectives(input.agent, input.profileLevel);
    if (talents.length > 0) {
      stableParts.push("Active hero talents & stance:\n" + talents.map((d) => `- ${d}`).join("\n"));
    }
  }

  if (input.projectRulesMd?.trim()) {
    stableParts.push("Workspace rules (AGENTS.md / CLAUDE.md):\n" + input.projectRulesMd.trim().slice(0, 8000));
  }

  if (input.promptProfile !== "raw") {
    stableParts.push(DISPLAY_NOTES);
  }

  const enabledSkills = (input.skills ?? []).filter((s) => s.enabled);
  if (enabledSkills.length > 0) {
    stableParts.push(
      "INSTALLED SKILLS (ACTIVE — USE THEM!):\n" +
        "When the user's request matches ANY skill below (or starts with /<skill-name> or $<skill-name>), CALL use_skill(name) FIRST to load its exact workflow instructions and follow them strictly:\n" +
        enabledSkills.map((s) => `- ${s.name}: ${s.description.slice(0, 140)}`).join("\n"),
    );
  }

  const mcpPlugins = (input.mcpPlugins ?? []).filter((p) => p.tools.length > 0);
  if (mcpPlugins.length > 0) {
    stableParts.push(
      "CONNECTED MCP PLUGINS (LIVE TOOLS AVAILABLE):\n" +
        "Prefer calling these live MCP tools directly when relevant (e.g. Firecrawl scraping/search/crawling, Higgsfield image/video generation, docs, APIs):\n" +
        mcpPlugins
          .map((p) => `- ${p.serverName} (${p.tools.length} tools): ${p.tools.slice(0, 14).join(", ")}${p.tools.length > 14 ? `, ... (+${p.tools.length - 14} more)` : ""}`)
          .join("\n"),
    );
  }

  // ---- Volatile Runtime Tail (never invalidates stable prefix cache) ----
  const volatileParts: string[] = [];
  volatileParts.push(
    [
      "RUNTIME CONTEXT (DYNAMIC):",
      `- Date: ${weekday}, ${dateStr} (${tz})`,
      `- Workspace: ${input.projectPath || "(no bound folder)"}`,
      `- Git branch: ${input.gitBranch || "none"}`,
    ].join("\n"),
  );

  if (input.instantMemories && input.instantMemories.length > 0) {
    volatileParts.push(
      "Instant memory, what you know about the user (ids in brackets):\n" +
        input.instantMemories.map((m) => `- [${m.id}] ${m.title}: ${m.content}`).join("\n"),
    );
  }

  if (input.accessNotes && input.accessNotes.length > 0) {
    volatileParts.push(
      "WORKSPACE & FILE SAVING RULES:\n" +
        input.accessNotes.map((n) => `- ${n}`).join("\n") +
        "\n- Always save new project files inside the ACTIVE PROJECT DIRECTORY using relative paths (e.g. 'index.html', 'src/app.ts') unless the user explicitly gives another path.",
    );
  }

  if (input.runtimeContextNotes && input.runtimeContextNotes.length > 0) {
    volatileParts.push(input.runtimeContextNotes.join("\n"));
  }

  const stablePrefix = stableParts.join("\n\n");
  const volatileTail = volatileParts.join("\n\n");
  const full = volatileTail ? `${stablePrefix}\n\n${volatileTail}` : stablePrefix;
  return { stablePrefix, volatileTail, full };
}

export function renderSystemPrompt(input: PromptRenderInput): string {
  return renderSystemPromptParts(input).full;
}
