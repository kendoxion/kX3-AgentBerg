use crate::db::{now_ms, sha256_hex, Database, MessageEntity, ModelQuirk, ToolCallItem};
use crate::error::{AppError, AppResult};
use crate::git;
use crate::settings::{AppSettings, ProviderProfile};
use futures_util::StreamExt;
use ignore::WalkBuilder;
use parking_lot::Mutex;
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use std::time::Instant;
use tauri::{AppHandle, Emitter};
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
    pub provider_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_window: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reasoning: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderTestResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub message: String,
    pub model_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApprovalRequestEvent {
    pub approval_id: String,
    pub thread_id: String,
    pub tool_name: String,
    pub arguments: String,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatStreamEvent {
    pub thread_id: String,
    pub message_id: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub delta: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_call: Option<ToolCallItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub approval: Option<ApprovalRequestEvent>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prompt_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub completion_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

#[derive(Default)]
pub struct HarnessCoordinator {
    active_tokens: Mutex<HashMap<String, CancellationToken>>,
    approvals: Mutex<HashMap<String, oneshot::Sender<bool>>>,
}

impl HarnessCoordinator {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn start_token(&self, thread_id: &str) -> CancellationToken {
        let mut map = self.active_tokens.lock();
        if let Some(prev) = map.remove(thread_id) {
            prev.cancel();
        }
        let token = CancellationToken::new();
        map.insert(thread_id.to_string(), token.clone());
        token
    }

    pub fn cancel(&self, thread_id: &str) {
        if let Some(tok) = self.active_tokens.lock().remove(thread_id) {
            tok.cancel();
        }
    }

    pub fn finish(&self, thread_id: &str) {
        self.active_tokens.lock().remove(thread_id);
    }

    pub fn register_approval(&self, approval_id: String) -> oneshot::Receiver<bool> {
        let (tx, rx) = oneshot::channel();
        self.approvals.lock().insert(approval_id, tx);
        rx
    }

    pub fn resolve_approval(&self, approval_id: &str, approved: bool) -> bool {
        if let Some(tx) = self.approvals.lock().remove(approval_id) {
            let _ = tx.send(approved);
            true
        } else {
            false
        }
    }
}

pub fn build_http_client(settings: &AppSettings) -> AppResult<reqwest::Client> {
    let mut builder = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(20))
        .timeout(std::time::Duration::from_secs(300));
    let proxy = settings.sharing.proxy_url.trim();
    if !proxy.is_empty() {
        let p = reqwest::Proxy::all(proxy).map_err(|e| AppError::msg(format!("Invalid proxy: {e}")))?;
        builder = builder.proxy(p);
    }
    Ok(builder.build()?)
}

fn normalize_base(url: &str) -> String {
    url.trim().trim_end_matches('/').to_string()
}

fn apply_auth_headers(
    mut req: reqwest::RequestBuilder,
    provider: &ProviderProfile,
) -> reqwest::RequestBuilder {
    let key = provider.api_key.trim();
    match provider.format.as_str() {
        "ANTHROPIC" => {
            if !key.is_empty() {
                req = req.header("x-api-key", key);
            }
            req = req
                .header("anthropic-version", "2023-06-01")
                .header("anthropic-beta", "interleaved-thinking-2025-05-14");
        }
        "GEMINI" => {
            if !key.is_empty() {
                req = req.header("x-goog-api-key", key);
            }
        }
        _ => {
            if !key.is_empty() {
                req = req.header("Authorization", format!("Bearer {key}"));
            }
        }
    }
    for h in &provider.extra_headers {
        if !h.name.trim().is_empty() {
            req = req.header(h.name.trim(), h.value.trim());
        }
    }
    req
}

pub async fn list_models(settings: &AppSettings, provider: &ProviderProfile) -> AppResult<Vec<ModelInfo>> {
    if provider.format == "CLAUDE_CLI" {
        return Ok(crate::cli_providers::default_cli_models(&provider.id, "claude"));
    }
    if provider.format == "CODEX_CLI" {
        return Ok(crate::cli_providers::default_cli_models(&provider.id, "codex"));
    }
    let client = build_http_client(settings)?;
    let base = normalize_base(&provider.base_url);
    let url = match provider.format.as_str() {
        "GEMINI" => format!("{base}/models"),
        _ => format!("{base}/models"),
    };

    let req = apply_auth_headers(client.get(&url), provider);
    if let Ok(resp) = req.send().await {
        if resp.status().is_success() {
            if let Ok(json_val) = resp.json::<Value>().await {
                let mut out = Vec::new();
                if let Some(arr) = json_val.get("data").and_then(|v| v.as_array()) {
                    for item in arr.iter().take(120) {
                        if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                            out.push(ModelInfo {
                                id: id.to_string(),
                                name: item.get("name").and_then(|v| v.as_str()).unwrap_or(id).to_string(),
                                provider_id: provider.id.clone(),
                                context_window: item.get("context_length").and_then(|v| v.as_u64()),
                                reasoning: Some(id.contains("reason") || id.contains("r1") || id.starts_with("o1") || id.starts_with("o3")),
                            });
                        }
                    }
                } else if let Some(arr) = json_val.get("models").and_then(|v| v.as_array()) {
                    for item in arr.iter().take(120) {
                        if let Some(raw_name) = item.get("name").and_then(|v| v.as_str()) {
                            let id = raw_name.strip_prefix("models/").unwrap_or(raw_name);
                            out.push(ModelInfo {
                                id: id.to_string(),
                                name: item.get("displayName").and_then(|v| v.as_str()).unwrap_or(id).to_string(),
                                provider_id: provider.id.clone(),
                                context_window: item.get("inputTokenLimit").and_then(|v| v.as_u64()),
                                reasoning: Some(id.contains("2.5") || id.contains("thinking")),
                            });
                        }
                    }
                }
                if !out.is_empty() {
                    return Ok(out);
                }
            }
        }
    }

    // Curated December 2026 fallback catalog so dropdown is always up-to-date
    let defaults: Vec<(&str, &str, u64, bool)> = match provider.format.as_str() {
        "ANTHROPIC" => vec![
            ("claude-opus-5-5", "Claude Opus 5.5", 1_000_000, true),
            ("claude-fable-5-2", "Claude Fable 5.2", 1_000_000, true),
            ("claude-sonnet-5-5", "Claude Sonnet 5.5", 1_000_000, true),
            ("claude-haiku-5-5", "Claude Haiku 5.5", 1_000_000, false),
        ],
        "GEMINI" => vec![
            ("gemini-4-carbon", "Gemini 4 Carbon", 1_000_000, true),
            ("gemini-4-neon", "Gemini 4 Neon", 1_000_000, true),
            ("gemini-4-hydrogen", "Gemini 4 Hydrogen", 1_000_000, true),
            ("gemini-3.8-flash", "Gemini 3.8 Flash", 1_000_000, true),
            ("gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite", 1_000_000, false),
        ],
        "DEEPSEEK" => vec![
            ("DeepSeek-V4.1-Flash-1214", "DeepSeek V4.1 Flash (1214)", 1_000_000, true),
            ("deepseek-v4-pro", "DeepSeek V4 Pro", 1_000_000, true),
            ("deepseek-flash", "DeepSeek V4.1 Flash", 1_000_000, true),
            ("deepseek-reasoner", "DeepSeek R1", 131_072, true),
            ("deepseek-chat", "DeepSeek V3", 131_072, false),
        ],
        "PERPLEXITY" => vec![
            ("sonar-deep-research", "Perplexity Deep Research", 128_000, true),
            ("sonar-reasoning-pro", "Perplexity Sonar Reasoning Pro", 128_000, true),
            ("sonar-pro", "Perplexity Sonar Pro", 128_000, false),
            ("sonar", "Perplexity Sonar", 128_000, false),
        ],
        "OPENAI" | "OPENAI_RESPONSES" | "KX3_GATEWAY" => vec![
            ("gpt-6.3-astra", "GPT-6.3 Astra", 1_050_000, true),
            ("gpt-6.2-sol", "GPT-6.2 Sol", 1_050_000, true),
            ("gpt-6.1-sol", "GPT-6.1 Sol", 1_050_000, true),
            ("gpt-6.1-terra", "GPT-6.1 Terra", 1_050_000, true),
            ("gpt-6-luna", "GPT-6 Luna", 256_000, false),
            ("gpt-5.6", "GPT-5.6", 400_000, true),
        ],
        _ => vec![(provider.default_model.as_str(), provider.default_model.as_str(), 128_000, false)],
    };

    Ok(defaults
        .into_iter()
        .filter(|(id, _, _, _)| !id.is_empty())
        .map(|(id, name, ctx, reasoning)| ModelInfo {
            id: id.to_string(),
            name: name.to_string(),
            provider_id: provider.id.clone(),
            context_window: Some(ctx),
            reasoning: Some(reasoning),
        })
        .collect())
}

