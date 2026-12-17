import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Attachment, HarnessMode, MessageEntity, ToolCall } from "../../shared/types/entities";
import type {
  ApprovalDecision,
  ApprovalRequest,
  ArtifactPayload,
  AskUserRequest,
  AskUserResponse,
  MultiModelRunRequest,
  OrchestratorModelTarget,
  ReasoningBlock,
  StreamDraftUpdate,
  SubagentRole,
  SubagentRun,
  TokenUsage,
} from "../../shared/types/harness";
import type { AppSettings, ProviderProfile } from "../../shared/types/settings";
import { resolveHybridFallback } from "../../shared/domain/engineModeSwitcher";
import { evaluateProfile } from "../../shared/domain/profileProgress";
import { expandSlashPrompt } from "../../shared/domain/slashCommands";
import {
  buildGoalContinuationPrompt,
  buildGoalJudgePrompt,
  buildGoalKickoffPrompt,
  createInitialGoalState,
  foldGoalVerdict,
  type GoalState,
  parseGoalVerdict,
} from "../../shared/domain/goalJudge";
import { renderSystemPromptParts } from "../../shared/domain/systemPrompt";
import { classifyTaskPrompt } from "../../shared/domain/taskModelRouter";
import { evaluatePermissionRules } from "../../shared/domain/permissionRules";
import { loadWorkspacePermissionRules } from "./permissionRuleLoader";
import type { ChatStore } from "../db/chatStore";
import type { MemoryStore } from "../db/memoryStore";
import type { SettingsStore } from "../db/settingsStore";
import type { SubagentStore } from "../db/subagentStore";
import type { CompletionClient } from "../llm/completionClient";
import type { ChatTurn } from "../llm/sseClient";
import type { SkillManager } from "../mcp/skillManager";
import { getGitBranch, runGit } from "./gitManager";
import { HookEngine } from "./hookEngine";
import type { LearningEngine } from "./learningEngine";
import { SubagentOrchestrator } from "./subagentOrchestrator";
import { classifyToolRisk, type ToolRegistry } from "./toolRegistry";

const EDIT_TOOLS = new Set(["write_file", "edit_file", "hash_patch_file", "multi_edit_files", "create_skill", "progress_tracker", "todo_write"]);
const AUTO_SAFE_TOOLS = new Set([
  ...EDIT_TOOLS,
  "run_command",
  "run_python",
  "index_project",
  "grep_files",
  "git_diff",
  "auto_debug",
  "read_file",
  "list_files",
  "lsp_diagnostics",
  "lsp_definition",
  "lsp_references",
  "lsp_hover",
  "lsp_symbols",
  "use_skill",
  "web_search",
  "read_webpage",
]);

const COMPACTION_INSTRUCTION =
  "Write a handoff summary of this conversation. Everything above will be dropped from your context and replaced by your summary, " +
  "so it must let you continue the work seamlessly. Cover: what the user wants and why; decisions made and the reasons; " +
  "what is done so far (files, paths, commands, results); the current state and what is in progress; open questions and next steps; " +
  "the user's preferences and constraints, and facts about their setup that matter. Keep exact names, paths, ids, numbers and any short " +
  "code or commands you will need again. Do not call tools. Reply with the summary only, in the language of the conversation, no preamble.";

export interface RunnerCallbacks {
  onStreamUpdate: (update: StreamDraftUpdate) => void;
  onChatChanged: (chatId: string) => void;
  onApprovalRequest: (req: ApprovalRequest) => void;
  onAskUser: (req: AskUserRequest) => void;
  onArtifact: (chatId: string, artifact: ArtifactPayload) => void;
  onSubagentUpdate: (run: SubagentRun) => void;
  onGoalUpdate?: (chatId: string, goal: GoalState | null) => void;
  onQueueUpdate?: (chatId: string, items: Array<{ id: string; text: string }>) => void;
}

interface PendingApproval {
  chatId: string;
  resolve: (decision: ApprovalDecision) => void;
}

interface PendingAsk {
  chatId: string;
  resolve: (response: AskUserResponse) => void;
}

export class ConversationRunner {
  private readonly activeControllers = new Map<string, AbortController>();
  private readonly startingChats = new Set<string>();
  private readonly canceledBeforeStart = new Set<string>();
  private readonly queues = new Map<string, Array<{ id: string; text: string; attachments: Attachment[]; harnessMode?: HarnessMode }>>();
  private readonly goals = new Map<string, GoalState>();
  private readonly goalJudgeFailCounts = new Map<string, number>();
  private readonly pendingApprovals = new Map<string, PendingApproval>();
  private readonly pendingAsks = new Map<string, PendingAsk>();
  private readonly gitBranchCache = new Map<string, { branch: string | null; at: number }>();
  private readonly workspaceRulesCache = new Map<string, { content: string | null; at: number }>();
  public readonly subagents: SubagentOrchestrator;

  constructor(
    private readonly chats: ChatStore,
    private readonly incognitoChats: ChatStore,
    private readonly settings: SettingsStore,
    private readonly completions: CompletionClient,
    private readonly tools: ToolRegistry,
    private readonly memories: MemoryStore,
    private readonly skills: SkillManager,
    private readonly defaultWorkspaceDir: string,
    private readonly callbacks: RunnerCallbacks,
    private readonly hooks: HookEngine = new HookEngine(),
    subagentStore: SubagentStore | null = null,
    private readonly learning: LearningEngine | null = null,
  ) {
    fs.mkdirSync(defaultWorkspaceDir, { recursive: true });
    this.subagents = new SubagentOrchestrator(
      this.settings,
      this.completions,
      this.tools,
      subagentStore,
      (run) => this.callbacks.onSubagentUpdate(run),
    );
  }

  listSubagents(parentChatId: string): SubagentRun[] {
    return this.subagents.listForChat(parentChatId);
  }

  listRecentSubagents(): SubagentRun[] {
    return this.subagents.listRecent();
  }

  stopSubagent(runId: string): boolean {
    return this.subagents.cancelById(runId);
  }

  async sendSubagentFollowUp(runId: string, instruction: string): Promise<SubagentRun | null> {
    const curSettings = this.settings.get();
    const fallback = this.resolveDefaultModel(curSettings);
    if (!fallback) return null;
    return this.subagents.followUp(runId, instruction, fallback);
  }

  getHookLogs() {
    return this.hooks.getRecentLogs();
  }

  getQueue(chatId: string): Array<{ id: string; text: string }> {
    return (this.queues.get(chatId) ?? []).map((q) => ({ id: q.id, text: q.text }));
  }

  removeQueuedMessage(chatId: string, queueId: string): Array<{ id: string; text: string }> {
    const cur = this.queues.get(chatId);
    if (!cur) return [];
    const next = cur.filter((q) => q.id !== queueId);
    if (next.length > 0) this.queues.set(chatId, next);
    else this.queues.delete(chatId);
    const view = next.map((q) => ({ id: q.id, text: q.text }));
    this.callbacks.onQueueUpdate?.(chatId, view);
    return view;
  }

  clearQueue(chatId: string): void {
    this.queues.delete(chatId);
    this.callbacks.onQueueUpdate?.(chatId, []);
  }

  getGoalState(chatId: string): GoalState | null {
    return this.goals.get(chatId) ?? null;
  }

  async startGoal(input: {
    chatId: string;
    text: string;
    turnLimit?: number;
    checkCommand?: string | null;
    keepImproving?: boolean;
    incognito?: boolean;
    folderId?: string | null;
  }): Promise<GoalState> {
    const state = createInitialGoalState({
      chatId: input.chatId,
      text: input.text,
      turnLimit: input.turnLimit,
      checkCommand: input.checkCommand,
      keepImproving: input.keepImproving,
    });
    this.goals.set(input.chatId, state);
    this.goalJudgeFailCounts.delete(input.chatId);
    this.callbacks.onGoalUpdate?.(input.chatId, state);

    const kickoff = buildGoalKickoffPrompt(state.text, state.checkCommand);
    void this.send({
      chatId: input.chatId,
      text: kickoff,
      attachments: [],
      incognito: input.incognito,
      harnessMode: "build",
      folderId: input.folderId,
    });
    return state;
  }

  stopGoal(chatId: string, clear = false): GoalState | null {
    const cur = this.goals.get(chatId);
    if (clear || !cur) {
      this.goals.delete(chatId);
      this.goalJudgeFailCounts.delete(chatId);
      this.callbacks.onGoalUpdate?.(chatId, null);
      this.cancel(chatId);
      return null;
    }
    const paused: GoalState = { ...cur, status: "paused", updatedAt: Date.now() };
    this.goals.set(chatId, paused);
    this.callbacks.onGoalUpdate?.(chatId, paused);
    this.cancel(chatId);
    return paused;
  }

