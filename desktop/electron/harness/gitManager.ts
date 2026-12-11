import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { GitWorktreeInfo } from "../../shared/types/harness";

const execFileAsync = promisify(execFile);

/**
 * Windows-native Git wrapper using direct execFile("git", args) — zero /bin/sh assumptions (AUDIT fix).
 */
export async function runGit(cwd: string, args: string[], timeoutMs = 15_000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync("git", args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    return { ok: true, stdout: stdout ?? "", stderr: stderr ?? "" };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? e.message ?? "git command failed",
    };
  }
}

export async function getGitBranch(cwd: string): Promise<string | null> {
  if (!cwd || !fs.existsSync(cwd)) return null;
  const res = await runGit(cwd, ["rev-parse", "--abbrev-ref", "HEAD"], 5_000);
  if (!res.ok) return null;
  const b = res.stdout.trim();
  return b || null;
}

export async function listGitWorktrees(cwd: string): Promise<GitWorktreeInfo[]> {
  if (!cwd || !fs.existsSync(cwd)) return [];
  const res = await runGit(cwd, ["worktree", "list", "--porcelain"], 8_000);
  if (!res.ok) return [];
  const blocks = res.stdout.trim().split(/\r?\n\r?\n/);
  const out: GitWorktreeInfo[] = [];
  blocks.forEach((blk, idx) => {
    let wtPath = "";
    let head = "";
    let branch = "(detached)";
    for (const line of blk.split(/\r?\n/)) {
      if (line.startsWith("worktree ")) wtPath = line.slice("worktree ".length).trim();
      else if (line.startsWith("HEAD ")) head = line.slice("HEAD ".length).trim().slice(0, 8);
      else if (line.startsWith("branch ")) branch = line.slice("branch ".length).trim().replace(/^refs\/heads\//, "");
    }
    if (wtPath) {
      out.push({ path: path.resolve(wtPath), branch, head, isMain: idx === 0 });
    }
  });
  return out;
}

export async function createGitWorktree(
  rootPath: string,
  branchName: string,
): Promise<{ ok: boolean; path?: string; error?: string }> {
  const safeBranch = branchName.trim().replace(/[^a-zA-Z0-9._/-]+/g, "-");
  if (!safeBranch) return { ok: false, error: "Invalid branch name" };
  const slug = safeBranch.replace(/\//g, "-");
  const parentDir = path.dirname(path.resolve(rootPath));
  const repoName = path.basename(path.resolve(rootPath));
  const targetDir = path.join(parentDir, `${repoName}-wt-${slug}`);

  // Try creating new branch first; if branch already exists, check it out directly
  let res = await runGit(rootPath, ["worktree", "add", "-b", safeBranch, targetDir], 20_000);
  if (!res.ok) {
    res = await runGit(rootPath, ["worktree", "add", targetDir, safeBranch], 20_000);
  }
  if (!res.ok) return { ok: false, error: res.stderr.trim() || "Failed to create worktree" };
  return { ok: true, path: targetDir };
}

export async function removeGitWorktree(rootPath: string, worktreePath: string): Promise<{ ok: boolean; error?: string }> {
  const res = await runGit(rootPath, ["worktree", "remove", "--force", worktreePath], 20_000);
  if (!res.ok) return { ok: false, error: res.stderr.trim() || "Failed to remove worktree" };
  return { ok: true };
}
