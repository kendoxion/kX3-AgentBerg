export type ApiFormat =
  | "CODEX_CLI"
  | "CLAUDE_CLI"
  | "OPENAI"
  | "OPENAI_RESPONSES"
  | "ANTHROPIC"
  | "GEMINI"
  | "DEEPSEEK"
  | "PERPLEXITY"
  | "KX3_GATEWAY"
  | "LOCAL_OPENAI";

export type HarnessMode = "chat" | "plan" | "build" | "ultra_codex" | "debug";
export type PermissionMode = "full_access" | "accept_edits" | "plan" | "ask";
export type ReasoningEffort =
  | "none"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max"
  | "ultra"
  | "persistent";

export type SpeedMode = "standard" | "fast";

export interface ProjectScript {
  id: string;
  projectId: string | null;
  name: string;
  command: string;
}

export type SettingsSectionId =
  | "general"
  | "appearance"
  | "chat"
  | "diffs"
  | "keybindings"
  | "voice"
  | "snapshots"
  | "providers"
  | "skills"
  | "plugins"
  | "mcp"
  | "tools"
  | "hooks"
  | "workflows"
  | "threads"
  | "browser"
  | "devices"
  | "scheduled-tasks"
  | "projects"
  | "source-control"
  | "worktrees"
  | "environments"
  | "sharing"
  | "secrets"
  | "maintenance"
  | "labs"
  | "about"
  | "archive";

export type RightPanelTab =
  | "files"
  | "diff"
  | "terminal"
  | "preview"
  | "github"
  | "subagents"
  | "artifacts"
  | "tasks"
  | null;

export interface HeaderEntry {
  name: string;
  value: string;
}

export interface ProviderProfile {
  id: string;
  name: string;
  format: ApiFormat;
  baseUrl: string;
  apiKey: string;
  enabled: boolean;
  defaultModel: string;
  extraHeaders: HeaderEntry[];
  binaryPath: string;
  homePath: string;
  launchArgs: string[];
  usageAccess: boolean;
}

export interface NewThreadsSettings {
  model: string | null;
  fallbackModel: string | null;
  permissions: PermissionMode;
  workspace: "current_checkout" | "new_worktree";
}

export interface CliProviderStatus {
  providerId: string;
  kind: "claude" | "codex";
  status: "ready" | "not_authenticated" | "not_found" | "error";
  installed: boolean;
  authenticated: boolean;
  version: string | null;
  resolvedBinary: string | null;
  accountLabel: string | null;
  message: string;
  checkedAt: number;
  models: ModelInfo[];
}

export interface CliInstallResult {
  ok: boolean;
  output: string;
  status: CliProviderStatus;
}

export interface ModelInfo {
  id: string;
  name: string;
  providerId: string;
  contextWindow?: number;
  reasoning?: boolean;
}

export interface AgentPreset {
  id: string;
  name: string;
  role: string;
  systemPrompt: string;
  tint: string;
  avatar: string;
}

export interface ProfileProgress {
  totalRequests: number;
  totalXp: number;
}

export interface LegacyImportReport {
  importedProviders: number;
  importedProjects: number;
  importedThreads: number;
  importedMessages: number;
  importedMemories: number;
  importedXp: number;
  importedRequests: number;
  message: string;
}

export interface KeybindingEntry {
  id: string;
  label: string;
  keys: string;
  category: string;
}

export interface ScheduledTask {
  id: string;
  name: string;
  prompt: string;
  cron: string;
  projectId: string | null;
  enabled: boolean;
  lastRunAt: number | null;
  nextRunAt: number | null;
}

export interface SnapshotEntry {
  id: string;
  name: string;
  projectId: string | null;
  threadId: string | null;
  summary: string;
  fileCount: number;
  createdAt: number;
}

export interface EnvironmentProfile {
  id: string;
  name: string;
  kind: "local" | "wsl" | "ssh" | "cloud-gateway";
  endpoint: string;
  enabled: boolean;
  status: "connected" | "idle" | "disconnected";
}

