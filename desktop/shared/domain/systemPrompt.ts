import type { AgentProfile } from "../types/agents";
import type { HarnessMode, MemoryEntity } from "../types/entities";
import type { SkillEntry } from "../types/harness";
import { activeTalentDirectives } from "./agentTalents";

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
  now?: Date;
}

const DISPLAY_NOTES = [
  "How your replies are displayed in InvokerKX3 Desktop:",
  "- Replies render as Markdown with syntax-highlighted code, LaTeX math ($...$ / $$...$$), callouts (> [!tip] Title), <details>, and footnotes.",
  "- Link workspace files with file:/// URLs and chats with chat://chat_id so they render as clickable chips.",
  "- Use show_chart for charts, show_diagram for flowcharts, show_ui for quick-reply buttons, ask_user for multiple-choice decisions, and show_artifact for live HTML/SVG/Mermaid previews in the right workbench.",
].join("\n");

const HARNESS_NOTES: Record<HarnessMode, string> = {
  chat: "",
  plan: "HARNESS MODE: PLAN (READ-ONLY). Inspect with index_project, grep_files, read_file, git_diff; build a clear plan with todo_write & progress_tracker(action='init'); DO NOT edit files until the user approves.",
  build: "HARNESS MODE: BUILD (AUTONOMOUS). Plan → Inspect → Edit → Verify with commands/tests. Track multi-step work in PROGRESS.md via progress_tracker and keep file edits clean and reversible.",
  debug: "HARNESS MODE: AUTO-DEBUG. Use auto_debug on stack traces and git_diff to find the exact root cause before applying the minimal verified fix.",
  creator: "HARNESS MODE: CREATOR. Design clean reusable SKILL.md workflows and hot-install them via create_skill.",
};

export function renderSystemPrompt(input: PromptRenderInput): string {
  const now = input.now ?? new Date();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const weekday = new Intl.DateTimeFormat(input.locale || "en", { weekday: "long" }).format(now);
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 5);

  const vars: Record<string, string> = {
    agent_name: input.agent.name,
    date: dateStr,
    time: timeStr,
    weekday,
    timezone: tz,
    device: input.deviceName,
    os: input.osLabel,
    android: input.osLabel,
    battery: "AC/Desktop",
    locale: input.locale || "ru-RU",
    project: input.projectPath || "(no bound folder)",
    git_branch: input.gitBranch || "none",
  };

  const basePrompt = input.agent.systemPromptTemplate.replace(/\{([a-z_]+)\}/g, (match, key: string) => vars[key] ?? match);
  const parts: string[] = [basePrompt];

  const harnessNote = HARNESS_NOTES[input.harnessMode ?? "chat"];
  if (harnessNote) parts.push(harnessNote);

  const talents = activeTalentDirectives(input.agent, input.profileLevel);
  if (talents.length > 0) {
    parts.push("Active hero talents & stance:\n" + talents.map((d) => `- ${d}`).join("\n"));
  }

  if (input.projectRulesMd?.trim()) {
    parts.push("Workspace rules (AGENTS.md / CLAUDE.md):\n" + input.projectRulesMd.trim().slice(0, 8000));
  }

  parts.push(DISPLAY_NOTES);

  if (input.instantMemories && input.instantMemories.length > 0) {
    parts.push(
      "Instant memory, what you know about the user (ids in brackets):\n" +
        input.instantMemories.map((m) => `- [${m.id}] ${m.title}: ${m.content}`).join("\n"),
    );
  }

  const enabledSkills = (input.skills ?? []).filter((s) => s.enabled);
  if (enabledSkills.length > 0) {
    parts.push(
      "INSTALLED SKILLS (ACTIVE — USE THEM!):\n" +
        "When the user's request matches ANY skill below (or starts with /<skill-name>), CALL use_skill(name) FIRST to load its exact workflow instructions and follow them strictly:\n" +
        enabledSkills.map((s) => `- ${s.name}: ${s.description.slice(0, 140)}`).join("\n"),
    );
  }

  const mcpPlugins = (input.mcpPlugins ?? []).filter((p) => p.tools.length > 0);
  if (mcpPlugins.length > 0) {
    parts.push(
      "CONNECTED MCP PLUGINS (LIVE TOOLS AVAILABLE):\n" +
        "Prefer calling these live MCP tools directly when relevant (e.g. Firecrawl scraping/search/crawling, docs, APIs):\n" +
        mcpPlugins
          .map((p) => `- ${p.serverName} (${p.tools.length} tools): ${p.tools.slice(0, 14).join(", ")}${p.tools.length > 14 ? `, ... (+${p.tools.length - 14} more)` : ""}`)
          .join("\n"),
    );
  }

  if (input.accessNotes && input.accessNotes.length > 0) {
    parts.push(
      "WORKSPACE & FILE SAVING RULES:\n" +
        input.accessNotes.map((n) => `- ${n}`).join("\n") +
        "\n- Always save new project files inside the ACTIVE PROJECT DIRECTORY using relative paths (e.g. 'index.html', 'src/app.ts') unless the user explicitly gives another path.",
    );
  }

  return parts.join("\n\n");
}
