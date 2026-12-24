use crate::error::{AppError, AppResult};
use crate::llm::build_http_client;
use crate::settings::AppSettings;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;
#[cfg(windows)]
const DETACHED_PROCESS: u32 = 0x00000008;

pub const GITHUB_REPO: &str = "kendoxion/kX3-AgentBerg";
pub const TARGET_ASSET_NAME: &str = "KX3-Code-Win64.exe";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub downloaded: bool,
    pub staged_path: Option<String>,
    pub asset_name: Option<String>,
    pub download_url: Option<String>,
    pub asset_size: Option<u64>,
    pub release_url: String,
    pub release_notes: String,
    pub published_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    pub version: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: u8,
}

pub fn updates_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("AgentKX3-Tauri")
        .join("updates")
}

pub fn staged_exe_path(version: &str) -> PathBuf {
    let clean: String = version
        .trim()
        .trim_start_matches(['v', 'V'])
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '_' })
        .collect();
    updates_dir().join(format!("KX3-Code-{clean}.exe"))
}

pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64, bool)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    let (core, is_pre) = match trimmed.split_once('-') {
        Some((c, _)) => (c, true),
        None => (trimmed.split('+').next().unwrap_or(trimmed), false),
    };
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    Some((major, minor, patch, is_pre))
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    let (Some((cmaj, cmin, cpat, cpre)), Some((lmaj, lmin, lpat, lpre))) =
        (parse_semver(current), parse_semver(latest))
    else {
        return false;
    };
    match (lmaj, lmin, lpat).cmp(&(cmaj, cmin, cpat)) {
        std::cmp::Ordering::Greater => true,
        std::cmp::Ordering::Less => false,
        std::cmp::Ordering::Equal => cpre && !lpre,
    }
}

fn is_valid_pe_binary(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if meta.len() < 1_000_000 {
        return false;
    }
    let Ok(mut f) = std::fs::File::open(path) else {
        return false;
    };
    let mut header = [0u8; 2];
    use std::io::Read;
    f.read_exact(&mut header).is_ok() && &header == b"MZ"
}

fn find_windows_exe_asset(release: &Value) -> Option<(String, String, Option<u64>)> {
    let assets = release.get("assets")?.as_array()?;
    // Exact preferred binary name first: KX3-Code-Win64.exe
    if let Some(a) = assets.iter().find(|a| {
        a.get("name")
            .and_then(|v| v.as_str())
            .map(|n| n.eq_ignore_ascii_case(TARGET_ASSET_NAME))
            .unwrap_or(false)
    }) {
        return Some((
            a.get("name")?.as_str()?.to_string(),
            a.get("browser_download_url")?.as_str()?.to_string(),
            a.get("size").and_then(|v| v.as_u64()),
        ));
    }
    // Fallback: any KX3-Code / tauri .exe asset
    assets.iter().find_map(|a| {
        let name = a.get("name")?.as_str()?;
        let low = name.to_lowercase();
        if low.ends_with(".exe") && (low.contains("kx3-code") || low.contains("tauri")) {
            Some((
                name.to_string(),
                a.get("browser_download_url")?.as_str()?.to_string(),
                a.get("size").and_then(|v| v.as_u64()),
            ))
        } else {
            None
        }
    })
}

