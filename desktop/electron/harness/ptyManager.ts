import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";

interface PtyInstance {
  onData: (cb: (data: string) => void) => void;
  onExit: (cb: (ev: { exitCode: number }) => void) => void;
  write: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  kill: () => void;
}

interface PtyModule {
  spawn: (
    file: string,
    args: string[],
    options: { name?: string; cols?: number; rows?: number; cwd?: string; env?: Record<string, string | undefined> },
  ) => PtyInstance;
}

function resolveShellBinary(preferred?: string): { file: string; args: string[] } {
  if (process.platform === "win32") {
    if (preferred === "cmd") return { file: "cmd.exe", args: [] };
    if (preferred === "wsl") return { file: "wsl.exe", args: [] };
    if (preferred === "bash") return { file: "C:\\Program Files\\Git\\bin\\bash.exe", args: ["--login"] };
    if (preferred === "pwsh" || !preferred) {
      const pwsh7 = "C:\\Program Files\\PowerShell\\7\\pwsh.exe";
      if (fs.existsSync(pwsh7)) return { file: pwsh7, args: ["-NoLogo"] };
    }
    return { file: "powershell.exe", args: ["-NoLogo"] };
  }
  const sh = process.env.SHELL || "/bin/bash";
  return { file: sh, args: [] };
}

export class PtyManager {
  private readonly sessions = new Map<string, PtyInstance>();
  private ptyLib: PtyModule | null = null;

  constructor(
    private readonly onData: (id: string, data: string) => void,
    private readonly onExit: (id: string, exitCode: number) => void,
  ) {}

  private loadPty(): PtyModule {
    if (!this.ptyLib) {
      // Lazy-load prebuilt @lydell/node-pty so unit tests run cleanly without native PTY binding
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      this.ptyLib = require("@lydell/node-pty") as PtyModule;
    }
    return this.ptyLib;
  }

  create(cwd: string, preferredShell?: string): { id: string; shell: string; cwd: string } {
    const pty = this.loadPty();
    const effectiveCwd = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
    const { file, args } = resolveShellBinary(preferredShell);
    const id = crypto.randomUUID().slice(0, 10);

    const baseNodeOpts = process.env.NODE_OPTIONS ?? "";
    const nodeOpts = baseNodeOpts.includes("--dns-result-order=")
      ? baseNodeOpts
      : `${baseNodeOpts} --dns-result-order=ipv4first`.trim();

    const term = pty.spawn(file, args, {
      name: "xterm-256color",
      cols: 110,
      rows: 28,
      cwd: effectiveCwd,
      env: { ...process.env, NODE_OPTIONS: nodeOpts, TERM: "xterm-256color", COLORTERM: "truecolor" },
    });

    this.sessions.set(id, term);
    term.onData((data) => this.onData(id, data));
    term.onExit((ev) => {
      this.sessions.delete(id);
      this.onExit(id, ev.exitCode);
    });

    return { id, shell: file, cwd: effectiveCwd };
  }

  write(id: string, data: string): void {
    this.sessions.get(id)?.write(data);
  }

  resize(id: string, cols: number, rows: number): void {
    const safeCols = Math.max(20, Math.min(400, Math.floor(cols)));
    const safeRows = Math.max(5, Math.min(200, Math.floor(rows)));
    try {
      this.sessions.get(id)?.resize(safeCols, safeRows);
    } catch {
      // ignore race with exited pty
    }
  }

  kill(id: string): void {
    const term = this.sessions.get(id);
    if (!term) return;
    this.sessions.delete(id);
    try {
      term.kill();
    } catch {
      // ignore
    }
  }

  killAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.kill(id);
    }
  }
}
