import type { DatabaseSync } from "node:sqlite";
import type { SubagentRole, SubagentRun, SubagentTranscriptEntry } from "../../shared/types/harness";

interface SubagentRow {
  id: string;
  parentChatId: string;
  parentMessageId: string | null;
  agentId: string;
  agentName: string;
  role: string;
  providerId: string | null;
  modelId: string | null;
  task: string;
  worktreePath: string | null;
  branch: string | null;
  status: string;
  summary: string;
  addedLines: number;
  removedLines: number;
  toolSteps: number;
  transcriptJson: string | null;
  startedAt: number;
  finishedAt: number | null;
}

function rowToRun(row: SubagentRow): SubagentRun {
  let transcript: SubagentTranscriptEntry[] = [];
  if (row.transcriptJson) {
    try {
      transcript = JSON.parse(row.transcriptJson) as SubagentTranscriptEntry[];
    } catch {
      transcript = [];
    }
  }
  return {
    id: row.id,
    parentChatId: row.parentChatId,
    parentMessageId: row.parentMessageId,
    agentId: row.agentId,
    agentName: row.agentName,
    role: (row.role as SubagentRole) || "coder",
    providerId: row.providerId,
    modelId: row.modelId,
    task: row.task,
    worktreePath: row.worktreePath,
    branch: row.branch,
    status: (row.status as SubagentRun["status"]) || "done",
    summary: row.summary,
    addedLines: row.addedLines ?? 0,
    removedLines: row.removedLines ?? 0,
    toolSteps: row.toolSteps ?? 0,
    transcript,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
}

export class SubagentStore {
  constructor(private readonly db: DatabaseSync) {}

  upsert(run: SubagentRun): void {
    this.db
      .prepare(
        `INSERT INTO subagent_runs (
          id, parentChatId, parentMessageId, agentId, agentName, role, providerId, modelId,
          task, worktreePath, branch, status, summary, addedLines, removedLines, toolSteps,
          transcriptJson, startedAt, finishedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          summary = excluded.summary,
          worktreePath = excluded.worktreePath,
          branch = excluded.branch,
          addedLines = excluded.addedLines,
          removedLines = excluded.removedLines,
          toolSteps = excluded.toolSteps,
          transcriptJson = excluded.transcriptJson,
          finishedAt = excluded.finishedAt`,
      )
      .run(
        run.id,
        run.parentChatId,
        run.parentMessageId ?? null,
        run.agentId,
        run.agentName,
        run.role ?? "coder",
        run.providerId ?? null,
        run.modelId ?? null,
        run.task,
        run.worktreePath ?? null,
        run.branch ?? null,
        run.status,
        run.summary ?? "",
        run.addedLines ?? 0,
        run.removedLines ?? 0,
        run.toolSteps ?? 0,
        run.transcript ? JSON.stringify(run.transcript.slice(-80)) : null,
        run.startedAt,
        run.finishedAt ?? null,
      );
  }

  getById(id: string): SubagentRun | null {
    const row = this.db.prepare("SELECT * FROM subagent_runs WHERE id = ?").get(id) as SubagentRow | undefined;
    return row ? rowToRun(row) : null;
  }

  listByParentChat(parentChatId: string, limit = 50): SubagentRun[] {
    const rows = this.db
      .prepare("SELECT * FROM subagent_runs WHERE parentChatId = ? ORDER BY startedAt DESC LIMIT ?")
      .all(parentChatId, limit) as unknown as SubagentRow[];
    return rows.map(rowToRun);
  }

  listRecent(limit = 50): SubagentRun[] {
    const rows = this.db
      .prepare("SELECT * FROM subagent_runs ORDER BY startedAt DESC LIMIT ?")
      .all(limit) as unknown as SubagentRow[];
    return rows.map(rowToRun);
  }

  recoverInterrupted(): void {
    this.db
      .prepare("UPDATE subagent_runs SET status = 'cancelled', finishedAt = ? WHERE status = 'running'")
      .run(Date.now());
  }
}
