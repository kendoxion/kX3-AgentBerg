import crypto from "node:crypto";
import os from "node:os";
import type { ToolCall } from "../../shared/types/entities";
import type { SubagentRole, SubagentRun, SubagentTranscriptEntry } from "../../shared/types/harness";
import type { AppSettings, ProviderProfile } from "../../shared/types/settings";
import { evaluateProfile } from "../../shared/domain/profileProgress";
import { renderSystemPromptParts } from "../../shared/domain/systemPrompt";
import type { SubagentStore } from "../db/subagentStore";
import type { SettingsStore } from "../db/settingsStore";
import type { CompletionClient } from "../llm/completionClient";
import type { ChatTurn } from "../llm/sseClient";
import { createGitWorktree, getGitBranch, getWorktreeDiffStats } from "./gitManager";
import type { ToolRegistry } from "./toolRegistry";

export interface SubagentTaskSpec {
  parentChatId: string;
  parentMessageId?: string | null;
  agentId?: string;
  role?: SubagentRole;
  task: string;
  useWorktree?: boolean;
  modelOverride?: string | null;
  baseWorkspace: string;
  fallbackSelection: { provider: ProviderProfile; modelId: string; reasoningEffort: string | null };
  maxRounds?: number;
}

const ROLE_INSTRUCTIONS: Record<SubagentRole, string> = {
  coder: "ROLE: SUBAGENT CODER. Inspect relevant files, make minimal verified hash-anchored edits, check LSP diagnostics, and run focused tests.",
  researcher: "ROLE: SUBAGENT RESEARCHER (READ-ONLY). Survey files, symbols, git history, and web/docs. Return exact file:line citations and findings without editing files.",
  reviewer: "ROLE: SUBAGENT REVIEWER (READ-ONLY). Audit git diff and modified files for bugs, race conditions, type safety, and security regressions. Return concrete findings.",
  tester: "ROLE: SUBAGENT TESTER. Write focused unit/integration tests and execute test commands to prove behavior and catch regressions.",
  designer: "ROLE: SUBAGENT UI/3D DESIGNER. Craft bespoke, non-slop UI components, typography, CSS tokens, or Three.js scenes with real layout discipline.",
};

const SUBAGENT_BLOCKED_TOOLS = new Set(["spawn_subagent", "spawn_parallel_subagents", "ask_user"]);

export function resolveModelOverride(
  override: string | null | undefined,
  settings: AppSettings,
  fallback: { provider: ProviderProfile; modelId: string; reasoningEffort: string | null },
): { provider: ProviderProfile; modelId: string; reasoningEffort: string | null } {
  const raw = (override ?? "").trim();
  if (!raw) return fallback;

  // Explicit `providerId::modelId` (preferred — preserves `/` in OpenRouter IDs and `:` in Ollama tags)
  if (raw.includes("::")) {
    const idx = raw.indexOf("::");
    const pid = raw.slice(0, idx).trim();
    const mid = raw.slice(idx + 2).trim();
    const prov = settings.providers.find((p) => p.id === pid || p.name.toLowerCase() === pid.toLowerCase());
    if (prov && mid) return { provider: prov, modelId: mid, reasoningEffort: fallback.reasoningEffort };
  } else if (raw.includes(":")) {
    const idx = raw.indexOf(":");
    const pid = raw.slice(0, idx).trim();
    const mid = raw.slice(idx + 1).trim();
    const prov = settings.providers.find((p) => p.id === pid || p.name.toLowerCase() === pid.toLowerCase());
    if (prov && mid) return { provider: prov, modelId: mid, reasoningEffort: fallback.reasoningEffort };
  }

  // Shorthand aliases like @opus, @sonnet, @deepseek, @gemini, @gpt, @codex
  const alias = raw.replace(/^@/, "").toLowerCase();
  const findProviderByFormat = (fmt: ProviderProfile["format"]) =>
    settings.providers.find((p) => p.format === fmt && (p.apiKey.trim() || p.chatGptAuth?.accessToken));

  if (alias.includes("deepseek") || alias === "r1" || alias === "ds") {
    const p = findProviderByFormat("DEEPSEEK");
    if (p) return { provider: p, modelId: alias.includes("chat") ? "deepseek-chat" : "deepseek-reasoner", reasoningEffort: fallback.reasoningEffort };
  }
  if (alias.includes("opus") || alias.includes("sonnet") || alias.includes("claude")) {
    const p = findProviderByFormat("ANTHROPIC");
    if (p) {
      const m = alias.includes("opus") ? "claude-opus-4-20250514" : "claude-sonnet-4-20250514";
      return { provider: p, modelId: m, reasoningEffort: fallback.reasoningEffort };
    }
  }
  if (alias.includes("gemini")) {
    const p = findProviderByFormat("GEMINI");
    if (p) return { provider: p, modelId: alias.includes("flash") ? "gemini-2.5-flash" : "gemini-2.5-pro", reasoningEffort: fallback.reasoningEffort };
  }
  if (alias.includes("gpt") || alias.includes("codex") || alias.includes("o3") || alias.includes("o4")) {
    const p = findProviderByFormat("OPENAI") ?? findProviderByFormat("OPENAI_RESPONSES");
    if (p) return { provider: p, modelId: raw.replace(/^@/, ""), reasoningEffort: fallback.reasoningEffort };
  }

  // Fallback: treat raw string as modelId on current provider
  return { provider: fallback.provider, modelId: raw.replace(/^@/, ""), reasoningEffort: fallback.reasoningEffort };
}

