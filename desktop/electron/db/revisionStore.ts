import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { diffLines } from "diff";
import type { RevisionEntity, RevisionOperation } from "../../shared/types/entities";
import type { RevisionDiffPayload } from "../../shared/types/harness";

function sha256(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function isBinary(buf: Buffer): boolean {
  const len = Math.min(buf.length, 2048);
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function mapRevision(row: Record<string, unknown>): RevisionEntity {
  return {
    id: String(row.id),
    chatId: String(row.chatId),
    toolCallId: String(row.toolCallId),
    path: String(row.path),
    createdAt: Number(row.createdAt),
    operation: row.operation as RevisionOperation,
    beforeHash: (row.beforeHash as string | null) ?? null,
    afterHash: (row.afterHash as string | null) ?? null,
    snapshots: Boolean(row.snapshots),
    added: Number(row.added ?? 0),
    removed: Number(row.removed ?? 0),
    rolledBack: Boolean(row.rolledBack),
  };
}

export type RollbackOutcome = {
  path: string;
  status: "done" | "skipped_changed_since" | "failed";
  message?: string;
};

/**
 * Port of FileHistory.kt + RevisionBlobs.kt + ChangeRollback.kt:
 * Captures BEFORE and AFTER file snapshots on disk in revisions/, computes Myers line counts,
 * and supports atomic Undo / Redo with hash conflict detection (CHANGED_SINCE).
 */
export class RevisionStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly blobsDir: string,
  ) {
    fs.mkdirSync(blobsDir, { recursive: true });
  }

  private blobPath(revisionId: string, side: "before" | "after"): string {
    return path.join(this.blobsDir, `${revisionId}.${side}.blob`);
  }

  recordChange(input: {
    chatId: string;
    toolCallId: string;
    filePath: string;
    beforeBytes: Buffer | null;
    afterBytes: Buffer;
  }): RevisionEntity {
    const id = crypto.randomUUID();
    const absPath = path.resolve(input.filePath);
    const operation: RevisionOperation = input.beforeBytes === null ? "CREATED" : "MODIFIED";
    const beforeHash = input.beforeBytes ? sha256(input.beforeBytes) : null;
    const afterHash = sha256(input.afterBytes);

    let added = 0;
    let removed = 0;
    const textSafe = (!input.beforeBytes || !isBinary(input.beforeBytes)) && !isBinary(input.afterBytes);

    if (textSafe) {
      const beforeText = input.beforeBytes ? input.beforeBytes.toString("utf8") : "";
      const afterText = input.afterBytes.toString("utf8");
      for (const part of diffLines(beforeText, afterText)) {
        const count = part.count ?? 0;
        if (part.added) added += count;
        else if (part.removed) removed += count;
      }
    }

    if (input.beforeBytes) {
      fs.writeFileSync(this.blobPath(id, "before"), input.beforeBytes);
    }
    fs.writeFileSync(this.blobPath(id, "after"), input.afterBytes);

    const entity: RevisionEntity = {
      id,
      chatId: input.chatId,
      toolCallId: input.toolCallId,
      path: absPath,
      createdAt: Date.now(),
      operation,
      beforeHash,
      afterHash,
      snapshots: true,
      added,
      removed,
      rolledBack: false,
    };

    this.db
      .prepare(
        `INSERT INTO file_revisions (id, chatId, toolCallId, path, createdAt, operation, beforeHash, afterHash, snapshots, added, removed, rolledBack)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      )
      .run(
        entity.id,
        entity.chatId,
        entity.toolCallId,
        entity.path,
        entity.createdAt,
        entity.operation,
        entity.beforeHash,
        entity.afterHash,
        1,
        entity.added,
        entity.removed,
      );

    return entity;
  }

  listForChat(chatId: string): RevisionEntity[] {
    const rows = this.db
      .prepare("SELECT * FROM file_revisions WHERE chatId = ? ORDER BY createdAt ASC, rowid ASC")
      .all(chatId) as Record<string, unknown>[];
    return rows.map(mapRevision);
  }

  getById(revisionId: string): RevisionEntity | null {
    const row = this.db.prepare("SELECT * FROM file_revisions WHERE id = ?").get(revisionId) as Record<string, unknown> | undefined;
    return row ? mapRevision(row) : null;
  }

  getDiffPayload(revisionId: string): RevisionDiffPayload | null {
    const rev = this.getById(revisionId);
    if (!rev) return null;
    const beforeFile = this.blobPath(rev.id, "before");
    const afterFile = this.blobPath(rev.id, "after");
    const beforeText = fs.existsSync(beforeFile) ? fs.readFileSync(beforeFile, "utf8") : "";
    const afterText = fs.existsSync(afterFile) ? fs.readFileSync(afterFile, "utf8") : "";
    return {
      revisionId: rev.id,
      path: rev.path,
      operation: rev.operation,
      beforeText,
      afterText,
      added: rev.added,
      removed: rev.removed,
      rolledBack: rev.rolledBack,
    };
  }

  rollback(revisionIds: string[], direction: "undo" | "redo", overwrite = false): RollbackOutcome[] {
    const ordered = direction === "undo" ? [...revisionIds].reverse() : [...revisionIds];
    const outcomes: RollbackOutcome[] = [];

    for (const id of ordered) {
      const rev = this.getById(id);
      if (!rev) {
        outcomes.push({ path: id, status: "failed", message: "Revision not found" });
        continue;
      }

      try {
        const currentHash = fs.existsSync(rev.path) ? sha256(fs.readFileSync(rev.path)) : null;
        const expectedHash = direction === "undo" ? rev.afterHash : rev.beforeHash;
        if (!overwrite && currentHash !== expectedHash) {
          outcomes.push({
            path: rev.path,
            status: "skipped_changed_since",
            message: "File was modified outside this revision; pass overwrite=true to force restore.",
          });
          continue;
        }

        if (direction === "undo") {
          if (rev.operation === "CREATED") {
            if (fs.existsSync(rev.path)) fs.unlinkSync(rev.path);
          } else {
            const beforeFile = this.blobPath(rev.id, "before");
            if (!fs.existsSync(beforeFile)) {
              outcomes.push({ path: rev.path, status: "failed", message: "Before snapshot blob missing" });
              continue;
            }
            fs.mkdirSync(path.dirname(rev.path), { recursive: true });
            fs.writeFileSync(rev.path, fs.readFileSync(beforeFile));
          }
          this.db.prepare("UPDATE file_revisions SET rolledBack = 1 WHERE id = ?").run(rev.id);
        } else {
          const afterFile = this.blobPath(rev.id, "after");
          if (!fs.existsSync(afterFile)) {
            outcomes.push({ path: rev.path, status: "failed", message: "After snapshot blob missing" });
            continue;
          }
          fs.mkdirSync(path.dirname(rev.path), { recursive: true });
          fs.writeFileSync(rev.path, fs.readFileSync(afterFile));
          this.db.prepare("UPDATE file_revisions SET rolledBack = 0 WHERE id = ?").run(rev.id);
        }

        outcomes.push({ path: rev.path, status: "done" });
      } catch (err) {
        outcomes.push({
          path: rev.path,
          status: "failed",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return outcomes;
  }

  forgetForChat(chatId: string): void {
    const rows = this.listForChat(chatId);
    for (const r of rows) {
      for (const side of ["before", "after"] as const) {
        const p = this.blobPath(r.id, side);
        if (fs.existsSync(p)) {
          try { fs.unlinkSync(p); } catch { /* ignore */ }
        }
      }
    }
    this.db.prepare("DELETE FROM file_revisions WHERE chatId = ?").run(chatId);
  }
}
