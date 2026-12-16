import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  ChatEntity,
  FolderEntity,
  HarnessMode,
  MessageEntity,
  MessageRole,
  MessageStatus,
  ReasoningEffort,
  SearchHit,
  TitleSource,
} from "../../shared/types/entities";
import type { ModelSelection } from "../../shared/types/settings";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function mapFolder(row: Record<string, unknown>): FolderEntity {
  return {
    id: String(row.id),
    name: String(row.name),
    createdAt: Number(row.createdAt),
    iconKey: (row.iconKey as string | null) ?? null,
    colorKey: (row.colorKey as string | null) ?? null,
    workspacePath: (row.workspacePath as string | null) ?? null,
    gitBranch: (row.gitBranch as string | null) ?? null,
    worktreePath: (row.worktreePath as string | null) ?? null,
    pinned: Boolean(row.pinned),
  };
}

function mapChat(row: Record<string, unknown>): ChatEntity {
  return {
    id: String(row.id),
    title: String(row.title),
    createdAt: Number(row.createdAt),
    updatedAt: Number(row.updatedAt),
    providerId: (row.providerId as string | null) ?? null,
    modelId: (row.modelId as string | null) ?? null,
    reasoningEffort: (row.reasoningEffort as ReasoningEffort | null) ?? null,
    folderId: (row.folderId as string | null) ?? null,
    iconKey: (row.iconKey as string | null) ?? null,
    colorKey: (row.colorKey as string | null) ?? null,
    shapeKey: (row.shapeKey as string | null) ?? null,
    titleSource: (row.titleSource as TitleSource) ?? "FIRST_MESSAGE",
    archivedAt: row.archivedAt != null ? Number(row.archivedAt) : null,
    trashedAt: row.trashedAt != null ? Number(row.trashedAt) : null,
    agentId: (row.agentId as string | null) ?? null,
    leafId: (row.leafId as string | null) ?? null,
    harnessMode: (row.harnessMode as HarnessMode) ?? "chat",
  };
}

function mapMessage(row: Record<string, unknown>): MessageEntity {
  return {
    id: String(row.id),
    chatId: String(row.chatId),
    role: row.role as MessageRole,
    content: String(row.content ?? ""),
    reasoning: (row.reasoning as string | null) ?? null,
    status: row.status as MessageStatus,
    errorText: (row.errorText as string | null) ?? null,
    createdAt: Number(row.createdAt),
    modelId: (row.modelId as string | null) ?? null,
    toolCallsJson: (row.toolCallsJson as string | null) ?? null,
    toolCallId: (row.toolCallId as string | null) ?? null,
    attachmentsJson: (row.attachmentsJson as string | null) ?? null,
    finishedAt: row.finishedAt != null ? Number(row.finishedAt) : null,
    promptTokens: row.promptTokens != null ? Number(row.promptTokens) : null,
    completionTokens: row.completionTokens != null ? Number(row.completionTokens) : null,
    cachedTokens: row.cachedTokens != null ? Number(row.cachedTokens) : null,
    contextNote: (row.contextNote as string | null) ?? null,
    reasoningTraceJson: (row.reasoningTraceJson as string | null) ?? null,
    parentId: (row.parentId as string | null) ?? null,
    costUsd: row.costUsd != null ? Number(row.costUsd) : null,
  };
}

export class ChatStore {
  constructor(private readonly db: DatabaseSync) {}

  recoverInterruptedStreams(): void {
    this.db
      .prepare("UPDATE messages SET status = 'CANCELLED', errorText = COALESCE(errorText, 'Interrupted on restart') WHERE status = 'STREAMING'")
      .run();
  }

  purgeExpiredTrash(now = Date.now()): void {
    const cutoff = now - THIRTY_DAYS_MS;
    this.db.prepare("DELETE FROM chats WHERE trashedAt IS NOT NULL AND trashedAt < ?").run(cutoff);
  }

  listFolders(): FolderEntity[] {
    const rows = this.db
      .prepare("SELECT * FROM folders ORDER BY pinned DESC, createdAt DESC")
      .all() as Record<string, unknown>[];
    return rows.map(mapFolder);
  }

