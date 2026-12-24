use crate::db::{now_ms, Database, MessageEntity, ToolCallItem};
use crate::error::{AppError, AppResult};
use crate::llm::{ChatStreamEvent, ModelInfo};
use crate::pty::{PtyManager, PtySpawnResult};
use crate::settings::ProviderProfile;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command as AsyncCommand;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliProviderStatus {
    pub provider_id: String,
    pub kind: String,
    pub status: String, // "ready" | "not_authenticated" | "not_found" | "error"
    pub installed: bool,
    pub authenticated: bool,
    pub version: Option<String>,
    pub resolved_binary: Option<String>,
    pub account_label: Option<String>,
    pub message: String,
    pub checked_at: i64,
    pub models: Vec<ModelInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliInstallResult {
    pub ok: bool,
    pub output: String,
    pub status: CliProviderStatus,
}

pub fn default_cli_models(provider_id: &str, kind: &str) -> Vec<ModelInfo> {
    match kind {
        "claude" => vec![
            ModelInfo { id: "claude-opus-5-5".into(), name: "Claude Opus 5.5".into(), provider_id: provider_id.into(), context_window: Some(1_000_000), reasoning: Some(true) },
            ModelInfo { id: "claude-fable-5-2".into(), name: "Claude Fable 5.2".into(), provider_id: provider_id.into(), context_window: Some(1_000_000), reasoning: Some(true) },
            ModelInfo { id: "claude-sonnet-5-5".into(), name: "Claude Sonnet 5.5".into(), provider_id: provider_id.into(), context_window: Some(1_000_000), reasoning: Some(true) },
            ModelInfo { id: "claude-haiku-5-5".into(), name: "Claude Haiku 5.5".into(), provider_id: provider_id.into(), context_window: Some(1_000_000), reasoning: Some(false) },
        ],
        "codex" => vec![
            ModelInfo { id: "gpt-6.3-astra".into(), name: "GPT-6.3 Astra".into(), provider_id: provider_id.into(), context_window: Some(1_050_000), reasoning: Some(true) },
            ModelInfo { id: "gpt-6.2-sol".into(), name: "GPT-6.2 Sol".into(), provider_id: provider_id.into(), context_window: Some(1_050_000), reasoning: Some(true) },
            ModelInfo { id: "gpt-6.1-sol".into(), name: "GPT-6.1 Sol".into(), provider_id: provider_id.into(), context_window: Some(1_050_000), reasoning: Some(true) },
            ModelInfo { id: "gpt-6.1-terra".into(), name: "GPT-6.1 Terra".into(), provider_id: provider_id.into(), context_window: Some(1_050_000), reasoning: Some(true) },
            ModelInfo { id: "gpt-6-luna".into(), name: "GPT-6 Luna".into(), provider_id: provider_id.into(), context_window: Some(256_000), reasoning: Some(false) },
            ModelInfo { id: "gpt-5.3-codex".into(), name: "GPT-5.3 Codex".into(), provider_id: provider_id.into(), context_window: Some(400_000), reasoning: Some(true) },
        ],
        _ => vec![],
    }
}

pub fn resolve_cli_binary(kind: &str, configured_path: &str) -> Option<PathBuf> {
    let custom = configured_path.trim();
    if !custom.is_empty() {
        let p = Path::new(custom);
        if p.is_absolute() && p.exists() {
            return Some(p.to_path_buf());
        }
        if let Some(found) = find_in_path(custom) {
            return Some(found);
        }
    }

    let default_name = if kind == "claude" { "claude" } else { "codex" };
    if let Some(found) = find_in_path(default_name) {
        return Some(found);
    }

    // Standard Windows / macOS / Linux installation paths (including ~/.local/bin where Claude Code installs)
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(home) = dirs::home_dir() {
        if kind == "claude" {
            candidates.push(home.join(".local").join("bin").join("claude.exe"));
            candidates.push(home.join(".local").join("bin").join("claude"));
            candidates.push(home.join(".claude").join("local").join("claude.exe"));
            candidates.push(home.join(".t3").join("bin").join("claude.exe"));
        } else {
            candidates.push(home.join(".local").join("bin").join("codex.exe"));
            candidates.push(home.join(".cargo").join("bin").join("codex.exe"));
            candidates.push(home.join(".codex").join("bin").join("codex.exe"));
        }
    }
    if let Some(roaming) = dirs::config_dir() {
        let npm_dir = roaming.join("npm");
        if kind == "claude" {
            candidates.push(npm_dir.join("claude.cmd"));
            candidates.push(npm_dir.join("claude.exe"));
        } else {
            candidates.push(npm_dir.join("codex.cmd"));
            candidates.push(npm_dir.join("codex.exe"));
        }
    }
    if let Some(local) = dirs::data_local_dir() {
        if kind == "claude" {
            candidates.push(local.join("Programs").join("claude").join("claude.exe"));
        } else {
            candidates.push(local.join("Programs").join("codex").join("codex.exe"));
            candidates.push(local.join("OpenAI").join("Codex").join("codex.exe"));
        }
    }

    candidates.into_iter().find(|p| p.exists())
}

fn find_in_path(bin: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    let exts: Vec<&str> = if cfg!(windows) {
        if bin.ends_with(".exe") || bin.ends_with(".cmd") || bin.ends_with(".bat") {
            vec![""]
        } else {
            vec![".exe", ".cmd", ".bat", ""]
        }
    } else {
        vec![""]
    };

    for dir in std::env::split_paths(&path_var) {
        for ext in &exts {
            let candidate = dir.join(format!("{bin}{ext}"));
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn run_sync_cli(bin: &Path, args: &[&str], env_pair: Option<(&str, &str)>) -> Option<(bool, String, String)> {
    let mut cmd = if cfg!(windows)
        && bin
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"))
            .unwrap_or(false)
    {
        let mut c = Command::new("cmd.exe");
        c.arg("/C").arg(bin);
        c.args(args);
        c
    } else {
        let mut c = Command::new(bin);
        c.args(args);
        c
    };

    if let Some((k, v)) = env_pair {
        if !v.trim().is_empty() {
            cmd.env(k, v.trim());
        }
    }
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = cmd.output().ok()?;
    Some((
        out.status.success(),
        String::from_utf8_lossy(&out.stdout).to_string(),
        String::from_utf8_lossy(&out.stderr).to_string(),
    ))
}

fn parse_version_token(raw: &str) -> Option<String> {
    let tok = raw
        .split_whitespace()
        .find(|w| w.chars().next().map(|c| c.is_ascii_digit() || c == 'v').unwrap_or(false))?;
    let clean = tok.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '.' && c != '-');
    if clean.is_empty() {
        None
    } else if clean.starts_with('v') {
        Some(clean.to_string())
    } else {
        Some(format!("v{clean}"))
    }
}

pub fn probe_cli_provider(provider: &ProviderProfile) -> CliProviderStatus {
    let kind = if provider.format == "CLAUDE_CLI" { "claude" } else { "codex" };
    let models = default_cli_models(&provider.id, kind);
    let checked_at = now_ms();

    let Some(bin_path) = resolve_cli_binary(kind, &provider.binary_path) else {
        let bin_label = if provider.binary_path.trim().is_empty() {
            kind
        } else {
            provider.binary_path.trim()
        };
        let msg = if kind == "codex" {
            format!(
                "Could not start Codex CLI (`{bin_label}`). Check Settings → Providers → Codex → Binary path on the server. Installing ChatGPT or Codex desktop may not add codex to PATH."
            )
        } else {
            format!(
                "Could not start Claude Code CLI (`{bin_label}`). Click Install Claude or set Binary path in Settings → Providers → Claude."
            )
        };
        return CliProviderStatus {
            provider_id: provider.id.clone(),
            kind: kind.into(),
            status: "not_found".into(),
            installed: false,
            authenticated: false,
            version: None,
            resolved_binary: None,
            account_label: None,
            message: msg,
            checked_at,
            models,
        };
    };

    let resolved_str = bin_path.to_string_lossy().to_string();
    let env_pair = if kind == "claude" {
        Some(("CLAUDE_CONFIG_DIR", provider.home_path.as_str()))
    } else {
        Some(("CODEX_HOME", provider.home_path.as_str()))
    };

    let version = run_sync_cli(&bin_path, &["--version"], env_pair)
        .and_then(|(_, out, err)| parse_version_token(&format!("{out} {err}")));

    if kind == "claude" {
        if let Some((_, out, _)) = run_sync_cli(&bin_path, &["auth", "status"], env_pair) {
            if let Ok(val) = serde_json::from_str::<Value>(out.trim()) {
                let logged_in = val.get("loggedIn").and_then(|v| v.as_bool()).unwrap_or(false);
                let auth_method = val.get("authMethod").and_then(|v| v.as_str()).unwrap_or("none");
                let email = val
                    .get("email")
                    .or_else(|| val.get("accountEmail"))
                    .and_then(|v| v.as_str())
                    .map(String::from);
                if logged_in {
                    return CliProviderStatus {
                        provider_id: provider.id.clone(),
                        kind: "claude".into(),
                        status: "ready".into(),
                        installed: true,
                        authenticated: true,
                        version,
                        resolved_binary: Some(resolved_str),
                        account_label: email.or_else(|| Some(auth_method.to_string())),
                        message: format!("Signed in ({auth_method}). Ready to run Claude Code turns."),
                        checked_at,
                        models,
                    };
                }
                return CliProviderStatus {
                    provider_id: provider.id.clone(),
                    kind: "claude".into(),
                    status: "not_authenticated".into(),
                    installed: true,
                    authenticated: false,
                    version,
                    resolved_binary: Some(resolved_str),
                    account_label: None,
                    message: "Claude Code is not signed in. Click Sign in below to authenticate your account.".into(),
                    checked_at,
                    models,
                };
            }
        }
        // Fallback check for ANTHROPIC_API_KEY
        let has_env_key = std::env::var("ANTHROPIC_API_KEY").map(|s| !s.trim().is_empty()).unwrap_or(false);
        return CliProviderStatus {
            provider_id: provider.id.clone(),
            kind: "claude".into(),
            status: if has_env_key { "ready".into() } else { "not_authenticated".into() },
            installed: true,
            authenticated: has_env_key,
            version,
            resolved_binary: Some(resolved_str),
            account_label: if has_env_key { Some("ANTHROPIC_API_KEY".into()) } else { None },
            message: if has_env_key {
                "Authenticated via ANTHROPIC_API_KEY.".into()
            } else {
                "Claude Code is not signed in. Click Sign in below.".into()
            },
            checked_at,
            models,
        };
    }

    // Codex auth check: `codex login status` or ~/.codex/auth.json or OPENAI_API_KEY
    let codex_home = if !provider.home_path.trim().is_empty() {
        PathBuf::from(provider.home_path.trim())
    } else {
        dirs::home_dir().unwrap_or_default().join(".codex")
    };
    let auth_json_exists = codex_home.join("auth.json").is_file();
    let has_openai_key = std::env::var("OPENAI_API_KEY").map(|s| !s.trim().is_empty()).unwrap_or(false);

    let login_status = run_sync_cli(&bin_path, &["login", "status"], env_pair);
    let cli_logged_in = login_status
        .as_ref()
        .map(|(ok, out, err)| {
            let combined = format!("{out} {err}").to_lowercase();
            *ok && (combined.contains("logged in") || combined.contains("authenticated") || !combined.contains("not logged in"))
        })
        .unwrap_or(false);

    let authed = cli_logged_in || auth_json_exists || has_openai_key;
    CliProviderStatus {
        provider_id: provider.id.clone(),
        kind: "codex".into(),
        status: if authed { "ready".into() } else { "not_authenticated".into() },
        installed: true,
        authenticated: authed,
        version,
        resolved_binary: Some(resolved_str),
        account_label: if auth_json_exists || cli_logged_in {
            Some("ChatGPT / Codex Account".into())
        } else if has_openai_key {
            Some("OPENAI_API_KEY".into())
        } else {
            None
        },
        message: if authed {
            "Codex CLI signed in and ready.".into()
        } else {
            "Codex CLI is installed but not signed in. Click Sign in below.".into()
        },
        checked_at,
        models,
    }
}

pub fn install_cli_provider(provider: &ProviderProfile) -> CliInstallResult {
    let kind = if provider.format == "CLAUDE_CLI" { "claude" } else { "codex" };
    let existing = resolve_cli_binary(kind, &provider.binary_path);

    let (ok, output) = if kind == "codex" {
        let mut cmd = if cfg!(windows) {
            let mut c = Command::new("cmd.exe");
            c.args(["/C", "npm", "install", "-g", "@openai/codex"]);
            c
        } else {
            let mut c = Command::new("npm");
            c.args(["install", "-g", "@openai/codex"]);
            c
        };
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        match cmd.output() {
            Ok(out) => (
                out.status.success(),
                format!(
                    "{}{}",
                    String::from_utf8_lossy(&out.stdout),
                    String::from_utf8_lossy(&out.stderr)
                ),
            ),
            Err(e) => (false, format!("Failed to invoke npm: {e}")),
        }
    } else if let Some(bin) = existing {
        // Already installed: run `claude update`
        match run_sync_cli(&bin, &["update"], None) {
            Some((ok, out, err)) => (ok, format!("{out}{err}")),
            None => (false, "Failed to invoke claude update".into()),
        }
    } else {
        // Fresh install of Claude Code CLI
        let mut cmd = if cfg!(windows) {
            let mut c = Command::new("cmd.exe");
            c.args(["/C", "npm", "install", "-g", "@anthropic-ai/claude-code"]);
            c
        } else {
            let mut c = Command::new("npm");
            c.args(["install", "-g", "@anthropic-ai/claude-code"]);
            c
        };
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        match cmd.output() {
            Ok(out) => (
                out.status.success(),
                format!(
                    "{}{}",
                    String::from_utf8_lossy(&out.stdout),
                    String::from_utf8_lossy(&out.stderr)
                ),
            ),
            Err(e) => (false, format!("Failed to install Claude Code: {e}")),
        }
    };

    let status = probe_cli_provider(provider);
    CliInstallResult { ok, output, status }
}

/// Spawns an interactive login command inside the native PTY so the user can complete
/// `claude auth login` or `codex login` directly inside Settings → Providers!
pub fn start_cli_signin_pty(
    app: AppHandle,
    pty: &PtyManager,
    provider: &ProviderProfile,
) -> AppResult<PtySpawnResult> {
    let kind = if provider.format == "CLAUDE_CLI" { "claude" } else { "codex" };
    let bin = resolve_cli_binary(kind, &provider.binary_path).ok_or_else(|| {
        AppError::msg(format!(
            "{} binary not found. Click Install first or specify Binary path.",
            provider.name
        ))
    })?;

    let spawned = pty.spawn(app, None, Some("pwsh".into()), 96, 22)?;
    let bin_escaped = bin.to_string_lossy().replace('\'', "''");
    let login_cmd = if kind == "claude" {
        if !provider.home_path.trim().is_empty() {
            let h = provider.home_path.trim().replace('\'', "''");
            format!("$env:CLAUDE_CONFIG_DIR='{h}'; & '{bin_escaped}' auth login\r")
        } else {
            format!("& '{bin_escaped}' auth login\r")
        }
    } else if !provider.home_path.trim().is_empty() {
        let h = provider.home_path.trim().replace('\'', "''");
        format!("$env:CODEX_HOME='{h}'; & '{bin_escaped}' login\r")
    } else {
        format!("& '{bin_escaped}' login\r")
    };
    pty.write(&spawned.session_id, &login_cmd)?;
    Ok(spawned)
}

pub fn signout_cli_provider(provider: &ProviderProfile) -> AppResult<CliProviderStatus> {
    let kind = if provider.format == "CLAUDE_CLI" { "claude" } else { "codex" };
    let bin = resolve_cli_binary(kind, &provider.binary_path)
        .ok_or_else(|| AppError::msg("CLI binary not found"))?;
    let env_pair = if kind == "claude" {
        Some(("CLAUDE_CONFIG_DIR", provider.home_path.as_str()))
    } else {
        Some(("CODEX_HOME", provider.home_path.as_str()))
    };
    if kind == "claude" {
        let _ = run_sync_cli(&bin, &["auth", "logout"], env_pair);
    } else {
        let _ = run_sync_cli(&bin, &["logout"], env_pair);
    }
    Ok(probe_cli_provider(provider))
}

fn emit_ev(app: &AppHandle, ev: ChatStreamEvent) {
    let _ = app.emit("chat:event", ev);
}

/// Runs a full live streaming turn through local Claude Code CLI (`claude -p --output-format stream-json`).
pub async fn run_claude_cli_turn(
    app: &AppHandle,
    db: &Database,
    provider: &ProviderProfile,
    model_id: &str,
    fallback_model: Option<&str>,
    thread_id: &str,
    assistant_msg_id: &str,
    prompt: &str,
    workspace_path: Option<&str>,
    permission_mode: &str,
    native_session_id: Option<&str>,
    mcp_config_path: Option<&Path>,
    plugin_dirs: &[PathBuf],
    cancel: &CancellationToken,
) -> AppResult<MessageEntity> {
    let bin = resolve_cli_binary("claude", &provider.binary_path).ok_or_else(|| {
        AppError::msg("Claude Code CLI not found. Open Settings → Providers → Claude to install or set Binary path.")
    })?;

    let mut cmd = if cfg!(windows)
        && bin
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"))
            .unwrap_or(false)
    {
        let mut c = AsyncCommand::new("cmd.exe");
        c.arg("/C").arg(&bin);
        c
    } else {
        AsyncCommand::new(&bin)
    };

    cmd.args([
        "-p",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
    ]);

    if !model_id.trim().is_empty() {
        cmd.args(["--model", model_id.trim()]);
    }
    if let Some(fb) = fallback_model.filter(|s| !s.trim().is_empty()) {
        cmd.args(["--fallback-model", fb.trim()]);
    }
    if let Some(sid) = native_session_id.filter(|s| !s.trim().is_empty()) {
        cmd.args(["--resume", sid]);
    }
    match permission_mode {
        "full_access" => {
            cmd.arg("--dangerously-skip-permissions");
        }
        "accept_edits" => {
            cmd.args(["--permission-mode", "acceptEdits"]);
        }
        "plan" => {
            cmd.args(["--permission-mode", "plan"]);
        }
        _ => {
            cmd.args(["--permission-mode", "default"]);
        }
    }
    if let Some(mcp_path) = mcp_config_path.filter(|p| p.is_file()) {
        cmd.arg("--mcp-config").arg(mcp_path);
    }
    for pdir in plugin_dirs {
        if pdir.is_dir() {
            cmd.arg("--plugin-dir").arg(pdir);
        }
    }
    for extra in &provider.launch_args {
        if !extra.trim().is_empty() {
            cmd.arg(extra.trim());
        }
    }
    if !provider.home_path.trim().is_empty() {
        cmd.env("CLAUDE_CONFIG_DIR", provider.home_path.trim());
    }
    if let Some(ws) = workspace_path.filter(|w| Path::new(w).exists()) {
        cmd.current_dir(ws);
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| AppError::msg(format!("Failed to start Claude CLI: {e}")))?;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(prompt.as_bytes()).await;
        let _ = stdin.shutdown().await;
    }

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| AppError::msg("Failed to capture Claude stdout"))?;
    let stderr = child.stderr.take();
    let stderr_handle = tokio::spawn(async move {
        let mut err_buf = String::new();
        if let Some(se) = stderr {
            let mut r = BufReader::new(se);
            let mut line = String::new();
            while r.read_line(&mut line).await.unwrap_or(0) > 0 {
                err_buf.push_str(&line);
                line.clear();
            }
        }
        err_buf
    });

    let mut reader = BufReader::new(stdout).lines();
    let mut msg = MessageEntity {
        id: assistant_msg_id.into(),
        thread_id: thread_id.into(),
        role: "assistant".into(),
        content: String::new(),
        reasoning: None,
        status: "streaming".into(),
        error_text: None,
        model_id: Some(model_id.into()),
        tool_calls: vec![],
        attachments: vec![],
        prompt_tokens: None,
        completion_tokens: None,
        created_at: now_ms(),
        finished_at: None,
    };

    let mut saw_stream_deltas = false;

    loop {
        let next = tokio::select! {
            _ = cancel.cancelled() => {
                let _ = child.kill().await;
                return Err(AppError::msg("__CANCELLED__"));
            }
            l = reader.next_line() => l,
        };
        let Some(line) = next? else { break };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };

        let ev_type = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
        if let Some(sid) = val.get("session_id").and_then(|v| v.as_str()) {
            let _ = db.set_thread_native_session(thread_id, sid);
        }

        match ev_type {
            "stream_event" => {
                if let Some(inner) = val.get("event") {
                    if inner.get("type").and_then(|v| v.as_str()) == Some("content_block_delta") {
                        if let Some(delta) = inner.get("delta") {
                            match delta.get("type").and_then(|v| v.as_str()).unwrap_or("") {
                                "text_delta" => {
                                    if let Some(t) = delta.get("text").and_then(|v| v.as_str()) {
                                        saw_stream_deltas = true;
                                        msg.content.push_str(t);
                                        emit_ev(app, ChatStreamEvent {
                                            thread_id: thread_id.into(),
                                            message_id: assistant_msg_id.into(),
                                            kind: "token".into(),
                                            delta: Some(t.into()),
                                            tool_call: None, approval: None, error: None,
                                            prompt_tokens: None, completion_tokens: None, title: None,
                                        });
                                    }
                                }
                                "thinking_delta" => {
                                    if let Some(t) = delta.get("thinking").and_then(|v| v.as_str()) {
                                        msg.reasoning.get_or_insert_with(String::new).push_str(t);
                                        emit_ev(app, ChatStreamEvent {
                                            thread_id: thread_id.into(),
                                            message_id: assistant_msg_id.into(),
                                            kind: "reasoning".into(),
                                            delta: Some(t.into()),
                                            tool_call: None, approval: None, error: None,
                                            prompt_tokens: None, completion_tokens: None, title: None,
                                        });
                                    }
                                }
                                _ => {}
                            }
                        }
                    }
                }
            }
            "assistant" => {
                if let Some(blocks) = val.pointer("/message/content").and_then(|v| v.as_array()) {
                    for b in blocks {
                        match b.get("type").and_then(|v| v.as_str()).unwrap_or("") {
                            "text" if !saw_stream_deltas => {
                                if let Some(t) = b.get("text").and_then(|v| v.as_str()) {
                                    msg.content.push_str(t);
                                    emit_ev(app, ChatStreamEvent {
                                        thread_id: thread_id.into(),
                                        message_id: assistant_msg_id.into(),
                                        kind: "token".into(),
                                        delta: Some(t.into()),
                                        tool_call: None, approval: None, error: None,
                                        prompt_tokens: None, completion_tokens: None, title: None,
                                    });
                                }
                            }
                            "tool_use" => {
                                let tc = ToolCallItem {
                                    id: b.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                                    name: b.get("name").and_then(|v| v.as_str()).unwrap_or("tool").to_string(),
                                    arguments: b.get("input").map(|v| v.to_string()).unwrap_or_else(|| "{}".into()),
                                    output: None,
                                    status: "running".into(),
                                    duration_ms: None,
                                    added_lines: None,
                                    removed_lines: None,
                                };
                                msg.tool_calls.push(tc.clone());
                                emit_ev(app, ChatStreamEvent {
                                    thread_id: thread_id.into(),
                                    message_id: assistant_msg_id.into(),
                                    kind: "tool_start".into(),
                                    delta: None,
                                    tool_call: Some(tc),
                                    approval: None, error: None,
                                    prompt_tokens: None, completion_tokens: None, title: None,
                                });
                            }
                            _ => {}
                        }
                    }
                }
            }
            "user" => {
                if let Some(blocks) = val.pointer("/message/content").and_then(|v| v.as_array()) {
                    for b in blocks {
                        if b.get("type").and_then(|v| v.as_str()) == Some("tool_result") {
                            let tid = b.get("tool_use_id").and_then(|v| v.as_str()).unwrap_or("");
                            let is_err = b.get("is_error").and_then(|v| v.as_bool()).unwrap_or(false);
                            let out_text = b.get("content").map(|v| {
                                if let Some(s) = v.as_str() { s.to_string() } else { v.to_string() }
                            }).unwrap_or_default();
                            if let Some(tc) = msg.tool_calls.iter_mut().find(|c| c.id == tid) {
                                tc.status = if is_err { "error".into() } else { "done".into() };
                                tc.output = Some(out_text);
                                emit_ev(app, ChatStreamEvent {
                                    thread_id: thread_id.into(),
                                    message_id: assistant_msg_id.into(),
                                    kind: "tool_result".into(),
                                    delta: None,
                                    tool_call: Some(tc.clone()),
                                    approval: None, error: None,
                                    prompt_tokens: None, completion_tokens: None, title: None,
                                });
                            }
                        }
                    }
                }
            }
            "result" => {
                msg.prompt_tokens = val.pointer("/usage/input_tokens").and_then(|v| v.as_u64());
                msg.completion_tokens = val.pointer("/usage/output_tokens").and_then(|v| v.as_u64());
                if val.get("is_error").and_then(|v| v.as_bool()).unwrap_or(false) {
                    let err_msg = val.get("result").and_then(|v| v.as_str()).unwrap_or("Claude CLI reported an error.");
                    return Err(AppError::msg(err_msg));
                }
                if msg.content.is_empty() {
                    if let Some(res_text) = val.get("result").and_then(|v| v.as_str()) {
                        msg.content = res_text.to_string();
                        emit_ev(app, ChatStreamEvent {
                            thread_id: thread_id.into(),
                            message_id: assistant_msg_id.into(),
                            kind: "token".into(),
                            delta: Some(res_text.into()),
                            tool_call: None, approval: None, error: None,
                            prompt_tokens: None, completion_tokens: None, title: None,
                        });
                    }
                }
            }
            _ => {}
        }
    }

    let exit_status = child.wait().await?;
    let err_out = stderr_handle.await.unwrap_or_default();
    if !exit_status.success() && msg.content.is_empty() {
        return Err(AppError::msg(format!(
            "Claude CLI exited with {}: {}",
            exit_status.code().unwrap_or(-1),
            err_out.trim().chars().take(400).collect::<String>()
        )));
    }

    msg.status = "complete".into();
    msg.finished_at = Some(now_ms());
    Ok(msg)
}

