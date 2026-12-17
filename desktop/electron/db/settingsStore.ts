import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_MORPHLING_AGILITY,
  MAIN_AGENT_ID,
  MORPHLING_AGENT_ID,
  createBuiltInAgents,
} from "../../shared/types/agents";
import {
  type AppSettings,
  createDefaultLocalEngineSettings,
  createDefaultTelegramConfig,
  DEFAULT_GATEWAY_URL,
  type ProviderProfile,
} from "../../shared/types/settings";
import { XP_PER_REQUEST } from "../../shared/domain/profileProgress";
import type { SecretVault } from "../security/secretVault";

export function createDefaultSettings(): AppSettings {
  return {
    providers: [
      {
        id: "openai-default",
        name: "OpenAI",
        baseUrl: "https://api.openai.com/v1",
        apiKey: "",
        extraHeaders: [],
        format: "OPENAI",
        autoBaseUrl: true,
      },
      {
        id: "anthropic-default",
        name: "Anthropic Claude",
        baseUrl: "https://api.anthropic.com/v1",
        apiKey: "",
        extraHeaders: [],
        format: "ANTHROPIC",
        autoBaseUrl: true,
      },
      {
        id: "gemini-default",
        name: "Google Gemini",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta",
        apiKey: "",
        extraHeaders: [],
        format: "GEMINI",
        autoBaseUrl: true,
      },
      {
        id: "deepseek-default",
        name: "DeepSeek",
        baseUrl: "https://api.deepseek.com/v1",
        apiKey: "",
        extraHeaders: [],
        format: "DEEPSEEK",
        autoBaseUrl: true,
      },
      {
        id: "perplexity-default",
        name: "Perplexity Sonar",
        baseUrl: "https://api.perplexity.ai",
        apiKey: "",
        extraHeaders: [],
        format: "PERPLEXITY",
        autoBaseUrl: true,
      },
      {
        id: "openrouter-default",
        name: "OpenRouter",
        baseUrl: "https://openrouter.ai/api/v1",
        apiKey: "",
        extraHeaders: [
          { name: "HTTP-Referer", value: "https://github.com/kendoxion/kX3-AgentBerg" },
          { name: "X-Title", value: "InvokerKX3" },
        ],
        format: "OPENAI",
        autoBaseUrl: true,
      },
    ],
    activeSelection: null,
    rememberedModels: {},
    favoriteModels: [
      { providerId: "deepseek-default", modelId: "deepseek-v4-pro" },
      { providerId: "anthropic-default", modelId: "claude-opus-5-5" },
      { providerId: "openai-default", modelId: "gpt-6-astra" },
      { providerId: "gemini-default", modelId: "gemini-4-neon" },
    ],
    agents: {
      agents: createBuiltInAgents(),
      activeAgentId: MAIN_AGENT_ID,
    },
    network: {
      dohEnabled: false,
      dohUrl: "https://cloudflare-dns.com/dns-query",
      proxyUrl: "",
    },
    tools: {
      permissions: {},
      permissionMode: "acceptEdits",
      hooks: [],
      weather: {
        forecastUrl: "https://api.open-meteo.com/v1/forecast",
        geocodingUrl: "https://geocoding-api.open-meteo.com/v1/search",
      },
      search: {
        backend: "HTML_SCRAPE",
        searxngUrl: "",
        apiKey: "",
        custom: {
          url: "",
          method: "POST",
          apiKey: "",
          headers: [],
          body: "",
          resultsPath: "results",
          titleField: "title",
          linkField: "url",
          snippetFields: "snippet,content,description,text,highlights",
        },
      },
      fetch: {
        backend: "JINA_READER",
        jinaApiKey: "",
        customUrl: "",
        customApiKey: "",
      },
      access: {
        fileScope: "WORKSPACE",
        defaultShell: "pwsh",
      },
      mcpServers: [],
      memory: {
        embeddingKind: "LOCAL_ONNX",
        embeddingBaseUrl: "",
        embeddingApiKey: "",
        embeddingModel: "",
      },
    },
    chat: {
      showTokenUsage: true,
      showContext: true,
      showReasoning: true,
      autoExpandReasoning: true,
      viewMode: "normal",
      promptSuggestions: true,
      autoTitle: true,
      autoRetry: true,
      enterToSend: true,
      imageQuality: "BALANCED",
      typingMode: "FADE",
      charsPerSecond: 140,
      contextWindows: {},
      compactSuggestAt: 100_000,
    },
    voice: {
      recognitionProviders: [],
      activeProviderId: null,
      speechProviders: [],
      speechProviderId: null,
      useLocalWhisper: true,
      language: "ru",
      speakReplies: "NEVER",
      speechOutput: "SYSTEM",
    },
    ui: {
      themePreset: "T3_OBSIDIAN",
      darkTheme: true,
      trueAmoledOverride: false,
      glassMode: "LIQUID",
      progressBarStyle: "WAVY",
      locale: "ru",
      uiScale: 1.0,
      fontFamily: "onest",
      codeFontFamily: "JetBrains Mono",
      uiFontSizePx: 14,
      lineHeight: 1.62,
      motionLevel: "full",
      landing3dPreset: "mentalist_ascii",
      customFonts: [],
      groupSidebarByProject: true,
      showBackendStatus: true,
      showLobbyHero: true,
      lobbyAgentId: MORPHLING_AGENT_ID,
      lobbyHeroScale: 1.0,
      lobbyBackgroundPath: "",
      soundEffects: true,
      globalShortcut: "Alt+Space",
      minimizeToTray: false,
    },
    cloud: {
      mode: "GRANDMASTER",
      enabled: false,
      autoBaseUrl: true,
      baseUrl: DEFAULT_GATEWAY_URL,
      accessToken: "",
      refreshToken: "",
      userLabel: "",
      rpmLimit: 60,
      dailyTokenQuota: 500_000,
      dailyTokensUsed: 0,
      routeSearchThroughBackend: true,
      hybridAutoFallback: true,
      lastGrandMasterProviderId: null,
      lastSyncAt: 0,
    },
    localLlm: createDefaultLocalEngineSettings(),
    telegram: createDefaultTelegramConfig(),
    multitool: { githubToken: "" },
    setupV10Completed: false,
    profile: {
      totalRequests: 0,
      totalXp: 0,
    },
  };
}

