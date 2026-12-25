use crate::error::{AppError, AppResult};
use crate::git;
use crate::settings::AppSettings;
use chrono::Utc;
use parking_lot::Mutex;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectEntity {
    pub id: String,
    pub name: String,
    pub path: String,
    pub git_branch: Option<String>,
    pub pinned: bool,
    pub archived_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadEntity {
    pub id: String,
    pub project_id: Option<String>,
    pub title: String,
    pub provider_id: Option<String>,
    pub model_id: Option<String>,
    pub harness_mode: String,
    pub permission_mode: String,
    pub reasoning_effort: String,
    pub agent_id: String,
    pub settled: bool,
    pub pinned: bool,
    pub archived_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(default)]
    pub native_session_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolCallItem {
    pub id: String,
    pub name: String,
    pub arguments: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<String>,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub added_lines: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub removed_lines: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentItem {
    pub id: String,
    pub name: String,
    pub path: String,
    pub mime_type: String,
    pub size_bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content_preview: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageEntity {
    pub id: String,
    pub thread_id: String,
    pub role: String,
    pub content: String,
    pub reasoning: Option<String>,
    pub status: String,
    pub error_text: Option<String>,
    pub model_id: Option<String>,
    pub tool_calls: Vec<ToolCallItem>,
    pub attachments: Vec<AttachmentItem>,
    pub prompt_tokens: Option<u64>,
    pub completion_tokens: Option<u64>,
    pub created_at: i64,
    pub finished_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileRevisionEntity {
    pub id: String,
    pub thread_id: String,
    pub path: String,
    pub operation: String,
    pub added: usize,
    pub removed: usize,
    pub rolled_back: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryEntity {
    pub id: String,
    pub tier: String,
    pub title: String,
    pub content: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotEntry {
    pub id: String,
    pub name: String,
    pub project_id: Option<String>,
    pub thread_id: Option<String>,
    pub summary: String,
    pub file_count: usize,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledTask {
    pub id: String,
    pub name: String,
    pub prompt: String,
    pub cron: String,
    pub project_id: Option<String>,
    pub enabled: bool,
    pub last_run_at: Option<i64>,
    pub next_run_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelQuirk {
    pub provider_id: String,
    pub model_id: String,
    pub omit_stream_options: bool,
    pub omit_reasoning_effort: bool,
    pub use_xml_tools: bool,
    pub force_chat_completions: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageStats {
    pub total_threads: u64,
    pub total_messages: u64,
    pub total_prompt_tokens: u64,
    pub total_completion_tokens: u64,
    pub total_revisions: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadSearchHit {
    pub thread_id: String,
    pub title: String,
    pub snippet: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectExtensionsConfig {
    pub project_id: String,
    pub skill_mode: String, // "inherit" | "custom"
    pub enabled_skills: Vec<String>,
    pub disabled_skills: Vec<String>,
    pub auto_mcp_servers: Vec<String>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubagentRunEntity {
    pub id: String,
    pub thread_id: String,
    pub role: String,
    pub model_id: String,
    pub prompt: String,
    pub status: String, // "running" | "done" | "error"
    pub output: String,
    pub worktree_path: Option<String>,
    pub created_at: i64,
    pub finished_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TierListEntity {
    pub id: String,
    pub title: String,
    pub category: String,
    pub data_json: String,
    pub created_at: i64,
    pub updated_at: i64,
}

pub struct Database {
    conn: Mutex<Connection>,
    path: PathBuf,
}

pub fn now_ms() -> i64 {
    Utc::now().timestamp_millis()
}

pub fn sha256_hex(data: &str) -> String {
    let mut h = Sha256::new();
    h.update(data.as_bytes());
    format!("{:x}", h.finalize())
}

impl Database {
    pub fn open(path: PathBuf) -> AppResult<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(&path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;

        let db = Self {
            conn: Mutex::new(conn),
            path,
        };
        db.migrate()?;
        db.seed_default_workspace()?;
        Ok(db)
    }

    pub fn db_path(&self) -> &Path {
        &self.path
    }

    pub fn db_size_bytes(&self) -> u64 {
        std::fs::metadata(&self.path).map(|m| m.len()).unwrap_or(0)
    }

    fn migrate(&self) -> AppResult<()> {
        let conn = self.conn.lock();
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                path TEXT NOT NULL UNIQUE,
                git_branch TEXT,
                pinned INTEGER NOT NULL DEFAULT 0,
                archived_at INTEGER,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS threads (
                id TEXT PRIMARY KEY,
                project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
                title TEXT NOT NULL,
                provider_id TEXT,
                model_id TEXT,
                harness_mode TEXT NOT NULL DEFAULT 'build',
                permission_mode TEXT NOT NULL DEFAULT 'full_access',
                reasoning_effort TEXT NOT NULL DEFAULT 'medium',
                agent_id TEXT NOT NULL DEFAULT 'main',
                settled INTEGER NOT NULL DEFAULT 0,
                pinned INTEGER NOT NULL DEFAULT 0,
                archived_at INTEGER,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
                role TEXT NOT NULL,
                content TEXT NOT NULL DEFAULT '',
                reasoning TEXT,
                status TEXT NOT NULL DEFAULT 'complete',
                error_text TEXT,
                model_id TEXT,
                tool_calls_json TEXT NOT NULL DEFAULT '[]',
                attachments_json TEXT NOT NULL DEFAULT '[]',
                prompt_tokens INTEGER,
                completion_tokens INTEGER,
                created_at INTEGER NOT NULL,
                finished_at INTEGER
            );
            CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id, created_at);

            CREATE TABLE IF NOT EXISTS file_revisions (
                id TEXT PRIMARY KEY,
                thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
                path TEXT NOT NULL,
                operation TEXT NOT NULL,
                before_content TEXT,
                after_content TEXT NOT NULL,
                before_hash TEXT,
                after_hash TEXT NOT NULL,
                added INTEGER NOT NULL DEFAULT 0,
                removed INTEGER NOT NULL DEFAULT 0,
                rolled_back INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_revisions_thread ON file_revisions(thread_id, created_at DESC);

            CREATE TABLE IF NOT EXISTS memories (
                id TEXT PRIMARY KEY,
                tier TEXT NOT NULL DEFAULT 'instant',
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS snapshots (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                project_id TEXT,
                thread_id TEXT,
                summary TEXT NOT NULL,
                file_count INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS scheduled_tasks (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                prompt TEXT NOT NULL,
                cron TEXT NOT NULL,
                project_id TEXT,
                enabled INTEGER NOT NULL DEFAULT 1,
                last_run_at INTEGER,
                next_run_at INTEGER
            );

            CREATE TABLE IF NOT EXISTS model_quirks (
                provider_id TEXT NOT NULL,
                model_id TEXT NOT NULL,
                omit_stream_options INTEGER NOT NULL DEFAULT 0,
                omit_reasoning_effort INTEGER NOT NULL DEFAULT 0,
                use_xml_tools INTEGER NOT NULL DEFAULT 0,
                force_chat_completions INTEGER NOT NULL DEFAULT 0,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (provider_id, model_id)
            );

            CREATE TABLE IF NOT EXISTS project_extensions (
                project_id TEXT PRIMARY KEY,
                skill_mode TEXT NOT NULL DEFAULT 'inherit',
                enabled_skills_json TEXT NOT NULL DEFAULT '[]',
                disabled_skills_json TEXT NOT NULL DEFAULT '[]',
                auto_mcp_json TEXT NOT NULL DEFAULT '[]',
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS subagent_runs (
                id TEXT PRIMARY KEY,
                thread_id TEXT NOT NULL,
                role TEXT NOT NULL,
                model_id TEXT NOT NULL,
                prompt TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'running',
                output TEXT NOT NULL DEFAULT '',
                worktree_path TEXT,
                created_at INTEGER NOT NULL,
                finished_at INTEGER
            );

            CREATE TABLE IF NOT EXISTS remote_devices (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                platform TEXT NOT NULL DEFAULT 'mobile',
                token_hash TEXT NOT NULL UNIQUE,
                created_at INTEGER NOT NULL,
                last_seen_at INTEGER NOT NULL,
                revoked INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS tier_lists (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'Any',
                data_json TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );
            "#,
        )?;
        // Idempotent migration: persist Claude/Codex CLI native session IDs for multi-turn --resume
        let _ = conn.execute("ALTER TABLE threads ADD COLUMN native_session_id TEXT", []);
        Ok(())
    }

    fn seed_default_workspace(&self) -> AppResult<()> {
        let count: i64 = self
            .conn
            .lock()
            .query_row("SELECT COUNT(*) FROM projects", [], |r| r.get(0))?;
        if count == 0 {
            let candidate = Path::new(r"e:\agentkx3");
            if candidate.exists() {
                let _ = self.add_project_path(candidate.to_string_lossy().as_ref());
            } else if let Ok(cwd) = std::env::current_dir() {
                let _ = self.add_project_path(cwd.to_string_lossy().as_ref());
            }
        }
        Ok(())
    }

    // ---- Settings ----
    pub fn get_settings(&self) -> AppResult<AppSettings> {
        let conn = self.conn.lock();
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM app_settings WHERE key = 'settings'",
                [],
                |r| r.get(0),
            )
            .optional()?;
        match raw {
            Some(json) => match serde_json::from_str::<AppSettings>(&json) {
                Ok(mut parsed) => {
                    // Ensure first-class Codex & Claude CLI providers + 6 Hero Agents are always present on upgrade
                    let defaults = AppSettings::default();
                    for req_id in ["claude-cli", "codex-cli"] {
                        if !parsed.providers.iter().any(|p| p.id == req_id) {
                            if let Some(def_p) = defaults.providers.iter().find(|p| p.id == req_id) {
                                parsed.providers.insert(0, def_p.clone());
                            }
                        }
                    }
                    for def_agent in &defaults.agents {
                        if let Some(existing) = parsed.agents.iter_mut().find(|a| a.id == def_agent.id) {
                            if existing.avatar.is_empty() {
                                existing.avatar = def_agent.avatar.clone();
                            }
                        } else {
                            parsed.agents.push(def_agent.clone());
                        }
                    }
                    Ok(parsed)
                }
                Err(_) => Ok(AppSettings::default()),
            },
            None => Ok(AppSettings::default()),
        }
    }

    pub fn save_settings(&self, settings: &AppSettings) -> AppResult<AppSettings> {
        let json = serde_json::to_string(settings)?;
        self.conn.lock().execute(
            "INSERT INTO app_settings (key, value_json, updated_at) VALUES ('settings', ?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            params![json, now_ms()],
        )?;
        Ok(settings.clone())
    }

    pub fn restore_default_settings(&self) -> AppResult<AppSettings> {
        let mut defaults = AppSettings::default();
        // Preserve earned Dota XP/Level progress across device setting resets
        if let Ok(cur) = self.get_settings() {
            defaults.profile = cur.profile;
        }
        self.save_settings(&defaults)
    }

    pub fn record_user_request(&self, xp_gain: u64) -> AppResult<crate::settings::ProfileProgress> {
        let mut s = self.get_settings()?;
        s.profile.total_requests = s.profile.total_requests.saturating_add(1);
        s.profile.total_xp = s.profile.total_xp.saturating_add(xp_gain);
        self.save_settings(&s)?;
        Ok(s.profile)
    }

    /// Idempotently imports projects, threads, messages, and memories from Electron InvokerKX3 `assistant.db`.
    pub fn import_legacy_assistant_db(&self, legacy_db_path: &Path) -> AppResult<(usize, usize, usize, usize)> {
        if !legacy_db_path.exists() {
            return Ok((0, 0, 0, 0));
        }
        let src = Connection::open_with_flags(
            legacy_db_path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )?;
        let dst = self.conn.lock();

        let mut imported_projects = 0usize;
        let mut imported_threads = 0usize;
        let mut imported_messages = 0usize;
        let mut imported_memories = 0usize;

        // 1. Folders -> projects
        if let Ok(mut stmt) = src.prepare(
            "SELECT id, name, createdAt, workspacePath, gitBranch, pinned FROM folders",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, i64>(5).unwrap_or(0),
                ))
            }) {
                for row in rows.flatten() {
                    let (id, name, created_at, ws_path, git_branch, pinned) = row;
                    let path_val = ws_path
                        .filter(|p| !p.trim().is_empty())
                        .unwrap_or_else(|| format!("kx3-folder://{id}"));
                    let changed = dst
                        .execute(
                            "INSERT OR IGNORE INTO projects (id, name, path, git_branch, pinned, archived_at, created_at, updated_at)
                             VALUES (?1, ?2, ?3, ?4, ?5, NULL, ?6, ?6)",
                            params![id, name, path_val, git_branch, pinned, created_at],
                        )
                        .unwrap_or(0);
                    imported_projects += changed;
                }
            }
        }

        // 2. Chats -> threads
        if let Ok(mut stmt) = src.prepare(
            "SELECT id, title, createdAt, updatedAt, providerId, modelId, reasoningEffort, folderId, archivedAt, agentId, harnessMode
             FROM chats WHERE trashedAt IS NULL",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, Option<String>>(7)?,
                    r.get::<_, Option<i64>>(8)?,
                    r.get::<_, Option<String>>(9)?,
                    r.get::<_, Option<String>>(10)?,
                ))
            }) {
                for row in rows.flatten() {
                    let (id, title, created_at, updated_at, provider_id, model_id, effort, folder_id, archived_at, agent_id, harness_mode) = row;
                    let valid_folder = folder_id.filter(|fid| {
                        dst.query_row("SELECT 1 FROM projects WHERE id = ?1", params![fid], |_| Ok(()))
                            .is_ok()
                    });
                    let mode = match harness_mode.as_deref().unwrap_or("build") {
                        "chat" | "plan" | "build" | "ultra_codex" | "debug" => harness_mode.unwrap_or_else(|| "build".into()),
                        _ => "build".into(),
                    };
                    let changed = dst
                        .execute(
                            "INSERT OR IGNORE INTO threads (id, project_id, title, provider_id, model_id, harness_mode, permission_mode, reasoning_effort, agent_id, settled, pinned, archived_at, created_at, updated_at)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'full_access', ?7, ?8, 1, 0, ?9, ?10, ?11)",
                            params![
                                id,
                                valid_folder,
                                title,
                                provider_id,
                                model_id,
                                mode,
                                effort.unwrap_or_else(|| "medium".into()),
                                agent_id.unwrap_or_else(|| "main".into()),
                                archived_at,
                                created_at,
                                updated_at
                            ],
                        )
                        .unwrap_or(0);
                    imported_threads += changed;
                }
            }
        }

        // 3. Messages -> messages
        if let Ok(mut stmt) = src.prepare(
            "SELECT id, chatId, role, content, reasoning, status, errorText, createdAt, modelId, toolCallsJson, attachmentsJson, finishedAt, promptTokens, completionTokens
             FROM messages",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3).unwrap_or_default(),
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, String>(5).unwrap_or_else(|_| "complete".into()),
                    r.get::<_, Option<String>>(6)?,
                    r.get::<_, i64>(7)?,
                    r.get::<_, Option<String>>(8)?,
                    r.get::<_, Option<String>>(9)?,
                    r.get::<_, Option<String>>(10)?,
                    r.get::<_, Option<i64>>(11)?,
                    r.get::<_, Option<i64>>(12)?,
                    r.get::<_, Option<i64>>(13)?,
                ))
            }) {
                for row in rows.flatten() {
                    let (id, chat_id, role_raw, content, reasoning, status_raw, err_txt, created_at, model_id, tc_json, att_json, finished_at, p_tok, c_tok) = row;
                    let role = match role_raw.to_lowercase().as_str() {
                        "user" => "user",
                        "assistant" => "assistant",
                        "system" => "system",
                        _ => continue,
                    };
                    let status = match status_raw.to_lowercase().as_str() {
                        "error" => "error",
                        "cancelled" => "cancelled",
                        _ => "complete",
                    };
                    let changed = dst
                        .execute(
                            "INSERT OR IGNORE INTO messages (id, thread_id, role, content, reasoning, status, error_text, model_id, tool_calls_json, attachments_json, prompt_tokens, completion_tokens, created_at, finished_at)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
                            params![
                                id,
                                chat_id,
                                role,
                                content,
                                reasoning,
                                status,
                                err_txt,
                                model_id,
                                tc_json.unwrap_or_else(|| "[]".into()),
                                att_json.unwrap_or_else(|| "[]".into()),
                                p_tok,
                                c_tok,
                                created_at,
                                finished_at
                            ],
                        )
                        .unwrap_or(0);
                    imported_messages += changed;
                }
            }
        }

        // 4. Memories -> memories
        if let Ok(mut stmt) = src.prepare(
            "SELECT id, tier, title, content, createdAt, updatedAt FROM memories",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1).unwrap_or_else(|_| "instant".into()),
                    r.get::<_, String>(2).unwrap_or_default(),
                    r.get::<_, String>(3).unwrap_or_default(),
                    r.get::<_, i64>(4)?,
                    r.get::<_, i64>(5)?,
                ))
            }) {
                for row in rows.flatten() {
                    let (id, tier_raw, title, content, created_at, updated_at) = row;
                    let tier = if tier_raw.to_lowercase().contains("long") { "long_term" } else { "instant" };
                    let changed = dst
                        .execute(
                            "INSERT OR IGNORE INTO memories (id, tier, title, content, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                            params![id, tier, title, content, created_at, updated_at],
                        )
                        .unwrap_or(0);
                    imported_memories += changed;
                }
            }
        }

        Ok((imported_projects, imported_threads, imported_messages, imported_memories))
    }

    // ---- Projects ----
    pub fn list_projects(&self) -> AppResult<Vec<ProjectEntity>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, name, path, git_branch, pinned, archived_at, created_at, updated_at
             FROM projects WHERE archived_at IS NULL
             ORDER BY pinned DESC, updated_at DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ProjectEntity {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    path: r.get(2)?,
                    git_branch: r.get(3)?,
                    pinned: r.get::<_, i64>(4)? != 0,
                    archived_at: r.get(5)?,
                    created_at: r.get(6)?,
                    updated_at: r.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_project(&self, id: &str) -> AppResult<Option<ProjectEntity>> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT id, name, path, git_branch, pinned, archived_at, created_at, updated_at FROM projects WHERE id = ?1",
            params![id],
            |r| {
                Ok(ProjectEntity {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    path: r.get(2)?,
                    git_branch: r.get(3)?,
                    pinned: r.get::<_, i64>(4)? != 0,
                    archived_at: r.get(5)?,
                    created_at: r.get(6)?,
                    updated_at: r.get(7)?,
                })
            },
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn add_project_path(&self, raw_path: &str) -> AppResult<ProjectEntity> {
        let p = Path::new(raw_path);
        if !p.exists() || !p.is_dir() {
            return Err(AppError::msg(format!("Directory does not exist: {raw_path}")));
        }
        let canonical = p
            .canonicalize()
            .unwrap_or_else(|_| p.to_path_buf())
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .to_string();
        let name = Path::new(&canonical)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("workspace")
            .to_string();
        let branch = git::current_branch(&canonical);
        let now = now_ms();

        let existing: Option<String> = self
            .conn
            .lock()
            .query_row("SELECT id FROM projects WHERE path = ?1", params![canonical], |r| r.get(0))
            .optional()?;

        if let Some(id) = existing {
            self.conn.lock().execute(
                "UPDATE projects SET git_branch = ?1, archived_at = NULL, updated_at = ?2 WHERE id = ?3",
                params![branch, now, id],
            )?;
            return self
                .get_project(&id)?
                .ok_or_else(|| AppError::msg("Project lookup failed"));
        }

        let id = Uuid::new_v4().to_string();
        self.conn.lock().execute(
            "INSERT INTO projects (id, name, path, git_branch, pinned, archived_at, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 0, NULL, ?5, ?5)",
            params![id, name, canonical, branch, now],
        )?;
        Ok(ProjectEntity {
            id,
            name,
            path: canonical,
            git_branch: branch,
            pinned: false,
            archived_at: None,
            created_at: now,
            updated_at: now,
        })
    }

    pub fn update_project(
        &self,
        id: &str,
        name: Option<String>,
        pinned: Option<bool>,
        archived: Option<bool>,
    ) -> AppResult<ProjectEntity> {
        let mut proj = self
            .get_project(id)?
            .ok_or_else(|| AppError::msg("Project not found"))?;
        if let Some(n) = name {
            proj.name = n;
        }
        if let Some(p) = pinned {
            proj.pinned = p;
        }
        if let Some(a) = archived {
            proj.archived_at = if a { Some(now_ms()) } else { None };
        }
        proj.updated_at = now_ms();
        self.conn.lock().execute(
            "UPDATE projects SET name = ?1, pinned = ?2, archived_at = ?3, updated_at = ?4 WHERE id = ?5",
            params![proj.name, proj.pinned as i64, proj.archived_at, proj.updated_at, proj.id],
        )?;
        Ok(proj)
    }

    pub fn remove_project(&self, id: &str) -> AppResult<()> {
        // Release 6733 fix: soft-archive deleted project folders so re-importing the folder restores all its threads
        self.conn.lock().execute(
            "UPDATE projects SET archived_at = ?1, updated_at = ?1 WHERE id = ?2",
            params![now_ms(), id],
        )?;
        Ok(())
    }

    // ---- Threads ----
    pub fn list_threads(&self, include_archived: bool) -> AppResult<Vec<ThreadEntity>> {
        let conn = self.conn.lock();
        let sql = if include_archived {
            "SELECT id, project_id, title, provider_id, model_id, harness_mode, permission_mode, reasoning_effort, agent_id, settled, pinned, archived_at, created_at, updated_at, native_session_id
             FROM threads ORDER BY pinned DESC, updated_at DESC"
        } else {
            "SELECT id, project_id, title, provider_id, model_id, harness_mode, permission_mode, reasoning_effort, agent_id, settled, pinned, archived_at, created_at, updated_at, native_session_id
             FROM threads WHERE archived_at IS NULL ORDER BY pinned DESC, updated_at DESC"
        };
        let mut stmt = conn.prepare(sql)?;
        let rows = stmt
            .query_map([], Self::map_thread_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    fn map_thread_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ThreadEntity> {
        Ok(ThreadEntity {
            id: r.get(0)?,
            project_id: r.get(1)?,
            title: r.get(2)?,
            provider_id: r.get(3)?,
            model_id: r.get(4)?,
            harness_mode: r.get(5)?,
            permission_mode: r.get(6)?,
            reasoning_effort: r.get(7)?,
            agent_id: r.get(8)?,
            settled: r.get::<_, i64>(9)? != 0,
            pinned: r.get::<_, i64>(10)? != 0,
            archived_at: r.get(11)?,
            created_at: r.get(12)?,
            updated_at: r.get(13)?,
            native_session_id: r.get(14).ok().flatten(),
        })
    }

    pub fn get_thread(&self, id: &str) -> AppResult<Option<ThreadEntity>> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT id, project_id, title, provider_id, model_id, harness_mode, permission_mode, reasoning_effort, agent_id, settled, pinned, archived_at, created_at, updated_at, native_session_id
             FROM threads WHERE id = ?1",
            params![id],
            Self::map_thread_row,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn create_thread(
        &self,
        project_id: Option<String>,
        title: Option<String>,
        provider_id: Option<String>,
        model_id: Option<String>,
        harness_mode: Option<String>,
        permission_mode: Option<String>,
        reasoning_effort: Option<String>,
        agent_id: Option<String>,
    ) -> AppResult<ThreadEntity> {
        let now = now_ms();
        let thread = ThreadEntity {
            id: Uuid::new_v4().to_string(),
            project_id,
            title: title.unwrap_or_else(|| "New thread".to_string()),
            provider_id,
            model_id,
            harness_mode: harness_mode.unwrap_or_else(|| "build".to_string()),
            permission_mode: permission_mode.unwrap_or_else(|| "full_access".to_string()),
            reasoning_effort: reasoning_effort.unwrap_or_else(|| "medium".to_string()),
            agent_id: agent_id.unwrap_or_else(|| "main".to_string()),
            settled: false,
            pinned: false,
            archived_at: None,
            created_at: now,
            updated_at: now,
            native_session_id: None,
        };
        self.conn.lock().execute(
            "INSERT INTO threads (id, project_id, title, provider_id, model_id, harness_mode, permission_mode, reasoning_effort, agent_id, settled, pinned, archived_at, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, 0, NULL, ?10, ?10)",
            params![
                thread.id,
                thread.project_id,
                thread.title,
                thread.provider_id,
                thread.model_id,
                thread.harness_mode,
                thread.permission_mode,
                thread.reasoning_effort,
                thread.agent_id,
                thread.created_at
            ],
        )?;
        Ok(thread)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_thread(
        &self,
        id: &str,
        title: Option<String>,
        project_id: Option<Option<String>>,
        provider_id: Option<Option<String>>,
        model_id: Option<Option<String>>,
        harness_mode: Option<String>,
        permission_mode: Option<String>,
        reasoning_effort: Option<String>,
        agent_id: Option<String>,
        settled: Option<bool>,
        pinned: Option<bool>,
        archived: Option<bool>,
    ) -> AppResult<ThreadEntity> {
        let mut t = self
            .get_thread(id)?
            .ok_or_else(|| AppError::msg("Thread not found"))?;
        if let Some(v) = title { t.title = v; }
        if let Some(v) = project_id { t.project_id = v; }
        if let Some(v) = provider_id { t.provider_id = v; }
        if let Some(v) = model_id { t.model_id = v; }
        if let Some(v) = harness_mode { t.harness_mode = v; }
        if let Some(v) = permission_mode { t.permission_mode = v; }
        if let Some(v) = reasoning_effort { t.reasoning_effort = v; }
        if let Some(v) = agent_id { t.agent_id = v; }
        if let Some(v) = settled { t.settled = v; }
        if let Some(v) = pinned { t.pinned = v; }
        if let Some(v) = archived {
            t.archived_at = if v { Some(now_ms()) } else { None };
        }
        t.updated_at = now_ms();
        self.conn.lock().execute(
            "UPDATE threads SET title=?1, project_id=?2, provider_id=?3, model_id=?4, harness_mode=?5, permission_mode=?6, reasoning_effort=?7, agent_id=?8, settled=?9, pinned=?10, archived_at=?11, updated_at=?12 WHERE id=?13",
            params![
                t.title, t.project_id, t.provider_id, t.model_id, t.harness_mode,
                t.permission_mode, t.reasoning_effort, t.agent_id,
                t.settled as i64, t.pinned as i64, t.archived_at, t.updated_at, t.id
            ],
        )?;
        Ok(t)
    }

    pub fn delete_thread(&self, id: &str) -> AppResult<()> {
        self.conn
            .lock()
            .execute("DELETE FROM threads WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn get_thread_native_session(&self, thread_id: &str) -> Option<String> {
        self.conn
            .lock()
            .query_row(
                "SELECT native_session_id FROM threads WHERE id = ?1",
                params![thread_id],
                |r| r.get::<_, Option<String>>(0),
            )
            .ok()
            .flatten()
    }

    pub fn set_thread_native_session(&self, thread_id: &str, session_id: &str) -> AppResult<()> {
        self.conn.lock().execute(
            "UPDATE threads SET native_session_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![session_id, now_ms(), thread_id],
        )?;
        Ok(())
    }

    pub fn clear_archived_threads(&self) -> AppResult<usize> {
        let deleted = self
            .conn
            .lock()
            .execute("DELETE FROM threads WHERE archived_at IS NOT NULL", [])?;
        Ok(deleted)
    }

    // ---- Messages ----
    pub fn list_messages(&self, thread_id: &str) -> AppResult<Vec<MessageEntity>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, thread_id, role, content, reasoning, status, error_text, model_id, tool_calls_json, attachments_json, prompt_tokens, completion_tokens, created_at, finished_at
             FROM messages WHERE thread_id = ?1 ORDER BY created_at ASC",
        )?;
        let rows = stmt
            .query_map(params![thread_id], |r| {
                let tc_raw: String = r.get(8)?;
                let att_raw: String = r.get(9)?;
                Ok(MessageEntity {
                    id: r.get(0)?,
                    thread_id: r.get(1)?,
                    role: r.get(2)?,
                    content: r.get(3)?,
                    reasoning: r.get(4)?,
                    status: r.get(5)?,
                    error_text: r.get(6)?,
                    model_id: r.get(7)?,
                    tool_calls: serde_json::from_str(&tc_raw).unwrap_or_default(),
                    attachments: serde_json::from_str(&att_raw).unwrap_or_default(),
                    prompt_tokens: r.get::<_, Option<i64>>(10)?.map(|v| v as u64),
                    completion_tokens: r.get::<_, Option<i64>>(11)?.map(|v| v as u64),
                    created_at: r.get(12)?,
                    finished_at: r.get(13)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn insert_message(&self, msg: &MessageEntity) -> AppResult<()> {
        let tc_json = serde_json::to_string(&msg.tool_calls)?;
        let att_json = serde_json::to_string(&msg.attachments)?;
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO messages (id, thread_id, role, content, reasoning, status, error_text, model_id, tool_calls_json, attachments_json, prompt_tokens, completion_tokens, created_at, finished_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![
                msg.id,
                msg.thread_id,
                msg.role,
                msg.content,
                msg.reasoning,
                msg.status,
                msg.error_text,
                msg.model_id,
                tc_json,
                att_json,
                msg.prompt_tokens.map(|v| v as i64),
                msg.completion_tokens.map(|v| v as i64),
                msg.created_at,
                msg.finished_at
            ],
        )?;
        conn.execute(
            "UPDATE threads SET updated_at = ?1 WHERE id = ?2",
            params![now_ms(), msg.thread_id],
        )?;
        Ok(())
    }

    pub fn update_message(&self, msg: &MessageEntity) -> AppResult<()> {
        let tc_json = serde_json::to_string(&msg.tool_calls)?;
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE messages SET content=?1, reasoning=?2, status=?3, error_text=?4, model_id=?5, tool_calls_json=?6, prompt_tokens=?7, completion_tokens=?8, finished_at=?9 WHERE id=?10",
            params![
                msg.content,
                msg.reasoning,
                msg.status,
                msg.error_text,
                msg.model_id,
                tc_json,
                msg.prompt_tokens.map(|v| v as i64),
                msg.completion_tokens.map(|v| v as i64),
                msg.finished_at,
                msg.id
            ],
        )?;
        conn.execute(
            "UPDATE threads SET updated_at = ?1 WHERE id = ?2",
            params![now_ms(), msg.thread_id],
        )?;
        Ok(())
    }

    pub fn search_threads(&self, query: &str) -> AppResult<Vec<ThreadSearchHit>> {
        let pattern = format!("%{}%", query.trim().to_lowercase());
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT t.id, t.title, COALESCE(m.content, ''), t.updated_at
             FROM threads t
             LEFT JOIN messages m ON m.thread_id = t.id
             WHERE t.archived_at IS NULL
               AND (LOWER(t.title) LIKE ?1 OR LOWER(COALESCE(m.content, '')) LIKE ?1)
             GROUP BY t.id
             ORDER BY t.updated_at DESC
             LIMIT 30",
        )?;
        let rows = stmt
            .query_map(params![pattern], |r| {
                let raw: String = r.get(2)?;
                Ok(ThreadSearchHit {
                    thread_id: r.get(0)?,
                    title: r.get(1)?,
                    snippet: raw.chars().take(120).collect(),
                    updated_at: r.get(3)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    // ---- File Revisions ----
    pub fn record_revision(
        &self,
        thread_id: &str,
        path: &str,
        before_content: Option<&str>,
        after_content: &str,
    ) -> AppResult<FileRevisionEntity> {
        let operation = if before_content.is_none() { "created" } else { "modified" };
        let before_lines = before_content.map(|s| s.lines().count()).unwrap_or(0);
        let after_lines = after_content.lines().count();
        let added = after_lines.saturating_sub(before_lines).max(1);
        let removed = before_lines.saturating_sub(after_lines);
        let rev = FileRevisionEntity {
            id: Uuid::new_v4().to_string(),
            thread_id: thread_id.to_string(),
            path: path.to_string(),
            operation: operation.to_string(),
            added,
            removed,
            rolled_back: false,
            created_at: now_ms(),
        };
        let before_hash = before_content.map(sha256_hex);
        let after_hash = sha256_hex(after_content);
        self.conn.lock().execute(
            "INSERT INTO file_revisions (id, thread_id, path, operation, before_content, after_content, before_hash, after_hash, added, removed, rolled_back, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, ?11)",
            params![
                rev.id, rev.thread_id, rev.path, rev.operation, before_content, after_content,
                before_hash, after_hash, rev.added as i64, rev.removed as i64, rev.created_at
            ],
        )?;
        Ok(rev)
    }

    pub fn list_revisions(&self, thread_id: &str) -> AppResult<Vec<FileRevisionEntity>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, thread_id, path, operation, added, removed, rolled_back, created_at
             FROM file_revisions WHERE thread_id = ?1 ORDER BY created_at DESC LIMIT 100",
        )?;
        let rows = stmt
            .query_map(params![thread_id], |r| {
                Ok(FileRevisionEntity {
                    id: r.get(0)?,
                    thread_id: r.get(1)?,
                    path: r.get(2)?,
                    operation: r.get(3)?,
                    added: r.get::<_, i64>(4)? as usize,
                    removed: r.get::<_, i64>(5)? as usize,
                    rolled_back: r.get::<_, i64>(6)? != 0,
                    created_at: r.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn rollback_revision(&self, revision_id: &str) -> AppResult<String> {
        let (path, operation, before_content): (String, String, Option<String>) = self
            .conn
            .lock()
            .query_row(
                "SELECT path, operation, before_content FROM file_revisions WHERE id = ?1",
                params![revision_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )?;
        if operation == "created" {
            if Path::new(&path).exists() {
                std::fs::remove_file(&path)?;
            }
        } else if let Some(prev) = before_content {
            std::fs::write(&path, prev)?;
        }
        self.conn.lock().execute(
            "UPDATE file_revisions SET rolled_back = 1 WHERE id = ?1",
            params![revision_id],
        )?;
        Ok(format!("Reverted {path}"))
    }

    // ---- Memories ----
    pub fn list_memories(&self) -> AppResult<Vec<MemoryEntity>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, tier, title, content, created_at, updated_at FROM memories ORDER BY updated_at DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(MemoryEntity {
                    id: r.get(0)?,
                    tier: r.get(1)?,
                    title: r.get(2)?,
                    content: r.get(3)?,
                    created_at: r.get(4)?,
                    updated_at: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn save_memory(&self, tier: &str, title: &str, content: &str) -> AppResult<MemoryEntity> {
        let now = now_ms();
        let m = MemoryEntity {
            id: Uuid::new_v4().to_string(),
            tier: tier.to_string(),
            title: title.to_string(),
            content: content.to_string(),
            created_at: now,
            updated_at: now,
        };
        self.conn.lock().execute(
            "INSERT INTO memories (id, tier, title, content, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
            params![m.id, m.tier, m.title, m.content, now],
        )?;
        Ok(m)
    }

    pub fn delete_memory(&self, id: &str) -> AppResult<()> {
        self.conn
            .lock()
            .execute("DELETE FROM memories WHERE id = ?1", params![id])?;
        Ok(())
    }

    // ---- Snapshots ----
    pub fn list_snapshots(&self) -> AppResult<Vec<SnapshotEntry>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, name, project_id, thread_id, summary, file_count, created_at FROM snapshots ORDER BY created_at DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(SnapshotEntry {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    project_id: r.get(2)?,
                    thread_id: r.get(3)?,
                    summary: r.get(4)?,
                    file_count: r.get::<_, i64>(5)? as usize,
                    created_at: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn create_snapshot(
        &self,
        project_id: Option<String>,
        thread_id: Option<String>,
        name: String,
    ) -> AppResult<SnapshotEntry> {
        let (summary, file_count) = if let Some(pid) = project_id.as_deref() {
            if let Some(proj) = self.get_project(pid)? {
                let gs = git::get_summary(&proj.path);
                let desc = if gs.is_repo {
                    format!("Branch {} · {} modified file(s)", gs.branch, gs.files.len())
                } else {
                    format!("Workspace {}", proj.name)
                };
                (desc, gs.files.len())
            } else {
                ("Workspace checkpoint".to_string(), 0)
            }
        } else {
            ("Global checkpoint".to_string(), 0)
        };

        let entry = SnapshotEntry {
            id: Uuid::new_v4().to_string(),
            name,
            project_id,
            thread_id,
            summary,
            file_count,
            created_at: now_ms(),
        };
        self.conn.lock().execute(
            "INSERT INTO snapshots (id, name, project_id, thread_id, summary, file_count, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![entry.id, entry.name, entry.project_id, entry.thread_id, entry.summary, entry.file_count as i64, entry.created_at],
        )?;
        Ok(entry)
    }

    pub fn delete_snapshot(&self, id: &str) -> AppResult<()> {
        self.conn
            .lock()
            .execute("DELETE FROM snapshots WHERE id = ?1", params![id])?;
        Ok(())
    }

    // ---- Scheduled Tasks ----
    pub fn list_scheduled_tasks(&self) -> AppResult<Vec<ScheduledTask>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, name, prompt, cron, project_id, enabled, last_run_at, next_run_at FROM scheduled_tasks ORDER BY name ASC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ScheduledTask {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    prompt: r.get(2)?,
                    cron: r.get(3)?,
                    project_id: r.get(4)?,
                    enabled: r.get::<_, i64>(5)? != 0,
                    last_run_at: r.get(6)?,
                    next_run_at: r.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn upsert_scheduled_task(
        &self,
        id: Option<String>,
        name: String,
        prompt: String,
        cron: String,
        project_id: Option<String>,
        enabled: bool,
    ) -> AppResult<ScheduledTask> {
        let task = ScheduledTask {
            id: id.unwrap_or_else(|| Uuid::new_v4().to_string()),
            name,
            prompt,
            cron,
            project_id,
            enabled,
            last_run_at: None,
            next_run_at: None,
        };
        self.conn.lock().execute(
            "INSERT INTO scheduled_tasks (id, name, prompt, cron, project_id, enabled, last_run_at, next_run_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, NULL)
             ON CONFLICT(id) DO UPDATE SET name=excluded.name, prompt=excluded.prompt, cron=excluded.cron, project_id=excluded.project_id, enabled=excluded.enabled",
            params![task.id, task.name, task.prompt, task.cron, task.project_id, task.enabled as i64],
        )?;
        Ok(task)
    }

    pub fn get_scheduled_task(&self, id: &str) -> AppResult<Option<ScheduledTask>> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT id, name, prompt, cron, project_id, enabled, last_run_at, next_run_at FROM scheduled_tasks WHERE id = ?1",
            params![id],
            |r| {
                Ok(ScheduledTask {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    prompt: r.get(2)?,
                    cron: r.get(3)?,
                    project_id: r.get(4)?,
                    enabled: r.get::<_, i64>(5)? != 0,
                    last_run_at: r.get(6)?,
                    next_run_at: r.get(7)?,
                })
            },
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn touch_scheduled_task_run(&self, id: &str) -> AppResult<()> {
        self.conn.lock().execute(
            "UPDATE scheduled_tasks SET last_run_at = ?1 WHERE id = ?2",
            params![now_ms(), id],
        )?;
        Ok(())
    }

    pub fn delete_scheduled_task(&self, id: &str) -> AppResult<()> {
        self.conn
            .lock()
            .execute("DELETE FROM scheduled_tasks WHERE id = ?1", params![id])?;
        Ok(())
    }

    // ---- Model Quirks ----
    pub fn get_quirk(&self, provider_id: &str, model_id: &str) -> Option<ModelQuirk> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT provider_id, model_id, omit_stream_options, omit_reasoning_effort, use_xml_tools, force_chat_completions
             FROM model_quirks WHERE provider_id = ?1 AND model_id = ?2",
            params![provider_id, model_id],
            |r| {
                Ok(ModelQuirk {
                    provider_id: r.get(0)?,
                    model_id: r.get(1)?,
                    omit_stream_options: r.get::<_, i64>(2)? != 0,
                    omit_reasoning_effort: r.get::<_, i64>(3)? != 0,
                    use_xml_tools: r.get::<_, i64>(4)? != 0,
                    force_chat_completions: r.get::<_, i64>(5)? != 0,
                })
            },
        )
        .optional()
        .ok()
        .flatten()
    }

    pub fn save_quirk(&self, q: &ModelQuirk) {
        let _ = self.conn.lock().execute(
            "INSERT INTO model_quirks (provider_id, model_id, omit_stream_options, omit_reasoning_effort, use_xml_tools, force_chat_completions, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(provider_id, model_id) DO UPDATE SET
               omit_stream_options=excluded.omit_stream_options,
               omit_reasoning_effort=excluded.omit_reasoning_effort,
               use_xml_tools=excluded.use_xml_tools,
               force_chat_completions=excluded.force_chat_completions,
               updated_at=excluded.updated_at",
            params![
                q.provider_id, q.model_id, q.omit_stream_options as i64,
                q.omit_reasoning_effort as i64, q.use_xml_tools as i64,
                q.force_chat_completions as i64, now_ms()
            ],
        );
    }

    // ---- Stats & Maintenance ----
    pub fn usage_stats(&self) -> AppResult<UsageStats> {
        let conn = self.conn.lock();
        let total_threads: i64 = conn.query_row("SELECT COUNT(*) FROM threads", [], |r| r.get(0))?;
        let total_messages: i64 = conn.query_row("SELECT COUNT(*) FROM messages", [], |r| r.get(0))?;
        let total_prompt_tokens: i64 = conn.query_row(
            "SELECT COALESCE(SUM(prompt_tokens), 0) FROM messages",
            [],
            |r| r.get(0),
        )?;
        let total_completion_tokens: i64 = conn.query_row(
            "SELECT COALESCE(SUM(completion_tokens), 0) FROM messages",
            [],
            |r| r.get(0),
        )?;
        let total_revisions: i64 = conn.query_row("SELECT COUNT(*) FROM file_revisions", [], |r| r.get(0))?;
        Ok(UsageStats {
            total_threads: total_threads as u64,
            total_messages: total_messages as u64,
            total_prompt_tokens: total_prompt_tokens as u64,
            total_completion_tokens: total_completion_tokens as u64,
            total_revisions: total_revisions as u64,
        })
    }

    pub fn vacuum(&self) -> AppResult<(u64, u64)> {
        let before = self.db_size_bytes();
        self.conn.lock().execute_batch("VACUUM;")?;
        let after = self.db_size_bytes();
        Ok((before.saturating_sub(after), after))
    }

    // ---- Per-Project Skills & MCP Bindings ----

    pub fn get_project_extensions(&self, project_id: &str) -> ProjectExtensionsConfig {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT project_id, skill_mode, enabled_skills_json, disabled_skills_json, auto_mcp_json, updated_at
             FROM project_extensions WHERE project_id = ?1",
            params![project_id],
            |r| {
                let en: String = r.get(2)?;
                let dis: String = r.get(3)?;
                let mcp: String = r.get(4)?;
                Ok(ProjectExtensionsConfig {
                    project_id: r.get(0)?,
                    skill_mode: r.get(1)?,
                    enabled_skills: serde_json::from_str(&en).unwrap_or_default(),
                    disabled_skills: serde_json::from_str(&dis).unwrap_or_default(),
                    auto_mcp_servers: serde_json::from_str(&mcp).unwrap_or_default(),
                    updated_at: r.get(5)?,
                })
            },
        )
        .unwrap_or_else(|_| ProjectExtensionsConfig {
            project_id: project_id.to_string(),
            skill_mode: "inherit".into(),
            enabled_skills: vec![],
            disabled_skills: vec![],
            auto_mcp_servers: vec![],
            updated_at: now_ms(),
        })
    }

    pub fn list_project_extensions(&self) -> AppResult<Vec<ProjectExtensionsConfig>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT project_id, skill_mode, enabled_skills_json, disabled_skills_json, auto_mcp_json, updated_at
             FROM project_extensions",
        )?;
        let rows = stmt
            .query_map([], |r| {
                let en: String = r.get(2)?;
                let dis: String = r.get(3)?;
                let mcp: String = r.get(4)?;
                Ok(ProjectExtensionsConfig {
                    project_id: r.get(0)?,
                    skill_mode: r.get(1)?,
                    enabled_skills: serde_json::from_str(&en).unwrap_or_default(),
                    disabled_skills: serde_json::from_str(&dis).unwrap_or_default(),
                    auto_mcp_servers: serde_json::from_str(&mcp).unwrap_or_default(),
                    updated_at: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn save_project_extensions(
        &self,
        mut cfg: ProjectExtensionsConfig,
    ) -> AppResult<ProjectExtensionsConfig> {
        cfg.updated_at = now_ms();
        let en = serde_json::to_string(&cfg.enabled_skills)?;
        let dis = serde_json::to_string(&cfg.disabled_skills)?;
        let mcp = serde_json::to_string(&cfg.auto_mcp_servers)?;
        self.conn.lock().execute(
            "INSERT INTO project_extensions (project_id, skill_mode, enabled_skills_json, disabled_skills_json, auto_mcp_json, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(project_id) DO UPDATE SET
               skill_mode = excluded.skill_mode,
               enabled_skills_json = excluded.enabled_skills_json,
               disabled_skills_json = excluded.disabled_skills_json,
               auto_mcp_json = excluded.auto_mcp_json,
               updated_at = excluded.updated_at",
            params![cfg.project_id, cfg.skill_mode, en, dis, mcp, cfg.updated_at],
        )?;
        Ok(cfg)
    }

    // ---- Subagent Runs Lineage ----

    pub fn upsert_subagent_run(&self, run: &SubagentRunEntity) -> AppResult<()> {
        self.conn.lock().execute(
            "INSERT INTO subagent_runs (id, thread_id, role, model_id, prompt, status, output, worktree_path, created_at, finished_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(id) DO UPDATE SET
               status = excluded.status,
               output = excluded.output,
               finished_at = excluded.finished_at",
            params![
                run.id,
                run.thread_id,
                run.role,
                run.model_id,
                run.prompt,
                run.status,
                run.output,
                run.worktree_path,
                run.created_at,
                run.finished_at
            ],
        )?;
        Ok(())
    }

    pub fn list_subagent_runs(&self, thread_id: Option<&str>) -> AppResult<Vec<SubagentRunEntity>> {
        let conn = self.conn.lock();
        let mut out = Vec::new();
        if let Some(tid) = thread_id {
            let mut stmt = conn.prepare(
                "SELECT id, thread_id, role, model_id, prompt, status, output, worktree_path, created_at, finished_at
                 FROM subagent_runs WHERE thread_id = ?1 ORDER BY created_at DESC LIMIT 60",
            )?;
            let rows = stmt.query_map(params![tid], |r| {
                Ok(SubagentRunEntity {
                    id: r.get(0)?,
                    thread_id: r.get(1)?,
                    role: r.get(2)?,
                    model_id: r.get(3)?,
                    prompt: r.get(4)?,
                    status: r.get(5)?,
                    output: r.get(6)?,
                    worktree_path: r.get(7)?,
                    created_at: r.get(8)?,
                    finished_at: r.get(9)?,
                })
            })?;
            for row in rows {
                out.push(row?);
            }
        } else {
            let mut stmt = conn.prepare(
                "SELECT id, thread_id, role, model_id, prompt, status, output, worktree_path, created_at, finished_at
                 FROM subagent_runs ORDER BY created_at DESC LIMIT 60",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok(SubagentRunEntity {
                    id: r.get(0)?,
                    thread_id: r.get(1)?,
                    role: r.get(2)?,
                    model_id: r.get(3)?,
                    prompt: r.get(4)?,
                    status: r.get(5)?,
                    output: r.get(6)?,
                    worktree_path: r.get(7)?,
                    created_at: r.get(8)?,
                    finished_at: r.get(9)?,
                })
            })?;
            for row in rows {
                out.push(row?);
            }
        }
        Ok(out)
    }

    /// Compacts older turns in a thread into a single concise context summary message, keeping the newest `keep_tail` messages.
    pub fn compact_thread_messages(&self, thread_id: &str, keep_tail: usize) -> AppResult<(usize, usize)> {
        let msgs = self.list_messages(thread_id)?;
        let keep = keep_tail.max(2);
        if msgs.len() <= keep + 1 {
            return Ok((0, msgs.len()));
        }
        let split_at = msgs.len() - keep;
        let older = &msgs[..split_at];
        let mut summary = format!(
            "[Compacted Context Summary — {} earlier messages condensed to preserve context window]\n\n",
            older.len()
        );
        for m in older {
            let snippet: String = m
                .content
                .lines()
                .filter(|l| !l.trim().is_empty())
                .take(4)
                .collect::<Vec<_>>()
                .join(" ")
                .chars()
                .take(260)
                .collect();
            if !snippet.is_empty() {
                summary.push_str(&format!("- **{}**: {}\n", m.role, snippet));
            }
        }

        let first_ts = older.first().map(|m| m.created_at).unwrap_or_else(now_ms);
        let conn = self.conn.lock();
        for m in older {
            conn.execute("DELETE FROM messages WHERE id = ?1", params![m.id])?;
        }
        let summary_id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO messages (id, thread_id, role, content, reasoning, status, error_text, model_id, tool_calls_json, attachments_json, prompt_tokens, completion_tokens, created_at, finished_at)
             VALUES (?1, ?2, 'assistant', ?3, NULL, 'complete', NULL, 'compactor', '[]', '[]', NULL, NULL, ?4, ?4)",
            params![summary_id, thread_id, summary, first_ts],
        )?;
        Ok((older.len(), keep + 1))
    }

    // ---- Mobile Remote Paired Devices (SHA-256 token hashes only) ----
    pub fn insert_remote_device(
        &self,
        id: &str,
        name: &str,
        platform: &str,
        token_hash: &str,
    ) -> AppResult<kx3_remote_protocol::RemoteDeviceInfo> {
        let now = now_ms();
        self.conn.lock().execute(
            "INSERT INTO remote_devices (id, name, platform, token_hash, created_at, last_seen_at, revoked)
             VALUES (?1, ?2, ?3, ?4, ?5, ?5, 0)",
            params![id, name, platform, token_hash, now],
        )?;
        Ok(kx3_remote_protocol::RemoteDeviceInfo {
            id: id.to_string(),
            name: name.to_string(),
            platform: platform.to_string(),
            created_at: now,
            last_seen_at: now,
            revoked: false,
        })
    }

    pub fn list_remote_devices(&self) -> AppResult<Vec<kx3_remote_protocol::RemoteDeviceInfo>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, name, platform, created_at, last_seen_at, revoked
             FROM remote_devices ORDER BY revoked ASC, last_seen_at DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(kx3_remote_protocol::RemoteDeviceInfo {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    platform: r.get(2)?,
                    created_at: r.get(3)?,
                    last_seen_at: r.get(4)?,
                    revoked: r.get::<_, i64>(5)? != 0,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn verify_remote_token_hash(&self, token_hash: &str) -> AppResult<Option<String>> {
        let conn = self.conn.lock();
        let device_id: Option<String> = conn
            .query_row(
                "SELECT id FROM remote_devices WHERE token_hash = ?1 AND revoked = 0",
                params![token_hash],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(ref id) = device_id {
            let _ = conn.execute(
                "UPDATE remote_devices SET last_seen_at = ?1 WHERE id = ?2",
                params![now_ms(), id],
            );
        }
        Ok(device_id)
    }

    pub fn revoke_remote_device(&self, id: &str) -> AppResult<bool> {
        let changed = self.conn.lock().execute(
            "UPDATE remote_devices SET revoked = 1 WHERE id = ?1",
            params![id],
        )?;
        Ok(changed > 0)
    }

    pub fn delete_remote_device(&self, id: &str) -> AppResult<()> {
        self.conn
            .lock()
            .execute("DELETE FROM remote_devices WHERE id = ?1", params![id])?;
        Ok(())
    }

    // ---- Universal Tier Lists CRUD ----
    pub fn list_tier_lists(&self) -> AppResult<Vec<TierListEntity>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, title, category, data_json, created_at, updated_at
             FROM tier_lists ORDER BY updated_at DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(TierListEntity {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    category: r.get(2)?,
                    data_json: r.get(3)?,
                    created_at: r.get(4)?,
                    updated_at: r.get(5)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn upsert_tier_list(
        &self,
        id: Option<String>,
        title: String,
        category: String,
        data_json: String,
    ) -> AppResult<TierListEntity> {
        let now = now_ms();
        let tid = id
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let created_at: i64 = self
            .conn
            .lock()
            .query_row(
                "SELECT created_at FROM tier_lists WHERE id = ?1",
                params![tid],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or(now);

        self.conn.lock().execute(
            "INSERT INTO tier_lists (id, title, category, data_json, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET
               title = excluded.title,
               category = excluded.category,
               data_json = excluded.data_json,
               updated_at = excluded.updated_at",
            params![tid, title, category, data_json, created_at, now],
        )?;
        Ok(TierListEntity {
            id: tid,
            title,
            category,
            data_json,
            created_at,
            updated_at: now,
        })
    }

    pub fn delete_tier_list(&self, id: &str) -> AppResult<()> {
        self.conn
            .lock()
            .execute("DELETE FROM tier_lists WHERE id = ?1", params![id])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqlite_crud_threads_messages_and_settings() {
        let tmp = std::env::temp_dir().join(format!("kx3_test_{}.db", Uuid::new_v4()));
        let db = Database::open(tmp.clone()).expect("open db");

        let mut settings = db.get_settings().expect("default settings");
        assert!(!settings.providers.is_empty());
        settings.general.project_grouping = false;
        db.save_settings(&settings).expect("save settings");
        assert!(!db.get_settings().unwrap().general.project_grouping);

        let t = db
            .create_thread(None, Some("Test Thread".into()), None, None, None, None, None, None)
            .expect("create thread");
        let msg = MessageEntity {
            id: Uuid::new_v4().to_string(),
            thread_id: t.id.clone(),
            role: "user".into(),
            content: "Hello Agent KX3".into(),
            reasoning: None,
            status: "complete".into(),
            error_text: None,
            model_id: None,
            tool_calls: vec![],
            attachments: vec![],
            prompt_tokens: Some(12),
            completion_tokens: Some(34),
            created_at: now_ms(),
            finished_at: Some(now_ms()),
        };
        db.insert_message(&msg).expect("insert msg");
        let loaded = db.list_messages(&t.id).expect("list messages");
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].content, "Hello Agent KX3");

        let stats = db.usage_stats().expect("stats");
        assert_eq!(stats.total_prompt_tokens, 12);
        assert_eq!(stats.total_completion_tokens, 34);

        let _ = std::fs::remove_file(tmp);
    }

    #[test]
    fn revisions_record_and_rollback_restores_disk_file() {
        let tmp_db = std::env::temp_dir().join(format!("kx3_rev_{}.db", Uuid::new_v4()));
        let tmp_file = std::env::temp_dir().join(format!("kx3_target_{}.txt", Uuid::new_v4()));
        let db = Database::open(tmp_db.clone()).expect("open db");
        let t = db
            .create_thread(None, Some("Rev Test".into()), None, None, None, None, None, None)
            .expect("thread");

        std::fs::write(&tmp_file, "line1\nline2\n").expect("write original");
        let rev = db
            .record_revision(&t.id, &tmp_file.to_string_lossy(), Some("line1\nline2\n"), "line1\nchanged\nline3\n")
            .expect("record rev");
        std::fs::write(&tmp_file, "line1\nchanged\nline3\n").expect("write modified");

        db.rollback_revision(&rev.id).expect("rollback");
        let restored = std::fs::read_to_string(&tmp_file).expect("read restored");
        assert_eq!(restored, "line1\nline2\n");

        let revs = db.list_revisions(&t.id).expect("list revs");
        assert!(revs[0].rolled_back);

        let _ = std::fs::remove_file(tmp_file);
        let _ = std::fs::remove_file(tmp_db);
    }

    #[test]
    fn model_quirks_roundtrip_and_settings_json_camel_case() {
        let tmp_db = std::env::temp_dir().join(format!("kx3_quirk_{}.db", Uuid::new_v4()));
        let db = Database::open(tmp_db.clone()).expect("open db");

        let q = ModelQuirk {
            provider_id: "deepseek-default".into(),
            model_id: "deepseek-reasoner".into(),
            omit_stream_options: true,
            omit_reasoning_effort: false,
            use_xml_tools: true,
            force_chat_completions: false,
        };
        db.save_quirk(&q);
        let loaded = db.get_quirk("deepseek-default", "deepseek-reasoner").expect("quirk present");
        assert!(loaded.omit_stream_options);
        assert!(loaded.use_xml_tools);

        let defaults = db.restore_default_settings().expect("defaults");
        let serialized = serde_json::to_string(&defaults).expect("serialize camelCase");
        assert!(serialized.contains("\"threadNotifications\""));
        assert!(serialized.contains("\"projectGrouping\""));
        assert!(serialized.contains("\"showNightlyGlow\""));

        let _ = std::fs::remove_file(tmp_db);
    }

    #[test]
    fn project_extensions_subagents_and_compaction_work() {
        let tmp_db = std::env::temp_dir().join(format!("kx3_v20_{}.db", Uuid::new_v4()));
        let db = Database::open(tmp_db.clone()).expect("open db");

        let cfg = ProjectExtensionsConfig {
            project_id: "proj-blender".into(),
            skill_mode: "custom".into(),
            enabled_skills: vec!["blender-mcp".into(), "free-3d".into()],
            disabled_skills: vec![],
            auto_mcp_servers: vec!["blender".into(), "firecrawl".into()],
            updated_at: 0,
        };
        db.save_project_extensions(cfg).expect("save proj ext");
        let loaded = db.get_project_extensions("proj-blender");
        assert_eq!(loaded.skill_mode, "custom");
        assert_eq!(loaded.enabled_skills.len(), 2);
        assert_eq!(loaded.auto_mcp_servers, vec!["blender", "firecrawl"]);

        let t = db.create_thread(None, Some("Compact Test".into()), None, None, None, None, None, None).unwrap();
        for i in 0..8 {
            db.insert_message(&MessageEntity {
                id: Uuid::new_v4().to_string(),
                thread_id: t.id.clone(),
                role: if i % 2 == 0 { "user".into() } else { "assistant".into() },
                content: format!("Turn message #{i} with workspace details."),
                reasoning: None,
                status: "complete".into(),
                error_text: None,
                model_id: None,
                tool_calls: vec![],
                attachments: vec![],
                prompt_tokens: Some(100),
                completion_tokens: Some(100),
                created_at: now_ms() + i,
                finished_at: Some(now_ms() + i),
            }).unwrap();
        }
        let (removed, remaining) = db.compact_thread_messages(&t.id, 3).expect("compact");
        assert_eq!(removed, 5);
        assert_eq!(remaining, 4);

        db.upsert_subagent_run(&SubagentRunEntity {
            id: "sub-1".into(),
            thread_id: t.id.clone(),
            role: "Code Reviewer".into(),
            model_id: "gpt-6.3-astra".into(),
            prompt: "Audit diff".into(),
            status: "done".into(),
            output: "All green".into(),
            worktree_path: None,
            created_at: now_ms(),
            finished_at: Some(now_ms()),
        }).unwrap();
        assert_eq!(db.list_subagent_runs(Some(&t.id)).unwrap().len(), 1);
        let _ = std::fs::remove_file(tmp_db);
    }

    #[test]
    fn tier_lists_crud_works() {
        let tmp_db = std::env::temp_dir().join(format!("kx3_tier_{}.db", Uuid::new_v4()));
        let db = Database::open(tmp_db.clone()).expect("open db");
        let saved = db
            .upsert_tier_list(
                None,
                "Best Rust LLMs".into(),
                "AI Models".into(),
                r##"{"tiers":[{"id":"S","label":"S","color":"#ef4444","items":[]}],"unranked":[]}"##.into(),
            )
            .expect("insert tier list");
        let all = db.list_tier_lists().expect("list");
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].title, "Best Rust LLMs");

        let updated = db
            .upsert_tier_list(
                Some(saved.id.clone()),
                "Best Rust LLMs 2026".into(),
                "AI Models".into(),
                all[0].data_json.clone(),
            )
            .expect("update");
        assert_eq!(updated.id, saved.id);
        assert_eq!(db.list_tier_lists().unwrap()[0].title, "Best Rust LLMs 2026");

        db.delete_tier_list(&saved.id).expect("delete");
        assert!(db.list_tier_lists().unwrap().is_empty());
        let _ = std::fs::remove_file(tmp_db);
    }
}
