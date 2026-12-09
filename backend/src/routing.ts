import type { GatewayEnv, ModelDescriptor, UpstreamProvider } from "./types.js";

const CATALOG: ModelDescriptor[] = [
  {
    id: "kx3/auto",
    object: "model",
    owned_by: "kx3ag",
    provider: "perplexity",
    upstream_model: "sonar-pro",
    capabilities: { vision: true, reasoning: true, web_search: true, citations: true },
    tier: "balanced",
  },
  {
    id: "perplexity/sonar",
    object: "model",
    owned_by: "perplexity",
    provider: "perplexity",
    upstream_model: "sonar",
    capabilities: { vision: true, reasoning: false, web_search: true, citations: true },
    tier: "fast",
  },
  {
    id: "perplexity/sonar-pro",
    object: "model",
    owned_by: "perplexity",
    provider: "perplexity",
    upstream_model: "sonar-pro",
    capabilities: { vision: true, reasoning: false, web_search: true, citations: true },
    tier: "balanced",
  },
  {
    id: "perplexity/sonar-reasoning-pro",
    object: "model",
    owned_by: "perplexity",
    provider: "perplexity",
    upstream_model: "sonar-reasoning-pro",
    capabilities: { vision: true, reasoning: true, web_search: true, citations: true },
    tier: "reasoning",
  },
  {
    id: "perplexity/sonar-deep-research",
    object: "model",
    owned_by: "perplexity",
    provider: "perplexity",
    upstream_model: "sonar-deep-research",
    capabilities: { vision: false, reasoning: true, web_search: true, citations: true },
    tier: "research",
  },
  {
    id: "openai/gpt-4.1-mini",
    object: "model",
    owned_by: "openai",
    provider: "openai",
    upstream_model: "gpt-4.1-mini",
    capabilities: { vision: true, reasoning: false, web_search: false, citations: false },
    tier: "fast",
  },
  {
    id: "openai/gpt-4.1",
    object: "model",
    owned_by: "openai",
    provider: "openai",
    upstream_model: "gpt-4.1",
    capabilities: { vision: true, reasoning: false, web_search: false, citations: false },
    tier: "balanced",
  },
  {
    id: "openai/o4-mini",
    object: "model",
    owned_by: "openai",
    provider: "openai",
    upstream_model: "o4-mini",
    capabilities: { vision: true, reasoning: true, web_search: false, citations: false },
    tier: "reasoning",
  },
  {
    id: "gemini/gemini-3.8-flash",
    object: "model",
    owned_by: "google",
    provider: "gemini",
    upstream_model: "gemini-3.8-flash",
    capabilities: { vision: true, reasoning: true, web_search: false, citations: false },
    tier: "reasoning",
  },
  {
    id: "gemini/gemini-3.5-flash",
    object: "model",
    owned_by: "google",
    provider: "gemini",
    upstream_model: "gemini-3.5-flash",
    capabilities: { vision: true, reasoning: true, web_search: false, citations: false },
    tier: "balanced",
  },
  {
    id: "gemini/gemini-3.5-flash-lite",
    object: "model",
    owned_by: "google",
    provider: "gemini",
    upstream_model: "gemini-3.5-flash-lite",
    capabilities: { vision: true, reasoning: false, web_search: false, citations: false },
    tier: "fast",
  },
  {
    id: "openrouter/auto",
    object: "model",
    owned_by: "openrouter",
    provider: "openrouter",
    upstream_model: "openrouter/auto",
    capabilities: { vision: true, reasoning: true, web_search: false, citations: false },
    tier: "balanced",
  },
];

export function hasProviderKey(env: GatewayEnv, provider: UpstreamProvider): boolean {
  switch (provider) {
    case "perplexity":
      return Boolean(env.PERPLEXITY_API_KEY);
    case "openai":
      return Boolean(env.OPENAI_API_KEY);
    case "anthropic":
      return Boolean(env.ANTHROPIC_API_KEY);
    case "gemini":
      return Boolean(env.GEMINI_API_KEY);
    case "openrouter":
      return Boolean(env.OPENROUTER_API_KEY);
  }
}

export function catalogModels(): ModelDescriptor[] {
  return CATALOG.filter((m) => m.id !== "kx3/auto");
}

export function availableModels(env: GatewayEnv): ModelDescriptor[] {
  const configured = CATALOG.filter((m) => m.id !== "kx3/auto" && hasProviderKey(env, m.provider));
  if (configured.length === 0) return [];
  const autoEntry = CATALOG[0]!;
  return [autoEntry, ...configured];
}

export function targetForDescriptor(env: GatewayEnv, descriptor: ModelDescriptor): RouteTarget | null {
  return buildTarget(env, descriptor.provider, descriptor.upstream_model);
}

export interface RouteTarget {
  provider: UpstreamProvider;
  url: string;
  apiKey: string;
  model: string;
  extraHeaders?: Record<string, string>;
}

