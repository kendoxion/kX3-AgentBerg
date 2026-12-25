pub mod oauth;

use crate::db::now_ms;
use crate::error::{AppError, AppResult};
use crate::extensions::{
    antigravity_config_dir, antigravity_root_dir, find_marketplace_preset, kx3_active_runtime_mcp_path,
    kx3_mcp_config_path, list_plugins, load_extensions_state, sanitize_slug, save_extensions_state,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, ChildStdout, Command as AsyncCommand};
use tokio::sync::Mutex;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct McpServerConfig {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub args: Vec<String>,
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub env: HashMap<String, String>,
    #[serde(default, alias = "serverUrl", skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub disabled: bool,
}

impl McpServerConfig {
    pub fn transport_kind(&self) -> &'static str {
        if self.url.as_deref().map(|u| !u.trim().is_empty()).unwrap_or(false) {
            "http"
        } else {
            "stdio"
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpToolInfo {
    pub server_name: String,
    pub name: String,
    pub description: String,
    pub input_schema: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpResourceInfo {
    pub server_name: String,
    pub uri: String,
    pub name: String,
    pub description: Option<String>,
    pub mime_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerState {
    pub name: String,
    pub source: String,    // "kx3" | "workspace" | "plugin:<id>" | "antigravity"
    pub transport: String, // "stdio" | "http"
    pub config: McpServerConfig,
    pub enabled: bool,
    pub removable: bool,
    pub status: String, // "disconnected" | "connecting" | "connected" | "error"
    pub server_version: Option<String>,
    pub tools: Vec<McpToolInfo>,
    pub resources: Vec<McpResourceInfo>,
    pub last_error: Option<String>,
    pub connected_at: Option<i64>,
    #[serde(default)]
    pub oauth_authenticated: bool,
    #[serde(default)]
    pub oauth_required: bool,
    #[serde(default)]
    pub auto_connect: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpConnectReport {
    pub ok: bool,
    pub server_name: String,
    pub transport: String,
    pub status: String,
    pub config_path: String,
    pub tools: Vec<McpToolInfo>,
    pub missing_env_hints: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone)]
pub struct ParsedMcpConnectRequest {
    pub server_name: String,
    pub config: McpServerConfig,
    pub missing_env_hints: Vec<String>,
    pub has_followup_task: bool,
}

enum LiveTransport {
    Stdio {
        child: Child,
        stdin: ChildStdin,
        stdout: BufReader<ChildStdout>,
    },
    Http {
        url: String,
        headers: HashMap<String, String>,
        session_id: Option<String>,
        client: reqwest::Client,
    },
}

struct LiveMcpSession {
    transport: LiveTransport,
    server_version: Option<String>,
    tools: Vec<McpToolInfo>,
    resources: Vec<McpResourceInfo>,
    connected_at: i64,
}

struct RuntimeStatus {
    status: String,
    server_version: Option<String>,
    tools: Vec<McpToolInfo>,
    resources: Vec<McpResourceInfo>,
    last_error: Option<String>,
    connected_at: Option<i64>,
}

pub struct McpManager {
    sessions: Mutex<HashMap<String, Arc<Mutex<LiveMcpSession>>>>,
    statuses: parking_lot::Mutex<HashMap<String, RuntimeStatus>>,
    next_id: AtomicU64,
}

impl Default for McpManager {
    fn default() -> Self {
        Self::new()
    }
}

impl McpManager {
    pub fn new() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            statuses: parking_lot::Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
        }
    }

    fn alloc_id(&self) -> u64 {
        self.next_id.fetch_add(1, Ordering::Relaxed)
    }

    /// Discovers all MCP servers from Workspace, KX3 local config, enabled Plugins, and Antigravity.
    pub fn discover_configured_servers(
        &self,
        workspace: Option<&str>,
    ) -> Vec<(String, String, bool, McpServerConfig)> {
        let state = load_extensions_state();
        let mut seen = HashSet::new();
        let mut out = Vec::new();

        // 1. KX3 local mcp_config.json (highest priority, user-editable & removable)
        append_mcp_file(
            &kx3_mcp_config_path(),
            "kx3",
            true,
            &mut seen,
            &mut out,
        );

        // 2. Workspace mcp_config.json (.kx3/mcp_config.json, .agents/mcp_config.json, .mcp.json)
        if let Some(ws) = workspace.filter(|s| !s.trim().is_empty()) {
            let ws_p = Path::new(ws);
            for rel in [".kx3/mcp_config.json", ".agents/mcp_config.json", ".mcp.json"] {
                append_mcp_file(&ws_p.join(rel), "workspace", false, &mut seen, &mut out);
            }
        }

        // 3. Enabled plugins' mcp_config.json
        for pl in list_plugins(workspace) {
            if !pl.enabled {
                continue;
            }
            let src = format!("plugin:{}", pl.id);
            append_mcp_file(
                &Path::new(&pl.path).join("mcp_config.json"),
                &src,
                false,
                &mut seen,
                &mut out,
            );
        }

        // 4. Antigravity global mcp_config.json (read-only when sync enabled)
        if state.sync_antigravity {
            if let Some(cfg) = antigravity_config_dir() {
                append_mcp_file(
                    &cfg.join("mcp_config.json"),
                    "antigravity",
                    false,
                    &mut seen,
                    &mut out,
                );
            }
            if let Some(agy) = antigravity_root_dir() {
                append_mcp_file(
                    &agy.join("mcp_config.json"),
                    "antigravity",
                    false,
                    &mut seen,
                    &mut out,
                );
            }
        }

        out
    }

    pub fn list_servers(&self, workspace: Option<&str>) -> Vec<McpServerState> {
        let ext_state = load_extensions_state();
        let configured = self.discover_configured_servers(workspace);
        let statuses = self.statuses.lock();

        let mut list: Vec<McpServerState> = configured
            .into_iter()
            .map(|(name, source, removable, config)| {
                let enabled = !config.disabled && !ext_state.disabled_mcp_servers.contains(&name);
                let auto_connect = ext_state.auto_connect_mcp_servers.contains(&name);
                let rt = statuses.get(&name);
                let is_http = config.transport_kind() == "http";
                let oauth_authenticated =
                    is_http && oauth::has_stored_token(&name, config.url.as_deref());
                let last_err = rt.and_then(|r| r.last_error.clone());
                let oauth_required = is_http
                    && last_err
                        .as_deref()
                        .map(|e| {
                            e.contains("HTTP 401")
                                || e.contains("HTTP 403")
                                || e.to_lowercase().contains("oauth")
                                || e.to_lowercase().contains("invalid_token")
                                || e.to_lowercase().contains("unauthorized")
                        })
                        .unwrap_or(false);
                McpServerState {
                    transport: config.transport_kind().to_string(),
                    name,
                    source,
                    config,
                    enabled,
                    removable,
                    status: rt
                        .map(|r| r.status.clone())
                        .unwrap_or_else(|| "disconnected".into()),
                    server_version: rt.and_then(|r| r.server_version.clone()),
                    tools: rt.map(|r| r.tools.clone()).unwrap_or_default(),
                    resources: rt.map(|r| r.resources.clone()).unwrap_or_default(),
                    last_error: last_err,
                    connected_at: rt.and_then(|r| r.connected_at),
                    oauth_authenticated,
                    oauth_required,
                    auto_connect,
                }
            })
            .collect();

        list.sort_by(|a, b| {
            let rank = |s: &str| match s {
                "connected" => 0,
                "connecting" => 1,
                "error" => 2,
                _ => 3,
            };
            rank(&a.status)
                .cmp(&rank(&b.status))
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        list
    }

    pub fn list_connected_tools(&self) -> Vec<McpToolInfo> {
        let statuses = self.statuses.lock();
        let mut all = Vec::new();
        for rt in statuses.values() {
            if rt.status == "connected" {
                all.extend(rt.tools.clone());
            }
        }
        all
    }

    /// Writes a merged runtime `active_mcp_runtime.json` (used to pass active MCP servers into Claude CLI `--mcp-config`).
    pub fn export_active_runtime_config(&self, workspace: Option<&str>) -> Option<PathBuf> {
        let servers = self.list_servers(workspace);
        let mut map = serde_json::Map::new();
        for s in servers {
            if !s.enabled {
                continue;
            }
            // Export Connected / Auto-Connect / KX3 / Workspace servers with OAuth Bearer tokens included
            if s.source == "kx3" || s.source == "workspace" || s.status == "connected" || s.auto_connect {
                let entry = if s.transport == "http" {
                    let mut headers = s.config.headers.clone();
                    let has_auth = headers.keys().any(|k| k.eq_ignore_ascii_case("authorization"));
                    if !has_auth {
                        if let Some(tok) = oauth::get_stored_access_token_sync(&s.name, s.config.url.as_deref()) {
                            headers.insert("Authorization".into(), format!("Bearer {tok}"));
                        }
                    }
                    let mut obj = json!({
                        "type": "http",
                        "url": s.config.url.clone().unwrap_or_default()
                    });
                    if !headers.is_empty() {
                        obj["headers"] = json!(headers);
                    }
                    obj
                } else {
                    let mut obj = json!({
                        "command": s.config.command.clone().unwrap_or_default(),
                        "args": s.config.args
                    });
                    if !s.config.env.is_empty() {
                        obj["env"] = json!(s.config.env);
                    }
                    obj
                };
                map.insert(s.name, entry);
            }
        }
        if map.is_empty() {
            return None;
        }
        let path = kx3_active_runtime_mcp_path();
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let payload = json!({ "mcpServers": map });
        std::fs::write(&path, serde_json::to_string_pretty(&payload).ok()?).ok()?;
        Some(path)
    }

    /// Upserts an MCP server entry inside KX3 Code's `mcp_config.json`.
    pub fn upsert_server_config(&self, name: &str, cfg: &McpServerConfig) -> AppResult<PathBuf> {
        let clean_name = sanitize_slug(name);
        if clean_name.is_empty() {
            return Err(AppError::msg("Invalid MCP server name."));
        }
        let path = kx3_mcp_config_path();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut root: Value = std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| json!({ "mcpServers": {} }));
        if !root.get("mcpServers").map(|v| v.is_object()).unwrap_or(false) {
            root["mcpServers"] = json!({});
        }

        let mut val = serde_json::Map::new();
        if let Some(ref url) = cfg.url.as_deref().filter(|s| !s.trim().is_empty()) {
            val.insert("url".into(), json!(url.trim()));
            if !cfg.headers.is_empty() {
                val.insert("headers".into(), json!(cfg.headers));
            }
        } else if let Some(ref cmd) = cfg.command.as_deref().filter(|s| !s.trim().is_empty()) {
            val.insert("command".into(), json!(cmd.trim()));
            if !cfg.args.is_empty() {
                val.insert("args".into(), json!(cfg.args));
            }
            if !cfg.env.is_empty() {
                val.insert("env".into(), json!(cfg.env));
            }
        } else {
            return Err(AppError::msg(
                "MCP server config requires either `command` (stdio) or `url` (Streamable HTTP).",
            ));
        }
        if cfg.disabled {
            val.insert("disabled".into(), json!(true));
        }

        if let Some(map) = root.get_mut("mcpServers").and_then(|v| v.as_object_mut()) {
            map.insert(clean_name.clone(), Value::Object(val));
        }
        std::fs::write(&path, serde_json::to_string_pretty(&root)?)?;

        let mut ext_state = load_extensions_state();
        if cfg.disabled {
            ext_state.disabled_mcp_servers.insert(clean_name);
        } else {
            ext_state.disabled_mcp_servers.remove(&clean_name);
        }
        let _ = save_extensions_state(&ext_state);
        Ok(path)
    }

    pub async fn remove_server(&self, name: &str) -> AppResult<()> {
        self.disconnect_server(name).await;
        let path = kx3_mcp_config_path();
        if let Ok(raw) = std::fs::read_to_string(&path) {
            if let Ok(mut root) = serde_json::from_str::<Value>(&raw) {
                if let Some(map) = root.get_mut("mcpServers").and_then(|v| v.as_object_mut()) {
                    if map.remove(name).is_some() {
                        std::fs::write(&path, serde_json::to_string_pretty(&root)?)?;
                        return Ok(());
                    }
                }
            }
        }
        // If not in KX3 config (e.g. Antigravity synced), disable it in KX3 state
        let mut ext = load_extensions_state();
        ext.disabled_mcp_servers.insert(name.to_string());
        save_extensions_state(&ext)?;
        Ok(())
    }

    pub async fn toggle_server(&self, name: &str, enabled: bool) -> AppResult<()> {
        let mut ext = load_extensions_state();
        if enabled {
            ext.disabled_mcp_servers.remove(name);
        } else {
            ext.disabled_mcp_servers.insert(name.to_string());
            ext.auto_connect_mcp_servers.remove(name);
        }
        save_extensions_state(&ext)?;
        if !enabled {
            self.disconnect_server_internal(name).await;
        }
        Ok(())
    }

    pub fn set_server_auto_connect(&self, name: &str, enabled: bool) -> AppResult<()> {
        let mut ext = load_extensions_state();
        if enabled {
            ext.disabled_mcp_servers.remove(name);
            ext.auto_connect_mcp_servers.insert(name.to_string());
        } else {
            ext.auto_connect_mcp_servers.remove(name);
        }
        save_extensions_state(&ext)
    }

    pub fn set_auto_connect_on_prompt(&self, enabled: bool) -> AppResult<crate::extensions::ExtensionsStateFile> {
        let mut ext = load_extensions_state();
        ext.auto_connect_on_prompt = enabled;
        save_extensions_state(&ext)?;
        Ok(ext)
    }

    pub fn read_raw_config_json(&self) -> String {
        let path = kx3_mcp_config_path();
        if let Ok(raw) = std::fs::read_to_string(&path) {
            return raw;
        }
        serde_json::to_string_pretty(&json!({ "mcpServers": {} })).unwrap_or_else(|_| "{}".into())
    }

    pub fn save_raw_config_json(&self, raw: &str) -> AppResult<()> {
        let parsed: Value = serde_json::from_str(raw)
            .map_err(|e| AppError::msg(format!("Invalid JSON in mcp_config.json: {e}")))?;
        if !parsed.get("mcpServers").map(|v| v.is_object()).unwrap_or(false) {
            return Err(AppError::msg(
                "mcp_config.json must contain a top-level \"mcpServers\": { ... } object.",
            ));
        }
        let path = kx3_mcp_config_path();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&path, serde_json::to_string_pretty(&parsed)?)?;
        Ok(())
    }

    /// Connects live to an MCP server (stdio or Streamable HTTP), runs `initialize` + `tools/list` + `resources/list`.
    pub async fn connect_server(
        &self,
        name: &str,
        workspace: Option<&str>,
    ) -> AppResult<McpServerState> {
        let servers = self.discover_configured_servers(workspace);
        let (_, _, _, cfg) = servers
            .into_iter()
            .find(|(n, _, _, _)| n == name)
            .ok_or_else(|| AppError::msg(format!("MCP server '{name}' is not configured.")))?;

        self.disconnect_server_internal(name).await;
        self.statuses.lock().insert(
            name.to_string(),
            RuntimeStatus {
                status: "connecting".into(),
                server_version: None,
                tools: vec![],
                resources: vec![],
                last_error: None,
                connected_at: None,
            },
        );

        let connect_res = self.establish_session(name, &cfg, workspace).await;
        match connect_res {
            Ok(session) => {
                let rt = RuntimeStatus {
                    status: "connected".into(),
                    server_version: session.server_version.clone(),
                    tools: session.tools.clone(),
                    resources: session.resources.clone(),
                    last_error: None,
                    connected_at: Some(session.connected_at),
                };
                self.statuses.lock().insert(name.to_string(), rt);
                self.sessions
                    .lock()
                    .await
                    .insert(name.to_string(), Arc::new(Mutex::new(session)));

                // Persist user's manual/live connection so it automatically reconnects on next launch & prompt!
                let mut ext = load_extensions_state();
                ext.disabled_mcp_servers.remove(name);
                ext.auto_connect_mcp_servers.insert(name.to_string());
                let _ = save_extensions_state(&ext);

                self.list_servers(workspace)
                    .into_iter()
                    .find(|s| s.name == name)
                    .ok_or_else(|| AppError::msg("Connected server vanished from config"))
            }
            Err(err) => {
                let err_str = err.to_string();
                self.statuses.lock().insert(
                    name.to_string(),
                    RuntimeStatus {
                        status: "error".into(),
                        server_version: None,
                        tools: vec![],
                        resources: vec![],
                        last_error: Some(err_str.clone()),
                        connected_at: None,
                    },
                );
                Err(AppError::msg(err_str))
            }
        }
    }

    /// Launches interactive OAuth 2.1 + PKCE sign-in for an HTTP MCP server and immediately connects it.
    pub async fn oauth_signin_server(
        &self,
        name: &str,
        workspace: Option<&str>,
    ) -> AppResult<McpServerState> {
        let servers = self.discover_configured_servers(workspace);
        let (_, _, _, cfg) = servers
            .into_iter()
            .find(|(n, _, _, _)| n == name)
            .ok_or_else(|| AppError::msg(format!("MCP server '{name}' is not configured.")))?;
        let url = cfg
            .url
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| AppError::msg(format!("MCP server '{name}' is not an HTTP OAuth server.")))?;

        oauth::run_oauth_signin(name, url.trim()).await?;
        self.connect_server(name, workspace).await
    }

    pub async fn oauth_signout_server(
        &self,
        name: &str,
        workspace: Option<&str>,
    ) -> AppResult<()> {
        let url = self
            .discover_configured_servers(workspace)
            .into_iter()
            .find(|(n, _, _, _)| n == name)
            .and_then(|(_, _, _, cfg)| cfg.url);
        self.disconnect_server(name).await;
        oauth::clear_token(name, url.as_deref())
    }

    /// Saves a manual Bearer token or custom auth header for an HTTP MCP server and connects.
    pub async fn set_http_auth_header(
        &self,
        name: &str,
        header_name: &str,
        header_value: &str,
        workspace: Option<&str>,
    ) -> AppResult<McpServerState> {
        let servers = self.discover_configured_servers(workspace);
        let (_, _, _, mut cfg) = servers
            .into_iter()
            .find(|(n, _, _, _)| n == name)
            .ok_or_else(|| AppError::msg(format!("MCP server '{name}' is not configured.")))?;
        let hkey = if header_name.trim().is_empty() {
            "Authorization".to_string()
        } else {
            header_name.trim().to_string()
        };
        let mut hval = header_value.trim().to_string();
        if hkey.eq_ignore_ascii_case("authorization")
            && !hval.to_lowercase().starts_with("bearer ")
            && !hval.to_lowercase().starts_with("basic ")
        {
            hval = format!("Bearer {hval}");
        }
        cfg.headers.insert(hkey, hval);
        self.upsert_server_config(name, &cfg)?;
        self.connect_server(name, workspace).await
    }

    /// Internal teardown without clearing persisted `auto_connect_mcp_servers`.
    async fn disconnect_server_internal(&self, name: &str) {
        let removed = self.sessions.lock().await.remove(name);
        if let Some(arc) = removed {
            let mut guard = arc.lock().await;
            if let LiveTransport::Stdio { ref mut child, .. } = guard.transport {
                let _ = child.kill().await;
            }
        }
        self.statuses.lock().remove(name);
    }

    /// Manual user disconnect: stops the live session AND persists disconnected state so it won't auto-reconnect.
    pub async fn disconnect_server(&self, name: &str) {
        self.disconnect_server_internal(name).await;
        let mut ext = load_extensions_state();
        if ext.auto_connect_mcp_servers.remove(name) {
            let _ = save_extensions_state(&ext);
        }
    }

    pub async fn ensure_mcp_ready_for_prompt(
        &self,
        prompt: &str,
        workspace: Option<&str>,
    ) -> Vec<String> {
        self.ensure_mcp_ready_for_prompt_with_project(prompt, workspace, &[])
            .await
    }

    /// Automatically reconnects all saved `auto_connect_mcp_servers`, any MCP servers pinned to the
    /// active project (`project_auto_mcp`), plus any already-configured enabled MCP servers mentioned in `prompt`.
    /// Never overwrites `mcp_config.json` and never hijacks the user's prompt!
    pub async fn ensure_mcp_ready_for_prompt_with_project(
        &self,
        prompt: &str,
        workspace: Option<&str>,
        project_auto_mcp: &[String],
    ) -> Vec<String> {
        let ext = load_extensions_state();
        let servers = self.list_servers(workspace);
        let prompt_low = prompt.to_lowercase();
        let proj_set: HashSet<String> = project_auto_mcp.iter().map(|s| s.to_lowercase()).collect();

        let mut to_connect: Vec<String> = Vec::new();
        for s in servers {
            if !s.enabled || s.status == "connected" || s.status == "connecting" {
                continue;
            }
            let is_saved_auto =
                ext.auto_connect_mcp_servers.contains(&s.name) || proj_set.contains(&s.name.to_lowercase());
            let mentioned = ext.auto_connect_on_prompt
                && !prompt_low.is_empty()
                && prompt_mentions_server(&prompt_low, &s.name);

            if !is_saved_auto && !mentioned {
                continue;
            }
            // Skip unauthenticated HTTP servers on heuristic prompt mention so we don't spam 401 errors
            if mentioned && !is_saved_auto && s.transport == "http" {
                let has_explicit_hdr = !s.config.headers.is_empty();
                let is_open_public = s
                    .config
                    .url
                    .as_deref()
                    .map(|u| u.contains("context7"))
                    .unwrap_or(false);
                if !s.oauth_authenticated && !has_explicit_hdr && !is_open_public {
                    continue;
                }
            }
            to_connect.push(s.name);
        }

        let mut connected_now = Vec::new();
        for name in to_connect {
            let res = tokio::time::timeout(
                Duration::from_secs(12),
                self.connect_server(&name, workspace),
            )
            .await;
            if let Ok(Ok(_)) = res {
                connected_now.push(name);
            }
        }
        connected_now
    }

    /// Reconnects all previously connected (`auto_connect_mcp_servers`) MCP servers on startup.
    pub async fn reconnect_saved_servers(&self, workspace: Option<&str>) -> Vec<String> {
        self.ensure_mcp_ready_for_prompt("", workspace).await
    }

    pub async fn disconnect_all(&self) {
        let mut map = self.sessions.lock().await;
        for (_, arc) in map.drain() {
            let mut guard = arc.lock().await;
            if let LiveTransport::Stdio { ref mut child, .. } = guard.transport {
                let _ = child.kill().await;
            }
        }
        self.statuses.lock().clear();
    }

    /// Invokes a live tool on an MCP server, auto-connecting first if configured & enabled.
    pub async fn call_tool(
        &self,
        server_name: &str,
        tool_name: &str,
        arguments: Value,
        workspace: Option<&str>,
    ) -> AppResult<String> {
        let session_arc = {
            let existing = self.sessions.lock().await.get(server_name).cloned();
            if let Some(arc) = existing {
                arc
            } else {
                self.connect_server(server_name, workspace).await?;
                self.sessions
                    .lock()
                    .await
                    .get(server_name)
                    .cloned()
                    .ok_or_else(|| AppError::msg(format!("MCP server '{server_name}' is not connected.")))?
            }
        };

        let req_id = self.alloc_id();
        let req = json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "method": "tools/call",
            "params": {
                "name": tool_name,
                "arguments": if arguments.is_object() { arguments } else { json!({}) }
            }
        });

