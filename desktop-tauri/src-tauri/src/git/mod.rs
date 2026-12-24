use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitFileStatus {
    pub path: String,
    pub status: String,
    pub staged: bool,
    pub added: usize,
    pub removed: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitWorktreeInfo {
    pub path: String,
    pub branch: String,
    pub head: String,
    pub is_main: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitSummary {
    pub is_repo: bool,
    pub branch: String,
    pub ahead: u32,
    pub behind: u32,
    pub files: Vec<GitFileStatus>,
    pub worktrees: Vec<GitWorktreeInfo>,
}

pub fn run_git(cwd: &str, args: &[&str]) -> AppResult<String> {
    // Release 6733 fix: retry briefly if `.git/index.lock` is temporarily held by another git process
    let mut last_err = String::new();
    for attempt in 0..3 {
        let mut cmd = Command::new("git");
        cmd.args(args).current_dir(cwd);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let output = cmd.output().map_err(|e| AppError::msg(format!("git failed: {e}")))?;
        if output.status.success() {
            return Ok(String::from_utf8_lossy(&output.stdout).to_string());
        }
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        last_err = if !stderr.is_empty() { stderr } else { stdout };
        if last_err.contains("index.lock") && attempt < 2 {
            std::thread::sleep(std::time::Duration::from_millis(250));
            continue;
        }
        break;
    }
    Err(AppError::msg(last_err))
}

pub fn current_branch(cwd: &str) -> Option<String> {
    run_git(cwd, &["rev-parse", "--abbrev-ref", "HEAD"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn get_summary(cwd: &str) -> GitSummary {
    if !Path::new(cwd).exists() {
        return GitSummary {
            is_repo: false,
            branch: String::new(),
            ahead: 0,
            behind: 0,
            files: vec![],
            worktrees: vec![],
        };
    }

    let is_repo = run_git(cwd, &["rev-parse", "--is-inside-work-tree"])
        .map(|s| s.trim() == "true")
        .unwrap_or(false);

    if !is_repo {
        return GitSummary {
            is_repo: false,
            branch: String::new(),
            ahead: 0,
            behind: 0,
            files: vec![],
            worktrees: vec![],
        };
    }

    let branch = current_branch(cwd).unwrap_or_else(|| "HEAD".to_string());
    let mut ahead = 0u32;
    let mut behind = 0u32;

    if let Ok(ab) = run_git(cwd, &["rev-list", "--left-right", "--count", "HEAD...@{upstream}"]) {
        let parts: Vec<&str> = ab.split_whitespace().collect();
        if parts.len() == 2 {
            ahead = parts[0].parse().unwrap_or(0);
            behind = parts[1].parse().unwrap_or(0);
        }
    }

    let mut files = Vec::new();
    if let Ok(porcelain) = run_git(cwd, &["status", "--porcelain=v1", "-uall"]) {
        for line in porcelain.lines() {
            if line.len() < 4 {
                continue;
            }
            let x = line.chars().next().unwrap_or(' ');
            let y = line.chars().nth(1).unwrap_or(' ');
            let raw_path = line[3..].trim().trim_matches('"').to_string();
            let status = format!("{x}{y}").trim().to_string();
            files.push(GitFileStatus {
                path: raw_path,
                status: if status.is_empty() { "M".into() } else { status },
                staged: x != ' ' && x != '?',
                added: 0,
                removed: 0,
            });
        }
    }

    let worktrees = parse_worktrees(cwd);

    GitSummary {
        is_repo: true,
        branch,
        ahead,
        behind,
        files,
        worktrees,
    }
}

fn parse_worktrees(cwd: &str) -> Vec<GitWorktreeInfo> {
    let Ok(out) = run_git(cwd, &["worktree", "list", "--porcelain"]) else {
        return vec![];
    };
    let mut list = Vec::new();
    let mut cur_path = String::new();
    let mut cur_head = String::new();
    let mut cur_branch = String::new();

    for line in out.lines().chain(std::iter::once("")) {
        if line.is_empty() {
            if !cur_path.is_empty() {
                let is_main = list.is_empty();
                list.push(GitWorktreeInfo {
                    path: std::mem::take(&mut cur_path),
                    head: std::mem::take(&mut cur_head),
                    branch: std::mem::take(&mut cur_branch),
                    is_main,
                });
            }
            continue;
        }
        if let Some(p) = line.strip_prefix("worktree ") {
            cur_path = p.trim().to_string();
        } else if let Some(h) = line.strip_prefix("HEAD ") {
            cur_head = h.trim().chars().take(8).collect();
        } else if let Some(b) = line.strip_prefix("branch ") {
            cur_branch = b.trim().strip_prefix("refs/heads/").unwrap_or(b.trim()).to_string();
        }
    }
    list
}

pub fn get_diff(cwd: &str, file_path: Option<&str>, staged: bool) -> AppResult<String> {
    let mut args = vec!["diff", "--no-color"];
    if staged {
        args.push("--cached");
    }
    if let Some(fp) = file_path {
        if !fp.trim().is_empty() {
            args.push("--");
            args.push(fp);
        }
    }
    run_git(cwd, &args)
}

pub fn commit(cwd: &str, message: &str, stage_all: bool) -> AppResult<String> {
    if stage_all {
        run_git(cwd, &["add", "-A"])?;
    }
    run_git(cwd, &["commit", "-m", message])
}

pub fn create_worktree(cwd: &str, branch: &str, target_dir: Option<&str>) -> AppResult<String> {
    let safe_name = branch.replace(['/', '\\', ' '], "-");
    let dest = if let Some(base) = target_dir.filter(|s| !s.trim().is_empty()) {
        Path::new(base).join(&safe_name)
    } else {
        let p = Path::new(cwd);
        let parent = p.parent().unwrap_or(p);
        let repo_name = p.file_name().and_then(|n| n.to_str()).unwrap_or("repo");
        parent.join(format!("{repo_name}-{safe_name}"))
    };
    let dest_str = dest.to_string_lossy().to_string();
    // Try creating a new branch worktree; fallback to checking out existing branch
    if run_git(cwd, &["worktree", "add", "-b", branch, &dest_str]).is_err() {
        run_git(cwd, &["worktree", "add", &dest_str, branch])?;
    }
    Ok(dest_str)
}

pub fn remove_worktree(cwd: &str, worktree_path: &str) -> AppResult<()> {
    run_git(cwd, &["worktree", "remove", "--force", worktree_path])?;
    Ok(())
}
