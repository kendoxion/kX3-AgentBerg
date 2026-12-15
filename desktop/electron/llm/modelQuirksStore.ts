import type { DatabaseSync } from "node:sqlite";

export type PreferredEndpoint = "chat_completions" | "responses" | "anthropic" | "gemini";

export interface ModelQuirks {
  modelKey: string;
  supportsStreamOptions: boolean;
  supportsReasoningEffort: boolean;
  supportsNativeTools: boolean;
  supportsSystemRole: boolean;
  supportsCacheControl: boolean;
  supportsStreaming: boolean;
  preferredEndpoint: PreferredEndpoint;
  lastError: string | null;
  lastHealthyAt: number | null;
  avgTtftMs: number | null;
  updatedAt: number;
}

interface QuirkRow {
  modelKey: string;
  supportsStreamOptions: number;
  supportsReasoningEffort: number;
  supportsNativeTools: number;
  supportsSystemRole: number;
  supportsCacheControl: number;
  supportsStreaming: number;
  preferredEndpoint: string;
  lastError: string | null;
  lastHealthyAt: number | null;
  avgTtftMs: number | null;
  updatedAt: number;
}

export function makeModelKey(providerId: string, modelId: string): string {
  return `${providerId}::${modelId}`;
}

export function defaultQuirks(providerId: string, modelId: string): ModelQuirks {
  return {
    modelKey: makeModelKey(providerId, modelId),
    supportsStreamOptions: true,
    supportsReasoningEffort: true,
    supportsNativeTools: true,
    supportsSystemRole: true,
    supportsCacheControl: true,
    supportsStreaming: true,
    preferredEndpoint: "chat_completions",
    lastError: null,
    lastHealthyAt: null,
    avgTtftMs: null,
    updatedAt: Date.now(),
  };
}

function rowToQuirks(r: QuirkRow): ModelQuirks {
  return {
    modelKey: r.modelKey,
    supportsStreamOptions: Boolean(r.supportsStreamOptions),
    supportsReasoningEffort: Boolean(r.supportsReasoningEffort),
    supportsNativeTools: Boolean(r.supportsNativeTools),
    supportsSystemRole: Boolean(r.supportsSystemRole),
    supportsCacheControl: Boolean(r.supportsCacheControl),
    supportsStreaming: Boolean(r.supportsStreaming),
    preferredEndpoint: (r.preferredEndpoint as PreferredEndpoint) || "chat_completions",
    lastError: r.lastError,
    lastHealthyAt: r.lastHealthyAt,
    avgTtftMs: r.avgTtftMs,
    updatedAt: r.updatedAt,
  };
}

export class ModelQuirksStore {
  constructor(private readonly db: DatabaseSync) {}

  get(providerId: string, modelId: string): ModelQuirks {
    const key = makeModelKey(providerId, modelId);
    const row = this.db.prepare("SELECT * FROM model_quirks WHERE modelKey = ?").get(key) as QuirkRow | undefined;
    return row ? rowToQuirks(row) : defaultQuirks(providerId, modelId);
  }

  getOptional(providerId: string, modelId: string): ModelQuirks | null {
    const key = makeModelKey(providerId, modelId);
    const row = this.db.prepare("SELECT * FROM model_quirks WHERE modelKey = ?").get(key) as QuirkRow | undefined;
    return row ? rowToQuirks(row) : null;
  }

  listAll(): ModelQuirks[] {
    const rows = this.db.prepare("SELECT * FROM model_quirks ORDER BY updatedAt DESC").all() as unknown as QuirkRow[];
    return rows.map(rowToQuirks);
  }

  patch(providerId: string, modelId: string, changes: Partial<Omit<ModelQuirks, "modelKey">>): ModelQuirks {
    const cur = this.get(providerId, modelId);
    const next: ModelQuirks = {
      ...cur,
      ...changes,
      modelKey: cur.modelKey,
      updatedAt: Date.now(),
    };
    this.db
      .prepare(
        `INSERT INTO model_quirks (
          modelKey, supportsStreamOptions, supportsReasoningEffort, supportsNativeTools,
          supportsSystemRole, supportsCacheControl, supportsStreaming, preferredEndpoint,
          lastError, lastHealthyAt, avgTtftMs, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(modelKey) DO UPDATE SET
          supportsStreamOptions = excluded.supportsStreamOptions,
          supportsReasoningEffort = excluded.supportsReasoningEffort,
          supportsNativeTools = excluded.supportsNativeTools,
          supportsSystemRole = excluded.supportsSystemRole,
          supportsCacheControl = excluded.supportsCacheControl,
          supportsStreaming = excluded.supportsStreaming,
          preferredEndpoint = excluded.preferredEndpoint,
          lastError = excluded.lastError,
          lastHealthyAt = excluded.lastHealthyAt,
          avgTtftMs = excluded.avgTtftMs,
          updatedAt = excluded.updatedAt`,
      )
      .run(
        next.modelKey,
        next.supportsStreamOptions ? 1 : 0,
        next.supportsReasoningEffort ? 1 : 0,
        next.supportsNativeTools ? 1 : 0,
        next.supportsSystemRole ? 1 : 0,
        next.supportsCacheControl ? 1 : 0,
        next.supportsStreaming ? 1 : 0,
        next.preferredEndpoint,
        next.lastError,
        next.lastHealthyAt,
        next.avgTtftMs,
        next.updatedAt,
      );
    return next;
  }

  recordSuccess(providerId: string, modelId: string, ttftMs: number): void {
    const cur = this.get(providerId, modelId);
    const smoothed = cur.avgTtftMs != null ? Math.round(cur.avgTtftMs * 0.7 + ttftMs * 0.3) : Math.round(ttftMs);
    this.patch(providerId, modelId, {
      lastError: null,
      lastHealthyAt: Date.now(),
      avgTtftMs: smoothed,
    });
  }

  recordFailure(providerId: string, modelId: string, errMsg: string): void {
    this.patch(providerId, modelId, { lastError: errMsg.slice(0, 300) });
  }
}