        let mut session = session_arc.lock().await;
        let resp = send_jsonrpc(&mut session.transport, &req, Duration::from_secs(45)).await?;
        if let Some(err) = resp.get("error") {
            let msg = err
                .get("message")
                .and_then(|v| v.as_str())
                .unwrap_or("MCP tool error");
            return Err(AppError::msg(format!("MCP {server_name}/{tool_name} error: {msg}")));
        }

        let result = resp.get("result").cloned().unwrap_or(Value::Null);
        let is_err = result.get("isError").and_then(|v| v.as_bool()).unwrap_or(false);
        let text = format_mcp_tool_result(&result);
        if is_err {
            Err(AppError::msg(text))
        } else {
            Ok(text)
        }
    }

    async fn establish_session(
        &self,
        server_name: &str,
        cfg: &McpServerConfig,
        workspace: Option<&str>,
    ) -> AppResult<LiveMcpSession> {
        let mut transport = if let Some(url) = cfg.url.as_deref().filter(|s| !s.trim().is_empty()) {
            let client = reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(15))
                .timeout(Duration::from_secs(60))
                .build()?;
            let mut merged_headers = cfg.headers.clone();
            let has_explicit_auth = merged_headers
                .keys()
                .any(|k| k.eq_ignore_ascii_case("authorization"));
            if !has_explicit_auth {
                if let Some(tok) = oauth::get_valid_access_token(server_name, url.trim()).await {
                    merged_headers.insert("Authorization".to_string(), format!("Bearer {tok}"));
                }
            }
            LiveTransport::Http {
                url: url.trim().to_string(),
                headers: merged_headers,
                session_id: None,
                client,
            }
        } else {
            let cmd_bin = cfg
                .command
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| AppError::msg("Missing MCP stdio command."))?;

            let mut cmd = build_stdio_command(cmd_bin, &cfg.args);
            // Inject vault secrets first so explicit per-server env overrides cleanly
            for (k, v) in crate::extras_store::load_secrets_map() {
                cmd.env(k, v);
            }
            for (k, v) in &cfg.env {
                if !k.trim().is_empty() {
                    cmd.env(k.trim(), v);
                }
            }
            if let Some(ws) = workspace.filter(|w| Path::new(w).is_dir()) {
                cmd.current_dir(ws);
            }
            cmd.stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null());
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);

            let mut child = cmd
                .spawn()
                .map_err(|e| AppError::msg(format!("Failed to spawn MCP server `{cmd_bin}`: {e}")))?;
            let stdin = child
                .stdin
                .take()
                .ok_or_else(|| AppError::msg("Failed to attach MCP stdin"))?;
            let stdout = child
                .stdout
                .take()
                .ok_or_else(|| AppError::msg("Failed to attach MCP stdout"))?;

            LiveTransport::Stdio {
                child,
                stdin,
                stdout: BufReader::new(stdout),
            }
        };

        // 1. initialize
        let init_req = json!({
            "jsonrpc": "2.0",
            "id": self.alloc_id(),
            "method": "initialize",
            "params": {
                "protocolVersion": "2024-11-05",
                "capabilities": {
                    "roots": { "listChanged": false }
                },
                "clientInfo": {
                    "name": "KX3 Code",
                    "version": "10.6.0"
                }
            }
        });
        let init_resp = send_jsonrpc(&mut transport, &init_req, Duration::from_secs(30)).await?;
        if let Some(err) = init_resp.get("error") {
            return Err(AppError::msg(format!(
                "MCP initialize failed: {}",
                err.get("message").and_then(|v| v.as_str()).unwrap_or("unknown error")
            )));
        }

        let server_version = init_resp
            .pointer("/result/serverInfo")
            .map(|si| {
                let n = si.get("name").and_then(|v| v.as_str()).unwrap_or(server_name);
                let v = si.get("version").and_then(|v| v.as_str()).unwrap_or("");
                if v.is_empty() { n.to_string() } else { format!("{n} v{v}") }
            });

        // 2. notifications/initialized
        let notif = json!({
            "jsonrpc": "2.0",
            "method": "notifications/initialized"
        });
        let _ = send_jsonrpc_notification(&mut transport, &notif).await;

        // 3. tools/list
        let tools_req = json!({
            "jsonrpc": "2.0",
            "id": self.alloc_id(),
            "method": "tools/list",
            "params": {}
        });
        let mut tools = Vec::new();
        if let Ok(tools_resp) = send_jsonrpc(&mut transport, &tools_req, Duration::from_secs(20)).await {
            if let Some(arr) = tools_resp.pointer("/result/tools").and_then(|v| v.as_array()) {
                for t in arr {
                    if let Some(tname) = t.get("name").and_then(|v| v.as_str()) {
                        tools.push(McpToolInfo {
                            server_name: server_name.to_string(),
                            name: tname.to_string(),
                            description: t
                                .get("description")
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .to_string(),
                            input_schema: t
                                .get("inputSchema")
                                .cloned()
                                .unwrap_or_else(|| json!({ "type": "object", "properties": {} })),
                        });
                    }
                }
            }
        }

        // 4. resources/list (best-effort)
        let res_req = json!({
            "jsonrpc": "2.0",
            "id": self.alloc_id(),
            "method": "resources/list",
            "params": {}
        });
        let mut resources = Vec::new();
        if let Ok(res_resp) = send_jsonrpc(&mut transport, &res_req, Duration::from_secs(10)).await {
            if let Some(arr) = res_resp.pointer("/result/resources").and_then(|v| v.as_array()) {
                for r in arr {
                    if let (Some(uri), Some(rname)) = (
                        r.get("uri").and_then(|v| v.as_str()),
                        r.get("name").and_then(|v| v.as_str()),
                    ) {
                        resources.push(McpResourceInfo {
                            server_name: server_name.to_string(),
                            uri: uri.to_string(),
                            name: rname.to_string(),
                            description: r.get("description").and_then(|v| v.as_str()).map(String::from),
                            mime_type: r.get("mimeType").and_then(|v| v.as_str()).map(String::from),
                        });
                    }
                }
            }
        }

        Ok(LiveMcpSession {
            transport,
            server_version,
            tools,
            resources,
            connected_at: now_ms(),
        })
    }

    /// Autonomous MCP connector: parses a preset name, URL, npx/uvx command, npm package, or JSON snippet.
    /// If `spec` refers to an already-configured server (e.g. from an enabled plugin like `blender`),
    /// connects that existing server directly without overwriting its working config!
    pub async fn auto_connect_from_spec(
        &self,
        spec: &str,
        explicit_name: Option<&str>,
        explicit_env: Option<HashMap<String, String>>,
        workspace: Option<&str>,
    ) -> AppResult<McpConnectReport> {
        let trimmed = spec.trim();
        let is_plain_name = !trimmed.contains("://")
            && !trimmed.contains('{')
            && !trimmed.contains(' ');
        if is_plain_name && explicit_env.as_ref().map(|m| m.is_empty()).unwrap_or(true) {
            let slug = sanitize_slug(explicit_name.unwrap_or(trimmed));
            if let Some((existing_name, _, _, existing_cfg)) = self
                .discover_configured_servers(workspace)
                .into_iter()
                .find(|(n, _, _, _)| sanitize_slug(n) == slug || n.eq_ignore_ascii_case(trimmed))
            {
                let transport = existing_cfg.transport_kind().to_string();
                let cfg_path = kx3_mcp_config_path().to_string_lossy().to_string();
                return match self.connect_server(&existing_name, workspace).await {
                    Ok(state) => Ok(McpConnectReport {
                        ok: true,
                        server_name: state.name.clone(),
                        transport,
                        status: state.status,
                        config_path: cfg_path,
                        tools: state.tools.clone(),
                        missing_env_hints: vec![],
                        message: format!(
                            "Connected existing MCP server '{}' and discovered {} tool(s).",
                            state.name,
                            state.tools.len()
                        ),
                    }),
                    Err(err) => Ok(McpConnectReport {
                        ok: false,
                        server_name: existing_name.clone(),
                        transport,
                        status: "error".into(),
                        config_path: cfg_path,
                        tools: vec![],
                        missing_env_hints: vec![],
                        message: format!(
                            "Existing MCP server '{}' failed handshake: {}",
                            existing_name, err
                        ),
                    }),
                };
            }
        }

        let mut parsed = parse_mcp_spec(spec, explicit_name, workspace)
            .ok_or_else(|| AppError::msg(format!(
                "Could not determine MCP server configuration from '{spec}'. Specify a preset name (e.g. context7, filesystem, memory, playwright, github, figma), an https://.../mcp URL, an npx/uvx command, or a JSON config."
            )))?;

        if let Some(env_map) = explicit_env {
            for (k, v) in env_map {
                parsed.config.env.insert(k, v);
            }
        }

        let cfg_path = self.upsert_server_config(&parsed.server_name, &parsed.config)?;
        let transport = parsed.config.transport_kind().to_string();

        match self.connect_server(&parsed.server_name, workspace).await {
            Ok(state) => {
                let tool_count = state.tools.len();
                Ok(McpConnectReport {
                    ok: true,
                    server_name: state.name,
                    transport,
                    status: state.status,
                    config_path: cfg_path.to_string_lossy().to_string(),
                    tools: state.tools,
                    missing_env_hints: parsed.missing_env_hints,
                    message: format!(
                        "Connected MCP server '{}' and discovered {} tool(s).",
                        parsed.server_name, tool_count
                    ),
                })
            }
            Err(err) => Ok(McpConnectReport {
                ok: false,
                server_name: parsed.server_name.clone(),
                transport,
                status: "error".into(),
                config_path: cfg_path.to_string_lossy().to_string(),
                tools: vec![],
                missing_env_hints: parsed.missing_env_hints.clone(),
                message: format!(
                    "Saved '{}' to mcp_config.json, but live handshake returned: {}",
                    parsed.server_name, err
                ),
            }),
        }
    }
}

