export type TitleSource = "FIRST_MESSAGE" | "GENERATED" | "USER";

export type MessageRole = "SYSTEM" | "USER" | "ASSISTANT" | "TOOL" | "COMPACTION";

export type MessageStatus = "COMPLETE" | "STREAMING" | "ERROR" | "CANCELLED";

export type MemoryTier = "INSTANT" | "LONG_TERM";

export type RevisionOperation = "CREATED" | "MODIFIED";

export type HarnessMode = "chat" | "plan" | "build" | "ultra_codex" | "debug" | "design_3d" | "creator";

export type ReasoningEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export interface FolderEntity {
  id: string;
  name: string;
  createdAt: number;
  iconKey: string | null;
  colorKey: string | null;
  workspacePath: string | null;
  gitBranch: string | null;
  worktreePath: string | null;
  pinned: boolean;
}

export interface ChatEntity {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  providerId: string | null;
  modelId: string | null;
  reasoningEffort: ReasoningEffort | null;
  folderId: string | null;
  iconKey: string | null;
  colorKey: string | null;
  shapeKey: string | null;
  titleSource: TitleSource;
  archivedAt: number | null;
  trashedAt: number | null;
  agentId: string | null;
  leafId: string | null;
  harnessMode: HarnessMode;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
  signature?: string | null;
}

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  localPath: string;
  previewDataUrl?: string;
  extractedText?: string;
}

export interface MessageEntity {
  id: string;
  chatId: string;
  role: MessageRole;
  content: string;
  reasoning: string | null;
  status: MessageStatus;
  errorText: string | null;
  createdAt: number;
  modelId: string | null;
  toolCallsJson: string | null;
  toolCallId: string | null;
  attachmentsJson: string | null;
  finishedAt: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  cachedTokens: number | null;
  contextNote: string | null;
  reasoningTraceJson: string | null;
  parentId: string | null;
  costUsd: number | null;
}

export interface MemoryEntity {
  id: string;
  tier: MemoryTier;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  embedding: string | null;
  embeddingModel: string | null;
}

export interface ReminderEntity {
  id: string;
  text: string;
  triggerAt: number;
  chatId: string | null;
  createdAt: number;
}

export interface RevisionEntity {
  id: string;
  chatId: string;
  toolCallId: string;
  path: string;
  createdAt: number;
  operation: RevisionOperation;
  beforeHash: string | null;
  afterHash: string | null;
  snapshots: boolean;
  added: number;
  removed: number;
  rolledBack: boolean;
}

export interface SearchHit {
  chatId: string;
  chatTitle: string;
  messageId: string | null;
  snippet: string;
  updatedAt: number;
}
