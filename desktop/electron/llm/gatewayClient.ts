import type { GatewayProbeReport, GatewayStatusReport, GatewayUser, UpstreamModelHealth } from "../../shared/types/harness";
import { HttpPool, TIMEOUT_HEALTH_MS, TIMEOUT_PROBE_MS, TIMEOUT_STATUS_MS } from "./httpPool";

export interface GatewayExchangeSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: GatewayUser;
}

export interface GatewaySearchResponse {
  provider: string;
  answer?: string;
  results: Array<{ title: string; url: string; snippet: string; date?: string }>;
}

export interface SyncSnapshotRecord {
  ciphertext: string;
  checksum: string;
  version: number;
  updated_at: number;
}

function cleanBase(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function mapUser(raw: Record<string, unknown> | undefined): GatewayUser {
  return {
    id: String(raw?.id ?? ""),
    label: String(raw?.label ?? ""),
    rpmLimit: Number(raw?.rpm_limit ?? 60),
    dailyTokenQuota: Number(raw?.daily_token_quota ?? 500_000),
    dailyTokensUsed: Number(raw?.daily_tokens_used ?? 0),
  };
}

function mapModelHealth(raw: Record<string, unknown>): UpstreamModelHealth {
  return {
    id: String(raw.id ?? ""),
    provider: String(raw.provider ?? ""),
    upstreamModel: String(raw.upstream_model ?? ""),
    tier: String(raw.tier ?? ""),
    configured: Boolean(raw.configured),
    status: (raw.status as UpstreamModelHealth["status"]) ?? "unconfigured",
    httpStatus: raw.http_status != null ? Number(raw.http_status) : null,
    latencyMs: raw.latency_ms != null ? Number(raw.latency_ms) : null,
    error: typeof raw.error === "string" ? raw.error : null,
  };
}

export class Kx3GatewayClient {
  constructor(private readonly http: HttpPool) {}

  async pingHealth(baseUrl: string): Promise<{ ok: boolean; latencyMs: number; version?: string }> {
    const t0 = Date.now();
    try {
      const res = await this.http.fetchWithTimeout(`${cleanBase(baseUrl)}/health`, {
        method: "GET",
        timeoutMs: TIMEOUT_HEALTH_MS,
      });
      const latencyMs = Date.now() - t0;
      if (!res.ok) return { ok: false, latencyMs };
      const data = (await res.json()) as { status?: string; version?: string };
      return { ok: data.status === "ok", latencyMs, version: data.version };
    } catch {
      return { ok: false, latencyMs: Date.now() - t0 };
    }
  }

  async exchangeAccessKey(baseUrl: string, accessKey: string): Promise<GatewayExchangeSession> {
    const res = await this.http.fetchWithTimeout(`${cleanBase(baseUrl)}/v1/auth/exchange`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ access_key: accessKey.trim() }),
      timeoutMs: TIMEOUT_STATUS_MS,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const err = (data.error as Record<string, unknown> | undefined)?.message;
      throw new Error(typeof err === "string" ? err : `HTTP ${res.status}`);
    }
    return {
      accessToken: String(data.access_token ?? ""),
      refreshToken: String(data.refresh_token ?? ""),
      expiresIn: Number(data.expires_in ?? 86_400),
      user: mapUser(data.user as Record<string, unknown> | undefined),
    };
  }

  async refreshAccessToken(baseUrl: string, refreshToken: string): Promise<{ accessToken: string; expiresIn: number }> {
    const res = await this.http.fetchWithTimeout(`${cleanBase(baseUrl)}/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      timeoutMs: TIMEOUT_STATUS_MS,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new Error(`Refresh failed (HTTP ${res.status})`);
    return {
      accessToken: String(data.access_token ?? ""),
      expiresIn: Number(data.expires_in ?? 86_400),
    };
  }

  async fetchStatus(baseUrl: string, token: string): Promise<GatewayStatusReport> {
    const t0 = Date.now();
    const res = await this.http.fetchWithTimeout(`${cleanBase(baseUrl)}/v1/status`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      timeoutMs: TIMEOUT_STATUS_MS,
    });
    if (!res.ok) throw new Error(`Gateway status HTTP ${res.status}`);
    const data = (await res.json()) as Record<string, unknown>;
    const rawModels = Array.isArray(data.models) ? (data.models as Array<Record<string, unknown>>) : [];
    return {
      online: Boolean(data.online),
      service: String(data.service ?? "kx3ag-gateway"),
      version: String(data.version ?? ""),
      timestamp: Number(data.timestamp ?? Date.now()),
      latencyMs: Date.now() - t0,
      user: mapUser(data.user as Record<string, unknown> | undefined),
      providers: (data.providers as Record<string, boolean>) ?? {},
      models: rawModels.map(mapModelHealth),
    };
  }

  async probeModels(baseUrl: string, token: string): Promise<GatewayProbeReport> {
    const res = await this.http.fetchWithTimeout(`${cleanBase(baseUrl)}/v1/models/probe`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      timeoutMs: TIMEOUT_PROBE_MS,
    });
    if (!res.ok) throw new Error(`Probe failed HTTP ${res.status}`);
    const data = (await res.json()) as Record<string, unknown>;
    const rawModels = Array.isArray(data.models) ? (data.models as Array<Record<string, unknown>>) : [];
    return {
      probedAt: Number(data.probed_at ?? Date.now()),
      durationMs: Number(data.duration_ms ?? 0),
      workingCount: Number(data.working_count ?? 0),
      failedCount: Number(data.failed_count ?? 0),
      models: rawModels.map(mapModelHealth),
    };
  }

  async search(baseUrl: string, token: string, query: string, count = 5): Promise<GatewaySearchResponse> {
    const res = await this.http.fetchWithTimeout(`${cleanBase(baseUrl)}/v1/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query, count }),
      timeoutMs: 20_000,
    });
    if (!res.ok) throw new Error(`Gateway /v1/search HTTP ${res.status}`);
    return (await res.json()) as GatewaySearchResponse;
  }

  async pullSyncSnapshot(baseUrl: string, token: string): Promise<SyncSnapshotRecord | null> {
    const res = await this.http.fetchWithTimeout(`${cleanBase(baseUrl)}/v1/sync/snapshot`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      timeoutMs: TIMEOUT_STATUS_MS,
    });
    if (!res.ok) throw new Error(`Sync pull HTTP ${res.status}`);
    const data = (await res.json()) as { snapshot: SyncSnapshotRecord | null };
    return data.snapshot ?? null;
  }

  async pushSyncSnapshot(baseUrl: string, token: string, ciphertext: string, checksum: string, version = 1): Promise<void> {
    const res = await this.http.fetchWithTimeout(`${cleanBase(baseUrl)}/v1/sync/snapshot`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ciphertext, checksum, version }),
      timeoutMs: TIMEOUT_STATUS_MS,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Sync push HTTP ${res.status}: ${txt.slice(0, 120)}`);
    }
  }
}