export interface AppSettings {
  general: {
    threadNotifications: "off" | "notifications" | "sound" | "notifications-and-sound";
    onlyWhenThreadNeedsYou: boolean;
    inAppNotifications: boolean;
    connectJoinRequests: boolean;
    navigationEntries: {
      git: boolean;
      connections: boolean;
      usage: boolean;
    };
    projectGrouping: boolean;
    projectOrder: "last_user_message" | "created_at" | "manual" | "alphabetical";
    backgroundActivityProfile: "balanced" | "performance" | "battery_saver";
    gitFetchIntervalSec: number;
    timeFormat: "relative" | "24h" | "12h";
  };
  appearance: {
    themeId: "morphling-abyss" | "dark" | "light" | "t3-chat" | "grove" | "ocean" | "ember" | "iris";
    appearanceMode: "dark" | "light" | "system";
    interfaceFont: string;
    promptFont?: string;
    codeFont: string;
    terminalFont: string;
    fontSizePx: number;
    promptFontSizePx?: number;
    codeFontSizePx?: number;
    terminalFontSizePx?: number;
    wordWrap?: boolean;
    separateFonts?: boolean;
    effortDisplay?: "word" | "bars";
    renderMath?: boolean;
    panelAnimations?: boolean;
    showDotaSidebarBadge?: boolean;
    sidebarShowProject?: boolean;
    sidebarShowHostname?: boolean;
    sidebarShowProvider?: boolean;
    sidebarShowDrafts?: boolean;
    threadDetailsItems?: string[];
    uiScale?: number;
    buttonDensity?: "compact" | "comfortable" | "large";
    fontSmoothing: boolean;
    showNightlyGlow: boolean;
    sidebarBackdrop?: "morphling" | "nightly" | "off";
    landing3dPreset?: string;
  };
  chat: {
    streamMode: "live" | "paragraphs" | "wait_full";
    showReasoning: boolean;
    autoExpandReasoning: boolean;
    showTokenUsage: boolean;
    enterToSend: boolean;
    autoTitle: boolean;
    autoCompactThreshold: number;
    modelContextWindows?: Record<string, number>;
    chatWidth?: "standard" | "wide" | "full";
    promptProfile: "standard" | "direct_unrestricted" | "raw";
    defaultHarnessMode: HarnessMode;
    defaultPermissionMode: PermissionMode;
    defaultReasoningEffort: ReasoningEffort;
    speedMode?: SpeedMode;
    orchestratorMode?: "standard" | "parallel_swarm" | "council_synthesis" | "coder_critic";
  };
  diffs: {
    layout: "unified" | "split";
    wordWrap: boolean;
    showLineNumbers: boolean;
    openPullRequestsInApp: boolean;
    autoStageEdits: boolean;
  };
  keybindings: KeybindingEntry[];
  voice: {
    enabled: boolean;
    language: string;
    activationMode: "hold" | "toggle" | "double_press";
    useLocalWhisper: boolean;
    speakReplies: "never" | "after_voice" | "always";
  };
  snapshots: {
    enabled: boolean;
    autoBeforeEdits: boolean;
    shortcut: string;
    retentionDays: number;
  };
  providers: ProviderProfile[];
  newThreads: NewThreadsSettings;
  activeProviderId: string | null;
  activeModelId: string | null;
  agents: AgentPreset[];
  activeAgentId: string;
  threads: {
    titleInstructions: string;
    autoSettleAfterHours: number;
    defaultShell: "pwsh" | "powershell" | "cmd" | "bash" | "wsl";
  };
  browser: {
    enabled: boolean;
    viewport: "desktop" | "tablet" | "mobile";
    zoomPercent: number;
    openLinksIn: "app" | "system";
    searchEngine: "duckduckgo" | "google" | "searxng";
  };
  devices: {
    deviceName: string;
    allowMobileConnect: boolean;
    remoteBindMode?: "off" | "localhost" | "lan";
    remotePort?: number;
    remoteRelayUrl?: string;
    trustedDevices: Array<{ id: string; name: string; trustedSince: number }>;
  };
  sourceControl: {
    defaultRemote: string;
    autoPullOnOpen: boolean;
    signCommits: boolean;
    githubToken: string;
  };
  worktrees: {
    directory: string;
    autoCleanupDays: number;
    defaultEnvMode: "local" | "worktree";
  };
  environments: EnvironmentProfile[];
  sharing: {
    exposureMode: "loopback" | "lan" | "tailscale";
    relayEnabled: boolean;
    gatewayUrl: string;
    gatewayAccessToken: string;
    proxyUrl: string;
    dohEnabled: boolean;
  };
  labs: {
    parallelSubagents: boolean;
    xmlToolBridge: boolean;
    selfHealingWire: boolean;
    experimentalDiffWorker: boolean;
  };
  profile: ProfileProgress;
  projectScripts: ProjectScript[];
}