fn build_stdio_command(cmd_bin: &str, args: &[String]) -> AsyncCommand {
    let lower = cmd_bin.to_lowercase();
    let needs_cmd_shell = cfg!(windows)
        && (lower == "npx"
            || lower == "npm"
            || lower == "pnpm"
            || lower == "yarn"
            || lower == "uvx"
            || lower.ends_with(".cmd")
            || lower.ends_with(".bat"));

    if needs_cmd_shell {
        let mut c = AsyncCommand::new("cmd.exe");
        c.arg("/C").arg(cmd_bin);
        c.args(args);
        c
    } else {
        let mut c = AsyncCommand::new(cmd_bin);
        c.args(args);
        c
    }
}

async fn send_jsonrpc_notification(transport: &mut LiveTransport, payload: &Value) -> AppResult<()> {
    match transport {
        LiveTransport::Stdio { stdin, .. } => {
            let mut line = serde_json::to_string(payload)?;
            line.push('\n');
            stdin.write_all(line.as_bytes()).await?;
            stdin.flush().await?;
            Ok(())
        }
        LiveTransport::Http {
            url,
            headers,
            session_id,
            client,
        } => {
            let mut req = client
                .post(url.as_str())
                .header("Content-Type", "application/json")
                .header("Accept", "application/json, text/event-stream");
            if let Some(sid) = session_id.as_deref() {
                req = req.header("Mcp-Session-Id", sid);
            }
            for (k, v) in headers.iter() {
                req = req.header(k.as_str(), v.as_str());
            }
            let _ = req.json(payload).send().await;
            Ok(())
        }
    }
}

