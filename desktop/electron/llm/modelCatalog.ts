import type { ChatGptAuth, ModelDescriptor, ProviderProfile } from "../../shared/types/settings";
import { inferModelPolicy, inferTaskStrengths, inferVendorKey } from "../../shared/domain/taskModelRouter";
import { HttpPool, TIMEOUT_HEALTH_MS, TIMEOUT_STATUS_MS } from "./httpPool";
import type { ModelQuirksStore } from "./modelQuirksStore";

const FALLBACK_MODELS: Record<string, ModelDescriptor[]> = {
  PERPLEXITY: [
    { id: "sonar", name: "Perplexity Sonar", providerId: "", vision: true, webSearch: true, tier: "fast" },
    { id: "sonar-pro", name: "Perplexity Sonar Pro", providerId: "", vision: true, webSearch: true, tier: "balanced" },
    { id: "sonar-reasoning-pro", name: "Perplexity Sonar Reasoning Pro", providerId: "", vision: true, reasoning: true, webSearch: true, tier: "reasoning" },
    { id: "sonar-deep-research", name: "Perplexity Deep Research", providerId: "", reasoning: true, webSearch: true, tier: "research" },
  ],
  DEEPSEEK: [
    { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", providerId: "", vision: true, reasoning: true, contextWindow: 1_000_000 },
    { id: "deepseek-flash", name: "DeepSeek V4.1 Flash", providerId: "", vision: true, reasoning: true, contextWindow: 1_000_000 },
    { id: "deepseek-chat", name: "DeepSeek V3 (Chat)", providerId: "", reasoning: false, contextWindow: 128_000 },
    { id: "deepseek-reasoner", name: "DeepSeek R1 (Reasoner)", providerId: "", reasoning: true, contextWindow: 128_000 },
  ],
  ANTHROPIC: [
    { id: "claude-opus-5-5", name: "Claude Opus 5.5", providerId: "", vision: true, reasoning: true, contextWindow: 1_000_000 },
    { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", providerId: "", vision: true, reasoning: true, contextWindow: 1_000_000 },
    { id: "claude-fable-5-2", name: "Claude Fable 5.2", providerId: "", vision: true, reasoning: true, contextWindow: 1_000_000 },
    { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", providerId: "", vision: true, contextWindow: 1_000_000 },
    { id: "claude-sonnet-4-20250514", name: "Claude Sonnet 4", providerId: "", vision: true, reasoning: true, contextWindow: 200_000 },
    { id: "claude-opus-4-20250514", name: "Claude Opus 4", providerId: "", vision: true, reasoning: true, contextWindow: 200_000 },
  ],
  OPENAI: [
    { id: "gpt-6-astra", name: "GPT-6 Astra", providerId: "", vision: true, reasoning: true, contextWindow: 1_000_000 },
    { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", providerId: "", vision: true, reasoning: true, contextWindow: 1_000_000 },
    { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", providerId: "", vision: true, reasoning: true, contextWindow: 400_000 },
    { id: "gpt-6-luna", name: "GPT-6 Luna", providerId: "", vision: true, contextWindow: 256_000 },
    { id: "gpt-5.6", name: "GPT-5.6", providerId: "", vision: true, reasoning: true, contextWindow: 400_000 },
    { id: "gpt-image-2.6", name: "GPT Image 2.6", providerId: "", vision: true, imageOutput: true, contextWindow: 128_000 },
  ],
  GEMINI: [
    { id: "gemini-4-carbon", name: "Gemini 4 Carbon", providerId: "", vision: true, reasoning: true, contextWindow: 1_000_000 },
    { id: "gemini-4-neon", name: "Gemini 4 Neon", providerId: "", vision: true, reasoning: true, contextWindow: 1_000_000 },
    { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", providerId: "", vision: true, reasoning: true, contextWindow: 1_000_000 },
    { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", providerId: "", vision: true, reasoning: true, contextWindow: 1_000_000 },
    { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", providerId: "", vision: true, contextWindow: 1_000_000 },
  ],
};

function inferTraits(id: string): Partial<ModelDescriptor> {
  const lower = id.toLowerCase();
  return {
    reasoning: /\b(o1|o3|o4|reason|r1|thinking|opus|sonnet-4|sonnet-5|fable|mythos|gpt-6|astra|sol|deepseek-v4|deepseek-flash|gemini-2\.5|gemini-3|gemini-4|carbon|neon|qwq|kimi-k2)/.test(lower),
    vision: /\b(gpt-4|gpt-5|gpt-6|o3|o4|claude-3|claude-4|claude-5|opus-5|sonnet-5|haiku-5|fable|deepseek-v4|deepseek-flash|gemini|sonar|vision|vl|pixtral)/.test(lower),
    imageOutput: /\b(image|dall-e|imagen|flux|sdxl|gpt-image)/.test(lower),
    videoOutput: /\b(veo|sora|kling|runway|luma|wan2|hunyuan-video)/.test(lower),
    webSearch: /\b(sonar|search|perplexity|kx3\/auto)/.test(lower),
  };
}

export class ModelCatalogService {
  private readonly cache = new Map<string, { fetchedAt: number; models: ModelDescriptor[] }>();

  constructor(
    private readonly http: HttpPool,
    private readonly quirks?: ModelQuirksStore,
  ) {}

  private enrichModel(m: ModelDescriptor, provider: ProviderProfile): ModelDescriptor {
    const q = this.quirks?.getOptional(provider.id, m.id);
    const repairedNotes: string[] = [];
    if (q) {
      if (!q.supportsStreamOptions) repairedNotes.push("no stream_options");
      if (!q.supportsReasoningEffort) repairedNotes.push("no reasoning_effort");
      if (!q.supportsNativeTools) repairedNotes.push("XML tool bridge");
      if (!q.supportsSystemRole) repairedNotes.push("system folded");
      if (!q.supportsStreaming) repairedNotes.push("JSON fallback");
    }
    const healthStatus: ModelDescriptor["healthStatus"] = !q
      ? "unknown"
      : q.lastError
        ? "degraded"
        : repairedNotes.length > 0
          ? "repaired"
          : q.lastHealthyAt
            ? "working"
            : "unknown";

    return {
      ...m,
      policy: m.policy ?? inferModelPolicy(m.id, provider.baseUrl),
      vendorKey: m.vendorKey ?? inferVendorKey(m.id, provider.name, provider.format),
      taskStrengths: m.taskStrengths ?? inferTaskStrengths(m.id, m),
      ttftMs: q?.avgTtftMs ?? null,
      healthStatus,
      repairedNotes: repairedNotes.length > 0 ? repairedNotes : undefined,
    };
  }

  /**
   * Instant zero-network model snapshot for ultra-fast CLI/TUI cold start (<2ms).
   * Returns cached remote models when warm, else enriched built-in fallback models for the provider format.
   */
  listModelsCached(provider: ProviderProfile): ModelDescriptor[] {
    const cached = this.cache.get(provider.id);
    if (cached && cached.models.length > 0) {
      return cached.models.map((m) => this.enrichModel(m, provider));
    }
    const fallback = FALLBACK_MODELS[provider.format];
    if (fallback && fallback.length > 0) {
      return fallback.map((m) => this.enrichModel({ ...m, providerId: provider.id }, provider));
    }
    return [];
  }

  async listModels(provider: ProviderProfile, forceRefresh = false): Promise<ModelDescriptor[]> {
    const cached = this.cache.get(provider.id);
    if (!forceRefresh && cached && Date.now() - cached.fetchedAt < 60_000) {
      return cached.models.map((m) => this.enrichModel(m, provider));
    }

    const base = provider.baseUrl.trim().replace(/\/+$/, "");
    const key = provider.chatGptAuth?.accessToken || provider.apiKey;
    const headers: Record<string, string> = {};
    for (const h of provider.extraHeaders ?? []) {
      if (h.name.trim()) headers[h.name.trim()] = h.value;
    }

    try {
      if (provider.format === "PERPLEXITY") {
        const models = FALLBACK_MODELS.PERPLEXITY.map((m) => this.enrichModel({ ...m, providerId: provider.id }, provider));
        this.cache.set(provider.id, { fetchedAt: Date.now(), models });
        return models;
      }

      if (provider.format === "GEMINI") {
        if (key) headers["x-goog-api-key"] = key;
        const res = await this.http.fetchWithTimeout(`${base}/models?pageSize=100`, {
          method: "GET",
          headers,
          timeoutMs: TIMEOUT_STATUS_MS,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { models?: Array<{ name: string; displayName?: string; inputTokenLimit?: number }> };
        const models: ModelDescriptor[] = (data.models ?? [])
          .filter((m) => /gemini|gemma|imagen|veo/i.test(m.name))
          .map((m) => {
            const id = m.name.replace(/^models\//, "");
            return this.enrichModel(
              {
                id,
                name: m.displayName || id,
                providerId: provider.id,
                contextWindow: m.inputTokenLimit,
                ...inferTraits(id),
              },
              provider,
            );
          });
        this.cache.set(provider.id, { fetchedAt: Date.now(), models });
        return models;
      }

      if (provider.format === "ANTHROPIC") {
        if (key) headers["x-api-key"] = key;
        headers["anthropic-version"] = "2023-06-01";
        const res = await this.http.fetchWithTimeout(`${base}/models`, {
          method: "GET",
          headers,
          timeoutMs: TIMEOUT_STATUS_MS,
        });
        if (!res.ok) {
          return FALLBACK_MODELS.ANTHROPIC.map((m) => this.enrichModel({ ...m, providerId: provider.id }, provider));
        }
        const data = (await res.json()) as { data?: Array<{ id: string; display_name?: string }> };
        const models: ModelDescriptor[] = (data.data ?? []).map((m) =>
          this.enrichModel(
            {
              id: m.id,
              name: m.display_name || m.id,
              providerId: provider.id,
              ...inferTraits(m.id),
            },
            provider,
          ),
        );
        const finalList =
          models.length > 0
            ? models
            : FALLBACK_MODELS.ANTHROPIC.map((m) => this.enrichModel({ ...m, providerId: provider.id }, provider));
        this.cache.set(provider.id, { fetchedAt: Date.now(), models: finalList });
        return finalList;
      }

      // OpenAI-compatible (OpenAI, DeepSeek, OpenRouter, Venice, Featherless, Ollama, LM Studio, llama.cpp, vLLM, God Mode)
      if (key) headers.Authorization = `Bearer ${key}`;
      const res = await this.http.fetchWithTimeout(`${base}/models`, {
        method: "GET",
        headers,
        timeoutMs: TIMEOUT_STATUS_MS,
      });
      if (!res.ok) {
        if (provider.format === "DEEPSEEK") {
          return FALLBACK_MODELS.DEEPSEEK.map((m) => this.enrichModel({ ...m, providerId: provider.id }, provider));
        }
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as { data?: Array<Record<string, unknown>> };
      const models: ModelDescriptor[] = (data.data ?? []).map((m) => {
        const id = String(m.id ?? "");
        const caps = m.capabilities as Record<string, unknown> | undefined;
        return this.enrichModel(
          {
            id,
            name: String(m.name ?? id),
            providerId: provider.id,
            ownedBy: typeof m.owned_by === "string" ? m.owned_by : undefined,
            contextWindow: typeof m.context_length === "number" ? m.context_length : undefined,
            ...inferTraits(id),
            ...(caps
              ? {
                  vision: Boolean(caps.vision),
                  reasoning: Boolean(caps.reasoning),
                  webSearch: Boolean(caps.web_search),
                }
              : {}),
            tier: typeof m.tier === "string" ? m.tier : undefined,
          },
          provider,
        );
      });
      this.cache.set(provider.id, { fetchedAt: Date.now(), models });
      return models;
    } catch {
      const fallback = FALLBACK_MODELS[provider.format];
      return fallback ? fallback.map((m) => this.enrichModel({ ...m, providerId: provider.id }, provider)) : [];
    }
  }

  /**
   * Auto-discovers local LLM servers (Ollama, LM Studio, llama.cpp, vLLM, TabbyAPI, KoboldCpp) on localhost.
   */
  async detectLocalServers(): Promise<Array<{ name: string; baseUrl: string; models: string[] }>> {
    const candidates = [
      { name: "Ollama (Local)", baseUrl: "http://127.0.0.1:11434/v1" },
      { name: "LM Studio (Local)", baseUrl: "http://127.0.0.1:1234/v1" },
      { name: "llama.cpp Server", baseUrl: "http://127.0.0.1:8080/v1" },
      { name: "vLLM (Local)", baseUrl: "http://127.0.0.1:8000/v1" },
      { name: "TabbyAPI (Local)", baseUrl: "http://127.0.0.1:5000/v1" },
      { name: "KoboldCpp (Local)", baseUrl: "http://127.0.0.1:5001/v1" },
    ];
    const found: Array<{ name: string; baseUrl: string; models: string[] }> = [];
    await Promise.all(
      candidates.map(async (c) => {
        try {
          const res = await this.http.fetchWithTimeout(`${c.baseUrl}/models`, {
            method: "GET",
            timeoutMs: Math.min(2_500, TIMEOUT_HEALTH_MS),
          });
          if (!res.ok) return;
          const data = (await res.json()) as { data?: Array<{ id?: string }> };
          const models = (data.data ?? []).map((m) => String(m.id ?? "")).filter(Boolean);
          found.push({ name: c.name, baseUrl: c.baseUrl, models });
        } catch {
          // server not running
        }
      }),
    );
    return found;
  }

  async startChatGptDeviceCode(): Promise<{
    userCode: string;
    verificationUrl: string;
    deviceAuthId: string;
    intervalSeconds: number;
  }> {
    const res = await this.http.fetchWithTimeout("https://auth.openai.com/api/accounts/deviceauth/usercode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: "app_EMoamEEZ73f0CkXaXp7hrann" }),
      timeoutMs: TIMEOUT_STATUS_MS,
    });
    if (!res.ok) throw new Error(`ChatGPT device sign-in unavailable (HTTP ${res.status})`);
    const body = (await res.json()) as Record<string, unknown>;
    return {
      userCode: String(body.user_code ?? body.usercode ?? ""),
      verificationUrl: "https://auth.openai.com/codex/device",
      deviceAuthId: String(body.device_auth_id ?? ""),
      intervalSeconds: Math.max(3, Number(body.interval ?? 5)),
    };
  }

  async pollChatGptDeviceAuth(deviceAuthId: string, userCode: string, intervalSeconds: number): Promise<ChatGptAuth> {
    const deadline = Date.now() + 10 * 60 * 1000;
    while (Date.now() < deadline) {
      const res = await this.http.fetchWithTimeout("https://auth.openai.com/api/accounts/deviceauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ device_auth_id: deviceAuthId, user_code: userCode }),
        timeoutMs: TIMEOUT_STATUS_MS,
      });
      if (res.status === 403 || res.status === 404) {
        await new Promise((r) => setTimeout(r, intervalSeconds * 1000));
        continue;
      }
      if (!res.ok) throw new Error(`Device token exchange HTTP ${res.status}`);
      const grant = (await res.json()) as { authorization_code: string; code_verifier: string };
      const form = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: "app_EMoamEEZ73f0CkXaXp7hrann",
        code: grant.authorization_code,
        code_verifier: grant.code_verifier,
        redirect_uri: "https://auth.openai.com/deviceauth/callback",
      });
      const tokRes = await this.http.fetchWithTimeout("https://auth.openai.com/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        timeoutMs: TIMEOUT_STATUS_MS,
      });
      if (!tokRes.ok) throw new Error(`OAuth token HTTP ${tokRes.status}`);
      const tok = (await tokRes.json()) as { access_token: string; refresh_token: string; expires_in?: number };
      return {
        accessToken: tok.access_token,
        refreshToken: tok.refresh_token,
        expiresAt: Date.now() + Number(tok.expires_in ?? 3600) * 1000,
      };
    }
    throw new Error("ChatGPT sign-in timed out");
  }
}
