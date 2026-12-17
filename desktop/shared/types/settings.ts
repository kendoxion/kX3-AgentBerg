import type { ReasoningEffort } from "./entities";
import type { AgentSettings } from "./agents";
import type { HookRule, PermissionMode, ViewDensityMode } from "./claudeCode";
import type { PermissionRule } from "../domain/permissionRules";

export type ApiFormat =
  | "OPENAI"
  | "OPENAI_RESPONSES"
  | "ANTHROPIC"
  | "GEMINI"
  | "PERPLEXITY"
  | "DEEPSEEK"
  | "ELEVENLABS"
  | "LOCAL_GGUF";

export const LOCAL_PROVIDER_ID = "kx3-local-gguf";
export const LOCAL_PROVIDER_NAME = "Local Offline AI (llama.cpp)";

export const API_FORMAT_DEFAULTS: Record<ApiFormat, { defaultBaseUrl: string; hasChat: boolean; hasVoice: boolean }> = {
  OPENAI: { defaultBaseUrl: "https://api.openai.com/v1", hasChat: true, hasVoice: true },
  OPENAI_RESPONSES: { defaultBaseUrl: "https://api.openai.com/v1", hasChat: true, hasVoice: false },
  ANTHROPIC: { defaultBaseUrl: "https://api.anthropic.com/v1", hasChat: true, hasVoice: false },
  GEMINI: { defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta", hasChat: true, hasVoice: true },
  PERPLEXITY: { defaultBaseUrl: "https://api.perplexity.ai", hasChat: true, hasVoice: false },
  // Desktop fix (AUDIT): DeepSeek is first-class chat + reasoning on PC!
  DEEPSEEK: { defaultBaseUrl: "https://api.deepseek.com/v1", hasChat: true, hasVoice: false },
  ELEVENLABS: { defaultBaseUrl: "https://api.elevenlabs.io/v1", hasChat: false, hasVoice: true },
  LOCAL_GGUF: { defaultBaseUrl: "local://llama.cpp", hasChat: true, hasVoice: false },
};

export function createLocalProviderProfile(): ProviderProfile {
  return {
    id: LOCAL_PROVIDER_ID,
    name: LOCAL_PROVIDER_NAME,
    baseUrl: API_FORMAT_DEFAULTS.LOCAL_GGUF.defaultBaseUrl,
    apiKey: "",
    extraHeaders: [],
    format: "LOCAL_GGUF",
    autoBaseUrl: true,
  };
}

export interface HeaderEntry {
  name: string;
  value: string;
}

export interface ChatGptAuth {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  accountId?: string;
}

export interface ProviderProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  extraHeaders: HeaderEntry[];
  format: ApiFormat;
  chatGptAuth?: ChatGptAuth | null;
  autoBaseUrl?: boolean;
}

export interface ModelSelection {
  providerId: string;
  modelId: string;
  reasoningEffort: ReasoningEffort | null;
}

export interface RememberedModel {
  modelId: string;
  reasoningEffort: ReasoningEffort | null;
}

export type EngineMode = "GRANDMASTER" | "HYBRID" | "GOD_MODE";

export interface CloudBackendSettings {
  mode: EngineMode;
  enabled: boolean;
  autoBaseUrl: boolean;
  baseUrl: string;
  accessToken: string;
  refreshToken: string;
  userLabel: string;
  rpmLimit: number;
  dailyTokenQuota: number;
  dailyTokensUsed: number;
  routeSearchThroughBackend: boolean;
  hybridAutoFallback: boolean;
  lastGrandMasterProviderId: string | null;
  lastSyncAt: number;
}

export const DEFAULT_GATEWAY_URL = "https://kx3ag-gateway.kendoxion.workers.dev";
export const MANAGED_PROVIDER_ID = "kx3ag-cloud-gateway";
export const MANAGED_PROVIDER_NAME = "InvokerKX3 God Mode";

export type ToolPermission = "OFF" | "ASK" | "AUTO";