async fn send_jsonrpc(
    transport: &mut LiveTransport,
    payload: &Value,
    timeout: Duration,
) -> AppResult<Value> {
    let target_id = payload.get("id").cloned();

    match transport {
        LiveTransport::Stdio { stdin, stdout, .. } => {
            let mut line = serde_json::to_string(payload)?;
            line.push('\n');
            stdin.write_all(line.as_bytes()).await?;
            stdin.flush().await?;

            tokio::time::timeout(timeout, async {
                loop {
                    let mut buf = String::new();
                    let n = stdout.read_line(&mut buf).await?;
                    if n == 0 {
                        return Err(AppError::msg(
                            "MCP stdio process closed stdout before answering.",
                        ));
                    }
                    let trimmed = buf.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    // Support optional LSP-style Content-Length framing as well as NDJSON
                    if let Some(len_str) = trimmed
                        .strip_prefix("Content-Length:")
                        .or_else(|| trimmed.strip_prefix("content-length:"))
                    {
                        if let Ok(content_len) = len_str.trim().parse::<usize>() {
                            // Consume headers until blank line
                            loop {
                                let mut hdr = String::new();
                                let hn = stdout.read_line(&mut hdr).await?;
                                if hn == 0 || hdr.trim().is_empty() {
                                    break;
                                }
                            }
                            let mut body = vec![0u8; content_len];
                            stdout.read_exact(&mut body).await?;
                            if let Ok(val) = serde_json::from_slice::<Value>(&body) {
                                if target_id.is_none() || val.get("id") == target_id.as_ref() {
                                    return Ok(val);
                                }
                            }
                            continue;
                        }
                    }

                    if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                        // Skip server notifications that have no matching id
                        if target_id.is_none() || val.get("id") == target_id.as_ref() {
                            return Ok(val);
                        }
                    }
                }
            })
            .await
            .map_err(|_| AppError::msg("MCP stdio request timed out."))?
        }
        LiveTransport::Http {
            url,
            headers,
            session_id,
            client,
        } => {
            let mut req = client
                .post(url.as_str())
                .header("Content-Type", "application/json")
                .header("Accept", "application/json, text/event-stream");
            if let Some(sid) = session_id.as_deref() {
                req = req.header("Mcp-Session-Id", sid);
            }
            for (k, v) in headers.iter() {
                req = req.header(k.as_str(), v.as_str());
            }

            let resp = tokio::time::timeout(timeout, req.json(payload).send())
                .await
                .map_err(|_| AppError::msg("MCP HTTP request timed out."))?
                .map_err(|e| AppError::msg(format!("MCP HTTP transport error: {e}")))?;

            if let Some(sid) = resp
                .headers()
                .get("mcp-session-id")
                .and_then(|v| v.to_str().ok())
            {
                *session_id = Some(sid.to_string());
            }

            let status = resp.status();
            let content_type = resp
                .headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_lowercase();
            let text = resp.text().await.unwrap_or_default();

            if !status.is_success() {
                return Err(AppError::msg(format!(
                    "MCP HTTP {}: {}",
                    status.as_u16(),
                    text.chars().take(280).collect::<String>()
                )));
            }

            if content_type.contains("text/event-stream") || text.trim_start().starts_with("event:") || text.trim_start().starts_with("data:") {
                let mut last_json: Option<Value> = None;
                for line in text.lines() {
                    if let Some(data) = line.trim().strip_prefix("data:") {
                        let d = data.trim();
                        if d.is_empty() || d == "[DONE]" {
                            continue;
                        }
                        if let Ok(val) = serde_json::from_str::<Value>(d) {
                            if target_id.is_none() || val.get("id") == target_id.as_ref() {
                                return Ok(val);
                            }
                            last_json = Some(val);
                        }
                    }
                }
                if let Some(v) = last_json {
                    return Ok(v);
                }
                return Err(AppError::msg("MCP SSE stream returned no JSON-RPC payload."));
            }

            serde_json::from_str::<Value>(&text).map_err(|e| {
                AppError::msg(format!(
                    "MCP HTTP returned non-JSON ({e}): {}",
                    text.chars().take(200).collect::<String>()
                ))
            })
        }
    }
}