pub async fn check_for_update(settings: &AppSettings) -> AppResult<UpdateCheckResult> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let client = build_http_client(settings)?;

    let latest_url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases/latest");
    let mut req = client
        .get(&latest_url)
        .header("User-Agent", format!("KX3-Code/{current_version}"))
        .header("Accept", "application/vnd.github+json");
    if !settings.source_control.github_token.trim().is_empty() {
        req = req.header(
            "Authorization",
            format!("Bearer {}", settings.source_control.github_token.trim()),
        );
    }

    let resp = req.send().await?;
    let release: Value = if resp.status().is_success() {
        resp.json().await?
    } else if resp.status().as_u16() == 404 {
        // Fallback to newest release if /latest has no stable non-prerelease tag
        let fallback_url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases?per_page=1");
        let mut req2 = client
            .get(&fallback_url)
            .header("User-Agent", format!("KX3-Code/{current_version}"))
            .header("Accept", "application/vnd.github+json");
        if !settings.source_control.github_token.trim().is_empty() {
            req2 = req2.header(
                "Authorization",
                format!("Bearer {}", settings.source_control.github_token.trim()),
            );
        }
        let resp2 = req2.send().await?;
        if !resp2.status().is_success() {
            return Err(AppError::msg(format!(
                "GitHub releases API returned HTTP {}",
                resp2.status().as_u16()
            )));
        }
        let arr: Value = resp2.json().await?;
        arr.as_array()
            .and_then(|a| a.first())
            .cloned()
            .ok_or_else(|| AppError::msg("No GitHub releases published yet."))?
    } else {
        return Err(AppError::msg(format!(
            "GitHub releases API returned HTTP {}",
            resp.status().as_u16()
        )));
    };

    let tag_name = release
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or(&current_version);
    let latest_version = tag_name.trim().trim_start_matches(['v', 'V']).to_string();
    let update_available = is_newer_version(&current_version, &latest_version);

    let asset = find_windows_exe_asset(&release);
    let (asset_name, download_url, asset_size) = match asset {
        Some((n, u, sz)) => (Some(n), Some(u), sz),
        None => (None, None, None),
    };

    let candidate_staged = staged_exe_path(&latest_version);
    let downloaded = update_available && is_valid_pe_binary(&candidate_staged);
    let staged_path = if downloaded {
        Some(candidate_staged.to_string_lossy().to_string())
    } else {
        None
    };

    let release_url = release
        .get("html_url")
        .and_then(|v| v.as_str())
        .map(String::from)
        .unwrap_or_else(|| format!("https://github.com/{GITHUB_REPO}/releases/tag/{tag_name}"));
    let release_notes = release
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .chars()
        .take(1500)
        .collect();
    let published_at = release
        .get("published_at")
        .and_then(|v| v.as_str())
        .map(String::from);

    Ok(UpdateCheckResult {
        current_version,
        latest_version,
        update_available,
        downloaded,
        staged_path,
        asset_name,
        download_url,
        asset_size,
        release_url,
        release_notes,
        published_at,
    })
}

pub async fn download_update(
    app: &AppHandle,
    settings: &AppSettings,
    version: &str,
    download_url: &str,
) -> AppResult<String> {
    let dir = updates_dir();
    std::fs::create_dir_all(&dir)?;

    let final_path = staged_exe_path(version);
    if is_valid_pe_binary(&final_path) {
        let _ = app.emit(
            "updater:progress",
            UpdateProgressEvent {
                version: version.to_string(),
                downloaded_bytes: std::fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0),
                total_bytes: std::fs::metadata(&final_path).ok().map(|m| m.len()),
                percent: 100,
            },
        );
        return Ok(final_path.to_string_lossy().to_string());
    }

    let part_path = dir.join(format!("KX3-Code-{}.exe.part", version.trim().trim_start_matches(['v', 'V'])));
    let client = build_http_client(settings)?;
    let mut req = client
        .get(download_url)
        .header("User-Agent", format!("KX3-Code/{}", env!("CARGO_PKG_VERSION")));
    if !settings.source_control.github_token.trim().is_empty() {
        req = req.header(
            "Authorization",
            format!("Bearer {}", settings.source_control.github_token.trim()),
        );
    }

    let resp = req.send().await?;
    if !resp.status().is_success() {
        return Err(AppError::msg(format!(
            "Failed to download update binary (HTTP {})",
            resp.status().as_u16()
        )));
    }

    let total_bytes = resp.content_length();
    let mut file = std::fs::File::create(&part_path)?;
    let mut stream = resp.bytes_stream();
    let mut downloaded_bytes = 0u64;
    let mut last_pct: u8 = 0;

    while let Some(chunk) = stream.next().await {
        let bytes = chunk?;
        file.write_all(&bytes)?;
        downloaded_bytes += bytes.len() as u64;
        let pct = total_bytes
            .filter(|&t| t > 0)
            .map(|t| ((downloaded_bytes.saturating_mul(100)) / t).min(99) as u8)
            .unwrap_or(0);
        if pct >= last_pct.saturating_add(2) || downloaded_bytes < 65_536 {
            last_pct = pct;
            let _ = app.emit(
                "updater:progress",
                UpdateProgressEvent {
                    version: version.to_string(),
                    downloaded_bytes,
                    total_bytes,
                    percent: pct,
                },
            );
        }
    }
    file.flush()?;
    drop(file);

    if !is_valid_pe_binary(&part_path) {
        let _ = std::fs::remove_file(&part_path);
        return Err(AppError::msg(
            "Downloaded file is not a valid Windows executable (failed MZ header / size check).",
        ));
    }

    if final_path.exists() {
        let _ = std::fs::remove_file(&final_path);
    }
    std::fs::rename(&part_path, &final_path)?;

    let _ = app.emit(
        "updater:progress",
        UpdateProgressEvent {
            version: version.to_string(),
            downloaded_bytes,
            total_bytes: Some(downloaded_bytes),
            percent: 100,
        },
    );

    Ok(final_path.to_string_lossy().to_string())
}