export type SearchBackend = "HTML_SCRAPE" | "SEARXNG" | "BRAVE_API" | "CUSTOM";
export type SearchMethod = "GET" | "POST";
export type FetchBackend = "DIRECT" | "JINA_READER" | "CHROMIUM" | "CUSTOM";
export type FileScope = "WORKSPACE" | "ALL_FILES";
export type EmbeddingKind = "OFF" | "LOCAL_ONNX" | "GEMINI" | "OPENAI";

export interface CustomSearch {
  url: string;
  method: SearchMethod;
  apiKey: string;
  headers: HeaderEntry[];
  body: string;
  resultsPath: string;
  titleField: string;
  linkField: string;
  snippetFields: string;
}

export interface McpOAuthSession {
  clientId: string;
  clientSecret?: string | null;
  clientIdIssuedAt?: number | null;
  clientSecretExpiresAt?: number | null;
  issuer?: string | null;
  tokenEndpoint: string;
  accessToken: string;
  refreshToken?: string | null;
  tokenType?: string | null;
  scope?: string | null;
  expiresAt?: number | null;
  redirectUri?: string | null;
}

export type McpTransportKind = "streamable_http" | "stdio";

export interface McpServerConfig {
  id: string;
  name: string;
  transport: McpTransportKind;
  url: string;
  apiKey: string;
  headers: HeaderEntry[];
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  enabled: boolean;
  oauth?: McpOAuthSession | null;
}

export interface MemorySettings {
  embeddingKind: EmbeddingKind;
  embeddingBaseUrl: string;
  embeddingApiKey: string;
  embeddingModel: string;
}

export interface ToolSettings {
  permissions: Record<string, ToolPermission>;
  permissionMode: PermissionMode;
  permissionRules?: PermissionRule[];
  hooks: HookRule[];
  weather: { forecastUrl: string; geocodingUrl: string };
  search: { backend: SearchBackend; searxngUrl: string; apiKey: string; custom: CustomSearch };
  fetch: { backend: FetchBackend; jinaApiKey: string; customUrl: string; customApiKey: string };
  access: { fileScope: FileScope; defaultShell: "linux" | "pwsh" | "powershell" | "cmd" | "bash" | "wsl" };
  mcpServers: McpServerConfig[];
  memory: MemorySettings;
}

export type ImageQuality = "SMALL" | "BALANCED" | "HIGH";
export type TypingMode = "FADE" | "TYPEWRITER" | "RAW";

export type PromptProfileMode = "standard" | "direct_unrestricted" | "raw";

export interface SamplingSettings {
  temperature?: number | null;
  topP?: number | null;
  minP?: number | null;
  repetitionPenalty?: number | null;
  maxTokens?: number | null;
}

export interface ChatSettings {
  showTokenUsage: boolean;
  showContext: boolean;
  showReasoning: boolean;
  autoExpandReasoning: boolean;
  viewMode: ViewDensityMode;
  promptSuggestions: boolean;
  autoTitle: boolean;
  autoRetry: boolean;
  enterToSend: boolean;
  imageQuality: ImageQuality;
  typingMode: TypingMode;
  charsPerSecond: number;
  contextWindows: Record<string, number>;
  compactSuggestAt: number;
  autoCompact?: boolean;
  promptProfile?: PromptProfileMode;
  cavemanIntensity?: import("../domain/cavemanPolicy").CavemanIntensity;
  redactSecrets?: boolean;
  autoTaskRouting?: boolean;
  sampling?: SamplingSettings;
  modelPolicyOverrides?: Record<string, ModelPolicyKind>;
}

export interface VoiceProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  extraHeaders: HeaderEntry[];
  transcriptionModel: string;
  speechModel: string;
  speechVoice: string;
  format: ApiFormat;
}

export interface VoiceSettings {
  recognitionProviders: VoiceProvider[];
  activeProviderId: string | null;
  speechProviders: VoiceProvider[];
  speechProviderId: string | null;
  useLocalWhisper: boolean;
  language: string;
  speakReplies: "NEVER" | "AFTER_VOICE_INPUT" | "ALWAYS";
  speechOutput: "SYSTEM" | "PROVIDER";
}

export type AppThemePreset =
  | "T3_OBSIDIAN"
  | "CLAUDE_CODE"
  | "INVOKER_OBSIDIAN"
  | "DOTA_BETA"
  | "MORPHLING_TIDE"
  | "CYBER_NEON"
  | "EMERALD_FOREST"
  | "CRIMSON_RUBY"
  | "AMOLED_MONO"
  | "SYSTEM_DYNAMIC";

