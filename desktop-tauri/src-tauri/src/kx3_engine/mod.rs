use crate::db::now_ms;
use crate::error::{AppError, AppResult};
use crate::settings::AppSettings;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use ignore::WalkBuilder;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use sysinfo::System;
use uuid::Uuid;

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn base_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("AgentKX3-Tauri")
}

// ============================================================================
// 1. NATIVE WINDOWS DPAPI ENCRYPTION (Zero-crate OS Secret Protection)
// ============================================================================

const DPAPI_PREFIX: &str = "dpapi:";

#[cfg(windows)]
pub fn dpapi_encrypt(plaintext: &str) -> String {
    if plaintext.is_empty() || plaintext.starts_with(DPAPI_PREFIX) {
        return plaintext.to_string();
    }
    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }
    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_data_descr: *const u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut std::ffi::c_void,
            p_prompt_struct: *const std::ffi::c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(h_mem: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
    }

    let mut bytes = plaintext.as_bytes().to_vec();
    let in_blob = DataBlob {
        cb_data: bytes.len() as u32,
        pb_data: bytes.as_mut_ptr(),
    };
    let mut out_blob = DataBlob {
        cb_data: 0,
        pb_data: std::ptr::null_mut(),
    };
    let ok = unsafe {
        CryptProtectData(
            &in_blob,
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            0x01, // CRYPTPROTECT_UI_FORBIDDEN
            &mut out_blob,
        )
    };
    if ok == 0 || out_blob.pb_data.is_null() {
        return plaintext.to_string();
    }
    let slice = unsafe { std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize) };
    let encoded = format!("{DPAPI_PREFIX}{}", B64.encode(slice));
    unsafe {
        LocalFree(out_blob.pb_data as *mut std::ffi::c_void);
    }
    encoded
}

#[cfg(not(windows))]
pub fn dpapi_encrypt(plaintext: &str) -> String {
    plaintext.to_string()
}

#[cfg(windows)]
pub fn dpapi_decrypt(stored: &str) -> String {
    let Some(b64) = stored.strip_prefix(DPAPI_PREFIX) else {
        return stored.to_string();
    };
    let Ok(mut raw) = B64.decode(b64.trim()) else {
        return stored.to_string();
    };

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }
    #[link(name = "crypt32")]
    extern "system" {
        fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut std::ffi::c_void,
            p_prompt_struct: *const std::ffi::c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(h_mem: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
    }

    let in_blob = DataBlob {
        cb_data: raw.len() as u32,
        pb_data: raw.as_mut_ptr(),
    };
    let mut out_blob = DataBlob {
        cb_data: 0,
        pb_data: std::ptr::null_mut(),
    };
    let ok = unsafe {
        CryptUnprotectData(
            &in_blob,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            0x01,
            &mut out_blob,
        )
    };
    if ok == 0 || out_blob.pb_data.is_null() {
        return String::new();
    }
    let slice = unsafe { std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize) };
    let plain = String::from_utf8_lossy(slice).to_string();
    unsafe {
        LocalFree(out_blob.pb_data as *mut std::ffi::c_void);
    }
    plain
}

#[cfg(not(windows))]
pub fn dpapi_decrypt(stored: &str) -> String {
    stored.strip_prefix(DPAPI_PREFIX).unwrap_or(stored).to_string()
}

// ============================================================================
// 2. LIFECYCLE HOOKS ENGINE (Invoker KX3 `hookEngine.ts` parity)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HookRule {
    pub id: String,
    pub name: String,
    pub event: String, // "UserPromptSubmit" | "PreToolUse" | "PostToolUse" | "Stop"
    pub matcher: String, // regex or "*"
    pub kind: String, // "command" | "http"
    pub command_or_url: String,
    pub enabled: bool,
    #[serde(default = "default_hook_timeout")]
    pub timeout_seconds: u64,
}