fn format_mcp_tool_result(result: &Value) -> String {
    if let Some(arr) = result.get("content").and_then(|v| v.as_array()) {
        let mut parts = Vec::new();
        for block in arr {
            if let Some(t) = block.get("text").and_then(|v| v.as_str()) {
                parts.push(t.to_string());
            } else if let Some(uri) = block.pointer("/resource/uri").and_then(|v| v.as_str()) {
                let body = block
                    .pointer("/resource/text")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                parts.push(format!("[Resource: {uri}]\n{body}"));
            } else {
                parts.push(block.to_string());
            }
        }
        if !parts.is_empty() {
            return parts.join("\n\n");
        }
    }
    serde_json::to_string_pretty(result).unwrap_or_else(|_| result.to_string())
}

fn append_mcp_file(
    path: &Path,
    source: &str,
    removable: bool,
    seen: &mut HashSet<String>,
    out: &mut Vec<(String, String, bool, McpServerConfig)>,
) {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return;
    };
    let Ok(val) = serde_json::from_str::<Value>(&raw) else {
        return;
    };
    let Some(map) = val.get("mcpServers").and_then(|v| v.as_object()) else {
        return;
    };
    for (name, cfg_val) in map {
        if !seen.insert(name.clone()) {
            continue;
        }
        if let Ok(cfg) = serde_json::from_value::<McpServerConfig>(cfg_val.clone()) {
            out.push((name.clone(), source.to_string(), removable, cfg));
        }
    }
}