export type AppLocale = "ru" | "uk" | "en";
export type UiFontPreset = "onest" | "golos" | "manrope" | "plex" | "exo2" | "custom";
export type Landing3dPreset = "mentalist_ascii" | "ascii_eye" | "astra_core" | "nebula_field" | "kinetic_grid" | "off";
export type GlassMode = "LIQUID" | "FROSTED" | "OFF";
export type ProgressBarStyle = "WAVY" | "PILL" | "LINE";

export interface CustomFontEntry {
  id: string;
  name: string;
  filePath: string;
  kind: "ui" | "mono";
  dataUrl?: string;
}

export interface FavoriteModelRef {
  providerId: string;
  modelId: string;
}

export interface InterfaceSettings {
  themePreset: AppThemePreset;
  darkTheme: boolean;
  trueAmoledOverride?: boolean;
  glassMode?: GlassMode;
  progressBarStyle?: ProgressBarStyle;
  locale: AppLocale;
  uiScale: number;
  fontFamily: UiFontPreset;
  customUiFontName?: string;
  codeFontFamily?: string;
  customFonts?: CustomFontEntry[];
  uiFontSizePx?: number;
  lineHeight?: number;
  motionLevel?: "full" | "reduced" | "none";
  landing3dPreset?: Landing3dPreset;
  groupSidebarByProject: boolean;
  showBackendStatus: boolean;
  showLobbyHero: boolean;
  lobbyAgentId: string;
  lobbyHeroScale: number;
  lobbyBackgroundPath: string;
  soundEffects: boolean;
  globalShortcut: string;
  minimizeToTray: boolean;
}

export type VpnProtocol = "vless" | "vmess" | "trojan" | "shadowsocks" | "hysteria2" | "wireguard" | "socks5" | "http";
export type VpnRoutingMode = "AI_AND_BROWSER" | "ALL_APP" | "OFF";

export interface VpnNodeConfig {
  id: string;
  name: string;
  protocol: VpnProtocol;
  host: string;
  port: number;
  rawUri: string;
  lastPingMs?: number | null;
}

export interface VpnSettings {
  enabled: boolean;
  routingMode: VpnRoutingMode;
  activeNodeId: string | null;
  autoFastest: boolean;
  killSwitch: boolean;
  localSocksPort: number;
  localHttpPort: number;
  nodes: VpnNodeConfig[];
  subscriptionUrls: string[];
}

export interface SshServerConfig {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: "key_file" | "key_inline" | "password" | "agent";
  privateKeyPath?: string;
  privateKeyPem?: string;
  password?: string;
  passphrase?: string;
  proxyJump?: string;
  defaultPath?: string;
  useVpnProxy?: boolean;
}

export interface NetworkSettings {
  dohEnabled: boolean;
  dohUrl: string;
  proxyUrl: string;
  vpn?: VpnSettings;
  sshServers?: SshServerConfig[];
}

export type LocalGpuBackend = "auto" | "cuda" | "vulkan" | "cpu";

export interface LocalEngineSettings {
  gpuBackend: LocalGpuBackend;
  gpuLayers: number; // -1 = auto offload all layers on GPU, 0 = CPU only
  contextSize: number;
  maxOutputTokens?: number;
  threads: number; // 0 = auto-detect cores
  temperature: number;
  topP: number;
  enableThinking: boolean;
  hfToken: string; // encrypted via SecretVault
  modelsDir: string; // empty = default <userData>/local_models
}

export interface InstalledLocalModel {
  id: string;
  displayName: string;
  fileName: string;
  filePath: string;
  sizeBytes: number;
  sourceRepo: string;
  quantization: string;
  architecture: string;
  contextLength: number;
  estimatedRamMb: number;
  addedAtMs: number;
  thinkingCapable: boolean;
  isExternalReference?: boolean;
}

export interface HfRepoSummary {
  repoId: string;
  author: string;
  modelName: string;
  downloads: number;
  likes: number;
  tags: string[];
  gated: boolean;
}

