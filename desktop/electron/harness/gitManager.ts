import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { GitWorktreeDiffStats, GitWorktreeInfo } from "../../shared/types/harness";

const execFileAsync = promisify(execFile);

/**
 * Windows-native Git wrapper using direct execFile("git", args) — zero /bin/sh assumptions.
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
): Promise<{ ok: boolean; path?: string; branch?: string; error?: string }> {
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

  // Run optional workspace setup hook (.kx3/worktree-setup.ps1 or .sh) if present
  await runWorktreeSetupHook(rootPath, targetDir);
  return { ok: true, path: targetDir, branch: safeBranch };
}

export async function runWorktreeSetupHook(rootPath: string, worktreePath: string): Promise<{ ran: boolean; output?: string }> {
  const psHook = path.join(rootPath, ".kx3", "worktree-setup.ps1");
  const shHook = path.join(rootPath, ".kx3", "worktree-setup.sh");
  try {
    if (process.platform === "win32" && fs.existsSync(psHook)) {
      const exe = fs.existsSync("C:\\Program Files\\PowerShell\\7\\pwsh.exe")
        ? "C:\\Program Files\\PowerShell\\7\\pwsh.exe"
        : "powershell.exe";
      const { stdout, stderr } = await execFileAsync(exe, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", psHook], {
        cwd: worktreePath,
        timeout: 60_000,
        windowsHide: true,
      });
      return { ran: true, output: (stdout + "\n" + stderr).trim() };
    }
    if (process.platform !== "win32" && fs.existsSync(shHook)) {
      const { stdout, stderr } = await execFileAsync("/bin/bash", [shHook], {
        cwd: worktreePath,
        timeout: 60_000,
      });
      return { ran: true, output: (stdout + "\n" + stderr).trim() };
    }
  } catch (err) {
    return { ran: true, output: err instanceof Error ? err.message : String(err) };
  }
  return { ran: false };
}

export async function removeGitWorktree(rootPath: string, worktreePath: string): Promise<{ ok: boolean; error?: string }> {
  const res = await runGit(rootPath, ["worktree", "remove", "--force", worktreePath], 20_000);
  if (!res.ok) return { ok: false, error: res.stderr.trim() || "Failed to remove worktree" };
  return { ok: true };
}

export async function getWorktreeDiffStats(cwd: string): Promise<GitWorktreeDiffStats> {
  const branch = await getGitBranch(cwd);
  if (!cwd || !fs.existsSync(cwd)) {
    return { path: cwd, branch, added: 0, removed: 0, filesChanged: 0, dirty: false };
  }
  const [numstat, statusRes] = await Promise.all([
    runGit(cwd, ["diff", "HEAD", "--numstat"], 8_000),
    runGit(cwd, ["status", "--porcelain"], 8_000),
  ]);
  let added = 0;
  let removed = 0;
  const changedFiles = new Set<string>();
  if (numstat.ok && numstat.stdout.trim()) {
    for (const line of numstat.stdout.trim().split(/\r?\n/)) {
      const parts = line.split("\t");
      if (parts.length >= 3) {
        const a = Number(parts[0]);
        const r = Number(parts[1]);
        if (Number.isFinite(a)) added += a;
        if (Number.isFinite(r)) removed += r;
        changedFiles.add(parts[2]);
      }
    }
  }
  const statusLines = statusRes.ok ? statusRes.stdout.trim().split(/\r?\n/).filter(Boolean) : [];
  for (const line of statusLines) {
    const file = line.slice(3).trim();
    if (file) changedFiles.add(file);
  }
  return {
    path: path.resolve(cwd),
    branch,
    added,
    removed,
    filesChanged: changedFiles.size,
    dirty: statusLines.length > 0,
  };
}

export async function commitWorktree(
  cwd: string,
  message: string,
  stageAll = true,
): Promise<{ ok: boolean; hash?: string; output?: string; error?: string }> {
  const cleanMsg = message.trim();
  if (!cleanMsg) return { ok: false, error: "Commit message is required" };
  if (stageAll) {
    const addRes = await runGit(cwd, ["add", "-A"], 15_000);
    if (!addRes.ok) return { ok: false, error: addRes.stderr.trim() || "git add failed" };
  }
  const commitRes = await runGit(cwd, ["commit", "-m", cleanMsg], 20_000);
  if (!commitRes.ok) {
    return { ok: false, error: commitRes.stderr.trim() || commitRes.stdout.trim() || "git commit failed" };
  }
  const rev = await runGit(cwd, ["rev-parse", "--short", "HEAD"], 5_000);
  return { ok: true, hash: rev.ok ? rev.stdout.trim() : undefined, output: commitRes.stdout.trim() };
}

export async function mergeWorktreeToBranch(
  mainRepoPath: string,
  sourceBranch: string,
  targetBranch?: string,
  squash = false,
): Promise<{ ok: boolean; output?: string; error?: string }> {
  if (targetBranch) {
    const co = await runGit(mainRepoPath, ["checkout", targetBranch], 15_000);
    if (!co.ok) return { ok: false, error: co.stderr.trim() || `Failed to checkout ${targetBranch}` };
  }
  const mergeArgs = squash ? ["merge", "--squash", sourceBranch] : ["merge", "--no-ff", sourceBranch];
  const res = await runGit(mainRepoPath, mergeArgs, 30_000);
  if (!res.ok) return { ok: false, error: res.stderr.trim() || res.stdout.trim() || "git merge failed" };
  return { ok: true, output: res.stdout.trim() || `Merged ${sourceBranch}` };
}

export async function cleanupWorktree(
  mainRepoPath: string,
  worktreePath: string,
  deleteBranch?: string,
): Promise<{ ok: boolean; error?: string }> {
  const rm = await removeGitWorktree(mainRepoPath, worktreePath);
  if (!rm.ok) return rm;
  if (deleteBranch) {
    await runGit(mainRepoPath, ["branch", "-D", deleteBranch], 10_000);
  }
  await runGit(mainRepoPath, ["worktree", "prune"], 10_000);
  return { ok: true };
}