  getFolder(id: string): FolderEntity | null {
    const row = this.db.prepare("SELECT * FROM folders WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    return row ? mapFolder(row) : null;
  }

  createFolder(input: {
    name: string;
    workspacePath?: string | null;
    gitBranch?: string | null;
    iconKey?: string | null;
    colorKey?: string | null;
  }): FolderEntity {
    const entity: FolderEntity = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      createdAt: Date.now(),
      iconKey: input.iconKey ?? null,
      colorKey: input.colorKey ?? null,
      workspacePath: input.workspacePath ?? null,
      gitBranch: input.gitBranch ?? null,
      worktreePath: null,
      pinned: false,
    };
    this.db
      .prepare(
        `INSERT INTO folders (id, name, createdAt, iconKey, colorKey, workspacePath, gitBranch, worktreePath, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entity.id,
        entity.name,
        entity.createdAt,
        entity.iconKey,
        entity.colorKey,
        entity.workspacePath,
        entity.gitBranch,
        entity.worktreePath,
        0,
      );
    return entity;
  }

  updateFolder(id: string, patch: Partial<FolderEntity>): FolderEntity | null {
    const cur = this.getFolder(id);
    if (!cur) return null;
    const next: FolderEntity = { ...cur, ...patch, id };
    this.db
      .prepare(
        `UPDATE folders SET name = ?, iconKey = ?, colorKey = ?, workspacePath = ?, gitBranch = ?, worktreePath = ?, pinned = ?
         WHERE id = ?`,
      )
      .run(
        next.name,
        next.iconKey,
        next.colorKey,
        next.workspacePath,
        next.gitBranch,
        next.worktreePath,
        next.pinned ? 1 : 0,
        id,
      );
    return next;
  }

  deleteFolder(id: string): void {
    this.db.prepare("DELETE FROM folders WHERE id = ?").run(id);
  }

  listChats(filter?: { archived?: boolean; trashed?: boolean }): ChatEntity[] {
    let sql = "SELECT * FROM chats WHERE ";
    if (filter?.trashed) {
      sql += "trashedAt IS NOT NULL ORDER BY trashedAt DESC";
    } else if (filter?.archived) {
      sql += "trashedAt IS NULL AND archivedAt IS NOT NULL ORDER BY updatedAt DESC";
    } else {
      sql += "trashedAt IS NULL AND archivedAt IS NULL ORDER BY updatedAt DESC";
    }
    const rows = this.db.prepare(sql).all() as Record<string, unknown>[];
    return rows.map(mapChat);
  }

  getChat(id: string): ChatEntity | null {
    const row = this.db.prepare("SELECT * FROM chats WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    return row ? mapChat(row) : null;
  }

  createChat(input: {
    title?: string;
    folderId?: string | null;
    agentId?: string | null;
    selection?: ModelSelection | null;
    harnessMode?: HarnessMode;
  }): ChatEntity {
    const now = Date.now();
    const entity: ChatEntity = {
      id: crypto.randomUUID(),
      title: input.title?.trim() || "New Conversation",
      createdAt: now,
      updatedAt: now,
      providerId: input.selection?.providerId ?? null,
      modelId: input.selection?.modelId ?? null,
      reasoningEffort: input.selection?.reasoningEffort ?? null,
      folderId: input.folderId ?? null,
      iconKey: null,
      colorKey: null,
      shapeKey: null,
      titleSource: "FIRST_MESSAGE",
      archivedAt: null,
      trashedAt: null,
      agentId: input.agentId ?? "main",
      leafId: null,
      harnessMode: input.harnessMode ?? "chat",
    };
    this.db
      .prepare(
        `INSERT INTO chats (id, title, createdAt, updatedAt, providerId, modelId, reasoningEffort, folderId, iconKey, colorKey, shapeKey, titleSource, archivedAt, trashedAt, agentId, leafId, harnessMode)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entity.id,
        entity.title,
        entity.createdAt,
        entity.updatedAt,
        entity.providerId,
        entity.modelId,
        entity.reasoningEffort,
        entity.folderId,
        entity.iconKey,
        entity.colorKey,
        entity.shapeKey,
        entity.titleSource,
        entity.archivedAt,
        entity.trashedAt,
        entity.agentId,
        entity.leafId,
        entity.harnessMode,
      );
    return entity;
  }