export interface HfGgufFile {
  repoId: string;
  path: string;
  fileName: string;
  sizeBytes: number;
  quantization: string;
  downloadUrl: string;
  isSplitShard: boolean;
  estimatedRamMb: number;
}

export interface CuratedGgufModel {
  id: string;
  displayName: string;
  repoId: string;
  fileName: string;
  sizeMb: number;
  minRamGb: number;
  quantization: string;
  badge: string;
  tagline: string;
  downloadUrl: string;
  thinkingCapable?: boolean;
}

export type LocalDownloadStatus = "downloading" | "verifying" | "done" | "error" | "cancelled";

export interface LocalDownloadTask {
  key: string;
  repoId: string;
  fileName: string;
  displayName: string;
  downloadedBytes: number;
  totalBytes: number;
  bytesPerSec: number;
  progress: number;
  status: LocalDownloadStatus;
  error?: string | null;
}

export interface LocalRuntimeInstallProgress {
  status: "idle" | "checking" | "downloading" | "extracting" | "done" | "error";
  backend?: LocalGpuBackend;
  releaseTag?: string;
  assetName?: string;
  downloadedBytes?: number;
  totalBytes?: number;
  progress?: number;
  message?: string;
  error?: string | null;
}

export interface LocalRuntimeStatus {
  cpuCores: number;
  cpuModel: string;
  totalRamMb: number;
  freeRamMb: number;
  gpuName: string;
  gpuVramMb: number;
  cudaAvailable: boolean;
  vulkanAvailable: boolean;
  recommendedBackend: LocalGpuBackend;
  llamaServerInstalled: boolean;
  llamaServerPath: string | null;
  llamaServerBackend: LocalGpuBackend | null;
  llamaServerVersion: string | null;
  llamaServerRunning: boolean;
  serverPort: number | null;
  loadedModelId: string | null;
  loadedModelPath: string | null;
  activeBackend: string;
  busy: boolean;
  stage: string;
  lastError: string | null;
}

export function createDefaultLocalEngineSettings(): LocalEngineSettings {
  return {
    gpuBackend: "auto",
    gpuLayers: -1,
    contextSize: 8192,
    maxOutputTokens: 2048,
    threads: 0,
    temperature: 0.6,
    topP: 0.95,
    enableThinking: true,
    hfToken: "",
    modelsDir: "",
  };
}

export type LinuxPackagePackId = "BASE_CLI" | "PYTHON_DEV" | "NODE_JS" | "BUILD_SSH";

export interface LinuxPackagePackSpec {
  id: LinuxPackagePackId;
  label: string;
  description: string;
  packages: string[];
}

export const LINUX_PACKAGE_PACKS: Record<LinuxPackagePackId, LinuxPackagePackSpec> = {
  BASE_CLI: {
    id: "BASE_CLI",
    label: "Base CLI & Git",
    description: "bash, git, curl, ca-certificates, jq, ripgrep, coreutils, tar, gzip, unzip",
    packages: ["bash", "git", "curl", "ca-certificates", "jq", "ripgrep", "coreutils", "tar", "gzip", "unzip"],
  },
  PYTHON_DEV: {
    id: "PYTHON_DEV",
    label: "Python 3 & pip",
    description: "python3, py3-pip",
    packages: ["python3", "py3-pip"],
  },
  NODE_JS: {
    id: "NODE_JS",
    label: "Node.js & npm",
    description: "nodejs, npm",
    packages: ["nodejs", "npm"],
  },
  BUILD_SSH: {
    id: "BUILD_SSH",
    label: "Build Tools & SSH",
    description: "openssh-client, make, gcc, musl-dev",
    packages: ["openssh-client", "make", "gcc", "musl-dev"],
  },
};

export type LinuxInstallPhase =
  | "idle"
  | "probing"
  | "downloading_rootfs"
  | "verifying"
  | "importing_wsl"
  | "configuring"
  | "installing_packages"
  | "ready"
  | "error";

export interface LinuxCapabilities {
  platform: string;
  wslInstalled: boolean;
  wsl2Enabled: boolean;
  wslVersionInfo: string;
  wslDistros: string[];
  alpineDistroInstalled: boolean;
  alpineDistroName: string;
  gitBashPath: string | null;
  msys2BashPath: string | null;
  fallbackShell: "linux" | "wsl" | "bash" | "pwsh";
  enableWslCommand: string;
}

