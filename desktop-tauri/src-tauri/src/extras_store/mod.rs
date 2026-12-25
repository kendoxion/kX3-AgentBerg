use crate::error::{AppError, AppResult};
use crate::llm::build_http_client;
use crate::settings::AppSettings;
use base64::Engine;
use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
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
// 1. SECRETS VAULT (T3 Code `_chat.settings.secrets` parity)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretEntry {
    pub key: String,
    pub value: String,
    pub scope: String, // "global" | "mcp" | "terminal"
    pub updated_at: i64,
}

fn secrets_path() -> PathBuf {
    base_dir().join("secrets.json")
}

pub fn load_secrets() -> Vec<SecretEntry> {
    let p = secrets_path();
    let mut list = std::fs::read_to_string(&p)
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<SecretEntry>>(&s).ok())
        .unwrap_or_default();
    for entry in &mut list {
        entry.value = crate::kx3_engine::dpapi_decrypt(&entry.value);
    }
    list
}

pub fn load_secrets_map() -> HashMap<String, String> {
    load_secrets()
        .into_iter()
        .filter(|e| !e.key.trim().is_empty() && !e.value.is_empty())
        .map(|e| (e.key, e.value))
        .collect()
}

pub fn upsert_secret(key: String, value: String, scope: String) -> AppResult<Vec<SecretEntry>> {
    let k = key.trim().to_string();
    if k.is_empty() {
        return Err(AppError::msg("Secret key name cannot be empty."));
    }
    let mut list = load_secrets();
    let now = crate::db::now_ms();
    if let Some(existing) = list.iter_mut().find(|e| e.key == k) {
        existing.value = value;
        existing.scope = scope;
        existing.updated_at = now;
    } else {
        list.push(SecretEntry {
            key: k,
            value,
            scope,
            updated_at: now,
        });
    }
    list.sort_by(|a, b| a.key.cmp(&b.key));
    save_secrets(&list)?;
    Ok(list)
}

pub fn delete_secret(key: &str) -> AppResult<Vec<SecretEntry>> {
    let mut list = load_secrets();
    list.retain(|e| e.key != key);
    save_secrets(&list)?;
    Ok(list)
}

fn save_secrets(list: &[SecretEntry]) -> AppResult<()> {
    let p = secrets_path();
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let encrypted: Vec<SecretEntry> = list
        .iter()
        .map(|e| SecretEntry {
            value: crate::kx3_engine::dpapi_encrypt(&e.value),
            ..e.clone()
        })
        .collect();
    std::fs::write(&p, serde_json::to_string_pretty(&encrypted)?)?;
    Ok(())
}

// ============================================================================
// 2. WORKFLOWS / AUTOMATIONS (T3 Code `_chat.workflows` parity)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowDefinition {
    pub id: String,
    pub name: String,
    pub description: String,
    pub prompt_template: String,
    pub skills: Vec<String>,
    pub harness_mode: String,
    pub updated_at: i64,
}

fn workflows_path() -> PathBuf {
    base_dir().join("workflows.json")
}

fn default_workflows() -> Vec<WorkflowDefinition> {
    let now = crate::db::now_ms();
    vec![
        WorkflowDefinition {
            id: "wf-code-review".into(),
            name: "PR & Diff Security Audit".into(),
            description: "Inspect current git diff for bugs, regressions, security issues, and missing edge cases.".into(),
            prompt_template: "Review the current git diff across the workspace. Identify any concrete bugs, security holes, race conditions, or regressions with file:line citations and exact fixes.".into(),
            skills: vec!["systematic-debugging".into()],
            harness_mode: "plan".into(),
            updated_at: now,
        },
        WorkflowDefinition {
            id: "wf-test-fix".into(),
            name: "Run Tests & Auto-Fix".into(),
            description: "Execute the project's test suite, diagnose failing assertions, and apply minimal verified fixes.".into(),
            prompt_template: "Detect and run the project's test and typecheck commands. If anything fails, diagnose the root cause, apply minimal surgical fixes, and re-run until green.".into(),
            skills: vec!["verification-before-completion".into()],
            harness_mode: "debug".into(),
            updated_at: now,
        },
        WorkflowDefinition {
            id: "wf-release-prep".into(),
            name: "Release & Changelog Prep".into(),
            description: "Summarize commits since the last git tag, verify build health, and draft crisp release notes.".into(),
            prompt_template: "Inspect git log since the last tag, verify build/test status, and generate clear categorized release notes ready for GitHub Releases.".into(),
            skills: vec![],
            harness_mode: "build".into(),
            updated_at: now,
        },
        WorkflowDefinition {
            id: "wf-ui-polish".into(),
            name: "UI Craft & Accessibility Pass".into(),
            description: "Audit active frontend components for spacing, typography hierarchy, contrast, and keyboard support.".into(),
            prompt_template: "Audit the active UI components for visual craft, consistent spacing, keyboard accessibility, and clean error/empty states. Propose and apply high-impact refinements.".into(),
            skills: vec!["kx3-ui-craft".into()],
            harness_mode: "build".into(),
            updated_at: now,
        },
    ]
}

