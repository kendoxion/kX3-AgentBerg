import crypto from "node:crypto";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { redactSecrets } from "../../shared/domain/secretRedactor";
import type { BgShellJobInfo } from "../../shared/types/settings";
import { ALPINE_DISTRO_NAME, detectWindowsBashPaths, type LinuxEnvManager } from "../linux/linuxEnvManager";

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

interface ManagedBgJob {
  id: string;
  command: string;
  mode: BgShellJobInfo["mode"];
  cwd: string;
  startedAtMs: number;
  proc: ChildProcess;
  buffer: string;
  running: boolean;
  exitCode: number | null;
}

const MAX_SCROLLBACK_CHARS = 100_000;
const MAX_BG_BUFFER_CHARS = 32_000;
const ANSI_CSI_RE = /\u001B\[[0-?]*[ -/]*[@-~]/g;
const ANSI_OSC_RE = /\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)/g;
const INTERACTIVE_PROMPT_REGEX =
  /(password\s*[:?]|passphrase\s*[:?]|\[y\/n\]|\[Y\/n\]|\(yes\/no\)|enter\s+otp|verification\s+code|press any key|continue\?)/i;

export function stripControlNoise(text: string): string {
  return text
    .replace(ANSI_OSC_RE, "")
    .replace(ANSI_CSI_RE, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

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

export interface ResolvedShellSpec {
  file: string;
  args: string[];
  label: string;
  effectiveProfile: BgShellJobInfo["mode"];
}

export function resolveShellBinary(
  preferred?: string,
  opts?: {
    alpineReady?: boolean;
    alpineDistroName?: string;
    hasOtherWsl?: boolean;
    gitBashPath?: string | null;
    msys2BashPath?: string | null;
    platform?: NodeJS.Platform;
    existsFn?: (p: string) => boolean;
  },
): ResolvedShellSpec {
  const plat = opts?.platform ?? process.platform;
  const exists = opts?.existsFn ?? fs.existsSync;

  if (plat === "win32") {
    const detectedBash =
      opts?.gitBashPath !== undefined || opts?.msys2BashPath !== undefined
        ? { gitBashPath: opts?.gitBashPath ?? null, msys2BashPath: opts?.msys2BashPath ?? null }
        : detectWindowsBashPaths(process.env, exists);

    if (preferred === "linux") {
      if (opts?.alpineReady !== false) {
        return {
          file: "wsl.exe",
          args: ["-d", opts?.alpineDistroName ?? ALPINE_DISTRO_NAME],
          label: "Alpine",
          effectiveProfile: "linux",
        };
      }
      if (opts?.hasOtherWsl) {
        return { file: "wsl.exe", args: [], label: "WSL", effectiveProfile: "wsl" };
      }
      const fallbackBash = detectedBash.gitBashPath ?? detectedBash.msys2BashPath;
      if (fallbackBash) {
        return { file: fallbackBash, args: ["--login"], label: "Git Bash", effectiveProfile: "bash" };
      }
    }
    if (preferred === "cmd") return { file: "cmd.exe", args: [], label: "cmd", effectiveProfile: "cmd" };
    if (preferred === "wsl") return { file: "wsl.exe", args: [], label: "WSL", effectiveProfile: "wsl" };
    if (preferred === "bash") {
      const bashBin = detectedBash.gitBashPath ?? detectedBash.msys2BashPath ?? "C:\\Program Files\\Git\\bin\\bash.exe";
      return { file: bashBin, args: ["--login"], label: "Git Bash", effectiveProfile: "bash" };
    }
    if (preferred === "pwsh" || !preferred) {
      const pwsh7 = "C:\\Program Files\\PowerShell\\7\\pwsh.exe";
      if (exists(pwsh7)) return { file: pwsh7, args: ["-NoLogo"], label: "pwsh", effectiveProfile: "pwsh" };
    }
    return { file: "powershell.exe", args: ["-NoLogo"], label: "powershell", effectiveProfile: "pwsh" };
  }
  const sh = process.env.SHELL || "/bin/bash";
  return { file: sh, args: [], label: path.basename(sh) || "sh", effectiveProfile: "bash" };
}

export class PtyManager {
  private readonly sessions = new Map<string, ManagedPtySession>();
  private readonly bgJobs = new Map<string, ManagedBgJob>();
  private ptyLib: PtyModule | null = null;
  private shimBinDir: string | null = null;
  private linuxEnv: LinuxEnvManager | null = null;

  constructor(
    private readonly onData: (id: string, data: string) => void,
    private readonly onExit: (id: string, exitCode: number) => void,
    private readonly onHandover?: (payload: { id: string; pending: boolean; prompt?: string }) => void,
    private readonly userDataDir?: string,
    private readonly defaultWorkspaceDir?: string,
  ) {}

  setLinuxEnv(linuxEnv: LinuxEnvManager): void {
    this.linuxEnv = linuxEnv;
  }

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
    const caps = this.linuxEnv?.getState().capabilities;
    const { file, args, label } = resolveShellBinary(preferredShell, {
      alpineReady: caps ? caps.alpineDistroInstalled : true,
      alpineDistroName: caps?.alpineDistroName ?? ALPINE_DISTRO_NAME,
      hasOtherWsl: caps ? caps.wslDistros.length > 0 : false,
      gitBashPath: caps?.gitBashPath,
      msys2BashPath: caps?.msys2BashPath,
    });
    const id = crypto.randomUUID().slice(0, 10);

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

  // ---- Background Shell Job Manager (`bg_shell`) ----

  startBgJob(input: {
    command: string;
    cwd?: string;
    useLinux?: boolean;
    mode?: BgShellJobInfo["mode"];
  }): BgShellJobInfo {
    const cmd = input.command.trim();
    if (!cmd) throw new Error("Background shell command cannot be empty.");

    const fallbackDir =
      this.defaultWorkspaceDir && fs.existsSync(this.defaultWorkspaceDir) ? this.defaultWorkspaceDir : os.homedir();
    const effectiveCwd = input.cwd && fs.existsSync(input.cwd) ? input.cwd : fallbackDir;
    const caps = this.linuxEnv?.getState().capabilities;
    const id = `bg-${crypto.randomUUID().slice(0, 8)}`;

    let spawnFile: string;
    let spawnArgs: string[];
    let mode: BgShellJobInfo["mode"];

    if (process.platform === "win32") {
      const wantLinux = input.mode === "linux" || (input.mode === undefined && input.useLinux !== false);
      if (wantLinux && caps?.alpineDistroInstalled) {
        spawnFile = "wsl.exe";
        spawnArgs = ["-d", caps.alpineDistroName, "--", "sh", "-lc", cmd];
        mode = "linux";
      } else if (input.mode === "wsl" || (wantLinux && (caps?.wslDistros.length ?? 0) > 0)) {
        spawnFile = "wsl.exe";
        spawnArgs = ["--", "sh", "-lc", cmd];
        mode = "wsl";
      } else if (input.mode === "bash" || (wantLinux && (caps?.gitBashPath || caps?.msys2BashPath))) {
        const bashBin = caps?.gitBashPath ?? caps?.msys2BashPath ?? detectWindowsBashPaths().gitBashPath;
        if (bashBin) {
          spawnFile = bashBin;
          spawnArgs = ["-lc", cmd];
          mode = "bash";
        } else {
          spawnFile = "powershell.exe";
          spawnArgs = ["-NoLogo", "-NoProfile", "-Command", cmd];
          mode = "pwsh";
        }
      } else if (input.mode === "cmd") {
        spawnFile = "cmd.exe";
        spawnArgs = ["/d", "/s", "/c", cmd];
        mode = "cmd";
      } else {
        const pwsh7 = "C:\\Program Files\\PowerShell\\7\\pwsh.exe";
        spawnFile = fs.existsSync(pwsh7) ? pwsh7 : "powershell.exe";
        spawnArgs = ["-NoLogo", "-NoProfile", "-Command", cmd];
        mode = "pwsh";
      }
    } else {
      spawnFile = "/bin/sh";
      spawnArgs = ["-lc", cmd];
      mode = "bash";
    }

    const proc = spawn(spawnFile, spawnArgs, {
      cwd: effectiveCwd,
      windowsHide: true,
      env: { ...process.env, WSL_UTF8: "1", TERM: "xterm-256color" },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const job: ManagedBgJob = {
      id,
      command: cmd,
      mode,
      cwd: effectiveCwd,
      startedAtMs: Date.now(),
      proc,
      buffer: "",
      running: true,
      exitCode: null,
    };
    this.bgJobs.set(id, job);

    const append = (chunk: Buffer) => {
      job.buffer = (job.buffer + chunk.toString("utf8")).slice(-MAX_BG_BUFFER_CHARS);
    };
    proc.stdout?.on("data", append);
    proc.stderr?.on("data", append);
    proc.once("error", (err) => {
      job.buffer = (job.buffer + `\n[spawn error] ${err.message}\n`).slice(-MAX_BG_BUFFER_CHARS);
      job.running = false;
      job.exitCode = -1;
    });
    proc.once("exit", (code) => {
      job.running = false;
      job.exitCode = typeof code === "number" ? code : -1;
    });

    return this.snapshotBgJob(job, 4000, true);
  }

  pollBgJob(id: string, tailChars = 4000, redact = true): BgShellJobInfo | null {
    const job = this.bgJobs.get(id);
    if (!job) return null;
    return this.snapshotBgJob(job, Math.max(200, Math.min(16_000, tailChars)), redact);
  }

  stopBgJob(id: string): boolean {
    const job = this.bgJobs.get(id);
    if (!job) return false;
    if (job.running) {
      const pid = job.proc.pid;
      try {
        job.proc.kill("SIGTERM");
      } catch {
        // ignore
      }
      if (pid && process.platform === "win32") {
        try {
          execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }, () => undefined);
        } catch {
          // ignore
        }
      }
      job.running = false;
      if (job.exitCode === null) job.exitCode = -9;
    }
    return true;
  }

  listBgJobs(redact = true): BgShellJobInfo[] {
    return Array.from(this.bgJobs.values())
      .sort((a, b) => b.startedAtMs - a.startedAtMs)
      .map((j) => this.snapshotBgJob(j, 600, redact));
  }

  activeBgCount(): number {
    let count = 0;
    for (const j of this.bgJobs.values()) {
      if (j.running) count++;
    }
    return count;
  }

  private snapshotBgJob(job: ManagedBgJob, tailChars: number, redact: boolean): BgShellJobInfo {
    const raw = job.buffer.slice(-tailChars);
    const cleaned = stripControlNoise(raw);
    const outputTail = redact ? redactSecrets(cleaned) : cleaned;
    return {
      id: job.id,
      command: job.command,
      mode: job.mode,
      cwd: job.cwd,
      pid: job.proc.pid ?? null,
      startedAtMs: job.startedAtMs,
      running: job.running,
      exitCode: job.exitCode,
      outputTail,
    };
  }

  killAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.kill(id);
    }
    for (const id of Array.from(this.bgJobs.keys())) {
      this.stopBgJob(id);
    }
  }
}