pub fn restart_and_apply_update(app: &AppHandle, staged_path: &str) -> AppResult<()> {
    let staged = Path::new(staged_path);
    if !is_valid_pe_binary(staged) {
        return Err(AppError::msg("Staged update executable is missing or invalid."));
    }
    let current_exe = std::env::current_exe()
        .map_err(|e| AppError::msg(format!("Could not locate current executable: {e}")))?;

    #[cfg(windows)]
    {
        let pid = std::process::id();
        let script_path = updates_dir().join("apply-update.cmd");
        let cur_str = current_exe.to_string_lossy();
        let bak_str = format!("{cur_str}.old");
        let stg_str = staged.to_string_lossy();

        let script = format!(
            "@echo off\r\n\
setlocal enabledelayedexpansion\r\n\
set \"PID={pid}\"\r\n\
set \"CUR={cur_str}\"\r\n\
set \"BAK={bak_str}\"\r\n\
set \"NEW={stg_str}\"\r\n\
for /L %%i in (1,1,30) do (\r\n\
  tasklist /FI \"PID eq %PID%\" 2>nul | find \"%PID%\" >nul\r\n\
  if errorlevel 1 goto apply\r\n\
  ping -n 2 127.0.0.1 >nul\r\n\
)\r\n\
:apply\r\n\
if exist \"%BAK%\" del /f /q \"%BAK%\" >nul 2>&1\r\n\
move /Y \"%CUR%\" \"%BAK%\" >nul 2>&1\r\n\
move /Y \"%NEW%\" \"%CUR%\" >nul 2>&1\r\n\
if errorlevel 1 (\r\n\
  if exist \"%BAK%\" move /Y \"%BAK%\" \"%CUR%\" >nul 2>&1\r\n\
)\r\n\
start \"\" \"%CUR%\"\r\n\
ping -n 2 127.0.0.1 >nul\r\n\
if exist \"%BAK%\" del /f /q \"%BAK%\" >nul 2>&1\r\n\
exit\r\n"
        );
        std::fs::write(&script_path, script)?;

        Command::new("cmd.exe")
            .args(["/C", &script_path.to_string_lossy()])
            .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
            .spawn()
            .map_err(|e| AppError::msg(format!("Failed to launch update applier: {e}")))?;

        app.exit(0);
        return Ok(());
    }

    #[cfg(not(windows))]
    {
        let _ = (app, current_exe);
        Err(AppError::msg("In-place .exe self-update is supported on Windows builds."))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_versions_correctly() {
        assert!(is_newer_version("10.7.0", "10.8.0"));
        assert!(is_newer_version("10.8.0", "v10.10.0"));
        assert!(is_newer_version("10.8.0-nightly.1", "10.8.0"));
        assert!(!is_newer_version("10.8.0", "10.8.0"));
        assert!(!is_newer_version("10.8.0", "10.7.9"));
        assert!(!is_newer_version("10.8.0", "v10.8.0-beta.1"));
    }
}