pub fn load_workflows() -> Vec<WorkflowDefinition> {
    let p = workflows_path();
    if let Ok(raw) = std::fs::read_to_string(&p) {
        if let Ok(list) = serde_json::from_str::<Vec<WorkflowDefinition>>(&raw) {
            if !list.is_empty() {
                return list;
            }
        }
    }
    default_workflows()
}

pub fn upsert_workflow(mut wf: WorkflowDefinition) -> AppResult<Vec<WorkflowDefinition>> {
    if wf.id.trim().is_empty() {
        wf.id = format!("wf-{}", &Uuid::new_v4().to_string()[..8]);
    }
    wf.updated_at = crate::db::now_ms();
    let mut list = load_workflows();
    if let Some(slot) = list.iter_mut().find(|w| w.id == wf.id) {
        *slot = wf;
    } else {
        list.insert(0, wf);
    }
    let p = workflows_path();
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&p, serde_json::to_string_pretty(&list)?)?;
    Ok(list)
}

pub fn delete_workflow(id: &str) -> AppResult<Vec<WorkflowDefinition>> {
    let mut list = load_workflows();
    list.retain(|w| w.id != id);
    let p = workflows_path();
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&p, serde_json::to_string_pretty(&list)?)?;
    Ok(list)
}

// ============================================================================
// 3. FAST WORKSPACE `@` FILE SEARCH & IMAGE PREVIEW BASE64
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFileMatch {
    pub rel_path: String,
    pub full_path: String,
    pub size: u64,
}

pub fn search_workspace_files(root: &str, query: &str, limit: usize) -> Vec<WorkspaceFileMatch> {
    let root_path = Path::new(root);
    if !root_path.is_dir() {
        return vec![];
    }
    let q = query.trim().to_lowercase();
    let cap = limit.clamp(1, 60);
    let mut exact_name = Vec::new();
    let mut partial = Vec::new();

    for entry in WalkBuilder::new(root_path).max_depth(Some(6)).build().flatten() {
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let rel = entry
            .path()
            .strip_prefix(root_path)
            .unwrap_or(entry.path())
            .to_string_lossy()
            .replace('\\', "/");
        if rel.is_empty() {
            continue;
        }
        let low = rel.to_lowercase();
        let fname = entry
            .file_name()
            .to_string_lossy()
            .to_lowercase();

        if q.is_empty() || fname.starts_with(&q) || fname.contains(&q) {
            exact_name.push(WorkspaceFileMatch {
                rel_path: rel,
                full_path: entry.path().to_string_lossy().to_string(),
                size: entry.metadata().map(|m| m.len()).unwrap_or(0),
            });
        } else if low.contains(&q) {
            partial.push(WorkspaceFileMatch {
                rel_path: rel,
                full_path: entry.path().to_string_lossy().to_string(),
                size: entry.metadata().map(|m| m.len()).unwrap_or(0),
            });
        }
        if exact_name.len() >= cap {
            break;
        }
    }
    exact_name.extend(partial);
    exact_name.truncate(cap);
    exact_name
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDataUrlResult {
    pub data_url: String,
    pub mime_type: String,
    pub size_bytes: u64,
}

pub fn read_file_as_data_url(file_path: &str) -> AppResult<FileDataUrlResult> {
    let p = Path::new(file_path);
    let meta = std::fs::metadata(p)?;
    if meta.len() > 12_000_000 {
        return Err(AppError::msg("Preview image exceeds 12 MB limit."));
    }
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        _ => "application/octet-stream",
    };
    let bytes = std::fs::read(p)?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(FileDataUrlResult {
        data_url: format!("data:{mime};base64,{b64}"),
        mime_type: mime.to_string(),
        size_bytes: meta.len(),
    })
}