pub async fn test_provider(settings: &AppSettings, provider: &ProviderProfile) -> ProviderTestResult {
    let t0 = Instant::now();
    let client = match build_http_client(settings) {
        Ok(c) => c,
        Err(e) => {
            return ProviderTestResult {
                ok: false,
                latency_ms: t0.elapsed().as_millis() as u64,
                message: e.to_string(),
                model_count: 0,
            }
        }
    };
    let base = normalize_base(&provider.base_url);
    let url = format!("{base}/models");
    let req = apply_auth_headers(client.get(&url), provider);
    match req.send().await {
        Ok(res) => {
            let status = res.status();
            let latency_ms = t0.elapsed().as_millis() as u64;
            if status.is_success() {
                let body = res.json::<Value>().await.unwrap_or(Value::Null);
                let count = body
                    .get("data")
                    .and_then(|v| v.as_array())
                    .or_else(|| body.get("models").and_then(|v| v.as_array()))
                    .map(|a| a.len())
                    .unwrap_or(1);
                ProviderTestResult {
                    ok: true,
                    latency_ms,
                    message: format!("HTTP {status} OK"),
                    model_count: count,
                }
            } else {
                let err_txt = res.text().await.unwrap_or_default();
                ProviderTestResult {
                    ok: false,
                    latency_ms,
                    message: format!("HTTP {status}: {}", err_txt.chars().take(140).collect::<String>()),
                    model_count: 0,
                }
            }
        }
        Err(e) => ProviderTestResult {
            ok: false,
            latency_ms: t0.elapsed().as_millis() as u64,
            message: e.to_string(),
            model_count: 0,
        },
    }
}

fn harness_tools_schema() -> Vec<Value> {
    vec![
        json!({
            "type": "function",
            "function": {
                "name": "read_file",
                "description": "Read a workspace file with 1-based line numbers and 4-char SHA-256 line hashes.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string", "description": "Relative or absolute path to file" },
                        "start_line": { "type": "integer", "description": "Optional 1-based start line" },
                        "end_line": { "type": "integer", "description": "Optional 1-based end line" }
                    },
                    "required": ["path"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "write_file",
                "description": "Create or overwrite a file in the workspace. Automatically records a reversible revision.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string" },
                        "content": { "type": "string" }
                    },
                    "required": ["path", "content"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "edit_file",
                "description": "Replace exact text target with replacement inside an existing file.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string" },
                        "target": { "type": "string" },
                        "replacement": { "type": "string" }
                    },
                    "required": ["path", "target", "replacement"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "list_files",
                "description": "List files inside a workspace directory respecting .gitignore.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string", "description": "Relative directory (default '.')" },
                        "max_depth": { "type": "integer", "description": "Max directory depth (default 3)" }
                    }
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "grep_files",
                "description": "Search workspace files using a regex pattern.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "pattern": { "type": "string" },
                        "path": { "type": "string", "description": "Optional subdirectory" }
                    },
                    "required": ["pattern"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "git_diff",
                "description": "Inspect git status and unified diff in the active workspace.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "file_path": { "type": "string" },
                        "staged": { "type": "boolean" }
                    }
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "run_command",
                "description": "Execute a shell command in the active workspace directory and return stdout/stderr.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "command": { "type": "string" }
                    },
                    "required": ["command"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "memory_save",
                "description": "Persist a reusable fact or user preference in SQLite memory.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "title": { "type": "string" },
                        "content": { "type": "string" }
                    },
                    "required": ["title", "content"]
                }
            }
        }),
    ]
}

fn is_mutating_tool(name: &str) -> bool {
    matches!(name, "write_file" | "edit_file" | "run_command")
}

fn resolve_workspace_path(workspace: Option<&str>, raw: &str) -> std::path::PathBuf {
    let p = Path::new(raw);
    if p.is_absolute() {
        p.to_path_buf()
    } else if let Some(ws) = workspace {
        Path::new(ws).join(p)
    } else {
        p.to_path_buf()
    }
}