  private async evaluateActiveGoal(
    chatId: string,
    store: ChatStore,
    resolved: { provider: ProviderProfile; modelId: string },
    harnessMode: HarnessMode,
    signal: AbortSignal,
  ): Promise<void> {
    const currentGoal = this.goals.get(chatId);
    if (signal.aborted || !currentGoal || currentGoal.status !== "active") return;
    const judgePrompt = buildGoalJudgePrompt(currentGoal);
    const judgeHistory = this.effectiveHistory(store.getActiveBranch(chatId));
    let judgeRaw = "";
    try {
      for await (const ev of this.completions.stream(
        resolved.provider,
        {
          model: resolved.modelId,
          turns: [...this.messagesToTurns(judgeHistory), { role: "user", content: judgePrompt }],
          tools: [],
          reasoningEffort: null,
        },
        signal,
      )) {
        if (ev.type === "content") judgeRaw += ev.text;
      }
    } catch {
      judgeRaw = "";
    }
    const verdict = parseGoalVerdict(judgeRaw);
    if (!verdict) {
      const fails = (this.goalJudgeFailCounts.get(chatId) ?? 0) + 1;
      this.goalJudgeFailCounts.set(chatId, fails);
      if (fails >= 2) {
        const blockedGoal: GoalState = {
          ...currentGoal,
          status: "blocked",
          lastReason: "Goal judge returned unreadable output twice — paused for review.",
          updatedAt: Date.now(),
        };
        this.goals.set(chatId, blockedGoal);
        this.callbacks.onGoalUpdate?.(chatId, blockedGoal);
      } else {
        const q = this.queues.get(chatId) ?? [];
        q.unshift({
          id: `goal_${crypto.randomUUID().slice(0, 8)}`,
          text: `Continue toward the goal and show concrete command/test verification output:\n\n${currentGoal.text}`,
          attachments: [],
          harnessMode,
        });
        this.queues.set(chatId, q);
      }
      return;
    }
    this.goalJudgeFailCounts.delete(chatId);
    const nextGoal = foldGoalVerdict(currentGoal, verdict);
    this.goals.set(chatId, nextGoal);
    this.callbacks.onGoalUpdate?.(chatId, nextGoal);
    if (nextGoal.status === "active") {
      const contText = buildGoalContinuationPrompt(nextGoal, verdict);
      const q = this.queues.get(chatId) ?? [];
      q.unshift({
        id: `goal_${crypto.randomUUID().slice(0, 8)}`,
        text: contText,
        attachments: [],
        harnessMode,
      });
      this.queues.set(chatId, q);
      this.callbacks.onQueueUpdate?.(
        chatId,
        q.map((item) => ({ id: item.id, text: item.text })),
      );
    }
  }

