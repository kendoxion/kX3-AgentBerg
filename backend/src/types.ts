export interface GatewayEnv {
  DB?: D1Database;
  RATE_LIMIT_KV?: KVNamespace;

  // Vars (wrangler.jsonc)
  APP_LATEST_VERSION?: string;
  APP_RELEASE_URL?: string;
  APP_APK_URL?: string;
  DEFAULT_RPM_LIMIT?: string;
  DEFAULT_DAILY_TOKEN_QUOTA?: string;

  // Secrets (wrangler secret put / .dev.vars)
  JWT_SECRET?: string;
  ADMIN_TOKEN?: string;
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  GEMINI_API_KEY?: string;
  PERPLEXITY_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  ELEVENLABS_API_KEY?: string;
  TAVILY_API_KEY?: string;
  BRAVE_API_KEY?: string;
}

export interface AuthClaims {
  sub: string;
  label: string;
  rpm: number;
  dailyQuota: number;
  type: "access" | "refresh";
  iat: number;
  exp: number;
}

export interface ModelDescriptor {
  id: string;
  object: "model";
  owned_by: string;
  provider: UpstreamProvider;
  upstream_model: string;
  capabilities: {
    vision: boolean;
    reasoning: boolean;
    web_search: boolean;
    citations: boolean;
  };
  tier: "fast" | "balanced" | "reasoning" | "research";
}

export type UpstreamProvider =
  | "perplexity"
  | "openai"
  | "anthropic"
  | "gemini"
  | "openrouter";

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
  date?: string;
}
