import crypto from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { type AgentTool, resolveSafePath } from "./toolRegistry";

import type { SubagentRole } from "../../shared/types/harness";
import type { PtyManager } from "./ptyManager";
import type { SshManager } from "../ssh/sshManager";
import { parseSshWorkspaceUri } from "./toolsFiles";

export interface SystemToolsDeps {
  captureScreen?: () => Promise<{ dataUrl: string; localPath: string; name: string } | null>;
  pty?: PtyManager;
  ssh?: SshManager;
  runSubagent?: (input: {
    parentChatId: string;
    agentId: string;
    role?: SubagentRole;
    task: string;
    useWorktree: boolean;
    modelOverride?: string | null;
  }) => Promise<string>;
  runParallelSubagents?: (input: {
    parentChatId: string;
    tasks: Array<{
      agentId?: string;
      role?: SubagentRole;
      task: string;
      useWorktree?: boolean;
      modelOverride?: string | null;
    }>;
  }) => Promise<string>;
}

const runningProcesses = new Map<string, ChildProcess>();

function resolvePythonExecutable(): string {
  const candidates = [
    path.join(process.resourcesPath ?? "", "resources", "python", "python.exe"),
    path.resolve(__dirname, "..", "..", "..", "resources", "python", "python.exe"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return process.platform === "win32" ? "python" : "python3";
}

function resolveCommandShell(preferred: string): { exe: string; args: (cmd: string) => string[] } {
  if (process.platform === "win32") {
    if (preferred === "cmd") return { exe: "cmd.exe", args: (c) => ["/d", "/s", "/c", c] };
    if (preferred === "wsl") return { exe: "wsl.exe", args: (c) => ["bash", "-lc", c] };
    if (preferred === "pwsh" && fs.existsSync("C:\\Program Files\\PowerShell\\7\\pwsh.exe")) {
      return { exe: "C:\\Program Files\\PowerShell\\7\\pwsh.exe", args: (c) => ["-NoProfile", "-Command", c] };
    }
    return { exe: "powershell.exe", args: (c) => ["-NoProfile", "-Command", c] };
  }
  return { exe: process.env.SHELL || "/bin/bash", args: (c) => ["-lc", c] };
}

export function createSystemTools(deps: SystemToolsDeps): AgentTool[] {
  const runCommand: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "run_command",
      description: "Runs a native shell command (PowerShell / cmd / bash / WSL) inside the bound project directory.",
      parameters: {
        type: "object",
        required: ["command"],
        properties: {
          command: { type: "string", description: "Shell command to execute" },
          cwd: { type: "string", description: "Optional working directory (defaults to project workspace)" },
          timeout_seconds: { type: "integer", description: "Timeout in seconds (5..300, default 60)" },
        },
      },
    },
    async execute(args, ctx) {
      const cmd = String(args.command ?? "").trim();
      if (!cmd) return { output: "command is required", isError: true };
      const sshWs = parseSshWorkspaceUri(ctx.workspaceRoot);
      if (sshWs && deps.ssh) {
        const timeoutMs = Math.max(5, Math.min(300, Number(args.timeout_seconds ?? 60))) * 1000;
        const remoteCmd = `cd ${JSON.stringify(sshWs.remoteRoot)} && ${cmd}`;
        const res = await deps.ssh.execCommand(sshWs.serverId, remoteCmd, timeoutMs);
        const combined = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join("\n---\n");
        return {
          output: `Remote SSH [${sshWs.serverId}] exited ${res.code}:\n${combined || "(no output)"}`,
          isError: res.code !== 0,
        };
      }
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const cwd = resolveSafePath(ctx.workspaceRoot, args.cwd as string | undefined, allowAll);
      const timeoutMs = Math.max(5, Math.min(300, Number(args.timeout_seconds ?? 60))) * 1000;
      const shell = resolveCommandShell(ctx.settings.tools.access.defaultShell);
      const runId = crypto.randomUUID().slice(0, 8);

      const baseNodeOpts = process.env.NODE_OPTIONS ?? "";
      const nodeOpts = baseNodeOpts.includes("--dns-result-order=")
        ? baseNodeOpts
        : `${baseNodeOpts} --dns-result-order=ipv4first`.trim();

      return new Promise((resolve) => {
        const child = spawn(shell.exe, shell.args(cmd), {
          cwd,
          windowsHide: true,
          env: { ...process.env, NODE_OPTIONS: nodeOpts },
        });
        runningProcesses.set(runId, child);
        let stdout = "";
        let stderr = "";
        let done = false;

        const finish = (code: number | null, extra?: string) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          runningProcesses.delete(runId);
          const combined = [stdout.trim(), stderr.trim(), extra].filter(Boolean).join("\n---\n");
          resolve({
            output: `Command [${runId}] exited with code ${code ?? -1} (cwd: ${cwd}):\n${combined || "(no output)"}`,
            isError: code !== 0,
          });
        };

        const timer = setTimeout(() => {
          try { child.kill("SIGKILL"); } catch { /* ignore */ }
          finish(-1, `Timed out after ${timeoutMs / 1000}s`);
        }, timeoutMs);

        ctx.signal?.addEventListener("abort", () => {
          try { child.kill("SIGKILL"); } catch { /* ignore */ }
          finish(-1, "Cancelled by user");
        }, { once: true });

        child.stdout?.on("data", (d: Buffer) => {
          if (stdout.length < 64_000) stdout += d.toString("utf8");
        });
        child.stderr?.on("data", (d: Buffer) => {
          if (stderr.length < 32_000) stderr += d.toString("utf8");
        });
        child.on("error", (err) => finish(-1, err.message));
        child.on("close", (code) => finish(code));
      });
    },
  };

  const stopCommand: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "stop_command",
      description: "Stops a running shell command by its run_id (or stops all running commands if omitted).",
      parameters: { type: "object", properties: { run_id: { type: "string" } } },
    },
    async execute(args) {
      const id = args.run_id as string | undefined;
      if (id) {
        const proc = runningProcesses.get(id);
        if (!proc) return { output: `No active command with id ${id}.` };
        proc.kill("SIGKILL");
        runningProcesses.delete(id);
        return { output: `Stopped command ${id}.` };
      }
      const count = runningProcesses.size;
      for (const proc of runningProcesses.values()) proc.kill("SIGKILL");
      runningProcesses.clear();
      return { output: `Stopped ${count} running command(s).` };
    },
  };

  const runPython: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "run_python",
      description: "Executes a Python 3 script natively on this PC inside the project workspace (full stdlib + installed packages).",
      parameters: {
        type: "object",
        required: ["code"],
        properties: {
          code: { type: "string", description: "Python 3 source code to run" },
          cwd: { type: "string" },
          timeout_seconds: { type: "integer" },
        },
      },
    },
    async execute(args, ctx) {
      const code = String(args.code ?? "");
      if (!code.trim()) return { output: "code is required", isError: true };
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const cwd = resolveSafePath(ctx.workspaceRoot, args.cwd as string | undefined, allowAll);
      const timeoutMs = Math.max(5, Math.min(300, Number(args.timeout_seconds ?? 60))) * 1000;
      const tmpScript = path.join(cwd, `.kx3_py_${crypto.randomUUID().slice(0, 8)}.py`);
      fs.writeFileSync(tmpScript, code, "utf8");

      return new Promise((resolve) => {
        const pyExe = resolvePythonExecutable();
        const child = spawn(pyExe, ["-u", tmpScript], { cwd, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
        let stdout = "";
        let stderr = "";
        let done = false;

        const finish = (exitCode: number | null, extra?: string) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          try { if (fs.existsSync(tmpScript)) fs.unlinkSync(tmpScript); } catch { /* ignore */ }
          const out = [stdout.trim(), stderr.trim(), extra].filter(Boolean).join("\n---\n");
          resolve({ output: `Python exited ${exitCode ?? -1}:\n${out || "(no output)"}`, isError: exitCode !== 0 });
        };

        const timer = setTimeout(() => {
          try { child.kill("SIGKILL"); } catch { /* ignore */ }
          finish(-1, `Python timed out after ${timeoutMs / 1000}s`);
        }, timeoutMs);

        child.stdout?.on("data", (d: Buffer) => { if (stdout.length < 64_000) stdout += d.toString("utf8"); });
        child.stderr?.on("data", (d: Buffer) => { if (stderr.length < 32_000) stderr += d.toString("utf8"); });
        child.on("error", (err) => finish(-1, err.message));
        child.on("close", (codeVal) => finish(codeVal));
      });
    },
  };

  const captureScreen: AgentTool = {
    defaultPermission: "ASK",
    readOnly: true,
    spec: {
      name: "capture_screen",
      description: "Captures a live screenshot of the user's primary desktop display and returns it as visual context.",
      parameters: { type: "object", properties: {} },
    },
    async execute() {
      if (!deps.captureScreen) return { output: "Screen capture is unavailable in headless mode.", isError: true };
      const shot = await deps.captureScreen();
      if (!shot) return { output: "Failed to capture screen.", isError: true };
      return { output: `Captured screen screenshot (${shot.localPath})`, images: [shot.dataUrl] };
    },
  };

  const spawnSubagent: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "spawn_subagent",
      description:
        "Spawns an autonomous helper subagent with a full multi-turn tool loop, optional model override (@opus, @deepseek, @gemini, provider:model), role preset, and optional isolated Git worktree.",
      parameters: {
        type: "object",
        required: ["agent_id", "task"],
        properties: {
          agent_id: { type: "string", description: "Hero/agent ID (special_morphling, special_antimage, special_phantom_lancer, special_tinker, special_terrorblade, main)" },
          role: { type: "string", enum: ["coder", "researcher", "reviewer", "tester", "designer"], description: "Subagent operational role (default coder)" },
          task: { type: "string", description: "Clear self-contained task brief" },
          use_worktree: { type: "boolean", description: "Create an isolated git worktree for safe parallel edits (default false)" },
          model: { type: "string", description: "Optional model override (e.g. '@deepseek', '@opus', '@gemini', or 'providerId:modelId')" },
        },
      },
    },
    async execute(args, ctx) {
      if (!deps.runSubagent) return { output: "Subagent runner is not initialized.", isError: true };
      const summary = await deps.runSubagent({
        parentChatId: ctx.chatId,
        agentId: String(args.agent_id ?? "special_tinker"),
        role: (args.role as SubagentRole | undefined) ?? "coder",
        task: String(args.task ?? ""),
        useWorktree: Boolean(args.use_worktree),
        modelOverride: typeof args.model === "string" ? args.model : null,
      });
      return { output: summary };
    },
  };

  const spawnParallelSubagents: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "spawn_parallel_subagents",
      description:
        "Launches multiple autonomous subagents concurrently (T3 Code Lineage pattern), each with its own tool loop, optional model override, and optional isolated Git worktree.",
      parameters: {
        type: "object",
        required: ["tasks"],
        properties: {
          tasks: {
            type: "array",
            description: "List of independent subtasks to execute in parallel (1..8)",
            items: {
              type: "object",
              required: ["task"],
              properties: {
                agent_id: { type: "string" },
                role: { type: "string", enum: ["coder", "researcher", "reviewer", "tester", "designer"] },
                task: { type: "string" },
                use_worktree: { type: "boolean" },
                model: { type: "string" },
              },
            },
          },
        },
      },
    },
    async execute(args, ctx) {
      if (!deps.runParallelSubagents) return { output: "Parallel subagent orchestrator is not initialized.", isError: true };
      const rawTasks = Array.isArray(args.tasks) ? (args.tasks as Array<Record<string, unknown>>) : [];
      if (rawTasks.length === 0) return { output: "tasks array must not be empty", isError: true };
      const tasks = rawTasks.slice(0, 8).map((t) => ({
        agentId: typeof t.agent_id === "string" ? t.agent_id : "special_tinker",
        role: (t.role as SubagentRole | undefined) ?? "coder",
        task: String(t.task ?? ""),
        useWorktree: Boolean(t.use_worktree),
        modelOverride: typeof t.model === "string" ? t.model : null,
      }));
      const report = await deps.runParallelSubagents({ parentChatId: ctx.chatId, tasks });
      return { output: report };
    },
  };

  const runInPty: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "run_in_pty",
      description:
        "Runs an interactive or long-running command inside the visible built-in PTY terminal with Crush-style automatic user handover if a password/confirmation prompt appears.",
      parameters: {
        type: "object",
        required: ["command"],
        properties: {
          command: { type: "string", description: "Interactive shell command to execute in visible PTY" },
          cwd: { type: "string" },
          timeout_seconds: { type: "integer", description: "Timeout in seconds (default 180)" },
        },
      },
    },
    async execute(args, ctx) {
      if (!deps.pty) return { output: "PTY terminal manager is unavailable.", isError: true };
      const cmd = String(args.command ?? "").trim();
      if (!cmd) return { output: "command is required", isError: true };
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const cwd = resolveSafePath(ctx.workspaceRoot, args.cwd as string | undefined, allowAll);
      const timeoutMs = Math.max(10, Math.min(300, Number(args.timeout_seconds ?? 180))) * 1000;
      const res = await deps.pty.runInteractiveCommand(cwd, cmd, ctx.settings.tools.access.defaultShell, timeoutMs);
      return {
        output: `PTY [${res.sessionId}] completed${res.handedOver ? " (user handover)" : ""}:\n${res.output || "(no output)"}`,
      };
    },
  };

  return [runCommand, runInPty, stopCommand, runPython, captureScreen, spawnSubagent, spawnParallelSubagents];
}