/// Parses a spec string (preset name, URL, `npx`/`uvx` command, `@scope/pkg`, or JSON) into a concrete MCP server config.
pub fn parse_mcp_spec(
    raw_spec: &str,
    explicit_name: Option<&str>,
    workspace: Option<&str>,
) -> Option<ParsedMcpConnectRequest> {
    let trimmed = raw_spec.trim();
    if trimmed.is_empty() {
        return None;
    }

    // 1. Embedded JSON block (`{ "mcpServers": ... }` or `{ "command": ... }` or `{ "url": ... }`)
    if let Some(start) = trimmed.find('{') {
        if let Some(end) = trimmed.rfind('}') {
            if end > start {
                let json_slice = &trimmed[start..=end];
                if let Ok(val) = serde_json::from_str::<Value>(json_slice) {
                    if let Some(map) = val.get("mcpServers").and_then(|v| v.as_object()) {
                        if let Some((k, v)) = map.iter().next() {
                            if let Ok(cfg) = serde_json::from_value::<McpServerConfig>(v.clone()) {
                                let sname = explicit_name
                                    .map(sanitize_slug)
                                    .filter(|s| !s.is_empty())
                                    .unwrap_or_else(|| sanitize_slug(k));
                                return Some(ParsedMcpConnectRequest {
                                    server_name: sname,
                                    config: cfg,
                                    missing_env_hints: vec![],
                                    has_followup_task: false,
                                });
                            }
                        }
                    } else if let Ok(cfg) = serde_json::from_value::<McpServerConfig>(val) {
                        if cfg.command.is_some() || cfg.url.is_some() {
                            let sname = explicit_name
                                .map(sanitize_slug)
                                .filter(|s| !s.is_empty())
                                .unwrap_or_else(|| "custom-mcp".into());
                            return Some(ParsedMcpConnectRequest {
                                server_name: sname,
                                config: cfg,
                                missing_env_hints: vec![],
                                has_followup_task: false,
                            });
                        }
                    }
                }
            }
        }
    }

    // 2. Direct Streamable HTTP URL anywhere in spec
    for tok in trimmed.split_whitespace() {
        let clean = tok.trim_matches(|c: char| matches!(c, '`' | '"' | '\'' | ',' | ';' | ')' | '('));
        if clean.starts_with("https://") || clean.starts_with("http://") {
            let derived = derive_name_from_url(clean);
            let sname = explicit_name
                .map(sanitize_slug)
                .filter(|s| !s.is_empty())
                .unwrap_or(derived);
            return Some(ParsedMcpConnectRequest {
                server_name: sname,
                config: McpServerConfig {
                    url: Some(clean.to_string()),
                    ..Default::default()
                },
                missing_env_hints: vec![],
                has_followup_task: false,
            });
        }
    }

    // 3. Explicit CLI runner command (`npx ...`, `uvx ...`, `node ...`, `python ...`, `bunx ...`)
    let tokens: Vec<String> = shell_split(trimmed);
    if let Some(cmd_idx) = tokens.iter().position(|t| {
        matches!(
            t.to_lowercase().as_str(),
            "npx" | "uvx" | "node" | "python" | "python3" | "bunx" | "deno"
        )
    }) {
        let command = tokens[cmd_idx].clone();
        let args: Vec<String> = tokens[cmd_idx + 1..].to_vec();
        if !args.is_empty() {
            let derived = derive_name_from_args(&args);
            let sname = explicit_name
                .map(sanitize_slug)
                .filter(|s| !s.is_empty())
                .unwrap_or(derived);
            return Some(ParsedMcpConnectRequest {
                server_name: sname,
                config: McpServerConfig {
                    command: Some(command),
                    args,
                    ..Default::default()
                },
                missing_env_hints: vec![],
                has_followup_task: false,
            });
        }
    }

    // 4. Scoped npm package name (`@upstash/context7-mcp`, `@modelcontextprotocol/server-...`)
    for tok in &tokens {
        let clean = tok.trim_matches(|c: char| matches!(c, '`' | '"' | '\'' | ','));
        if clean.starts_with('@') && clean.contains('/') && clean.len() > 4 {
            let derived = derive_name_from_args(&[clean.to_string()]);
            let sname = explicit_name
                .map(sanitize_slug)
                .filter(|s| !s.is_empty())
                .unwrap_or(derived);
            return Some(ParsedMcpConnectRequest {
                server_name: sname,
                config: McpServerConfig {
                    command: Some("npx".into()),
                    args: vec!["-y".into(), clean.to_string()],
                    ..Default::default()
                },
                missing_env_hints: vec![],
                has_followup_task: false,
            });
        }
    }

    // 5. Known Marketplace Preset lookup (EN & RU aliases)
    if let Some(preset) = find_marketplace_preset(trimmed, workspace) {
        if let Some(transport) = preset.transport {
            let cfg = if transport == "http" {
                McpServerConfig {
                    url: preset.url,
                    ..Default::default()
                }
            } else {
                let mut args = preset.args;
                if preset.needs_workspace_arg {
                    if let Some(ws) = workspace.filter(|s| !s.trim().is_empty()) {
                        args.push(ws.to_string());
                    } else if let Some(home) = dirs::home_dir() {
                        args.push(home.to_string_lossy().to_string());
                    }
                }
                McpServerConfig {
                    command: preset.command.or_else(|| Some("npx".into())),
                    args,
                    ..Default::default()
                }
            };
            let sname = explicit_name
                .map(sanitize_slug)
                .filter(|s| !s.is_empty())
                .unwrap_or(preset.id);
            return Some(ParsedMcpConnectRequest {
                server_name: sname,
                config: cfg,
                missing_env_hints: preset.env_keys,
                has_followup_task: false,
            });
        }
    }

    None
}

