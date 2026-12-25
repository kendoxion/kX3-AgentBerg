use crate::antigravity::{
    ActiveScheduleTimer, AgentBusMessage, AntigravityEngine, ArtifactDetail, SubagentDefinition,
};
use crate::cli_providers::{self, CliInstallResult, CliProviderStatus};
use crate::db::{
    now_ms, AttachmentItem, Database, FileRevisionEntity, MemoryEntity, MessageEntity,
    ProjectEntity, ScheduledTask, SnapshotEntry, ThreadEntity, ThreadSearchHit, TierListEntity,
    UsageStats,
};
use crate::error::{AppError, AppResult};
use crate::extensions::{
    self, AntigravityImportReport, ExtensionsStateFile, MarketplaceItem, PluginItem, SkillDetail,
    SkillItem,
};
use crate::extras_store::{
    self, FileDataUrlResult, GitHubRepoFeed, SecretEntry, WorkflowDefinition, WorkspaceFileMatch,
};
use crate::git::{self, GitSummary};
use crate::llm::{self, HarnessCoordinator, ModelInfo, ProviderTestResult};
use crate::mcp::{McpConnectReport, McpManager, McpServerConfig, McpServerState};
use crate::pty::{PtyManager, PtySpawnResult};
use crate::remote::RemoteServerManager;
use crate::settings::{find_legacy_kx3_userdata_dir, AppSettings, HeaderEntry, ProviderProfile};
use crate::updater::{self, UpdateCheckResult};
use kx3_remote_protocol::{
    ArtifactSummary, AskUserAnswer, AskUserPrompt, BackgroundTaskInfo, RemoteHostStatus, StepItem,
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use sysinfo::System;
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub struct AppState {
    pub db: Arc<Database>,
    pub pty: Arc<PtyManager>,
    pub harness: Arc<HarnessCoordinator>,
    pub mcp: Arc<McpManager>,
    pub antigravity: Arc<AntigravityEngine>,
    pub remote: Arc<RemoteServerManager>,
}

// ---- Settings Commands ----

#[tauri::command]
pub fn settings_get(state: State<'_, AppState>) -> AppResult<AppSettings> {
    state.db.get_settings()
}

#[tauri::command]
pub fn settings_save(state: State<'_, AppState>, settings: AppSettings) -> AppResult<AppSettings> {
    state.db.save_settings(&settings)
}

#[tauri::command]
pub fn settings_restore_defaults(state: State<'_, AppState>) -> AppResult<AppSettings> {
    state.db.restore_default_settings()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyImportReport {
    pub imported_providers: usize,
    pub imported_projects: usize,
    pub imported_threads: usize,
    pub imported_messages: usize,
    pub imported_memories: usize,
    pub imported_xp: u64,
    pub imported_requests: u64,
    pub message: String,
}

#[tauri::command]
pub fn settings_import_legacy_kx3(state: State<'_, AppState>) -> AppResult<LegacyImportReport> {
    let Some(user_dir) = find_legacy_kx3_userdata_dir() else {
        return Ok(LegacyImportReport {
            imported_providers: 0,
            imported_projects: 0,
            imported_threads: 0,
            imported_messages: 0,
            imported_memories: 0,
            imported_xp: 0,
            imported_requests: 0,
            message: "No Electron InvokerKX3 userdata directory found (%APPDATA%\\invokerkx3-desktop).".into(),
        });
    };

    let mut current = state.db.get_settings()?;
    let mut imported_providers = 0usize;
    let mut imported_xp = 0u64;
    let mut imported_requests = 0u64;

    let settings_path = user_dir.join("settings.json");
    if settings_path.exists() {
        let raw = std::fs::read_to_string(&settings_path)?;
        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) {
            // 1. Import Dota Profile XP & Total Requests (keep higher of current vs Electron)
            if let Some(prof) = parsed.get("profile") {
                let reqs = prof.get("totalRequests").and_then(|v| v.as_u64()).unwrap_or(0);
                let xp = prof.get("totalXp").and_then(|v| v.as_u64()).unwrap_or(0);
                if xp > current.profile.total_xp {
                    current.profile.total_xp = xp;
                    imported_xp = xp;
                }
                if reqs > current.profile.total_requests {
                    current.profile.total_requests = reqs;
                    imported_requests = reqs;
                }
            }

            // 2. Import ALL built-in AND custom providers (kaminet, SALGR, etc.)
            if let Some(arr) = parsed.get("providers").and_then(|v| v.as_array()) {
                for item in arr {
                    let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("").trim();
                    if id.is_empty() {
                        continue;
                    }
                    let name = item.get("name").and_then(|v| v.as_str()).unwrap_or(id);
                    let format = item.get("format").and_then(|v| v.as_str()).unwrap_or("OPENAI");
                    let base_url = item.get("baseUrl").and_then(|v| v.as_str()).unwrap_or("");
                    let api_key = item.get("apiKey").and_then(|v| v.as_str()).unwrap_or("");
                    let usable_key = if api_key.starts_with("enc:") || api_key.starts_with("dpapi") || api_key.starts_with("aes:") {
                        ""
                    } else {
                        api_key
                    };
                    let extra_headers: Vec<HeaderEntry> = item
                        .get("extraHeaders")
                        .and_then(|v| v.as_array())
                        .map(|list| {
                            list.iter()
                                .filter_map(|h| {
                                    Some(HeaderEntry {
                                        name: h.get("name")?.as_str()?.to_string(),
                                        value: h.get("value")?.as_str()?.to_string(),
                                    })
                                })
                                .collect()
                        })
                        .unwrap_or_default();

                    if let Some(target) = current.providers.iter_mut().find(|p| p.id == id) {
                        if !base_url.is_empty() {
                            target.base_url = base_url.to_string();
                        }
                        if !usable_key.is_empty() {
                            target.api_key = usable_key.to_string();
                            target.enabled = true;
                        }
                        imported_providers += 1;
                    } else {
                        let mapped_fmt = match format {
                            "LOCAL_GGUF" => "LOCAL_OPENAI",
                            other => other,
                        };
                        current.providers.push(ProviderProfile {
                            id: id.to_string(),
                            name: name.to_string(),
                            format: mapped_fmt.to_string(),
                            base_url: base_url.to_string(),
                            api_key: usable_key.to_string(),
                            enabled: true,
                            default_model: "gpt-6.3-astra".to_string(),
                            extra_headers,
                            binary_path: String::new(),
                            home_path: String::new(),
                            launch_args: vec![],
                            usage_access: true,
                        });
                        imported_providers += 1;
                    }
                }
            }

            // 3. Import Cloud Gateway & Network settings
            if let Some(gw) = parsed.pointer("/cloud/baseUrl").and_then(|v| v.as_str()) {
                if !gw.is_empty() {
                    current.sharing.gateway_url = gw.to_string();
                    if let Some(gw_prov) = current.providers.iter_mut().find(|p| p.id == "kx3ag-cloud-gateway") {
                        gw_prov.base_url = format!("{}/v1", gw.trim_end_matches('/'));
                        if parsed.pointer("/cloud/enabled").and_then(|v| v.as_bool()).unwrap_or(false) {
                            gw_prov.enabled = true;
                        }
                    }
                }
            }
            if let Some(proxy) = parsed.pointer("/network/proxyUrl").and_then(|v| v.as_str()) {
                current.sharing.proxy_url = proxy.to_string();
            }
        }
    }

    state.db.save_settings(&current)?;

    // 4. Import projects, threads, messages, and memories from assistant.db
    let legacy_db = user_dir.join("assistant.db");
    let (imported_projects, imported_threads, imported_messages, imported_memories) =
        state.db.import_legacy_assistant_db(&legacy_db)?;

    Ok(LegacyImportReport {
        imported_providers,
        imported_projects,
        imported_threads,
        imported_messages,
        imported_memories,
        imported_xp,
        imported_requests,
        message: format!(
            "Imported from Electron KX3: {imported_providers} providers, {imported_projects} workspaces, {imported_threads} threads, {imported_messages} messages, {imported_memories} memories, {imported_xp} XP."
        ),
    })
}

// ---- Projects Commands ----

#[tauri::command]
pub fn projects_list(state: State<'_, AppState>) -> AppResult<Vec<ProjectEntity>> {
    state.db.list_projects()
}

#[tauri::command]
pub fn projects_pick_and_add(state: State<'_, AppState>) -> AppResult<Option<ProjectEntity>> {
    let picked = rfd::FileDialog::new()
        .set_title("Select Workspace Folder")
        .pick_folder();
    match picked {
        Some(dir) => Ok(Some(state.db.add_project_path(&dir.to_string_lossy())?)),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn projects_add_path(state: State<'_, AppState>, path: String) -> AppResult<ProjectEntity> {
    state.db.add_project_path(&path)
}

#[tauri::command]
pub fn projects_remove(state: State<'_, AppState>, project_id: String) -> AppResult<()> {
    state.db.remove_project(&project_id)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPatch {
    pub name: Option<String>,
    pub pinned: Option<bool>,
    pub archived: Option<bool>,
}

#[tauri::command]
pub fn projects_update(
    state: State<'_, AppState>,
    project_id: String,
    patch: ProjectPatch,
) -> AppResult<ProjectEntity> {
    state.db.update_project(&project_id, patch.name, patch.pinned, patch.archived)
}

// ---- Threads & Messages Commands ----

#[tauri::command]
pub fn threads_list(state: State<'_, AppState>, include_archived: bool) -> AppResult<Vec<ThreadEntity>> {
    state.db.list_threads(include_archived)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadCreateInput {
    pub project_id: Option<String>,
    pub title: Option<String>,
    pub provider_id: Option<String>,
    pub model_id: Option<String>,
    pub harness_mode: Option<String>,
    pub permission_mode: Option<String>,
    pub reasoning_effort: Option<String>,
    pub agent_id: Option<String>,
}

#[tauri::command]
pub fn threads_create(state: State<'_, AppState>, input: ThreadCreateInput) -> AppResult<ThreadEntity> {
    state.db.create_thread(
        input.project_id,
        input.title,
        input.provider_id,
        input.model_id,
        input.harness_mode,
        input.permission_mode,
        input.reasoning_effort,
        input.agent_id,
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadPatch {
    pub title: Option<String>,
    #[serde(default)]
    pub project_id: Option<Option<String>>,
    #[serde(default)]
    pub provider_id: Option<Option<String>>,
    #[serde(default)]
    pub model_id: Option<Option<String>>,
    pub harness_mode: Option<String>,
    pub permission_mode: Option<String>,
    pub reasoning_effort: Option<String>,
    pub agent_id: Option<String>,
    pub settled: Option<bool>,
    pub pinned: Option<bool>,
    pub archived: Option<bool>,
}

#[tauri::command]
pub fn threads_update(
    state: State<'_, AppState>,
    thread_id: String,
    patch: ThreadPatch,
) -> AppResult<ThreadEntity> {
    state.db.update_thread(
        &thread_id,
        patch.title,
        patch.project_id,
        patch.provider_id,
        patch.model_id,
        patch.harness_mode,
        patch.permission_mode,
        patch.reasoning_effort,
        patch.agent_id,
        patch.settled,
        patch.pinned,
        patch.archived,
    )
}

#[tauri::command]
pub fn threads_delete(state: State<'_, AppState>, thread_id: String) -> AppResult<()> {
    state.harness.cancel(&thread_id);
    state.db.delete_thread(&thread_id)
}

#[tauri::command]
pub fn threads_messages(state: State<'_, AppState>, thread_id: String) -> AppResult<Vec<MessageEntity>> {
    state.db.list_messages(&thread_id)
}

#[tauri::command]
pub fn threads_search(state: State<'_, AppState>, query: String) -> AppResult<Vec<ThreadSearchHit>> {
    state.db.search_threads(&query)
}

// ---- Chat / LLM Commands ----

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSendInput {
    pub thread_id: String,
    pub content: String,
    #[serde(default)]
    pub attachments: Vec<AttachmentItem>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSendAck {
    pub user_message_id: String,
    pub assistant_message_id: String,
}

#[tauri::command]
pub async fn chat_send(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ChatSendInput,
) -> AppResult<ChatSendAck> {
    let now = now_ms();
    let user_id = Uuid::new_v4().to_string();
    let assistant_id = Uuid::new_v4().to_string();

    let user_msg = MessageEntity {
        id: user_id.clone(),
        thread_id: input.thread_id.clone(),
        role: "user".into(),
        content: input.content,
        reasoning: None,
        status: "complete".into(),
        error_text: None,
        model_id: None,
        tool_calls: vec![],
        attachments: input.attachments,
        prompt_tokens: None,
        completion_tokens: None,
        created_at: now,
        finished_at: Some(now),
    };
    state.db.insert_message(&user_msg)?;
    // Award +500 Dota Tier XP per request (matching InvokerKX3 progression)
    let _ = state.db.record_user_request(500);

    let assistant_msg = MessageEntity {
        id: assistant_id.clone(),
        thread_id: input.thread_id.clone(),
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
    };
    state.db.insert_message(&assistant_msg)?;

    let db = Arc::clone(&state.db);
    let harness = Arc::clone(&state.harness);
    let mcp = Arc::clone(&state.mcp);
    let ag = Arc::clone(&state.antigravity);
    let tid = input.thread_id;
    let aid = assistant_id.clone();

    tauri::async_runtime::spawn(async move {
        llm::run_agent_turn(app, db, harness, mcp, Some(ag), tid, aid).await;
    });

    Ok(ChatSendAck {
        user_message_id: user_id,
        assistant_message_id: assistant_id,
    })
}

#[tauri::command]
pub fn chat_cancel(state: State<'_, AppState>, thread_id: String) -> AppResult<()> {
    state.harness.cancel(&thread_id);
    Ok(())
}

#[tauri::command]
pub fn chat_resolve_approval(
    state: State<'_, AppState>,
    approval_id: String,
    approved: bool,
) -> AppResult<()> {
    state.harness.resolve_approval(&approval_id, approved);
    Ok(())
}

#[tauri::command]
pub async fn llm_list_models(
    state: State<'_, AppState>,
    provider_id: String,
) -> AppResult<Vec<ModelInfo>> {
    let settings = state.db.get_settings()?;
    let provider = settings
        .providers
        .iter()
        .find(|p| p.id == provider_id)
        .cloned()
        .ok_or_else(|| AppError::msg("Provider not found"))?;
    llm::list_models(&settings, &provider).await
}

#[tauri::command]
pub async fn llm_test_provider(
    state: State<'_, AppState>,
    provider_id: String,
) -> AppResult<ProviderTestResult> {
    let settings = state.db.get_settings()?;
    let provider = settings
        .providers
        .iter()
        .find(|p| p.id == provider_id)
        .cloned()
        .ok_or_else(|| AppError::msg("Provider not found"))?;
    if provider.format == "CLAUDE_CLI" || provider.format == "CODEX_CLI" {
        let st = tokio::task::spawn_blocking(move || cli_providers::probe_cli_provider(&provider))
            .await
            .map_err(|e| AppError::msg(e.to_string()))?;
        return Ok(ProviderTestResult {
            ok: st.status == "ready",
            latency_ms: 0,
            message: st.message,
            model_count: st.models.len(),
        });
    }
    Ok(llm::test_provider(&settings, &provider).await)
}

// ---- Direct Claude Code CLI & Codex CLI Commands ----

#[tauri::command]
pub async fn cli_probe_all(state: State<'_, AppState>) -> AppResult<Vec<CliProviderStatus>> {
    let settings = state.db.get_settings()?;
    let cli_provs: Vec<_> = settings
        .providers
        .into_iter()
        .filter(|p| p.format == "CLAUDE_CLI" || p.format == "CODEX_CLI")
        .collect();
    let results = tokio::task::spawn_blocking(move || {
        cli_provs
            .iter()
            .map(cli_providers::probe_cli_provider)
            .collect::<Vec<_>>()
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?;
    Ok(results)
}

#[tauri::command]
pub async fn cli_probe_one(
    state: State<'_, AppState>,
    provider_id: String,
) -> AppResult<CliProviderStatus> {
    let settings = state.db.get_settings()?;
    let prov = settings
        .providers
        .into_iter()
        .find(|p| p.id == provider_id)
        .ok_or_else(|| AppError::msg("Provider not found"))?;
    tokio::task::spawn_blocking(move || cli_providers::probe_cli_provider(&prov))
        .await
        .map_err(|e| AppError::msg(e.to_string()))
}

#[tauri::command]
pub async fn cli_install(
    state: State<'_, AppState>,
    provider_id: String,
) -> AppResult<CliInstallResult> {
    let settings = state.db.get_settings()?;
    let prov = settings
        .providers
        .into_iter()
        .find(|p| p.id == provider_id)
        .ok_or_else(|| AppError::msg("Provider not found"))?;
    tokio::task::spawn_blocking(move || cli_providers::install_cli_provider(&prov))
        .await
        .map_err(|e| AppError::msg(e.to_string()))
}

#[tauri::command]
pub fn cli_start_signin(
    app: AppHandle,
    state: State<'_, AppState>,
    provider_id: String,
) -> AppResult<PtySpawnResult> {
    let settings = state.db.get_settings()?;
    let prov = settings
        .providers
        .into_iter()
        .find(|p| p.id == provider_id)
        .ok_or_else(|| AppError::msg("Provider not found"))?;
    cli_providers::start_cli_signin_pty(app, &state.pty, &prov)
}

#[tauri::command]
pub async fn cli_signout(
    state: State<'_, AppState>,
    provider_id: String,
) -> AppResult<CliProviderStatus> {
    let settings = state.db.get_settings()?;
    let prov = settings
        .providers
        .into_iter()
        .find(|p| p.id == provider_id)
        .ok_or_else(|| AppError::msg("Provider not found"))?;
    tokio::task::spawn_blocking(move || cli_providers::signout_cli_provider(&prov))
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

fn guess_mime_from_ext(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("svg") => "image/svg+xml",
        Some("json") => "application/json",
        Some("md") | Some("txt") | Some("rs") | Some("ts") | Some("tsx") | Some("js") | Some("py") => "text/plain",
        _ => "application/octet-stream",
    }
}

#[tauri::command]
pub fn chat_pick_attachments() -> AppResult<Vec<AttachmentItem>> {
    let Some(files) = rfd::FileDialog::new()
        .set_title("Attach Images or Files to Message")
        .pick_files()
    else {
        return Ok(vec![]);
    };

    let mut out = Vec::new();
    for path in files {
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("file")
            .to_string();
        let meta = std::fs::metadata(&path)?;
        let size_bytes = meta.len();
        let mime = guess_mime_from_ext(&path).to_string();
        let is_image = mime.starts_with("image/");

        let preview_data_url = if is_image && size_bytes <= 10_000_000 {
            std::fs::read(&path).ok().map(|bytes| {
                let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
                format!("data:{mime};base64,{b64}")
            })
        } else {
            None
        };

        let content_preview = if !is_image && size_bytes <= 128_000 {
            std::fs::read_to_string(&path).ok()
        } else {
            None
        };

        out.push(AttachmentItem {
            id: Uuid::new_v4().to_string(),
            name,
            path: path.to_string_lossy().to_string(),
            mime_type: mime,
            size_bytes,
            content_preview,
            preview_data_url,
        });
    }
    Ok(out)
}

#[tauri::command]
pub fn chat_save_clipboard_image(
    data_base64: String,
    mime_type: String,
    name: Option<String>,
) -> AppResult<AttachmentItem> {
    let clean_b64 = data_base64
        .split_once(";base64,")
        .map(|(_, r)| r)
        .unwrap_or(&data_base64)
        .trim();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(clean_b64)
        .map_err(|e| AppError::msg(format!("Invalid base64 image: {e}")))?;

    let ext = match mime_type.as_str() {
        "image/jpeg" | "image/jpg" => "jpg",
        "image/webp" => "webp",
        "image/gif" => "gif",
        _ => "png",
    };
    let id = Uuid::new_v4().to_string();
    let file_name = name
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| format!("paste-{}.{ext}", &id[..8]));

    let dir = dirs::data_local_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("AgentKX3-Tauri")
        .join("attachments");
    std::fs::create_dir_all(&dir)?;
    let dest = dir.join(format!("{id}.{ext}"));
    std::fs::write(&dest, &bytes)?;

    let preview_data_url = Some(format!("data:{mime_type};base64,{clean_b64}"));
    Ok(AttachmentItem {
        id,
        name: file_name,
        path: dest.to_string_lossy().to_string(),
        mime_type,
        size_bytes: bytes.len() as u64,
        content_preview: None,
        preview_data_url,
    })
}

// ---- Files & Revisions Commands ----

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
}

#[tauri::command]
pub fn fs_list_dir(dir_path: String) -> AppResult<Vec<FileEntry>> {
    let mut entries = Vec::new();
    for entry in std::fs::read_dir(&dir_path)?.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name == "node_modules" || name == ".git" || name == "target" {
            continue;
        }
        let meta = entry.metadata().ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        entries.push(FileEntry {
            name,
            path: p.to_string_lossy().to_string(),
            is_dir,
            size,
        });
    }
    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(entries)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileReadResult {
    pub content: String,
    pub lines: usize,
    pub size_bytes: usize,
}

#[tauri::command]
pub fn fs_read_file(file_path: String) -> AppResult<FileReadResult> {
    let p = Path::new(&file_path);
    let meta = std::fs::metadata(p)?;
    if meta.len() > 2_000_000 {
        return Err(AppError::msg("File exceeds 2 MB viewer limit."));
    }
    let content = std::fs::read_to_string(p)?;
    let lines = content.lines().count();
    let size_bytes = content.len();
    Ok(FileReadResult { content, lines, size_bytes })
}

#[tauri::command]
pub fn revisions_list(state: State<'_, AppState>, thread_id: String) -> AppResult<Vec<FileRevisionEntity>> {
    state.db.list_revisions(&thread_id)
}

#[tauri::command]
pub fn revisions_rollback(state: State<'_, AppState>, revision_id: String) -> AppResult<String> {
    state.db.rollback_revision(&revision_id)
}

// ---- Git Commands ----

#[tauri::command]
pub fn git_summary(cwd: String) -> GitSummary {
    git::get_summary(&cwd)
}

#[tauri::command]
pub fn git_diff(cwd: String, file_path: Option<String>, staged: bool) -> AppResult<String> {
    git::get_diff(&cwd, file_path.as_deref(), staged)
}

#[tauri::command]
pub fn git_commit(cwd: String, message: String, stage_all: bool) -> AppResult<String> {
    git::commit(&cwd, &message, stage_all)
}

#[tauri::command]
pub fn git_create_worktree(
    cwd: String,
    branch: String,
    target_dir: Option<String>,
) -> AppResult<String> {
    git::create_worktree(&cwd, &branch, target_dir.as_deref())
}

#[tauri::command]
pub fn git_remove_worktree(cwd: String, worktree_path: String) -> AppResult<()> {
    git::remove_worktree(&cwd, &worktree_path)
}

// ---- PTY Terminal Commands ----

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PtySpawnInput {
    pub cwd: Option<String>,
    pub shell: Option<String>,
    pub cols: u16,
    pub rows: u16,
}

#[tauri::command]
pub fn pty_spawn(
    app: AppHandle,
    state: State<'_, AppState>,
    input: PtySpawnInput,
) -> AppResult<PtySpawnResult> {
    state.pty.spawn(app, input.cwd, input.shell, input.cols, input.rows)
}

#[tauri::command]
pub fn pty_write(state: State<'_, AppState>, session_id: String, data: String) -> AppResult<()> {
    state.pty.write(&session_id, &data)
}

#[tauri::command]
pub fn pty_resize(state: State<'_, AppState>, session_id: String, cols: u16, rows: u16) -> AppResult<()> {
    state.pty.resize(&session_id, cols, rows)
}

#[tauri::command]
pub fn pty_kill(state: State<'_, AppState>, session_id: String) -> AppResult<()> {
    state.pty.kill(&session_id)
}

// ---- Snapshots, Scheduled Tasks, Memories, Diagnostics ----

#[tauri::command]
pub fn snapshots_list(state: State<'_, AppState>) -> AppResult<Vec<SnapshotEntry>> {
    state.db.list_snapshots()
}

#[tauri::command]
pub fn snapshots_create(
    state: State<'_, AppState>,
    project_id: Option<String>,
    thread_id: Option<String>,
    name: String,
) -> AppResult<SnapshotEntry> {
    state.db.create_snapshot(project_id, thread_id, name)
}

#[tauri::command]
pub fn snapshots_delete(state: State<'_, AppState>, snapshot_id: String) -> AppResult<()> {
    state.db.delete_snapshot(&snapshot_id)
}

#[tauri::command]
pub fn scheduled_tasks_list(state: State<'_, AppState>) -> AppResult<Vec<ScheduledTask>> {
    state.db.list_scheduled_tasks()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertTaskInput {
    pub id: Option<String>,
    pub name: String,
    pub prompt: String,
    pub cron: String,
    pub project_id: Option<String>,
    pub enabled: bool,
}

#[tauri::command]
pub fn scheduled_tasks_upsert(
    state: State<'_, AppState>,
    task: UpsertTaskInput,
) -> AppResult<ScheduledTask> {
    state.db.upsert_scheduled_task(
        task.id,
        task.name,
        task.prompt,
        task.cron,
        task.project_id,
        task.enabled,
    )
}

#[tauri::command]
pub fn scheduled_tasks_delete(state: State<'_, AppState>, task_id: String) -> AppResult<()> {
    state.db.delete_scheduled_task(&task_id)
}

#[tauri::command]
pub async fn scheduled_tasks_run_now(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
) -> AppResult<String> {
    let task = state
        .db
        .get_scheduled_task(&task_id)?
        .ok_or_else(|| AppError::msg("Scheduled task not found"))?;
    let settings = state.db.get_settings()?;
    // Release 6733 fix: scheduled tasks inherit configured default provider/model & effort instead of hidden defaults
    let (sched_prov, sched_model) = if let Some(ref spec) = settings.new_threads.model {
        if let Some((pid, mid)) = spec.split_once("::") {
            (Some(pid.to_string()), Some(mid.to_string()))
        } else {
            (settings.active_provider_id.clone(), Some(spec.clone()))
        }
    } else {
        (settings.active_provider_id.clone(), settings.active_model_id.clone())
    };
    let thread = state.db.create_thread(
        task.project_id.clone(),
        Some(format!("[Scheduled] {}", task.name)),
        sched_prov,
        sched_model,
        Some(settings.chat.default_harness_mode.clone()),
        Some(settings.new_threads.permissions.clone()),
        Some(settings.chat.default_reasoning_effort.clone()),
        Some(settings.active_agent_id.clone()),
    )?;
    let _ = state.db.touch_scheduled_task_run(&task_id);
    let _ = chat_send(
        app,
        state,
        ChatSendInput {
            thread_id: thread.id.clone(),
            content: task.prompt,
            attachments: vec![],
        },
    )
    .await?;
    Ok(thread.id)
}

#[tauri::command]
pub fn memories_list(state: State<'_, AppState>) -> AppResult<Vec<MemoryEntity>> {
    state.db.list_memories()
}

#[tauri::command]
pub fn memories_save(
    state: State<'_, AppState>,
    tier: String,
    title: String,
    content: String,
) -> AppResult<MemoryEntity> {
    state.db.save_memory(&tier, &title, &content)
}

#[tauri::command]
pub fn memories_delete(state: State<'_, AppState>, memory_id: String) -> AppResult<()> {
    state.db.delete_memory(&memory_id)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemDiagnostics {
    pub os: String,
    pub arch: String,
    pub cpu_count: usize,
    pub total_memory_mb: u64,
    pub used_memory_mb: u64,
    pub app_version: String,
    pub db_path: String,
    pub db_size_bytes: u64,
    pub git_version: Option<String>,
    pub node_version: Option<String>,
    pub rust_version: Option<String>,
    pub pwsh_available: bool,
}

fn probe_version(bin: &str, arg: &str) -> Option<String> {
    let mut cmd = Command::new(bin);
    cmd.arg(arg);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).lines().next().unwrap_or("").trim().to_string())
        .filter(|s| !s.is_empty())
}

#[tauri::command]
pub fn system_diagnostics(state: State<'_, AppState>) -> SystemDiagnostics {
    let mut sys = System::new_all();
    sys.refresh_memory();
    SystemDiagnostics {
        os: format!(
            "{} {}",
            System::name().unwrap_or_else(|| std::env::consts::OS.into()),
            System::os_version().unwrap_or_default()
        )
        .trim()
        .to_string(),
        arch: std::env::consts::ARCH.to_string(),
        cpu_count: sys.cpus().len(),
        total_memory_mb: sys.total_memory() / (1024 * 1024),
        used_memory_mb: sys.used_memory() / (1024 * 1024),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        db_path: state.db.db_path().to_string_lossy().to_string(),
        db_size_bytes: state.db.db_size_bytes(),
        git_version: probe_version("git", "--version"),
        node_version: probe_version("node", "--version"),
        rust_version: probe_version("rustc", "--version"),
        pwsh_available: crate::pty::which_exists("pwsh.exe") || crate::pty::which_exists("pwsh"),
    }
}

#[tauri::command]
pub fn system_usage_stats(state: State<'_, AppState>) -> AppResult<UsageStats> {
    state.db.usage_stats()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VacuumReport {
    pub reclaimed_bytes: u64,
    pub db_size_bytes: u64,
}

#[tauri::command]
pub fn maintenance_vacuum_db(state: State<'_, AppState>) -> AppResult<VacuumReport> {
    let (reclaimed_bytes, db_size_bytes) = state.db.vacuum()?;
    Ok(VacuumReport {
        reclaimed_bytes,
        db_size_bytes,
    })
}

#[tauri::command]
pub fn maintenance_clear_archived(state: State<'_, AppState>) -> AppResult<usize> {
    state.db.clear_archived_threads()
}

#[tauri::command]
pub fn shell_open_in_explorer(path: String) -> AppResult<()> {
    let target = if Path::new(&path).exists() {
        path
    } else {
        std::env::current_dir()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|_| ".".into())
    };
    #[cfg(windows)]
    {
        Command::new("explorer.exe").arg(&target).spawn()?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(&target).spawn()?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open").arg(&target).spawn()?;
    }
    Ok(())
}

// ---- Antigravity-style Skills, Plugins, Marketplace & Live MCP Commands ----

#[tauri::command]
pub fn skills_list(workspace: Option<String>) -> Vec<SkillItem> {
    extensions::list_skills(workspace.as_deref())
}

#[tauri::command]
pub fn skills_read(skill_id: String, workspace: Option<String>) -> AppResult<SkillDetail> {
    extensions::read_skill(&skill_id, workspace.as_deref())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSkillInput {
    pub name: String,
    pub description: String,
    pub body: String,
    pub scope: String, // "global" | "workspace"
    pub workspace: Option<String>,
}

#[tauri::command]
pub fn skills_save(app: AppHandle, input: SaveSkillInput) -> AppResult<SkillItem> {
    let item = extensions::create_or_update_skill(
        &input.name,
        &input.description,
        &input.body,
        &input.scope,
        input.workspace.as_deref(),
    )?;
    let _ = app.emit("extensions:updated", ());
    Ok(item)
}

#[tauri::command]
pub fn skills_toggle(app: AppHandle, skill_id: String, enabled: bool) -> AppResult<()> {
    extensions::toggle_skill(&skill_id, enabled)?;
    let _ = app.emit("extensions:updated", ());
    Ok(())
}

#[tauri::command]
pub fn skills_delete(app: AppHandle, skill_id: String, workspace: Option<String>) -> AppResult<()> {
    extensions::delete_skill(&skill_id, workspace.as_deref())?;
    let _ = app.emit("extensions:updated", ());
    Ok(())
}

#[tauri::command]
pub fn plugins_list(workspace: Option<String>) -> Vec<PluginItem> {
    extensions::list_plugins(workspace.as_deref())
}

#[tauri::command]
pub fn plugins_toggle(app: AppHandle, plugin_id: String, enabled: bool) -> AppResult<()> {
    extensions::toggle_plugin(&plugin_id, enabled)?;
    let _ = app.emit("extensions:updated", ());
    Ok(())
}

#[tauri::command]
pub fn plugins_install(
    app: AppHandle,
    preset_id: String,
    workspace: Option<String>,
) -> AppResult<PluginItem> {
    let pl = extensions::install_marketplace_plugin(&preset_id, workspace.as_deref())?;
    let _ = app.emit("extensions:updated", ());
    Ok(pl)
}

#[tauri::command]
pub fn plugins_uninstall(app: AppHandle, plugin_id: String) -> AppResult<()> {
    extensions::uninstall_plugin(&plugin_id)?;
    let _ = app.emit("extensions:updated", ());
    Ok(())
}

#[tauri::command]
pub fn marketplace_list(workspace: Option<String>) -> Vec<MarketplaceItem> {
    extensions::marketplace_catalog(workspace.as_deref())
}

#[tauri::command]
pub fn extensions_get_state() -> ExtensionsStateFile {
    extensions::load_extensions_state()
}

#[tauri::command]
pub fn extensions_set_sync_antigravity(
    app: AppHandle,
    enabled: bool,
) -> AppResult<ExtensionsStateFile> {
    let st = extensions::set_sync_antigravity(enabled)?;
    let _ = app.emit("extensions:updated", ());
    Ok(st)
}

#[tauri::command]
pub fn extensions_import_antigravity(
    app: AppHandle,
    workspace: Option<String>,
) -> AppResult<AntigravityImportReport> {
    let rep = extensions::import_from_antigravity(workspace.as_deref())?;
    let _ = app.emit("extensions:updated", ());
    Ok(rep)
}

#[tauri::command]
pub fn mcp_list_servers(state: State<'_, AppState>, workspace: Option<String>) -> Vec<McpServerState> {
    state.mcp.list_servers(workspace.as_deref())
}

#[tauri::command]
pub async fn mcp_upsert_server(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    config: McpServerConfig,
    auto_connect: bool,
    workspace: Option<String>,
) -> AppResult<McpServerState> {
    state.mcp.upsert_server_config(&name, &config)?;
    let slug = extensions::sanitize_slug(&name);
    let res = if auto_connect && !config.disabled {
        state
            .mcp
            .connect_server(&slug, workspace.as_deref())
            .await
            .or_else(|_| {
                state
                    .mcp
                    .list_servers(workspace.as_deref())
                    .into_iter()
                    .find(|s| s.name == slug)
                    .ok_or_else(|| AppError::msg("Saved MCP server could not be loaded"))
            })?
    } else {
        state
            .mcp
            .list_servers(workspace.as_deref())
            .into_iter()
            .find(|s| s.name == slug)
            .ok_or_else(|| AppError::msg("Saved MCP server could not be loaded"))?
    };
    let _ = app.emit("extensions:updated", ());
    Ok(res)
}

#[tauri::command]
pub async fn mcp_remove_server(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
) -> AppResult<()> {
    state.mcp.remove_server(&name).await?;
    let _ = app.emit("extensions:updated", ());
    Ok(())
}

#[tauri::command]
pub async fn mcp_toggle_server(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    enabled: bool,
) -> AppResult<()> {
    state.mcp.toggle_server(&name, enabled).await?;
    let _ = app.emit("extensions:updated", ());
    Ok(())
}

#[tauri::command]
pub async fn mcp_connect_server(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    workspace: Option<String>,
) -> AppResult<McpServerState> {
    let res = state.mcp.connect_server(&name, workspace.as_deref()).await;
    let _ = app.emit("extensions:updated", ());
    res
}

#[tauri::command]
pub async fn mcp_disconnect_server(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
) -> AppResult<()> {
    state.mcp.disconnect_server(&name).await;
    let _ = app.emit("extensions:updated", ());
    Ok(())
}

#[tauri::command]
pub async fn mcp_oauth_signin(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    workspace: Option<String>,
) -> AppResult<McpServerState> {
    let res = state.mcp.oauth_signin_server(&name, workspace.as_deref()).await;
    let _ = app.emit("extensions:updated", ());
    res
}

#[tauri::command]
pub async fn mcp_oauth_signout(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    workspace: Option<String>,
) -> AppResult<()> {
    let res = state.mcp.oauth_signout_server(&name, workspace.as_deref()).await;
    let _ = app.emit("extensions:updated", ());
    res
}

#[tauri::command]
pub async fn mcp_set_http_auth(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    header_name: String,
    header_value: String,
    workspace: Option<String>,
) -> AppResult<McpServerState> {
    let res = state
        .mcp
        .set_http_auth_header(&name, &header_name, &header_value, workspace.as_deref())
        .await;
    let _ = app.emit("extensions:updated", ());
    res
}

#[tauri::command]
pub fn mcp_set_auto_connect(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    enabled: bool,
) -> AppResult<()> {
    state.mcp.set_server_auto_connect(&name, enabled)?;
    let _ = app.emit("extensions:updated", ());
    Ok(())
}

#[tauri::command]
pub fn mcp_set_auto_connect_on_prompt(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> AppResult<ExtensionsStateFile> {
    let st = state.mcp.set_auto_connect_on_prompt(enabled)?;
    let _ = app.emit("extensions:updated", ());
    Ok(st)
}

#[tauri::command]
pub async fn mcp_reconnect_saved(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace: Option<String>,
) -> AppResult<Vec<String>> {
    let connected = state.mcp.reconnect_saved_servers(workspace.as_deref()).await;
    if !connected.is_empty() {
        let _ = app.emit("extensions:updated", ());
    }
    Ok(connected)
}

#[tauri::command]
pub async fn mcp_auto_connect(
    app: AppHandle,
    state: State<'_, AppState>,
    spec: String,
    name: Option<String>,
    env: Option<HashMap<String, String>>,
    workspace: Option<String>,
) -> AppResult<McpConnectReport> {
    let rep = state
        .mcp
        .auto_connect_from_spec(&spec, name.as_deref(), env, workspace.as_deref())
        .await?;
    let _ = app.emit("extensions:updated", ());
    Ok(rep)
}

#[tauri::command]
pub async fn mcp_call_tool(
    state: State<'_, AppState>,
    server_name: String,
    tool_name: String,
    arguments: Value,
    workspace: Option<String>,
) -> AppResult<String> {
    state
        .mcp
        .call_tool(&server_name, &tool_name, arguments, workspace.as_deref())
        .await
}

#[tauri::command]
pub fn mcp_read_raw_config(state: State<'_, AppState>) -> String {
    state.mcp.read_raw_config_json()
}

#[tauri::command]
pub fn mcp_save_raw_config(
    app: AppHandle,
    state: State<'_, AppState>,
    raw: String,
) -> AppResult<()> {
    state.mcp.save_raw_config_json(&raw)?;
    let _ = app.emit("extensions:updated", ());
    Ok(())
}

// ---- GitHub Releases Auto-Updater Commands ----

#[tauri::command]
pub async fn updater_check(state: State<'_, AppState>) -> AppResult<UpdateCheckResult> {
    let settings = state.db.get_settings()?;
    updater::check_for_update(&settings).await
}

#[tauri::command]
pub async fn updater_download(
    app: AppHandle,
    state: State<'_, AppState>,
    version: String,
    download_url: String,
) -> AppResult<String> {
    let settings = state.db.get_settings()?;
    updater::download_update(&app, &settings, &version, &download_url).await
}

#[tauri::command]
pub fn updater_restart_and_apply(app: AppHandle, staged_path: String) -> AppResult<()> {
    updater::restart_and_apply_update(&app, &staged_path)
}

#[tauri::command]
pub fn shell_open_url(url: String) -> AppResult<()> {
    let clean = url.trim();
    if !(clean.starts_with("https://") || clean.starts_with("http://")) {
        return Err(AppError::msg("Only http(s) URLs can be opened."));
    }
    crate::mcp::oauth::open_system_browser(clean)
}

// ---- T3 Code Full Parity: @file search, Image Preview, Secrets, Workflows, GitHub PRs/Issues ----

#[tauri::command]
pub fn fs_search_files(root: String, query: String, limit: Option<usize>) -> Vec<WorkspaceFileMatch> {
    extras_store::search_workspace_files(&root, &query, limit.unwrap_or(20))
}

#[tauri::command]
pub fn fs_read_file_data_url(file_path: String) -> AppResult<FileDataUrlResult> {
    extras_store::read_file_as_data_url(&file_path)
}

#[tauri::command]
pub fn secrets_list() -> Vec<SecretEntry> {
    extras_store::load_secrets()
}

#[tauri::command]
pub fn secrets_upsert(key: String, value: String, scope: String) -> AppResult<Vec<SecretEntry>> {
    extras_store::upsert_secret(key, value, scope)
}

#[tauri::command]
pub fn secrets_delete(key: String) -> AppResult<Vec<SecretEntry>> {
    extras_store::delete_secret(&key)
}

#[tauri::command]
pub fn workflows_list() -> Vec<WorkflowDefinition> {
    extras_store::load_workflows()
}

#[tauri::command]
pub fn workflows_upsert(workflow: WorkflowDefinition) -> AppResult<Vec<WorkflowDefinition>> {
    extras_store::upsert_workflow(workflow)
}

#[tauri::command]
pub fn workflows_delete(workflow_id: String) -> AppResult<Vec<WorkflowDefinition>> {
    extras_store::delete_workflow(&workflow_id)
}

#[tauri::command]
pub async fn workflows_run(
    app: AppHandle,
    state: State<'_, AppState>,
    workflow_id: String,
    project_id: Option<String>,
) -> AppResult<String> {
    let wf = extras_store::load_workflows()
        .into_iter()
        .find(|w| w.id == workflow_id)
        .ok_or_else(|| AppError::msg("Workflow not found"))?;
    let settings = state.db.get_settings()?;
    let thread = state.db.create_thread(
        project_id,
        Some(format!("[Workflow] {}", wf.name)),
        settings.active_provider_id.clone(),
        settings.active_model_id.clone(),
        Some(wf.harness_mode.clone()),
        Some(settings.new_threads.permissions.clone()),
        Some(settings.chat.default_reasoning_effort.clone()),
        Some(settings.active_agent_id.clone()),
    )?;
    let skill_prefix: String = wf
        .skills
        .iter()
        .map(|s| format!("${s}"))
        .collect::<Vec<_>>()
        .join(" ");
    let prompt = if skill_prefix.is_empty() {
        wf.prompt_template
    } else {
        format!("{skill_prefix}\n\n{}", wf.prompt_template)
    };
    let _ = chat_send(
        app,
        state,
        ChatSendInput {
            thread_id: thread.id.clone(),
            content: prompt,
            attachments: vec![],
        },
    )
    .await?;
    Ok(thread.id)
}

#[tauri::command]
pub async fn github_repo_feed(
    state: State<'_, AppState>,
    cwd: String,
) -> AppResult<GitHubRepoFeed> {
    let settings = state.db.get_settings()?;
    Ok(extras_store::fetch_github_repo_feed(&settings, &cwd).await)
}

// ---- KX3 v20 Full Parity: Per-Project Skills/MCP, Thread Compaction, Subagents, Hooks, SSH, Gateway ----

#[tauri::command]
pub fn project_extensions_get(
    state: State<'_, AppState>,
    project_id: String,
) -> crate::db::ProjectExtensionsConfig {
    state.db.get_project_extensions(&project_id)
}

#[tauri::command]
pub fn project_extensions_list(
    state: State<'_, AppState>,
) -> AppResult<Vec<crate::db::ProjectExtensionsConfig>> {
    state.db.list_project_extensions()
}

#[tauri::command]
pub fn project_extensions_save(
    app: AppHandle,
    state: State<'_, AppState>,
    config: crate::db::ProjectExtensionsConfig,
) -> AppResult<crate::db::ProjectExtensionsConfig> {
    let saved = state.db.save_project_extensions(config)?;
    let _ = app.emit("extensions:updated", ());
    Ok(saved)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadCompactResult {
    pub removed: usize,
    pub remaining: usize,
}

#[tauri::command]
pub fn thread_compact(
    state: State<'_, AppState>,
    thread_id: String,
    keep_tail: Option<usize>,
) -> AppResult<ThreadCompactResult> {
    let (removed, remaining) = state
        .db
        .compact_thread_messages(&thread_id, keep_tail.unwrap_or(4))?;
    Ok(ThreadCompactResult { removed, remaining })
}

#[tauri::command]
pub fn subagents_list(
    state: State<'_, AppState>,
    thread_id: Option<String>,
) -> AppResult<Vec<crate::db::SubagentRunEntity>> {
    state.db.list_subagent_runs(thread_id.as_deref())
}

#[tauri::command]
pub fn hooks_list() -> Vec<crate::kx3_engine::HookRule> {
    crate::kx3_engine::load_hooks()
}

#[tauri::command]
pub fn hooks_upsert(rule: crate::kx3_engine::HookRule) -> AppResult<Vec<crate::kx3_engine::HookRule>> {
    crate::kx3_engine::upsert_hook(rule)
}

#[tauri::command]
pub fn hooks_delete(hook_id: String) -> AppResult<Vec<crate::kx3_engine::HookRule>> {
    crate::kx3_engine::delete_hook(&hook_id)
}

#[tauri::command]
pub fn ssh_list_profiles() -> Vec<crate::kx3_engine::SshHostProfile> {
    crate::kx3_engine::list_ssh_profiles()
}

#[tauri::command]
pub async fn gateway_check_health(
    state: State<'_, AppState>,
) -> AppResult<crate::kx3_engine::GatewayHealthReport> {
    let settings = state.db.get_settings()?;
    Ok(crate::kx3_engine::check_kx3_gateway_health(&settings).await)
}

// ---- Native Embedded WebView2 Child Browser & App-Wide Zoom ----

const BROWSER_PREVIEW_LABEL: &str = "kx3-browser-preview";

pub fn normalize_browser_url(raw: &str, search_engine: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return "https://www.google.com/".to_string();
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return trimmed.to_string();
    }
    let has_space = trimmed.contains(char::is_whitespace);
    let looks_local = trimmed.starts_with("localhost")
        || trimmed.starts_with("127.0.0.1")
        || trimmed.starts_with("[::1]");
    let looks_host = !has_space && (looks_local || trimmed.contains('.'));
    if looks_host {
        if looks_local {
            return format!("http://{trimmed}");
        }
        return format!("https://{trimmed}");
    }
    let encoded: String = trimmed
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            b' ' => "+".to_string(),
            other => format!("%{other:02X}"),
        })
        .collect();
    match search_engine {
        "duckduckgo" => format!("https://duckduckgo.com/?q={encoded}"),
        "searxng" => format!("https://searx.be/search?q={encoded}"),
        _ => format!("https://www.google.com/search?q={encoded}"),
    }
}

#[tauri::command]
pub fn browser_preview_sync(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    navigate: bool,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    zoom: f64,
    visible: bool,
) -> AppResult<String> {
    use tauri::{LogicalPosition, LogicalSize, Manager, Url, WebviewBuilder, WebviewUrl};

    let search_engine = state
        .db
        .get_settings()
        .map(|s| s.browser.search_engine)
        .unwrap_or_else(|_| "google".to_string());
    let normalized = normalize_browser_url(&url, &search_engine);
    let parsed = Url::parse(&normalized)
        .map_err(|e| AppError::msg(format!("Invalid URL '{normalized}': {e}")))?;

    let clamped_w = width.max(160.0);
    let clamped_h = height.max(120.0);
    let clamped_zoom = zoom.clamp(0.5, 2.5);

    if let Some(wv) = app.get_webview(BROWSER_PREVIEW_LABEL) {
        if !visible {
            let _ = wv.hide();
            return Ok(normalized);
        }
        let _ = wv.set_position(LogicalPosition::new(x, y));
        let _ = wv.set_size(LogicalSize::new(clamped_w, clamped_h));
        let _ = wv.set_zoom(clamped_zoom);
        if navigate {
            let _ = wv.navigate(parsed);
        }
        let _ = wv.show();
        return Ok(normalized);
    }

    if !visible {
        return Ok(normalized);
    }

    let main_window = app
        .get_window("main")
        .ok_or_else(|| AppError::msg("Main window not found"))?;
    let builder = WebviewBuilder::new(BROWSER_PREVIEW_LABEL, WebviewUrl::External(parsed));
    let wv = main_window
        .add_child(
            builder,
            LogicalPosition::new(x, y),
            LogicalSize::new(clamped_w, clamped_h),
        )
        .map_err(|e| AppError::msg(format!("Failed to attach embedded browser: {e}")))?;
    let _ = wv.set_zoom(clamped_zoom);
    Ok(normalized)
}

#[tauri::command]
pub fn browser_preview_eval(app: AppHandle, script: String) -> AppResult<()> {
    use tauri::Manager;
    if let Some(wv) = app.get_webview(BROWSER_PREVIEW_LABEL) {
        wv.eval(&script)
            .map_err(|e| AppError::msg(format!("Browser eval failed: {e}")))?;
    }
    Ok(())
}

#[tauri::command]
pub fn browser_preview_close(app: AppHandle) -> AppResult<()> {
    use tauri::Manager;
    if let Some(wv) = app.get_webview(BROWSER_PREVIEW_LABEL) {
        let _ = wv.close();
    }
    Ok(())
}

#[tauri::command]
pub fn app_set_zoom(app: AppHandle, zoom: f64) -> AppResult<f64> {
    use tauri::Manager;
    let clamped = zoom.clamp(0.6, 2.0);
    if let Some(wv) = app.get_webview("main") {
        wv.set_zoom(clamped)
            .map_err(|e| AppError::msg(format!("Failed to set app zoom: {e}")))?;
    } else if let Some(win) = app.get_webview_window("main") {
        win.set_zoom(clamped)
            .map_err(|e| AppError::msg(format!("Failed to set window zoom: {e}")))?;
    }
    Ok(clamped)
}

// ---- Antigravity Engine Commands (Artifacts + Proceed, Steps, Focus, AskUser, Tasks, Schedules, Swarm) ----

#[tauri::command]
pub fn antigravity_list_artifacts(
    state: State<'_, AppState>,
    thread_id: String,
) -> Vec<ArtifactSummary> {
    state.antigravity.list_artifacts(&thread_id)
}

#[tauri::command]
pub fn antigravity_read_artifact(
    state: State<'_, AppState>,
    thread_id: String,
    name: String,
) -> AppResult<ArtifactDetail> {
    state.antigravity.read_artifact(&thread_id, &name)
}

#[tauri::command]
pub fn antigravity_write_artifact(
    app: AppHandle,
    state: State<'_, AppState>,
    thread_id: String,
    name: String,
    content: String,
    summary: String,
    user_facing: Option<bool>,
    request_feedback: Option<bool>,
) -> AppResult<ArtifactSummary> {
    state.antigravity.write_artifact(
        Some(&app),
        &thread_id,
        &name,
        &content,
        &summary,
        user_facing.unwrap_or(true),
        request_feedback.unwrap_or(false),
    )
}

#[tauri::command]
pub fn antigravity_approve_artifact(
    app: AppHandle,
    state: State<'_, AppState>,
    thread_id: String,
    name: String,
) -> AppResult<ArtifactSummary> {
    state.antigravity.approve_artifact(Some(&app), &thread_id, &name)
}

#[tauri::command]
pub fn antigravity_get_steps(state: State<'_, AppState>, thread_id: String) -> Vec<StepItem> {
    state.antigravity.get_steps(&thread_id)
}

#[tauri::command]
pub fn antigravity_get_focus(state: State<'_, AppState>, thread_id: String) -> Option<String> {
    state.antigravity.get_focus(&thread_id)
}

#[tauri::command]
pub fn antigravity_list_pending_questions(
    state: State<'_, AppState>,
    thread_id: Option<String>,
) -> Vec<AskUserPrompt> {
    state
        .antigravity
        .list_pending_questions(thread_id.as_deref())
}

#[tauri::command]
pub fn antigravity_answer_question(
    app: AppHandle,
    state: State<'_, AppState>,
    request_id: String,
    answer: AskUserAnswer,
) -> bool {
    state
        .antigravity
        .answer_ask_user(Some(&app), &request_id, answer)
}

#[tauri::command]
pub fn antigravity_list_tasks(state: State<'_, AppState>) -> Vec<BackgroundTaskInfo> {
    state.antigravity.list_tasks()
}

#[tauri::command]
pub fn antigravity_spawn_task(
    app: AppHandle,
    state: State<'_, AppState>,
    thread_id: Option<String>,
    label: String,
    command: String,
    cwd: String,
) -> AppResult<BackgroundTaskInfo> {
    state
        .antigravity
        .spawn_background_task(Some(app), thread_id, label, command, cwd)
}

#[tauri::command]
pub fn antigravity_task_send_input(
    state: State<'_, AppState>,
    task_id: String,
    input: String,
) -> AppResult<()> {
    state.antigravity.send_task_input(&task_id, &input)
}

#[tauri::command]
pub fn antigravity_kill_task(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
) -> AppResult<BackgroundTaskInfo> {
    state.antigravity.kill_task(Some(&app), &task_id)
}

#[tauri::command]
pub fn antigravity_list_schedules(state: State<'_, AppState>) -> Vec<ActiveScheduleTimer> {
    state.antigravity.list_schedules()
}

#[tauri::command]
pub fn antigravity_create_schedule(
    app: AppHandle,
    state: State<'_, AppState>,
    thread_id: Option<String>,
    prompt: String,
    duration_seconds: Option<u64>,
    cron_expression: Option<String>,
) -> AppResult<ActiveScheduleTimer> {
    state.antigravity.create_schedule(
        &state.db,
        Some(app),
        thread_id,
        prompt,
        duration_seconds,
        cron_expression,
    )
}

#[tauri::command]
pub fn antigravity_list_subagent_defs(state: State<'_, AppState>) -> Vec<SubagentDefinition> {
    state.antigravity.list_subagent_defs()
}

#[tauri::command]
pub fn antigravity_list_agent_messages(
    state: State<'_, AppState>,
    thread_id: Option<String>,
) -> Vec<AgentBusMessage> {
    state
        .antigravity
        .list_agent_messages(thread_id.as_deref())
}

// ---- Rust Mobile Remote Server Commands ----

#[tauri::command]
pub fn remote_status(state: State<'_, AppState>) -> RemoteHostStatus {
    state.remote.status()
}

#[tauri::command]
pub async fn remote_start(
    state: State<'_, AppState>,
    bind_mode: String,
    port: u16,
) -> AppResult<RemoteHostStatus> {
    let mut settings = state.db.get_settings()?;
    settings.devices.allow_mobile_connect = bind_mode != "off";
    settings.devices.remote_bind_mode = bind_mode.clone();
    settings.devices.remote_port = port;
    state.db.save_settings(&settings)?;

    if bind_mode == "off" {
        state.remote.stop();
    } else {
        state.remote.start(&bind_mode, port).await?;
    }
    Ok(state.remote.status())
}

#[tauri::command]
pub fn remote_stop(state: State<'_, AppState>) -> AppResult<RemoteHostStatus> {
    state.remote.stop();
    let mut settings = state.db.get_settings()?;
    settings.devices.allow_mobile_connect = false;
    state.db.save_settings(&settings)?;
    Ok(state.remote.status())
}

#[tauri::command]
pub fn remote_rotate_pin(state: State<'_, AppState>) -> RemoteHostStatus {
    state.remote.rotate_pairing_pin();
    state.remote.status()
}

#[tauri::command]
pub fn remote_revoke_device(state: State<'_, AppState>, device_id: String) -> AppResult<RemoteHostStatus> {
    state.db.revoke_remote_device(&device_id)?;
    Ok(state.remote.status())
}

#[tauri::command]
pub fn remote_delete_device(state: State<'_, AppState>, device_id: String) -> AppResult<RemoteHostStatus> {
    state.db.delete_remote_device(&device_id)?;
    Ok(state.remote.status())
}

// ---- Model Auto-Icon Resolver & Disk Cache ----

#[tauri::command]
pub async fn model_icon_resolve(
    model_id: String,
    provider_format: Option<String>,
    base_url: Option<String>,
) -> crate::model_icons::ModelIconResult {
    crate::model_icons::resolve_model_icon(&crate::model_icons::ModelIconRequest {
        model_id,
        provider_format,
        base_url,
    })
    .await
}

#[tauri::command]
pub async fn model_icons_resolve_batch(
    items: Vec<crate::model_icons::ModelIconRequest>,
) -> Vec<crate::model_icons::ModelIconResult> {
    let mut out = Vec::with_capacity(items.len());
    for req in items.into_iter().take(48) {
        out.push(crate::model_icons::resolve_model_icon(&req).await);
    }
    out
}

#[tauri::command]
pub fn model_icons_clear_cache() -> AppResult<usize> {
    crate::model_icons::clear_icon_cache()
}

// ---- Universal Tier List Studio Commands ----

#[tauri::command]
pub fn tier_lists_list(state: State<'_, AppState>) -> AppResult<Vec<TierListEntity>> {
    state.db.list_tier_lists()
}

#[tauri::command]
pub fn tier_lists_upsert(
    app: AppHandle,
    state: State<'_, AppState>,
    id: Option<String>,
    title: String,
    category: String,
    data_json: String,
) -> AppResult<TierListEntity> {
    let saved = state.db.upsert_tier_list(id, title, category, data_json)?;
    let _ = app.emit("tier_list:updated", &saved);
    Ok(saved)
}

#[tauri::command]
pub fn tier_lists_delete(state: State<'_, AppState>, id: String) -> AppResult<()> {
    state.db.delete_tier_list(&id)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TierPickedImage {
    pub name: String,
    pub data_url: String,
}

#[tauri::command]
pub fn tier_lists_pick_images() -> AppResult<Vec<TierPickedImage>> {
    let Some(files) = rfd::FileDialog::new()
        .set_title("Add Images to Tier List")
        .add_filter("Images", &["png", "jpg", "jpeg", "webp", "gif", "svg"])
        .pick_files()
    else {
        return Ok(Vec::new());
    };
    let mut out = Vec::new();
    for path in files.into_iter().take(40) {
        let Ok(bytes) = std::fs::read(&path) else { continue };
        if bytes.len() > 6 * 1024 * 1024 {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("png")
            .to_lowercase();
        let mime = match ext.as_str() {
            "jpg" | "jpeg" => "image/jpeg",
            "webp" => "image/webp",
            "gif" => "image/gif",
            "svg" => "image/svg+xml",
            _ => "image/png",
        };
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        let name = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Item")
            .replace(['_', '-'], " ");
        out.push(TierPickedImage {
            name,
            data_url: format!("data:{mime};base64,{b64}"),
        });
    }
    Ok(out)
}

#[cfg(test)]
mod browser_url_tests {
    use super::normalize_browser_url;

    #[test]
    fn normalizes_domains_localhost_and_search_queries() {
        assert_eq!(normalize_browser_url("google.com", "google"), "https://google.com");
        assert_eq!(
            normalize_browser_url("localhost:5173/app", "google"),
            "http://localhost:5173/app"
        );
        assert_eq!(
            normalize_browser_url("https://github.com/pingdotgg/t3code", "duckduckgo"),
            "https://github.com/pingdotgg/t3code"
        );
        assert_eq!(
            normalize_browser_url("tauri webview docs", "duckduckgo"),
            "https://duckduckgo.com/?q=tauri+webview+docs"
        );
    }
}
