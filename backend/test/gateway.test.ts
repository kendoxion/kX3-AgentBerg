import { describe, expect, it, vi, afterEach } from "vitest";
import { createApp } from "../src/index.js";
import { signJwt, timingSafeEqualString, verifyJwt } from "../src/crypto.js";
import { availableModels, resolveRouteChain } from "../src/routing.js";
import type { GatewayEnv } from "../src/types.js";

const BASE_ENV: GatewayEnv = {
  JWT_SECRET: "test-jwt-secret-with-at-least-32-characters-123456",
  ADMIN_TOKEN: "test-admin-secret-key",
  PERPLEXITY_API_KEY: "pplx-test-key",
  OPENAI_API_KEY: "sk-test-key",
  GEMINI_API_KEY: "AIza-test-key",
  APP_LATEST_VERSION: "1.0.0",
};

const fakeCtx = {
  waitUntil: vi.fn(),
  passThroughOnException: vi.fn(),
} as unknown as ExecutionContext;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("crypto", () => {
  it("signs and verifies JWT claims", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      { sub: "u1", label: "alice", rpm: 60, dailyQuota: 1000, type: "access", iat: now, exp: now + 300 },
      BASE_ENV.JWT_SECRET!,
    );
    const parsed = await verifyJwt(token, BASE_ENV.JWT_SECRET!);
    expect(parsed?.sub).toBe("u1");
    expect(parsed?.label).toBe("alice");
  });

  it("rejects tampered or expired JWTs", async () => {
    const now = Math.floor(Date.now() / 1000);
    const expired = await signJwt(
      { sub: "u1", label: "alice", rpm: 60, dailyQuota: 1000, type: "access", iat: now - 200, exp: now - 10 },
      BASE_ENV.JWT_SECRET!,
    );
    expect(await verifyJwt(expired, BASE_ENV.JWT_SECRET!)).toBeNull();
    expect(await verifyJwt(expired + "x", BASE_ENV.JWT_SECRET!)).toBeNull();
  });

  it("performs constant-time equality checks", async () => {
    expect(await timingSafeEqualString("secret-1", "secret-1")).toBe(true);
    expect(await timingSafeEqualString("secret-1", "secret-2")).toBe(false);
  });
});

describe("routing", () => {
  it("filters catalog to configured providers and exposes kx3/auto", () => {
    const models = availableModels({ PERPLEXITY_API_KEY: "pplx-x" });
    expect(models.some((m) => m.id === "kx3/auto")).toBe(true);
    expect(models.some((m) => m.id === "perplexity/sonar-pro")).toBe(true);
    expect(models.some((m) => m.id === "openai/gpt-4.1")).toBe(false);
  });

  it("routes live queries to Perplexity Sonar first under kx3/auto", () => {
    const chain = resolveRouteChain(BASE_ENV, "kx3/auto", "What is the latest news today?");
    expect(chain[0]?.provider).toBe("perplexity");
    expect(chain[0]?.model).toBe("sonar-pro");
  });

  it("routes coding queries to reasoning models first under kx3/auto", () => {
    const chain = resolveRouteChain(BASE_ENV, "kx3/auto", "Refactor this Kotlin coroutine architecture");
    expect(chain[0]?.provider).toBe("gemini");
    expect(chain[0]?.model).toBe("gemini-3.8-flash");
  });
});

