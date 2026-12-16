import crypto from "node:crypto";
import http from "node:http";
import type { OAuthClientProvider, OAuthDiscoveryState } from "@modelcontextprotocol/sdk/client/auth.js";
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import type { McpOAuthSession } from "../../shared/types/settings";
import { resilientFetch } from "../llm/httpPool";

export class OAuthSignInRequiredError extends Error {
  constructor(message = "Требуется OAuth-авторизация — нажмите «Войти (OAuth)»") {
    super(message);
    this.name = "OAuthSignInRequiredError";
  }
}

export interface DesktopOAuthProviderOptions {
  initialSession?: McpOAuthSession | null;
  redirectUrl?: string;
  interactive?: boolean;
  stateToken?: string;
  onAuthorizeRedirect?: (url: URL) => void | Promise<void>;
  onSessionUpdate?: (session: McpOAuthSession | null) => void;
}

export interface DesktopOAuthProviderHandle {
  provider: OAuthClientProvider;
  getSession: () => McpOAuthSession | null;
}

/**
 * Implements `@modelcontextprotocol/sdk`'s `OAuthClientProvider` (RFC 9728 + RFC 8414 + RFC 7591 DCR + PKCE S256).
 * In non-interactive mode (background sync/reconnect), silent `refresh_token` refresh works automatically,
 * while interactive browser redirects throw `OAuthSignInRequiredError` instead of popping unsolicited windows.
 */