  updateChat(id: string, patch: Partial<ChatEntity>): ChatEntity | null {
    const cur = this.getChat(id);
    if (!cur) return null;
    const next: ChatEntity = { ...cur, ...patch, id, updatedAt: patch.updatedAt ?? Date.now() };
    this.db
      .prepare(
        `UPDATE chats SET title = ?, updatedAt = ?, providerId = ?, modelId = ?, reasoningEffort = ?, folderId = ?,
          iconKey = ?, colorKey = ?, shapeKey = ?, titleSource = ?, archivedAt = ?, trashedAt = ?, agentId = ?, leafId = ?, harnessMode = ?
         WHERE id = ?`,
      )
      .run(
        next.title,
        next.updatedAt,
        next.providerId,
        next.modelId,
        next.reasoningEffort,
        next.folderId,
        next.iconKey,
        next.colorKey,
        next.shapeKey,
        next.titleSource,
        next.archivedAt,
        next.trashedAt,
        next.agentId,
        next.leafId,
        next.harnessMode,
        id,
      );
    return next;
  }

  deleteChatPermanent(id: string): void {
    this.db.prepare("DELETE FROM chats WHERE id = ?").run(id);
  }

  getAllMessages(chatId: string): MessageEntity[] {
    const rows = this.db
      .prepare("SELECT * FROM messages WHERE chatId = ? ORDER BY createdAt ASC, rowid ASC")
      .all(chatId) as Record<string, unknown>[];
    return rows.map(mapMessage);
  }