fn default_hook_timeout() -> u64 {
    10
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HookExecutionLog {
    pub id: String,
    pub hook_id: String,
    pub hook_name: String,
    pub event: String,
    pub tool_name: Option<String>,
    pub blocked: bool,
    pub exit_code: i32,
    pub output: String,
    pub timestamp: i64,
}

#[derive(Debug, Clone)]
pub struct HookRunOutcome {
    pub blocked: bool,
    pub reason: Option<String>,
    pub logs: Vec<HookExecutionLog>,
}

fn hooks_path() -> PathBuf {
    base_dir().join("hooks.json")
}

pub fn load_hooks() -> Vec<HookRule> {
    std::fs::read_to_string(hooks_path())
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<HookRule>>(&s).ok())
        .unwrap_or_default()
}

pub fn save_hooks(rules: &[HookRule]) -> AppResult<()> {
    let p = hooks_path();
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&p, serde_json::to_string_pretty(rules)?)?;
    Ok(())
}

pub fn upsert_hook(mut rule: HookRule) -> AppResult<Vec<HookRule>> {
    if rule.id.trim().is_empty() {
        rule.id = format!("hook-{}", &Uuid::new_v4().simple().to_string()[..8]);
    }
    let mut rules = load_hooks();
    if let Some(existing) = rules.iter_mut().find(|r| r.id == rule.id) {
        *existing = rule;
    } else {
        rules.push(rule);
    }
    save_hooks(&rules)?;
    Ok(rules)
}

pub fn delete_hook(hook_id: &str) -> AppResult<Vec<HookRule>> {
    let mut rules = load_hooks();
    rules.retain(|r| r.id != hook_id);
    save_hooks(&rules)?;
    Ok(rules)
}

fn matches_hook(matcher: &str, target: &str) -> bool {
    let m = matcher.trim();
    if m.is_empty() || m == "*" {
        return true;
    }
    if let Ok(re) = Regex::new(&format!("(?i){m}")) {
        re.is_match(target)
    } else {
        target.to_lowercase().contains(&m.to_lowercase())
    }
}

pub async fn run_hooks_for_event(
    event: &str,
    thread_id: &str,
    workspace: Option<&str>,
    tool_name: Option<&str>,
    payload_extra: Value,
) -> HookRunOutcome {
    let rules = load_hooks();
    let target = tool_name.unwrap_or(event);
    let matching: Vec<HookRule> = rules
        .into_iter()
        .filter(|r| r.enabled && r.event == event && matches_hook(&r.matcher, target))
        .collect();

    if matching.is_empty() {
        return HookRunOutcome {
            blocked: false,
            reason: None,
            logs: vec![],
        };
    }

    let payload = json!({
        "event": event,
        "threadId": thread_id,
        "workspaceRoot": workspace.unwrap_or("."),
        "toolName": tool_name,
        "data": payload_extra,
    });

    let mut logs = Vec::new();
    for rule in matching {
        let log = if rule.kind == "http" {
            run_http_hook(&rule, &payload, tool_name).await
        } else {
            run_command_hook(&rule, &payload, workspace, tool_name).await
        };
        let blocked = log.blocked;
        let out = log.output.clone();
        logs.push(log);
        if blocked && (event == "PreToolUse" || event == "UserPromptSubmit") {
            return HookRunOutcome {
                blocked: true,
                reason: Some(if out.is_empty() {
                    format!("Blocked by hook '{}'", rule.name)
                } else {
                    out
                }),
                logs,
            };
        }
    }

    HookRunOutcome {
        blocked: false,
        reason: None,
        logs,
    }
}