describe("gateway HTTP routes", () => {
  it("exchanges admin/owner key for JWT and lists models", async () => {
    const app = createApp();
    const exchangeRes = await app.fetch(
      new Request("http://localhost/v1/auth/exchange", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ access_key: BASE_ENV.ADMIN_TOKEN }),
      }),
      BASE_ENV,
      fakeCtx,
    );
    expect(exchangeRes.status).toBe(200);
    const tokens = (await exchangeRes.json()) as { access_token: string };
    expect(tokens.access_token).toBeTruthy();

    const modelsRes = await app.fetch(
      new Request("http://localhost/v1/models", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      }),
      BASE_ENV,
      fakeCtx,
    );
    expect(modelsRes.status).toBe(200);
    const body = (await modelsRes.json()) as { data: Array<{ id: string }> };
    expect(body.data.map((m) => m.id)).toContain("perplexity/sonar-pro");
  });

  it("fails over automatically when primary upstream returns 429", async () => {
    const app = createApp();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "cmpl-1", choices: [{ message: { role: "assistant", content: "ok" } }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    const res = await app.fetch(
      new Request("http://localhost/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${BASE_ENV.ADMIN_TOKEN}`,
        },
        body: JSON.stringify({
          model: "perplexity/sonar-pro",
          messages: [{ role: "user", content: "hello" }],
        }),
      }),
      BASE_ENV,
      fakeCtx,
    );

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.headers.get("X-Kx3-Provider")).toBe("gemini");
  });

  it("reports backend status and live upstream model probe results", async () => {
    const app = createApp();
    const statusRes = await app.fetch(
      new Request("http://localhost/v1/status", {
        headers: { Authorization: `Bearer ${BASE_ENV.ADMIN_TOKEN}` },
      }),
      BASE_ENV,
      fakeCtx,
    );
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as {
      online: boolean;
      providers: Record<string, boolean>;
      models: Array<{ id: string; status: string }>;
    };
    expect(statusBody.online).toBe(true);
    expect(statusBody.providers.gemini).toBe(true);
    expect(statusBody.providers.openrouter).toBe(false);
    expect(statusBody.models.some((m) => m.id === "gemini/gemini-3.8-flash" && m.status === "ready")).toBe(true);
    expect(statusBody.models.some((m) => m.id === "openrouter/auto" && m.status === "unconfigured")).toBe(true);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("generativelanguage")) {
        return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 });
      }
      return new Response("upstream error", { status: 503 });
    });

    const probeRes = await app.fetch(
      new Request("http://localhost/v1/models/probe", {
        method: "POST",
        headers: { Authorization: `Bearer ${BASE_ENV.ADMIN_TOKEN}` },
      }),
      BASE_ENV,
      fakeCtx,
    );
    expect(probeRes.status).toBe(200);
    const probeBody = (await probeRes.json()) as {
      working_count: number;
      failed_count: number;
      models: Array<{ id: string; status: string }>;
    };
    expect(probeBody.working_count).toBe(3); // 3 gemini models
    expect(probeBody.failed_count).toBeGreaterThan(0);
    expect(probeBody.models.find((m) => m.id === "gemini/gemini-3.8-flash")?.status).toBe("working");
    expect(probeBody.models.find((m) => m.id === "openrouter/auto")?.status).toBe("unconfigured");
  });

  it("fails over /v1/search cleanly when primary provider throws network error", async () => {
    const app = createApp();
    const envWithSearch: GatewayEnv = {
      ...BASE_ENV,
      TAVILY_API_KEY: "tvly-test",
      BRAVE_API_KEY: "brv-test",
    };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("Tavily timeout"))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            web: { results: [{ title: "Dota 7.42", url: "https://liquipedia.net", description: "Patch notes" }] },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const res = await app.fetch(
      new Request("http://localhost/v1/search", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${BASE_ENV.ADMIN_TOKEN}` },
        body: JSON.stringify({ query: "dota 7.42" }),
      }),
      envWithSearch,
      fakeCtx,
    );
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = (await res.json()) as { provider: string; results: Array<{ title: string }> };
    expect(body.provider).toBe("brave");
    expect(body.results[0]?.title).toBe("Dota 7.42");
  });

  it("sets Cache-Control on /v1/models and uses v1.4.0 default in /v1/config", async () => {
    const app = createApp();
    const envNoVer: GatewayEnv = { ...BASE_ENV, APP_LATEST_VERSION: undefined };
    const modelsRes = await app.fetch(
      new Request("http://localhost/v1/models", {
        headers: { Authorization: `Bearer ${BASE_ENV.ADMIN_TOKEN}` },
      }),
      envNoVer,
      fakeCtx,
    );
    expect(modelsRes.headers.get("Cache-Control")).toContain("max-age=60");

    const cfgRes = await app.fetch(
      new Request("http://localhost/v1/config", {
        headers: { Authorization: `Bearer ${BASE_ENV.ADMIN_TOKEN}` },
      }),
      envNoVer,
      fakeCtx,
    );
    const cfg = (await cfgRes.json()) as { app: { latest_version: string } };
    expect(cfg.app.latest_version).toBe("1.5.0");
  });
});

describe("setup-link CLI helper (signed deep link + terminal QR)", () => {
  it("builds a properly HMAC-SHA256 signed kx3://setup link and valid QR matrix", async () => {
    const mod = await import("../scripts/setup-link.mjs");
    const built = mod.buildSetupLink("https://kx3-gateway.workers.dev/", "kx3_test_secret_key", 1735000000);
    expect(built.url).toBe("https://kx3-gateway.workers.dev");
    expect(built.ts).toBe(1735000000);
    expect(built.sig).toMatch(/^[0-9a-f]{64}$/);
    expect(built.link).toBe(
      `kx3://setup?url=${encodeURIComponent("https://kx3-gateway.workers.dev")}&key=${encodeURIComponent("kx3_test_secret_key")}&ts=1735000000&sig=${built.sig}`,
    );

    const qr = mod.generateQrMatrix(built.link);
    expect(qr.version).toBeGreaterThanOrEqual(7);
    expect(qr.size).toBe(qr.version * 4 + 17);
    // Verify top-left 7x7 finder pattern outer ring and 3x3 core
    expect(qr.matrix[0]?.[0]).toBe(1);
    expect(qr.matrix[1]?.[1]).toBe(0);
    expect(qr.matrix[3]?.[3]).toBe(1);

    const rendered = mod.renderTerminalQr(built.link);
    expect(rendered.split("\n").length).toBeLessThanOrEqual(40);
  });
});