export function createMcpOAuthProvider(opts: DesktopOAuthProviderOptions): DesktopOAuthProviderHandle {
  let session: McpOAuthSession | null = opts.initialSession ? { ...opts.initialSession } : null;
  let verifier = "";
  let discoveryCache: OAuthDiscoveryState | undefined;

  const effectiveRedirectUrl = opts.redirectUrl || session?.redirectUri || "http://127.0.0.1/oauth/callback";

  const emitUpdate = () => {
    opts.onSessionUpdate?.(session ? { ...session } : null);
  };

  const clientMetadata: OAuthClientMetadata = {
    client_name: "InvokerKX3 Desktop",
    redirect_uris: [effectiveRedirectUrl],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };

  const provider: OAuthClientProvider = {
    get redirectUrl() {
      return effectiveRedirectUrl;
    },
    get clientMetadata() {
      return clientMetadata;
    },
    state() {
      return opts.stateToken ?? crypto.randomBytes(24).toString("base64url");
    },
    clientInformation(): OAuthClientInformationMixed | undefined {
      if (!session?.clientId) return undefined;
      return {
        client_id: session.clientId,
        ...(session.clientSecret ? { client_secret: session.clientSecret } : {}),
        ...(session.clientIdIssuedAt != null ? { client_id_issued_at: session.clientIdIssuedAt } : {}),
        ...(session.clientSecretExpiresAt != null ? { client_secret_expires_at: session.clientSecretExpiresAt } : {}),
        ...(session.issuer ? { issuer: session.issuer } : {}),
      } as OAuthClientInformationMixed;
    },
    saveClientInformation(info: OAuthClientInformationMixed) {
      const full = info as OAuthClientInformationMixed & {
        client_secret?: string;
        client_id_issued_at?: number;
        client_secret_expires_at?: number;
        issuer?: string;
      };
      session = {
        clientId: full.client_id,
        clientSecret: full.client_secret ?? session?.clientSecret ?? null,
        clientIdIssuedAt: full.client_id_issued_at ?? session?.clientIdIssuedAt ?? null,
        clientSecretExpiresAt: full.client_secret_expires_at ?? session?.clientSecretExpiresAt ?? null,
        issuer: full.issuer ?? session?.issuer ?? null,
        tokenEndpoint: discoveryCache?.authorizationServerMetadata?.token_endpoint ?? session?.tokenEndpoint ?? "",
        accessToken: session?.accessToken ?? "",
        refreshToken: session?.refreshToken ?? null,
        tokenType: session?.tokenType ?? null,
        scope: session?.scope ?? null,
        expiresAt: session?.expiresAt ?? null,
        redirectUri: effectiveRedirectUrl,
      };
      emitUpdate();
    },
    tokens(): OAuthTokens | undefined {
      if (!session?.accessToken && !session?.refreshToken) return undefined;
      const remainingSec =
        session.expiresAt != null ? Math.max(0, Math.floor((session.expiresAt - Date.now()) / 1000)) : undefined;
      return {
        access_token: session.accessToken,
        token_type: session.tokenType || "Bearer",
        ...(session.refreshToken ? { refresh_token: session.refreshToken } : {}),
        ...(session.scope ? { scope: session.scope } : {}),
        ...(remainingSec !== undefined ? { expires_in: remainingSec } : {}),
        ...(session.issuer ? { issuer: session.issuer } : {}),
      } as OAuthTokens;
    },
    saveTokens(tokens: OAuthTokens) {
      const stamped = tokens as OAuthTokens & { issuer?: string };
      const expiresAt =
        typeof tokens.expires_in === "number" && Number.isFinite(tokens.expires_in)
          ? Date.now() + tokens.expires_in * 1000
          : session?.expiresAt ?? null;
      session = {
        clientId: session?.clientId ?? "",
        clientSecret: session?.clientSecret ?? null,
        clientIdIssuedAt: session?.clientIdIssuedAt ?? null,
        clientSecretExpiresAt: session?.clientSecretExpiresAt ?? null,
        issuer: stamped.issuer ?? session?.issuer ?? null,
        tokenEndpoint: discoveryCache?.authorizationServerMetadata?.token_endpoint ?? session?.tokenEndpoint ?? "",
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? session?.refreshToken ?? null,
        tokenType: tokens.token_type ?? "Bearer",
        scope: tokens.scope ?? session?.scope ?? null,
        expiresAt,
        redirectUri: effectiveRedirectUrl,
      };
      emitUpdate();
    },
    async redirectToAuthorization(authorizationUrl: URL) {
      if (!opts.interactive || !opts.onAuthorizeRedirect) {
        throw new OAuthSignInRequiredError();
      }
      await opts.onAuthorizeRedirect(authorizationUrl);
    },
    saveCodeVerifier(codeVerifier: string) {
      verifier = codeVerifier;
    },
    codeVerifier() {
      return verifier;
    },
    saveDiscoveryState(state: OAuthDiscoveryState) {
      discoveryCache = state;
      const tokEp = state.authorizationServerMetadata?.token_endpoint;
      if (session && tokEp && session.tokenEndpoint !== tokEp) {
        session = { ...session, tokenEndpoint: tokEp };
        emitUpdate();
      }
    },
    discoveryState() {
      return discoveryCache;
    },
    invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
      if (scope === "all") {
        session = null;
        verifier = "";
        discoveryCache = undefined;
        emitUpdate();
      } else if (scope === "tokens" && session) {
        session = { ...session, accessToken: "", refreshToken: null, expiresAt: null };
        emitUpdate();
      } else if (scope === "client" && session) {
        session = { ...session, clientId: "", clientSecret: null, clientIdIssuedAt: null, clientSecretExpiresAt: null };
        emitUpdate();
      } else if (scope === "verifier") {
        verifier = "";
      } else if (scope === "discovery") {
        discoveryCache = undefined;
      }
    },
  };

  return {
    provider,
    getSession: () => (session ? { ...session } : null),
  };
}

