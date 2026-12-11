import crypto from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { type AgentTool, resolveSafePath } from "./toolRegistry";

export interface SystemToolsDeps {
  captureScreen?: () => Promise<{ dataUrl: string; localPath: string; name: string } | null>;
  runSubagent?: (input: { parentChatId: string; agentId: string; task: string; useWorktree: boolean }) => Promise<string>;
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
      description: "Spawns a parallel helper Hero agent (e.g. special_tinker, special_antimage, special_morphling) optionally in an isolated Git worktree.",
      parameters: {
        type: "object",
        required: ["agent_id", "task"],
        properties: {
          agent_id: { type: "string", description: "Hero/agent ID (special_morphling, special_antimage, special_phantom_lancer, special_tinker, special_terrorblade, main)" },
          task: { type: "string", description: "Clear self-contained task brief" },
          use_worktree: { type: "boolean", description: "Create an isolated git worktree for safe parallel edits (default false)" },
        },
      },
    },
    async execute(args, ctx) {
      if (!deps.runSubagent) return { output: "Subagent runner is not initialized.", isError: true };
      const summary = await deps.runSubagent({
        parentChatId: ctx.chatId,
        agentId: String(args.agent_id ?? "special_tinker"),
        task: String(args.task ?? ""),
        useWorktree: Boolean(args.use_worktree),
      });
      return { output: summary };
    },
  };

  return [runCommand, stopCommand, runPython, captureScreen, spawnSubagent];
}