function ensureBuiltInHeroes(settings: AppSettings): AppSettings {
  const defaults = createBuiltInAgents();
  const existingIds = new Set(settings.agents.agents.map((a) => a.id));
  const missing = defaults.filter((d) => !existingIds.has(d.id));
  if (missing.length === 0) return settings;
  return {
    ...settings,
    agents: {
      ...settings.agents,
      agents: [...settings.agents.agents, ...missing].map((a) => ({
        ...a,
        morphlingAgility: a.morphlingAgility ?? DEFAULT_MORPHLING_AGILITY,
      })),
    },
  };
}

export class SettingsStore {
  private cached: AppSettings;

  constructor(
    private readonly filePath: string,
    private readonly vault: SecretVault,
  ) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.cached = this.loadFromDisk();
  }

  get(): AppSettings {
    return structuredClone(this.cached);
  }

  save(next: AppSettings): AppSettings {
    const normalized = ensureBuiltInHeroes(next);
    this.cached = structuredClone(normalized);
    this.writeToDisk(normalized);
    return this.get();
  }

  update(fn: (cur: AppSettings) => AppSettings): AppSettings {
    return this.save(fn(this.get()));
  }

  recordUserRequest(xpGain = XP_PER_REQUEST): AppSettings {
    return this.update((cur) => ({
      ...cur,
      profile: {
        totalRequests: Math.max(0, cur.profile.totalRequests + 1),
        totalXp: Math.max(0, cur.profile.totalXp + Math.max(0, xpGain)),
      },
    }));
  }

  /**
   * Exports encrypted .kx3backup containing BYOK provider keys + Cloud God Mode credentials.
   */
  exportEncryptedProfile(passphrase: string): string {
    const payload = JSON.stringify({
      version: 1,
      exportedAt: Date.now(),
      providers: this.cached.providers,
      cloud: this.cached.cloud,
    });
    const key = crypto.scryptSync(passphrase, "kx3ag-desktop-backup-salt-v1", 32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return JSON.stringify({
      format: "kx3backup-v1",
      iv: iv.toString("base64"),
      tag: tag.toString("base64"),
      ciphertext: encrypted.toString("base64"),
    });
  }

  importEncryptedProfile(rawJson: string, passphrase: string): AppSettings {
    const parsed = JSON.parse(rawJson) as { format?: string; iv: string; tag: string; ciphertext: string };
    if (parsed.format !== "kx3backup-v1") throw new Error("Unsupported backup format");
    const key = crypto.scryptSync(passphrase, "kx3ag-desktop-backup-salt-v1", 32);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(parsed.iv, "base64"));
    decipher.setAuthTag(Buffer.from(parsed.tag, "base64"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(parsed.ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
    const data = JSON.parse(plaintext) as { providers?: ProviderProfile[]; cloud?: AppSettings["cloud"] };
    return this.update((cur) => ({
      ...cur,
      providers: data.providers && data.providers.length > 0 ? data.providers : cur.providers,
      cloud: data.cloud ? { ...cur.cloud, ...data.cloud } : cur.cloud,
    }));
  }

  private transformSecrets(settings: AppSettings, mode: "encrypt" | "decrypt"): AppSettings {
    const fn = mode === "encrypt" ? (s: string) => this.vault.encrypt(s) : (s: string) => this.vault.decrypt(s);
    const clone = structuredClone(settings);
    clone.providers = clone.providers.map((p) => ({
      ...p,
      apiKey: fn(p.apiKey),
      chatGptAuth: p.chatGptAuth
        ? {
            ...p.chatGptAuth,
            accessToken: fn(p.chatGptAuth.accessToken),
            refreshToken: fn(p.chatGptAuth.refreshToken),
          }
        : p.chatGptAuth,
    }));
    clone.cloud.accessToken = fn(clone.cloud.accessToken);
    clone.cloud.refreshToken = fn(clone.cloud.refreshToken);
    clone.tools.search.apiKey = fn(clone.tools.search.apiKey);
    clone.tools.search.custom.apiKey = fn(clone.tools.search.custom.apiKey);
    clone.tools.fetch.jinaApiKey = fn(clone.tools.fetch.jinaApiKey);
    clone.tools.fetch.customApiKey = fn(clone.tools.fetch.customApiKey);
    clone.tools.memory.embeddingApiKey = fn(clone.tools.memory.embeddingApiKey);
    clone.tools.mcpServers = clone.tools.mcpServers.map((m) => ({
      ...m,
      apiKey: fn(m.apiKey),
      oauth: m.oauth
        ? {
            ...m.oauth,
            clientSecret: m.oauth.clientSecret ? fn(m.oauth.clientSecret) : m.oauth.clientSecret,
            accessToken: fn(m.oauth.accessToken),
            refreshToken: m.oauth.refreshToken ? fn(m.oauth.refreshToken) : m.oauth.refreshToken,
          }
        : m.oauth,
    }));
    clone.voice.recognitionProviders = clone.voice.recognitionProviders.map((v) => ({ ...v, apiKey: fn(v.apiKey) }));
    clone.voice.speechProviders = clone.voice.speechProviders.map((v) => ({ ...v, apiKey: fn(v.apiKey) }));
    if (clone.network.sshServers) {
      clone.network.sshServers = clone.network.sshServers.map((srv) => ({
        ...srv,
        password: srv.password ? fn(srv.password) : srv.password,
        passphrase: srv.passphrase ? fn(srv.passphrase) : srv.passphrase,
        privateKeyPem: srv.privateKeyPem ? fn(srv.privateKeyPem) : srv.privateKeyPem,
      }));
    }
    if (clone.localLlm) {
      clone.localLlm = {
        ...clone.localLlm,
        hfToken: clone.localLlm.hfToken ? fn(clone.localLlm.hfToken) : "",
      };
    }
    if (clone.telegram) {
      clone.telegram = {
        ...clone.telegram,
        botToken: clone.telegram.botToken ? fn(clone.telegram.botToken) : "",
      };
    }
    if (clone.multitool) {
      clone.multitool = {
        ...clone.multitool,
        githubToken: clone.multitool.githubToken ? fn(clone.multitool.githubToken) : "",
      };
    }
    return clone;
  }

  private loadFromDisk(): AppSettings {
    const defaults = createDefaultSettings();
    if (!fs.existsSync(this.filePath)) return defaults;
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, "utf8")) as Partial<AppSettings>;
      const merged: AppSettings = {
        ...defaults,
        ...raw,
        agents: { ...defaults.agents, ...(raw.agents ?? {}) },
        network: { ...defaults.network, ...(raw.network ?? {}) },
        tools: {
          ...defaults.tools,
          ...(raw.tools ?? {}),
          search: { ...defaults.tools.search, ...(raw.tools?.search ?? {}), custom: { ...defaults.tools.search.custom, ...(raw.tools?.search?.custom ?? {}) } },
          fetch: { ...defaults.tools.fetch, ...(raw.tools?.fetch ?? {}) },
          access: { ...defaults.tools.access, ...(raw.tools?.access ?? {}) },
          memory: { ...defaults.tools.memory, ...(raw.tools?.memory ?? {}) },
        },
        chat: { ...defaults.chat, ...(raw.chat ?? {}) },
        voice: { ...defaults.voice, ...(raw.voice ?? {}) },
        ui: {
          ...defaults.ui,
          ...(raw.ui ?? {}),
          landing3dPreset:
            raw.ui?.landing3dPreset === "ascii_eye"
              ? "mentalist_ascii"
              : raw.ui?.landing3dPreset ?? defaults.ui.landing3dPreset,
        },
        cloud: { ...defaults.cloud, ...(raw.cloud ?? {}) },
        localLlm: { ...createDefaultLocalEngineSettings(), ...(raw.localLlm ?? {}) },
        telegram: { ...createDefaultTelegramConfig(), ...(raw.telegram ?? {}) },
        multitool: { githubToken: "", ...(raw.multitool ?? {}) },
        setupV10Completed: Boolean(raw.setupV10Completed ?? false),
        profile: { ...defaults.profile, ...(raw.profile ?? {}) },
      };
      return ensureBuiltInHeroes(this.transformSecrets(merged, "decrypt"));
    } catch {
      return defaults;
    }
  }

  private writeToDisk(settings: AppSettings): void {
    const encrypted = this.transformSecrets(settings, "encrypt");
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(encrypted, null, 2), "utf8");
    fs.renameSync(tmp, this.filePath);
  }
}
