import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { filterMcpCatalog, MCP_PLUGIN_CATALOG } from "../shared/domain/mcpCatalog";
import { groupSkillsByPack } from "../shared/domain/skillGrouping";
import {
  buildHiggsfieldMcpConfig,
  HIGGSFIELD_MCP_URL,
  isHiggsfieldMcpServer,
  McpManager,
  parseHiggsfieldModelsOutput,
} from "../electron/mcp/mcpManager";
import {
  createMcpOAuthProvider,
  OAuthSignInRequiredError,
  runInteractiveMcpOAuth,
} from "../electron/mcp/mcpOAuth";
import { SettingsStore } from "../electron/db/settingsStore";
import { createSecretVault } from "../electron/security/secretVault";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("Higgsfield AI MCP catalog, config, skill grouping & auth detection", () => {
  it("registers Higgsfield AI in MCP catalog under MEDIA with OAuth 2.1 and builds valid config", () => {
    const entry = MCP_PLUGIN_CATALOG.find((e) => e.id === "higgsfield");
    expect(entry).toBeDefined();
    expect(entry?.url).toBe(HIGGSFIELD_MCP_URL);
    expect(entry?.category).toBe("MEDIA");
    expect(entry?.auth).toBe("OAUTH");

    expect(filterMcpCatalog("higgsfield").map((e) => e.id)).toContain("higgsfield");
    expect(filterMcpCatalog("", "MEDIA").map((e) => e.id)).toContain("higgsfield");

    const cfg = buildHiggsfieldMcpConfig();
    expect(cfg.url).toBe(HIGGSFIELD_MCP_URL);
    expect(cfg.transport).toBe("streamable_http");
    expect(cfg.enabled).toBe(true);
    expect(isHiggsfieldMcpServer(cfg)).toBe(true);
  });

  it("groups higgsfield-* skills into a Higgsfield pack and detects OAuth/API key auth", () => {
    const groups = groupSkillsByPack([
      { name: "higgsfield-video", description: "Video gen", body: "", path: "/a", files: [], enabled: true, source: "local" },
      { name: "higgsfield-soul", description: "Soul image gen", body: "", path: "/b", files: [], enabled: true, source: "local" },
    ]);
    expect(groups.length).toBe(1);
    expect(groups[0].label).toBe("Higgsfield");
    expect(groups[0].isPack).toBe(true);

    const mgr = new McpManager();
    const cfg = buildHiggsfieldMcpConfig();
    expect(mgr.detectHiggsfieldAuth({ ...cfg, oauth: { clientId: "cid", tokenEndpoint: "https://higgsfield.ai/_clerk/oauth/token", accessToken: "tok_123" } }).method).toBe("oauth");
    expect(mgr.detectHiggsfieldAuth({ ...cfg, apiKey: "hf_key_abc" }).method).toBe("api_key");
  });

  it("throws OAuthSignInRequiredError in non-interactive mode instead of opening browser tabs", async () => {
    const handle = createMcpOAuthProvider({ interactive: false });
    await expect(handle.provider.redirectToAuthorization(new URL("https://higgsfield.ai/_clerk/oauth/authorize"))).rejects.toBeInstanceOf(
      OAuthSignInRequiredError,
    );
  });

  it("parses Higgsfield MCP model payloads (JSON object, flat JSON array, and Markdown bullets)", () => {
    const fromJsonObj = parseHiggsfieldModelsOutput(
      JSON.stringify({
        image: [{ id: "soul-2", name: "Soul 2", description: "Photorealistic image" }],
        video: [{ id: "seedance-2.5", name: "Seedance 2.5", description: "Cinema video" }],
      }),
      "generate",
    );
    expect(fromJsonObj.map((m) => [m.id, m.category])).toEqual([
      ["soul-2", "image"],
      ["seedance-2.5", "video"],
    ]);

    const fromMarkdown = parseHiggsfieldModelsOutput(
      "Available models:\n- `kling-2.6-pro` — High motion video\n- `nano-banana-pro` — Fast image editing",
    );
    expect(fromMarkdown.map((m) => [m.id, m.category])).toEqual([
      ["kling-2.6-pro", "video"],
      ["nano-banana-pro", "image"],
    ]);
  });

  it("reports requiresAuth=true in listHiggsfieldModels when Higgsfield MCP is not connected", async () => {
    const mgr = new McpManager();
    const snap = await mgr.listHiggsfieldModels(true);
    expect(snap.connected).toBe(false);
    expect(snap.requiresAuth).toBe(true);
    expect(snap.models).toEqual([]);
  });

  it("encrypts OAuth clientSecret, accessToken, and refreshToken via SecretVault on disk", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-hf-settings-"));
    tempDirs.push(tmp);
    const settingsPath = path.join(tmp, "settings.json");
    const vault = createSecretVault({
      isEncryptionAvailable: () => true,
      encryptString: (plain) => Buffer.from(`ENC:${plain}`, "utf8"),
      decryptString: (buf) => buf.toString("utf8").replace(/^ENC:/, ""),
    });

    const store = new SettingsStore(settingsPath, vault);
    const base = store.get();
    store.save({
      ...base,
      tools: {
        ...base.tools,
        mcpServers: [
          {
            ...buildHiggsfieldMcpConfig(),
            oauth: {
              clientId: "dcr_client_1",
              clientSecret: "super_secret_xyz",
              issuer: "https://higgsfield.ai/_clerk",
              tokenEndpoint: "https://higgsfield.ai/_clerk/oauth/token",
              accessToken: "acc_token_999",
              refreshToken: "ref_token_888",
              expiresAt: Date.now() + 3600_000,
            },
          },
        ],
      },
    });

    const rawOnDisk = fs.readFileSync(settingsPath, "utf8");
    expect(rawOnDisk).not.toContain("super_secret_xyz");
    expect(rawOnDisk).not.toContain("acc_token_999");
    expect(rawOnDisk).not.toContain("ref_token_888");

    const reloaded = new SettingsStore(settingsPath, vault).get();
    const hf = reloaded.tools.mcpServers[0];
    expect(hf.oauth?.clientSecret).toBe("super_secret_xyz");
    expect(hf.oauth?.accessToken).toBe("acc_token_999");
    expect(hf.oauth?.refreshToken).toBe("ref_token_888");
  });
});