/// Detects ONLY explicit slash commands (`/mcp connect ...`, `/mcp add ...`, `/mcp install ...`).
/// Never intercepts or hijacks normal natural-language user prompts!
pub fn detect_chat_mcp_connect_intent(
    prompt: &str,
    workspace: Option<&str>,
) -> Option<ParsedMcpConnectRequest> {
    let trimmed = prompt.trim();
    if trimmed.is_empty() {
        return None;
    }

    let lower = trimmed.to_lowercase();
    if !lower.starts_with("/mcp ") {
        return None;
    }

    let rest = trimmed[5..].trim();
    let rest_low = rest.to_lowercase();
    let payload = if rest_low.starts_with("connect ") {
        rest[8..].trim()
    } else if rest_low.starts_with("add ") {
        rest[4..].trim()
    } else if rest_low.starts_with("install ") {
        rest[8..].trim()
    } else {
        return None;
    };
    parse_mcp_spec(payload, None, workspace)
}

fn derive_name_from_url(url: &str) -> String {
    let without_proto = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))
        .unwrap_or(url);
    let host = without_proto.split('/').next().unwrap_or("remote-mcp");
    let host = host.split(':').next().unwrap_or(host);
    let parts: Vec<&str> = host.split('.').collect();
    let label = if parts.len() >= 2 && (parts[0] == "mcp" || parts[0] == "api" || parts[0] == "docs") {
        parts[1]
    } else {
        parts[0]
    };
    let clean = sanitize_slug(label);
    if clean.is_empty() { "remote-mcp".into() } else { clean }
}

fn derive_name_from_args(args: &[String]) -> String {
    for a in args {
        if a.starts_with('-') {
            continue;
        }
        let cleaned = a.split('@').filter(|s| !s.is_empty()).next().unwrap_or(a);
        let tail = cleaned.rsplit('/').next().unwrap_or(cleaned);
        let stripped = tail
            .trim_start_matches("server-")
            .trim_start_matches("mcp-server-")
            .trim_start_matches("mcp-")
            .trim_end_matches("-mcp");
        let slug = sanitize_slug(if stripped.is_empty() { tail } else { stripped });
        if !slug.is_empty() {
            return slug;
        }
    }
    "custom-mcp".into()
}

fn shell_split(input: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut cur = String::new();
    let mut quote: Option<char> = None;
    for ch in input.chars() {
        match quote {
            Some(q) if ch == q => quote = None,
            Some(_) => cur.push(ch),
            None if ch == '"' || ch == '\'' => quote = Some(ch),
            None if ch.is_whitespace() => {
                if !cur.is_empty() {
                    tokens.push(std::mem::take(&mut cur));
                }
            }
            None => cur.push(ch),
        }
    }
    if !cur.is_empty() {
        tokens.push(cur);
    }
    tokens
}