  async askSideQuestion(chatId: string | null, question: string, incognito = false): Promise<{ ok: boolean; answer?: string; error?: string }> {
    const curSettings = this.settings.get();
    const resolved = chatId ? this.resolveModel(chatId, curSettings, incognito) : this.resolveDefaultModel(curSettings);
    if (!resolved) {
      return { ok: false, error: "Выберите модель или подключите API-ключ / God Mode." };
    }
    const store = this.storeFor(incognito);
    const contextMessages = chatId ? store.getActiveBranch(chatId).slice(-8) : [];
    const contextSummary = contextMessages
      .filter((m) => m.role === "USER" || m.role === "ASSISTANT")
      .map((m) => `${m.role}: ${m.content.slice(0, 700)}`)
      .join("\n\n");

    const turns: ChatTurn[] = [
      {
        role: "system",
        content:
          "You are a concise contextual Side Chat assistant inside InvokerKX3 (Claude Code Desktop style). " +
          "Answer the user's side question directly using the active session context below without changing files or derailing the main task.\n\n" +
          (contextSummary ? `Active session excerpt:\n${contextSummary}` : "(No active session history yet)"),
      },
      { role: "user", content: question },
    ];
    try {
      let answer = "";
      for await (const ev of this.completions.stream(resolved.provider, {
        model: resolved.modelId,
        turns,
        tools: [],
      })) {
        if (ev.type === "content") answer += ev.text;
      }
      return { ok: true, answer: answer.trim() || "(пустой ответ)" };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private resolveDefaultModel(curSettings: AppSettings) {
    const sel = curSettings.activeSelection;
    if (!sel) return null;
    const provider = curSettings.providers.find((p) => p.id === sel.providerId);
    if (!provider) return null;
    return { provider, modelId: sel.modelId, reasoningEffort: sel.reasoningEffort };
  }

  private storeFor(incognito: boolean): ChatStore {
    return incognito ? this.incognitoChats : this.chats;
  }

  resolveApproval(requestId: string, decision: ApprovalDecision): void {
    const p = this.pendingApprovals.get(requestId);
    if (!p) return;
    this.pendingApprovals.delete(requestId);
    p.resolve(decision);
  }

  resolveAskUser(requestId: string, response: AskUserResponse): void {
    const p = this.pendingAsks.get(requestId);
    if (!p) return;
    this.pendingAsks.delete(requestId);
    p.resolve(response);
  }

  requestAskUser(req: AskUserRequest): Promise<AskUserResponse> {
    return new Promise((resolve) => {
      this.pendingAsks.set(req.id, { chatId: req.chatId, resolve });
      this.callbacks.onAskUser(req);
    });
  }

  cancel(chatId: string): void {
    this.queues.delete(chatId);
    this.callbacks.onQueueUpdate?.(chatId, []);
    const activeGoal = this.goals.get(chatId);
    if (activeGoal && activeGoal.status === "active") {
      const paused: GoalState = { ...activeGoal, status: "paused", updatedAt: Date.now() };
      this.goals.set(chatId, paused);
      this.callbacks.onGoalUpdate?.(chatId, paused);
    }
    if (this.startingChats.has(chatId) && !this.activeControllers.has(chatId)) {
      this.canceledBeforeStart.add(chatId);
    }
    this.subagents.cancelByParentChat(chatId);
    for (const [reqId, pending] of Array.from(this.pendingApprovals.entries())) {
      if (pending.chatId === chatId) {
        this.pendingApprovals.delete(reqId);
        pending.resolve("deny");
      }
    }
    for (const [reqId, pending] of Array.from(this.pendingAsks.entries())) {
      if (pending.chatId === chatId) {
        this.pendingAsks.delete(reqId);
        pending.resolve({ chosen: [], skipped: true });
      }
    }
    const ctrl = this.activeControllers.get(chatId);
    if (ctrl) {
      ctrl.abort();
      this.activeControllers.delete(chatId);
    } else {
      this.callbacks.onStreamUpdate({
        chatId,
        messageId: "",
        content: "",
        reasoning: "",
        toolCalls: [],
        activeToolName: null,
        awaitingApprovalId: null,
        status: "done",
        errorText: "Cancelled",
      });
    }
  }

  cancelAll(): void {
    for (const chatId of Array.from(this.activeControllers.keys())) {
      this.cancel(chatId);
    }
    this.queues.clear();
  }

  async send(input: {
    chatId: string;
    text: string;
    attachments: Attachment[];
    incognito?: boolean;
    harnessMode?: HarnessMode;
    folderId?: string | null;
  }): Promise<void> {
    const incognito = Boolean(input.incognito);
    const store = this.storeFor(incognito);
    this.startingChats.add(input.chatId);
    this.canceledBeforeStart.delete(input.chatId);
    if (!incognito) {
      this.settings.recordUserRequest();
    }

    if (this.activeControllers.has(input.chatId)) {
      const q = this.queues.get(input.chatId) ?? [];
      q.push({
        id: `q_${crypto.randomUUID().slice(0, 8)}`,
        text: input.text,
        attachments: input.attachments,
        harnessMode: input.harnessMode,
      });
      this.queues.set(input.chatId, q);
      this.callbacks.onQueueUpdate?.(
        input.chatId,
        q.map((item) => ({ id: item.id, text: item.text })),
      );
      return;
    }

    const patch: Partial<import("../../shared/types/entities").ChatEntity> = {};
    if (input.harnessMode) patch.harnessMode = input.harnessMode;
    if (!incognito && input.folderId !== undefined) {
      const existingChat = store.getChat(input.chatId);
      if (existingChat && existingChat.folderId !== input.folderId && input.folderId !== null) {
        patch.folderId = input.folderId;
      }
    }
    if (Object.keys(patch).length > 0) {
      store.updateChat(input.chatId, patch);
    }

    let expanded = expandSlashPrompt(input.text);
    // Auto-invoke installed skill when user types /<skill-name> or $<skill-name>
    const skillMatch = input.text.trim().match(/^[/\$]([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/);
    if (skillMatch && expanded === input.text) {
      const matchedSkill = this.skills.find(skillMatch[1]);
      if (matchedSkill && matchedSkill.enabled) {
        const rest = (skillMatch[2] ?? "").trim();
        expanded =
          `<active_skill name="${matchedSkill.name}" dir="${matchedSkill.path}">\n` +
          `${matchedSkill.body}\n` +
          `</active_skill>\n\n` +
          `Follow the active skill "${matchedSkill.name}" instructions above strictly.\n` +
          (rest ? `User request: ${rest}` : `Apply skill "${matchedSkill.name}" to the current workspace/task.`);
      }
    }
    const chat = store.getChat(input.chatId);
    if (chat && chat.titleSource === "FIRST_MESSAGE" && chat.title === "New Conversation") {
      const autoTitle = input.text.trim().replace(/\s+/g, " ").slice(0, 60) || "Attachment";
      store.updateChat(input.chatId, { title: autoTitle });
    }

    store.appendMessage({
      chatId: input.chatId,
      role: "USER",
      content: expanded,
      reasoning: null,
      status: "COMPLETE",
      errorText: null,
      modelId: null,
      toolCallsJson: null,
      toolCallId: null,
      attachmentsJson: input.attachments.length > 0 ? JSON.stringify(input.attachments) : null,
      finishedAt: Date.now(),
      promptTokens: null,
      completionTokens: null,
      cachedTokens: null,
      contextNote: null,
      reasoningTraceJson: null,
      costUsd: null,
    });
    this.callbacks.onChatChanged(input.chatId);

    void this.runReplyLoop(input.chatId, incognito);
  }

  async runMultiModelOrchestration(req: MultiModelRunRequest): Promise<void> {
    const incognito = Boolean(req.incognito);
    const store = this.storeFor(incognito);
    const chatId = req.chatId;
    this.startingChats.add(chatId);
    this.canceledBeforeStart.delete(chatId);
    if (!incognito) {
      this.settings.recordUserRequest();
    }

    if (this.activeControllers.has(chatId)) {
      this.cancel(chatId);
    }

    const curSettings = this.settings.get();
    const fallbackSel = this.resolveModel(chatId, curSettings, incognito) ?? this.resolveDefaultModel(curSettings);
    const effectiveTargets = this.resolveOrchestratorTargets(req.targets, curSettings, fallbackSel);
    if (effectiveTargets.length === 0 || !fallbackSel) {
      this.startingChats.delete(chatId);
      store.appendMessage({
        chatId,
        role: "ASSISTANT",
        content: "",
        reasoning: null,
        status: "ERROR",
        errorText: "Orchestrator: нет настроенных моделей. Добавьте API-ключ или включите God Mode.",
        modelId: null,
        toolCallsJson: null,
        toolCallId: null,
        attachmentsJson: null,
        finishedAt: Date.now(),
        promptTokens: null,
        completionTokens: null,
        cachedTokens: null,
        contextNote: null,
        reasoningTraceJson: null,
        costUsd: null,
      });
      this.callbacks.onChatChanged(chatId);
      return;
    }

    const patch: Partial<import("../../shared/types/entities").ChatEntity> = {};
    if (req.harnessMode) patch.harnessMode = req.harnessMode;
    if (!incognito && req.folderId) patch.folderId = req.folderId;
    const existingChat = store.getChat(chatId);
    if (existingChat && existingChat.titleSource === "FIRST_MESSAGE" && existingChat.title === "New Conversation") {
      patch.title = `[Orch] ${req.prompt.trim().replace(/\s+/g, " ").slice(0, 52)}`;
    }
    if (Object.keys(patch).length > 0) {
      store.updateChat(chatId, patch);
    }

    const strategyLabel =
      req.strategy === "council_synthesis"
        ? "Council Synthesis"
        : req.strategy === "coder_critic"
          ? "Coder + Critic"
          : "Parallel Swarm";

    store.appendMessage({
      chatId,
      role: "USER",
      content: req.prompt,
      reasoning: null,
      status: "COMPLETE",
      errorText: null,
      modelId: null,
      toolCallsJson: null,
      toolCallId: null,
      attachmentsJson: null,
      finishedAt: Date.now(),
      promptTokens: null,
      completionTokens: null,
      cachedTokens: null,
      contextNote: `orchestrator:${req.strategy}:${effectiveTargets.length}`,
      reasoningTraceJson: null,
      costUsd: null,
    });
    this.callbacks.onChatChanged(chatId);

    const controller = new AbortController();
    this.activeControllers.set(chatId, controller);
    this.startingChats.delete(chatId);
    if (this.canceledBeforeStart.delete(chatId)) {
      controller.abort();
      this.activeControllers.delete(chatId);
      this.callbacks.onStreamUpdate({
        chatId,
        messageId: "",
        content: "",
        reasoning: "",
        toolCalls: [],
        activeToolName: null,
        awaitingApprovalId: null,
        status: "done",
        errorText: "Cancelled",
      });
      return;
    }

    const modelSummaryTag = `orchestrator:${req.strategy} · ${effectiveTargets.map((t) => t.modelId).join(" + ")}`;
    const assistantMsg = store.appendMessage({
      chatId,
      role: "ASSISTANT",
      content: "",
      reasoning: null,
      status: "STREAMING",
      errorText: null,
      modelId: modelSummaryTag,
      toolCallsJson: null,
      toolCallId: null,
      attachmentsJson: null,
      finishedAt: null,
      promptTokens: null,
      completionTokens: null,
      cachedTokens: null,
      contextNote: JSON.stringify({
        orchestrator: req.strategy,
        models: effectiveTargets.map((t) => ({ providerId: t.providerId, modelId: t.modelId, role: t.role })),
      }),
      reasoningTraceJson: null,
      costUsd: null,
    });
    this.callbacks.onChatChanged(chatId);

    const baseWorkspace = this.resolveWorkspaceForChat(chatId, incognito);
    let progressReasoning = `Orchestrator [${strategyLabel}] launched ${effectiveTargets.length} models:\n${effectiveTargets
      .map((t, i) => `  ${i + 1}. [${t.role.toUpperCase()}] ${t.modelId}`)
      .join("\n")}\n`;

    const emitOrch = (
      status: StreamDraftUpdate["status"],
      contentText: string,
      activeToolName: string | null = null,
      errorText?: string,
    ) => {
      this.callbacks.onStreamUpdate({
        chatId,
        messageId: assistantMsg.id,
        content: contentText,
        reasoning: progressReasoning,
        toolCalls: [],
        activeToolName,
        awaitingApprovalId: null,
        status,
        errorText,
      });
    };

    const mapToSubagentRole = (r: OrchestratorModelTarget["role"]): SubagentRole => {
      if (r === "reviewer") return "reviewer";
      if (r === "researcher") return "researcher";
      if (r === "architect") return "designer";
      return "coder";
    };

    const roleDirective = (role: OrchestratorModelTarget["role"]): string => {
      switch (role) {
        case "architect":
          return "Focus on system architecture, invariants, edge cases, file boundaries, and optimal design.";
        case "coder":
          return "Focus on concrete, complete, compile-ready implementation and file verification.";
        case "reviewer":
          return "Act as a strict senior code reviewer: find bugs, race conditions, security gaps, and missing cleanup.";
        case "researcher":
          return "Focus on deep codebase investigation, exact API facts, dependencies, and performance evidence.";
        default:
          return "Produce a clear, structured, actionable solution.";
      }
    };

    try {
      emitOrch("running_tools", "", `Orchestrator: ${strategyLabel} (${effectiveTargets.length} models)`);

      let runs: SubagentRun[] = [];
      if (req.strategy === "coder_critic" && effectiveTargets.length >= 2) {
        const coderTarget = effectiveTargets[0];
        const criticTargets = effectiveTargets.slice(1);
        progressReasoning += `\nPhase 1/2: Primary Coder (${coderTarget.modelId}) implementing...\n`;
        emitOrch("running_tools", "", `Coder: ${coderTarget.modelId}`);
        const coderRun = await this.subagents.runSingle(
          {
            parentChatId: chatId,
            parentMessageId: assistantMsg.id,
            agentId: "special_tinker",
            role: "coder",
            task: `${roleDirective(coderTarget.role)}\n\nUser Task:\n${req.prompt}`,
            useWorktree: false,
            modelOverride: `${coderTarget.providerId}::${coderTarget.modelId}`,
            baseWorkspace,
            fallbackSelection: fallbackSel,
          },
          controller.signal,
        );
        runs.push(coderRun);

        if (!controller.signal.aborted) {
          progressReasoning += `Phase 2/2: Critic review by ${criticTargets.map((c) => c.modelId).join(", ")}...\n`;
          emitOrch("running_tools", "", `Critic: ${criticTargets[0].modelId}`);
          const criticRuns = await this.subagents.runParallel(
            criticTargets.map((ct) => ({
              parentChatId: chatId,
              parentMessageId: assistantMsg.id,
              agentId: "special_oracle",
              role: "reviewer" as SubagentRole,
              task:
                `${roleDirective("reviewer")}\n\nOriginal User Task:\n${req.prompt}\n\n` +
                `Primary Coder (${coderTarget.modelId}) Result:\n${coderRun.summary.slice(0, 6000)}\n\n` +
                "Audit the solution thoroughly and provide concrete fixes or improvements.",
              useWorktree: false,
              modelOverride: `${ct.providerId}::${ct.modelId}`,
              baseWorkspace,
              fallbackSelection: fallbackSel,
            })),
            controller.signal,
          );
          runs = [coderRun, ...criticRuns];
        }
      } else {
        runs = await this.subagents.runParallel(
          effectiveTargets.map((t, idx) => ({
            parentChatId: chatId,
            parentMessageId: assistantMsg.id,
            agentId: idx === 0 ? "special_tinker" : idx === 1 ? "special_oracle" : "special_rubick",
            role: mapToSubagentRole(t.role),
            task:
              `You are participant #${idx + 1} (Role: ${t.role.toUpperCase()}) in a Multi-Model ${strategyLabel}.\n` +
              `${roleDirective(t.role)}\n\nUser Task:\n${req.prompt}`,
            useWorktree: false,
            modelOverride: `${t.providerId}::${t.modelId}`,
            baseWorkspace,
            fallbackSelection: fallbackSel,
          })),
          controller.signal,
        );
      }

      if (controller.signal.aborted) {
        const partial = runs
          .map((r) => `### ${r.modelId ?? r.agentName} (${r.status})\n${r.summary}`)
          .join("\n\n");
        store.updateMessage(assistantMsg.id, {
          content: partial || "(Оркестрация отменена пользователем)",
          reasoning: progressReasoning,
          status: "CANCELLED",
          errorText: "Cancelled",
          finishedAt: Date.now(),
        });
        emitOrch("done", partial, null, "Cancelled");
        this.callbacks.onChatChanged(chatId);
        return;
      }

      progressReasoning +=
        `\nCompleted ${runs.length} parallel workers:\n` +
        runs.map((r) => `  - ${r.modelId ?? r.agentName}: ${r.status} (${r.toolSteps ?? 0} tool steps)`).join("\n") +
        `\n\nSynthesizing final answer with ${fallbackSel.modelId}...\n`;
      emitOrch("streaming", "", `Synthesizing (${fallbackSel.modelId})`);

      const workerDigest = runs
        .map(
          (r, i) =>
            `=== MODEL #${i + 1}: ${r.modelId ?? r.agentName} (role=${r.role ?? "coder"}, status=${r.status}, tools=${r.toolSteps ?? 0}) ===\n` +
            `${r.summary.slice(0, 6500)}`,
        )
        .join("\n\n");

      const leadTarget = effectiveTargets.find((t) => t.role === "synthesizer");
      const leadProvider = leadTarget
        ? curSettings.providers.find((p) => p.id === leadTarget.providerId) ?? fallbackSel.provider
        : fallbackSel.provider;
      const leadModelId = leadTarget?.modelId ?? fallbackSel.modelId;

      const synthTurns: ChatTurn[] = [
        {
          role: "system",
          content:
            `You are the Lead Synthesizer of InvokerKX3 Multi-Model Orchestrator (${strategyLabel}). ` +
            "You received independent results from multiple AI models below. " +
            "Synthesize ONE authoritative, complete, high-signal final answer in the same language as the user's request. " +
            "Resolve disagreements explicitly, keep verified code/paths/commands intact, and conclude with a compact 1-line summary of what each model contributed.",
        },
        {
          role: "user",
          content: `Original Request:\n${req.prompt}\n\nModel Outputs:\n${workerDigest}`,
        },
      ];

      let content = "";
      let usage: TokenUsage | null = null;
      let lastEmit = 0;

      try {
        for await (const ev of this.completions.stream(
          leadProvider,
          {
            model: leadModelId,
            turns: synthTurns,
            tools: [],
            reasoningEffort: fallbackSel.reasoningEffort,
          },
          controller.signal,
        )) {
          if (ev.type === "content") {
            content += ev.text;
            const now = Date.now();
            if (lastEmit === 0 || now - lastEmit >= 16) {
              lastEmit = now;
              emitOrch("streaming", content, null);
            }
          } else if (ev.type === "reasoning") {
            progressReasoning += ev.text;
          } else if (ev.type === "usage") {
            usage = ev.usage;
          }
        }
      } catch (synthErr) {
        if (!controller.signal.aborted) {
          progressReasoning += `\nSynthesizer fallback (${synthErr instanceof Error ? synthErr.message : String(synthErr)})\n`;
        }
      }

      if (!content.trim()) {
        content =
          `## Multi-Model ${strategyLabel} Results\n\n` +
          runs
            .map((r, i) => `### ${i + 1}. ${r.modelId ?? r.agentName} (${r.role ?? "coder"} · ${r.status})\n${r.summary}`)
            .join("\n\n");
      }

      store.updateMessage(assistantMsg.id, {
        content,
        reasoning: progressReasoning,
        status: controller.signal.aborted ? "CANCELLED" : "COMPLETE",
        errorText: controller.signal.aborted ? "Cancelled" : null,
        finishedAt: Date.now(),
        promptTokens: usage?.promptTokens ?? null,
        completionTokens: usage?.completionTokens ?? null,
        cachedTokens: usage?.cachedTokens ?? null,
        costUsd: usage?.costUsd ?? null,
      });
      emitOrch("done", content, null, controller.signal.aborted ? "Cancelled" : undefined);
      this.callbacks.onChatChanged(chatId);
    } finally {
      this.activeControllers.delete(chatId);
    }
  }

  private resolveOrchestratorTargets(
    requested: OrchestratorModelTarget[],
    curSettings: AppSettings,
    fallbackSel: { provider: ProviderProfile; modelId: string } | null,
  ): OrchestratorModelTarget[] {
    const valid = requested.filter((t) => curSettings.providers.some((p) => p.id === t.providerId) && t.modelId.trim().length > 0);
    if (valid.length > 0) return valid.slice(0, 5);
    const auto: OrchestratorModelTarget[] = [];
    const seen = new Set<string>();
    const pushTarget = (providerId: string, modelId: string, role: OrchestratorModelTarget["role"]) => {
      const k = `${providerId}::${modelId}`;
      if (seen.has(k) || auto.length >= 3) return;
      seen.add(k);
      auto.push({ providerId, modelId, role });
    };
    if (fallbackSel) {
      pushTarget(fallbackSel.provider.id, fallbackSel.modelId, "coder");
    }
    for (const fav of curSettings.favoriteModels ?? []) {
      if (curSettings.providers.some((p) => p.id === fav.providerId)) {
        pushTarget(fav.providerId, fav.modelId, auto.length === 1 ? "architect" : "reviewer");
      }
    }
    for (const p of curSettings.providers) {
      if (auto.length >= 3) break;
      if (!p.apiKey.trim() && !p.chatGptAuth?.accessToken && p.id !== "kx3ag-cloud-gateway" && p.format !== "LOCAL_GGUF") continue;
      const rem = curSettings.rememberedModels[p.id]?.modelId;
      if (rem) {
        pushTarget(p.id, rem, auto.length === 1 ? "architect" : "reviewer");
      }
    }
    if (auto.length === 1 && fallbackSel) {
      auto.push({ providerId: fallbackSel.provider.id, modelId: fallbackSel.modelId, role: "reviewer" });
    }
    return auto;
  }

  async editAndResend(chatId: string, messageId: string, newText: string, incognito = false): Promise<void> {
    this.cancel(chatId);
    const store = this.storeFor(incognito);
    const msgs = store.getActiveBranch(chatId);
    const target = msgs.find((m) => m.id === messageId);
    if (!target) return;
    // Branch cleanly from the edited message's parent so previous versions remain preserved in SQLite!
    store.appendMessage({
      chatId,
      role: "USER",
      content: expandSlashPrompt(newText),
      reasoning: null,
      status: "COMPLETE",
      errorText: null,
      modelId: null,
      toolCallsJson: null,
      toolCallId: null,
      attachmentsJson: target.attachmentsJson,
      finishedAt: Date.now(),
      promptTokens: null,
      completionTokens: null,
      cachedTokens: null,
      contextNote: null,
      reasoningTraceJson: null,
      parentId: target.parentId,
      costUsd: null,
    });
    this.callbacks.onChatChanged(chatId);
    void this.runReplyLoop(chatId, incognito);
  }

  async regenerate(chatId: string, assistantMessageId: string, incognito = false): Promise<void> {
    this.cancel(chatId);
    const store = this.storeFor(incognito);
    const msgs = store.getActiveBranch(chatId);
    const idx = msgs.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;
    const prevUser = [...msgs.slice(0, idx)].reverse().find((m) => m.role === "USER");
    if (!prevUser) return;
    store.updateChat(chatId, { leafId: prevUser.id });
    this.callbacks.onChatChanged(chatId);
    void this.runReplyLoop(chatId, incognito);
  }

  async compact(chatId: string, incognito = false): Promise<{ ok: boolean; error?: string }> {
    const store = this.storeFor(incognito);
    const curSettings = this.settings.get();
    const resolved = this.resolveModel(chatId, curSettings, incognito);
    if (!resolved) return { ok: false, error: "No model configured" };

    const history = this.effectiveHistory(store.getActiveBranch(chatId));
    if (!history.some((m) => m.role === "USER" || m.role === "ASSISTANT")) {
      return { ok: false, error: "Nothing to compact yet" };
    }

    const turns = [...this.messagesToTurns(history), { role: "user" as const, content: COMPACTION_INSTRUCTION }];
    let summary = "";
    let usage: TokenUsage | null = null;

    try {
      for await (const ev of this.completions.stream(resolved.provider, {
        model: resolved.modelId,
        turns,
        tools: [],
        reasoningEffort: null,
      })) {
        if (ev.type === "content") summary += ev.text;
        else if (ev.type === "usage") usage = ev.usage;
      }
      if (!summary.trim()) return { ok: false, error: "Empty compaction summary" };
      store.appendMessage({
        chatId,
        role: "COMPACTION",
        content: summary.trim(),
        reasoning: null,
        status: "COMPLETE",
        errorText: null,
        modelId: resolved.modelId,
        toolCallsJson: null,
        toolCallId: null,
        attachmentsJson: null,
        finishedAt: Date.now(),
        promptTokens: usage?.promptTokens ?? null,
        completionTokens: usage?.completionTokens ?? null,
        cachedTokens: usage?.cachedTokens ?? null,
        contextNote: null,
        reasoningTraceJson: null,
        costUsd: usage?.costUsd ?? null,
      });
      this.callbacks.onChatChanged(chatId);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async runSubagent(input: {
    parentChatId: string;
    agentId: string;
    role?: import("../../shared/types/harness").SubagentRole;
    task: string;
    useWorktree: boolean;
    modelOverride?: string | null;
  }): Promise<string> {
    const curSettings = this.settings.get();
    const resolved = this.resolveModel(input.parentChatId, curSettings, false);
    if (!resolved) return "Subagent failed: no model configured.";
    const baseWorkspace = this.resolveWorkspaceForChat(input.parentChatId, false);
    const parentSignal = this.activeControllers.get(input.parentChatId)?.signal;

    const run = await this.subagents.runSingle(
      {
        parentChatId: input.parentChatId,
        agentId: input.agentId,
        role: input.role ?? "coder",
        task: input.task,
        useWorktree: input.useWorktree,
        modelOverride: input.modelOverride,
        baseWorkspace,
        fallbackSelection: resolved,
      },
      parentSignal,
    );
    const diffTag = run.worktreePath ? ` @ ${run.worktreePath} (+${run.addedLines ?? 0}/-${run.removedLines ?? 0})` : "";
    return `[Subagent ${run.agentName} (${run.role ?? "coder"} · ${run.modelId ?? "default"})${diffTag} — ${run.status}, ${run.toolSteps ?? 0} tool step(s)]\n${run.summary}`;
  }

  async runParallelSubagents(input: {
    parentChatId: string;
    tasks: Array<{
      agentId?: string;
      role?: import("../../shared/types/harness").SubagentRole;
      task: string;
      useWorktree?: boolean;
      modelOverride?: string | null;
    }>;
  }): Promise<string> {
    const curSettings = this.settings.get();
    const resolved = this.resolveModel(input.parentChatId, curSettings, false);
    if (!resolved) return "Parallel subagents failed: no model configured.";
    const baseWorkspace = this.resolveWorkspaceForChat(input.parentChatId, false);
    const parentSignal = this.activeControllers.get(input.parentChatId)?.signal;

    const runs = await this.subagents.runParallel(
      input.tasks.map((t) => ({
        parentChatId: input.parentChatId,
        agentId: t.agentId ?? "special_tinker",
        role: t.role ?? "coder",
        task: t.task,
        useWorktree: Boolean(t.useWorktree),
        modelOverride: t.modelOverride ?? null,
        baseWorkspace,
        fallbackSelection: resolved,
      })),
      parentSignal,
    );

    return runs
      .map((r, i) => {
        const diffTag = r.worktreePath ? ` @ ${r.worktreePath} (+${r.addedLines ?? 0}/-${r.removedLines ?? 0})` : "";
        return `### Subagent ${i + 1}: ${r.agentName} (${r.role ?? "coder"} · ${r.modelId ?? "default"}${diffTag}) [${r.status}]\n${r.summary}`;
      })
      .join("\n\n");
  }

  private async runAdvisorDiffReview(
    curSettings: AppSettings,
    workspaceDir: string,
    signal: AbortSignal,
  ): Promise<string | null> {
    const adv = curSettings.agents.advisorModel;
    if (!adv || !adv.providerId || !adv.modelId) return null;
    const provider = curSettings.providers.find((p) => p.id === adv.providerId);
    if (!provider) return null;
    const diffRes = await runGit(workspaceDir, ["diff", "--stat", "-p"], 8_000);
    if (!diffRes.ok || !diffRes.stdout.trim()) return null;
    const diffSnippet = diffRes.stdout.slice(0, 14_000);
    let review = "";
    try {
      for await (const ev of this.completions.stream(
        provider,
        {
          model: adv.modelId,
          turns: [
            {
              role: "system",
              content:
                "You are a concise senior Advisor code reviewer. Inspect the git diff below for bugs, race conditions, broken types, or missing cleanup. " +
                "If everything looks solid, reply exactly: LGTM. Otherwise list concrete issues with file:line in at most 6 bullets.",
            },
            { role: "user", content: `Git diff for ${workspaceDir}:\n\`\`\`diff\n${diffSnippet}\n\`\`\`` },
          ],
          tools: [],
          reasoningEffort: adv.reasoningEffort,
        },
        signal,
      )) {
        if (ev.type === "content") review += ev.text;
      }
      return review.trim() || null;
    } catch {
      return null;
    }
  }

  private async getCachedGitBranch(workspaceDir: string, signal?: AbortSignal): Promise<string | null> {
    if (signal?.aborted) return null;
    const now = Date.now();
    const cached = this.gitBranchCache.get(workspaceDir);
    if (cached && now - cached.at < 5_000) {
      return cached.branch;
    }
    const branchPromise = getGitBranch(workspaceDir);
    if (!signal) {
      const branch = await branchPromise;
      this.gitBranchCache.set(workspaceDir, { branch, at: now });
      return branch;
    }
    const branch = await new Promise<string | null>((resolve) => {
      const onAbort = () => resolve(null);
      signal.addEventListener("abort", onAbort, { once: true });
      branchPromise.then(
        (b) => {
          signal.removeEventListener("abort", onAbort);
          this.gitBranchCache.set(workspaceDir, { branch: b, at: Date.now() });
          resolve(b);
        },
        () => {
          signal.removeEventListener("abort", onAbort);
          resolve(null);
        },
      );
    });
    return branch;
  }

  private resolveWorkspaceForChat(chatId: string, incognito: boolean): string {
    const store = this.storeFor(incognito);
    const chat = store.getChat(chatId);
    if (chat?.folderId) {
      const folder = store.getFolder(chat.folderId);
      if (folder?.worktreePath) {
        if (!fs.existsSync(folder.worktreePath)) {
          try { fs.mkdirSync(folder.worktreePath, { recursive: true }); } catch { /* ignore */ }
        }
        if (fs.existsSync(folder.worktreePath)) return folder.worktreePath;
      }
      if (folder?.workspacePath) {
        if (!fs.existsSync(folder.workspacePath)) {
          try { fs.mkdirSync(folder.workspacePath, { recursive: true }); } catch { /* ignore */ }
        }
        if (fs.existsSync(folder.workspacePath)) return folder.workspacePath;
      }
    }
    return this.defaultWorkspaceDir;
  }

  private readWorkspaceRules(workspaceDir: string): string | null {
    const now = Date.now();
    const cached = this.workspaceRulesCache.get(workspaceDir);
    if (cached && now - cached.at < 5_000) {
      return cached.content;
    }
    let content: string | null = null;
    for (const name of ["AGENTS.md", "CLAUDE.md", path.join(".kx3", "rules.md")]) {
      const full = path.join(workspaceDir, name);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        try {
          content = fs.readFileSync(full, "utf8");
          break;
        } catch {
          // ignore
        }
      }
    }
    this.workspaceRulesCache.set(workspaceDir, { content, at: now });
    return content;
  }

  private resolveModel(
    chatId: string,
    curSettings: AppSettings,
    incognito: boolean,
  ): { provider: ProviderProfile; modelId: string; reasoningEffort: string | null } | null {
    const chat = this.storeFor(incognito).getChat(chatId);
    const sel =
      chat?.providerId && chat?.modelId
        ? { providerId: chat.providerId, modelId: chat.modelId, reasoningEffort: chat.reasoningEffort }
        : curSettings.activeSelection;
    if (!sel) return null;
    const provider = curSettings.providers.find((p) => p.id === sel.providerId);
    if (!provider) return null;
    return { provider, modelId: sel.modelId, reasoningEffort: sel.reasoningEffort };
  }

  private effectiveHistory(msgs: MessageEntity[]): MessageEntity[] {
    let lastCompactionIdx = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === "COMPACTION") {
        lastCompactionIdx = i;
        break;
      }
    }
    if (lastCompactionIdx < 0) return msgs;
    const c = msgs[lastCompactionIdx];
    const wrapped: MessageEntity = {
      ...c,
      role: "USER",
      content:
        `The conversation so far was compacted to save context. Summary of everything before this point:\n\n${c.content.trim()}\n\n` +
        "Call read_chat with offset if you need exact earlier wording.",
    };
    return [wrapped, ...msgs.slice(lastCompactionIdx + 1)];
  }

  private messagesToTurns(history: MessageEntity[]): ChatTurn[] {
    const turns: ChatTurn[] = [];
    for (const m of history) {
      if (m.role === "SYSTEM") continue;
      if (m.role === "TOOL") {
        turns.push({ role: "tool", content: m.content, toolCallId: m.toolCallId });
        continue;
      }
      let attachments: Attachment[] = [];
      if (m.attachmentsJson) {
        try {
          attachments = JSON.parse(m.attachmentsJson) as Attachment[];
        } catch {
          attachments = [];
        }
      }
      const imageUrls = attachments.filter((a) => a.previewDataUrl).map((a) => a.previewDataUrl!);
      const extractedBlocks = attachments
        .filter((a) => a.extractedText)
        .map((a) => `\n\n<attachment name="${a.name}">\n${a.extractedText}\n</attachment>`)
        .join("");

      let toolCalls: ToolCall[] | undefined;
      if (m.toolCallsJson) {
        try {
          toolCalls = JSON.parse(m.toolCallsJson) as ToolCall[];
        } catch {
          toolCalls = undefined;
        }
      }
      let reasoningBlocks: ReasoningBlock[] | undefined;
      if (m.reasoningTraceJson) {
        try {
          reasoningBlocks = JSON.parse(m.reasoningTraceJson) as ReasoningBlock[];
        } catch {
          reasoningBlocks = undefined;
        }
      }

      turns.push({
        role: m.role === "ASSISTANT" ? "assistant" : "user",
        content: m.content + extractedBlocks,
        imageUrls: imageUrls.length > 0 ? imageUrls : undefined,
        toolCalls,
        reasoning: m.reasoning,
        reasoningBlocks,
      });
    }
    return turns;
  }

  private async runReplyLoop(chatId: string, incognito: boolean): Promise<void> {
    this.startingChats.delete(chatId);
    if (this.canceledBeforeStart.delete(chatId)) {
      this.callbacks.onStreamUpdate({
        chatId,
        messageId: "",
        content: "",
        reasoning: "",
        toolCalls: [],
        activeToolName: null,
        awaitingApprovalId: null,
        status: "done",
        errorText: "Cancelled",
      });
      return;
    }
    const controller = new AbortController();
    this.activeControllers.set(chatId, controller);
    const store = this.storeFor(incognito);

    try {
      const curSettings = this.settings.get();
      let resolved = this.resolveModel(chatId, curSettings, incognito);
      if (!resolved) {
        store.appendMessage({
          chatId,
          role: "ASSISTANT",
          content: "",
          reasoning: null,
          status: "ERROR",
          errorText: "No model configured. Add an API key in Settings → Models or connect Cloudflare God Mode in Settings → Network.",
          modelId: null,
          toolCallsJson: null,
          toolCallId: null,
          attachmentsJson: null,
          finishedAt: Date.now(),
          promptTokens: null,
          completionTokens: null,
          cachedTokens: null,
          contextNote: null,
          reasoningTraceJson: null,
          costUsd: null,
        });
        this.callbacks.onChatChanged(chatId);
        return;
      }

      let usedHybridFallback = false;
      let advisorChecked = false;
      let autoCompactedThisTurn = false;
      const recentErrorSigs: string[] = [];
      const executedToolNames: string[] = [];
      let stuckRecoveryNote: string | null = null;
      const MAX_TOOL_ROUNDS = 28;
      const initialHistory = this.effectiveHistory(store.getActiveBranch(chatId));
      const latestUserPrompt = [...initialHistory].reverse().find((m) => m.role === "USER")?.content ?? "";
      const fewShotHints =
        this.learning && latestUserPrompt
          ? await this.learning.retrieveFewShotHints(latestUserPrompt, 2).catch(() => [])
          : [];
      let turnSkills = this.skills.list();

      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        if (controller.signal.aborted) {
          if (round === 0) {
            store.appendMessage({
              chatId,
              role: "ASSISTANT",
              content: "",
              reasoning: null,
              status: "CANCELLED",
              errorText: "Cancelled",
              modelId: resolved.modelId,
              toolCallsJson: null,
              toolCallId: null,
              attachmentsJson: null,
              finishedAt: Date.now(),
              promptTokens: null,
              completionTokens: null,
              cachedTokens: null,
              contextNote: null,
              reasoningTraceJson: null,
              costUsd: null,
            });
            this.callbacks.onStreamUpdate({
              chatId,
              messageId: "",
              content: "",
              reasoning: "",
              toolCalls: [],
              activeToolName: null,
              awaitingApprovalId: null,
              status: "done",
              errorText: "Cancelled",
            });
            this.callbacks.onChatChanged(chatId);
          }
          break;
        }
        const freshSettings = this.settings.get();
        const chat = store.getChat(chatId);
        const agent =
          freshSettings.agents.agents.find((a) => a.id === chat?.agentId) ??
          freshSettings.agents.agents.find((a) => a.id === freshSettings.agents.activeAgentId) ??
          freshSettings.agents.agents[0];
        const workspaceDir = this.resolveWorkspaceForChat(chatId, incognito);
        const gitBranch = await this.getCachedGitBranch(workspaceDir, controller.signal);
        if (controller.signal.aborted) {
          store.appendMessage({
            chatId,
            role: "ASSISTANT",
            content: "",
            reasoning: null,
            status: "CANCELLED",
            errorText: "Cancelled",
            modelId: resolved.modelId,
            toolCallsJson: null,
            toolCallId: null,
            attachmentsJson: null,
            finishedAt: Date.now(),
            promptTokens: null,
            completionTokens: null,
            cachedTokens: null,
            contextNote: null,
            reasoningTraceJson: null,
            costUsd: null,
          });
          this.callbacks.onStreamUpdate({
            chatId,
            messageId: "",
            content: "",
            reasoning: "",
            toolCalls: [],
            activeToolName: null,
            awaitingApprovalId: null,
            status: "done",
            errorText: "Cancelled",
          });
          this.callbacks.onChatChanged(chatId);
          break;
        }
        const harnessMode: HarnessMode = chat?.harnessMode ?? "chat";
        const level = evaluateProfile(freshSettings.profile.totalRequests, freshSettings.profile.totalXp).level;

        const runtimeNotes: string[] = [];
        if (fewShotHints.length > 0 && round === 0) {
          runtimeNotes.push("DISTILLED PAST LESSONS (RELEVANT PATTERNS):\n" + fewShotHints.map((h) => `- ${h}`).join("\n"));
        }
        if (stuckRecoveryNote) {
          runtimeNotes.push(stuckRecoveryNote);
          stuckRecoveryNote = null;
        }

        const promptParts = renderSystemPromptParts({
          agent,
          profileLevel: level,
          osLabel: `${os.platform()} ${os.release()}`,
          deviceName: os.hostname(),
          locale: freshSettings.ui.locale,
          projectPath: workspaceDir,
          gitBranch,
          projectRulesMd: this.readWorkspaceRules(workspaceDir),
          harnessMode,
          instantMemories: this.memories.list(["INSTANT"]),
          skills: turnSkills,
          mcpPlugins: this.tools.listConnectedMcpSummary(),
          accessNotes: [
            `ACTIVE PROJECT DIRECTORY: ${workspaceDir}`,
            `File scope: ${freshSettings.tools.access.fileScope}`,
          ],
          runtimeContextNotes: runtimeNotes.length > 0 ? runtimeNotes : undefined,
          promptProfile: freshSettings.chat.promptProfile ?? "standard",
          cavemanIntensity: freshSettings.chat.cavemanIntensity ?? "off",
        });

        const history = this.effectiveHistory(store.getActiveBranch(chatId));
        const turns: ChatTurn[] = [
          { role: "system", content: promptParts.stablePrefix, cacheBreakpoint: true },
          ...(promptParts.volatileTail ? [{ role: "system" as const, content: promptParts.volatileTail }] : []),
          ...this.messagesToTurns(history),
        ];
        const toolSpecs = this.tools.listAvailableSpecs(freshSettings, agent.toolPermissions, harnessMode);

        const assistantMsg = store.appendMessage({
          chatId,
          role: "ASSISTANT",
          content: "",
          reasoning: null,
          status: "STREAMING",
          errorText: null,
          modelId: resolved.modelId,
          toolCallsJson: null,
          toolCallId: null,
          attachmentsJson: null,
          finishedAt: null,
          promptTokens: null,
          completionTokens: null,
          cachedTokens: null,
          contextNote: null,
          reasoningTraceJson: null,
          costUsd: null,
        });
        this.callbacks.onChatChanged(chatId);

        let content = "";
        let reasoning = "";
        const reasoningBlocks: ReasoningBlock[] = [];
        const toolCallMap = new Map<number, ToolCall>();
        let usage: TokenUsage | null = null;
        let lastEmit = 0;

        let reasoningStartedAt: number | null = null;
        let reasoningDurationMs: number | null = null;
        let flushTimer: ReturnType<typeof setTimeout> | null = null;
        let pendingStatus: StreamDraftUpdate["status"] = "streaming";
        let pendingExtra: Partial<StreamDraftUpdate> | undefined;

        const dispatchDraft = (status: StreamDraftUpdate["status"], extra?: Partial<StreamDraftUpdate>) => {
          const now = Date.now();
          lastEmit = now;
          this.callbacks.onStreamUpdate({
            chatId,
            messageId: assistantMsg.id,
            content,
            reasoning,
            reasoningStartedAt,
            reasoningDurationMs: reasoningStartedAt ? (reasoningDurationMs ?? now - reasoningStartedAt) : null,
            toolCalls: Array.from(toolCallMap.values()),
            activeToolName: null,
            awaitingApprovalId: null,
            status,
            ...extra,
          });
        };

        const emitDraft = (status: StreamDraftUpdate["status"], extra?: Partial<StreamDraftUpdate>, force = false) => {
          if (force) {
            if (flushTimer) {
              clearTimeout(flushTimer);
              flushTimer = null;
            }
            dispatchDraft(status, extra);
            return;
          }
          const elapsed = Date.now() - lastEmit;
          // Emit very first token immediately (0ms delay), then coalesce at 8ms (~125 FPS) with trailing flush!
          if (lastEmit === 0 || elapsed >= 8) {
            if (flushTimer) {
              clearTimeout(flushTimer);
              flushTimer = null;
            }
            dispatchDraft(status, extra);
          } else {
            pendingStatus = status;
            pendingExtra = extra;
            if (!flushTimer) {
              flushTimer = setTimeout(() => {
                flushTimer = null;
                dispatchDraft(pendingStatus, pendingExtra);
              }, Math.max(2, 8 - elapsed));
            }
          }
        };

        try {
          for await (const ev of this.completions.stream(
            resolved.provider,
            {
              model: resolved.modelId,
              turns,
              tools: toolSpecs,
              reasoningEffort: resolved.reasoningEffort,
              explicitCaching: resolved.provider.format === "ANTHROPIC" || resolved.modelId.includes("claude"),
              sampling: freshSettings.chat.sampling,
            },
            controller.signal,
          )) {
            if (ev.type === "content") {
              if (reasoningStartedAt && reasoningDurationMs === null) {
                reasoningDurationMs = Date.now() - reasoningStartedAt;
              }
              content += ev.text;
              emitDraft("streaming");
            } else if (ev.type === "reasoning") {
              if (!reasoningStartedAt) reasoningStartedAt = Date.now();
              reasoning += ev.text;
              emitDraft("streaming");
            } else if (ev.type === "diagnostic") {
              reasoning += (reasoning ? "\n" : "") + `[${ev.text}]\n`;
              emitDraft("streaming");
            } else if (ev.type === "reasoning_block") {
              reasoningBlocks.push(ev.block);
            } else if (ev.type === "image") {
              content += `\n\n![Generated Image](${ev.dataUrl})\n`;
              emitDraft("streaming");
            } else if (ev.type === "tool_call_delta") {
              const cur = toolCallMap.get(ev.index) ?? {
                id: ev.id ?? `call_${crypto.randomUUID().slice(0, 8)}`,
                name: "",
                arguments: "",
                signature: null,
              };
              if (ev.id) cur.id = ev.id;
              if (ev.name) cur.name += ev.name;
              if (ev.arguments) cur.arguments += ev.arguments;
              if (ev.signature) cur.signature = ev.signature;
              toolCallMap.set(ev.index, cur);
              emitDraft("streaming");
            } else if (ev.type === "usage") {
              usage = ev.usage;
            }
          }
        } catch (err) {
          // Hybrid Auto-Fallback (EngineModeSwitcher)
          if (!usedHybridFallback && !content.trim() && !controller.signal.aborted) {
            const fb = resolveHybridFallback(this.settings.get(), resolved.provider.id);
            if (fb) {
              usedHybridFallback = true;
              resolved = { provider: fb.provider, modelId: fb.modelId, reasoningEffort: fb.reasoningEffort };
              store.deleteMessagesAfter(chatId, assistantMsg.parentId ?? "");
              continue;
            }
          }
          const errMsg = controller.signal.aborted ? "Cancelled" : err instanceof Error ? err.message : String(err);
          store.updateMessage(assistantMsg.id, {
            content,
            reasoning: reasoning || null,
            status: controller.signal.aborted ? "CANCELLED" : "ERROR",
            errorText: errMsg,
            finishedAt: Date.now(),
          });
          emitDraft(controller.signal.aborted ? "done" : "error", { errorText: errMsg }, true);
          this.callbacks.onChatChanged(chatId);
          return;
        }

        const toolCalls = Array.from(toolCallMap.values()).filter((c) => c.name.trim().length > 0);
        store.updateMessage(assistantMsg.id, {
          content,
          reasoning: reasoning || null,
          status: controller.signal.aborted ? "CANCELLED" : "COMPLETE",
          toolCallsJson: toolCalls.length > 0 ? JSON.stringify(toolCalls) : null,
          reasoningTraceJson: reasoningBlocks.length > 0 ? JSON.stringify(reasoningBlocks) : null,
          finishedAt: Date.now(),
          promptTokens: usage?.promptTokens ?? null,
          completionTokens: usage?.completionTokens ?? null,
          cachedTokens: usage?.cachedTokens ?? null,
          costUsd: usage?.costUsd ?? null,
        });
        this.callbacks.onChatChanged(chatId);

        // Context Budget Auto-Compact Guard when enabled and promptTokens exceeds configured threshold
        const compactLimit = freshSettings.chat.compactSuggestAt || 80_000;
        if (
          !controller.signal.aborted &&
          !autoCompactedThisTurn &&
          freshSettings.chat.autoCompact &&
          usage?.promptTokens &&
          usage.promptTokens >= compactLimit &&
          toolCalls.length === 0
        ) {
          autoCompactedThisTurn = true;
          void this.compact(chatId, incognito).catch(() => undefined);
        }

        if (toolCalls.length === 0 || controller.signal.aborted) {
          // Ultra Codex Advisor/Critic gate: run secondary diff review once before stopping
          if (
            !controller.signal.aborted &&
            harnessMode === "ultra_codex" &&
            !advisorChecked &&
            freshSettings.agents.advisorModel?.modelId &&
            round < MAX_TOOL_ROUNDS - 2
          ) {
            advisorChecked = true;
            const advReview = await this.runAdvisorDiffReview(freshSettings, workspaceDir, controller.signal);
            if (advReview && !/^LGTM\b/i.test(advReview)) {
              store.appendMessage({
                chatId,
                role: "USER",
                content: `[Advisor Review Feedback]\n${advReview}\n\nAddress any verified issues above, re-run verification, then summarize.`,
                reasoning: null,
                status: "COMPLETE",
                errorText: null,
                modelId: freshSettings.agents.advisorModel.modelId,
                toolCallsJson: null,
                toolCallId: null,
                attachmentsJson: null,
                finishedAt: Date.now(),
                promptTokens: null,
                completionTokens: null,
                cachedTokens: null,
                contextNote: "advisor_review",
                reasoningTraceJson: null,
                costUsd: null,
              });
              this.callbacks.onChatChanged(chatId);
              continue;
            }
          }
          if (!controller.signal.aborted && (freshSettings.tools.hooks?.length ?? 0) > 0) {
            void this.hooks.runEvent(freshSettings.tools.hooks, {
              event: "Stop",
              chatId,
              workspaceRoot: workspaceDir,
              output: content.slice(0, 1000),
            });
          }
          if (!controller.signal.aborted && !incognito && this.learning && latestUserPrompt && content.trim()) {
            const cls = classifyTaskPrompt(latestUserPrompt, { harnessMode });
            this.learning.recordTrajectory({
              chatId,
              taskCategory: cls.category,
              prompt: latestUserPrompt,
              modelId: resolved.modelId,
              providerId: resolved.provider.id,
              toolSequence: executedToolNames,
              outcome: executedToolNames.length > 0 ? "verified_pass" : "completed",
              userRating: 0,
              chosenResponse: content.trim(),
              lessonDistilled:
                executedToolNames.length >= 2
                  ? `Tools [${executedToolNames.slice(0, 8).join(" -> ")}] resolved ${cls.category}: ${content.trim().slice(0, 240)}`
                  : null,
            });
          }
          emitDraft("done", undefined, true);
          await this.evaluateActiveGoal(chatId, store, resolved, harnessMode, controller.signal);
          break;
        }

        let endedTurn = false;
        const permMode = freshSettings.tools.permissionMode ?? "default";
        const workspaceRules = loadWorkspacePermissionRules(workspaceDir);
        const combinedPermRules = [...workspaceRules, ...(freshSettings.tools.permissionRules ?? [])];
        for (const call of toolCalls) {
          if (controller.signal.aborted) break;
          let parsedCallArgs: Record<string, unknown> = {};
          try { parsedCallArgs = JSON.parse(call.arguments || "{}") as Record<string, unknown>; } catch { /* ignore */ }

          const ruleEval = evaluatePermissionRules(combinedPermRules, call.name, parsedCallArgs, workspaceDir);
          const perm = this.tools.permissionOf(call.name, freshSettings, agent.toolPermissions);
          const autoByMode =
            perm !== "OFF" &&
            (permMode === "bypassPermissions" ||
              (permMode === "acceptEdits" && EDIT_TOOLS.has(call.name)) ||
              (permMode === "auto" && (AUTO_SAFE_TOOLS.has(call.name) || call.name.startsWith("mcp_"))));

          let allowed = false;
          let ruleDenyReason: string | null = null;

          if (ruleEval?.action === "deny") {
            allowed = false;
            ruleDenyReason = `Blocked by permission rule "${ruleEval.matchedRule.pattern}"`;
          } else if (ruleEval?.action === "allow" && perm !== "OFF") {
            allowed = true;
          } else if (ruleEval?.action === "ask" && perm !== "OFF") {
            allowed = this.tools.isSessionApproved(chatId, call.name);
          } else {
            allowed = perm === "AUTO" || autoByMode || this.tools.isSessionApproved(chatId, call.name);
          }

          if (!allowed && !ruleDenyReason && (perm === "ASK" || ruleEval?.action === "ask")) {
            const reqId = crypto.randomUUID().slice(0, 8);
            emitDraft("awaiting_approval", { awaitingApprovalId: reqId, activeToolName: call.name }, true);
            const decision = await new Promise<ApprovalDecision>((resolve) => {
              this.pendingApprovals.set(reqId, { chatId, resolve });
              this.callbacks.onApprovalRequest({
                id: reqId,
                chatId,
                toolCallId: call.id,
                toolName: call.name,
                argumentsJson: call.arguments,
                riskLevel: classifyToolRisk(call.name),
              });
            });
            if (decision === "always_session") {
              this.tools.allowForSession(chatId, call.name);
              allowed = true;
            } else if (decision === "allow") {
              allowed = true;
            }
          }

          // Run Claude Code PreToolUse hooks (exit code 2 blocks execution cleanly)
          const preHook = allowed && (freshSettings.tools.hooks?.length ?? 0) > 0
            ? await this.hooks.runEvent(freshSettings.tools.hooks, {
                event: "PreToolUse",
                chatId,
                workspaceRoot: workspaceDir,
                toolName: call.name,
                arguments: parsedCallArgs,
              })
            : { blocked: false, logs: [] };

          emitDraft("running_tools", { activeToolName: call.name, awaitingApprovalId: null }, true);
          executedToolNames.push(call.name);
          const outcome = ruleDenyReason
            ? { output: ruleDenyReason, isError: true }
            : preHook.blocked
              ? { output: `Blocked by PreToolUse hook: ${preHook.reason ?? "denied"}`, isError: true }
              : allowed
                ? await this.tools.run(
                    call.name,
                    call.arguments,
                    {
                      chatId,
                      toolCallId: call.id,
                      workspaceRoot: workspaceDir,
                      harnessMode: permMode === "plan" ? "plan" : harnessMode,
                      settings: freshSettings,
                      signal: controller.signal,
                      emitArtifact: (artifact) => this.callbacks.onArtifact(chatId, artifact),
                    },
                    agent.toolPermissions,
                  )
                : { output: `User denied permission to run tool "${call.name}".`, isError: true };

          if (!preHook.blocked && allowed && (freshSettings.tools.hooks?.length ?? 0) > 0) {
            void this.hooks.runEvent(freshSettings.tools.hooks, {
              event: "PostToolUse",
              chatId,
              workspaceRoot: workspaceDir,
              toolName: call.name,
              arguments: parsedCallArgs,
              output: outcome.output.slice(0, 1200),
            });
          }

          store.appendMessage({
            chatId,
            role: "TOOL",
            content: outcome.output,
            reasoning: null,
            status: outcome.isError ? "ERROR" : "COMPLETE",
            errorText: outcome.isError ? outcome.output.slice(0, 200) : null,
            modelId: null,
            toolCallsJson: null,
            toolCallId: call.id,
            attachmentsJson: outcome.images?.length
              ? JSON.stringify(outcome.images.map((url, idx) => ({ id: `img_${idx}`, name: `capture_${idx}.png`, mimeType: "image/png", sizeBytes: 0, localPath: "", previewDataUrl: url })))
              : null,
            finishedAt: Date.now(),
            promptTokens: null,
            completionTokens: null,
            cachedTokens: null,
            contextNote: null,
            reasoningTraceJson: null,
            costUsd: null,
          });
          this.callbacks.onChatChanged(chatId);

          // Stuck-loop detection: 3 identical consecutive failing calls trigger a recovery directive
          if (outcome.isError) {
            const sig = `${call.name}::${call.arguments.slice(0, 160)}`;
            recentErrorSigs.push(sig);
            if (recentErrorSigs.length > 3) recentErrorSigs.shift();
            if (recentErrorSigs.length === 3 && recentErrorSigs.every((s) => s === sig)) {
              stuckRecoveryNote =
                `STUCK-LOOP GUARD: Tool "${call.name}" failed 3 times consecutively with identical arguments. ` +
                "STOP repeating the same call. Re-read the file/error carefully, inspect with lsp_diagnostics or grep_files, and try a genuinely different strategy.";
              recentErrorSigs.length = 0;
            }
          } else {
            recentErrorSigs.length = 0;
          }

          if (call.name === "create_skill" && !outcome.isError) {
            turnSkills = this.skills.list();
          }
          if (this.tools.endsTurn(call.name)) endedTurn = true;
        }

        if (endedTurn || round === MAX_TOOL_ROUNDS - 1) {
          emitDraft("done", undefined, true);
          await this.evaluateActiveGoal(chatId, store, resolved, harnessMode, controller.signal);
          break;
        }
      }
    } finally {
      this.activeControllers.delete(chatId);
      const queued = this.queues.get(chatId);
      if (queued && queued.length > 0) {
        const next = queued.shift()!;
        if (queued.length > 0) this.queues.set(chatId, queued);
        else this.queues.delete(chatId);
        this.callbacks.onQueueUpdate?.(
          chatId,
          queued.map((item) => ({ id: item.id, text: item.text })),
        );
        void this.send({ chatId, text: next.text, attachments: next.attachments, incognito, harnessMode: next.harnessMode });
      }
    }
  }
}
