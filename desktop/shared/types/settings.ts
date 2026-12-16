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
  | "ELEVENLABS";

export const API_FORMAT_DEFAULTS: Record<ApiFormat, { defaultBaseUrl: string; hasChat: boolean; hasVoice: boolean }> = {
  OPENAI: { defaultBaseUrl: "https://api.openai.com/v1", hasChat: true, hasVoice: true },
  OPENAI_RESPONSES: { defaultBaseUrl: "https://api.openai.com/v1", hasChat: true, hasVoice: false },
  ANTHROPIC: { defaultBaseUrl: "https://api.anthropic.com/v1", hasChat: true, hasVoice: false },
  GEMINI: { defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta", hasChat: true, hasVoice: true },
  PERPLEXITY: { defaultBaseUrl: "https://api.perplexity.ai", hasChat: true, hasVoice: false },
  // Desktop fix (AUDIT): DeepSeek is first-class chat + reasoning on PC!
  DEEPSEEK: { defaultBaseUrl: "https://api.deepseek.com/v1", hasChat: true, hasVoice: false },
  ELEVENLABS: { defaultBaseUrl: "https://api.elevenlabs.io/v1", hasChat: false, hasVoice: true },
};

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
  access: { fileScope: FileScope; defaultShell: "pwsh" | "powershell" | "cmd" | "bash" | "wsl" };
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

export interface ProfileProgress {
  totalRequests: number;
  totalXp: number;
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
  profile: ProfileProgress;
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