fn execute_tool(
    db: &Database,
    thread_id: &str,
    workspace: Option<&str>,
    default_shell: &str,
    name: &str,
    args_str: &str,
) -> (String, bool, Option<usize>, Option<usize>) {
    let args: Value = serde_json::from_str(args_str).unwrap_or(Value::Object(Default::default()));

    match name {
        "read_file" => {
            let Some(raw_p) = args.get("path").and_then(|v| v.as_str()) else {
                return ("Missing required parameter: path".into(), true, None, None);
            };
            let full = resolve_workspace_path(workspace, raw_p);
            match std::fs::read_to_string(&full) {
                Ok(text) => {
                    let lines: Vec<&str> = text.lines().collect();
                    let start = args.get("start_line").and_then(|v| v.as_u64()).unwrap_or(1).max(1) as usize;
                    let end = args
                        .get("end_line")
                        .and_then(|v| v.as_u64())
                        .map(|v| v as usize)
                        .unwrap_or((start + 250).min(lines.len()))
                        .min(lines.len());
                    let mut out = format!("File: {} ({} lines)\n", full.display(), lines.len());
                    for (i, line) in lines.iter().enumerate().take(end).skip(start - 1) {
                        let hash = &sha256_hex(line)[..4];
                        out.push_str(&format!("{}:{} | {}\n", i + 1, hash, line));
                    }
                    (truncate_output(out), false, None, None)
                }
                Err(e) => (format!("read_file failed: {e}"), true, None, None),
            }
        }
        "write_file" => {
            let (Some(raw_p), Some(content)) = (
                args.get("path").and_then(|v| v.as_str()),
                args.get("content").and_then(|v| v.as_str()),
            ) else {
                return ("Missing path or content".into(), true, None, None);
            };
            let full = resolve_workspace_path(workspace, raw_p);
            let before = std::fs::read_to_string(&full).ok();
            if let Some(parent) = full.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            match std::fs::write(&full, content) {
                Ok(_) => {
                    let rev = db.record_revision(
                        thread_id,
                        &full.to_string_lossy(),
                        before.as_deref(),
                        content,
                    );
                    let (added, removed) = rev
                        .as_ref()
                        .map(|r| (Some(r.added), Some(r.removed)))
                        .unwrap_or((Some(content.lines().count()), Some(0)));
                    (format!("Wrote {} ({} bytes)", full.display(), content.len()), false, added, removed)
                }
                Err(e) => (format!("write_file failed: {e}"), true, None, None),
            }
        }
        "edit_file" => {
            let (Some(raw_p), Some(target), Some(replacement)) = (
                args.get("path").and_then(|v| v.as_str()),
                args.get("target").and_then(|v| v.as_str()),
                args.get("replacement").and_then(|v| v.as_str()),
            ) else {
                return ("Missing path, target, or replacement".into(), true, None, None);
            };
            let full = resolve_workspace_path(workspace, raw_p);
            match std::fs::read_to_string(&full) {
                Ok(before) => {
                    if !before.contains(target) {
                        return ("Target snippet not found in file.".into(), true, None, None);
                    }
                    let after = before.replacen(target, replacement, 1);
                    if let Err(e) = std::fs::write(&full, &after) {
                        return (format!("edit_file write failed: {e}"), true, None, None);
                    }
                    let rev = db.record_revision(thread_id, &full.to_string_lossy(), Some(&before), &after);
                    let (added, removed) = rev
                        .as_ref()
                        .map(|r| (Some(r.added), Some(r.removed)))
                        .unwrap_or((None, None));
                    (format!("Edited {}", full.display()), false, added, removed)
                }
                Err(e) => (format!("edit_file read failed: {e}"), true, None, None),
            }
        }
        "list_files" => {
            let rel = args.get("path").and_then(|v| v.as_str()).unwrap_or(".");
            let depth = args.get("max_depth").and_then(|v| v.as_u64()).unwrap_or(3).min(6) as usize;
            let root = resolve_workspace_path(workspace, rel);
            let mut items = Vec::new();
            for entry in WalkBuilder::new(&root).max_depth(Some(depth)).build().flatten() {
                if items.len() >= 250 {
                    break;
                }
                if entry.depth() == 0 {
                    continue;
                }
                let display = entry
                    .path()
                    .strip_prefix(&root)
                    .unwrap_or(entry.path())
                    .to_string_lossy()
                    .to_string();
                let suffix = if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) { "/" } else { "" };
                items.push(format!("{display}{suffix}"));
            }
            (items.join("\n"), false, None, None)
        }
        "grep_files" => {
            let Some(pattern) = args.get("pattern").and_then(|v| v.as_str()) else {
                return ("Missing pattern".into(), true, None, None);
            };
            let rel = args.get("path").and_then(|v| v.as_str()).unwrap_or(".");
            let root = resolve_workspace_path(workspace, rel);
            let re = match RegexBuilder::new(pattern).case_insensitive(false).build() {
                Ok(r) => r,
                Err(e) => return (format!("Invalid regex: {e}"), true, None, None),
            };
            let mut hits = Vec::new();
            for entry in WalkBuilder::new(&root).max_depth(Some(6)).build().flatten() {
                if hits.len() >= 100 {
                    break;
                }
                if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
                    continue;
                }
                let Ok(meta) = entry.metadata() else { continue };
                if meta.len() > 512_000 {
                    continue;
                }
                let Ok(content) = std::fs::read_to_string(entry.path()) else { continue };
                for (idx, line) in content.lines().enumerate() {
                    if re.is_match(line) {
                        let relp = entry.path().strip_prefix(&root).unwrap_or(entry.path());
                        hits.push(format!("{}:{}: {}", relp.display(), idx + 1, line.trim()));
                        if hits.len() >= 100 {
                            break;
                        }
                    }
                }
            }
            if hits.is_empty() {
                ("No matches found.".into(), false, None, None)
            } else {
                (truncate_output(hits.join("\n")), false, None, None)
            }
        }
        "git_diff" => {
            let cwd = workspace.unwrap_or(".");
            let fp = args.get("file_path").and_then(|v| v.as_str());
            let staged = args.get("staged").and_then(|v| v.as_bool()).unwrap_or(false);
            let summary = git::get_summary(cwd);
            let diff = git::get_diff(cwd, fp, staged).unwrap_or_default();
            let header = format!(
                "Branch: {} | Modified files: {}\n",
                summary.branch,
                summary.files.len()
            );
            (truncate_output(format!("{header}{diff}")), false, None, None)
        }
        "run_command" => {
            let Some(command) = args.get("command").and_then(|v| v.as_str()) else {
                return ("Missing command".into(), true, None, None);
            };
            let cwd = workspace.unwrap_or(".");
            let mut cmd = if cfg!(windows) {
                match default_shell {
                    "cmd" => {
                        let mut c = Command::new("cmd.exe");
                        c.args(["/C", command]);
                        c
                    }
                    _ => {
                        let bin = if crate::pty::which_exists("pwsh.exe") {
                            "pwsh.exe"
                        } else {
                            "powershell.exe"
                        };
                        let mut c = Command::new(bin);
                        c.args(["-NoProfile", "-Command", command]);
                        c
                    }
                }
            } else {
                let mut c = Command::new("/bin/sh");
                c.args(["-c", command]);
                c
            };
            cmd.current_dir(cwd);
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);

            match cmd.output() {
                Ok(out) => {
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    let stderr = String::from_utf8_lossy(&out.stderr);
                    let code = out.status.code().unwrap_or(-1);
                    let combined = format!("Exit code: {code}\n{stdout}{stderr}");
                    (truncate_output(combined), !out.status.success(), None, None)
                }
                Err(e) => (format!("Command spawn failed: {e}"), true, None, None),
            }
        }
        "memory_save" => {
            let title = args.get("title").and_then(|v| v.as_str()).unwrap_or("Note");
            let content = args.get("content").and_then(|v| v.as_str()).unwrap_or("");
            match db.save_memory("instant", title, content) {
                Ok(m) => (format!("Saved memory '{}'", m.title), false, None, None),
                Err(e) => (format!("memory_save failed: {e}"), true, None, None),
            }
        }
        _ => (format!("Unknown tool: {name}"), true, None, None),
    }
}