describe("MCP OAuth 2.1 PKCE + DCR end-to-end loopback flow (Higgsfield-compatible)", () => {
  it("completes RFC 9728 discovery, RFC 7591 dynamic client registration, PKCE S256 verification, and token exchange", async () => {
    let savedChallenge = "";
    let registeredClientId = "";

    const mockAuthServer = http.createServer((req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const base = `http://127.0.0.1:${(mockAuthServer.address() as { port: number }).port}`;

      if (url.pathname.startsWith("/.well-known/oauth-protected-resource")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            resource: `${base}/mcp`,
            authorization_servers: [`${base}/_clerk`],
            scopes_supported: ["openid", "email", "offline_access"],
          }),
        );
        return;
      }

      if (url.pathname === "/.well-known/oauth-authorization-server/_clerk" || url.pathname === "/_clerk/.well-known/oauth-authorization-server") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            issuer: `${base}/_clerk`,
            authorization_endpoint: `${base}/_clerk/oauth/authorize`,
            token_endpoint: `${base}/_clerk/oauth/token`,
            registration_endpoint: `${base}/_clerk/oauth/register`,
            response_types_supported: ["code"],
            grant_types_supported: ["authorization_code", "refresh_token"],
            token_endpoint_auth_methods_supported: ["none"],
            code_challenge_methods_supported: ["S256"],
          }),
        );
        return;
      }

      if (url.pathname === "/_clerk/oauth/register" && req.method === "POST") {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { redirect_uris?: string[] };
          registeredClientId = "hf_dcr_test_client";
          res.writeHead(201, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              client_id: registeredClientId,
              redirect_uris: body.redirect_uris ?? [],
              token_endpoint_auth_method: "none",
            }),
          );
        });
        return;
      }

      if (url.pathname === "/_clerk/oauth/token" && req.method === "POST") {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          const params = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
          const code = params.get("code");
          const verifier = params.get("code_verifier") ?? "";
          const computed = crypto.createHash("sha256").update(verifier).digest("base64url");
          if (code !== "hf_auth_code_42" || computed !== savedChallenge) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "invalid_grant", error_description: "PKCE mismatch" }));
            return;
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              access_token: "hf_live_access_token",
              refresh_token: "hf_live_refresh_token",
              token_type: "Bearer",
              expires_in: 3600,
              scope: "openid email offline_access",
            }),
          );
        });
        return;
      }

      res.writeHead(404);
      res.end("not found");
    });

    const port = await new Promise<number>((resolve) => {
      mockAuthServer.listen(0, "127.0.0.1", () => {
        resolve((mockAuthServer.address() as { port: number }).port);
      });
    });

    try {
      let callbackCompleteCalled = false;
      const session = await runInteractiveMcpOAuth(`http://127.0.0.1:${port}/mcp`, null, {
        fetchFn: fetch,
        timeoutMs: 10_000,
        onCallbackComplete: () => {
          callbackCompleteCalled = true;
        },
        openBrowser: async (authUrlStr) => {
          const parsed = new URL(authUrlStr);
          expect(parsed.pathname).toBe("/_clerk/oauth/authorize");
          expect(parsed.searchParams.get("client_id")).toBe("hf_dcr_test_client");
          expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
          savedChallenge = parsed.searchParams.get("code_challenge") ?? "";
          const redirectUri = parsed.searchParams.get("redirect_uri")!;
          const state = parsed.searchParams.get("state")!;
          // Browser often requests /favicon.ico first — ensure loopback server ignores it without aborting auth
          const favRes = await fetch(new URL("/favicon.ico", redirectUri).toString());
          expect(favRes.status).toBe(204);
          const cbUrl = `${redirectUri}?code=hf_auth_code_42&state=${encodeURIComponent(state)}`;
          const cbRes = await fetch(cbUrl);
          expect(cbRes.status).toBe(200);
        },
      });

      expect(callbackCompleteCalled).toBe(true);
      expect(registeredClientId).toBe("hf_dcr_test_client");
      expect(session.clientId).toBe("hf_dcr_test_client");
      expect(session.accessToken).toBe("hf_live_access_token");
      expect(session.refreshToken).toBe("hf_live_refresh_token");
      expect(session.issuer).toBe(`http://127.0.0.1:${port}/_clerk`);
      expect(session.tokenEndpoint).toBe(`http://127.0.0.1:${port}/_clerk/oauth/token`);
      expect(session.expiresAt).toBeGreaterThan(Date.now());
    } finally {
      await new Promise<void>((resolve) => mockAuthServer.close(() => resolve()));
    }
  });
});