export interface ProjectEntity {
  id: string;
  name: string;
  path: string;
  gitBranch: string | null;
  pinned: boolean;
  archivedAt: number | null;
  createdAt: number;
  updatedAt: number;
  nativeSessionId?: string | null;
}

export interface ThreadEntity {
  id: string;
  projectId: string | null;
  title: string;
  providerId: string | null;
  modelId: string | null;
  harnessMode: HarnessMode;
  permissionMode: PermissionMode;
  reasoningEffort: ReasoningEffort;
  agentId: string;
  settled: boolean;
  pinned: boolean;
  archivedAt: number | null;
  createdAt: number;
  updatedAt: number;
  nativeSessionId?: string | null;
}

export interface ToolCallItem {
  id: string;
  name: string;
  arguments: string;
  output?: string;
  status: "running" | "done" | "error" | "pending_approval";
  durationMs?: number;
  addedLines?: number;
  removedLines?: number;
}

export interface AttachmentItem {
  id: string;
  name: string;
  path: string;
  mimeType: string;
  sizeBytes: number;
  contentPreview?: string;
  previewDataUrl?: string;
}

export interface MessageEntity {
  id: string;
  threadId: string;
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  reasoning: string | null;
  status: "streaming" | "complete" | "error" | "cancelled";
  errorText: string | null;
  modelId: string | null;
  toolCalls: ToolCallItem[];
  attachments: AttachmentItem[];
  promptTokens: number | null;
  completionTokens: number | null;
  createdAt: number;
  finishedAt: number | null;
}

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
}

export interface GitFileStatus {
  path: string;
  status: string;
  staged: boolean;
  added: number;
  removed: number;
}

export interface GitWorktreeInfo {
  path: string;
  branch: string;
  head: string;
  isMain: boolean;
}

export interface GitSummary {
  isRepo: boolean;
  branch: string;
  ahead: number;
  behind: number;
  files: GitFileStatus[];
  worktrees: GitWorktreeInfo[];
}

export interface FileRevisionEntity {
  id: string;
  threadId: string;
  path: string;
  operation: "created" | "modified";
  added: number;
  removed: number;
  rolledBack: boolean;
  createdAt: number;
}

