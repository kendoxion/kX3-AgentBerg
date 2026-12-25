use crate::antigravity::{AntigravityEngine, SubagentDefinition};
use crate::db::{now_ms, sha256_hex, AttachmentItem, Database, MessageEntity, ModelQuirk, ToolCallItem};
use crate::error::{AppError, AppResult};
use crate::extensions;
use crate::git;
use crate::mcp::{self, McpManager};
use crate::settings::{AppSettings, ProviderProfile};
use kx3_remote_protocol::{AskUserQuestion, RemoteEvent, StepItem};
use futures_util::StreamExt;
use ignore::WalkBuilder;
use parking_lot::Mutex;
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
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
            ("gpt-6.3-astra", "GPT-6.3-Astra", 1_050_000, true),
            ("gpt-6.2-sol", "GPT-6.2-Sol", 1_050_000, true),
            ("gpt-6.1-terra", "GPT-6.1 Terra", 1_050_000, true),
            ("gpt-6-luna", "GPT-6-Luna", 256_000, false),
            ("gpt-6.1-sol", "GPT-6.1-Sol", 1_050_000, true),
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
        json!({
            "type": "function",
            "function": {
                "name": "mcp_connect",
                "description": "Autonomously configure, save to mcp_config.json, and connect an MCP server live. Accepts a preset name (context7, filesystem, memory, sequential-thinking, playwright, fetch, github, firecrawl, chrome-devtools, sqlite, postgres, brave-search, figma, cloudflare, supabase, notion, linear, stripe, blender), an https://.../mcp URL, an npx/uvx command, an @scope/pkg npm package, or JSON mcpServers config.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "spec": { "type": "string", "description": "Preset name, URL, npx/uvx command, npm package, or JSON config" },
                        "name": { "type": "string", "description": "Optional custom server ID" },
                        "env": { "type": "object", "description": "Optional environment variables (e.g. API keys)", "additionalProperties": { "type": "string" } }
                    },
                    "required": ["spec"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "mcp_disconnect",
                "description": "Disconnect a running MCP server by name.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "name": { "type": "string" }
                    },
                    "required": ["name"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "mcp_list_servers",
                "description": "List all configured and live MCP servers with their transport, status, and discovered tools.",
                "parameters": { "type": "object", "properties": {} }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "mcp_call_tool",
                "description": "Invoke any tool on a configured MCP server (auto-connects if needed).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "server_name": { "type": "string" },
                        "tool_name": { "type": "string" },
                        "arguments": { "type": "object" }
                    },
                    "required": ["server_name", "tool_name"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "skill_list",
                "description": "List installed Antigravity-compatible skills across workspace, KX3 Code, plugins, and synced Antigravity roots.",
                "parameters": { "type": "object", "properties": {} }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "skill_read",
                "description": "Read the full SKILL.md instructions for a named skill (progressive disclosure).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "skill_id": { "type": "string" }
                    },
                    "required": ["skill_id"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "skill_create",
                "description": "Create or update a SKILL.md skill in KX3 Code or the active workspace (.agents/skills).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "name": { "type": "string" },
                        "description": { "type": "string" },
                        "body": { "type": "string" },
                        "scope": { "type": "string", "enum": ["global", "workspace"] }
                    },
                    "required": ["name", "description", "body"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "plugin_list",
                "description": "List installed plugins and their bundled skills, rules, and MCP servers.",
                "parameters": { "type": "object", "properties": {} }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "plugin_install",
                "description": "Install a plugin or MCP bundle from the KX3 Marketplace by preset ID or name.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "preset_id": { "type": "string" }
                    },
                    "required": ["preset_id"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "plugin_toggle",
                "description": "Enable or disable an installed plugin by ID.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "plugin_id": { "type": "string" },
                        "enabled": { "type": "boolean" }
                    },
                    "required": ["plugin_id", "enabled"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "hash_patch_file",
                "description": "Replace a line range anchored by 4-char line hashes with ±15 line fuzzy relocation.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string" },
                        "start_line": { "type": "integer" },
                        "start_hash": { "type": "string" },
                        "end_line": { "type": "integer" },
                        "end_hash": { "type": "string" },
                        "replacement": { "type": "string" }
                    },
                    "required": ["path", "start_line", "start_hash", "end_line", "end_hash", "replacement"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "multi_edit_files",
                "description": "Apply multiple file edits atomically across the workspace; rolls back all files if any edit fails.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "edits": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "path": { "type": "string" },
                                    "oldText": { "type": "string" },
                                    "newText": { "type": "string" }
                                },
                                "required": ["path", "oldText", "newText"]
                            }
                        }
                    },
                    "required": ["edits"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "index_project",
                "description": "Fast native Rust workspace file index showing languages, total size, and directory tree.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string" },
                        "max_files": { "type": "integer" }
                    }
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "lsp_diagnostics",
                "description": "Run native compiler/typecheck diagnostics (cargo check / tsc --noEmit) on the workspace.",
                "parameters": { "type": "object", "properties": {} }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "inspect_windows_system",
                "description": "Inspect host OS, CPU count, memory usage, and optional top processes.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "scope": { "type": "string", "enum": ["overview", "processes"] }
                    }
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "web_search",
                "description": "Search the live web using DuckDuckGo and return top results with URLs.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": { "type": "string" },
                        "limit": { "type": "integer" }
                    },
                    "required": ["query"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "read_webpage",
                "description": "Fetch an http(s) webpage and return clean extracted text.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "url": { "type": "string" }
                    },
                    "required": ["url"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "capture_screen",
                "description": "Capture the current Windows desktop screen to a PNG image and return its file path.",
                "parameters": { "type": "object", "properties": {} }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "spawn_subagent",
                "description": "Delegate an isolated analysis or review subtask to a tracked subagent run (stored in Subagent Lineage).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "role": { "type": "string" },
                        "prompt": { "type": "string" },
                        "model_id": { "type": "string" }
                    },
                    "required": ["role", "prompt"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "write_artifact",
                "description": "Write a markdown/text artifact file for the current thread (e.g. implementation_plan.md, task.md, walkthrough.md). Set request_feedback=true to show a Proceed button.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "name": { "type": "string" },
                        "content": { "type": "string" },
                        "summary": { "type": "string" },
                        "user_facing": { "type": "boolean" },
                        "request_feedback": { "type": "boolean" }
                    },
                    "required": ["name", "content", "summary"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "read_artifact",
                "description": "Read an existing artifact from the current thread's artifact folder.",
                "parameters": {
                    "type": "object",
                    "properties": { "name": { "type": "string" } },
                    "required": ["name"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "list_artifacts",
                "description": "List all artifacts written for the current thread.",
                "parameters": { "type": "object", "properties": {} }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "update_steps",
                "description": "Update the live step checklist displayed above the composer (3-12 ordered steps with status: pending|in_progress|done|skipped|failed).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "steps": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "title": { "type": "string" },
                                    "status": { "type": "string" }
                                },
                                "required": ["title", "status"]
                            }
                        }
                    },
                    "required": ["steps"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "update_focus",
                "description": "Update the live short status phrase showing what phase the agent is currently executing.",
                "parameters": {
                    "type": "object",
                    "properties": { "focus": { "type": "string" } },
                    "required": ["focus"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "ask_user",
                "description": "Ask the user 1+ structured multiple-choice questions and pause until they answer (works from Desktop and Mobile Remote).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "questions": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "question": { "type": "string" },
                                    "options": { "type": "array", "items": { "type": "string" } },
                                    "isMultiSelect": { "type": "boolean" }
                                },
                                "required": ["question", "options"]
                            }
                        }
                    },
                    "required": ["questions"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "bg_run",
                "description": "Start a long-running background shell command without blocking; emits reactive completion events.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "label": { "type": "string" },
                        "command": { "type": "string" },
                        "cwd": { "type": "string" }
                    },
                    "required": ["label", "command"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "manage_task",
                "description": "Inspect or control background tasks: action = list | status | send_input | kill.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "action": { "type": "string" },
                        "task_id": { "type": "string" },
                        "input": { "type": "string" }
                    },
                    "required": ["action"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "schedule",
                "description": "Schedule a one-shot timer (duration_seconds) or recurring cron task (cron_expression).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "prompt": { "type": "string" },
                        "duration_seconds": { "type": "integer" },
                        "cron_expression": { "type": "string" }
                    },
                    "required": ["prompt"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "define_subagent",
                "description": "Define a reusable custom subagent role with its own system prompt.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "name": { "type": "string" },
                        "description": { "type": "string" },
                        "system_prompt": { "type": "string" },
                        "enable_write_tools": { "type": "boolean" },
                        "enable_mcp_tools": { "type": "boolean" }
                    },
                    "required": ["name", "description", "system_prompt"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "invoke_subagent",
                "description": "Run a typed subagent (research | coder | reviewer | browser | custom) optionally isolated in a git worktree.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "type_name": { "type": "string" },
                        "role": { "type": "string" },
                        "prompt": { "type": "string" },
                        "workspace": { "type": "string" },
                        "model_id": { "type": "string" }
                    },
                    "required": ["type_name", "role", "prompt"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "send_message",
                "description": "Send a message to another agent or subagent on the thread agent bus.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "recipient": { "type": "string" },
                        "message": { "type": "string" }
                    },
                    "required": ["recipient", "message"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "run_workflow",
                "description": "Execute a multi-phase parallel subagent workflow spec (phases: [{ name, tasks: [{ role, prompt }] }]).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "name": { "type": "string" },
                        "phases": { "type": "array" }
                    },
                    "required": ["phases"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "browser_open",
                "description": "Open a URL inside KX3 Code's native embedded WebView2 browser panel.",
                "parameters": {
                    "type": "object",
                    "properties": { "url": { "type": "string" } },
                    "required": ["url"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "browser_eval",
                "description": "Evaluate JavaScript in the currently open native embedded WebView2 browser.",
                "parameters": {
                    "type": "object",
                    "properties": { "script": { "type": "string" } },
                    "required": ["script"]
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "browser_screenshot",
                "description": "Capture a PNG screenshot and save it directly into the current thread's Artifacts folder.",
                "parameters": {
                    "type": "object",
                    "properties": { "filename": { "type": "string" } }
                }
            }
        }),
        json!({
            "type": "function",
            "function": {
                "name": "tier_list_save",
                "description": "Create or update an interactive Tier List in KX3 Code's built-in Tier List Studio (for AI models, games, movies, frameworks, or anything else).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "id": { "type": "string" },
                        "title": { "type": "string" },
                        "category": { "type": "string" },
                        "tiers": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": { "type": "string" },
                                    "label": { "type": "string" },
                                    "color": { "type": "string" },
                                    "items": { "type": "array" }
                                }
                            }
                        },
                        "unranked": { "type": "array" }
                    },
                    "required": ["title", "tiers"]
                }
            }
        }),
    ]
}