export class SubagentOrchestrator {
  private readonly activeControllers = new Map<string, AbortController>();

  constructor(
    private readonly settings: SettingsStore,
    private readonly completions: CompletionClient,
    private readonly tools: ToolRegistry,
    private readonly store: SubagentStore | null,
    private readonly onUpdate: (run: SubagentRun) => void,
    private readonly maxConcurrency = 4,
  ) {}

  cancelByParentChat(parentChatId: string): void {
    for (const [key, ctrl] of Array.from(this.activeControllers.entries())) {
      if (key.startsWith(`${parentChatId}::`)) {
        ctrl.abort();
        this.activeControllers.delete(key);
      }
    }
  }

  cancelById(runId: string): boolean {
    for (const [key, ctrl] of Array.from(this.activeControllers.entries())) {
      if (key.endsWith(`::${runId}`)) {
        ctrl.abort();
        this.activeControllers.delete(key);
        return true;
      }
    }
    return false;
  }

  listForChat(parentChatId: string): SubagentRun[] {
    return this.store ? this.store.listByParentChat(parentChatId) : [];
  }

  listRecent(): SubagentRun[] {
    return this.store ? this.store.listRecent() : [];
  }

  async runSingle(spec: SubagentTaskSpec, parentSignal?: AbortSignal): Promise<SubagentRun> {
    const curSettings = this.settings.get();
    const agent =
      curSettings.agents.agents.find((a) => a.id === spec.agentId) ??
      curSettings.agents.agents[0];
    const role: SubagentRole = spec.role ?? "coder";
    const resolved = resolveModelOverride(spec.modelOverride, curSettings, spec.fallbackSelection);

    let workspace = spec.baseWorkspace;
    let wtPath: string | null = null;
    let branch: string | null = await getGitBranch(workspace);

    if (spec.useWorktree && role !== "researcher" && role !== "reviewer") {
      const slug = `sub-${role}-${Date.now().toString(36).slice(-5)}`;
      const wt = await createGitWorktree(workspace, slug);
      if (wt.ok && wt.path) {
        workspace = wt.path;
        wtPath = wt.path;
        branch = wt.branch ?? slug;
      }
    }

    const runId = crypto.randomUUID().slice(0, 8);
    const controller = new AbortController();
    const ctrlKey = `${spec.parentChatId}::${runId}`;
    this.activeControllers.set(ctrlKey, controller);

    const onParentAbort = () => controller.abort();
    if (parentSignal) {
      if (parentSignal.aborted) controller.abort();
      else parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }

    const transcript: SubagentTranscriptEntry[] = [];
    const run: SubagentRun = {
      id: runId,
      parentChatId: spec.parentChatId,
      parentMessageId: spec.parentMessageId ?? null,
      agentId: agent.id,
      agentName: agent.name,
      role,
      providerId: resolved.provider.id,
      modelId: resolved.modelId,
      task: spec.task,
      worktreePath: wtPath,
      branch,
      status: "running",
      summary: "",
      addedLines: 0,
      removedLines: 0,
      toolSteps: 0,
      transcript,
      startedAt: Date.now(),
      finishedAt: null,
    };

    const emit = () => {
      const snapshot: SubagentRun = { ...run, transcript: [...transcript] };
      this.store?.upsert(snapshot);
      this.onUpdate(snapshot);
    };
    emit();

    const maxRounds = Math.max(1, Math.min(20, spec.maxRounds ?? 14));
    const readOnlyRole = role === "researcher" || role === "reviewer";
    const subHarnessMode = readOnlyRole ? "plan" : "build";

    try {
      const level = evaluateProfile(curSettings.profile.totalRequests, curSettings.profile.totalXp).level;
      const promptParts = renderSystemPromptParts({
        agent,
        profileLevel: level,
        osLabel: `${os.platform()} ${os.release()}`,
        deviceName: os.hostname(),
        locale: curSettings.ui.locale,
        projectPath: workspace,
        gitBranch: branch,
        harnessMode: subHarnessMode,
        runtimeContextNotes: [
          ROLE_INSTRUCTIONS[role],
          "Complete the assigned task autonomously using available tools. Be concise and report exact file paths, edits, and verification results.",
        ],
      });

      const turns: ChatTurn[] = [
        { role: "system", content: promptParts.stablePrefix, cacheBreakpoint: true },
        { role: "system", content: promptParts.volatileTail },
        { role: "user", content: spec.task },
      ];

      const allSpecs = this.tools
        .listAvailableSpecs(curSettings, agent.toolPermissions, subHarnessMode)
        .filter((s) => !SUBAGENT_BLOCKED_TOOLS.has(s.name));

      let finalAnswer = "";

      for (let round = 0; round < maxRounds; round++) {
        if (controller.signal.aborted) break;

        let content = "";
        let reasoning = "";
        const toolCallMap = new Map<number, ToolCall>();

        for await (const ev of this.completions.stream(
          resolved.provider,
          {
            model: resolved.modelId,
            turns,
            tools: allSpecs,
            reasoningEffort: resolved.reasoningEffort,
            explicitCaching: resolved.provider.format === "ANTHROPIC" || resolved.modelId.includes("claude"),
          },
          controller.signal,
        )) {
          if (ev.type === "content") content += ev.text;
          else if (ev.type === "reasoning") reasoning += ev.text;
          else if (ev.type === "tool_call_delta") {
            const cur = toolCallMap.get(ev.index) ?? {
              id: ev.id ?? `subcall_${crypto.randomUUID().slice(0, 8)}`,
              name: "",
              arguments: "",
              signature: null,
            };
            if (ev.id) cur.id = ev.id;
            if (ev.name) cur.name += ev.name;
            if (ev.arguments) cur.arguments += ev.arguments;
            if (ev.signature) cur.signature = ev.signature;
            toolCallMap.set(ev.index, cur);
          }
        }

        const toolCalls = Array.from(toolCallMap.values()).filter((c) => c.name.trim().length > 0);
        if (content.trim()) {
          finalAnswer = content.trim();
          transcript.push({ timestamp: Date.now(), kind: "message", label: `Round ${round + 1}`, detail: content.trim().slice(0, 600) });
        }

        turns.push({
          role: "assistant",
          content,
          reasoning: reasoning || null,
          toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        });

        if (toolCalls.length === 0 || controller.signal.aborted) {
          break;
        }

        for (const call of toolCalls) {
          if (controller.signal.aborted) break;
          run.toolSteps = (run.toolSteps ?? 0) + 1;
          transcript.push({
            timestamp: Date.now(),
            kind: "tool",
            label: call.name,
            detail: call.arguments.slice(0, 300),
          });
          emit();

          const outcome = SUBAGENT_BLOCKED_TOOLS.has(call.name)
            ? { output: `Tool "${call.name}" is disabled inside nested subagents.`, isError: true }
            : await this.tools.run(
                call.name,
                call.arguments,
                {
                  chatId: spec.parentChatId,
                  toolCallId: call.id,
                  workspaceRoot: workspace,
                  harnessMode: subHarnessMode,
                  settings: curSettings,
                  signal: controller.signal,
                },
                agent.toolPermissions,
              );

          turns.push({
            role: "tool",
            toolCallId: call.id,
            content: outcome.output.slice(0, 12_000),
          });
        }
        emit();
      }

      if (wtPath) {
        const stats = await getWorktreeDiffStats(wtPath);
        run.addedLines = stats.added;
        run.removedLines = stats.removed;
      }

      run.status = controller.signal.aborted ? "cancelled" : "done";
      run.summary = finalAnswer || (controller.signal.aborted ? "(cancelled)" : "(completed)");
      run.finishedAt = Date.now();
      emit();
      return { ...run, transcript: [...transcript] };
    } catch (err) {
      run.status = controller.signal.aborted ? "cancelled" : "error";
      run.summary = err instanceof Error ? err.message : String(err);
      run.finishedAt = Date.now();
      transcript.push({ timestamp: Date.now(), kind: "error", label: "Error", detail: run.summary });
      emit();
      return { ...run, transcript: [...transcript] };
    } finally {
      this.activeControllers.delete(ctrlKey);
      parentSignal?.removeEventListener("abort", onParentAbort);
    }
  }

