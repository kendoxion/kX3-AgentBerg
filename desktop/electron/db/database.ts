import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface Kx3Database {
  readonly db: DatabaseSync;
  readonly isMemory: boolean;
  close(): void;
}

const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  createdAt INTEGER NOT NULL,
  iconKey TEXT,
  colorKey TEXT,
  workspacePath TEXT,
  gitBranch TEXT,
  worktreePath TEXT,
  pinned INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL,
  providerId TEXT,
  modelId TEXT,
  reasoningEffort TEXT,
  folderId TEXT REFERENCES folders(id) ON DELETE SET NULL,
  iconKey TEXT,
  colorKey TEXT,
  shapeKey TEXT,
  titleSource TEXT NOT NULL DEFAULT 'FIRST_MESSAGE',
  archivedAt INTEGER,
  trashedAt INTEGER,
  agentId TEXT,
  leafId TEXT,
  harnessMode TEXT NOT NULL DEFAULT 'chat'
);

CREATE INDEX IF NOT EXISTS idx_chats_updatedAt ON chats(updatedAt);
CREATE INDEX IF NOT EXISTS idx_chats_folderId ON chats(folderId);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  chatId TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  reasoning TEXT,
  status TEXT NOT NULL,
  errorText TEXT,
  createdAt INTEGER NOT NULL,
  modelId TEXT,
  toolCallsJson TEXT,
  toolCallId TEXT,
  attachmentsJson TEXT,
  finishedAt INTEGER,
  promptTokens INTEGER,
  completionTokens INTEGER,
  cachedTokens INTEGER,
  contextNote TEXT,
  reasoningTraceJson TEXT,
  parentId TEXT,
  costUsd REAL
);

CREATE INDEX IF NOT EXISTS idx_messages_chat_created ON messages(chatId, createdAt);

CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
  messageId UNINDEXED,
  chatId UNINDEXED,
  content,
  tokenize = 'unicode61'
);

CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(messageId, chatId, content) VALUES (new.id, new.chatId, new.content);
END;

CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  DELETE FROM messages_fts WHERE messageId = old.id;
END;

CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE OF content ON messages BEGIN
  DELETE FROM messages_fts WHERE messageId = old.id;
  INSERT INTO messages_fts(messageId, chatId, content) VALUES (new.id, new.chatId, new.content);
END;

CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  tier TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  createdAt INTEGER NOT NULL,
  updatedAt INTEGER NOT NULL,
  embedding TEXT,
  embeddingModel TEXT
);

CREATE INDEX IF NOT EXISTS idx_memories_tier ON memories(tier);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  triggerAt INTEGER NOT NULL,
  chatId TEXT,
  createdAt INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reminders_triggerAt ON reminders(triggerAt);

CREATE TABLE IF NOT EXISTS file_revisions (
  id TEXT PRIMARY KEY,
  chatId TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  toolCallId TEXT NOT NULL,
  path TEXT NOT NULL,
  createdAt INTEGER NOT NULL,
  operation TEXT NOT NULL,
  beforeHash TEXT,
  afterHash TEXT,
  snapshots INTEGER NOT NULL DEFAULT 1,
  added INTEGER NOT NULL DEFAULT 0,
  removed INTEGER NOT NULL DEFAULT 0,
  rolledBack INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_file_revisions_chat ON file_revisions(chatId, createdAt);
`;

export function openKx3Database(dbPath: string | ":memory:"): Kx3Database {
  const isMemory = dbPath === ":memory:";
  if (!isMemory) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  if (!isMemory) {
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA synchronous = NORMAL;");
  }
  db.exec(SCHEMA_SQL);

  return {
    db,
    isMemory,
    close() {
      try {
        db.close();
      } catch {
        // ignore double close
      }
    },
  };
}