export interface MemoryEntity {
  id: string;
  tier: "instant" | "long_term";
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface SystemDiagnostics {
  os: string;
  arch: string;
  cpuCount: number;
  totalMemoryMb: number;
  usedMemoryMb: number;
  appVersion: string;
  dbPath: string;
  dbSizeBytes: number;
  gitVersion: string | null;
  nodeVersion: string | null;
  rustVersion: string | null;
  pwshAvailable: boolean;
}

export interface ApprovalRequestEvent {
  approvalId: string;
  threadId: string;
  toolName: string;
  arguments: string;
  summary: string;
}

export interface ChatStreamEvent {
  threadId: string;
  messageId: string;
  kind:
    | "start"
    | "token"
    | "reasoning"
    | "tool_start"
    | "tool_result"
    | "approval_request"
    | "done"
    | "error"
    | "cancelled"
    | "thread_updated";
  delta?: string;
  toolCall?: ToolCallItem;
  approval?: ApprovalRequestEvent;
  error?: string;
  promptTokens?: number;
  completionTokens?: number;
  title?: string;
}

export interface PtyDataEvent {
  sessionId: string;
  data: string;
}

export interface PtyExitEvent {
  sessionId: string;
  exitCode: number | null;
}

export interface UsageStats {
  totalThreads: number;
  totalMessages: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalRevisions: number;
}

// ---- Antigravity-style Skills, Plugins, Marketplace & Live MCP ----

export interface SkillItem {
  id: string;
  name: string;
  description: string;
  source: "kx3" | "workspace" | "plugin" | "antigravity" | string;
  pluginId: string | null;
  path: string;
  enabled: boolean;
  editable: boolean;
  contentPreview: string;
}

export interface SkillDetail {
  item: SkillItem;
  content: string;
}

export interface PluginItem {
  id: string;
  name: string;
  description: string;
  version: string | null;
  author: string | null;
  homepage: string | null;
  repository: string | null;
  suggestedPrompts: string[];
  source: "kx3" | "workspace" | "antigravity" | string;
  path: string;
  enabled: boolean;
  removable: boolean;
  skillNames: string[];
  mcpServerNames: string[];
  ruleFiles: string[];
  hasHooks: boolean;
}

export interface MarketplaceItem {
  id: string;
  name: string;
  kind: "mcp" | "plugin" | "skill" | string;
  category: string;
  description: string;
  aliases: string[];
  transport: "stdio" | "http" | null;
  command: string | null;
  args: string[];
  url: string | null;
  envKeys: string[];
  needsWorkspaceArg: boolean;
  homepage: string | null;
  skillMarkdown: string | null;
  installed: boolean;
}

export interface ExtensionsStateFile {
  disabledSkills: string[];
  disabledPlugins: string[];
  disabledMcpServers: string[];
  autoConnectMcpServers?: string[];
  autoConnectOnPrompt?: boolean;
  syncAntigravity: boolean;
}

export interface AntigravityImportReport {
  importedMcpServers: number;
  discoveredPlugins: number;
  discoveredSkills: number;
  message: string;
}

export interface McpServerConfig {
  command?: string | null;
  args?: string[];
  env?: Record<string, string>;
  url?: string | null;
  headers?: Record<string, string>;
  disabled?: boolean;
}

export interface McpToolInfo {
  serverName: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpResourceInfo {
  serverName: string;
  uri: string;
  name: string;
  description: string | null;
  mimeType: string | null;
}

export interface McpServerState {
  name: string;
  source: string;
  transport: "stdio" | "http" | string;
  config: McpServerConfig;
  enabled: boolean;
  removable: boolean;
  status: "disconnected" | "connecting" | "connected" | "error" | string;
  serverVersion: string | null;
  tools: McpToolInfo[];
  resources: McpResourceInfo[];
  lastError: string | null;
  connectedAt: number | null;
  oauthAuthenticated?: boolean;
  oauthRequired?: boolean;
  autoConnect?: boolean;
}

export interface McpConnectReport {
  ok: boolean;
  serverName: string;
  transport: string;
  status: string;
  configPath: string;
  tools: McpToolInfo[];
  missingEnvHints: string[];
  message: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  downloaded: boolean;
  stagedPath: string | null;
  assetName: string | null;
  downloadUrl: string | null;
  assetSize: number | null;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt: string | null;
}

export interface UpdateProgressEvent {
  version: string;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number;
}

export interface SecretEntry {
  key: string;
  value: string;
  scope: "global" | "mcp" | "terminal" | string;
  updatedAt: number;
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  description: string;
  promptTemplate: string;
  skills: string[];
  harnessMode: HarnessMode | string;
  updatedAt: number;
}

export interface WorkspaceFileMatch {
  relPath: string;
  fullPath: string;
  size: number;
}

export interface FileDataUrlResult {
  dataUrl: string;
  mimeType: string;
  sizeBytes: number;
}

export interface GitHubWorkItem {
  number: number;
  title: string;
  state: string;
  author: string;
  htmlUrl: string;
  isPr: boolean;
  headRef: string | null;
  labels: string[];
  updatedAt: string;
  bodyPreview: string;
}

export interface GitHubRepoFeed {
  repoSlug: string | null;
  pullRequests: GitHubWorkItem[];
  issues: GitHubWorkItem[];
  error: string | null;
}

export interface ProjectExtensionsConfig {
  projectId: string;
  skillMode: "inherit" | "custom";
  enabledSkills: string[];
  disabledSkills: string[];
  autoMcpServers: string[];
  updatedAt: number;
}

export interface SubagentRunEntity {
  id: string;
  threadId: string;
  role: string;
  modelId: string;
  prompt: string;
  status: "running" | "done" | "error" | string;
  output: string;
  worktreePath: string | null;
  createdAt: number;
  finishedAt: number | null;
}

export interface HookRule {
  id: string;
  name: string;
  event: "UserPromptSubmit" | "PreToolUse" | "PostToolUse" | "Stop" | string;
  matcher: string;
  kind: "command" | "http" | string;
  commandOrUrl: string;
  enabled: boolean;
  timeoutSeconds: number;
}

export interface SshHostProfile {
  alias: string;
  hostName: string;
  user: string | null;
  port: number;
  identityFile: string | null;
}

export interface GatewayHealthReport {
  ok: boolean;
  url: string;
  version: string | null;
  message: string;
}

export interface StepItem {
  title: string;
  status: "pending" | "in_progress" | "done" | "skipped" | "failed" | string;
}

export interface ArtifactSummary {
  id: string;
  threadId: string;
  name: string;
  path: string;
  summary: string;
  userFacing: boolean;
  requestFeedback: boolean;
  approved: boolean;
  updatedAt: number;
  sizeBytes: number;
}

export interface ArtifactDetail {
  summary: ArtifactSummary;
  content: string;
}

export interface AskUserQuestion {
  question: string;
  options: string[];
  isMultiSelect?: boolean;
}

export interface AskUserPrompt {
  requestId: string;
  threadId: string;
  questions: AskUserQuestion[];
  createdAt: number;
}

export interface AskUserAnswer {
  answers: string[][];
  customNote?: string | null;
}

export interface BackgroundTaskInfo {
  id: string;
  threadId: string | null;
  label: string;
  command: string;
  cwd: string;
  status: "running" | "finished" | "killed" | "error" | string;
  exitCode: number | null;
  startedAt: number;
  finishedAt: number | null;
  recentOutput: string;
}

export interface ActiveScheduleTimer {
  id: string;
  threadId: string | null;
  prompt: string;
  durationSeconds: number | null;
  cronExpression: string | null;
  createdAt: number;
  firesAt: number | null;
  fired: boolean;
}

export interface SubagentDefinition {
  name: string;
  description: string;
  systemPrompt: string;
  enableWriteTools: boolean;
  enableMcpTools: boolean;
}

export interface AgentBusMessage {
  id: string;
  threadId: string;
  sender: string;
  recipient: string;
  message: string;
  createdAt: number;
}

export interface RemoteDeviceInfo {
  id: string;
  name: string;
  platform: string;
  createdAt: number;
  lastSeenAt: number;
  revoked: boolean;
}

export interface RemoteHostStatus {
  running: boolean;
  bindMode: "off" | "localhost" | "lan" | string;
  port: number;
  hostName: string;
  hostFingerprint: string;
  lanAddresses: string[];
  relayUrl: string | null;
  pairingPin: string;
  pairingUri: string;
  pairingExpiresAt: number;
  qrSvg: string;
  connectedClients: number;
  pairedDevices: RemoteDeviceInfo[];
}

export interface ModelIconResult {
  modelId: string;
  slug: string;
  dataUrl: string | null;
  source: string;
  cached: boolean;
}

export interface TierCard {
  id: string;
  title: string;
  subtitle?: string;
  imageUrl?: string;
  iconModelId?: string;
  badge?: string;
  accentColor?: string;
}

export interface TierRow {
  id: string;
  label: string;
  color: string;
  items: TierCard[];
}

export interface TierListPayload {
  tiers: TierRow[];
  unranked: TierCard[];
}

export interface TierListEntity {
  id: string;
  title: string;
  category: string;
  dataJson: string;
  createdAt: number;
  updatedAt: number;
}

export interface TierPickedImage {
  name: string;
  dataUrl: string;
}