async fn run_http_hook(rule: &HookRule, payload: &Value, tool_name: Option<&str>) -> HookExecutionLog {
    let timeout = Duration::from_secs(rule.timeout_seconds.clamp(2, 30));
    let client = reqwest::Client::builder().timeout(timeout).build();
    let res = match client {
        Ok(c) => c.post(&rule.command_or_url).json(payload).send().await,
        Err(e) => {
            return HookExecutionLog {
                id: Uuid::new_v4().simple().to_string()[..8].to_string(),
                hook_id: rule.id.clone(),
                hook_name: rule.name.clone(),
                event: rule.event.clone(),
                tool_name: tool_name.map(String::from),
                blocked: false,
                exit_code: -1,
                output: e.to_string(),
                timestamp: now_ms(),
            }
        }
    };
    match res {
        Ok(r) => {
            let status = r.status().as_u16() as i32;
            let text = r.text().await.unwrap_or_default();
            let mut blocked = false;
            let mut reason = text.chars().take(400).collect::<String>();
            if let Ok(v) = serde_json::from_str::<Value>(&text) {
                if matches!(v.get("decision").and_then(|d| d.as_str()), Some("block" | "deny")) {
                    blocked = true;
                    if let Some(rsn) = v.get("reason").and_then(|s| s.as_str()) {
                        reason = rsn.to_string();
                    }
                }
            }
            HookExecutionLog {
                id: Uuid::new_v4().simple().to_string()[..8].to_string(),
                hook_id: rule.id.clone(),
                hook_name: rule.name.clone(),
                event: rule.event.clone(),
                tool_name: tool_name.map(String::from),
                blocked,
                exit_code: status,
                output: if reason.is_empty() { format!("HTTP {status}") } else { reason },
                timestamp: now_ms(),
            }
        }
        Err(e) => HookExecutionLog {
            id: Uuid::new_v4().simple().to_string()[..8].to_string(),
            hook_id: rule.id.clone(),
            hook_name: rule.name.clone(),
            event: rule.event.clone(),
            tool_name: tool_name.map(String::from),
            blocked: false,
            exit_code: -1,
            output: e.to_string(),
            timestamp: now_ms(),
        },
    }
}

async fn run_command_hook(
    rule: &HookRule,
    payload: &Value,
    workspace: Option<&str>,
    tool_name: Option<&str>,
) -> HookExecutionLog {
    let cmd_str = rule.command_or_url.clone();
    let cwd = workspace.unwrap_or(".").to_string();
    let event = rule.event.clone();
    let tool = tool_name.unwrap_or("").to_string();
    let payload_str = payload.to_string();
    let timeout = Duration::from_secs(rule.timeout_seconds.clamp(2, 30));

    let handle = tokio::task::spawn_blocking(move || {
        let mut cmd = if cfg!(windows) {
            let mut c = Command::new("cmd.exe");
            c.args(["/C", &cmd_str]);
            #[cfg(windows)]
            c.creation_flags(CREATE_NO_WINDOW);
            c
        } else {
            let mut c = Command::new("sh");
            c.args(["-c", &cmd_str]);
            c
        };
        if Path::new(&cwd).is_dir() {
            cmd.current_dir(&cwd);
        }
        cmd.env("KX3_HOOK_EVENT", &event)
            .env("KX3_HOOK_TOOL", &tool)
            .env("KX3_HOOK_PAYLOAD", &payload_str);
        cmd.output()
    });

    match tokio::time::timeout(timeout, handle).await {
        Ok(Ok(Ok(out))) => {
            let code = out.status.code().unwrap_or(-1);
            let blocked = code == 2;
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let combined = [stderr, stdout]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join("\n");
            HookExecutionLog {
                id: Uuid::new_v4().simple().to_string()[..8].to_string(),
                hook_id: rule.id.clone(),
                hook_name: rule.name.clone(),
                event: rule.event.clone(),
                tool_name: tool_name.map(String::from),
                blocked,
                exit_code: code,
                output: if combined.is_empty() {
                    if blocked { "Blocked (exit 2)".into() } else { "OK".into() }
                } else {
                    combined.chars().take(600).collect()
                },
                timestamp: now_ms(),
            }
        }
        _ => HookExecutionLog {
            id: Uuid::new_v4().simple().to_string()[..8].to_string(),
            hook_id: rule.id.clone(),
            hook_name: rule.name.clone(),
            event: rule.event.clone(),
            tool_name: tool_name.map(String::from),
            blocked: false,
            exit_code: -1,
            output: "Hook timed out or failed to execute".into(),
            timestamp: now_ms(),
        },
    }
}

