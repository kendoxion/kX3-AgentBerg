import dns from "node:dns";
import net from "node:net";
import type { NetworkSettings } from "../../shared/types/settings";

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

function getNativeFetch(): typeof fetch {
  if (process.versions?.electron) {
    try {
      // Electron's Chromium net.fetch honors Windows WinHTTP proxy, VPN split-tunnels, OS TLS roots, and IPv4/IPv6 failover
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electron = require("electron") as { app?: { isReady: () => boolean }; net?: { fetch: typeof fetch } };
      if (electron.app?.isReady() && typeof electron.net?.fetch === "function") {
        return electron.net.fetch.bind(electron.net);
      }
    } catch {
      // fall back to global fetch
    }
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
      return await fn(input as Parameters<typeof fetch>[0], init);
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
 * Network configuration watcher with distinctUntilChanged semantics (AUDIT F1 fix)
 * and strict per-endpoint bounded timeouts (AUDIT F2 fix).
 */
export class HttpPool {
  private lastKey = "";
  private config: NetworkSettings = { dohEnabled: false, dohUrl: "", proxyUrl: "" };
  private rebuildCount = 0;

  updateSettings(next: NetworkSettings): boolean {
    const key = `${next.dohEnabled}|${next.dohUrl.trim()}|${next.proxyUrl.trim()}`;
    if (key === this.lastKey) return false;
    this.lastKey = key;
    this.config = { ...next };
    this.rebuildCount++;
    return true;
  }

  getRebuildCount(): number {
    return this.rebuildCount;
  }

  getConfig(): NetworkSettings {
    return { ...this.config };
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