fn truncate_output(s: String) -> String {
    const MAX_BYTES: usize = 20_000;
    if s.len() <= MAX_BYTES {
        s
    } else {
        let clipped: String = s.chars().take(12_000).collect();
        format!("{clipped}\n... [truncated]")
    }
}

fn build_system_prompt(
    settings: &AppSettings,
    agent_id: &str,
    harness_mode: &str,
    workspace_path: Option<&str>,
    memories: &[crate::db::MemoryEntity],
) -> String {
    let agent = settings
        .agents
        .iter()
        .find(|a| a.id == agent_id)
        .or_else(|| settings.agents.first());

    let mut parts = Vec::new();
    if let Some(a) = agent {
        parts.push(a.system_prompt.clone());
    } else {
        parts.push("You are Agent KX3, an engineering assistant.".into());
    }

    let mode_note = match harness_mode {
        "plan" => "HARNESS MODE: PLAN (READ-ONLY). Inspect the repository with read_file/list_files/grep_files/git_diff and output a clear implementation plan without modifying files.",
        "ultra_codex" => "HARNESS MODE: ULTRA CODEX. Survey thoroughly, make atomic verified edits, and verify with build/test commands before declaring completion.",
        "debug" => "HARNESS MODE: DEBUG. Diagnose root cause from logs/diffs/code before applying the minimal verified fix.",
        "build" => "HARNESS MODE: BUILD (AUTONOMOUS). Inspect, implement cleanly, and verify.",
        _ => "",
    };
    if !mode_note.is_empty() {
        parts.push(mode_note.to_string());
    }

    if let Some(ws) = workspace_path {
        let branch = git::current_branch(ws).unwrap_or_else(|| "none".into());
        parts.push(format!("Active Workspace: {ws}\nGit Branch: {branch}"));
    }

    let instant_mems: Vec<String> = memories
        .iter()
        .filter(|m| m.tier == "instant")
        .take(12)
        .map(|m| format!("- {}: {}", m.title, m.content))
        .collect();
    if !instant_mems.is_empty() {
        parts.push(format!("Saved Memories:\n{}", instant_mems.join("\n")));
    }

    parts.join("\n\n")
}

struct TurnStreamOutput {
    content: String,
    reasoning: String,
    tool_calls: Vec<ToolCallItem>,
    prompt_tokens: Option<u64>,
    completion_tokens: Option<u64>,
}