/// Runs a full live streaming turn through local Codex CLI (`codex exec --json`).
pub async fn run_codex_cli_turn(
    app: &AppHandle,
    db: &Database,
    provider: &ProviderProfile,
    model_id: &str,
    thread_id: &str,
    assistant_msg_id: &str,
    prompt: &str,
    image_paths: &[String],
    workspace_path: Option<&str>,
    permission_mode: &str,
    native_session_id: Option<&str>,
    cancel: &CancellationToken,
) -> AppResult<MessageEntity> {
    let bin = resolve_cli_binary("codex", &provider.binary_path).ok_or_else(|| {
        AppError::msg("Codex CLI not found. Open Settings → Providers → Codex to install or set Binary path.")
    })?;

    let mut cmd = if cfg!(windows)
        && bin
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"))
            .unwrap_or(false)
    {
        let mut c = AsyncCommand::new("cmd.exe");
        c.arg("/C").arg(&bin);
        c
    } else {
        AsyncCommand::new(&bin)
    };

    cmd.arg("exec");
    if let Some(sid) = native_session_id.filter(|s| !s.trim().is_empty()) {
        cmd.args(["resume", sid]);
    }
    cmd.arg("--json");

    if !model_id.trim().is_empty() {
        cmd.args(["--model", model_id.trim()]);
    }
    match permission_mode {
        "full_access" => {
            cmd.arg("--dangerously-bypass-approvals-and-sandbox");
        }
        "accept_edits" => {
            cmd.arg("--full-auto");
        }
        "plan" => {
            cmd.args(["-s", "read-only"]);
        }
        _ => {}
    }
    if let Some(ws) = workspace_path.filter(|w| Path::new(w).exists()) {
        cmd.args(["-C", ws]);
        cmd.current_dir(ws);
    }
    for extra in &provider.launch_args {
        if !extra.trim().is_empty() {
            cmd.arg(extra.trim());
        }
    }
    for img in image_paths {
        if Path::new(img).exists() {
            cmd.args(["--image", img]);
        }
    }
    cmd.arg("-"); // Read prompt cleanly from stdin

    if !provider.home_path.trim().is_empty() {
        cmd.env("CODEX_HOME", provider.home_path.trim());
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| AppError::msg(format!("Failed to start Codex CLI: {e}")))?;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(prompt.as_bytes()).await;
        let _ = stdin.shutdown().await;
    }

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| AppError::msg("Failed to capture Codex stdout"))?;
    let stderr = child.stderr.take();
    let stderr_handle = tokio::spawn(async move {
        let mut err_buf = String::new();
        if let Some(se) = stderr {
            let mut r = BufReader::new(se);
            let mut line = String::new();
            while r.read_line(&mut line).await.unwrap_or(0) > 0 {
                err_buf.push_str(&line);
                line.clear();
            }
        }
        err_buf
    });

    let mut reader = BufReader::new(stdout).lines();
    let mut msg = MessageEntity {
        id: assistant_msg_id.into(),
        thread_id: thread_id.into(),
        role: "assistant".into(),
        content: String::new(),
        reasoning: None,
        status: "streaming".into(),
        error_text: None,
        model_id: Some(model_id.into()),
        tool_calls: vec![],
        attachments: vec![],
        prompt_tokens: None,
        completion_tokens: None,
        created_at: now_ms(),
        finished_at: None,
    };

    loop {
        let next = tokio::select! {
            _ = cancel.cancelled() => {
                let _ = child.kill().await;
                return Err(AppError::msg("__CANCELLED__"));
            }
            l = reader.next_line() => l,
        };
        let Some(line) = next? else { break };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };

        match val.get("type").and_then(|v| v.as_str()).unwrap_or("") {
            "thread.started" => {
                if let Some(tid) = val.get("thread_id").and_then(|v| v.as_str()) {
                    let _ = db.set_thread_native_session(thread_id, tid);
                }
            }
            "item.started" | "item.updated" | "item.completed" => {
                let ev_kind = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
                if let Some(item) = val.get("item") {
                    let item_type = item.get("type").and_then(|v| v.as_str()).unwrap_or("");
                    let item_id = item.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    match item_type {
                        "agent_message" => {
                            if ev_kind == "item.completed" {
                                if let Some(t) = item.get("text").and_then(|v| v.as_str()) {
                                    if !msg.content.is_empty() {
                                        msg.content.push_str("\n\n");
                                    }
                                    msg.content.push_str(t);
                                    emit_ev(app, ChatStreamEvent {
                                        thread_id: thread_id.into(),
                                        message_id: assistant_msg_id.into(),
                                        kind: "token".into(),
                                        delta: Some(t.into()),
                                        tool_call: None, approval: None, error: None,
                                        prompt_tokens: None, completion_tokens: None, title: None,
                                    });
                                }
                            }
                        }
                        "reasoning" => {
                            if ev_kind == "item.completed" {
                                if let Some(t) = item.get("text").and_then(|v| v.as_str()) {
                                    msg.reasoning.get_or_insert_with(String::new).push_str(t);
                                    emit_ev(app, ChatStreamEvent {
                                        thread_id: thread_id.into(),
                                        message_id: assistant_msg_id.into(),
                                        kind: "reasoning".into(),
                                        delta: Some(t.into()),
                                        tool_call: None, approval: None, error: None,
                                        prompt_tokens: None, completion_tokens: None, title: None,
                                    });
                                }
                            }
                        }
                        "command_execution" | "file_change" | "mcp_tool_call" => {
                            let id = if item_id.is_empty() { Uuid::new_v4().to_string() } else { item_id };
                            let cmd_str = item
                                .get("command")
                                .and_then(|v| v.as_str())
                                .map(|c| serde_json::json!({ "command": c }).to_string())
                                .unwrap_or_else(|| item.to_string());
                            let output = item
                                .get("aggregated_output")
                                .and_then(|v| v.as_str())
                                .map(String::from);
                            let done = ev_kind == "item.completed";
                            let failed = item.get("status").and_then(|v| v.as_str()) == Some("failed");
                            let tc = ToolCallItem {
                                id: id.clone(),
                                name: item_type.into(),
                                arguments: cmd_str,
                                output,
                                status: if !done { "running".into() } else if failed { "error".into() } else { "done".into() },
                                duration_ms: None,
                                added_lines: None,
                                removed_lines: None,
                            };
                            if let Some(existing) = msg.tool_calls.iter_mut().find(|c| c.id == id) {
                                *existing = tc.clone();
                            } else {
                                msg.tool_calls.push(tc.clone());
                            }
                            emit_ev(app, ChatStreamEvent {
                                thread_id: thread_id.into(),
                                message_id: assistant_msg_id.into(),
                                kind: if done { "tool_result".into() } else { "tool_start".into() },
                                delta: None,
                                tool_call: Some(tc),
                                approval: None, error: None,
                                prompt_tokens: None, completion_tokens: None, title: None,
                            });
                        }
                        _ => {}
                    }
                }
            }
            "turn.completed" => {
                msg.prompt_tokens = val.pointer("/usage/input_tokens").and_then(|v| v.as_u64());
                msg.completion_tokens = val.pointer("/usage/output_tokens").and_then(|v| v.as_u64());
            }
            "error" | "turn.failed" => {
                let err_msg = val
                    .get("message")
                    .or_else(|| val.pointer("/error/message"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("Codex CLI turn failed");
                return Err(AppError::msg(err_msg));
            }
            _ => {}
        }
    }

    let exit_status = child.wait().await?;
    let err_out = stderr_handle.await.unwrap_or_default();
    if !exit_status.success() && msg.content.is_empty() {
        return Err(AppError::msg(format!(
            "Codex CLI exited with {}: {}",
            exit_status.code().unwrap_or(-1),
            err_out.trim().chars().take(400).collect::<String>()
        )));
    }

    msg.status = "complete".into();
    msg.finished_at = Some(now_ms());
    Ok(msg)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::AppSettings;

    #[test]
    fn cli_probe_runs_cleanly_for_codex_and_claude_defaults() {
        let defaults = AppSettings::default();
        let codex = defaults.providers.iter().find(|p| p.id == "codex-cli").expect("codex provider");
        let claude = defaults.providers.iter().find(|p| p.id == "claude-cli").expect("claude provider");

        let codex_st = probe_cli_provider(codex);
        let claude_st = probe_cli_provider(claude);

        assert_eq!(codex_st.kind, "codex");
        assert_eq!(claude_st.kind, "claude");
        assert!(!codex_st.models.is_empty());
        assert!(!claude_st.models.is_empty());
        println!("Codex probe: status={} ver={:?} bin={:?}", codex_st.status, codex_st.version, codex_st.resolved_binary);
        println!("Claude probe: status={} ver={:?} bin={:?}", claude_st.status, claude_st.version, claude_st.resolved_binary);
    }
}