// ============================================================================
// 3. UNIFIED LINE-HASHING, FUZZY `hash_patch_file` & ATOMIC `multi_edit_files`
// ============================================================================

/// Computes deterministic 4-char SHA-256 line hash (unified across read_file & hash_patch_file).
pub fn line_hash_4(line: &str) -> String {
    let mut h = Sha256::new();
    h.update(line.trim_end_matches('\r').as_bytes());
    let hex = format!("{:x}", h.finalize());
    hex.chars().take(4).collect()
}

pub fn format_hashed_lines(content: &str, start_line: usize, end_line: usize) -> String {
    let lines: Vec<&str> = content.lines().collect();
    let total = lines.len();
    let start = start_line.max(1);
    let end = end_line.min(total);
    let mut out = String::new();
    for (idx, line) in lines
        .iter()
        .enumerate()
        .skip(start.saturating_sub(1))
        .take(end.saturating_sub(start) + 1)
    {
        let h = line_hash_4(line);
        out.push_str(&format!("{}:{h}| {line}\n", idx + 1));
    }
    out
}

/// Applies a fuzzy-relocating hash-anchored line range replacement (±15 lines).
pub fn apply_hash_patch(
    original: &str,
    start_line: usize,
    start_hash: &str,
    end_line: usize,
    end_hash: &str,
    replacement: &str,
) -> AppResult<String> {
    let lines: Vec<&str> = original.lines().collect();
    if lines.is_empty() {
        return Err(AppError::msg("Cannot hash-patch an empty file."));
    }
    let find_anchor = |target_1based: usize, expected_hash: &str| -> Option<usize> {
        let want = expected_hash.trim().to_lowercase();
        let target_0 = target_1based.saturating_sub(1).min(lines.len().saturating_sub(1));
        if line_hash_4(lines[target_0]) == want {
            return Some(target_0);
        }
        for delta in 1..=15usize {
            if let Some(up) = target_0.checked_sub(delta) {
                if line_hash_4(lines[up]) == want {
                    return Some(up);
                }
            }
            let down = target_0 + delta;
            if down < lines.len() && line_hash_4(lines[down]) == want {
                return Some(down);
            }
        }
        None
    };

    let s_idx = find_anchor(start_line, start_hash)
        .ok_or_else(|| AppError::msg(format!("Start anchor {start_line}:{start_hash} not found within ±15 lines.")))?;
    let e_idx = find_anchor(end_line, end_hash)
        .ok_or_else(|| AppError::msg(format!("End anchor {end_line}:{end_hash} not found within ±15 lines.")))?;
    if e_idx < s_idx {
        return Err(AppError::msg("Resolved end anchor occurs before start anchor."));
    }

    let mut out: Vec<String> = Vec::with_capacity(lines.len());
    for l in &lines[..s_idx] {
        out.push((*l).to_string());
    }
    if !replacement.is_empty() {
        for l in replacement.lines() {
            out.push(l.to_string());
        }
    }
    for l in &lines[e_idx + 1..] {
        out.push((*l).to_string());
    }
    let mut joined = out.join("\n");
    if original.ends_with('\n') {
        joined.push('\n');
    }
    Ok(joined)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultiEditOp {
    pub path: String,
    pub old_text: String,
    pub new_text: String,
}

/// Applies edits across multiple files atomically; rolls back every written file if any edit fails.
pub fn apply_multi_edit_atomic(workspace: Option<&str>, ops: &[MultiEditOp]) -> AppResult<Vec<(PathBuf, String, String)>> {
    if ops.is_empty() {
        return Err(AppError::msg("multi_edit_files requires at least one edit operation."));
    }
    let mut originals: HashMap<PathBuf, String> = HashMap::new();
    let mut staged: HashMap<PathBuf, String> = HashMap::new();

    for op in ops {
        let p = resolve_path(workspace, &op.path);
        if !originals.contains_key(&p) {
            let content = std::fs::read_to_string(&p)
                .map_err(|e| AppError::msg(format!("Cannot read {}: {e}", p.display())))?;
            originals.insert(p.clone(), content.clone());
            staged.insert(p.clone(), content);
        }
        let cur = staged.get_mut(&p).unwrap();
        if !cur.contains(&op.old_text) {
            return Err(AppError::msg(format!(
                "old_text not found in {} — atomic multi_edit aborted with zero changes.",
                p.display()
            )));
        }
        *cur = cur.replacen(&op.old_text, &op.new_text, 1);
    }

    let mut written: Vec<PathBuf> = Vec::new();
    let mut summary = Vec::new();
    for (p, new_content) in staged {
        let old_content = originals.get(&p).cloned().unwrap_or_default();
        if let Err(e) = std::fs::write(&p, &new_content) {
            for wp in written {
                if let Some(orig) = originals.get(&wp) {
                    let _ = std::fs::write(&wp, orig);
                }
            }
            return Err(AppError::msg(format!("Write failed for {} (rolled back): {e}", p.display())));
        }
        written.push(p.clone());
        summary.push((p, old_content, new_content));
    }
    Ok(summary)
}

fn resolve_path(workspace: Option<&str>, raw: &str) -> PathBuf {
    let p = PathBuf::from(raw);
    if p.is_absolute() {
        p
    } else if let Some(ws) = workspace.filter(|s| !s.trim().is_empty()) {
        Path::new(ws).join(p)
    } else {
        p
    }
}

// ============================================================================
// 4. WORKSPACE INDEXING, LSP DIAGNOSTICS, SYSTEM INSPECTION, WEB & SCREEN
// ============================================================================

pub fn index_project_summary(root: &str, max_files: usize) -> AppResult<String> {
    let root_p = Path::new(root);
    if !root_p.is_dir() {
        return Err(AppError::msg(format!("Not a directory: {root}")));
    }
    let mut by_ext: HashMap<String, usize> = HashMap::new();
    let mut files: Vec<String> = Vec::new();
    let mut total_bytes: u64 = 0;

    let walker = WalkBuilder::new(root_p)
        .hidden(true)
        .git_ignore(true)
        .max_depth(Some(5))
        .build();

    for entry in walker.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        if let Ok(m) = entry.metadata() {
            total_bytes += m.len();
        }
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("other")
            .to_lowercase();
        *by_ext.entry(ext).or_insert(0) += 1;
        if files.len() < max_files {
            if let Ok(rel) = p.strip_prefix(root_p) {
                files.push(rel.to_string_lossy().replace('\\', "/"));
            }
        }
    }

    let mut exts: Vec<(String, usize)> = by_ext.into_iter().collect();
    exts.sort_by(|a, b| b.1.cmp(&a.1));
    let ext_summary: Vec<String> = exts.into_iter().take(12).map(|(k, v)| format!(".{k}: {v}")).collect();

    Ok(format!(
        "Project Index: {root}\nTotal files scanned: {} | Size: {:.2} MB\nLanguages: {}\n\nSample tree:\n{}",
        files.len(),
        total_bytes as f64 / (1024.0 * 1024.0),
        ext_summary.join(", "),
        files.join("\n")
    ))
}