function renderCallbackHtml(ok: boolean, detail: string): string {
  const title = ok ? "Авторизация выполнена" : "Ошибка авторизации";
  const accent = ok ? "#34d399" : "#f87171";
  const safeDetail = detail
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<!doctype html>
<html lang="ru">
<head><meta charset="utf-8"><title>InvokerKX3 · ${title}</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09090b;color:#f4f4f5;font-family:system-ui,-apple-system,sans-serif;">
  <div style="max-width:420px;padding:28px 32px;border-radius:16px;border:1px solid rgba(255,255,255,0.12);background:#121216;text-align:center;">
    <div style="width:12px;height:12px;border-radius:999px;background:${accent};margin:0 auto 14px;"></div>
    <h1 style="margin:0 0 8px;font-size:18px;font-weight:600;">${title}</h1>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#a1a1aa;">${safeDetail}</p>
  </div>
</body>
</html>`;
}

export interface InteractiveOAuthOptions {
  openBrowser: (url: string) => void | Promise<void>;
  onCallbackComplete?: () => void;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  forceReauth?: boolean;
}

const activeOAuthAbort = new Map<string, () => void>();

/**
 * Executes a full interactive MCP OAuth 2.1 + PKCE + Dynamic Client Registration flow using a
 * temporary loopback HTTP callback server on 127.0.0.1.
 */
export async function runInteractiveMcpOAuth(
  serverUrl: string,
  existingSession: McpOAuthSession | null | undefined,
  options: InteractiveOAuthOptions,
): Promise<McpOAuthSession> {
  // Abort any previous dangling OAuth attempt for the same server URL
  activeOAuthAbort.get(serverUrl)?.();

  const { auth } = await import("@modelcontextprotocol/sdk/client/auth.js");
  const expectedState = crypto.randomBytes(24).toString("base64url");
  const timeoutMs = options.timeoutMs ?? 180_000;
  const fetchFn = (options.fetchFn ?? resilientFetch) as unknown as Parameters<typeof auth>[1]["fetchFn"];

  let settled = false;
  let resolveCode!: (code: string) => void;
  let rejectCode!: (err: Error) => void;
  const codePromise = new Promise<string>((resolve, reject) => {
    resolveCode = (code) => {
      if (settled) return;
      settled = true;
      resolve(code);
    };
    rejectCode = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
  });

  const server = http.createServer((req, res) => {
    try {
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      if (reqUrl.pathname === "/favicon.ico") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (reqUrl.pathname !== "/oauth/callback") {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
      }
      const errParam = reqUrl.searchParams.get("error");
      const errDesc = reqUrl.searchParams.get("error_description") || errParam;
      const code = reqUrl.searchParams.get("code");
      const state = reqUrl.searchParams.get("state");

      if (errParam) {
        const html = renderCallbackHtml(false, `Сервер вернул ошибку: ${errDesc}. Вы можете закрыть эту вкладку.`);
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
        rejectCode(new Error(`OAuth error: ${errDesc}`));
        return;
      }

      if (!code || state !== expectedState) {
        const html = renderCallbackHtml(false, "Некорректный OAuth state или отсутствует код авторизации.");
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
        rejectCode(new Error("OAuth callback state mismatch or missing authorization code"));
        return;
      }

      const html = renderCallbackHtml(true, "Аккаунт успешно подключён. Эту вкладку можно закрыть и вернуться в InvokerKX3.");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      options.onCallbackComplete?.();
      resolveCode(code);
    } catch (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Internal callback error");
      rejectCode(err instanceof Error ? err : new Error(String(err)));
    }
  });

  const abortThisFlow = () => {
    rejectCode(new Error("OAuth-вход перезапущен"));
    try { server.close(); } catch { /* ignore */ }
  };
  activeOAuthAbort.set(serverUrl, abortThisFlow);

  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") resolve(addr.port);
      else reject(new Error("Failed to bind local OAuth callback port"));
    });
  });

  const redirectUrl = `http://127.0.0.1:${port}/oauth/callback`;
  const timer = setTimeout(() => {
    rejectCode(new Error("Истекло время ожидания OAuth-авторизации в браузере (3 мин)."));
  }, timeoutMs);

  // If the port changed from a previously registered loopback redirect URI, re-register cleanly on the new redirect URI
  const seedSession =
    options.forceReauth || (existingSession?.redirectUri && existingSession.redirectUri !== redirectUrl)
      ? null
      : existingSession ?? null;

  let launchedUrl: URL | null = null;
  const handle = createMcpOAuthProvider({
    initialSession: seedSession,
    redirectUrl,
    interactive: true,
    stateToken: expectedState,
    onAuthorizeRedirect: async (url) => {
      launchedUrl = url;
      await options.openBrowser(url.toString());
    },
  });

  try {
    const first = await auth(handle.provider, { serverUrl, fetchFn });
    if (first === "REDIRECT") {
      if (!launchedUrl) {
        throw new Error("OAuth authorization URL was not generated");
      }
      const code = await codePromise;
      const done = await auth(handle.provider, {
        serverUrl,
        authorizationCode: code,
        fetchFn,
      });
      if (done !== "AUTHORIZED") {
        throw new Error(`OAuth token exchange did not complete (result=${done})`);
      }
    }

    const finalSession = handle.getSession();
    if (!finalSession?.accessToken) {
      throw new Error("OAuth flow finished without an access token");
    }
    return finalSession;
  } finally {
    clearTimeout(timer);
    if (activeOAuthAbort.get(serverUrl) === abortThisFlow) {
      activeOAuthAbort.delete(serverUrl);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