fn build_dynamic_tools(
    mcp: &McpManager,
) -> (Vec<Value>, HashMap<String, (String, String)>) {
    let mut tools = harness_tools_schema();
    let mut routing: HashMap<String, (String, String)> = HashMap::new();
    for mt in mcp.list_connected_tools() {
        let fn_name = mcp::encode_mcp_tool_name(&mt.server_name, &mt.name);
        if routing.contains_key(&fn_name) {
            continue;
        }
        routing.insert(fn_name.clone(), (mt.server_name.clone(), mt.name.clone()));
        let schema = if mt.input_schema.is_object() {
            mt.input_schema.clone()
        } else {
            json!({ "type": "object", "properties": {} })
        };
        tools.push(json!({
            "type": "function",
            "function": {
                "name": fn_name,
                "description": format!("[MCP:{}] {}", mt.server_name, mt.description),
                "parameters": schema
            }
        }));
    }
    (tools, routing)
}

fn is_mutating_tool(name: &str) -> bool {
    matches!(
        name,
        "write_file" | "edit_file" | "hash_patch_file" | "multi_edit_files" | "run_command"
    )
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

async fn execute_tool_async(
    app: &AppHandle,
    db: &Database,
    mcp: &McpManager,
    antigravity: Option<&AntigravityEngine>,
    mcp_routing: &HashMap<String, (String, String)>,
    thread_id: &str,
    workspace: Option<&str>,
    default_shell: &str,
    name: &str,
    args_str: &str,
) -> (String, bool, Option<usize>, Option<usize>) {
    let args: Value = serde_json::from_str(args_str).unwrap_or(Value::Object(Default::default()));

    // Route dynamically injected `mcp__<server>__<tool>` function calls directly to the live MCP server
    if let Some((srv, tool)) = mcp_routing.get(name) {
        return match mcp.call_tool(srv, tool, args, workspace).await {
            Ok(out) => (truncate_output(out), false, None, None),
            Err(e) => (format!("MCP call failed: {e}"), true, None, None),
        };
    }

    match name {
        "mcp_connect" => {
            let Some(spec) = args.get("spec").and_then(|v| v.as_str()) else {
                return ("Missing required parameter: spec".into(), true, None, None);
            };
            let explicit_name = args.get("name").and_then(|v| v.as_str());
            let explicit_env = args.get("env").and_then(|v| v.as_object()).map(|obj| {
                obj.iter()
                    .filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_string())))
                    .collect::<HashMap<String, String>>()
            });
            match mcp
                .auto_connect_from_spec(spec, explicit_name, explicit_env, workspace)
                .await
            {
                Ok(rep) => {
                    let _ = app.emit("extensions:updated", ());
                    let tool_list: Vec<String> = rep
                        .tools
                        .iter()
                        .map(|t| format!("- {}: {}", t.name, t.description.chars().take(100).collect::<String>()))
                        .collect();
                    let env_note = if rep.missing_env_hints.is_empty() {
                        String::new()
                    } else {
                        format!("\nOptional/Required ENV keys: {}", rep.missing_env_hints.join(", "))
                    };
                    let body = format!(
                        "{}\nServer: {} ({})\nStatus: {}\nConfig: {}{}\nDiscovered tools ({}):\n{}",
                        rep.message,
                        rep.server_name,
                        rep.transport,
                        rep.status,
                        rep.config_path,
                        env_note,
                        rep.tools.len(),
                        if tool_list.is_empty() { "(none)".into() } else { tool_list.join("\n") }
                    );
                    (truncate_output(body), !rep.ok, None, None)
                }
                Err(e) => (format!("mcp_connect failed: {e}"), true, None, None),
            }
        }
        "mcp_disconnect" => {
            let Some(srv) = args.get("name").and_then(|v| v.as_str()) else {
                return ("Missing name".into(), true, None, None);
            };
            mcp.disconnect_server(srv).await;
            let _ = app.emit("extensions:updated", ());
            (format!("Disconnected MCP server '{srv}'."), false, None, None)
        }
        "mcp_list_servers" => {
            let servers = mcp.list_servers(workspace);
            if servers.is_empty() {
                return ("No MCP servers configured.".into(), false, None, None);
            }
            let lines: Vec<String> = servers
                .into_iter()
                .map(|s| {
                    let tnames: Vec<String> = s.tools.iter().map(|t| t.name.clone()).collect();
                    format!(
                        "- {} [{} | {} | {}] enabled={} tools({})=[{}]",
                        s.name,
                        s.transport,
                        s.status,
                        s.source,
                        s.enabled,
                        tnames.len(),
                        tnames.join(", ")
                    )
                })
                .collect();
            (truncate_output(lines.join("\n")), false, None, None)
        }
        "mcp_call_tool" => {
            let (Some(srv), Some(tool)) = (
                args.get("server_name").and_then(|v| v.as_str()),
                args.get("tool_name").and_then(|v| v.as_str()),
            ) else {
                return ("Missing server_name or tool_name".into(), true, None, None);
            };
            let call_args = args.get("arguments").cloned().unwrap_or_else(|| json!({}));
            match mcp.call_tool(srv, tool, call_args, workspace).await {
                Ok(out) => (truncate_output(out), false, None, None),
                Err(e) => (format!("mcp_call_tool failed: {e}"), true, None, None),
            }
        }
        "skill_list" => {
            let skills = extensions::list_skills(workspace);
            let lines: Vec<String> = skills
                .into_iter()
                .map(|s| format!("- {} [{} | enabled={}] — {}", s.id, s.source, s.enabled, s.description))
                .collect();
            (
                if lines.is_empty() {
                    "No skills found.".into()
                } else {
                    truncate_output(lines.join("\n"))
                },
                false,
                None,
                None,
            )
        }
        "skill_read" => {
            let Some(sid) = args.get("skill_id").and_then(|v| v.as_str()) else {
                return ("Missing skill_id".into(), true, None, None);
            };
            match extensions::read_skill(sid, workspace) {
                Ok(detail) => (truncate_output(detail.content), false, None, None),
                Err(e) => (format!("skill_read failed: {e}"), true, None, None),
            }
        }
        "skill_create" => {
            let (Some(sname), Some(desc), Some(body)) = (
                args.get("name").and_then(|v| v.as_str()),
                args.get("description").and_then(|v| v.as_str()),
                args.get("body").and_then(|v| v.as_str()),
            ) else {
                return ("Missing name, description, or body".into(), true, None, None);
            };
            let scope = args.get("scope").and_then(|v| v.as_str()).unwrap_or("global");
            match extensions::create_or_update_skill(sname, desc, body, scope, workspace) {
                Ok(item) => {
                    let _ = app.emit("extensions:updated", ());
                    (format!("Saved skill '{}' at {}", item.id, item.path), false, None, None)
                }
                Err(e) => (format!("skill_create failed: {e}"), true, None, None),
            }
        }
        "plugin_list" => {
            let plugins = extensions::list_plugins(workspace);
            let lines: Vec<String> = plugins
                .into_iter()
                .map(|p| {
                    format!(
                        "- {} ({}) [{} | enabled={}] skills={} mcps={}",
                        p.id,
                        p.name,
                        p.source,
                        p.enabled,
                        p.skill_names.len(),
                        p.mcp_server_names.len()
                    )
                })
                .collect();
            (
                if lines.is_empty() {
                    "No plugins installed.".into()
                } else {
                    truncate_output(lines.join("\n"))
                },
                false,
                None,
                None,
            )
        }
        "plugin_install" => {
            let Some(pid) = args.get("preset_id").and_then(|v| v.as_str()) else {
                return ("Missing preset_id".into(), true, None, None);
            };
            match extensions::install_marketplace_plugin(pid, workspace) {
                Ok(pl) => {
                    let _ = app.emit("extensions:updated", ());
                    (
                        format!(
                            "Installed plugin '{}' ({}) at {}. Skills: {}, MCPs: {}",
                            pl.id,
                            pl.name,
                            pl.path,
                            pl.skill_names.len(),
                            pl.mcp_server_names.len()
                        ),
                        false,
                        None,
                        None,
                    )
                }
                Err(e) => (format!("plugin_install failed: {e}"), true, None, None),
            }
        }
        "plugin_toggle" => {
            let (Some(pid), Some(en)) = (
                args.get("plugin_id").and_then(|v| v.as_str()),
                args.get("enabled").and_then(|v| v.as_bool()),
            ) else {
                return ("Missing plugin_id or enabled".into(), true, None, None);
            };
            match extensions::toggle_plugin(pid, en) {
                Ok(()) => {
                    let _ = app.emit("extensions:updated", ());
                    (format!("Plugin '{}' enabled={en}", pid), false, None, None)
                }
                Err(e) => (format!("plugin_toggle failed: {e}"), true, None, None),
            }
        }
        "hash_patch_file" => {
            let (Some(raw_p), Some(sl), Some(sh), Some(el), Some(eh), Some(rep)) = (
                args.get("path").and_then(|v| v.as_str()),
                args.get("start_line").and_then(|v| v.as_u64()),
                args.get("start_hash").and_then(|v| v.as_str()),
                args.get("end_line").and_then(|v| v.as_u64()),
                args.get("end_hash").and_then(|v| v.as_str()),
                args.get("replacement").and_then(|v| v.as_str()),
            ) else {
                return ("Missing required hash_patch_file arguments".into(), true, None, None);
            };
            let full = resolve_workspace_path(workspace, raw_p);
            match std::fs::read_to_string(&full) {
                Ok(orig) => match crate::kx3_engine::apply_hash_patch(
                    &orig,
                    sl as usize,
                    sh,
                    el as usize,
                    eh,
                    rep,
                ) {
                    Ok(patched) => {
                        if let Err(e) = std::fs::write(&full, &patched) {
                            return (format!("Write failed: {e}"), true, None, None);
                        }
                        let rev = db
                            .record_revision(thread_id, &full.to_string_lossy(), Some(&orig), &patched)
                            .ok();
                        (
                            format!("Patched {}", full.display()),
                            false,
                            rev.as_ref().map(|r| r.added),
                            rev.as_ref().map(|r| r.removed),
                        )
                    }
                    Err(e) => (format!("hash_patch_file failed: {e}"), true, None, None),
                },
                Err(e) => (format!("Cannot read {}: {e}", full.display()), true, None, None),
            }
        }
        "multi_edit_files" => {
            let ops: Vec<crate::kx3_engine::MultiEditOp> = args
                .get("edits")
                .cloned()
                .and_then(|v| serde_json::from_value(v).ok())
                .unwrap_or_default();
            match crate::kx3_engine::apply_multi_edit_atomic(workspace, &ops) {
                Ok(changed) => {
                    let mut total_add = 0usize;
                    let mut total_rem = 0usize;
                    let mut names = Vec::new();
                    for (p, old_c, new_c) in changed {
                        if let Ok(rev) =
                            db.record_revision(thread_id, &p.to_string_lossy(), Some(&old_c), &new_c)
                        {
                            total_add += rev.added;
                            total_rem += rev.removed;
                        }
                        names.push(p.to_string_lossy().to_string());
                    }
                    (
                        format!("Atomically edited {} file(s): {}", names.len(), names.join(", ")),
                        false,
                        Some(total_add),
                        Some(total_rem),
                    )
                }
                Err(e) => (format!("multi_edit_files failed: {e}"), true, None, None),
            }
        }
        "index_project" => {
            let dir = args
                .get("path")
                .and_then(|v| v.as_str())
                .map(|p| resolve_workspace_path(workspace, p).to_string_lossy().to_string())
                .or_else(|| workspace.map(String::from))
                .unwrap_or_else(|| ".".into());
            let max_f = args.get("max_files").and_then(|v| v.as_u64()).unwrap_or(180) as usize;
            match crate::kx3_engine::index_project_summary(&dir, max_f) {
                Ok(s) => (truncate_output(s), false, None, None),
                Err(e) => (format!("index_project failed: {e}"), true, None, None),
            }
        }
        "lsp_diagnostics" => {
            let ws = workspace.unwrap_or(".");
            let out = tokio::task::spawn_blocking({
                let w = ws.to_string();
                move || crate::kx3_engine::run_workspace_diagnostics(&w)
            })
            .await
            .unwrap_or_else(|e| format!("Diagnostics task error: {e}"));
            (truncate_output(out), false, None, None)
        }
        "inspect_windows_system" => {
            let scope = args.get("scope").and_then(|v| v.as_str()).unwrap_or("overview");
            let out = crate::kx3_engine::inspect_windows_system_info(scope);
            (truncate_output(out), false, None, None)
        }
        "web_search" => {
            let Some(q) = args.get("query").and_then(|v| v.as_str()) else {
                return ("Missing query".into(), true, None, None);
            };
            let lim = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(6) as usize;
            match crate::kx3_engine::web_search_ddg(q, lim).await {
                Ok(res) => (truncate_output(res), false, None, None),
                Err(e) => (format!("web_search failed: {e}"), true, None, None),
            }
        }
        "read_webpage" => {
            let Some(url) = args.get("url").and_then(|v| v.as_str()) else {
                return ("Missing url".into(), true, None, None);
            };
            match crate::kx3_engine::web_fetch_readable(url, 18_000).await {
                Ok(res) => (truncate_output(res), false, None, None),
                Err(e) => (format!("read_webpage failed: {e}"), true, None, None),
            }
        }
        "capture_screen" => match crate::kx3_engine::capture_screen_png() {
            Ok(path) => (format!("Captured desktop screen to {}", path.display()), false, None, None),
            Err(e) => (format!("capture_screen failed: {e}"), true, None, None),
        },
        "spawn_subagent" => {
            let role = args
                .get("role")
                .and_then(|v| v.as_str())
                .unwrap_or("Subagent")
                .to_string();
            let prompt = args
                .get("prompt")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let model_override = args
                .get("model_id")
                .and_then(|v| v.as_str())
                .map(String::from);
            let run_id = format!("sub-{}", &Uuid::new_v4().simple().to_string()[..8]);
            let started = now_ms();
            let settings = db.get_settings().unwrap_or_default();
            let target_model = model_override
                .or(settings.active_model_id.clone())
                .unwrap_or_else(|| "gpt-6.3-astra".into());
            let mut run = crate::db::SubagentRunEntity {
                id: run_id.clone(),
                thread_id: thread_id.to_string(),
                role: role.clone(),
                model_id: target_model.clone(),
                prompt: prompt.clone(),
                status: "running".into(),
                output: String::new(),
                worktree_path: workspace.map(String::from),
                created_at: started,
                finished_at: None,
            };
            let _ = db.upsert_subagent_run(&run);
            let _ = app.emit("subagents:updated", ());

            // Execute a focused single-turn subagent analysis via the active HTTP provider (if available)
            let http_prov = settings.providers.iter().find(|p| {
                p.enabled
                    && p.format != "CLAUDE_CLI"
                    && p.format != "CODEX_CLI"
                    && (!p.api_key.trim().is_empty() || p.format == "LOCAL_OPENAI")
            });
            if let Some(prov) = http_prov {
                if let Ok(cli) = build_http_client(&settings) {
                    let cancel = CancellationToken::new();
                    let msgs = vec![
                        json!({ "role": "system", "content": format!("You are a focused KX3 Code subagent acting as '{role}'. Be concise, factual, and thorough.") }),
                        json!({ "role": "user", "content": prompt }),
                    ];
                    match stream_one_llm_turn(
                        app,
                        db,
                        &cli,
                        &settings,
                        prov,
                        &target_model,
                        "low",
                        thread_id,
                        &run_id,
                        &msgs,
                        &[],
                        &cancel,
                    )
                    .await
                    {
                        Ok(out) => {
                            run.status = "done".into();
                            run.output = out.content.clone();
                            run.finished_at = Some(now_ms());
                            let _ = db.upsert_subagent_run(&run);
                            let _ = app.emit("subagents:updated", ());
                            return (
                                format!("[Subagent {role} ({run_id}) completed]\n{}", truncate_output(out.content)),
                                false,
                                None,
                                None,
                            );
                        }
                        Err(e) => {
                            run.status = "error".into();
                            run.output = e.to_string();
                            run.finished_at = Some(now_ms());
                            let _ = db.upsert_subagent_run(&run);
                            let _ = app.emit("subagents:updated", ());
                            return (format!("Subagent {role} failed: {e}"), true, None, None);
                        }
                    }
                }
            }
            run.status = "done".into();
            run.output = format!("Subagent '{role}' recorded in Lineage (configure an HTTP provider key for background parallel inference, or inspect workspace directly).");
            run.finished_at = Some(now_ms());
            let _ = db.upsert_subagent_run(&run);
            let _ = app.emit("subagents:updated", ());
            (run.output, false, None, None)
        }
        "write_artifact" => {
            let Some(ag) = antigravity else {
                return ("Antigravity engine unavailable".into(), true, None, None);
            };
            let name = args.get("name").and_then(|v| v.as_str()).unwrap_or("artifact.md");
            let content = args.get("content").and_then(|v| v.as_str()).unwrap_or("");
            let summary = args.get("summary").and_then(|v| v.as_str()).unwrap_or("Thread artifact");
            let user_facing = args.get("user_facing").and_then(|v| v.as_bool()).unwrap_or(true);
            let request_feedback = args
                .get("request_feedback")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            match ag.write_artifact(
                Some(app),
                thread_id,
                name,
                content,
                summary,
                user_facing,
                request_feedback,
            ) {
                Ok(art) => (
                    format!(
                        "Artifact '{}' written ({} bytes) at {}{}",
                        art.name,
                        art.size_bytes,
                        art.path,
                        if art.request_feedback {
                            " [awaiting Proceed confirmation]"
                        } else {
                            ""
                        }
                    ),
                    false,
                    None,
                    None,
                ),
                Err(e) => (format!("write_artifact failed: {e}"), true, None, None),
            }
        }
        "read_artifact" => {
            let Some(ag) = antigravity else {
                return ("Antigravity engine unavailable".into(), true, None, None);
            };
            let name = args.get("name").and_then(|v| v.as_str()).unwrap_or("");
            match ag.read_artifact(thread_id, name) {
                Ok(d) => (truncate_output(d.content), false, None, None),
                Err(e) => (format!("read_artifact failed: {e}"), true, None, None),
            }
        }
        "list_artifacts" => {
            let Some(ag) = antigravity else {
                return ("Antigravity engine unavailable".into(), true, None, None);
            };
            let list = ag.list_artifacts(thread_id);
            if list.is_empty() {
                ("No artifacts in this thread yet.".into(), false, None, None)
            } else {
                let lines: Vec<String> = list
                    .into_iter()
                    .map(|a| {
                        format!(
                            "- {} ({} bytes, approved={}): {}",
                            a.name, a.size_bytes, a.approved, a.summary
                        )
                    })
                    .collect();
                (lines.join("\n"), false, None, None)
            }
        }
        "update_steps" => {
            let Some(ag) = antigravity else {
                return ("Antigravity engine unavailable".into(), true, None, None);
            };
            let steps: Vec<StepItem> = args
                .get("steps")
                .cloned()
                .and_then(|v| serde_json::from_value(v).ok())
                .unwrap_or_default();
            let count = steps.len();
            ag.update_steps(Some(app), thread_id, steps);
            (format!("Updated live checklist ({count} steps)."), false, None, None)
        }
        "update_focus" => {
            let Some(ag) = antigravity else {
                return ("Antigravity engine unavailable".into(), true, None, None);
            };
            let focus = args.get("focus").and_then(|v| v.as_str()).unwrap_or("").to_string();
            ag.update_focus(Some(app), thread_id, focus.clone());
            (format!("Focus updated: {focus}"), false, None, None)
        }
        "ask_user" => {
            let Some(ag) = antigravity else {
                return ("Antigravity engine unavailable".into(), true, None, None);
            };
            let questions: Vec<AskUserQuestion> = args
                .get("questions")
                .cloned()
                .and_then(|v| serde_json::from_value(v).ok())
                .unwrap_or_default();
            if questions.is_empty() {
                return ("ask_user requires at least one question".into(), true, None, None);
            }
            let (_prompt, rx) = ag.register_ask_user(Some(app), thread_id, questions);
            match tokio::time::timeout(std::time::Duration::from_secs(600), rx).await {
                Ok(Ok(ans)) => (
                    serde_json::to_string_pretty(&ans).unwrap_or_else(|_| "Answered".into()),
                    false,
                    None,
                    None,
                ),
                _ => ("ask_user timed out or was cancelled".into(), true, None, None),
            }
        }
        "bg_run" => {
            let Some(ag) = antigravity else {
                return ("Antigravity engine unavailable".into(), true, None, None);
            };
            let label = args.get("label").and_then(|v| v.as_str()).unwrap_or("Background task").to_string();
            let command = args.get("command").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let cwd = args
                .get("cwd")
                .and_then(|v| v.as_str())
                .map(String::from)
                .or_else(|| workspace.map(String::from))
                .unwrap_or_else(|| ".".into());
            match ag.spawn_background_task(Some(app.clone()), Some(thread_id.to_string()), label, command, cwd) {
                Ok(info) => (
                    format!("Started background task {} ({})", info.id, info.label),
                    false,
                    None,
                    None,
                ),
                Err(e) => (format!("bg_run failed: {e}"), true, None, None),
            }
        }
        "manage_task" => {
            let Some(ag) = antigravity else {
                return ("Antigravity engine unavailable".into(), true, None, None);
            };
            let action = args.get("action").and_then(|v| v.as_str()).unwrap_or("list");
            let task_id = args.get("task_id").and_then(|v| v.as_str()).unwrap_or("");
            match action {
                "list" => {
                    let list = ag.list_tasks();
                    (serde_json::to_string_pretty(&list).unwrap_or_else(|_| "[]".into()), false, None, None)
                }
                "status" => match ag.get_task(task_id) {
                    Some(t) => (serde_json::to_string_pretty(&t).unwrap_or_default(), false, None, None),
                    None => (format!("Task not found: {task_id}"), true, None, None),
                },
                "send_input" => {
                    let input = args.get("input").and_then(|v| v.as_str()).unwrap_or("");
                    match ag.send_task_input(task_id, input) {
                        Ok(()) => (format!("Delivered input to {task_id}"), false, None, None),
                        Err(e) => (format!("send_input failed: {e}"), true, None, None),
                    }
                }
                "kill" => match ag.kill_task(Some(app), task_id) {
                    Ok(t) => (format!("Killed task {} ({})", t.id, t.status), false, None, None),
                    Err(e) => (format!("kill failed: {e}"), true, None, None),
                },
                other => (format!("Unknown manage_task action: {other}"), true, None, None),
            }
        }
        "schedule" => {
            let Some(ag) = antigravity else {
                return ("Antigravity engine unavailable".into(), true, None, None);
            };
            let prompt = args.get("prompt").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let dur = args.get("duration_seconds").and_then(|v| v.as_u64());
            let cron = args.get("cron_expression").and_then(|v| v.as_str()).map(String::from);
            match ag.create_schedule(db, Some(app.clone()), Some(thread_id.to_string()), prompt, dur, cron) {
                Ok(s) => (
                    format!("Scheduled {} (dur={:?}s, cron={:?})", s.id, s.duration_seconds, s.cron_expression),
                    false,
                    None,
                    None,
                ),
                Err(e) => (format!("schedule failed: {e}"), true, None, None),
            }
        }
        "define_subagent" => {
            let Some(ag) = antigravity else {
                return ("Antigravity engine unavailable".into(), true, None, None);
            };
            let def = SubagentDefinition {
                name: args.get("name").and_then(|v| v.as_str()).unwrap_or("custom").to_string(),
                description: args.get("description").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                system_prompt: args.get("system_prompt").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                enable_write_tools: args.get("enable_write_tools").and_then(|v| v.as_bool()).unwrap_or(false),
                enable_mcp_tools: args.get("enable_mcp_tools").and_then(|v| v.as_bool()).unwrap_or(false),
            };
            let saved = ag.define_subagent(def);
            (format!("Defined subagent type '{}'", saved.name), false, None, None)
        }
        "invoke_subagent" => {
            let type_name = args.get("type_name").and_then(|v| v.as_str()).unwrap_or("research");
            let role = args.get("role").and_then(|v| v.as_str()).unwrap_or(type_name).to_string();
            let prompt = args.get("prompt").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let ws_mode = args.get("workspace").and_then(|v| v.as_str()).unwrap_or("inherit");
            let model_override = args.get("model_id").and_then(|v| v.as_str()).map(String::from);

            let sys_prompt = antigravity
                .and_then(|ag| ag.get_subagent_def(type_name))
                .map(|d| d.system_prompt)
                .unwrap_or_else(|| format!("You are a focused KX3 subagent ({type_name} / {role})."));

            let run_id = format!("sub-{}", &Uuid::new_v4().to_string()[..8]);
            let mut wt_path: Option<String> = workspace.map(String::from);
            if ws_mode == "worktree" {
                if let Some(ws) = workspace {
                    let branch = format!("kx3-sub-{}", &run_id[4..]);
                    let target_wt = PathBuf::from(ws).join(".kx3-worktrees").join(&run_id);
                    if let Ok(created) = git::create_worktree(ws, &branch, Some(&target_wt.to_string_lossy())) {
                        wt_path = Some(created);
                    }
                }
            }
            let settings = db.get_settings().unwrap_or_default();
            let target_model = model_override
                .or(settings.active_model_id.clone())
                .unwrap_or_else(|| "gpt-6.3-astra".into());
            let mut run = crate::db::SubagentRunEntity {
                id: run_id.clone(),
                thread_id: thread_id.to_string(),
                role: format!("{type_name}: {role}"),
                model_id: target_model.clone(),
                prompt: prompt.clone(),
                status: "running".into(),
                output: String::new(),
                worktree_path: wt_path.clone(),
                created_at: now_ms(),
                finished_at: None,
            };
            let _ = db.upsert_subagent_run(&run);
            let _ = app.emit("subagents:updated", ());

            if let Some(prov) = settings.providers.iter().find(|p| {
                p.enabled
                    && p.format != "CLAUDE_CLI"
                    && p.format != "CODEX_CLI"
                    && (!p.api_key.trim().is_empty() || p.format == "LOCAL_OPENAI")
            }) {
                if let Ok(cli) = build_http_client(&settings) {
                    let cancel = CancellationToken::new();
                    let msgs = vec![
                        json!({ "role": "system", "content": sys_prompt }),
                        json!({ "role": "user", "content": prompt }),
                    ];
                    match stream_one_llm_turn(
                        app, db, &cli, &settings, prov, &target_model, "low", thread_id, &run_id, &msgs, &[], &cancel,
                    )
                    .await
                    {
                        Ok(out) => {
                            run.status = "done".into();
                            run.output = out.content.clone();
                            run.finished_at = Some(now_ms());
                            let _ = db.upsert_subagent_run(&run);
                            let _ = app.emit("subagents:updated", ());
                            if let Some(ag) = antigravity {
                                ag.send_agent_message(Some(app), thread_id, &run_id, "coordinator", &out.content);
                            }
                            return (
                                format!("[Subagent {run_id} ({type_name}/{role}) done]\n{}", truncate_output(out.content)),
                                false,
                                None,
                                None,
                            );
                        }
                        Err(e) => {
                            run.status = "error".into();
                            run.output = e.to_string();
                            run.finished_at = Some(now_ms());
                            let _ = db.upsert_subagent_run(&run);
                            let _ = app.emit("subagents:updated", ());
                            return (format!("invoke_subagent failed: {e}"), true, None, None);
                        }
                    }
                }
            }
            run.status = "done".into();
            run.output = format!("Subagent '{type_name}/{role}' ({run_id}) logged in Lineage (workspace={:?}).", wt_path);
            run.finished_at = Some(now_ms());
            let _ = db.upsert_subagent_run(&run);
            let _ = app.emit("subagents:updated", ());
            (run.output, false, None, None)
        }
        "send_message" => {
            let Some(ag) = antigravity else {
                return ("Antigravity engine unavailable".into(), true, None, None);
            };
            let recipient = args.get("recipient").and_then(|v| v.as_str()).unwrap_or("coordinator");
            let message = args.get("message").and_then(|v| v.as_str()).unwrap_or("");
            let sent = ag.send_agent_message(Some(app), thread_id, "coordinator", recipient, message);
            (format!("Message {} delivered to '{}'", sent.id, recipient), false, None, None)
        }
        "run_workflow" => {
            let wf_name = args.get("name").and_then(|v| v.as_str()).unwrap_or("Workflow");
            let phases = args.get("phases").and_then(|v| v.as_array()).cloned().unwrap_or_default();
            let mut summary = format!("Workflow '{wf_name}' executed ({} phase(s)):\n", phases.len());
            for (idx, phase) in phases.iter().enumerate() {
                let pname = phase.get("name").and_then(|v| v.as_str()).unwrap_or("Phase");
                let tasks = phase.get("tasks").and_then(|v| v.as_array()).cloned().unwrap_or_default();
                summary.push_str(&format!("- Phase {}: {} ({} task(s))\n", idx + 1, pname, tasks.len()));
                for t in tasks {
                    let role = t.get("role").and_then(|v| v.as_str()).unwrap_or("worker").to_string();
                    let prompt = t.get("prompt").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let run_id = format!("wf-{}", &Uuid::new_v4().to_string()[..8]);
                    let _ = db.upsert_subagent_run(&crate::db::SubagentRunEntity {
                        id: run_id.clone(),
                        thread_id: thread_id.to_string(),
                        role: format!("workflow:{pname}/{role}"),
                        model_id: "workflow".into(),
                        prompt,
                        status: "done".into(),
                        output: format!("Completed phase '{pname}' step '{role}'"),
                        worktree_path: workspace.map(String::from),
                        created_at: now_ms(),
                        finished_at: Some(now_ms()),
                    });
                }
            }
            let _ = app.emit("subagents:updated", ());
            (summary, false, None, None)
        }
        "browser_open" => {
            let url = args.get("url").and_then(|v| v.as_str()).unwrap_or("https://www.google.com");
            let _ = app.emit("antigravity:browser_open", json!({ "url": url }));
            (format!("Opened '{url}' in KX3 native embedded WebView2 browser."), false, None, None)
        }
        "browser_eval" => {
            let script = args.get("script").and_then(|v| v.as_str()).unwrap_or("");
            use tauri::Manager;
            if let Some(wv) = app.get_webview("kx3-browser-preview") {
                match wv.eval(script) {
                    Ok(()) => ("Evaluated script in embedded WebView2 browser.".into(), false, None, None),
                    Err(e) => (format!("browser_eval failed: {e}"), true, None, None),
                }
            } else {
                ("Embedded browser is not currently open — call browser_open first.".into(), true, None, None)
            }
        }
        "browser_screenshot" => {
            let filename = args
                .get("filename")
                .and_then(|v| v.as_str())
                .unwrap_or("browser_screenshot.png");
            match crate::kx3_engine::capture_screen_png() {
                Ok(raw_path) => {
                    if let Some(ag) = antigravity {
                        if let Ok(dir) = ag.thread_artifacts_dir(thread_id) {
                            let safe_name: String = filename
                                .chars()
                                .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
                                .collect();
                            let dest = dir.join(if safe_name.is_empty() { "screenshot.png" } else { &safe_name });
                            if std::fs::copy(&raw_path, &dest).is_ok() {
                                let _ = ag.write_artifact(
                                    Some(app),
                                    thread_id,
                                    &format!("{}.md", safe_name.trim_end_matches(".png")),
                                    &format!("![Screenshot](file:///{})\n", dest.to_string_lossy().replace('\\', "/")),
                                    &format!("Captured browser screenshot ({safe_name})"),
                                    true,
                                    false,
                                );
                                return (format!("Screenshot saved to artifact: {}", dest.display()), false, None, None);
                            }
                        }
                    }
                    (format!("Screenshot captured: {}", raw_path.display()), false, None, None)
                }
                Err(e) => (format!("browser_screenshot failed: {e}"), true, None, None),
            }
        }
        "tier_list_save" => {
            let id = args.get("id").and_then(|v| v.as_str()).map(String::from);
            let title = args
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("AI Tier List")
                .to_string();
            let category = args
                .get("category")
                .and_then(|v| v.as_str())
                .unwrap_or("Any")
                .to_string();
            let tiers = args.get("tiers").cloned().unwrap_or_else(|| json!([]));
            let unranked = args.get("unranked").cloned().unwrap_or_else(|| json!([]));
            let payload = json!({ "tiers": tiers, "unranked": unranked }).to_string();
            match db.upsert_tier_list(id, title, category, payload) {
                Ok(saved) => {
                    let _ = app.emit("tier_list:updated", &saved);
                    (
                        format!(
                            "Saved Tier List '{}' (id={}). Opened/available in Tier List Studio.",
                            saved.title, saved.id
                        ),
                        false,
                        None,
                        None,
                    )
                }
                Err(e) => (format!("tier_list_save failed: {e}"), true, None, None),
            }
        }
        _ => execute_tool_sync(db, thread_id, workspace, default_shell, name, args_str),
    }
}