pub fn run_workspace_diagnostics(workspace: &str) -> String {
    let ws = Path::new(workspace);
    let mut reports = Vec::new();

    if ws.join("Cargo.toml").exists() {
        let mut c = Command::new("cargo");
        c.args(["check", "--message-format=short"]).current_dir(ws);
        #[cfg(windows)]
        c.creation_flags(CREATE_NO_WINDOW);
        if let Ok(out) = c.output() {
            let txt = format!(
                "{}{}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            );
            reports.push(format!(
                "[Rust cargo check (exit {})]\n{}",
                out.status.code().unwrap_or(-1),
                txt.chars().take(4000).collect::<String>()
            ));
        }
    }
    if ws.join("tsconfig.json").exists() {
        let mut c = if cfg!(windows) {
            let mut cmd = Command::new("cmd.exe");
            cmd.args(["/C", "npx tsc --noEmit"]);
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);
            cmd
        } else {
            let mut cmd = Command::new("npx");
            cmd.args(["tsc", "--noEmit"]);
            cmd
        };
        c.current_dir(ws);
        if let Ok(out) = c.output() {
            let txt = format!(
                "{}{}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            );
            reports.push(format!(
                "[TypeScript tsc --noEmit (exit {})]\n{}",
                out.status.code().unwrap_or(-1),
                if txt.trim().is_empty() {
                    "0 errors".into()
                } else {
                    txt.chars().take(4000).collect::<String>()
                }
            ));
        }
    }
    if reports.is_empty() {
        "No Cargo.toml or tsconfig.json detected in workspace root for diagnostics.".to_string()
    } else {
        reports.join("\n\n")
    }
}

pub fn inspect_windows_system_info(scope: &str) -> String {
    let mut sys = System::new_all();
    sys.refresh_all();
    let total_gb = sys.total_memory() as f64 / (1024.0 * 1024.0 * 1024.0);
    let used_gb = sys.used_memory() as f64 / (1024.0 * 1024.0 * 1024.0);
    let mut out = format!(
        "OS: {} {}\nHost: {}\nCPUs: {}\nMemory: {:.2} / {:.2} GB\n",
        System::name().unwrap_or_else(|| std::env::consts::OS.into()),
        System::os_version().unwrap_or_default(),
        System::host_name().unwrap_or_default(),
        sys.cpus().len(),
        used_gb,
        total_gb,
    );
    if scope.eq_ignore_ascii_case("processes") {
        let mut procs: Vec<(String, u64)> = sys
            .processes()
            .values()
            .map(|p| (p.name().to_string_lossy().to_string(), p.memory()))
            .collect();
        procs.sort_by(|a, b| b.1.cmp(&a.1));
        out.push_str("\nTop processes by memory:\n");
        for (name, mem) in procs.into_iter().take(20) {
            out.push_str(&format!("- {name}: {:.1} MB\n", mem as f64 / (1024.0 * 1024.0)));
        }
    }
    out
}

pub async fn web_fetch_readable(url: &str, max_chars: usize) -> AppResult<String> {
    let clean = url.trim();
    if !(clean.starts_with("http://") || clean.starts_with("https://")) {
        return Err(AppError::msg("URL must start with http:// or https://"));
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("KX3-Code/20.0")
        .build()?;
    let resp = client.get(clean).send().await?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(AppError::msg(format!("HTTP {}: {}", status.as_u16(), body.chars().take(300).collect::<String>())));
    }
    let stripped = strip_html_tags(&body);
    Ok(stripped.chars().take(max_chars).collect())
}

pub async fn web_search_ddg(query: &str, max_results: usize) -> AppResult<String> {
    let encoded: String = query
        .trim()
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => (b as char).to_string(),
            b' ' => "+".into(),
            other => format!("%{other:02X}"),
        })
        .collect();
    let url = format!("https://html.duckduckgo.com/html/?q={encoded}");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(18))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) KX3Code/20.0")
        .build()?;
    let html = client.get(&url).send().await?.text().await.unwrap_or_default();
    let link_re = Regex::new(r#"<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)</a>"#)
        .map_err(|e| AppError::msg(e.to_string()))?;
    let mut rows = Vec::new();
    for cap in link_re.captures_iter(&html).take(max_results.clamp(1, 12)) {
        let href = cap.get(1).map(|m| m.as_str()).unwrap_or("");
        let title = strip_html_tags(cap.get(2).map(|m| m.as_str()).unwrap_or(""));
        rows.push(format!("- {title}\n  {href}"));
    }
    if rows.is_empty() {
        Ok(format!("No web results parsed for '{query}'."))
    } else {
        Ok(rows.join("\n"))
    }
}

