import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { MemoryEntity, MemoryTier, ReminderEntity } from "../../shared/types/entities";
import type { ExportedMemory } from "./memoryBackup";

function mapMemory(row: Record<string, unknown>): MemoryEntity {
  return {
    id: String(row.id),
    tier: row.tier as MemoryTier,
    title: String(row.title),
    content: String(row.content),
    createdAt: Number(row.createdAt),
    updatedAt: Number(row.updatedAt),
    embedding: (row.embedding as string | null) ?? null,
    embeddingModel: (row.embeddingModel as string | null) ?? null,
  };
}

function mapReminder(row: Record<string, unknown>): ReminderEntity {
  return {
    id: String(row.id),
    text: String(row.text),
    triggerAt: Number(row.triggerAt),
    chatId: (row.chatId as string | null) ?? null,
    createdAt: Number(row.createdAt),
  };
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9а-яёіїєґ]+/i)
    .filter((w) => w.length >= 2);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export type EmbedFn = (text: string) => Promise<{ vector: number[]; model: string } | null>;

export class MemoryStore {
  constructor(
    private readonly db: DatabaseSync,
    private embedFn?: EmbedFn,
  ) {}

  setEmbedder(fn: EmbedFn): void {
    this.embedFn = fn;
  }

  list(tiers?: MemoryTier[]): MemoryEntity[] {
    if (!tiers || tiers.length === 0) {
      const rows = this.db.prepare("SELECT * FROM memories ORDER BY updatedAt DESC").all() as Record<string, unknown>[];
      return rows.map(mapMemory);
    }
    const placeholders = tiers.map(() => "?").join(",");
    const rows = this.db
      .prepare(`SELECT * FROM memories WHERE tier IN (${placeholders}) ORDER BY updatedAt DESC`)
      .all(...tiers) as Record<string, unknown>[];
    return rows.map(mapMemory);
  }

  async save(tier: MemoryTier, title: string, content: string): Promise<MemoryEntity> {
    const cleanTitle = title.trim().slice(0, 120);
    const cleanContent = content.trim();
    if (!cleanTitle || !cleanContent) throw new Error("Memory title and content are required");
    const now = Date.now();
    const embedded = this.embedFn ? await this.embedFn(`${cleanTitle}\n${cleanContent}`).catch(() => null) : null;
    const entity: MemoryEntity = {
      id: crypto.randomUUID().slice(0, 12),
      tier,
      title: cleanTitle,
      content: cleanContent,
      createdAt: now,
      updatedAt: now,
      embedding: embedded ? JSON.stringify(embedded.vector) : null,
      embeddingModel: embedded ? embedded.model : null,
    };
    this.db
      .prepare(
        `INSERT INTO memories (id, tier, title, content, createdAt, updatedAt, embedding, embeddingModel)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(entity.id, entity.tier, entity.title, entity.content, entity.createdAt, entity.updatedAt, entity.embedding, entity.embeddingModel);
    return entity;
  }

  async update(
    id: string,
    patch: { tier?: MemoryTier; title?: string; content?: string },
  ): Promise<MemoryEntity | null> {
    const row = this.db.prepare("SELECT * FROM memories WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    const cur = mapMemory(row);
    const title = (patch.title ?? cur.title).trim().slice(0, 120);
    const content = (patch.content ?? cur.content).trim();
    const tier = patch.tier ?? cur.tier;
    const embedded = this.embedFn ? await this.embedFn(`${title}\n${content}`).catch(() => null) : null;
    const next: MemoryEntity = {
      ...cur,
      tier,
      title,
      content,
      updatedAt: Date.now(),
      embedding: embedded ? JSON.stringify(embedded.vector) : cur.embedding,
      embeddingModel: embedded ? embedded.model : cur.embeddingModel,
    };
    this.db
      .prepare(
        `UPDATE memories SET tier = ?, title = ?, content = ?, updatedAt = ?, embedding = ?, embeddingModel = ? WHERE id = ?`,
      )
      .run(next.tier, next.title, next.content, next.updatedAt, next.embedding, next.embeddingModel, id);
    return next;
  }

  delete(id: string): boolean {
    const res = this.db.prepare("DELETE FROM memories WHERE id = ?").run(id);
    return Number(res.changes) > 0;
  }

  upsertImported(items: ExportedMemory[]): number {
    let count = 0;
    const stmt = this.db.prepare(
      `INSERT INTO memories (id, tier, title, content, createdAt, updatedAt, embedding, embeddingModel)
       VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)
       ON CONFLICT(id) DO UPDATE SET
         tier = excluded.tier,
         title = excluded.title,
         content = excluded.content,
         updatedAt = excluded.updatedAt`,
    );
    const now = Date.now();
    for (const item of items) {
      stmt.run(
        item.id || crypto.randomUUID().slice(0, 12),
        item.tier === "INSTANT" ? "INSTANT" : "LONG_TERM",
        item.title.slice(0, 120),
        item.content,
        item.createdAt || now,
        item.updatedAt || now,
      );
      count++;
    }
    return count;
  }

  async search(
    query: string,
    limit = 8,
    tiers: MemoryTier[] = ["LONG_TERM", "INSTANT"],
  ): Promise<Array<{ item: MemoryEntity; score: number }>> {
    const candidates = this.list(tiers);
    if (candidates.length === 0) return [];
    const qTokens = tokenize(query);
    const qVec = this.embedFn ? await this.embedFn(query).catch(() => null) : null;

    const scored = candidates.map((item) => {
      const hay = `${item.title} ${item.content}`.toLowerCase();
      let kwScore = 0;
      if (qTokens.length > 0) {
        let hits = 0;
        for (const t of qTokens) {
          if (hay.includes(t)) hits++;
        }
        kwScore = hits / qTokens.length;
      }
      let vecScore = 0;
      if (qVec && item.embedding && item.embeddingModel === qVec.model) {
        try {
          const vec = JSON.parse(item.embedding) as number[];
          vecScore = Math.max(0, cosineSimilarity(qVec.vector, vec));
        } catch {
          vecScore = 0;
        }
      }
      const combined = qVec ? vecScore * 0.65 + kwScore * 0.35 : kwScore;
      return { item, score: combined };
    });

    return scored
      .filter((s) => s.score > 0.05)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  listReminders(): ReminderEntity[] {
    const rows = this.db.prepare("SELECT * FROM reminders ORDER BY triggerAt ASC").all() as Record<string, unknown>[];
    return rows.map(mapReminder);
  }

  createReminder(text: string, triggerAt: number, chatId: string | null = null): ReminderEntity {
    const entity: ReminderEntity = {
      id: crypto.randomUUID().slice(0, 12),
      text: text.trim(),
      triggerAt,
      chatId,
      createdAt: Date.now(),
    };
    this.db
      .prepare("INSERT INTO reminders (id, text, triggerAt, chatId, createdAt) VALUES (?, ?, ?, ?, ?)")
      .run(entity.id, entity.text, entity.triggerAt, entity.chatId, entity.createdAt);
    return entity;
  }

  deleteReminder(id: string): boolean {
    const res = this.db.prepare("DELETE FROM reminders WHERE id = ?").run(id);
    return Number(res.changes) > 0;
  }
}