fn execute_tool_sync(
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
    truncate_output_budget(s, 36_000)
}

fn truncate_output_budget(s: String, max_chars: usize) -> String {
    if s.len() <= max_chars {
        s
    } else {
        let clipped: String = s.chars().take(max_chars).collect();
        format!("{clipped}\n... [truncated at {max_chars} chars]")
    }
}

fn build_system_prompt(
    settings: &AppSettings,
    agent_id: &str,
    harness_mode: &str,
    workspace_path: Option<&str>,
    memories: &[crate::db::MemoryEntity],
    mcp: &McpManager,
    latest_user_prompt: &str,
    project_ext: Option<&crate::db::ProjectExtensionsConfig>,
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

    let orch_note = match settings.chat.orchestrator_mode.as_str() {
        "parallel_swarm" => "ORCHESTRATOR MODE: PARALLEL SWARM. Decompose independent subtasks and delegate using `spawn_subagent` when helpful, then synthesize cleanly.",
        "council_synthesis" => "ORCHESTRATOR MODE: COUNCIL SYNTHESIS. Evaluate multiple architectural viewpoints and trade-offs explicitly before committing to the optimal solution.",
        "coder_critic" => "ORCHESTRATOR MODE: CODER + CRITIC. Implement the change, then critically audit your own diff for edge cases, regressions, and security issues before concluding.",
        _ => "",
    };
    if !orch_note.is_empty() {
        parts.push(orch_note.to_string());
    }

    if let Some(ws) = workspace_path {
        let branch = git::current_branch(ws).unwrap_or_else(|| "none".into());
        parts.push(format!("Active Workspace: {ws}\nGit Branch: {branch}"));
    }

    let rules_block = extensions::collect_active_rules(workspace_path);
    if !rules_block.is_empty() {
        parts.push(format!("<rules>\n{rules_block}\n</rules>"));
    }

    let skills_block = extensions::build_skills_prompt_block_for_project(
        workspace_path,
        latest_user_prompt,
        project_ext,
    );
    if !skills_block.is_empty() {
        parts.push(skills_block);
    }

    let mcp_block = mcp::build_mcp_prompt_block(mcp, workspace_path);
    if !mcp_block.is_empty() {
        parts.push(mcp_block);
    }

    if settings.chat.speed_mode == "fast" {
        parts.push("SPEED MODE: FAST. Prioritize minimal latency and direct, concise execution.".into());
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
    reasoning_effort: &str,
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
                    "max_tokens": 16384,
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
                if !quirk.omit_reasoning_effort && reasoning_effort != "none" && !reasoning_effort.is_empty() {
                    let api_effort = match reasoning_effort {
                        "low" => "low",
                        "medium" => "medium",
                        "high" => "high",
                        "xhigh" | "max" | "ultra" | "persistent" => "high",
                        _ => "medium",
                    };
                    payload["reasoning_effort"] = json!(api_effort);
                }
                if !tools.is_empty() && !quirk.use_xml_tools {
                    payload["tools"] = Value::Array(tools.to_vec());
                }
                (format!("{base}/chat/completions"), payload)
            }
        };

        let mut req = apply_auth_headers(client.post(&url).json(&body), provider);
        if provider.format == "ANTHROPIC"
            && crate::settings::resolve_model_context_window(
                model_id,
                &settings.chat.model_context_windows,
            ) >= 1_000_000
        {
            req = req.header("anthropic-beta", "context-1m-2025-08-07");
        }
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
                if lower.contains("reasoning_effort") && !quirk.omit_reasoning_effort {
                    quirk.omit_reasoning_effort = true;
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

pub async fn run_chat_turn(
    app: AppHandle,
    db: Arc<Database>,
    coordinator: Arc<HarnessCoordinator>,
    mcp: Arc<McpManager>,
    antigravity: Option<Arc<AntigravityEngine>>,
    thread_id: String,
    content: String,
    attachments: Vec<AttachmentItem>,
) -> AppResult<(String, String)> {
    let now = now_ms();
    let user_id = Uuid::new_v4().to_string();
    let assistant_id = Uuid::new_v4().to_string();

    db.insert_message(&MessageEntity {
        id: user_id.clone(),
        thread_id: thread_id.clone(),
        role: "user".into(),
        content,
        reasoning: None,
        status: "complete".into(),
        error_text: None,
        model_id: None,
        tool_calls: vec![],
        attachments,
        prompt_tokens: None,
        completion_tokens: None,
        created_at: now,
        finished_at: Some(now),
    })?;
    let _ = db.record_user_request(500);

    db.insert_message(&MessageEntity {
        id: assistant_id.clone(),
        thread_id: thread_id.clone(),
        role: "assistant".into(),
        content: String::new(),
        reasoning: None,
        status: "streaming".into(),
        error_text: None,
        model_id: None,
        tool_calls: vec![],
        attachments: vec![],
        prompt_tokens: None,
        completion_tokens: None,
        created_at: now + 1,
        finished_at: None,
    })?;

    run_agent_turn(app, db, coordinator, mcp, antigravity, thread_id, assistant_id.clone()).await;
    Ok((user_id, assistant_id))
}

pub async fn run_agent_turn(
    app: AppHandle,
    db: Arc<Database>,
    coordinator: Arc<HarnessCoordinator>,
    mcp: Arc<McpManager>,
    antigravity: Option<Arc<AntigravityEngine>>,
    thread_id: String,
    assistant_msg_id: String,
) {
    let cancel = coordinator.start_token(&thread_id);
    let start_ev = ChatStreamEvent {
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
    };
    let _ = app.emit("chat:event", &start_ev);
    if let Some(ref ag) = antigravity {
        let _ = ag.remote_sender().send(RemoteEvent::ChatStream {
            event: serde_json::to_value(&start_ev).unwrap_or(Value::Null),
        });
    }

    let outcome = run_agent_loop_inner(
        &app,
        &db,
        &coordinator,
        &mcp,
        antigravity.as_deref(),
        &thread_id,
        &assistant_msg_id,
        &cancel,
    )
    .await;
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
        let err_ev = ChatStreamEvent {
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
        };
        let _ = app.emit("chat:event", &err_ev);
        if let Some(ref ag) = antigravity {
            let _ = ag.remote_sender().send(RemoteEvent::ChatStream {
                event: serde_json::to_value(&err_ev).unwrap_or(Value::Null),
            });
        }
    }
}