  /**
   * Resolves the active branch path from root to chat.leafId (supporting tree branching / message versions).
   */
  getActiveBranch(chatId: string): MessageEntity[] {
    const all = this.getAllMessages(chatId);
    if (all.length === 0) return [];
    const chat = this.getChat(chatId);
    const leafId = chat?.leafId ?? all[all.length - 1].id;
    const byId = new Map(all.map((m) => [m.id, m]));
    const leaf = byId.get(leafId);
    if (!leaf) return all;

    // If messages lack parentId chains, return linear order
    const hasParentLinks = all.some((m) => m.parentId !== null);
    if (!hasParentLinks) return all;

    const branch: MessageEntity[] = [];
    const visited = new Set<string>();
    let cursor: MessageEntity | undefined = leaf;
    while (cursor && !visited.has(cursor.id)) {
      visited.add(cursor.id);
      branch.push(cursor);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    return branch.reverse();
  }

  appendMessage(
    msg: Omit<MessageEntity, "id" | "createdAt" | "parentId"> & { id?: string; createdAt?: number; parentId?: string | null },
  ): MessageEntity {
    const chat = this.getChat(msg.chatId);
    const parentId = msg.parentId !== undefined ? msg.parentId : chat?.leafId ?? null;
    const entity: MessageEntity = {
      ...msg,
      id: msg.id ?? crypto.randomUUID(),
      createdAt: msg.createdAt ?? Date.now(),
      parentId,
    };
    this.db
      .prepare(
        `INSERT INTO messages (id, chatId, role, content, reasoning, status, errorText, createdAt, modelId,
          toolCallsJson, toolCallId, attachmentsJson, finishedAt, promptTokens, completionTokens, cachedTokens,
          contextNote, reasoningTraceJson, parentId, costUsd)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entity.id,
        entity.chatId,
        entity.role,
        entity.content,
        entity.reasoning,
        entity.status,
        entity.errorText,
        entity.createdAt,
        entity.modelId,
        entity.toolCallsJson,
        entity.toolCallId,
        entity.attachmentsJson,
        entity.finishedAt,
        entity.promptTokens,
        entity.completionTokens,
        entity.cachedTokens,
        entity.contextNote,
        entity.reasoningTraceJson,
        entity.parentId,
        entity.costUsd,
      );
    this.db.prepare("UPDATE chats SET leafId = ?, updatedAt = ? WHERE id = ?").run(entity.id, Date.now(), entity.chatId);
    return entity;
  }

  updateMessage(id: string, patch: Partial<MessageEntity>): void {
    const row = this.db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    if (!row) return;
    const cur = mapMessage(row);
    const next: MessageEntity = { ...cur, ...patch, id };
    this.db
      .prepare(
        `UPDATE messages SET content = ?, reasoning = ?, status = ?, errorText = ?, modelId = ?,
          toolCallsJson = ?, attachmentsJson = ?, finishedAt = ?, promptTokens = ?, completionTokens = ?,
          cachedTokens = ?, reasoningTraceJson = ?, costUsd = ?
         WHERE id = ?`,
      )
      .run(
        next.content,
        next.reasoning,
        next.status,
        next.errorText,
        next.modelId,
        next.toolCallsJson,
        next.attachmentsJson,
        next.finishedAt,
        next.promptTokens,
        next.completionTokens,
        next.cachedTokens,
        next.reasoningTraceJson,
        next.costUsd,
        id,
      );
    this.db.prepare("UPDATE chats SET updatedAt = ? WHERE id = ?").run(Date.now(), cur.chatId);
  }

  deleteMessagesAfter(chatId: string, anchorMessageId: string): void {
    const branch = this.getActiveBranch(chatId);
    const idx = branch.findIndex((m) => m.id === anchorMessageId);
    if (idx < 0) return;
    const toRemove = branch.slice(idx + 1);
    for (const m of toRemove) {
      this.db.prepare("DELETE FROM messages WHERE id = ?").run(m.id);
    }
    this.db.prepare("UPDATE chats SET leafId = ?, updatedAt = ? WHERE id = ?").run(anchorMessageId, Date.now(), chatId);
  }

  /**
   * Fork a conversation cleanly from any message in its active branch into a brand-new chat,
   * preserving the original chat and all its messages completely untouched.
   */
  forkChatFromMessage(chatId: string, anchorMessageId?: string | null): ChatEntity | null {
    const orig = this.getChat(chatId);
    if (!orig) return null;
    const branch = this.getActiveBranch(chatId);
    let slice = branch;
    if (anchorMessageId) {
      const idx = branch.findIndex((m) => m.id === anchorMessageId);
      if (idx < 0) return null;
      slice = branch.slice(0, idx + 1);
    }

    const baseTitle = orig.title.replace(/\s+\(fork\)$/i, "");
    const forked = this.createChat({
      title: `${baseTitle} (fork)`,
      folderId: orig.folderId,
      agentId: orig.agentId,
      selection:
        orig.providerId && orig.modelId
          ? {
              providerId: orig.providerId,
              modelId: orig.modelId,
              reasoningEffort: orig.reasoningEffort,
            }
          : null,
      harnessMode: orig.harnessMode,
    });
    this.updateChat(forked.id, { titleSource: "USER" });

    let prevId: string | null = null;
    for (const m of slice) {
      const inserted = this.appendMessage({
        chatId: forked.id,
        role: m.role,
        content: m.content,
        reasoning: m.reasoning,
        status: m.status,
        errorText: m.errorText,
        createdAt: m.createdAt,
        modelId: m.modelId,
        toolCallsJson: m.toolCallsJson,
        toolCallId: m.toolCallId,
        attachmentsJson: m.attachmentsJson,
        finishedAt: m.finishedAt,
        promptTokens: m.promptTokens,
        completionTokens: m.completionTokens,
        cachedTokens: m.cachedTokens,
        contextNote: m.contextNote,
        reasoningTraceJson: m.reasoningTraceJson,
        parentId: prevId,
        costUsd: m.costUsd,
      });
      prevId = inserted.id;
    }

    return this.getChat(forked.id);
  }

  searchMessages(query: string, limit = 30): SearchHit[] {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const hits: SearchHit[] = [];
    const seen = new Set<string>();

    // 1. Title matches
    const like = `%${trimmed}%`;
    const titleRows = this.db
      .prepare(
        `SELECT id, title, updatedAt FROM chats
         WHERE trashedAt IS NULL AND title LIKE ? ORDER BY updatedAt DESC LIMIT ?`,
      )
      .all(like, Math.min(limit, 10)) as Record<string, unknown>[];
    for (const r of titleRows) {
      const key = `title:${r.id}`;
      seen.add(key);
      hits.push({
        chatId: String(r.id),
        chatTitle: String(r.title),
        messageId: null,
        snippet: String(r.title),
        updatedAt: Number(r.updatedAt),
      });
    }

    // 2. FTS5 full-text message search (sanitized phrase)
    const ftsQuery = `"${trimmed.replace(/"/g, '""')}"`;
    try {
      const ftsRows = this.db
        .prepare(
          `SELECT m.id AS messageId, m.chatId, c.title AS chatTitle, c.updatedAt,
                  snippet(messages_fts, 2, '«', '»', '…', 24) AS snippet
           FROM messages_fts
           JOIN messages m ON m.id = messages_fts.messageId
           JOIN chats c ON c.id = m.chatId
           WHERE messages_fts MATCH ? AND c.trashedAt IS NULL
           ORDER BY c.updatedAt DESC LIMIT ?`,
        )
        .all(ftsQuery, limit) as Record<string, unknown>[];
      for (const r of ftsRows) {
        const key = `msg:${r.messageId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        hits.push({
          chatId: String(r.chatId),
          chatTitle: String(r.chatTitle),
          messageId: String(r.messageId),
          snippet: String(r.snippet ?? ""),
          updatedAt: Number(r.updatedAt),
        });
      }
    } catch {
      // Fallback LIKE search if FTS query syntax fails
      const likeRows = this.db
        .prepare(
          `SELECT m.id AS messageId, m.chatId, c.title AS chatTitle, c.updatedAt, substr(m.content, 1, 160) AS snippet
           FROM messages m JOIN chats c ON c.id = m.chatId
           WHERE c.trashedAt IS NULL AND m.content LIKE ?
           ORDER BY c.updatedAt DESC LIMIT ?`,
        )
        .all(like, limit) as Record<string, unknown>[];
      for (const r of likeRows) {
        hits.push({
          chatId: String(r.chatId),
          chatTitle: String(r.chatTitle),
          messageId: String(r.messageId),
          snippet: String(r.snippet ?? ""),
          updatedAt: Number(r.updatedAt),
        });
      }
    }

    return hits.slice(0, limit);
  }

  exportMarkdown(chatId: string): string {
    const chat = this.getChat(chatId);
    if (!chat) return "";
    const msgs = this.getActiveBranch(chatId);
    const lines = [`# ${chat.title}`, "", `_Exported from InvokerKX3 Desktop · ${new Date().toISOString()}_`, ""];
    for (const m of msgs) {
      if (m.role === "SYSTEM") continue;
      lines.push(`## ${m.role}`, "");
      if (m.reasoning) {
        lines.push("<details><summary>Reasoning</summary>", "", m.reasoning, "", "</details>", "");
      }
      lines.push(m.content || "(empty)", "");
    }
    return lines.join("\n");
  }

  listUsageRows(sinceMs = 0): Array<{
    modelId: string | null;
    promptTokens: number;
    completionTokens: number;
    cachedTokens: number;
    costUsd: number | null;
    createdAt: number;
  }> {
    const rows = this.db
      .prepare(
        `SELECT modelId, promptTokens, completionTokens, cachedTokens, costUsd, createdAt
         FROM messages
         WHERE role = 'ASSISTANT' AND createdAt >= ? AND (COALESCE(promptTokens, 0) > 0 OR COALESCE(completionTokens, 0) > 0)
         ORDER BY createdAt ASC`,
      )
      .all(sinceMs) as Record<string, unknown>[];
    return rows.map((r) => ({
      modelId: r.modelId ? String(r.modelId) : null,
      promptTokens: Number(r.promptTokens ?? 0),
      completionTokens: Number(r.completionTokens ?? 0),
      cachedTokens: Number(r.cachedTokens ?? 0),
      costUsd: r.costUsd === null || r.costUsd === undefined ? null : Number(r.costUsd),
      createdAt: Number(r.createdAt ?? 0),
    }));
  }
}
