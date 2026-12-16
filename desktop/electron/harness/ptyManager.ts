import crypto from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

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

export interface PtySessionInfo {
  id: string;
  label: string;
  shell: string;
  cwd: string;
  createdAt: number;
  alive: boolean;
  handoverPending: boolean;
  handoverPrompt?: string;
}

interface ManagedPtySession {
  info: PtySessionInfo;
  term: PtyInstance;
  scrollback: string;
  handoverResolve?: (capturedOutput: string) => void;
  captureStartOffset?: number;
}

const MAX_SCROLLBACK_CHARS = 100_000;
const INTERACTIVE_PROMPT_REGEX =
  /(password\s*[:?]|passphrase\s*[:?]|\[y\/n\]|\[Y\/n\]|\(yes\/no\)|enter\s+otp|verification\s+code|press any key|continue\?)/i;

export function buildStandaloneCliLauncherScript(opts: {
  userDataDir: string;
  binDir: string;
  cwd: string;
  cliJs: string;
  execPath: string;
}): string {
  return [
    "@echo off",
    "chcp 65001 >nul",
    "mode con: cols=136 lines=40 2>nul",
    "title KX3 Codex · Crush TUI",
    `set "KX3_USER_DATA=${opts.userDataDir}"`,
    `set "PATH=${opts.binDir};%PATH%"`,
    "set \"FORCE_COLOR=3\"",
    "set \"COLORTERM=truecolor\"",
    "set \"TERM=xterm-256color\"",
    `cd /d "${opts.cwd}"`,
    "where node >nul 2>&1",
    "if %errorlevel%==0 (",
    `  node "${opts.cliJs}" %*`,
    ") else (",
    "  set \"ELECTRON_RUN_AS_NODE=1\"",
    `  "${opts.execPath}" "${opts.cliJs}" %*`,
    ")",
    "set \"KX3_EXIT=%errorlevel%\"",
    "if not \"%KX3_EXIT%\"==\"0\" (",
    "  echo.",
    "  echo [KX3 CLI exited with code %KX3_EXIT%]",
    "  pause",
    ")",
    "",
  ].join("\r\n");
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
  private readonly sessions = new Map<string, ManagedPtySession>();
  private ptyLib: PtyModule | null = null;
  private shimBinDir: string | null = null;

  constructor(
    private readonly onData: (id: string, data: string) => void,
    private readonly onExit: (id: string, exitCode: number) => void,
    private readonly onHandover?: (payload: { id: string; pending: boolean; prompt?: string }) => void,
    private readonly userDataDir?: string,
    private readonly defaultWorkspaceDir?: string,
  ) {}

  private resolveExecutableCliPath(binDir: string): string | null {
    const cliEntry = path.resolve(__dirname, "..", "cli", "kx3Tui.js");
    if (!fs.existsSync(cliEntry)) return null;
    // Extract zero-dependency kx3Tui.cjs out of Electron app.asar so stock Node.js launches at ~18ms
    if (cliEntry.includes(".asar")) {
      const extracted = path.join(binDir, "kx3Tui.cjs");
      fs.mkdirSync(binDir, { recursive: true });
      fs.writeFileSync(extracted, fs.readFileSync(cliEntry, "utf8"), "utf8");
      return extracted;
    }
    return cliEntry;
  }

  /**
   * Generates a `kx3.cmd` / `kx3` launcher shim in `userData/bin` so typing `kx3` inside any
   * embedded terminal immediately invokes the native `kx3` Terminal TUI connected to LocalRpcServer.
   */
  ensureCliShim(userDataDir?: string): string | null {
    const dir = userDataDir ?? this.userDataDir;
    if (!dir) return null;
    try {
      const binDir = path.join(dir, "bin");
      fs.mkdirSync(binDir, { recursive: true });
      const cliEntry = this.resolveExecutableCliPath(binDir) ?? path.resolve(__dirname, "..", "cli", "kx3Tui.js");
      if (process.platform === "win32") {
        const cmdFile = path.join(binDir, "kx3.cmd");
        const content = [
          "@echo off",
          "chcp 65001 >nul",
          `set "KX3_USER_DATA=${dir}"`,
          "set \"FORCE_COLOR=3\"",
          "set \"COLORTERM=truecolor\"",
          "set \"TERM=xterm-256color\"",
          "where node >nul 2>&1",
          "if %errorlevel%==0 (",
          `  node "${cliEntry}" %*`,
          ") else (",
          "  set \"ELECTRON_RUN_AS_NODE=1\"",
          `  "${process.execPath}" "${cliEntry}" %*`,
          ")",
          "",
        ].join("\r\n");
        fs.writeFileSync(cmdFile, content, "utf8");
      } else {
        const shFile = path.join(binDir, "kx3");
        const content = `#!/usr/bin/env bash\nKX3_USER_DATA="${dir}" exec node "${cliEntry}" "$@"\n`;
        fs.writeFileSync(shFile, content, { encoding: "utf8", mode: 0o755 });
      }
      this.shimBinDir = binDir;
      return binDir;
    } catch {
      return null;
    }
  }

  private loadPty(): PtyModule {
    if (!this.ptyLib) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      this.ptyLib = require("@lydell/node-pty") as PtyModule;
    }
    return this.ptyLib;
  }

  /** Helper for unit tests to test ring-buffer & re-attach without spawning real OS ConPTY. */
  _appendToRingBufferForTest(id: string, chunk: string): void {
    const s = this.sessions.get(id);
    if (!s) return;
    s.scrollback = (s.scrollback + chunk).slice(-MAX_SCROLLBACK_CHARS);
  }

  _registerMockSessionForTest(id: string, cwd: string): PtySessionInfo {
    const info: PtySessionInfo = {
      id,
      label: "mock",
      shell: "mock-sh",
      cwd,
      createdAt: Date.now(),
      alive: true,
      handoverPending: false,
    };
    this.sessions.set(id, {
      info,
      term: {
        onData: () => {},
        onExit: () => {},
        write: () => {},
        resize: () => {},
        kill: () => {},
      },
      scrollback: "",
    });
    return info;
  }

  create(cwd: string, preferredShell?: string): { id: string; shell: string; cwd: string; label: string } {
    const pty = this.loadPty();
    const effectiveCwd = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
    const { file, args } = resolveShellBinary(preferredShell);
    const id = crypto.randomUUID().slice(0, 10);
    const label = file.split(/[\\/]/).pop()?.replace(/\.exe$/i, "") || "shell";

    if (!this.shimBinDir && this.userDataDir) {
      this.ensureCliShim(this.userDataDir);
    }

    const baseNodeOpts = process.env.NODE_OPTIONS ?? "";
    const nodeOpts = baseNodeOpts.includes("--dns-result-order=")
      ? baseNodeOpts
      : `${baseNodeOpts} --dns-result-order=ipv4first`.trim();

    const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === "path") ?? "PATH";
    const curPath = process.env[pathKey] ?? "";
    const nextPath = this.shimBinDir ? `${this.shimBinDir}${path.delimiter}${curPath}` : curPath;

    const term = pty.spawn(file, args, {
      name: "xterm-256color",
      cols: 110,
      rows: 28,
      cwd: effectiveCwd,
      env: {
        ...process.env,
        [pathKey]: nextPath,
        KX3_USER_DATA: this.userDataDir ?? "",
        NODE_OPTIONS: nodeOpts,
        TERM: "xterm-256color",
        COLORTERM: "truecolor",
      },
    });

    const managed: ManagedPtySession = {
      info: {
        id,
        label,
        shell: file,
        cwd: effectiveCwd,
        createdAt: Date.now(),
        alive: true,
        handoverPending: false,
      },
      term,
      scrollback: "",
    };
    this.sessions.set(id, managed);

    term.onData((data) => {
      managed.scrollback = (managed.scrollback + data).slice(-MAX_SCROLLBACK_CHARS);
      if (managed.handoverResolve && !managed.info.handoverPending && INTERACTIVE_PROMPT_REGEX.test(data)) {
        managed.info.handoverPending = true;
        managed.info.handoverPrompt = data.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "").trim().slice(-140);
        this.onHandover?.({ id, pending: true, prompt: managed.info.handoverPrompt });
      }
      this.onData(id, data);
    });

    term.onExit((ev) => {
      managed.info.alive = false;
      managed.info.handoverPending = false;
      if (managed.handoverResolve) {
        const out = managed.scrollback.slice(managed.captureStartOffset ?? 0);
        const res = managed.handoverResolve;
        managed.handoverResolve = undefined;
        res(out);
      }
      this.onExit(id, ev.exitCode);
    });

    return { id, shell: file, cwd: effectiveCwd, label };
  }

  list(): PtySessionInfo[] {
    return Array.from(this.sessions.values())
      .filter((s) => s.info.alive)
      .map((s) => ({ ...s.info }));
  }

  attach(id: string): { info: PtySessionInfo; replay: string } | null {
    const s = this.sessions.get(id);
    if (!s) return null;
    return { info: { ...s.info }, replay: s.scrollback };
  }

  /**
   * Crush-style interactive terminal execution: runs a command inside a visible PTY session,
   * automatically detects interactive prompts (password, y/N, MFA) to hand keyboard control
   * to the user, and resolves when the user clicks "Hand Back to Agent" or command finishes.
   */
  async runInteractiveCommand(
    cwd: string,
    command: string,
    preferredShell?: string,
    timeoutMs = 180_000,
  ): Promise<{ sessionId: string; output: string; handedOver: boolean }> {
    const existing = Array.from(this.sessions.values()).find((s) => s.info.alive && !s.handoverResolve);
    const sessionId = existing ? existing.info.id : this.create(cwd, preferredShell).id;
    const managed = this.sessions.get(sessionId)!;
    const marker = `__KX3_DONE_${crypto.randomUUID().slice(0, 6)}__`;
    managed.captureStartOffset = managed.scrollback.length;
    let handedOver = false;

    return new Promise((resolve) => {
      let finished = false;
      const done = (out: string) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        clearInterval(poller);
        managed.handoverResolve = undefined;
        managed.info.handoverPending = false;
        this.onHandover?.({ id: sessionId, pending: false });
        resolve({ sessionId, output: out.slice(-16_000), handedOver });
      };

      managed.handoverResolve = (out) => {
        handedOver = true;
        done(out);
      };

      const timer = setTimeout(() => {
        done(managed.scrollback.slice(managed.captureStartOffset ?? 0) + "\n[PTY command timed out]");
      }, timeoutMs);

      const poller = setInterval(() => {
        const delta = managed.scrollback.slice(managed.captureStartOffset ?? 0);
        if (delta.includes(marker)) {
          done(delta.split(marker)[0]);
        }
      }, 200);

      const wrapped =
        process.platform === "win32"
          ? `${command}; Write-Output "${marker}"\r`
          : `${command}; echo "${marker}"\n`;
      managed.term.write(wrapped);
    });
  }

  handBackToAgent(id: string): boolean {
    const s = this.sessions.get(id);
    if (!s || !s.handoverResolve) return false;
    const out = s.scrollback.slice(s.captureStartOffset ?? 0);
    const fn = s.handoverResolve;
    s.handoverResolve = undefined;
    s.info.handoverPending = false;
    this.onHandover?.({ id, pending: false });
    fn(out);
    return true;
  }

  openExternalTerminal(cwd: string, preferredShell?: string): { ok: boolean; error?: string } {
    const effectiveCwd = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
    try {
      if (process.platform === "win32") {
        // Prefer Windows Terminal (`wt.exe`), falling back cleanly to PowerShell / cmd
        const child = spawn("cmd.exe", ["/c", "start", "", "wt.exe", "-d", effectiveCwd], {
          cwd: effectiveCwd,
          detached: true,
          stdio: "ignore",
          windowsHide: true,
        });
        child.unref();
        void preferredShell;
        return { ok: true };
      }
      const sh = process.env.TERMINAL || "x-terminal-emulator";
      const child = spawn(sh, [], { cwd: effectiveCwd, detached: true, stdio: "ignore" });
      child.unref();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * Launches the ultra-fast standalone `kx3` CLI in its own dedicated elevated Administrator `cmd.exe`
   * window via standard Windows UAC elevation (`Start-Process -Verb RunAs`), falling back cleanly to
   * a non-elevated `cmd.exe` window if UAC is declined.
   */
  openStandaloneCli(cwd: string, opts?: { elevated?: boolean }): { ok: boolean; error?: string; cliPath?: string; launcherPath?: string; elevated?: boolean } {
    const trimmedCwd = (cwd ?? "").trim();
    const fallbackDir =
      this.defaultWorkspaceDir && fs.existsSync(this.defaultWorkspaceDir) ? this.defaultWorkspaceDir : os.homedir();
    const candidateCwd = trimmedCwd && trimmedCwd !== "." ? path.resolve(trimmedCwd) : fallbackDir;
    const effectiveCwd = fs.existsSync(candidateCwd) ? candidateCwd : fallbackDir;
    const binDir = this.userDataDir ? path.join(this.userDataDir, "bin") : os.tmpdir();
    const cliJs = this.resolveExecutableCliPath(binDir);
    if (!cliJs) {
      return { ok: false, error: `CLI entrypoint not found near ${__dirname}` };
    }
    const wantElevated = opts?.elevated !== false;
    try {
      this.ensureCliShim(this.userDataDir);
      const env = {
        ...process.env,
        KX3_USER_DATA: this.userDataDir || "",
        ELECTRON_RUN_AS_NODE: "1",
        FORCE_COLOR: "3",
        COLORTERM: "truecolor",
        TERM: "xterm-256color",
      };
      if (process.platform === "win32") {
        const launcher = path.join(binDir, "launch-kx3-cli.cmd");
        const script = buildStandaloneCliLauncherScript({
          userDataDir: this.userDataDir || "",
          binDir,
          cwd: effectiveCwd,
          cliJs,
          execPath: process.execPath,
        });
        fs.mkdirSync(path.dirname(launcher), { recursive: true });
        fs.writeFileSync(launcher, script, "utf8");

        const escPs = (v: string) => v.replace(/'/g, "''");
        const psScript = wantElevated
          ? [
              `$l = '${escPs(launcher)}'`,
              `$w = '${escPs(effectiveCwd)}'`,
              `$arg = '/k ""' + $l + '""'`,
              "try {",
              "  Start-Process -FilePath 'cmd.exe' -ArgumentList $arg -WorkingDirectory $w -Verb RunAs -ErrorAction Stop",
              "} catch {",
              "  Start-Process -FilePath 'cmd.exe' -ArgumentList $arg -WorkingDirectory $w",
              "}",
            ].join("\n")
          : [
              `$l = '${escPs(launcher)}'`,
              `$w = '${escPs(effectiveCwd)}'`,
              `$arg = '/k ""' + $l + '""'`,
              "Start-Process -FilePath 'cmd.exe' -ArgumentList $arg -WorkingDirectory $w",
            ].join("\n");

        const encoded = Buffer.from(psScript, "utf16le").toString("base64");
        const child = spawn(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
          {
            cwd: effectiveCwd,
            env,
            detached: true,
            stdio: "ignore",
            windowsHide: true,
          },
        );
        child.unref();
        return { ok: true, cliPath: cliJs, launcherPath: launcher, elevated: wantElevated };
      }
      const child = spawn(process.env.TERMINAL || "x-terminal-emulator", ["-e", "node", cliJs], {
        cwd: effectiveCwd,
        env,
        detached: true,
        stdio: "ignore",
      });
      child.unref();
      return { ok: true, cliPath: cliJs, elevated: false };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  write(id: string, data: string): void {
    this.sessions.get(id)?.term.write(data);
  }

  resize(id: string, cols: number, rows: number): void {
    const safeCols = Math.max(20, Math.min(400, Math.floor(cols)));
    const safeRows = Math.max(5, Math.min(200, Math.floor(rows)));
    try {
      this.sessions.get(id)?.term.resize(safeCols, safeRows);
    } catch {
      // ignore race with exited pty
    }
  }

  kill(id: string): void {
    const managed = this.sessions.get(id);
    if (!managed) return;
    this.sessions.delete(id);
    try {
      managed.term.kill();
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
