/**
 * Cross-session Token, Cache & Cost Analytics engine.
 * Ported directly from Android APK `data/usage/UsageStats.kt`.
 */

export type UsagePeriod = "day" | "week" | "month" | "all";

export interface UsageRowRecord {
  modelId: string | null;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  costUsd: number | null;
  createdAt: number;
}

export interface ModelUsageShare {
  modelId: string;
  replies: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  totalTokens: number;
  costUsd: number;
}

export interface GlobalUsageSummary {
  period: UsagePeriod;
  replies: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  totalTokens: number;
  cacheHitPct: number | null;
  costUsd: number;
  models: ModelUsageShare[];
}

export function periodStartTimestamp(period: UsagePeriod, nowMs = Date.now()): number {
  const DAY_MS = 86_400_000;
  switch (period) {
    case "day":
      return nowMs - DAY_MS;
    case "week":
      return nowMs - 7 * DAY_MS;
    case "month":
      return nowMs - 30 * DAY_MS;
    case "all":
      return 0;
  }
}

export function summarizeGlobalUsage(
  rows: UsageRowRecord[],
  period: UsagePeriod,
  nowMs = Date.now(),
): GlobalUsageSummary {
  const since = periodStartTimestamp(period, nowMs);
  const filtered = rows.filter((r) => r.createdAt >= since && r.createdAt <= nowMs + 60_000);

  let inputTokens = 0;
  let outputTokens = 0;
  let cachedTokens = 0;
  let costUsd = 0;

  const byModel = new Map<string, ModelUsageShare>();

  for (const r of filtered) {
    const inp = Math.max(0, r.promptTokens || 0);
    const out = Math.max(0, r.completionTokens || 0);
    const cached = Math.min(inp, Math.max(0, r.cachedTokens || 0));
    const cost = typeof r.costUsd === "number" && Number.isFinite(r.costUsd) && r.costUsd > 0 ? r.costUsd : 0;

    inputTokens += inp;
    outputTokens += out;
    cachedTokens += cached;
    costUsd += cost;

    const rawId = r.modelId?.trim() || "unknown";
    const key = rawId.includes("/") ? rawId.slice(rawId.lastIndexOf("/") + 1) : rawId;
    const existing = byModel.get(key);
    if (existing) {
      existing.replies += 1;
      existing.inputTokens += inp;
      existing.outputTokens += out;
      existing.cachedTokens += cached;
      existing.totalTokens += inp + out;
      existing.costUsd += cost;
    } else {
      byModel.set(key, {
        modelId: key,
        replies: 1,
        inputTokens: inp,
        outputTokens: out,
        cachedTokens: cached,
        totalTokens: inp + out,
        costUsd: cost,
      });
    }
  }

  const models = Array.from(byModel.values()).sort(
    (a, b) => b.costUsd - a.costUsd || b.totalTokens - a.totalTokens,
  );
  const cacheHitPct =
    inputTokens > 0 ? Math.min(100, Math.round((cachedTokens / inputTokens) * 1000) / 10) : null;

  return {
    period,
    replies: filtered.length,
    inputTokens,
    outputTokens,
    cachedTokens,
    totalTokens: inputTokens + outputTokens,
    cacheHitPct,
    costUsd,
    models,
  };
}
