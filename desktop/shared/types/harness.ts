import type { ToolCall } from "./entities";

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolOutcome {
  output: string;
  isError?: boolean;
  images?: string[];
  artifact?: ArtifactPayload;
}

export interface ArtifactPayload {
  id: string;
  title: string;
  kind: "html" | "svg" | "mermaid" | "markdown" | "code" | "chart";
  content: string;
  language?: string;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  costUsd?: number | null;
}

export interface ReasoningBlock {
  raw: Record<string, unknown>;
  anchor?: string | null;
}

export type CompletionEvent =
  | { type: "content"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "reasoning_block"; block: ReasoningBlock }
  | { type: "tool_call_delta"; index: number; id?: string | null; name?: string | null; arguments?: string | null; signature?: string | null }
  | { type: "image"; dataUrl: string }
  | { type: "usage"; usage: TokenUsage }
  | { type: "diagnostic"; text: string }
  | { type: "finished"; reason: string | null };

export interface StreamDraftUpdate {
  chatId: string;
  messageId: string;
  content: string;
  reasoning: string;
  reasoningStartedAt?: number | null;
  reasoningDurationMs?: number | null;
  toolCalls: ToolCall[];
  activeToolName: string | null;
  awaitingApprovalId: string | null;
  status: "streaming" | "awaiting_approval" | "running_tools" | "done" | "error";
  errorText?: string;
}

export interface ApprovalRequest {
  id: string;
  chatId: string;
  toolCallId: string;
  toolName: string;
  argumentsJson: string;
  riskLevel: "low" | "sensitive" | "mcp";
}

export type ApprovalDecision = "allow" | "deny" | "always_session";

export interface AskUserRequest {
  id: string;
  chatId: string;
  question: string;
  header?: string;
  options: Array<{ label: string; description?: string }>;
  multiSelect: boolean;
  allowCustom: boolean;
}

export interface AskUserResponse {
  chosen: string[];
  custom?: string;
  skipped?: boolean;
}

export type SubagentRole = "coder" | "researcher" | "reviewer" | "tester" | "designer";

export interface SubagentTranscriptEntry {
  timestamp: number;
  kind: "thought" | "tool" | "message" | "error";
  label: string;
  detail: string;
}

export interface SubagentRun {
  id: string;
  parentChatId: string;
  parentMessageId?: string | null;
  agentId: string;
  agentName: string;
  role?: SubagentRole;
  providerId?: string | null;
  modelId?: string | null;
  task: string;
  worktreePath: string | null;
  branch?: string | null;
  status: "running" | "done" | "error" | "cancelled";
  summary: string;
  addedLines?: number;
  removedLines?: number;
  toolSteps?: number;
  transcript?: SubagentTranscriptEntry[];
  startedAt: number;
  finishedAt: number | null;
}

export interface GitWorktreeDiffStats {
  path: string;
  branch: string | null;
  added: number;
  removed: number;
  filesChanged: number;
  dirty: boolean;
}

export interface GatewayUser {
  id: string;
  label: string;
  rpmLimit: number;
  dailyTokenQuota: number;
  dailyTokensUsed: number;
}

export interface UpstreamModelHealth {
  id: string;
  provider: string;
  upstreamModel: string;
  tier: string;
  configured: boolean;
  status: "ready" | "working" | "failed" | "unconfigured";
  httpStatus: number | null;
  latencyMs: number | null;
  error: string | null;
}

export interface GatewayStatusReport {
  online: boolean;
  service: string;
  version: string;
  timestamp: number;
  latencyMs: number;
  user: GatewayUser;
  providers: Record<string, boolean>;
  models: UpstreamModelHealth[];
}

export interface GatewayProbeReport {
  probedAt: number;
  durationMs: number;
  workingCount: number;
  failedCount: number;
  models: UpstreamModelHealth[];
}

export interface SkillEntry {
  name: string;
  description: string;
  enabled: boolean;
  path: string;
  files: string[];
  body: string;
  source?: "local" | "agents" | "gemini" | "claude" | "codex" | "opencode";
}

export interface McpRuntimeState {
  serverId: string;
  status: "disconnected" | "connecting" | "connected" | "error";
  toolCount: number;
  tools: string[];
  error?: string;
}

export interface FileTreeNode {
  name: string;
  path: string;
  relPath: string;
  isDir: boolean;
  size?: number;
  children?: FileTreeNode[];
}

export interface RevisionDiffPayload {
  revisionId: string;
  path: string;
  operation: "CREATED" | "MODIFIED";
  beforeText: string;
  afterText: string;
  added: number;
  removed: number;
  rolledBack: boolean;
}

export interface GitWorktreeInfo {
  path: string;
  branch: string;
  head: string;
  isMain: boolean;
}

export type OrchestratorStrategy = "parallel_swarm" | "council_synthesis" | "coder_critic";

export interface OrchestratorModelTarget {
  providerId: string;
  modelId: string;
  role: "architect" | "coder" | "reviewer" | "researcher" | "synthesizer";
}

export interface MultiModelRunRequest {
  chatId: string;
  prompt: string;
  strategy: OrchestratorStrategy;
  targets: OrchestratorModelTarget[];
  incognito?: boolean;
  harnessMode?: import("./entities").HarnessMode;
  folderId?: string | null;
}