async fn stream_one_llm_turn(
    app: &AppHandle,
    db: &Database,
    client: &reqwest::Client,
    settings: &AppSettings,
    provider: &ProviderProfile,
    model_id: &str,
    thread_id: &str,
    assistant_msg_id: &str,
    messages_payload: &[Value],
    tools: &[Value],
    cancel: &CancellationToken,
) -> AppResult<TurnStreamOutput> {
    let base = normalize_base(&provider.base_url);
    let mut quirk = db
        .get_quirk(&provider.id, model_id)
        .unwrap_or(ModelQuirk {
            provider_id: provider.id.clone(),
            model_id: model_id.to_string(),
            omit_stream_options: false,
            omit_reasoning_effort: false,
            use_xml_tools: false,
            force_chat_completions: false,
        });

    for attempt in 0..3 {
        let format = if quirk.force_chat_completions && provider.format == "OPENAI_RESPONSES" {
            "OPENAI"
        } else {
            provider.format.as_str()
        };

        let (url, body) = match format {
            "ANTHROPIC" => {
                let mut sys_parts = Vec::new();
                let mut conv = Vec::new();
                for m in messages_payload {
                    let role = m.get("role").and_then(|v| v.as_str()).unwrap_or("user");
                    let content = m.get("content").and_then(|v| v.as_str()).unwrap_or("");
                    if role == "system" {
                        sys_parts.push(content.to_string());
                    } else if role == "tool" {
                        let tid = m.get("tool_call_id").and_then(|v| v.as_str()).unwrap_or("");
                        conv.push(json!({
                            "role": "user",
                            "content": [{ "type": "tool_result", "tool_use_id": tid, "content": content }]
                        }));
                    } else if role == "assistant" {
                        let mut blocks = Vec::new();
                        if !content.is_empty() {
                            blocks.push(json!({ "type": "text", "text": content }));
                        }
                        if let Some(tcs) = m.get("tool_calls").and_then(|v| v.as_array()) {
                            for tc in tcs {
                                let id = tc.get("id").and_then(|v| v.as_str()).unwrap_or("");
                                let name = tc.pointer("/function/name").and_then(|v| v.as_str()).unwrap_or("");
                                let args_s = tc.pointer("/function/arguments").and_then(|v| v.as_str()).unwrap_or("{}");
                                let input: Value = serde_json::from_str(args_s).unwrap_or(json!({}));
                                blocks.push(json!({ "type": "tool_use", "id": id, "name": name, "input": input }));
                            }
                        }
                        conv.push(json!({ "role": "assistant", "content": blocks }));
                    } else {
                        // Preserve multimodal image blocks when converting OpenAI-style array content to Anthropic
                        if let Some(parts) = m.get("content").and_then(|v| v.as_array()) {
                            let mut anth_blocks = Vec::new();
                            for p in parts {
                                match p.get("type").and_then(|v| v.as_str()).unwrap_or("") {
                                    "text" => {
                                        if let Some(t) = p.get("text").and_then(|v| v.as_str()) {
                                            anth_blocks.push(json!({ "type": "text", "text": t }));
                                        }
                                    }
                                    "image_url" => {
                                        if let Some(url) = p.pointer("/image_url/url").and_then(|v| v.as_str()) {
                                            if let Some((meta, b64)) = url.strip_prefix("data:").and_then(|s| s.split_once(";base64,")) {
                                                anth_blocks.push(json!({
                                                    "type": "image",
                                                    "source": { "type": "base64", "media_type": meta, "data": b64 }
                                                }));
                                            }
                                        }
                                    }
                                    _ => {}
                                }
                            }
                            conv.push(json!({ "role": "user", "content": anth_blocks }));
                        } else {
                            conv.push(json!({ "role": "user", "content": content }));
                        }
                    }
                }
                let anth_tools: Vec<Value> = tools
                    .iter()
                    .filter_map(|t| {
                        let f = t.get("function")?;
                        Some(json!({
                            "name": f.get("name")?,
                            "description": f.get("description").unwrap_or(&json!("")),
                            "input_schema": f.get("parameters").unwrap_or(&json!({"type": "object"}))
                        }))
                    })
                    .collect();
                let mut payload = json!({
                    "model": model_id,
                    "max_tokens": 8192,
                    "stream": true,
                    "system": sys_parts.join("\n\n"),
                    "messages": conv,
                });
                if !anth_tools.is_empty() {
                    payload["tools"] = Value::Array(anth_tools);
                }
                (format!("{base}/messages"), payload)
            }
            "GEMINI" => {
                let mut sys_text = String::new();
                let mut contents = Vec::new();
                for m in messages_payload {
                    let role = m.get("role").and_then(|v| v.as_str()).unwrap_or("user");
                    let content = m.get("content").and_then(|v| v.as_str()).unwrap_or("");
                    if role == "system" {
                        sys_text.push_str(content);
                        sys_text.push('\n');
                    } else {
                        let g_role = if role == "assistant" { "model" } else { "user" };
                        if let Some(parts) = m.get("content").and_then(|v| v.as_array()) {
                            let mut g_parts = Vec::new();
                            for p in parts {
                                match p.get("type").and_then(|v| v.as_str()).unwrap_or("") {
                                    "text" => {
                                        if let Some(t) = p.get("text").and_then(|v| v.as_str()) {
                                            g_parts.push(json!({ "text": t }));
                                        }
                                    }
                                    "image_url" => {
                                        if let Some(url) = p.pointer("/image_url/url").and_then(|v| v.as_str()) {
                                            if let Some((meta, b64)) = url.strip_prefix("data:").and_then(|s| s.split_once(";base64,")) {
                                                g_parts.push(json!({ "inlineData": { "mimeType": meta, "data": b64 } }));
                                            }
                                        }
                                    }
                                    _ => {}
                                }
                            }
                            contents.push(json!({ "role": g_role, "parts": g_parts }));
                        } else {
                            contents.push(json!({ "role": g_role, "parts": [{ "text": content }] }));
                        }
                    }
                }
                let payload = json!({
                    "systemInstruction": { "parts": [{ "text": sys_text }] },
                    "contents": contents
                });
                (format!("{base}/models/{model_id}:streamGenerateContent?alt=sse"), payload)
            }
            _ => {
                let mut payload = json!({
                    "model": model_id,
                    "messages": messages_payload,
                    "stream": true,
                });
                if !quirk.omit_stream_options {
                    payload["stream_options"] = json!({ "include_usage": true });
                }
                if !tools.is_empty() && !quirk.use_xml_tools {
                    payload["tools"] = Value::Array(tools.to_vec());
                }
                (format!("{base}/chat/completions"), payload)
            }
        };

        let req = apply_auth_headers(client.post(&url).json(&body), provider);
        let resp = tokio::select! {
            _ = cancel.cancelled() => return Err(AppError::msg("__CANCELLED__")),
            r = req.send() => r?,
        };

        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let err_text = resp.text().await.unwrap_or_default();
            let lower = err_text.to_lowercase();

            // Self-healing wire repair (Agent KX3 signature feature)
            if settings.labs.self_healing_wire && attempt < 2 && (status == 400 || status == 422 || status == 404) {
                let mut repaired = false;
                if lower.contains("stream_options") && !quirk.omit_stream_options {
                    quirk.omit_stream_options = true;
                    repaired = true;
                }
                if lower.contains("tools") && !quirk.use_xml_tools {
                    quirk.use_xml_tools = true;
                    repaired = true;
                }
                if status == 404 && provider.format == "OPENAI_RESPONSES" && !quirk.force_chat_completions {
                    quirk.force_chat_completions = true;
                    repaired = true;
                }
                if repaired {
                    db.save_quirk(&quirk);
                    continue;
                }
            }
            return Err(AppError::msg(format!(
                "Provider HTTP {status}: {}",
                err_text.chars().take(400).collect::<String>()
            )));
        }

        // Stream SSE lines
        let mut content = String::new();
        let mut reasoning = String::new();
        let mut prompt_tokens = None;
        let mut completion_tokens = None;
        let mut tc_builders: HashMap<usize, (String, String, String)> = HashMap::new();
        let mut anthropic_tool_idx: Option<usize> = None;

        let mut stream = resp.bytes_stream();
        let mut buf = String::new();

        loop {
            let next_chunk = tokio::select! {
                _ = cancel.cancelled() => return Err(AppError::msg("__CANCELLED__")),
                c = stream.next() => c,
            };
            let Some(chunk_res) = next_chunk else { break };
            let bytes = chunk_res?;
            buf.push_str(&String::from_utf8_lossy(&bytes));

            while let Some(pos) = buf.find('\n') {
                let line = buf[..pos].trim().to_string();
                buf.drain(..=pos);
                if line.is_empty() || line.starts_with(':') {
                    continue;
                }
                let Some(data) = line.strip_prefix("data:") else {
                    continue;
                };
                let data = data.trim();
                if data == "[DONE]" {
                    break;
                }
                let Ok(val) = serde_json::from_str::<Value>(data) else {
                    continue;
                };

                match format {
                    "ANTHROPIC" => {
                        let ev_type = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
                        if ev_type == "content_block_start" {
                            if let Some(cb) = val.get("content_block") {
                                if cb.get("type").and_then(|v| v.as_str()) == Some("tool_use") {
                                    let idx = tc_builders.len();
                                    let id = cb.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                                    let name = cb.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                                    tc_builders.insert(idx, (id, name, String::new()));
                                    anthropic_tool_idx = Some(idx);
                                }
                            }
                        } else if ev_type == "content_block_delta" {
                            if let Some(delta) = val.get("delta") {
                                match delta.get("type").and_then(|v| v.as_str()).unwrap_or("") {
                                    "text_delta" => {
                                        if let Some(t) = delta.get("text").and_then(|v| v.as_str()) {
                                            content.push_str(t);
                                            emit_delta(app, thread_id, assistant_msg_id, "token", t);
                                        }
                                    }
                                    "thinking_delta" => {
                                        if let Some(t) = delta.get("thinking").and_then(|v| v.as_str()) {
                                            reasoning.push_str(t);
                                            emit_delta(app, thread_id, assistant_msg_id, "reasoning", t);
                                        }
                                    }
                                    "input_json_delta" => {
                                        if let (Some(idx), Some(pj)) = (anthropic_tool_idx, delta.get("partial_json").and_then(|v| v.as_str())) {
                                            if let Some(entry) = tc_builders.get_mut(&idx) {
                                                entry.2.push_str(pj);
                                            }
                                        }
                                    }
                                    _ => {}
                                }
                            }
                        } else if ev_type == "message_start" {
                            prompt_tokens = val.pointer("/message/usage/input_tokens").and_then(|v| v.as_u64());
                        } else if ev_type == "message_delta" {
                            completion_tokens = val.pointer("/usage/output_tokens").and_then(|v| v.as_u64());
                        }
                    }
                    "GEMINI" => {
                        if let Some(parts) = val.pointer("/candidates/0/content/parts").and_then(|v| v.as_array()) {
                            for p in parts {
                                let is_thought = p.get("thought").and_then(|v| v.as_bool()).unwrap_or(false);
                                if let Some(t) = p.get("text").and_then(|v| v.as_str()) {
                                    if is_thought {
                                        reasoning.push_str(t);
                                        emit_delta(app, thread_id, assistant_msg_id, "reasoning", t);
                                    } else {
                                        content.push_str(t);
                                        emit_delta(app, thread_id, assistant_msg_id, "token", t);
                                    }
                                }
                            }
                        }
                        if let Some(u) = val.get("usageMetadata") {
                            prompt_tokens = u.get("promptTokenCount").and_then(|v| v.as_u64()).or(prompt_tokens);
                            completion_tokens = u.get("candidatesTokenCount").and_then(|v| v.as_u64()).or(completion_tokens);
                        }
                    }
                    _ => {
                        // OpenAI / DeepSeek / OpenRouter / Perplexity / Local / KX3 Gateway
                        if let Some(usage) = val.get("usage") {
                            prompt_tokens = usage.get("prompt_tokens").and_then(|v| v.as_u64()).or(prompt_tokens);
                            completion_tokens = usage.get("completion_tokens").and_then(|v| v.as_u64()).or(completion_tokens);
                        }
                        if let Some(delta) = val.pointer("/choices/0/delta") {
                            if let Some(r) = delta.get("reasoning_content").or_else(|| delta.get("reasoning")).and_then(|v| v.as_str()) {
                                if !r.is_empty() {
                                    reasoning.push_str(r);
                                    emit_delta(app, thread_id, assistant_msg_id, "reasoning", r);
                                }
                            }
                            if let Some(t) = delta.get("content").and_then(|v| v.as_str()) {
                                if !t.is_empty() {
                                    content.push_str(t);
                                    emit_delta(app, thread_id, assistant_msg_id, "token", t);
                                }
                            }
                            if let Some(tcs) = delta.get("tool_calls").and_then(|v| v.as_array()) {
                                for tc in tcs {
                                    let idx = tc.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                                    let entry = tc_builders.entry(idx).or_insert_with(|| (String::new(), String::new(), String::new()));
                                    if let Some(id) = tc.get("id").and_then(|v| v.as_str()) {
                                        entry.0 = id.to_string();
                                    }
                                    if let Some(name) = tc.pointer("/function/name").and_then(|v| v.as_str()) {
                                        entry.1.push_str(name);
                                    }
                                    if let Some(arg) = tc.pointer("/function/arguments").and_then(|v| v.as_str()) {
                                        entry.2.push_str(arg);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        let mut ordered: Vec<(usize, (String, String, String))> = tc_builders.into_iter().collect();
        ordered.sort_by_key(|(k, _)| *k);
        let tool_calls = ordered
            .into_iter()
            .filter(|(_, (_, name, _))| !name.is_empty())
            .map(|(_, (id, name, arguments))| ToolCallItem {
                id: if id.is_empty() { Uuid::new_v4().to_string() } else { id },
                name,
                arguments: if arguments.is_empty() { "{}".into() } else { arguments },
                output: None,
                status: "running".into(),
                duration_ms: None,
                added_lines: None,
                removed_lines: None,
            })
            .collect();

        return Ok(TurnStreamOutput {
            content,
            reasoning,
            tool_calls,
            prompt_tokens,
            completion_tokens,
        });
    }

    Err(AppError::msg("Exhausted self-healing wire attempts"))
}

fn emit_delta(app: &AppHandle, thread_id: &str, msg_id: &str, kind: &str, delta: &str) {
    let _ = app.emit(
        "chat:event",
        ChatStreamEvent {
            thread_id: thread_id.to_string(),
            message_id: msg_id.to_string(),
            kind: kind.to_string(),
            delta: Some(delta.to_string()),
            tool_call: None,
            approval: None,
            error: None,
            prompt_tokens: None,
            completion_tokens: None,
            title: None,
        },
    );
}

pub async fn run_agent_turn(
    app: AppHandle,
    db: Arc<Database>,
    coordinator: Arc<HarnessCoordinator>,
    thread_id: String,
    assistant_msg_id: String,
) {
    let cancel = coordinator.start_token(&thread_id);
    let _ = app.emit(
        "chat:event",
        ChatStreamEvent {
            thread_id: thread_id.clone(),
            message_id: assistant_msg_id.clone(),
            kind: "start".into(),
            delta: None,
            tool_call: None,
            approval: None,
            error: None,
            prompt_tokens: None,
            completion_tokens: None,
            title: None,
        },
    );

    let outcome = run_agent_loop_inner(&app, &db, &coordinator, &thread_id, &assistant_msg_id, &cancel).await;
    coordinator.finish(&thread_id);

    if let Err(err) = outcome {
        let msg_str = err.to_string();
        let is_cancel = msg_str == "__CANCELLED__" || cancel.is_cancelled();
        if let Ok(msgs) = db.list_messages(&thread_id) {
            if let Some(mut m) = msgs.into_iter().find(|m| m.id == assistant_msg_id) {
                m.status = if is_cancel { "cancelled".into() } else { "error".into() };
                m.error_text = if is_cancel { None } else { Some(msg_str.clone()) };
                m.finished_at = Some(now_ms());
                let _ = db.update_message(&m);
            }
        }
        let _ = app.emit(
            "chat:event",
            ChatStreamEvent {
                thread_id,
                message_id: assistant_msg_id,
                kind: if is_cancel { "cancelled".into() } else { "error".into() },
                delta: None,
                tool_call: None,
                approval: None,
                error: if is_cancel { None } else { Some(msg_str) },
                prompt_tokens: None,
                completion_tokens: None,
                title: None,
            },
        );
    }
}

async fn run_agent_loop_inner(
    app: &AppHandle,
    db: &Database,
    coordinator: &HarnessCoordinator,
    thread_id: &str,
    assistant_msg_id: &str,
    cancel: &CancellationToken,
) -> AppResult<()> {
    let settings = db.get_settings()?;
    let thread = db
        .get_thread(thread_id)?
        .ok_or_else(|| AppError::msg("Thread not found"))?;

    let provider = thread
        .provider_id
        .as_deref()
        .and_then(|pid| settings.providers.iter().find(|p| p.id == pid && p.enabled))
        .or_else(|| {
            settings
                .active_provider_id
                .as_deref()
                .and_then(|pid| settings.providers.iter().find(|p| p.id == pid && p.enabled))
        })
        .or_else(|| {
            settings.providers.iter().find(|p| {
                p.enabled
                    && (p.format == "CLAUDE_CLI"
                        || p.format == "CODEX_CLI"
                        || !p.api_key.trim().is_empty()
                        || p.format == "LOCAL_OPENAI"
                        || p.base_url.contains("localhost")
                        || p.base_url.contains("127.0.0.1"))
            })
        })
        .cloned()
        .ok_or_else(|| AppError::msg("No enabled LLM provider configured. Open Settings → Providers to sign in to Claude / Codex or add an API key."))?;

    let model_id = thread
        .model_id
        .clone()
        .or_else(|| settings.active_model_id.clone())
        .or_else(|| settings.new_threads.model.clone())
        .unwrap_or_else(|| provider.default_model.clone());

    let workspace_path = thread
        .project_id
        .as_deref()
        .and_then(|pid| db.get_project(pid).ok().flatten())
        .map(|p| p.path);

    let history = db.list_messages(thread_id)?;

    // Auto-title thread from first user prompt if still "New thread"
    if settings.chat.auto_title && thread.title == "New thread" {
        if let Some(first_user) = history.iter().find(|m| m.role == "user" && !m.content.trim().is_empty()) {
            let clean_title: String = first_user
                .content
                .lines()
                .next()
                .unwrap_or("New thread")
                .trim()
                .chars()
                .take(46)
                .collect();
            if !clean_title.is_empty() {
                let _ = db.update_thread(
                    thread_id,
                    Some(clean_title.clone()),
                    None, None, None, None, None, None, None, None, None, None,
                );
                let _ = app.emit(
                    "chat:event",
                    ChatStreamEvent {
                        thread_id: thread_id.to_string(),
                        message_id: assistant_msg_id.to_string(),
                        kind: "thread_updated".into(),
                        delta: None,
                        tool_call: None,
                        approval: None,
                        error: None,
                        prompt_tokens: None,
                        completion_tokens: None,
                        title: Some(clean_title),
                    },
                );
            }
        }
    }

    // Direct native CLI execution for Claude Code CLI and Codex CLI (matching T3 Code architecture!)
    if provider.format == "CLAUDE_CLI" || provider.format == "CODEX_CLI" {
        let mut cli_image_paths: Vec<String> = Vec::new();
        let last_user_prompt = history
            .iter()
            .rev()
            .find(|m| m.role == "user")
            .map(|m| {
                let mut text = m.content.clone();
                for att in &m.attachments {
                    if att.mime_type.starts_with("image/") {
                        if !att.path.trim().is_empty() {
                            cli_image_paths.push(att.path.clone());
                            text.push_str(&format!("\n\n[Attached image: {} (path: {})]", att.name, att.path));
                        }
                    } else if let Some(prev) = &att.content_preview {
                        text.push_str(&format!("\n\n[Attached file: {}]\n{}", att.name, prev));
                    } else if !att.path.trim().is_empty() {
                        text.push_str(&format!("\n\n[Attached file path: {}]", att.path));
                    }
                }
                text
            })
            .unwrap_or_default();

        let native_sid = db.get_thread_native_session(thread_id);
        let msg = if provider.format == "CLAUDE_CLI" {
            crate::cli_providers::run_claude_cli_turn(
                app,
                db,
                &provider,
                &model_id,
                settings.new_threads.fallback_model.as_deref(),
                thread_id,
                assistant_msg_id,
                &last_user_prompt,
                workspace_path.as_deref(),
                &thread.permission_mode,
                native_sid.as_deref(),
                cancel,
            )
            .await?
        } else {
            crate::cli_providers::run_codex_cli_turn(
                app,
                db,
                &provider,
                &model_id,
                thread_id,
                assistant_msg_id,
                &last_user_prompt,
                &cli_image_paths,
                workspace_path.as_deref(),
                &thread.permission_mode,
                native_sid.as_deref(),
                cancel,
            )
            .await?
        };

        db.update_message(&msg)?;
        let _ = app.emit(
            "chat:event",
            ChatStreamEvent {
                thread_id: thread_id.to_string(),
                message_id: assistant_msg_id.to_string(),
                kind: "done".into(),
                delta: None,
                tool_call: None,
                approval: None,
                error: None,
                prompt_tokens: msg.prompt_tokens,
                completion_tokens: msg.completion_tokens,
                title: None,
            },
        );
        return Ok(());
    }

    let memories = db.list_memories().unwrap_or_default();
    let system_prompt = build_system_prompt(
        &settings,
        &thread.agent_id,
        &thread.harness_mode,
        workspace_path.as_deref(),
        &memories,
    );

    let mut api_messages = vec![json!({ "role": "system", "content": system_prompt })];
    for m in &history {
        if m.id == assistant_msg_id {
            continue;
        }
        let mut full_content = m.content.clone();
        let mut image_urls: Vec<String> = Vec::new();
        for att in &m.attachments {
            if att.mime_type.starts_with("image/") {
                if let Some(durl) = &att.preview_data_url {
                    image_urls.push(durl.clone());
                } else if !att.path.trim().is_empty() {
                    if let Ok(bytes) = std::fs::read(&att.path) {
                        use base64::Engine;
                        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
                        image_urls.push(format!("data:{};base64,{b64}", att.mime_type));
                    }
                }
            } else if let Some(preview) = &att.content_preview {
                full_content.push_str(&format!("\n\n[Attached file: {}]\n{}", att.name, preview));
            }
        }
        if !image_urls.is_empty() && m.role == "user" {
            let mut blocks = vec![json!({ "type": "text", "text": if full_content.is_empty() { "Analyze the attached image(s)." } else { &full_content } })];
            for url in image_urls {
                blocks.push(json!({ "type": "image_url", "image_url": { "url": url } }));
            }
            api_messages.push(json!({
                "role": "user",
                "content": blocks
            }));
        } else {
            api_messages.push(json!({
                "role": m.role,
                "content": full_content
            }));
        }
    }

    let tools = if thread.harness_mode == "chat" {
        vec![]
    } else {
        harness_tools_schema()
    };

    let client = build_http_client(&settings)?;
    let mut accumulated_msg = MessageEntity {
        id: assistant_msg_id.to_string(),
        thread_id: thread_id.to_string(),
        role: "assistant".into(),
        content: String::new(),
        reasoning: None,
        status: "streaming".into(),
        error_text: None,
        model_id: Some(model_id.clone()),
        tool_calls: vec![],
        attachments: vec![],
        prompt_tokens: None,
        completion_tokens: None,
        created_at: now_ms(),
        finished_at: None,
    };

    let mut total_prompt = 0u64;
    let mut total_completion = 0u64;

    const MAX_ROUNDS: usize = 20;
    for _round in 0..MAX_ROUNDS {
        let turn = stream_one_llm_turn(
            app,
            db,
            &client,
            &settings,
            &provider,
            &model_id,
            thread_id,
            assistant_msg_id,
            &api_messages,
            &tools,
            cancel,
        )
        .await?;

        if !turn.content.is_empty() {
            if !accumulated_msg.content.is_empty() {
                accumulated_msg.content.push_str("\n\n");
            }
            accumulated_msg.content.push_str(&turn.content);
        }
        if !turn.reasoning.is_empty() {
            let cur = accumulated_msg.reasoning.get_or_insert_with(String::new);
            cur.push_str(&turn.reasoning);
        }
        total_prompt += turn.prompt_tokens.unwrap_or(0);
        total_completion += turn.completion_tokens.unwrap_or(0);

        if turn.tool_calls.is_empty() {
            break;
        }

        // Append assistant tool_calls turn to conversation history for next round
        let api_tc: Vec<Value> = turn
            .tool_calls
            .iter()
            .map(|tc| {
                json!({
                    "id": tc.id,
                    "type": "function",
                    "function": { "name": tc.name, "arguments": tc.arguments }
                })
            })
            .collect();
        api_messages.push(json!({
            "role": "assistant",
            "content": turn.content,
            "tool_calls": api_tc
        }));

        // Execute each tool with permission gating
        for mut tc in turn.tool_calls {
            let _ = app.emit(
                "chat:event",
                ChatStreamEvent {
                    thread_id: thread_id.to_string(),
                    message_id: assistant_msg_id.to_string(),
                    kind: "tool_start".into(),
                    delta: None,
                    tool_call: Some(tc.clone()),
                    approval: None,
                    error: None,
                    prompt_tokens: None,
                    completion_tokens: None,
                    title: None,
                },
            );

            let mut allowed = true;
            let mut deny_reason = String::new();

            if is_mutating_tool(&tc.name) {
                match thread.permission_mode.as_str() {
                    "plan" => {
                        allowed = false;
                        deny_reason = "Blocked by Plan (read-only) permission mode.".into();
                    }
                    "accept_edits" if tc.name == "run_command" => {
                        allowed = request_user_approval(app, coordinator, thread_id, assistant_msg_id, &tc, cancel).await?;
                        if !allowed {
                            deny_reason = "Command denied by user.".into();
                        }
                    }
                    "ask" => {
                        allowed = request_user_approval(app, coordinator, thread_id, assistant_msg_id, &tc, cancel).await?;
                        if !allowed {
                            deny_reason = "Tool call denied by user.".into();
                        }
                    }
                    _ => {}
                }
            }

            let t0 = Instant::now();
            let (output, is_err, added, removed) = if allowed {
                execute_tool(
                    db,
                    thread_id,
                    workspace_path.as_deref(),
                    &settings.threads.default_shell,
                    &tc.name,
                    &tc.arguments,
                )
            } else {
                (deny_reason, true, None, None)
            };

            tc.duration_ms = Some(t0.elapsed().as_millis() as u64);
            tc.status = if is_err { "error".into() } else { "done".into() };
            tc.output = Some(output.clone());
            tc.added_lines = added;
            tc.removed_lines = removed;

            accumulated_msg.tool_calls.push(tc.clone());
            let _ = db.update_message(&accumulated_msg);

            let _ = app.emit(
                "chat:event",
                ChatStreamEvent {
                    thread_id: thread_id.to_string(),
                    message_id: assistant_msg_id.to_string(),
                    kind: "tool_result".into(),
                    delta: None,
                    tool_call: Some(tc.clone()),
                    approval: None,
                    error: None,
                    prompt_tokens: None,
                    completion_tokens: None,
                    title: None,
                },
            );

            api_messages.push(json!({
                "role": "tool",
                "tool_call_id": tc.id,
                "content": output
            }));
        }
    }

    accumulated_msg.status = "complete".into();
    accumulated_msg.finished_at = Some(now_ms());
    accumulated_msg.prompt_tokens = if total_prompt > 0 { Some(total_prompt) } else { None };
    accumulated_msg.completion_tokens = if total_completion > 0 { Some(total_completion) } else { None };
    db.update_message(&accumulated_msg)?;

    let _ = app.emit(
        "chat:event",
        ChatStreamEvent {
            thread_id: thread_id.to_string(),
            message_id: assistant_msg_id.to_string(),
            kind: "done".into(),
            delta: None,
            tool_call: None,
            approval: None,
            error: None,
            prompt_tokens: accumulated_msg.prompt_tokens,
            completion_tokens: accumulated_msg.completion_tokens,
            title: None,
        },
    );

    Ok(())
}

async fn request_user_approval(
    app: &AppHandle,
    coordinator: &HarnessCoordinator,
    thread_id: &str,
    msg_id: &str,
    tc: &ToolCallItem,
    cancel: &CancellationToken,
) -> AppResult<bool> {
    let approval_id = Uuid::new_v4().to_string();
    let rx = coordinator.register_approval(approval_id.clone());

    let _ = app.emit(
        "chat:event",
        ChatStreamEvent {
            thread_id: thread_id.to_string(),
            message_id: msg_id.to_string(),
            kind: "approval_request".into(),
            delta: None,
            tool_call: None,
            approval: Some(ApprovalRequestEvent {
                approval_id,
                thread_id: thread_id.to_string(),
                tool_name: tc.name.clone(),
                arguments: tc.arguments.clone(),
                summary: format!("Allow {} with {}", tc.name, tc.arguments),
            }),
            error: None,
            prompt_tokens: None,
            completion_tokens: None,
            title: None,
        },
    );

    tokio::select! {
        _ = cancel.cancelled() => Err(AppError::msg("__CANCELLED__")),
        res = rx => Ok(res.unwrap_or(false)),
    }
}