  /**
   * Executes multiple subagent tasks concurrently up to `maxConcurrency`.
   */
  async runParallel(specs: SubagentTaskSpec[], parentSignal?: AbortSignal): Promise<SubagentRun[]> {
    if (specs.length === 0) return [];
    const results: SubagentRun[] = new Array(specs.length);
    let cursor = 0;
    const workerCount = Math.min(this.maxConcurrency, specs.length);

    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < specs.length) {
        const idx = cursor++;
        results[idx] = await this.runSingle(specs[idx], parentSignal);
      }
    });

    await Promise.all(workers);
    return results;
  }

  /**
   * Sends a follow-up instruction to an existing finished subagent run inside its preserved worktree.
   */
  async followUp(
    runId: string,
    instruction: string,
    fallbackSelection: { provider: ProviderProfile; modelId: string; reasoningEffort: string | null },
  ): Promise<SubagentRun | null> {
    const existing = this.store?.getById(runId);
    if (!existing) return null;
    return this.runSingle({
      parentChatId: existing.parentChatId,
      parentMessageId: existing.parentMessageId,
      agentId: existing.agentId,
      role: existing.role ?? "coder",
      task: `Previous task:\n${existing.task}\n\nPrevious summary:\n${existing.summary}\n\nFollow-up instruction:\n${instruction}`,
      useWorktree: false,
      modelOverride: existing.providerId && existing.modelId ? `${existing.providerId}::${existing.modelId}` : null,
      baseWorkspace: existing.worktreePath || process.cwd(),
      fallbackSelection,
    });
  }
}