function buildTarget(env: GatewayEnv, provider: UpstreamProvider, model: string): RouteTarget | null {
  switch (provider) {
    case "perplexity":
      if (!env.PERPLEXITY_API_KEY) return null;
      return {
        provider,
        url: "https://api.perplexity.ai/chat/completions",
        apiKey: env.PERPLEXITY_API_KEY,
        model,
      };
    case "openai":
      if (!env.OPENAI_API_KEY) return null;
      return {
        provider,
        url: "https://api.openai.com/v1/chat/completions",
        apiKey: env.OPENAI_API_KEY,
        model,
      };
    case "gemini":
      if (!env.GEMINI_API_KEY) return null;
      return {
        provider,
        url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        apiKey: env.GEMINI_API_KEY,
        model,
      };
    case "openrouter":
      if (!env.OPENROUTER_API_KEY) return null;
      return {
        provider,
        url: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: env.OPENROUTER_API_KEY,
        model,
        extraHeaders: {
          "HTTP-Referer": "https://github.com/kendoxion/kX3-AgentBerg",
          "X-Title": "InvokerKX3",
        },
      };
    case "anthropic":
      // Anthropic native messages handled via OpenRouter fallback if requested through OpenAI-compatible path
      if (!env.OPENROUTER_API_KEY) return null;
      return {
        provider: "openrouter",
        url: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: env.OPENROUTER_API_KEY,
        model: model.includes("/") ? model : `anthropic/${model}`,
        extraHeaders: {
          "HTTP-Referer": "https://github.com/kendoxion/kX3-AgentBerg",
          "X-Title": "InvokerKX3",
        },
      };
  }
}

const LIVE_QUERY_HINT = /\b(today|latest|news|weather|price|stock|current|202[5-9]|сегодня|новости|погода|курс|сейчас|актуальн)/i;
const REASONING_HINT = /\b(code|debug|architecture|proof|algorithm|refactor|kotlin|rust|sql|код|баг|архитектур|оптимиз|докажи)/i;

export function resolveRouteChain(
  env: GatewayEnv,
  requestedModel: string,
  lastUserText: string,
): RouteTarget[] {
  const candidates: RouteTarget[] = [];
  const pushUnique = (t: RouteTarget | null) => {
    if (t && !candidates.some((c) => c.provider === t.provider && c.model === t.model)) {
      candidates.push(t);
    }
  };

  if (requestedModel === "kx3/auto" || requestedModel === "auto") {
    if (LIVE_QUERY_HINT.test(lastUserText)) {
      pushUnique(buildTarget(env, "perplexity", "sonar-pro"));
      pushUnique(buildTarget(env, "perplexity", "sonar"));
    } else if (REASONING_HINT.test(lastUserText)) {
      pushUnique(buildTarget(env, "gemini", "gemini-3.8-flash"));
      pushUnique(buildTarget(env, "openai", "o4-mini"));
      pushUnique(buildTarget(env, "perplexity", "sonar-reasoning-pro"));
    }
    pushUnique(buildTarget(env, "gemini", "gemini-3.5-flash"));
    pushUnique(buildTarget(env, "gemini", "gemini-3.5-flash-lite"));
    pushUnique(buildTarget(env, "openai", "gpt-4.1-mini"));
    pushUnique(buildTarget(env, "perplexity", "sonar"));
    pushUnique(buildTarget(env, "openrouter", "openrouter/auto"));
    return candidates;
  }

  const matched = CATALOG.find((m) => m.id === requestedModel || m.upstream_model === requestedModel);
  if (matched) {
    pushUnique(buildTarget(env, matched.provider, matched.upstream_model));
  } else if (requestedModel.startsWith("perplexity/")) {
    pushUnique(buildTarget(env, "perplexity", requestedModel.slice("perplexity/".length)));
  } else if (requestedModel.startsWith("openai/")) {
    pushUnique(buildTarget(env, "openai", requestedModel.slice("openai/".length)));
  } else if (requestedModel.startsWith("gemini/")) {
    pushUnique(buildTarget(env, "gemini", requestedModel.slice("gemini/".length)));
  } else if (requestedModel.startsWith("openrouter/")) {
    pushUnique(buildTarget(env, "openrouter", requestedModel.slice("openrouter/".length)));
  } else if (requestedModel.startsWith("sonar")) {
    pushUnique(buildTarget(env, "perplexity", requestedModel));
  } else {
    pushUnique(buildTarget(env, "openrouter", requestedModel));
    pushUnique(buildTarget(env, "openai", requestedModel));
  }

  // Automatic failover chain on 429 / 5xx
  pushUnique(buildTarget(env, "openrouter", "openrouter/auto"));
  pushUnique(buildTarget(env, "gemini", "gemini-3.5-flash"));
  pushUnique(buildTarget(env, "gemini", "gemini-3.5-flash-lite"));
  pushUnique(buildTarget(env, "openai", "gpt-4.1-mini"));
  pushUnique(buildTarget(env, "perplexity", "sonar"));
  return candidates;
}
