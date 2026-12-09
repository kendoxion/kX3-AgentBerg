import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  generateSecureToken,
  sha256Hex,
  signJwt,
  timingSafeEqualString,
  verifyJwt,
} from "./crypto.js";
import { checkDailyQuota, checkRateLimit, recordUsage } from "./ratelimit.js";
import { availableModels, catalogModels, hasProviderKey, resolveRouteChain, targetForDescriptor } from "./routing.js";
import type { AuthClaims, GatewayEnv, SearchResultItem } from "./types.js";

type Variables = {
  auth: AuthClaims;
};

const ACCESS_TTL_SECONDS = 60 * 60 * 24; // 24h
const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 30; // 30d
const DEFAULT_APP_VERSION = "1.5.0";
const MAX_SYNC_SNAPSHOT_BYTES = 2 * 1024 * 1024; // 2 MB cap for D1 snapshot ciphertext
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

function logJson(event: string, data: Record<string, unknown>) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), event, ...data }));
}

function runBackground(c: { executionCtx?: { waitUntil: (p: Promise<unknown>) => void } }, task: Promise<unknown>) {
  try {
    c.executionCtx?.waitUntil(task);
  } catch {
    // Unit-test or standalone Node fetch runtimes do not expose Cloudflare ExecutionContext
    void task.catch(() => undefined);
  }
}

function estimatePromptTokens(messages: unknown): number {
  if (!Array.isArray(messages)) return 0;
  let chars = 0;
  for (const item of messages) {
    const content = (item as { content?: unknown } | undefined)?.content;
    if (typeof content === "string") {
      chars += content.length;
    } else if (Array.isArray(content)) {
      for (const part of content) {
        const text = (part as { text?: unknown } | undefined)?.text;
        if (typeof text === "string") chars += text.length;
      }
    }
  }
  return Math.max(0, Math.ceil(chars / 4));
}

function defaultRpm(env: GatewayEnv): number {
  return Number.parseInt(env.DEFAULT_RPM_LIMIT ?? "60", 10) || 60;
}

function defaultDailyQuota(env: GatewayEnv): number {
  return Number.parseInt(env.DEFAULT_DAILY_TOKEN_QUOTA ?? "500000", 10) || 500_000;
}

function extractLastUserText(messages: unknown): string {
  if (!Array.isArray(messages)) return "";
  for (let i = messages.length - 1; i >= 0; i--) {
    const item = messages[i] as { role?: string; content?: unknown } | undefined;
    if (item?.role === "user") {
      if (typeof item.content === "string") return item.content;
      if (Array.isArray(item.content)) {
        return item.content
          .map((part) => (typeof (part as { text?: unknown })?.text === "string" ? (part as { text: string }).text : ""))
          .join(" ");
      }
    }
  }
  return "";
}