fn prompt_mentions_server(prompt_low: &str, server_name: &str) -> bool {
    let low_name = server_name.to_lowercase();
    if low_name.len() < 3 {
        return false;
    }
    let check_word = |hay: &str, needle: &str| -> bool {
        if needle.len() < 3 {
            return false;
        }
        let bytes = hay.as_bytes();
        let nlen = needle.len();
        let mut start = 0;
        while let Some(pos) = hay[start..].find(needle) {
            let abs = start + pos;
            let left_ok = abs == 0 || !bytes[abs - 1].is_ascii_alphanumeric();
            let right_ok = abs + nlen >= bytes.len() || !bytes[abs + nlen].is_ascii_alphanumeric();
            if left_ok && right_ok {
                return true;
            }
            start = abs + nlen;
        }
        false
    };

    if check_word(prompt_low, &low_name) {
        return true;
    }
    // Also match clean root token (e.g. "blender" for "blender-mcp", "roblox" for "robloxstudio")
    let clean = low_name
        .trim_end_matches("-mcp")
        .trim_end_matches("_mcp")
        .trim_start_matches("mcp-");
    if clean != low_name && clean.len() >= 4 && check_word(prompt_low, clean) {
        return true;
    }
    false
}

/// Sanitizes an MCP `(server, tool)` pair into an OpenAI/Anthropic-compatible function tool name.
pub fn encode_mcp_tool_name(server: &str, tool: &str) -> String {
    let s = sanitize_slug(server).replace('-', "_");
    let t = sanitize_slug(tool).replace('-', "_");
    let combined = format!("mcp__{s}__{t}");
    combined.chars().take(64).collect()
}

/// Builds concise `<mcp_servers>` prompt summary for the system prompt.
pub fn build_mcp_prompt_block(manager: &McpManager, workspace: Option<&str>) -> String {
    let servers = manager.list_servers(workspace);
    let mut out = String::from(
        "<mcp_servers>\nYou can autonomously connect any MCP server when the user asks by calling `mcp_connect` (supports presets like context7, filesystem, memory, playwright, github, figma, cloudflare, firecrawl, sqlite, postgres, or any https://.../mcp URL, npx/uvx command, or JSON config).\n",
    );
    if servers.is_empty() {
        out.push_str("No MCP servers configured yet.\n");
    } else {
        for s in servers.iter().take(25) {
            let tool_names: Vec<&str> = s.tools.iter().take(12).map(|t| t.name.as_str()).collect();
            let tools_desc = if tool_names.is_empty() {
                "not connected yet".to_string()
            } else {
                format!("{} tools: {}", s.tools.len(), tool_names.join(", "))
            };
            out.push_str(&format!(
                "- {} [{} · {} · {}] ({})\n",
                s.name, s.transport, s.status, s.source, tools_desc
            ));
        }
    }
    out.push_str("</mcp_servers>");
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_russian_and_english_mcp_connect_requests() {
        // Explicit slash commands still work
        let r1 = detect_chat_mcp_connect_intent("/mcp connect context7", None).unwrap();
        assert_eq!(r1.server_name, "context7");
        assert_eq!(r1.config.url.as_deref(), Some("https://mcp.context7.com/mcp"));

        let r2 = detect_chat_mcp_connect_intent("/mcp add https://mcp.linear.app/mcp", None).unwrap();
        assert_eq!(r2.server_name, "linear");
        assert_eq!(r2.config.url.as_deref(), Some("https://mcp.linear.app/mcp"));

        // Must NEVER hijack regular user prompts even if they mention Blender/MCP/connected/installed!
        assert!(detect_chat_mcp_connect_intent(
            "Before proceeding, recheck all available Blender integrations, connected MCP tools, installed add-ons.",
            None
        ).is_none());
        assert!(detect_chat_mcp_connect_intent("исправь баг в Sidebar.tsx", None).is_none());
        assert!(detect_chat_mcp_connect_intent("как работает mcp протокол?", None).is_none());

        // Word-boundary matcher for non-destructive auto-connect on prompt
        assert!(prompt_mentions_server("create 3d dragon in blender using mcp", "blender"));
        assert!(prompt_mentions_server("scrape with firecrawl please", "firecrawl"));
        assert!(!prompt_mentions_server("check my calendar", "blender"));
    }

    #[test]
    fn parses_json_and_npx_mcp_specs() {
        let json_spec = r#"{"mcpServers":{"my-db":{"command":"npx","args":["-y","@modelcontextprotocol/server-sqlite","test.db"]}}}"#;
        let parsed = parse_mcp_spec(json_spec, None, None).unwrap();
        assert_eq!(parsed.server_name, "my-db");
        assert_eq!(parsed.config.command.as_deref(), Some("npx"));
        assert_eq!(parsed.config.args.len(), 3);

        let npx_spec = "npx -y @upstash/context7-mcp";
        let parsed2 = parse_mcp_spec(npx_spec, None, None).unwrap();
        assert_eq!(parsed2.server_name, "context7");
        assert_eq!(parsed2.config.command.as_deref(), Some("npx"));
    }

    #[tokio::test]
    async fn live_stdio_mcp_handshake_and_tool_call() {
        // Spawn a tiny real inline Node.js JSON-RPC 2.0 MCP server over stdio to verify end-to-end protocol!
        let node_script = r#"
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const req = JSON.parse(line);
  if (req.method === 'initialize') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'mock-mcp', version: '1.2.3' } } }) + '\n');
  } else if (req.method === 'tools/list') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { tools: [{ name: 'ping_echo', description: 'Echo input', inputSchema: { type: 'object', properties: { msg: { type: 'string' } } } }] } }) + '\n');
  } else if (req.method === 'resources/list') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { resources: [] } }) + '\n');
  } else if (req.method === 'tools/call') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: { content: [{ type: 'text', text: 'ECHO:' + (req.params.arguments.msg || '') }] } }) + '\n');
  }
});
"#;
        let mgr = McpManager::new();
        let cfg = McpServerConfig {
            command: Some("node".into()),
            args: vec!["-e".into(), node_script.into()],
            ..Default::default()
        };
        let session = mgr.establish_session("mock-mcp", &cfg, None).await.expect("stdio handshake");
        assert_eq!(session.server_version.as_deref(), Some("mock-mcp v1.2.3"));
        assert_eq!(session.tools.len(), 1);
        assert_eq!(session.tools[0].name, "ping_echo");

        // Register in manager and test live tools/call
        mgr.sessions
            .lock()
            .await
            .insert("mock-mcp".into(), Arc::new(Mutex::new(session)));
        let res = mgr
            .call_tool("mock-mcp", "ping_echo", json!({ "msg": "kx3-live" }), None)
            .await
            .expect("tools/call");
        assert_eq!(res, "ECHO:kx3-live");
        mgr.disconnect_all().await;
    }
}