fn strip_html_tags(html: &str) -> String {
    let script_re = Regex::new(r"(?is)<(script|style|noscript)[^>]*>[\s\S]*?</(script|style|noscript)>").ok();
    let cleaned = match script_re {
        Some(re) => re.replace_all(html, " ").to_string(),
        None => html.to_string(),
    };
    let tag_re = Regex::new(r"(?s)<[^>]+>").ok();
    let no_tags = match tag_re {
        Some(re) => re.replace_all(&cleaned, " ").to_string(),
        None => cleaned,
    };
    no_tags.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn capture_screen_png() -> AppResult<PathBuf> {
    let dir = base_dir().join("attachments");
    std::fs::create_dir_all(&dir)?;
    let out_path = dir.join(format!("screen_{}.png", now_ms()));
    #[cfg(windows)]
    {
        let script = format!(
            "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size); $bmp.Save('{}', [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()",
            out_path.to_string_lossy().replace('\'', "''")
        );
        let mut c = Command::new("powershell.exe");
        c.args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script]);
        c.creation_flags(CREATE_NO_WINDOW);
        let status = c.status()?;
        if !status.success() || !out_path.exists() {
            return Err(AppError::msg("Windows screen capture failed."));
        }
        return Ok(out_path);
    }
    #[cfg(not(windows))]
    Err(AppError::msg("Screen capture is implemented for Windows hosts."))
}