export function createApp() {
  const app = new Hono<{ Bindings: GatewayEnv; Variables: Variables }>();

  app.use(
    "*",
    cors({
      origin: "*",
      allowHeaders: ["Authorization", "Content-Type", "X-Kx3-Admin-Token"],
      allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    }),
  );

  app.get("/health", (c) =>
    c.json({
      status: "ok",
      service: "kx3ag-gateway",
      version: c.env.APP_LATEST_VERSION ?? DEFAULT_APP_VERSION,
    }),
  );

  app.get("/v1/app/update", (c) => {
    const version = c.env.APP_LATEST_VERSION ?? DEFAULT_APP_VERSION;
    const pageUrl = c.env.APP_RELEASE_URL ?? "https://github.com/kendoxion/kX3-AgentBerg/releases/latest";
    const apkUrl = c.env.APP_APK_URL || null;
    return c.json({
      tag_name: `v${version}`,
      html_url: pageUrl,
      assets: apkUrl ? [{ name: "InvokerKX3.apk", browser_download_url: apkUrl }] : [],
    });
  });

  // Exchange personal access key for signed JWT access + refresh tokens
  app.post("/v1/auth/exchange", async (c) => {
    const jwtSecret = c.env.JWT_SECRET;
    if (!jwtSecret) {
      return c.json({ error: { message: "Gateway JWT_SECRET is not configured" } }, 503);
    }
    const body = await c.req.json<{ access_key?: string }>().catch(() => ({} as { access_key?: string }));
    const accessKey = body.access_key?.trim();
    if (!accessKey) {
      return c.json({ error: { message: "access_key is required" } }, 400);
    }

    let userId: string | null = null;
    let label = "member";
    let rpm = defaultRpm(c.env);
    let dailyQuota = defaultDailyQuota(c.env);

    // Allow ADMIN_TOKEN as a bootstrap personal key when D1 isn't populated yet
    if (c.env.ADMIN_TOKEN && (await timingSafeEqualString(accessKey, c.env.ADMIN_TOKEN))) {
      userId = "owner";
      label = "owner";
    } else if (c.env.DB) {
      const hash = await sha256Hex(accessKey);
      const row = await c.env.DB.prepare(
        "SELECT id, label, rpm_limit, daily_token_quota, revoked FROM access_keys WHERE key_hash = ?",
      )
        .bind(hash)
        .first<{ id: string; label: string; rpm_limit: number; daily_token_quota: number; revoked: number }>();

      if (row && row.revoked === 0) {
        userId = row.id;
        label = row.label;
        rpm = row.rpm_limit;
        dailyQuota = row.daily_token_quota;
      }
    }

    if (!userId) {
      return c.json({ error: { message: "Invalid or revoked access key" } }, 401);
    }

    const now = Math.floor(Date.now() / 1000);
    const accessToken = await signJwt(
      { sub: userId, label, rpm, dailyQuota, type: "access", iat: now, exp: now + ACCESS_TTL_SECONDS },
      jwtSecret,
    );
    const refreshToken = await signJwt(
      { sub: userId, label, rpm, dailyQuota, type: "refresh", iat: now, exp: now + REFRESH_TTL_SECONDS },
      jwtSecret,
    );

    logJson("auth.exchange", { userId, label });
    return c.json({
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: "Bearer",
      expires_in: ACCESS_TTL_SECONDS,
      user: { id: userId, label, rpm_limit: rpm, daily_token_quota: dailyQuota },
    });
  });

  app.post("/v1/auth/refresh", async (c) => {
    const jwtSecret = c.env.JWT_SECRET;
    if (!jwtSecret) return c.json({ error: { message: "Gateway JWT_SECRET is not configured" } }, 503);
    const body = await c.req.json<{ refresh_token?: string }>().catch(() => ({} as { refresh_token?: string }));
    const claims = body.refresh_token ? await verifyJwt(body.refresh_token, jwtSecret) : null;
    if (!claims || claims.type !== "refresh") {
      return c.json({ error: { message: "Invalid or expired refresh token" } }, 401);
    }

    let label = claims.label;
    let rpm = claims.rpm;
    let dailyQuota = claims.dailyQuota;

    // Verify D1 key revocation & pick up updated limits before minting a new access token
    if (c.env.DB && claims.sub !== "owner") {
      const row = await c.env.DB.prepare(
        "SELECT label, rpm_limit, daily_token_quota, revoked FROM access_keys WHERE id = ?",
      )
        .bind(claims.sub)
        .first<{ label: string; rpm_limit: number; daily_token_quota: number; revoked: number }>();
      if (!row || row.revoked !== 0) {
        return c.json({ error: { message: "Access key has been revoked" } }, 401);
      }
      label = row.label;
      rpm = row.rpm_limit;
      dailyQuota = row.daily_token_quota;
    }

    const now = Math.floor(Date.now() / 1000);
    const accessToken = await signJwt(
      {
        sub: claims.sub,
        label,
        rpm,
        dailyQuota,
        type: "access",
        iat: now,
        exp: now + ACCESS_TTL_SECONDS,
      },
      jwtSecret,
    );
    return c.json({ access_token: accessToken, token_type: "Bearer", expires_in: ACCESS_TTL_SECONDS });
  });

  // Admin key management (protected by constant-time ADMIN_TOKEN)
  app.post("/v1/admin/keys", async (c) => {
    const adminToken = c.env.ADMIN_TOKEN;
    const provided = c.req.header("X-Kx3-Admin-Token") ?? "";
    if (!adminToken || !(await timingSafeEqualString(provided, adminToken))) {
      return c.json({ error: { message: "Unauthorized" } }, 401);
    }
    if (!c.env.DB) {
      return c.json({ error: { message: "D1 database binding DB is not configured" } }, 503);
    }
    const body = await c.req
      .json<{ label?: string; rpm_limit?: number; daily_token_quota?: number }>()
      .catch(() => ({} as { label?: string; rpm_limit?: number; daily_token_quota?: number }));

    const id = crypto.randomUUID();
    const rawKey = generateSecureToken("kx3");
    const keyHash = await sha256Hex(rawKey);
    const label = body.label?.trim() || "user";
    const rpm = body.rpm_limit ?? defaultRpm(c.env);
    const quota = body.daily_token_quota ?? defaultDailyQuota(c.env);

    await c.env.DB.prepare(
      "INSERT INTO access_keys (id, key_hash, label, rpm_limit, daily_token_quota, revoked, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)",
    )
      .bind(id, keyHash, label, rpm, quota, Date.now())
      .run();

    logJson("admin.key_created", { id, label, rpm, quota });
    return c.json({ id, label, access_key: rawKey, rpm_limit: rpm, daily_token_quota: quota }, 201);
  });

  app.delete("/v1/admin/keys/:id", async (c) => {
    const adminToken = c.env.ADMIN_TOKEN;
    const provided = c.req.header("X-Kx3-Admin-Token") ?? "";
    if (!adminToken || !(await timingSafeEqualString(provided, adminToken))) {
      return c.json({ error: { message: "Unauthorized" } }, 401);
    }
    if (!c.env.DB) return c.json({ error: { message: "D1 database not configured" } }, 503);
    await c.env.DB.prepare("UPDATE access_keys SET revoked = 1 WHERE id = ?").bind(c.req.param("id")).run();
    return c.json({ ok: true });
  });

  // Bearer auth middleware for protected /v1/* endpoints
  app.use("/v1/*", async (c, next) => {
    const path = c.req.path;
    if (
      path.startsWith("/v1/auth/") ||
      path.startsWith("/v1/admin/") ||
      path === "/v1/app/update"
    ) {
      return next();
    }

    const authHeader = c.req.header("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      return c.json({ error: { message: "Missing Bearer token" } }, 401);
    }

    let claims: AuthClaims | null = null;
    if (c.env.JWT_SECRET) {
      claims = await verifyJwt(token, c.env.JWT_SECRET);
    }

    // Also allow direct raw access keys for OpenAI-compatible client compatibility
    if (!claims && c.env.ADMIN_TOKEN && (await timingSafeEqualString(token, c.env.ADMIN_TOKEN))) {
      const now = Math.floor(Date.now() / 1000);
      claims = {
        sub: "owner",
        label: "owner",
        rpm: defaultRpm(c.env),
        dailyQuota: defaultDailyQuota(c.env),
        type: "access",
        iat: now,
        exp: now + 3600,
      };
    } else if (!claims && c.env.DB) {
      const hash = await sha256Hex(token);
      const row = await c.env.DB.prepare(
        "SELECT id, label, rpm_limit, daily_token_quota, revoked FROM access_keys WHERE key_hash = ?",
      )
        .bind(hash)
        .first<{ id: string; label: string; rpm_limit: number; daily_token_quota: number; revoked: number }>();
      if (row && row.revoked === 0) {
        const now = Math.floor(Date.now() / 1000);
        claims = {
          sub: row.id,
          label: row.label,
          rpm: row.rpm_limit,
          dailyQuota: row.daily_token_quota,
          type: "access",
          iat: now,
          exp: now + 3600,
        };
      }
    }

    if (!claims || claims.type !== "access") {
      return c.json({ error: { message: "Invalid or expired token" } }, 401);
    }

    const rl = await checkRateLimit(c.env.RATE_LIMIT_KV, claims.sub, claims.rpm);
    c.header("X-RateLimit-Remaining", String(rl.remaining));
    c.header("X-RateLimit-Reset", String(rl.resetAt));
    if (!rl.allowed) {
      return c.json({ error: { message: "Rate limit exceeded, retry shortly" } }, 429);
    }

    c.set("auth", claims);
    return next();
  });

  app.get("/v1/config", async (c) => {
    const auth = c.get("auth");
    const quota = await checkDailyQuota(c.env.DB, auth.sub, auth.dailyQuota);
    const models = availableModels(c.env);
    return c.json({
      user: {
        id: auth.sub,
        label: auth.label,
        rpm_limit: auth.rpm,
        daily_token_quota: auth.dailyQuota,
        daily_tokens_used: quota.used,
      },
      recommended_model: models[0]?.id ?? null,
      features: {
        perplexity_sonar: Boolean(c.env.PERPLEXITY_API_KEY),
        web_search_proxy: Boolean(c.env.PERPLEXITY_API_KEY || c.env.TAVILY_API_KEY || c.env.BRAVE_API_KEY),
        voice_proxy: Boolean(c.env.OPENAI_API_KEY || c.env.ELEVENLABS_API_KEY),
        cloud_sync: Boolean(c.env.DB),
      },
      app: {
        latest_version: c.env.APP_LATEST_VERSION ?? DEFAULT_APP_VERSION,
        release_url: c.env.APP_RELEASE_URL ?? "https://github.com/kendoxion/kX3-AgentBerg/releases/latest",
      },
    });
  });

  app.get("/v1/models", (c) => {
    const models = availableModels(c.env);
    c.header("Cache-Control", "private, max-age=60");
    return c.json({ object: "list", data: models });
  });

  // Full Backend Control Center status: provider configuration, quotas, and catalog overview
  app.get("/v1/status", async (c) => {
    const auth = c.get("auth");
    const quota = await checkDailyQuota(c.env.DB, auth.sub, auth.dailyQuota);
    const providers: Record<string, boolean> = {
      gemini: Boolean(c.env.GEMINI_API_KEY),
      perplexity: Boolean(c.env.PERPLEXITY_API_KEY),
      openai: Boolean(c.env.OPENAI_API_KEY),
      anthropic: Boolean(c.env.ANTHROPIC_API_KEY),
      openrouter: Boolean(c.env.OPENROUTER_API_KEY),
      tavily: Boolean(c.env.TAVILY_API_KEY),
      brave: Boolean(c.env.BRAVE_API_KEY),
      elevenlabs: Boolean(c.env.ELEVENLABS_API_KEY),
    };
    const models = catalogModels().map((m) => {
      const configured = hasProviderKey(c.env, m.provider);
      return {
        id: m.id,
        provider: m.provider,
        upstream_model: m.upstream_model,
        tier: m.tier,
        configured,
        status: configured ? "ready" : "unconfigured",
        http_status: null as number | null,
        latency_ms: null as number | null,
        error: configured ? null : "API key secret not configured on Worker",
      };
    });
    return c.json({
      online: true,
      service: "kx3ag-gateway",
      version: c.env.APP_LATEST_VERSION ?? DEFAULT_APP_VERSION,
      timestamp: Date.now(),
      user: {
        id: auth.sub,
        label: auth.label,
        rpm_limit: auth.rpm,
        daily_token_quota: auth.dailyQuota,
        daily_tokens_used: quota.used,
      },
      providers,
      models,
    });
  });

  // Active live probe of every upstream model (returns working / failed / unconfigured + latency_ms)
  app.post("/v1/models/probe", async (c) => {
    const startedAll = Date.now();
    const descriptors = catalogModels();
    const results = await Promise.all(
      descriptors.map(async (m) => {
        const target = targetForDescriptor(c.env, m);
        if (!target) {
          return {
            id: m.id,
            provider: m.provider,
            upstream_model: m.upstream_model,
            tier: m.tier,
            configured: false,
            status: "unconfigured",
            http_status: null as number | null,
            latency_ms: null as number | null,
            error: "No API key secret configured",
          };
        }
        const t0 = Date.now();
        try {
          const probeBody: Record<string, unknown> = {
            model: target.model,
            messages: [{ role: "user", content: "ok" }],
            max_tokens: 16,
            stream: true,
          };
          if (m.capabilities.reasoning && target.provider === "gemini") {
            probeBody.reasoning_effort = "low";
          }
          const res = await fetch(target.url, {
            method: "POST",
            signal: AbortSignal.timeout(10_000),
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${target.apiKey}`,
              ...(target.extraHeaders ?? {}),
            },
            body: JSON.stringify(probeBody),
          });
          const latency = Date.now() - t0;
          if (res.ok) {
            await res.body?.cancel().catch(() => undefined);
            return {
              id: m.id,
              provider: m.provider,
              upstream_model: m.upstream_model,
              tier: m.tier,
              configured: true,
              status: "working",
              http_status: res.status,
              latency_ms: latency,
              error: null as string | null,
            };
          }
          const bodyText = await res.text().catch(() => "");
          const cleanErr = bodyText.replace(/\s+/g, " ").trim().slice(0, 140) || `HTTP ${res.status}`;
          return {
            id: m.id,
            provider: m.provider,
            upstream_model: m.upstream_model,
            tier: m.tier,
            configured: true,
            status: "failed",
            http_status: res.status,
            latency_ms: latency,
            error: cleanErr,
          };
        } catch (err) {
          return {
            id: m.id,
            provider: m.provider,
            upstream_model: m.upstream_model,
            tier: m.tier,
            configured: true,
            status: "failed",
            http_status: null as number | null,
            latency_ms: Date.now() - t0,
            error: err instanceof Error ? err.message.slice(0, 120) : "Probe request failed",
          };
        }
      }),
    );

    const workingCount = results.filter((r) => r.status === "working").length;
    const failedCount = results.filter((r) => r.status === "failed").length;
    logJson("models.probe", { total: results.length, workingCount, failedCount, durationMs: Date.now() - startedAll });
    return c.json({
      probed_at: Date.now(),
      duration_ms: Date.now() - startedAll,
      working_count: workingCount,
      failed_count: failedCount,
      models: results,
    });
  });

  // Zero-buffer SSE streaming chat completions proxy with smart routing + failover
  app.post("/v1/chat/completions", async (c) => {
    const auth = c.get("auth");
    const quota = await checkDailyQuota(c.env.DB, auth.sub, auth.dailyQuota);
    if (!quota.allowed) {
      return c.json({ error: { message: "Daily token quota exceeded" } }, 429);
    }

    const payload = await c.req.json<Record<string, unknown>>().catch(() => null);
    if (!payload || typeof payload.model !== "string") {
      return c.json({ error: { message: "Invalid JSON body: model is required" } }, 400);
    }

    const lastUserText = extractLastUserText(payload.messages);
    const chain = resolveRouteChain(c.env, payload.model, lastUserText);
    if (chain.length === 0) {
      return c.json({ error: { message: "No upstream provider API keys configured on gateway" } }, 503);
    }

    let lastStatus = 502;
    let lastErrorText = "Upstream provider failed";

    for (const target of chain) {
      const forwardedBody: Record<string, unknown> = { ...payload, model: target.model };
      // Request usage stats on OpenAI-compatible SSE streams when supported
      if (forwardedBody.stream === true && target.provider === "openai" && !forwardedBody.stream_options) {
        forwardedBody.stream_options = { include_usage: true };
      }

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${target.apiKey}`,
        ...(target.extraHeaders ?? {}),
      };

      let upstream: Response;
      try {
        upstream = await fetch(target.url, {
          method: "POST",
          signal: AbortSignal.timeout(90_000),
          headers,
          body: JSON.stringify(forwardedBody),
        });
      } catch (err) {
        logJson("proxy.network_error", { provider: target.provider, error: String(err) });
        continue;
      }

      if (!upstream.ok && RETRYABLE_STATUSES.has(upstream.status)) {
        lastStatus = upstream.status;
        lastErrorText = await upstream.text().catch(() => `HTTP ${upstream.status}`);
        logJson("proxy.failover", { provider: target.provider, status: upstream.status });
        continue;
      }

      const contentType = upstream.headers.get("content-type") ?? "application/json";
      logJson("proxy.chat", {
        userId: auth.sub,
        provider: target.provider,
        model: target.model,
        status: upstream.status,
        stream: Boolean(forwardedBody.stream),
      });

      // Stream directly without buffering in Worker memory
      if (forwardedBody.stream === true || contentType.includes("text/event-stream")) {
        const estPromptTokens = estimatePromptTokens(payload.messages);
        runBackground(c, recordUsage(c.env, auth.sub, `${target.provider}/${target.model}`, estPromptTokens, 0));
        return new Response(upstream.body, {
          status: upstream.status,
          headers: {
            "Content-Type": contentType,
            "Cache-Control": "no-cache",
            "X-Kx3-Provider": target.provider,
            "X-Kx3-Model": target.model,
          },
        });
      }

      // For non-streaming JSON responses, record exact token usage asynchronously
      const responseClone = upstream.clone();
      runBackground(
        c,
        responseClone
          .json<{ usage?: { prompt_tokens?: number; completion_tokens?: number } }>()
          .then((data) =>
            recordUsage(
              c.env,
              auth.sub,
              `${target.provider}/${target.model}`,
              data.usage?.prompt_tokens ?? estimatePromptTokens(payload.messages),
              data.usage?.completion_tokens ?? 0,
            ),
          )
          .catch(() => undefined),
      );

      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          "Content-Type": contentType,
          "X-Kx3-Provider": target.provider,
          "X-Kx3-Model": target.model,
        },
      });
    }

    return c.json({ error: { message: lastErrorText } }, lastStatus as 502);
  });

  // Server-side web search proxy (Tavily -> Brave -> Perplexity Sonar) with failover + timeouts
  app.post("/v1/search", async (c) => {
    const body = await c.req
      .json<{ query?: string; count?: number; recency?: string }>()
      .catch(() => ({} as { query?: string; count?: number; recency?: string }));
    const query = body.query?.trim();
    if (!query) return c.json({ error: { message: "query is required" } }, 400);
    const count = Math.min(Math.max(body.count ?? 5, 1), 10);
    const hasAnyKey = Boolean(c.env.TAVILY_API_KEY || c.env.BRAVE_API_KEY || c.env.PERPLEXITY_API_KEY);
    if (!hasAnyKey) {
      return c.json({ error: { message: "No search provider key configured on gateway" } }, 503);
    }

    if (c.env.TAVILY_API_KEY) {
      try {
        const res = await fetch("https://api.tavily.com/search", {
          method: "POST",
          signal: AbortSignal.timeout(15_000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ api_key: c.env.TAVILY_API_KEY, query, max_results: count }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            results?: Array<{ title?: string; url?: string; content?: string }>;
          };
          const results: SearchResultItem[] = (data.results ?? []).map((r) => ({
            title: r.title ?? "",
            url: r.url ?? "",
            snippet: r.content ?? "",
          }));
          return c.json({ provider: "tavily", results });
        }
        await res.body?.cancel().catch(() => undefined);
      } catch (err) {
        logJson("search.provider_error", { provider: "tavily", error: String(err) });
      }
    }

    if (c.env.BRAVE_API_KEY) {
      try {
        const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}`;
        const res = await fetch(url, {
          signal: AbortSignal.timeout(15_000),
          headers: { Accept: "application/json", "X-Subscription-Token": c.env.BRAVE_API_KEY },
        });
        if (res.ok) {
          const data = (await res.json()) as {
            web?: { results?: Array<{ title?: string; url?: string; description?: string }> };
          };
          const results: SearchResultItem[] = (data.web?.results ?? []).map((r) => ({
            title: r.title ?? "",
            url: r.url ?? "",
            snippet: r.description ?? "",
          }));
          return c.json({ provider: "brave", results });
        }
        await res.body?.cancel().catch(() => undefined);
      } catch (err) {
        logJson("search.provider_error", { provider: "brave", error: String(err) });
      }
    }

    if (c.env.PERPLEXITY_API_KEY) {
      try {
        const res = await fetch("https://api.perplexity.ai/chat/completions", {
          method: "POST",
          signal: AbortSignal.timeout(15_000),
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${c.env.PERPLEXITY_API_KEY}`,
          },
          body: JSON.stringify({
            model: "sonar",
            messages: [{ role: "user", content: query }],
            ...(body.recency ? { search_recency_filter: body.recency } : {}),
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            search_results?: Array<{ title?: string; url?: string; date?: string; snippet?: string }>;
            citations?: string[];
          };
          const results: SearchResultItem[] =
            data.search_results && data.search_results.length > 0
              ? data.search_results.slice(0, count).map((r) => ({
                  title: r.title ?? r.url ?? "",
                  url: r.url ?? "",
                  snippet: r.snippet ?? "",
                  date: r.date,
                }))
              : (data.citations ?? []).slice(0, count).map((url, idx) => ({
                  title: `Source ${idx + 1}`,
                  url,
                  snippet: data.choices?.[0]?.message?.content ?? "",
                }));
          return c.json({
            provider: "perplexity",
            answer: data.choices?.[0]?.message?.content ?? "",
            results,
          });
        }
        await res.body?.cancel().catch(() => undefined);
      } catch (err) {
        logJson("search.provider_error", { provider: "perplexity", error: String(err) });
      }
    }

    return c.json({ error: { message: "All upstream search providers failed or timed out" } }, 502);
  });

  // Audio STT / TTS pass-through proxies with timeout + clean error mapping
  app.post("/v1/audio/transcriptions", async (c) => {
    if (!c.env.OPENAI_API_KEY) {
      return c.json({ error: { message: "OPENAI_API_KEY not configured for transcriptions" } }, 503);
    }
    const contentType = c.req.header("Content-Type") ?? "";
    try {
      const upstream = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        signal: AbortSignal.timeout(45_000),
        headers: {
          Authorization: `Bearer ${c.env.OPENAI_API_KEY}`,
          ...(contentType ? { "Content-Type": contentType } : {}),
        },
        body: c.req.raw.body,
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { "Content-Type": upstream.headers.get("content-type") ?? "application/json" },
      });
    } catch (err) {
      logJson("audio.transcription_error", { error: String(err) });
      return c.json({ error: { message: "Audio transcription upstream timed out or failed" } }, 502);
    }
  });

  app.post("/v1/audio/speech", async (c) => {
    if (!c.env.OPENAI_API_KEY) {
      return c.json({ error: { message: "OPENAI_API_KEY not configured for speech" } }, 503);
    }
    try {
      const upstream = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        signal: AbortSignal.timeout(45_000),
        headers: {
          Authorization: `Bearer ${c.env.OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: c.req.raw.body,
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { "Content-Type": upstream.headers.get("content-type") ?? "audio/mpeg" },
      });
    } catch (err) {
      logJson("audio.speech_error", { error: String(err) });
      return c.json({ error: { message: "Audio speech upstream timed out or failed" } }, 502);
    }
  });

  // Encrypted E2EE sync snapshot (server stores opaque client-encrypted ciphertext only)
  app.get("/v1/sync/snapshot", async (c) => {
    if (!c.env.DB) return c.json({ error: { message: "Cloud sync DB not configured" } }, 503);
    const auth = c.get("auth");
    const row = await c.env.DB.prepare(
      "SELECT ciphertext, checksum, version, updated_at FROM sync_snapshots WHERE user_id = ?",
    )
      .bind(auth.sub)
      .first<{ ciphertext: string; checksum: string; version: number; updated_at: number }>();
    if (!row) return c.json({ snapshot: null });
    return c.json({ snapshot: row });
  });

  app.put("/v1/sync/snapshot", async (c) => {
    if (!c.env.DB) return c.json({ error: { message: "Cloud sync DB not configured" } }, 503);
    const auth = c.get("auth");
    const body = await c.req
      .json<{ ciphertext?: string; checksum?: string; version?: number }>()
      .catch(() => ({} as { ciphertext?: string; checksum?: string; version?: number }));
    if (!body.ciphertext || !body.checksum) {
      return c.json({ error: { message: "ciphertext and checksum are required" } }, 400);
    }
    if (body.ciphertext.length > MAX_SYNC_SNAPSHOT_BYTES) {
      return c.json({ error: { message: "Snapshot payload exceeds 2 MB limit" } }, 413);
    }
    const now = Date.now();
    const version = body.version ?? 1;
    await c.env.DB.prepare(
      `INSERT INTO sync_snapshots (user_id, ciphertext, checksum, version, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         ciphertext = excluded.ciphertext,
         checksum = excluded.checksum,
         version = excluded.version,
         updated_at = excluded.updated_at`,
    )
      .bind(auth.sub, body.ciphertext, body.checksum, version, now)
      .run();
    return c.json({ ok: true, version, updated_at: now });
  });

  return app;
}

const app = createApp();
export default app;
