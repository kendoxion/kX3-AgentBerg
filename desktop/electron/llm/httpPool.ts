import dns from "node:dns";
import net from "node:net";
import type { NetworkSettings } from "../../shared/types/settings";
import { LOCAL_BYPASS_RULES } from "../network/vpnManager";

export const TIMEOUT_HEALTH_MS = 8_000;
export const TIMEOUT_STATUS_MS = 12_000;
export const TIMEOUT_PROBE_MS = 25_000;
export const TIMEOUT_AUDIO_MS = 45_000;
export const TIMEOUT_STREAM_MS = 300_000;

// Prevent Node 24 undici 250ms IPv6 Happy-Eyeballs "TypeError: fetch failed" on Windows
try {
  dns.setDefaultResultOrder("ipv4first");
  if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === "function") {
    net.setDefaultAutoSelectFamilyAttemptTimeout(2500);
  }
} catch {
  // ignore in restricted environments
}

function getElectronModule(): {
  app?: { isReady: () => boolean; configureHostResolver?: (opts: Record<string, unknown>) => Promise<void> | void };
  net?: { fetch: typeof fetch };
  session?: { defaultSession?: { setProxy: (cfg: Record<string, unknown>) => Promise<void> | void } };
} | null {
  if (!process.versions?.electron) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("electron") as ReturnType<typeof getElectronModule>;
  } catch {
    return null;
  }
}

function getNativeFetch(): typeof fetch {
  const el = getElectronModule();
  if (el?.app?.isReady() && typeof el.net?.fetch === "function") {
    return el.net.fetch.bind(el.net);
  }
  return globalThis.fetch;
}

function formatFetchError(err: unknown): Error {
  if (!(err instanceof Error)) return new Error(String(err));
  const cause = (err as Error & { cause?: { code?: string; message?: string; errors?: Array<{ code?: string }> } }).cause;
  if (cause) {
    const details =
      cause.code ||
      cause.message ||
      (Array.isArray(cause.errors) ? cause.errors.map((e) => e.code).filter(Boolean).join(",") : "");
    if (details && !err.message.includes(details)) {
      return new Error(`${err.message} (${details})`);
    }
  }
  return err;
}

function isTransientNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === "AbortError") return false;
  const msg = `${err.message} ${String((err as Error & { cause?: { code?: string; message?: string } }).cause?.code ?? "")} ${String((err as Error & { cause?: { message?: string } }).cause?.message ?? "")}`.toLowerCase();
  return (
    msg.includes("fetch failed") ||
    msg.includes("connect_timeout") ||
    msg.includes("connect timeout") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("eai_again") ||
    msg.includes("err_connection_reset") ||
    msg.includes("err_network_changed") ||
    msg.includes("socket")
  );
}

/**
 * Resilient fetch using Electron's Chromium net.fetch when available, with IPv4-first DNS
 * and automatic retry on transient Windows/Node-undici "TypeError: fetch failed" errors.
 */
export async function resilientFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const maxAttempts = 3;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (init?.signal?.aborted) {
      throw init.signal.reason instanceof Error ? init.signal.reason : new Error("Aborted");
    }
    try {
      const fn = getNativeFetch();
      const normalizedInput = input instanceof URL ? input.toString() : input;
      return await fn(normalizedInput as Parameters<typeof fetch>[0], init);
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts && isTransientNetworkError(err) && !init?.signal?.aborted) {
        await new Promise((r) => setTimeout(r, attempt * 450));
        continue;
      }
      throw formatFetchError(err);
    }
  }
  throw formatFetchError(lastErr);
}

/**
 * Network configuration watcher with distinctUntilChanged semantics (AUDIT F1 fix),
 * real Electron session proxy + DoH wiring, VPN proxy override, and HTTP/2 origin pre-warming.
 */
export class HttpPool {
  private lastKey = "";
  private config: NetworkSettings = { dohEnabled: false, dohUrl: "", proxyUrl: "" };
  private vpnProxyOverride: string | null = null;
  private rebuildCount = 0;
  private readonly prewarmedOrigins = new Set<string>();