// ============================================================================
// 5. SSH CONFIG DISCOVERY & KX3 CLOUD GATEWAY HEALTH CHECK
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshHostProfile {
    pub alias: String,
    pub host_name: String,
    pub user: Option<String>,
    pub port: u16,
    pub identity_file: Option<String>,
}

pub fn parse_ssh_config_str(raw: &str) -> Vec<SshHostProfile> {
    let mut out = Vec::new();
    let mut cur: Option<SshHostProfile> = None;
    for line in raw.lines() {
        let trimmed = line.split('#').next().unwrap_or("").trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let Some(key) = parts.next() else { continue };
        let val = parts.collect::<Vec<_>>().join(" ");
        if val.is_empty() {
            continue;
        }
        match key.to_lowercase().as_str() {
            "host" => {
                if let Some(prev) = cur.take() {
                    if !prev.alias.contains('*') && !prev.alias.contains('?') {
                        out.push(prev);
                    }
                }
                let alias = val.split_whitespace().next().unwrap_or("").to_string();
                cur = Some(SshHostProfile {
                    host_name: alias.clone(),
                    alias,
                    user: None,
                    port: 22,
                    identity_file: None,
                });
            }
            "hostname" => {
                if let Some(ref mut p) = cur {
                    p.host_name = val;
                }
            }
            "user" => {
                if let Some(ref mut p) = cur {
                    p.user = Some(val);
                }
            }
            "port" => {
                if let Some(ref mut p) = cur {
                    if let Ok(port) = val.parse::<u16>() {
                        p.port = port;
                    }
                }
            }
            "identityfile" => {
                if let Some(ref mut p) = cur {
                    p.identity_file = Some(val);
                }
            }
            _ => {}
        }
    }
    if let Some(last) = cur {
        if !last.alias.contains('*') && !last.alias.contains('?') {
            out.push(last);
        }
    }
    out
}

