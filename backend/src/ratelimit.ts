import type { GatewayEnv } from "./types.js";

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

export async function checkRateLimit(
  kv: KVNamespace | undefined,
  userId: string,
  rpmLimit: number,
): Promise<RateLimitDecision> {
  const nowSec = Math.floor(Date.now() / 1000);
  const windowBucket = Math.floor(nowSec / 60);
  const resetAt = (windowBucket + 1) * 60;

  if (!kv) {
    return { allowed: true, remaining: rpmLimit, resetAt };
  }

  const key = `rl:${userId}:${windowBucket}`;
  try {
    const raw = await kv.get(key);
    const current = raw ? Number.parseInt(raw, 10) || 0 : 0;

    if (current >= rpmLimit) {
      return { allowed: false, remaining: 0, resetAt };
    }

    await kv.put(key, String(current + 1), { expirationTtl: 120 });
    return { allowed: true, remaining: Math.max(0, rpmLimit - current - 1), resetAt };
  } catch (err) {
    console.warn(JSON.stringify({ ts: new Date().toISOString(), event: "ratelimit.kv_fallback", error: String(err) }));
    return { allowed: true, remaining: rpmLimit, resetAt };
  }
}

export function utcDayString(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export async function checkDailyQuota(
  db: D1Database | undefined,
  userId: string,
  dailyQuota: number,
): Promise<{ allowed: boolean; used: number }> {
  if (!db) return { allowed: true, used: 0 };
  const day = utcDayString();
  try {
    const row = await db
      .prepare(
        "SELECT COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS used FROM usage_daily WHERE user_id = ? AND day = ?",
      )
      .bind(userId, day)
      .first<{ used: number }>();
    const used = Number(row?.used ?? 0);
    return { allowed: used < dailyQuota, used };
  } catch (err) {
    console.warn(JSON.stringify({ ts: new Date().toISOString(), event: "quota.db_fallback", error: String(err) }));
    return { allowed: true, used: 0 };
  }
}

export async function recordUsage(
  env: GatewayEnv,
  userId: string,
  model: string,
  promptTokens: number,
  completionTokens: number,
): Promise<void> {
  if (!env.DB) return;
  const day = utcDayString();
  const now = Date.now();
  try {
    await env.DB.prepare(
      `INSERT INTO usage_daily (user_id, day, model, requests, prompt_tokens, completion_tokens, updated_at)
       VALUES (?, ?, ?, 1, ?, ?, ?)
       ON CONFLICT(user_id, day, model) DO UPDATE SET
         requests = requests + 1,
         prompt_tokens = prompt_tokens + excluded.prompt_tokens,
         completion_tokens = completion_tokens + excluded.completion_tokens,
         updated_at = excluded.updated_at`,
    )
      .bind(userId, day, model, Math.max(0, promptTokens), Math.max(0, completionTokens), now)
      .run();
  } catch (err) {
    console.warn(JSON.stringify({ ts: new Date().toISOString(), event: "usage.db_error", error: String(err) }));
  }
}