  updateSettings(next: NetworkSettings): boolean {
    const key = `${next.dohEnabled}|${next.dohUrl.trim()}|${next.proxyUrl.trim()}|${this.vpnProxyOverride ?? ""}`;
    if (key === this.lastKey) return false;
    this.lastKey = key;
    this.config = { ...next };
    this.rebuildCount++;
    this.applyToRuntimeSession();
    return true;
  }

  setVpnProxyOverride(proxyUrl: string | null): void {
    const next = proxyUrl?.trim() || null;
    if (next === this.vpnProxyOverride) return;
    this.vpnProxyOverride = next;
    this.lastKey = "";
    this.updateSettings(this.config);
  }

  getEffectiveProxyUrl(): string | null {
    return this.vpnProxyOverride || this.config.proxyUrl.trim() || null;
  }

  private applyToRuntimeSession(): void {
    const el = getElectronModule();
    if (!el?.app?.isReady()) return;

    const effectiveProxy = this.getEffectiveProxyUrl();
    const bypass = LOCAL_BYPASS_RULES.join(";");

    if (el.session?.defaultSession?.setProxy) {
      try {
        const res = effectiveProxy
          ? el.session.defaultSession.setProxy({
              mode: "fixed_servers",
              proxyRules: effectiveProxy,
              proxyBypassRules: bypass,
            })
          : el.session.defaultSession.setProxy({ mode: "system" });
        void Promise.resolve(res).catch(() => undefined);
      } catch {
        // ignore proxy configuration failures
      }
    }

    if (typeof el.app.configureHostResolver === "function") {
      try {
        const res =
          this.config.dohEnabled && this.config.dohUrl.trim()
            ? el.app.configureHostResolver({
                secureDnsMode: "secure",
                secureDnsServers: [this.config.dohUrl.trim()],
              })
            : el.app.configureHostResolver({ secureDnsMode: "automatic" });
        void Promise.resolve(res).catch(() => undefined);
      } catch {
        // ignore host resolver configuration failures
      }
    }
  }

  /**
   * Performs a fire-and-forget TCP/TLS/HTTP2 connection pre-warm to slash TTFT on first prompt.
   */
  prewarmOrigin(baseUrl: string): void {
    try {
      const origin = new URL(baseUrl).origin;
      if (origin.includes("127.0.0.1") || origin.includes("localhost")) return;
      if (this.prewarmedOrigins.has(origin)) return;
      this.prewarmedOrigins.add(origin);
      void this.fetchWithTimeout(origin, { method: "HEAD", timeoutMs: 4_000 }).catch(() => undefined);
    } catch {
      // ignore invalid url
    }
  }

  getRebuildCount(): number {
    return this.rebuildCount;
  }

  getConfig(): NetworkSettings {
    return { ...this.config };
  }

  async fetch(url: string, init: RequestInit = {}, timeoutMs = TIMEOUT_STATUS_MS): Promise<Response> {
    return this.fetchWithTimeout(url, { ...init, timeoutMs });
  }

  async fetchWithTimeout(
    url: string,
    init: RequestInit & { timeoutMs?: number; externalSignal?: AbortSignal } = {},
  ): Promise<Response> {
    const timeoutMs = init.timeoutMs ?? TIMEOUT_STATUS_MS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeoutMs}ms`)), timeoutMs);

    const onExternalAbort = () => controller.abort(init.externalSignal?.reason ?? new Error("Aborted"));
    if (init.externalSignal) {
      if (init.externalSignal.aborted) {
        clearTimeout(timer);
        throw new Error("Aborted");
      }
      init.externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }

    try {
      const { timeoutMs: _t, externalSignal: _s, ...fetchInit } = init;
      return await resilientFetch(url, { ...fetchInit, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      init.externalSignal?.removeEventListener("abort", onExternalAbort);
    }
  }
}