pub fn list_ssh_profiles() -> Vec<SshHostProfile> {
    let Some(home) = dirs::home_dir() else {
        return vec![];
    };
    let path = home.join(".ssh").join("config");
    std::fs::read_to_string(path)
        .map(|s| parse_ssh_config_str(&s))
        .unwrap_or_default()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GatewayHealthReport {
    pub ok: bool,
    pub url: String,
    pub version: Option<String>,
    pub message: String,
}

pub async fn check_kx3_gateway_health(settings: &AppSettings) -> GatewayHealthReport {
    let base = settings.sharing.gateway_url.trim().trim_end_matches('/');
    if base.is_empty() {
        return GatewayHealthReport {
            ok: false,
            url: String::new(),
            version: None,
            message: "Gateway URL is empty.".into(),
        };
    }
    let url = format!("{base}/health");
    let client = match reqwest::Client::builder().timeout(Duration::from_secs(10)).build() {
        Ok(c) => c,
        Err(e) => {
            return GatewayHealthReport {
                ok: false,
                url,
                version: None,
                message: e.to_string(),
            }
        }
    };
    match client.get(&url).send().await {
        Ok(r) if r.status().is_success() => {
            let v = r.json::<Value>().await.unwrap_or(Value::Null);
            let ver = v.get("version").and_then(|x| x.as_str()).map(String::from);
            GatewayHealthReport {
                ok: true,
                url,
                version: ver.clone(),
                message: format!("KX3 Cloud Gateway reachable ({})", ver.unwrap_or_else(|| "ok".into())),
            }
        }
        Ok(r) => GatewayHealthReport {
            ok: false,
            url,
            version: None,
            message: format!("Gateway returned HTTP {}", r.status().as_u16()),
        },
        Err(e) => GatewayHealthReport {
            ok: false,
            url,
            version: None,
            message: format!("Gateway unreachable: {e}"),
        },
    }
}

// ============================================================================
// 6. 1M CONTEXT TOKEN ESTIMATION & COMPACTION HELPER
// ============================================================================

/// Fast ~4 chars/token estimator for budgeting history & auto-compaction on 200k–1M windows.
pub fn estimate_text_tokens(text: &str) -> u64 {
    ((text.len() as f64) / 3.8).ceil() as u64
}

/// Computes dynamic tool-output character budget (scales up to 96 KB for 1M context models).
pub fn tool_output_char_budget(context_window: u64) -> usize {
    if context_window >= 1_000_000 {
        96_000
    } else if context_window >= 400_000 {
        48_000
    } else {
        24_000
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dpapi_roundtrip_encrypts_and_decrypts() {
        let secret = "sk-kx3-test-secret-12345";
        let enc = dpapi_encrypt(secret);
        #[cfg(windows)]
        assert!(enc.starts_with(DPAPI_PREFIX));
        assert_eq!(dpapi_decrypt(&enc), secret);
    }

    #[test]
    fn hash_patch_relocates_within_fuzzy_window() {
        let src = "fn a() {}\nfn b() {\n    let x = 1;\n    let y = 2;\n}\n";
        let h_start = line_hash_4("    let x = 1;");
        let h_end = line_hash_4("    let y = 2;");
        // Deliberately shift line numbers by +2 to prove fuzzy relocation works!
        let patched = apply_hash_patch(src, 5, &h_start, 6, &h_end, "    let x = 10;\n    let y = 20;")
            .expect("fuzzy hash patch");
        assert!(patched.contains("let x = 10;"));
        assert!(patched.contains("let y = 20;"));
        assert!(!patched.contains("let x = 1;"));
    }

    #[test]
    fn multi_edit_rolls_back_atomically_on_missing_match() {
        let dir = std::env::temp_dir().join(format!("kx3_me_{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let f1 = dir.join("a.txt");
        let f2 = dir.join("b.txt");
        std::fs::write(&f1, "hello world\n").unwrap();
        std::fs::write(&f2, "foo bar\n").unwrap();

        let err = apply_multi_edit_atomic(
            Some(&dir.to_string_lossy()),
            &[
                MultiEditOp { path: "a.txt".into(), old_text: "hello".into(), new_text: "hi".into() },
                MultiEditOp { path: "b.txt".into(), old_text: "NONEXISTENT".into(), new_text: "baz".into() },
            ],
        );
        assert!(err.is_err());
        assert_eq!(std::fs::read_to_string(&f1).unwrap(), "hello world\n");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_ssh_config_hosts_and_budgets_1m_tools() {
        let cfg = "\nHost prod-box\n  HostName 10.0.0.5\n  User ubuntu\n  Port 2222\nHost *\n  ServerAliveInterval 60\n";
        let list = parse_ssh_config_str(cfg);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].alias, "prod-box");
        assert_eq!(list[0].port, 2222);
        assert_eq!(tool_output_char_budget(1_050_000), 96_000);
        assert_eq!(tool_output_char_budget(200_000), 24_000);
    }
}
