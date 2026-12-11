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
  ReasoningBlock,
  StreamDraftUpdate,
  SubagentRun,
  TokenUsage,
} from "../../shared/types/harness";
import type { AppSettings, ProviderProfile } from "../../shared/types/settings";
import { resolveHybridFallback } from "../../shared/domain/engineModeSwitcher";
import { evaluateProfile } from "../../shared/domain/profileProgress";
import { expandSlashPrompt } from "../../shared/domain/slashCommands";
import { renderSystemPrompt } from "../../shared/domain/systemPrompt";
import type { ChatStore } from "../db/chatStore";
import type { MemoryStore } from "../db/memoryStore";
import type { SettingsStore } from "../db/settingsStore";
import type { CompletionClient } from "../llm/completionClient";
import type { ChatTurn } from "../llm/sseClient";
import type { SkillManager } from "../mcp/skillManager";
import { createGitWorktree, getGitBranch } from "./gitManager";
import { HookEngine } from "./hookEngine";
import { classifyToolRisk, type ToolRegistry } from "./toolRegistry";

const EDIT_TOOLS = new Set(["write_file", "edit_file", "create_skill", "progress_tracker", "todo_write"]);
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
  private readonly queues = new Map<string, Array<{ text: string; attachments: Attachment[]; harnessMode?: HarnessMode }>>();
  private readonly pendingApprovals = new Map<string, PendingApproval>();
  private readonly pendingAsks = new Map<string, PendingAsk>();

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
  ) {
    fs.mkdirSync(defaultWorkspaceDir, { recursive: true });
  }

  getHookLogs() {
    return this.hooks.getRecentLogs();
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
    }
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
    if (!incognito) {
      this.settings.recordUserRequest();
    }

    if (this.activeControllers.has(input.chatId)) {
      const q = this.queues.get(input.chatId) ?? [];
      q.push({ text: input.text, attachments: input.attachments, harnessMode: input.harnessMode });
      this.queues.set(input.chatId, q);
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
    // Auto-invoke installed skill when user types /<skill-name> ...
    const skillMatch = input.text.trim().match(/^\/([a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/);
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
    task: string;
    useWorktree: boolean;
  }): Promise<string> {
    const curSettings = this.settings.get();
    const agent = curSettings.agents.agents.find((a) => a.id === input.agentId) ?? curSettings.agents.agents[0];
    const resolved = this.resolveModel(input.parentChatId, curSettings, false);
    if (!resolved) return "Subagent failed: no model configured.";

    let workspace = this.resolveWorkspaceForChat(input.parentChatId, false);
    let wtPath: string | null = null;
    if (input.useWorktree) {
      const wt = await createGitWorktree(workspace, `sub-${agent.id.replace("special_", "")}-${Date.now().toString(36)}`);
      if (wt.ok && wt.path) {
        workspace = wt.path;
        wtPath = wt.path;
      }
    }

    const run: SubagentRun = {
      id: crypto.randomUUID().slice(0, 8),
      parentChatId: input.parentChatId,
      agentId: agent.id,
      agentName: agent.name,
      task: input.task,
      worktreePath: wtPath,
      status: "running",
      summary: "",
      startedAt: Date.now(),
      finishedAt: null,
    };
    this.callbacks.onSubagentUpdate({ ...run });

    try {
      const level = evaluateProfile(curSettings.profile.totalRequests, curSettings.profile.totalXp).level;
      const sysPrompt = renderSystemPrompt({
        agent,
        profileLevel: level,
        osLabel: `${os.platform()} ${os.release()}`,
        deviceName: os.hostname(),
        locale: curSettings.ui.locale,
        projectPath: workspace,
        gitBranch: await getGitBranch(workspace),
        harnessMode: "build",
      });
      let text = "";
      for await (const ev of this.completions.stream(resolved.provider, {
        model: resolved.modelId,
        turns: [
          { role: "system", content: sysPrompt },
          { role: "user", content: input.task },
        ],
        tools: [],
      })) {
        if (ev.type === "content") text += ev.text;
      }
      run.status = "done";
      run.summary = text.trim() || "(no response)";
      run.finishedAt = Date.now();
      this.callbacks.onSubagentUpdate({ ...run });
      return `[Subagent ${agent.name}${wtPath ? ` @ ${wtPath}` : ""}]\n${run.summary}`;
    } catch (err) {
      run.status = "error";
      run.summary = err instanceof Error ? err.message : String(err);
      run.finishedAt = Date.now();
      this.callbacks.onSubagentUpdate({ ...run });
      return `Subagent ${agent.name} error: ${run.summary}`;
    }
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
    for (const name of ["AGENTS.md", "CLAUDE.md", path.join(".kx3", "rules.md")]) {
      const full = path.join(workspaceDir, name);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        try {
          return fs.readFileSync(full, "utf8");
        } catch {
          // ignore
        }
      }
    }
    return null;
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
      const MAX_TOOL_ROUNDS = 24;

      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        if (controller.signal.aborted) break;
        const freshSettings = this.settings.get();
        const chat = store.getChat(chatId);
        const agent =
          freshSettings.agents.agents.find((a) => a.id === chat?.agentId) ??
          freshSettings.agents.agents.find((a) => a.id === freshSettings.agents.activeAgentId) ??
          freshSettings.agents.agents[0];
        const workspaceDir = this.resolveWorkspaceForChat(chatId, incognito);
        const gitBranch = await getGitBranch(workspaceDir);
        const harnessMode: HarnessMode = chat?.harnessMode ?? "chat";
        const level = evaluateProfile(freshSettings.profile.totalRequests, freshSettings.profile.totalXp).level;

        const systemContent = renderSystemPrompt({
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
          skills: this.skills.list(),
          mcpPlugins: this.tools.listConnectedMcpSummary(),
          accessNotes: [
            `ACTIVE PROJECT DIRECTORY: ${workspaceDir}`,
            `File scope: ${freshSettings.tools.access.fileScope}`,
          ],
        });

        const history = this.effectiveHistory(store.getActiveBranch(chatId));
        const turns: ChatTurn[] = [{ role: "system", content: systemContent }, ...this.messagesToTurns(history)];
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
          // Emit very first token immediately (0ms delay), then coalesce at 12ms (~83-120 FPS) with trailing flush!
          if (lastEmit === 0 || elapsed >= 12) {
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
              }, Math.max(2, 12 - elapsed));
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

        if (toolCalls.length === 0 || controller.signal.aborted) {
          if (!controller.signal.aborted && (freshSettings.tools.hooks?.length ?? 0) > 0) {
            void this.hooks.runEvent(freshSettings.tools.hooks, {
              event: "Stop",
              chatId,
              workspaceRoot: workspaceDir,
              output: content.slice(0, 1000),
            });
          }
          emitDraft("done", undefined, true);
          break;
        }

        let endedTurn = false;
        const permMode = freshSettings.tools.permissionMode ?? "default";
        for (const call of toolCalls) {
          if (controller.signal.aborted) break;
          const perm = this.tools.permissionOf(call.name, freshSettings, agent.toolPermissions);
          const autoByMode =
            perm !== "OFF" &&
            (permMode === "bypassPermissions" ||
              (permMode === "acceptEdits" && EDIT_TOOLS.has(call.name)) ||
              (permMode === "auto" && (AUTO_SAFE_TOOLS.has(call.name) || call.name.startsWith("mcp_"))));
          let allowed = perm === "AUTO" || autoByMode || this.tools.isSessionApproved(chatId, call.name);

          if (!allowed && perm === "ASK") {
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
          let parsedCallArgs: Record<string, unknown> = {};
          try { parsedCallArgs = JSON.parse(call.arguments || "{}") as Record<string, unknown>; } catch { /* ignore */ }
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
          const outcome = preHook.blocked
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
          if (this.tools.endsTurn(call.name)) endedTurn = true;
        }

        if (endedTurn || round === MAX_TOOL_ROUNDS - 1) {
          emitDraft("done", undefined, true);
          break;
        }
      }
    } finally {
      this.activeControllers.delete(chatId);
      const queued = this.queues.get(chatId);
      if (queued && queued.length > 0) {
        this.queues.delete(chatId);
        const next = queued.shift()!;
        if (queued.length > 0) this.queues.set(chatId, queued);
        void this.send({ chatId, text: next.text, attachments: next.attachments, incognito, harnessMode: next.harnessMode });
      }
    }
  }
}
