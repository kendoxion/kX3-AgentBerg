import crypto from "node:crypto";

export type SetupLinkError = "INVALID_FORMAT" | "INSECURE_URL" | "INVALID_SIGNATURE";

export interface SetupDeepLinkPayload {
  gatewayUrl: string;
  accessKey: string;
  timestampSeconds: number;
  signatureHex: string;
  displayHost: string;
  maskedKey: string;
}

export type SetupLinkResult =
  | { ok: true; payload: SetupDeepLinkPayload }
  | { ok: false; error: SetupLinkError };

/**
 * Exact 1:1 port of SetupDeepLink.kt & backend/scripts/setup-link.mjs:
 *   kx3://setup?url=<ENC>&key=<ENC>&ts=<UNIX>&sig=<HMAC_SHA256_HEX64>
 *   sig = HMAC-SHA256(key = rawAccessKey, message = `${normalizedGatewayUrl}|${timestampSeconds}`).hex()
 */
export function normalizeGatewayUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, "");
}

export function computeSetupSignatureHex(gatewayUrl: string, timestampSeconds: number, accessKey: string): string {
  const cleanUrl = normalizeGatewayUrl(gatewayUrl);
  return crypto
    .createHmac("sha256", accessKey.trim())
    .update(`${cleanUrl}|${Math.floor(timestampSeconds)}`, "utf8")
    .digest("hex");
}

export function maskSecret(secret: string): string {
  const clean = secret.trim();
  if (!clean) return "••••";
  if (clean.length <= 6) return `••••${clean.slice(-2)}`;
  const prefixLen = clean.startsWith("kx3_") ? 4 : 3;
  return `${clean.slice(0, prefixLen)}••••${clean.slice(-4)}`;
}

export function looksLikeSetupLink(raw: string | null | undefined): boolean {
  return Boolean(raw && raw.trim().toLowerCase().startsWith("kx3://setup"));
}

function isLocalDebugHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "10.0.2.2" || h.endsWith(".local")) {
    return true;
  }
  const octets = h.split(".");
  if (octets.length === 4) {
    const parts = octets.map((x) => Number.parseInt(x, 10));
    if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function isAllowedGatewayUrl(normalizedUrl: string, allowDebugHttp = false): boolean {
  let parsed: URL;
  try {
    parsed = new URL(normalizedUrl);
  } catch {
    return false;
  }
  if (!parsed.hostname || parsed.username || parsed.password) return false;
  if (parsed.protocol === "https:") return true;
  if (parsed.protocol === "http:") return allowDebugHttp && isLocalDebugHost(parsed.hostname);
  return false;
}

export function parseSetupDeepLink(rawLink: string | null | undefined, allowDebugHttp = false): SetupLinkResult {
  const trimmed = (rawLink ?? "").trim();
  if (!trimmed) return { ok: false, error: "INVALID_FORMAT" };

  let uri: URL;
  try {
    uri = new URL(trimmed);
  } catch {
    return { ok: false, error: "INVALID_FORMAT" };
  }

  if (uri.protocol.toLowerCase() !== "kx3:" || uri.hostname.toLowerCase() !== "setup") {
    return { ok: false, error: "INVALID_FORMAT" };
  }

  const rawUrl = uri.searchParams.get("url")?.trim() ?? "";
  const key = uri.searchParams.get("key")?.trim() ?? "";
  const tsRaw = uri.searchParams.get("ts")?.trim() ?? "";
  const sig = uri.searchParams.get("sig")?.trim() ?? "";

  if (!rawUrl || !key || !tsRaw || !sig) {
    return { ok: false, error: "INVALID_FORMAT" };
  }

  const ts = Number.parseInt(tsRaw, 10);
  if (!Number.isFinite(ts) || ts <= 0 || String(ts) !== tsRaw) {
    return { ok: false, error: "INVALID_FORMAT" };
  }

  const normalizedUrl = normalizeGatewayUrl(rawUrl);
  if (!isAllowedGatewayUrl(normalizedUrl, allowDebugHttp)) {
    return { ok: false, error: "INSECURE_URL" };
  }

  if (!/^[0-9a-fA-F]{64}$/.test(sig)) {
    return { ok: false, error: "INVALID_SIGNATURE" };
  }

  const providedBytes = Buffer.from(sig, "hex");
  const expectedHex = computeSetupSignatureHex(normalizedUrl, ts, key);
  const expectedBytes = Buffer.from(expectedHex, "hex");

  if (providedBytes.length !== expectedBytes.length || !crypto.timingSafeEqual(providedBytes, expectedBytes)) {
    return { ok: false, error: "INVALID_SIGNATURE" };
  }

  let displayHost = normalizedUrl;
  try {
    const u = new URL(normalizedUrl);
    displayHost = u.port ? `${u.hostname}:${u.port}` : u.hostname;
  } catch {
    // keep normalizedUrl
  }

  return {
    ok: true,
    payload: {
      gatewayUrl: normalizedUrl,
      accessKey: key,
      timestampSeconds: ts,
      signatureHex: sig.toLowerCase(),
      displayHost,
      maskedKey: maskSecret(key),
    },
  };
}