// ============================================================================
// 4. GITHUB PULL REQUESTS & ISSUES INSPECTOR (T3 Code `_chat.pull-requests` / `_chat.issues`)
// ============================================================================

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubWorkItem {
    pub number: u64,
    pub title: String,
    pub state: String,
    pub author: String,
    pub html_url: String,
    pub is_pr: bool,
    pub head_ref: Option<String>,
    pub labels: Vec<String>,
    pub updated_at: String,
    pub body_preview: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubRepoFeed {
    pub repo_slug: Option<String>,
    pub pull_requests: Vec<GitHubWorkItem>,
    pub issues: Vec<GitHubWorkItem>,
    pub error: Option<String>,
}

pub fn parse_github_slug_from_remote(raw: &str) -> Option<String> {
    let s = raw.trim().trim_end_matches(".git");
    if let Some(rest) = s.strip_prefix("git@github.com:") {
        let parts: Vec<&str> = rest.split('/').collect();
        if parts.len() >= 2 {
            return Some(format!("{}/{}", parts[0], parts[1]));
        }
    }
    if let Some(idx) = s.find("github.com/") {
        let rest = &s[idx + "github.com/".len()..];
        let parts: Vec<&str> = rest.split('/').collect();
        if parts.len() >= 2 {
            return Some(format!("{}/{}", parts[0], parts[1]));
        }
    }
    None
}

fn detect_github_repo(cwd: &str) -> Option<String> {
    let mut cmd = Command::new("git");
    cmd.args(["remote", "get-url", "origin"]).current_dir(cwd);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    parse_github_slug_from_remote(&String::from_utf8_lossy(&out.stdout))
}

pub async fn fetch_github_repo_feed(settings: &AppSettings, cwd: &str) -> GitHubRepoFeed {
    let Some(slug) = detect_github_repo(cwd) else {
        return GitHubRepoFeed {
            repo_slug: None,
            pull_requests: vec![],
            issues: vec![],
            error: Some("Active workspace does not have a GitHub `origin` remote.".into()),
        };
    };

    let client = match build_http_client(settings) {
        Ok(c) => c,
        Err(e) => {
            return GitHubRepoFeed {
                repo_slug: Some(slug),
                pull_requests: vec![],
                issues: vec![],
                error: Some(e.to_string()),
            };
        }
    };

    let token = if !settings.source_control.github_token.trim().is_empty() {
        Some(settings.source_control.github_token.trim().to_string())
    } else {
        let secrets = load_secrets_map();
        secrets
            .get("GITHUB_TOKEN")
            .or_else(|| secrets.get("GITHUB_PERSONAL_ACCESS_TOKEN"))
            .cloned()
    };

    let fetch_json = |url: String| {
        let mut req = client
            .get(url)
            .header("User-Agent", format!("KX3-Code/{}", env!("CARGO_PKG_VERSION")))
            .header("Accept", "application/vnd.github+json");
        if let Some(ref t) = token {
            req = req.header("Authorization", format!("Bearer {t}"));
        }
        req.send()
    };

    let prs_url = format!("https://api.github.com/repos/{slug}/pulls?state=open&per_page=20");
    let issues_url = format!("https://api.github.com/repos/{slug}/issues?state=open&per_page=25");

    let (prs_res, iss_res) = tokio::join!(fetch_json(prs_url), fetch_json(issues_url));

    let mut pull_requests = Vec::new();
    let mut issues = Vec::new();
    let mut err_msg = None;

    match prs_res {
        Ok(r) if r.status().is_success() => {
            if let Ok(arr) = r.json::<Vec<Value>>().await {
                for item in arr {
                    pull_requests.push(parse_gh_item(&item, true));
                }
            }
        }
        Ok(r) => err_msg = Some(format!("GitHub PR API HTTP {}", r.status().as_u16())),
        Err(e) => err_msg = Some(e.to_string()),
    }

    if let Ok(r) = iss_res {
        if r.status().is_success() {
            if let Ok(arr) = r.json::<Vec<Value>>().await {
                for item in arr {
                    // GitHub /issues includes PRs; filter them out cleanly
                    if item.get("pull_request").is_some() {
                        continue;
                    }
                    issues.push(parse_gh_item(&item, false));
                }
            }
        }
    }

    GitHubRepoFeed {
        repo_slug: Some(slug),
        pull_requests,
        issues,
        error: err_msg,
    }
}

fn parse_gh_item(item: &Value, is_pr: bool) -> GitHubWorkItem {
    let labels = item
        .get("labels")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|l| l.get("name").and_then(|n| n.as_str()).map(String::from))
                .collect()
        })
        .unwrap_or_default();

    GitHubWorkItem {
        number: item.get("number").and_then(|v| v.as_u64()).unwrap_or(0),
        title: item.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        state: item.get("state").and_then(|v| v.as_str()).unwrap_or("open").to_string(),
        author: item
            .pointer("/user/login")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown")
            .to_string(),
        html_url: item.get("html_url").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        is_pr,
        head_ref: item.pointer("/head/ref").and_then(|v| v.as_str()).map(String::from),
        labels,
        updated_at: item.get("updated_at").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        body_preview: item
            .get("body")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .chars()
            .take(320)
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_https_and_ssh_github_remotes() {
        assert_eq!(
            parse_github_slug_from_remote("https://github.com/kendoxion/kX3-AgentBerg.git"),
            Some("kendoxion/kX3-AgentBerg".into())
        );
        assert_eq!(
            parse_github_slug_from_remote("git@github.com:pingdotgg/t3code.git"),
            Some("pingdotgg/t3code".into())
        );
    }
}