export interface LinuxBootstrapState {
  phase: LinuxInstallPhase;
  busy: boolean;
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  activeMirror: string;
  alpineVersion: string;
  installedPacks: LinuxPackagePackId[];
  statusLine: string;
  logTail: string;
  error: string | null;
  capabilities: LinuxCapabilities;
}

export interface BgShellJobInfo {
  id: string;
  command: string;
  mode: "linux" | "wsl" | "bash" | "pwsh" | "cmd";
  cwd: string;
  pid: number | null;
  startedAtMs: number;
  running: boolean;
  exitCode: number | null;
  outputTail: string;
}

export interface ProfileProgress {
  totalRequests: number;
  totalXp: number;
}

export interface SystemToolchainProbe {
  isAdmin: boolean;
  kx3ProtocolRegistered: boolean;
  git: string | null;
  node: string | null;
  python: string | null;
  ripgrep: string | null;
  rustCoreReady: boolean;
  rustCorePath: string | null;
  wsl2Enabled: boolean;
  alpineReady: boolean;
  osLabel: string;
}

export interface TelegramBridgeConfig {
  enabled: boolean;
  botToken: string; // encrypted via SecretVault
  allowedChatIds: string;
  botUsername: string;
  systemPrefix: string;
}

export interface TelegramBridgeStatus {
  running: boolean;
  botUsername: string;
  lastError: string;
  messagesHandled: number;
  recentLog: string[];
}

export function createDefaultTelegramConfig(): TelegramBridgeConfig {
  return {
    enabled: false,
    botToken: "",
    allowedChatIds: "",
    botUsername: "",
    systemPrefix: "You are InvokerKX3 responding via Telegram remote bridge. Be crisp and helpful.",
  };
}

export interface MultitoolSettings {
  githubToken: string; // encrypted via SecretVault
}

export interface WorkspaceCheckpointInfo {
  name: string;
  fileName: string;
  sizeBytes: number;
  modifiedAtMs: number;
}

export interface AppSettings {
  providers: ProviderProfile[];
  activeSelection: ModelSelection | null;
  rememberedModels: Record<string, RememberedModel>;
  favoriteModels: FavoriteModelRef[];
  agents: AgentSettings;
  network: NetworkSettings;
  tools: ToolSettings;
  chat: ChatSettings;
  voice: VoiceSettings;
  ui: InterfaceSettings;
  cloud: CloudBackendSettings;
  localLlm?: LocalEngineSettings;
  telegram?: TelegramBridgeConfig;
  multitool?: MultitoolSettings;
  setupV10Completed?: boolean;
  profile: ProfileProgress;
}

export function shouldAutoOpenSetupWizard(settings: AppSettings, localModelsCount = 0): boolean {
  if (settings.setupV10Completed) return false;
  if (localModelsCount > 0) return false;
  if (settings.cloud.accessToken.trim().length > 0) return false;
  const hasConfiguredProvider = settings.providers.some(
    (p) =>
      p.apiKey.trim().length > 0 ||
      Boolean(p.chatGptAuth?.accessToken?.trim()) ||
      (p.format !== "LOCAL_GGUF" && /localhost|127\.0\.0\.1/i.test(p.baseUrl)),
  );
  return !hasConfiguredProvider;
}

export type ModelPolicyKind = "uncensored" | "censored" | "local";
export type ModelTaskStrength = "coding" | "reasoning" | "creative" | "vision" | "image" | "video" | "fast" | "long_context";

export interface ModelDescriptor {
  id: string;
  name: string;
  providerId: string;
  ownedBy?: string;
  contextWindow?: number;
  vision?: boolean;
  reasoning?: boolean;
  imageOutput?: boolean;
  videoOutput?: boolean;
  webSearch?: boolean;
  tier?: string;
  policy?: ModelPolicyKind;
  taskStrengths?: ModelTaskStrength[];
  vendorKey?: string;
  ttftMs?: number | null;
  healthStatus?: "working" | "repaired" | "degraded" | "unknown";
  repairedNotes?: string[];
}