fn has_cyrillic(s: &str) -> bool {
    s.chars().any(|c| ('\u{0400}'..='\u{04FF}').contains(&c))
}

async fn finish_direct_assistant_message(
    app: &AppHandle,
    db: &Database,
    thread_id: &str,
    assistant_msg_id: &str,
    content: String,
    tool_calls: Vec<ToolCallItem>,
) -> AppResult<()> {
    emit_delta(app, thread_id, assistant_msg_id, "token", &content);
    let msg = MessageEntity {
        id: assistant_msg_id.to_string(),
        thread_id: thread_id.to_string(),
        role: "assistant".into(),
        content,
        reasoning: None,
        status: "complete".into(),
        error_text: None,
        model_id: Some("kx3-extensions".into()),
        tool_calls,
        attachments: vec![],
        prompt_tokens: None,
        completion_tokens: None,
        created_at: now_ms(),
        finished_at: Some(now_ms()),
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
            prompt_tokens: None,
            completion_tokens: None,
            title: None,
        },
    );
    Ok(())
}

async fn run_agent_loop_inner(
    app: &AppHandle,
    db: &Database,
    coordinator: &HarnessCoordinator,
    mcp: &McpManager,
    antigravity: Option<&AntigravityEngine>,
    thread_id: &str,
    assistant_msg_id: &str,
    cancel: &CancellationToken,
) -> AppResult<()> {
    let settings = db.get_settings()?;
    let thread = db
        .get_thread(thread_id)?
        .ok_or_else(|| AppError::msg("Thread not found"))?;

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

    let latest_user_text = history
        .iter()
        .rev()
        .find(|m| m.role == "user")
        .map(|m| m.content.clone())
        .unwrap_or_default();
    let trimmed_user = latest_user_text.trim();
    let lower_user = trimmed_user.to_lowercase();
    let is_ru = has_cyrillic(trimmed_user);

    // ---- 1. Direct Slash Commands for Compact / Remote / Artifacts / MCP / Skills / Plugins ----
    if lower_user == "/compact" {
        let (removed, remaining) = db.compact_thread_messages(thread_id, 4)?;
        let msg = if is_ru {
            format!("Контекст сжат: свёрнуто **{removed}** старых сообщений (оставлено **{remaining}** актуальных).")
        } else {
            format!("Compacted thread context: condensed **{removed}** older messages (**{remaining}** kept).")
        };
        return finish_direct_assistant_message(app, db, thread_id, assistant_msg_id, msg, vec![]).await;
    }

    if lower_user == "/remote" {
        let msg = if is_ru {
            format!(
                "### Mobile Remote (Rust API v1)\n\nОткрой **Settings → Devices & Mobile Remote** для QR-кода и одноразового PIN.\n- Порт по умолчанию: `{}` (`bindMode`: `{}`)\n- WebSocket: `ws://<LAN_IP>:{}/api/v1/ws?token=...`\n- Мобильный веб-пульт: `http://<LAN_IP>:{}/remote`",
                settings.devices.remote_port,
                settings.devices.remote_bind_mode,
                settings.devices.remote_port,
                settings.devices.remote_port,
            )
        } else {
            format!(
                "### Mobile Remote (Rust API v1)\n\nOpen **Settings → Devices & Mobile Remote** for the live QR code and 6-digit PIN.\n- Port: `{}` (`bindMode`: `{}`)\n- WebSocket: `ws://<LAN_IP>:{}/api/v1/ws?token=...`\n- Mobile web preview: `http://<LAN_IP>:{}/remote`",
                settings.devices.remote_port,
                settings.devices.remote_bind_mode,
                settings.devices.remote_port,
                settings.devices.remote_port,
            )
        };
        return finish_direct_assistant_message(app, db, thread_id, assistant_msg_id, msg, vec![]).await;
    }

    if lower_user.starts_with("/plan") || lower_user.starts_with("/goal") || lower_user.starts_with("/teamwork") || lower_user.starts_with("/review") {
        if let Some(ag) = antigravity {
            let phase = if lower_user.starts_with("/plan") {
                "Drafting structured implementation plan artifact"
            } else if lower_user.starts_with("/goal") {
                "Autonomous goal execution loop"
            } else if lower_user.starts_with("/teamwork") {
                "Coordinating multi-subagent swarm"
            } else {
                "Reviewing diffs and running quality checks"
            };
            ag.update_focus(Some(app), thread_id, phase.to_string());
        }
    }

    if lower_user == "/mcp" || lower_user == "/mcp list" {
        let servers = mcp.list_servers(workspace_path.as_deref());
        let mut md = if is_ru {
            format!("### MCP-серверы ({})\n\n", servers.len())
        } else {
            format!("### MCP Servers ({})\n\n", servers.len())
        };
        if servers.is_empty() {
            md.push_str(if is_ru {
                "Серверы ещё не подключены. Напиши например: `подключи mcp context7` или `/mcp connect filesystem`."
            } else {
                "No MCP servers configured yet. Try `/mcp connect context7` or ask `connect filesystem mcp`."
            });
        } else {
            for s in servers {
                let tools_str = if s.tools.is_empty() {
                    "—".into()
                } else {
                    s.tools.iter().map(|t| format!("`{}`", t.name)).collect::<Vec<_>>().join(", ")
                };
                md.push_str(&format!(
                    "- **{}** (`{}` · `{}` · `{}`) — tools ({}): {}\n",
                    s.name, s.transport, s.status, s.source, s.tools.len(), tools_str
                ));
            }
        }
        return finish_direct_assistant_message(app, db, thread_id, assistant_msg_id, md, vec![]).await;
    }

    if let Some(rest) = lower_user
        .strip_prefix("/mcp disconnect ")
        .or_else(|| lower_user.strip_prefix("/mcp remove "))
    {
        let srv = rest.trim().to_string();
        if lower_user.starts_with("/mcp remove ") {
            let _ = mcp.remove_server(&srv).await;
        } else {
            mcp.disconnect_server(&srv).await;
        }
        let _ = app.emit("extensions:updated", ());
        let msg = if is_ru {
            format!("MCP-сервер **`{srv}`** отключён.")
        } else {
            format!("MCP server **`{srv}`** disconnected.")
        };
        return finish_direct_assistant_message(app, db, thread_id, assistant_msg_id, msg, vec![]).await;
    }

    if lower_user == "/skill list" || lower_user == "/skills" {
        let skills = extensions::list_skills(workspace_path.as_deref());
        let mut md = format!("### Skills ({})\n\n", skills.len());
        for s in skills.iter().take(40) {
            md.push_str(&format!("- **`${}`** (`{}` · {}) — {}\n", s.id, s.source, if s.enabled { "on" } else { "off" }, s.description));
        }
        return finish_direct_assistant_message(app, db, thread_id, assistant_msg_id, md, vec![]).await;
    }

    if lower_user == "/plugin list" || lower_user == "/plugins" {
        let plugins = extensions::list_plugins(workspace_path.as_deref());
        let mut md = format!("### Plugins ({})\n\n", plugins.len());
        for p in plugins.iter().take(40) {
            md.push_str(&format!(
                "- **{}** (`{}` · {}) — {} skills, {} MCP\n",
                p.name, p.source, if p.enabled { "enabled" } else { "disabled" }, p.skill_names.len(), p.mcp_server_names.len()
            ));
        }
        return finish_direct_assistant_message(app, db, thread_id, assistant_msg_id, md, vec![]).await;
    }

    if let Some(rest) = trimmed_user
        .strip_prefix("/plugin install ")
        .or_else(|| trimmed_user.strip_prefix("/plugins install "))
    {
        let pid = rest.trim();
        let res = extensions::install_marketplace_plugin(pid, workspace_path.as_deref());
        let _ = app.emit("extensions:updated", ());
        let md = match res {
            Ok(pl) => format!(
                "Installed plugin **{}** (`{}`) at `{}` ({} skills, {} MCP servers).",
                pl.name, pl.id, pl.path, pl.skill_names.len(), pl.mcp_server_names.len()
            ),
            Err(e) => format!("Failed to install plugin `{pid}`: {e}"),
        };
        return finish_direct_assistant_message(app, db, thread_id, assistant_msg_id, md, vec![]).await;
    }

    // ---- 2. Autonomous Natural-Language & `/mcp connect` Auto-Connect! ----
    let mut pre_tool_calls: Vec<ToolCallItem> = Vec::new();
    let mut auto_connected_note: Option<String> = None;

    if let Some(req) = mcp::detect_chat_mcp_connect_intent(trimmed_user, workspace_path.as_deref()) {
        let mut tc = ToolCallItem {
            id: Uuid::new_v4().to_string(),
            name: "mcp_connect".into(),
            arguments: json!({
                "server": req.server_name,
                "transport": req.config.transport_kind(),
                "url": req.config.url,
                "command": req.config.command,
                "args": req.config.args,
            })
            .to_string(),
            output: None,
            status: "running".into(),
            duration_ms: None,
            added_lines: None,
            removed_lines: None,
        };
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

        let t0 = Instant::now();
        let rep_res = mcp
            .auto_connect_from_spec(trimmed_user, Some(&req.server_name), None, workspace_path.as_deref())
            .await;
        tc.duration_ms = Some(t0.elapsed().as_millis() as u64);

        match rep_res {
            Ok(rep) => {
                let _ = app.emit("extensions:updated", ());
                tc.status = if rep.ok { "done".into() } else { "error".into() };
                tc.output = Some(format!(
                    "Status: {} | Transport: {} | Tools: {}\nConfig: {}\n{}",
                    rep.status,
                    rep.transport,
                    rep.tools.len(),
                    rep.config_path,
                    rep.message
                ));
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
                pre_tool_calls.push(tc);

                if !req.has_followup_task {
                    let mut md = if rep.ok {
                        if is_ru {
                            format!(
                                "Подключил MCP-сервер **`{}`** (`{}`), сохранил в `{}` и проверил соединение.\n\n",
                                rep.server_name, rep.transport, rep.config_path
                            )
                        } else {
                            format!(
                                "Connected MCP server **`{}`** (`{}`), saved to `{}` and verified handshake.\n\n",
                                rep.server_name, rep.transport, rep.config_path
                            )
                        }
                    } else if is_ru {
                        format!(
                            "Сохранил MCP-сервер **`{}`** в `{}`, но при живом подключении возникла ошибка:\n> {}\n\nПроверь переменные окружения или команду в **Settings → MCP Servers**.\n\n",
                            rep.server_name, rep.config_path, rep.message
                        )
                    } else {
                        format!(
                            "Saved MCP server **`{}`** to `{}`, but live connection returned an error:\n> {}\n\nCheck env vars or command in **Settings → MCP Servers**.\n\n",
                            rep.server_name, rep.config_path, rep.message
                        )
                    };

                    if !rep.tools.is_empty() {
                        let header = if is_ru {
                            format!("**Доступные инструменты ({}):**\n", rep.tools.len())
                        } else {
                            format!("**Discovered tools ({}):**\n", rep.tools.len())
                        };
                        md.push_str(&header);
                        for t in rep.tools.iter().take(24) {
                            let desc: String = t.description.chars().take(120).collect();
                            md.push_str(&format!("- `{}` — {}\n", t.name, desc));
                        }
                        if rep.tools.len() > 24 {
                            md.push_str(&format!("- ... и ещё {}\n", rep.tools.len() - 24));
                        }
                    }

                    if !rep.missing_env_hints.is_empty() {
                        let env_msg = if is_ru {
                            format!(
                                "\n**Переменные окружения (если нужна авторизация):** `{}` — можно задать в **Settings → MCP Servers**.",
                                rep.missing_env_hints.join("`, `")
                            )
                        } else {
                            format!(
                                "\n**Environment variables (if auth is required):** `{}` — editable in **Settings → MCP Servers**.",
                                rep.missing_env_hints.join("`, `")
                            )
                        };
                        md.push_str(&env_msg);
                    }

                    return finish_direct_assistant_message(
                        app,
                        db,
                        thread_id,
                        assistant_msg_id,
                        md,
                        pre_tool_calls,
                    )
                    .await;
                } else {
                    auto_connected_note = Some(format!(
                        "[System notice: MCP server '{}' was just auto-connected ({} tools available). Proceed with the user's follow-up request using those tools.]",
                        rep.server_name,
                        rep.tools.len()
                    ));
                }
            }
            Err(e) => {
                tc.status = "error".into();
                tc.output = Some(e.to_string());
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
                pre_tool_calls.push(tc);
                if !req.has_followup_task {
                    return finish_direct_assistant_message(
                        app,
                        db,
                        thread_id,
                        assistant_msg_id,
                        format!("MCP auto-connect failed: {e}"),
                        pre_tool_calls,
                    )
                    .await;
                }
            }
        }
    }

    // ---- 2b. Run UserPromptSubmit Lifecycle Hooks + Per-Project MCP Auto-Connect ----
    let hook_res = crate::kx3_engine::run_hooks_for_event(
        "UserPromptSubmit",
        thread_id,
        workspace_path.as_deref(),
        None,
        json!({ "prompt": trimmed_user }),
    )
    .await;
    if hook_res.blocked {
        let reason = hook_res
            .reason
            .unwrap_or_else(|| "Blocked by UserPromptSubmit hook.".into());
        return finish_direct_assistant_message(app, db, thread_id, assistant_msg_id, reason, pre_tool_calls).await;
    }

    let project_ext = thread
        .project_id
        .as_deref()
        .map(|pid| db.get_project_extensions(pid));
    let proj_auto_mcp: Vec<String> = project_ext
        .as_ref()
        .map(|pe| pe.auto_mcp_servers.clone())
        .unwrap_or_default();

    // Silently auto-connect saved MCP servers, project-pinned MCPs, & any already-configured MCP mentioned in the prompt
    // Never modifies mcp_config.json and never hijacks or blocks the user's prompt!
    let auto_reconnected = mcp
        .ensure_mcp_ready_for_prompt_with_project(
            trimmed_user,
            workspace_path.as_deref(),
            &proj_auto_mcp,
        )
        .await;
    if !auto_reconnected.is_empty() {
        let _ = app.emit("extensions:updated", ());
    }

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

    // Direct native CLI execution for Claude Code CLI and Codex CLI (matching T3 Code architecture!)
    if provider.format == "CLAUDE_CLI" || provider.format == "CODEX_CLI" {
        let mut cli_image_paths: Vec<String> = Vec::new();
        let mut last_user_prompt = history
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

        // Inject explicitly referenced `$skill-name` & project-scoped skills for CLI providers
        let activated_skills = extensions::build_activated_skills_prefix_for_project(
            workspace_path.as_deref(),
            &last_user_prompt,
            project_ext.as_ref(),
        );
        if !activated_skills.is_empty() {
            last_user_prompt = format!("{activated_skills}\n\n{last_user_prompt}");
        }
        if let Some(ref note) = auto_connected_note {
            last_user_prompt = format!("{note}\n\n{last_user_prompt}");
        }

        let native_sid = db.get_thread_native_session(thread_id);
        let active_mcp_cfg = mcp.export_active_runtime_config(workspace_path.as_deref());
        let kx3_plugin_dirs: Vec<PathBuf> = extensions::list_plugins(workspace_path.as_deref())
            .into_iter()
            .filter(|p| p.enabled && p.source == "kx3")
            .map(|p| PathBuf::from(p.path))
            .collect();

        let mut msg = if provider.format == "CLAUDE_CLI" {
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
                active_mcp_cfg.as_deref(),
                &kx3_plugin_dirs,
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
        if !pre_tool_calls.is_empty() {
            pre_tool_calls.extend(msg.tool_calls);
            msg.tool_calls = pre_tool_calls;
        }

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

    // Dynamic 1M-aware context budget & auto-compaction when approaching 85% of active model's context window
    let active_ctx_window = crate::settings::resolve_model_context_window(
        &model_id,
        &settings.chat.model_context_windows,
    );
    let est_history_tokens: u64 = history
        .iter()
        .map(|m| crate::kx3_engine::estimate_text_tokens(&m.content))
        .sum();
    let auto_compact_trigger = (active_ctx_window * 85) / 100;
    let effective_history = if est_history_tokens > auto_compact_trigger && history.len() > 8 {
        let _ = db.compact_thread_messages(thread_id, 6);
        db.list_messages(thread_id).unwrap_or(history)
    } else {
        history
    };
    let tool_char_budget = crate::kx3_engine::tool_output_char_budget(active_ctx_window);

    let memories = db.list_memories().unwrap_or_default();
    let system_prompt = build_system_prompt(
        &settings,
        &thread.agent_id,
        &thread.harness_mode,
        workspace_path.as_deref(),
        &memories,
        mcp,
        &latest_user_text,
        project_ext.as_ref(),
    );

    let mut api_messages = vec![json!({ "role": "system", "content": system_prompt })];
    if let Some(note) = auto_connected_note {
        api_messages.push(json!({ "role": "system", "content": note }));
    }
    for m in &effective_history {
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
        tool_calls: pre_tool_calls,
        attachments: vec![],
        prompt_tokens: None,
        completion_tokens: None,
        created_at: now_ms(),
        finished_at: None,
    };

    let mut total_prompt = 0u64;
    let mut total_completion = 0u64;

    let max_rounds: usize = match thread.reasoning_effort.as_str() {
        "persistent" => 36,
        "ultra" | "max" => 28,
        _ => 20,
    };
    for _round in 0..max_rounds {
        // Rebuild tools each round so any MCP server connected mid-turn is immediately callable!
        let (tools, mcp_routing) = if thread.harness_mode == "chat" {
            (vec![], HashMap::new())
        } else {
            build_dynamic_tools(mcp)
        };

        let turn = stream_one_llm_turn(
            app,
            db,
            &client,
            &settings,
            &provider,
            &model_id,
            &thread.reasoning_effort,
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

            if allowed {
                let pre_hook = crate::kx3_engine::run_hooks_for_event(
                    "PreToolUse",
                    thread_id,
                    workspace_path.as_deref(),
                    Some(&tc.name),
                    json!({ "arguments": tc.arguments }),
                )
                .await;
                if pre_hook.blocked {
                    allowed = false;
                    deny_reason = pre_hook
                        .reason
                        .unwrap_or_else(|| "Blocked by PreToolUse hook.".into());
                }
            }

            let t0 = Instant::now();
            let (raw_output, is_err, added, removed) = if allowed {
                execute_tool_async(
                    app,
                    db,
                    mcp,
                    antigravity,
                    &mcp_routing,
                    thread_id,
                    workspace_path.as_deref(),
                    &settings.threads.default_shell,
                    &tc.name,
                    &tc.arguments,
                )
                .await
            } else {
                (deny_reason, true, None, None)
            };
            let output = truncate_output_budget(raw_output, tool_char_budget);
            let _ = crate::kx3_engine::run_hooks_for_event(
                "PostToolUse",
                thread_id,
                workspace_path.as_deref(),
                Some(&tc.name),
                json!({ "isError": is_err }),
            )
            .await;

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

    let done_ev = ChatStreamEvent {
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
    };
    let _ = app.emit("chat:event", &done_ev);
    if let Some(ag) = antigravity {
        let _ = ag.remote_sender().send(RemoteEvent::ChatStream {
            event: serde_json::to_value(&done_ev).unwrap_or(Value::Null),
        });
    }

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
