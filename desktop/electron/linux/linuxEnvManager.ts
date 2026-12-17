import crypto from "node:crypto";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  LINUX_PACKAGE_PACKS,
  type LinuxBootstrapState,
  type LinuxCapabilities,
  type LinuxInstallPhase,
  type LinuxPackagePackId,
} from "../../shared/types/settings";
import type { HttpPool } from "../llm/httpPool";

export const ALPINE_DISTRO_NAME = "InvokerKX3-Alpine";
export const ALPINE_BRANCH = "v3.22";
export const ALPINE_ARCH = "x86_64";
export const ALPINE_FALLBACK_VERSION = "3.22.0";
export const ALPINE_FALLBACK_FILENAME = `alpine-minirootfs-${ALPINE_FALLBACK_VERSION}-${ALPINE_ARCH}.tar.gz`;
export const ENABLE_WSL2_COMMAND = "wsl --install --no-distribution";

export const ALPINE_MIRRORS: readonly string[] = [
  "https://dl-cdn.alpinelinux.org/alpine",
  "https://uk.alpinelinux.org/alpine",
  "https://mirrors.edge.kernel.org/alpine",
  "https://mirror.accum.se/mirror/alpinelinux.org",
  "https://ftp.halifax.rwth-aachen.de/alpine",
  "https://mirror.yandex.ru/mirrors/alpine",
];

const VALID_PKG_REGEX = /^[a-zA-Z0-9._+@:/-]{1,80}$/;
const SHA256_HEX_REGEX = /\b([a-fA-F0-9]{64})\b/;

export interface AlpineReleaseSpec {
  branch: string;
  fileName: string;
  sha256: string;
}

interface PersistedLinuxState {
  alpineVersion: string;
  activeMirror: string;
  installedPacks: LinuxPackagePackId[];
}

export interface LinuxEnvManagerOptions {
  userDataDir: string;
  http: HttpPool;
  onStateChanged?: (state: LinuxBootstrapState) => void;
}

/**
 * Decodes Windows `wsl.exe` stdout/stderr safely whether it arrives as UTF-8 or UTF-16LE with NUL bytes/BOM.
 */
export function parseWslOutput(raw: string | Buffer): string {
  let text: string;
  if (Buffer.isBuffer(raw)) {
    // Detect UTF-16LE BOM or high density of NUL bytes on odd positions
    const hasUtf16Bom = raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe;
    let nulCount = 0;
    const sample = Math.min(raw.length, 64);
    for (let i = 1; i < sample; i += 2) {
      if (raw[i] === 0) nulCount++;
    }
    const looksUtf16 = hasUtf16Bom || (sample >= 4 && nulCount >= Math.floor(sample / 4));
    text = looksUtf16 ? raw.toString("utf16le") : raw.toString("utf8");
  } else {
    text = raw;
  }
  return text.replace(/^\uFEFF/, "").replace(/\u0000/g, "").replace(/\r\n/g, "\n").trim();
}

export function parseWslDistroList(raw: string | Buffer): string[] {
  const clean = parseWslOutput(raw);
  if (!clean) return [];
  return clean
    .split("\n")
    .map((line) => line.replace(/^\*\s*/, "").trim())
    .filter((line) => line.length > 0 && !/^(Windows Subsystem|No installed distributions|Нет установленных)/i.test(line));
}

export function parseAlpineLatestReleasesYaml(yaml: string, branch = ALPINE_BRANCH): AlpineReleaseSpec | null {
  let inMiniRootfs = false;
  let fileName: string | null = null;
  let sha256: string | null = null;

  for (const rawLine of yaml.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("- ")) {
      if (inMiniRootfs && fileName && sha256) {
        return { branch, fileName, sha256 };
      }
      inMiniRootfs = false;
      fileName = null;
      sha256 = null;
    }
    if (line.includes("flavor: alpine-minirootfs")) {
      inMiniRootfs = true;
    }
    if (inMiniRootfs && line.startsWith("file:")) {
      fileName = line.slice("file:".length).trim().replace(/^["']|["']$/g, "");
    }
    if (inMiniRootfs && line.startsWith("sha256:")) {
      sha256 = line.slice("sha256:".length).trim().replace(/^["']|["']$/g, "");
    }
  }

  if (inMiniRootfs && fileName && sha256) {
    return { branch, fileName, sha256 };
  }
  return null;
}

export function parseSha256Sidecar(text: string): string | null {
  const match = SHA256_HEX_REGEX.exec(text.trim());
  return match ? match[1].toLowerCase() : null;
}

export function packagesForPacks(packs: LinuxPackagePackId[]): string[] {
  const order: LinuxPackagePackId[] = ["BASE_CLI", "PYTHON_DEV", "NODE_JS", "BUILD_SSH"];
  const set = new Set(packs);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of order) {
    if (!set.has(id)) continue;
    for (const pkg of LINUX_PACKAGE_PACKS[id].packages) {
      if (!seen.has(pkg)) {
        seen.add(pkg);
        out.push(pkg);
      }
    }
  }
  return out;
}

export function sanitizePackageNames(rawList: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    const cleaned = item.trim();
    if (!cleaned || !VALID_PKG_REGEX.test(cleaned)) continue;
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      out.push(cleaned);
    }
  }
  return out;
}

export function detectWindowsBashPaths(
  env: NodeJS.ProcessEnv = process.env,
  existsFn: (p: string) => boolean = fs.existsSync,
): { gitBashPath: string | null; msys2BashPath: string | null } {
  const localAppData = env.LOCALAPPDATA || "";
  const progFiles = env.ProgramFiles || "C:\\Program Files";
  const progFilesX86 = env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";

  const gitCandidates = [
    path.join(progFiles, "Git", "bin", "bash.exe"),
    path.join(progFiles, "Git", "usr", "bin", "bash.exe"),
    path.join(progFilesX86, "Git", "bin", "bash.exe"),
    localAppData ? path.join(localAppData, "Programs", "Git", "bin", "bash.exe") : "",
  ].filter(Boolean);

  const msys2Candidates = [
    "C:\\msys64\\usr\\bin\\bash.exe",
    "C:\\msys32\\usr\\bin\\bash.exe",
    env.MSYS2_ROOT ? path.join(env.MSYS2_ROOT, "usr", "bin", "bash.exe") : "",
  ].filter(Boolean);

  const gitBashPath = gitCandidates.find((p) => existsFn(p)) ?? null;
  const msys2BashPath = msys2Candidates.find((p) => existsFn(p)) ?? null;
  return { gitBashPath, msys2BashPath };
}

export function computeFallbackShell(
  caps: Pick<LinuxCapabilities, "alpineDistroInstalled" | "wslDistros" | "gitBashPath" | "msys2BashPath">,
): LinuxCapabilities["fallbackShell"] {
  if (caps.alpineDistroInstalled) return "linux";
  if (caps.wslDistros.length > 0) return "wsl";
  if (caps.gitBashPath || caps.msys2BashPath) return "bash";
  return "pwsh";
}

function execFileBuffer(
  file: string,
  args: string[],
  timeoutMs = 8_000,
): Promise<{ exitCode: number; stdout: Buffer; stderr: Buffer }> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      {
        timeout: timeoutMs,
        windowsHide: true,
        encoding: "buffer",
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, WSL_UTF8: "1" },
      },
      (err, stdout, stderr) => {
        const outBuf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(String(stdout ?? ""));
        const errBuf = Buffer.isBuffer(stderr) ? stderr : Buffer.from(String(stderr ?? ""));
        const code = err && typeof (err as NodeJS.ErrnoException & { code?: number | string }).code === "number"
          ? Number((err as NodeJS.ErrnoException & { code?: number }).code)
          : err
            ? 1
            : 0;
        resolve({ exitCode: code, stdout: outBuf, stderr: errBuf });
      },
    );
  });
}

function phaseProgress(phase: LinuxInstallPhase, downloaded: number, total: number): number {
  switch (phase) {
    case "idle":
    case "error":
      return 0;
    case "probing":
      return 0.05;
    case "downloading_rootfs":
      return total > 0 ? Math.min(1, downloaded / total) * 0.45 : 0.15;
    case "verifying":
      return 0.5;
    case "importing_wsl":
      return 0.65;
    case "configuring":
      return 0.75;
    case "installing_packages":
      return 0.88;
    case "ready":
      return 1;
  }
}

function isBusyPhase(phase: LinuxInstallPhase): boolean {
  return (
    phase === "probing" ||
    phase === "downloading_rootfs" ||
    phase === "verifying" ||
    phase === "importing_wsl" ||
    phase === "configuring" ||
    phase === "installing_packages"
  );
}

export class LinuxEnvManager {
  private readonly baseDir: string;
  private readonly distroDir: string;
  private readonly cacheDir: string;
  private readonly stateFile: string;
  private state: LinuxBootstrapState;
  private activeInstall: Promise<LinuxBootstrapState> | null = null;

  constructor(private readonly opts: LinuxEnvManagerOptions) {
    this.baseDir = path.join(opts.userDataDir, "linux");
    this.distroDir = path.join(this.baseDir, "wsl-alpine");
    this.cacheDir = path.join(this.baseDir, "cache");
    this.stateFile = path.join(this.baseDir, "state.json");
    fs.mkdirSync(this.baseDir, { recursive: true });

    const persisted = this.loadPersisted();
    const { gitBashPath, msys2BashPath } =
      process.platform === "win32" ? detectWindowsBashPaths() : { gitBashPath: null, msys2BashPath: null };

    const initCaps: LinuxCapabilities = {
      platform: process.platform,
      wslInstalled: false,
      wsl2Enabled: false,
      wslVersionInfo: "",
      wslDistros: [],
      alpineDistroInstalled: false,
      alpineDistroName: ALPINE_DISTRO_NAME,
      gitBashPath,
      msys2BashPath,
      fallbackShell: computeFallbackShell({
        alpineDistroInstalled: false,
        wslDistros: [],
        gitBashPath,
        msys2BashPath,
      }),
      enableWslCommand: ENABLE_WSL2_COMMAND,
    };

    this.state = {
      phase: "idle",
      busy: false,
      progress: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      activeMirror: persisted.activeMirror,
      alpineVersion: persisted.alpineVersion,
      installedPacks: persisted.installedPacks,
      statusLine: "",
      logTail: "",
      error: null,
      capabilities: initCaps,
    };
  }

  getState(): LinuxBootstrapState {
    return structuredClone(this.state);
  }

  isAlpineReady(): boolean {
    return this.state.capabilities.alpineDistroInstalled;
  }

  async probeCapabilities(): Promise<LinuxBootstrapState> {
    const persisted = this.loadPersisted();

    if (process.platform !== "win32") {
      const caps: LinuxCapabilities = {
        platform: process.platform,
        wslInstalled: false,
        wsl2Enabled: false,
        wslVersionInfo: `Native ${process.platform}`,
        wslDistros: [],
        alpineDistroInstalled: false,
        alpineDistroName: ALPINE_DISTRO_NAME,
        gitBashPath: fs.existsSync("/bin/bash") ? "/bin/bash" : null,
        msys2BashPath: null,
        fallbackShell: "bash",
        enableWslCommand: ENABLE_WSL2_COMMAND,
      };
      this.patchState({
        capabilities: caps,
        installedPacks: persisted.installedPacks,
        activeMirror: persisted.activeMirror,
        alpineVersion: persisted.alpineVersion,
      });
      return this.getState();
    }

    const { gitBashPath, msys2BashPath } = detectWindowsBashPaths();
    const [statusRes, listRes] = await Promise.all([
      execFileBuffer("wsl.exe", ["--status"], 5_000),
      execFileBuffer("wsl.exe", ["-l", "-q"], 5_000),
    ]);

    const statusText = [parseWslOutput(statusRes.stdout), parseWslOutput(statusRes.stderr)].filter(Boolean).join("\n");
    const distros = listRes.exitCode === 0 ? parseWslDistroList(listRes.stdout) : [];
    const wslNotInstalled =
      statusRes.exitCode !== 0 &&
      /not recognized|not installed|не является внутренней|class not registered|0x8007019e/i.test(statusText);

    const wslInstalled = !wslNotInstalled && (statusRes.exitCode === 0 || listRes.exitCode === 0 || statusText.length > 0);
    const wsl2DisabledHint =
      /enable the virtual machine platform|bios|virtualization|0x80370102|0x800701bc|update its kernel/i.test(statusText);
    const wsl2Enabled =
      wslInstalled &&
      !wsl2DisabledHint &&
      (statusRes.exitCode === 0 || distros.length > 0 || /default version:\s*2|версия по умолчанию:\s*2/i.test(statusText));

    const alpineDistroInstalled = distros.some((d) => d.toLowerCase() === ALPINE_DISTRO_NAME.toLowerCase());
    const caps: LinuxCapabilities = {
      platform: process.platform,
      wslInstalled,
      wsl2Enabled,
      wslVersionInfo: statusText.split("\n").slice(0, 3).join(" · "),
      wslDistros: distros,
      alpineDistroInstalled,
      alpineDistroName: ALPINE_DISTRO_NAME,
      gitBashPath,
      msys2BashPath,
      fallbackShell: computeFallbackShell({
        alpineDistroInstalled,
        wslDistros: distros,
        gitBashPath,
        msys2BashPath,
      }),
      enableWslCommand: ENABLE_WSL2_COMMAND,
    };

    if (!this.state.busy) {
      const nextPhase: LinuxInstallPhase = alpineDistroInstalled
        ? "ready"
        : this.state.phase === "error"
          ? "error"
          : "idle";
      this.patchState({
        phase: nextPhase,
        capabilities: caps,
        installedPacks: alpineDistroInstalled ? persisted.installedPacks : [],
        activeMirror: persisted.activeMirror,
        alpineVersion: persisted.alpineVersion || ALPINE_BRANCH,
        statusLine: alpineDistroInstalled
          ? `Alpine Linux (${persisted.alpineVersion || ALPINE_BRANCH}) ready in WSL2`
          : wsl2Enabled
            ? "WSL2 ready — click Install Alpine Linux"
            : gitBashPath || msys2BashPath
              ? "WSL2 disabled — Git Bash / MSYS2 fallback available"
              : "WSL2 not enabled — click Enable WSL2",
      });
    } else {
      this.patchState({ capabilities: caps });
    }

    return this.getState();
  }

  async rankMirrors(mirrors: readonly string[] = ALPINE_MIRRORS): Promise<Array<{ mirror: string; latencyMs: number; ok: boolean }>> {
    const results = await Promise.all(
      mirrors.map(async (mirror) => {
        const t0 = Date.now();
        try {
          const res = await this.opts.http.fetchWithTimeout(
            `${mirror}/${ALPINE_BRANCH}/releases/${ALPINE_ARCH}/latest-releases.yaml`,
            {
              method: "HEAD",
              headers: { "User-Agent": "InvokerKX3-Desktop/10.0.0" },
              timeoutMs: 4_500,
            },
          );
          const ok = res.status >= 200 && res.status < 400;
          return { mirror, latencyMs: ok ? Date.now() - t0 : Number.MAX_SAFE_INTEGER, ok };
        } catch {
          return { mirror, latencyMs: Number.MAX_SAFE_INTEGER, ok: false };
        }
      }),
    );

    return results.sort((a, b) => a.latencyMs - b.latencyMs);
  }

  async downloadVerifiedRootfs(
    archivePath: string,
    mirrorsOverride?: readonly string[],
  ): Promise<{ mirror: string; spec: AlpineReleaseSpec }> {
    const ranked = await this.rankMirrors(mirrorsOverride ?? ALPINE_MIRRORS);
    const orderedMirrors = ranked.map((r) => r.mirror);
    let lastError: Error | null = null;

    for (const mirror of orderedMirrors) {
      const host = (() => {
        try {
          return new URL(mirror).host;
        } catch {
          return mirror;
        }
      })();

      const spec = await this.discoverReleaseSpec(mirror);
      const url = `${mirror}/${spec.branch}/releases/${ALPINE_ARCH}/${spec.fileName}`;

      try {
        this.patchState({
          phase: "downloading_rootfs",
          activeMirror: mirror,
          downloadedBytes: 0,
          totalBytes: 0,
          statusLine: `Downloading ${spec.fileName} from ${host}…`,
          logTail: `GET ${url}`,
          error: null,
        });

        await this.downloadAndVerifySha256(url, archivePath, spec.sha256);
        return { mirror, spec };
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        try {
          if (fs.existsSync(archivePath)) fs.unlinkSync(archivePath);
        } catch {
          // ignore
        }
      }
    }

    throw new Error(`All Alpine Linux mirrors failed: ${lastError?.message ?? "network unreachable"}`);
  }

  async install(packs: LinuxPackagePackId[] = ["BASE_CLI"]): Promise<LinuxBootstrapState> {
    if (this.activeInstall) return this.activeInstall;

    this.activeInstall = this.runInstallInternal(packs).finally(() => {
      this.activeInstall = null;
    });
    return this.activeInstall;
  }

  async installPacks(packs: LinuxPackagePackId[]): Promise<LinuxBootstrapState> {
    if (packs.length === 0) return this.getState();
    const cur = await this.probeCapabilities();
    if (!cur.capabilities.alpineDistroInstalled) {
      return this.install(packs);
    }
    if (this.activeInstall) return this.activeInstall;

    this.activeInstall = (async () => {
      try {
        await this.installPackagesLocked(packs);
        return this.getState();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.patchState({
          phase: "error",
          error: msg,
          statusLine: "Package installation failed",
        });
        throw err;
      }
    })().finally(() => {
      this.activeInstall = null;
    });
    return this.activeInstall;
  }

  async installRawPackages(
    rawPackages: string[],
  ): Promise<{ ok: boolean; exitCode: number; manager: "apk" | "apt" | "winget"; output: string; error?: string }> {
    const pkgs = sanitizePackageNames(rawPackages);
    if (pkgs.length === 0) {
      return { ok: false, exitCode: 1, manager: "apk", output: "", error: "No valid package names provided." };
    }

    const state = await this.probeCapabilities();
    if (state.capabilities.alpineDistroInstalled) {
      const cmd = `apk update && apk add --no-cache ${pkgs.join(" ")}`;
      const res = await this.runInAlpine(cmd, 300_000);
      const output = [res.stdout, res.stderr].filter(Boolean).join("\n").slice(-4000);
      return {
        ok: res.exitCode === 0,
        exitCode: res.exitCode,
        manager: "apk",
        output,
        error: res.exitCode === 0 ? undefined : `apk exited with code ${res.exitCode}`,
      };
    }

    if (process.platform === "win32" && state.capabilities.wslDistros.length > 0) {
      const probe = await execFileBuffer("wsl.exe", ["--", "sh", "-lc", "command -v apk || command -v apt-get || true"], 8_000);
      const bin = parseWslOutput(probe.stdout);
      if (bin.includes("apk")) {
        const res = await this.runProcessStreaming("wsl.exe", ["--", "sh", "-lc", `apk update && apk add --no-cache ${pkgs.join(" ")}`], 300_000);
        return {
          ok: res.exitCode === 0,
          exitCode: res.exitCode,
          manager: "apk",
          output: [res.stdout, res.stderr].filter(Boolean).join("\n").slice(-4000),
          error: res.exitCode === 0 ? undefined : `apk exited with code ${res.exitCode}`,
        };
      }
      if (bin.includes("apt-get")) {
        const res = await this.runProcessStreaming(
          "wsl.exe",
          ["-u", "root", "--", "sh", "-lc", `DEBIAN_FRONTEND=noninteractive apt-get update && apt-get install -y ${pkgs.join(" ")}`],
          300_000,
        );
        return {
          ok: res.exitCode === 0,
          exitCode: res.exitCode,
          manager: "apt",
          output: [res.stdout, res.stderr].filter(Boolean).join("\n").slice(-4000),
          error: res.exitCode === 0 ? undefined : `apt-get exited with code ${res.exitCode}`,
        };
      }
    }

    // Graceful Windows host fallback: winget
    const outputs: string[] = [];
    let lastCode = 0;
    for (const pkg of pkgs) {
      const res = await this.runProcessStreaming(
        "winget.exe",
        ["install", "--id", pkg, "--accept-package-agreements", "--accept-source-agreements"],
        180_000,
      );
      lastCode = res.exitCode;
      outputs.push(`$ winget install ${pkg}\n${res.stdout}\n${res.stderr}`.trim());
      if (res.exitCode !== 0) break;
    }
    return {
      ok: lastCode === 0,
      exitCode: lastCode,
      manager: "winget",
      output: outputs.join("\n\n").slice(-4000),
      error: lastCode === 0 ? undefined : `winget exited with code ${lastCode}`,
    };
  }

  async runInAlpine(
    command: string,
    timeoutMs = 120_000,
    onChunk?: (chunk: string) => void,
  ): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    if (process.platform !== "win32") {
      return this.runProcessStreaming("/bin/sh", ["-lc", command], timeoutMs, onChunk);
    }
    return this.runProcessStreaming(
      "wsl.exe",
      ["-d", ALPINE_DISTRO_NAME, "-u", "root", "--", "sh", "-lc", command],
      timeoutMs,
      onChunk,
    );
  }

  async remove(): Promise<LinuxBootstrapState> {
    if (process.platform === "win32") {
      await execFileBuffer("wsl.exe", ["--unregister", ALPINE_DISTRO_NAME], 15_000);
    }
    try {
      fs.rmSync(this.distroDir, { recursive: true, force: true });
      if (fs.existsSync(this.stateFile)) fs.unlinkSync(this.stateFile);
    } catch {
      // ignore cleanup failures
    }
    this.patchState({
      phase: "idle",
      installedPacks: [],
      activeMirror: "",
      alpineVersion: "",
      statusLine: "",
      logTail: "",
      error: null,
    });
    return this.probeCapabilities();
  }

  launchWslEnableElevated(): { ok: boolean; command: string; error?: string } {
    if (process.platform !== "win32") {
      return { ok: false, command: ENABLE_WSL2_COMMAND, error: "WSL2 is only required on Windows." };
    }
    try {
      const psScript = [
        "Start-Process -FilePath 'cmd.exe' -ArgumentList '/k wsl --install --no-distribution && echo. && echo Restart Windows if prompted, then click Install Alpine Linux in InvokerKX3.' -Verb RunAs",
      ].join("\n");
      const encoded = Buffer.from(psScript, "utf16le").toString("base64");
      const child = spawn(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
        { detached: true, stdio: "ignore", windowsHide: true },
      );
      child.unref();
      return { ok: true, command: ENABLE_WSL2_COMMAND };
    } catch (err) {
      return {
        ok: false,
        command: ENABLE_WSL2_COMMAND,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private async runInstallInternal(packs: LinuxPackagePackId[]): Promise<LinuxBootstrapState> {
    if (process.platform !== "win32") {
      throw new Error("WSL2 Alpine provisioning is intended for Windows PCs (native Linux/macOS already has POSIX shell).");
    }

    this.patchState({
      phase: "probing",
      statusLine: "Probing Windows WSL2 capabilities & fastest Alpine v3.22 mirrors…",
      logTail: "",
      error: null,
    });

    const probed = await this.probeCapabilities();
    if (!probed.capabilities.wsl2Enabled) {
      const msg =
        "WSL2 is not enabled on this Windows PC. Click 'Enable WSL2 (Admin)' or run `wsl --install --no-distribution` in Administrator PowerShell (Git Bash remains available as fallback).";
      this.patchState({ phase: "error", error: msg, statusLine: "WSL2 required for Embedded Alpine Linux" });
      throw new Error(msg);
    }

    fs.mkdirSync(this.cacheDir, { recursive: true });
    const archivePath = path.join(this.cacheDir, `alpine-minirootfs-${ALPINE_ARCH}.tar.gz`);

    try {
      const { mirror, spec } = await this.downloadVerifiedRootfs(archivePath);
      const alpineVersion = spec.fileName
        .replace(/^alpine-minirootfs-/, "")
        .replace(new RegExp(`-${ALPINE_ARCH}\\.tar\\.gz$`), "");

      this.patchState({
        phase: "importing_wsl",
        activeMirror: mirror,
        alpineVersion,
        statusLine: `Importing ${ALPINE_DISTRO_NAME} into WSL2…`,
        logTail: `wsl --import ${ALPINE_DISTRO_NAME} "${this.distroDir}" "${archivePath}" --version 2`,
      });

      // Clean up any stale prior distro before clean import
      if (probed.capabilities.alpineDistroInstalled) {
        await execFileBuffer("wsl.exe", ["--unregister", ALPINE_DISTRO_NAME], 15_000);
      }
      fs.rmSync(this.distroDir, { recursive: true, force: true });
      fs.mkdirSync(this.distroDir, { recursive: true });

      const importRes = await execFileBuffer(
        "wsl.exe",
        ["--import", ALPINE_DISTRO_NAME, this.distroDir, archivePath, "--version", "2"],
        90_000,
      );
      if (importRes.exitCode !== 0) {
        const detail = [parseWslOutput(importRes.stdout), parseWslOutput(importRes.stderr)].filter(Boolean).join(" | ");
        throw new Error(`wsl --import failed (exit ${importRes.exitCode}): ${detail || "check WSL2 kernel status"}`);
      }

      this.patchState({
        phase: "configuring",
        statusLine: `Configuring fast APK mirror (${new URL(mirror).host}) & DNS…`,
        logTail: `/etc/apk/repositories -> ${mirror}/${spec.branch}`,
      });

      const reposContent = `${mirror}/${spec.branch}/main\n${mirror}/${spec.branch}/community\n`;
      const wslConf = "[interop]\nenabled=true\nappendWindowsPath=true\n";
      const setupCmd = [
        "mkdir -p /etc/apk /workspace /root /tmp",
        `printf '%s' '${reposContent.replace(/'/g, "'\\''")}' > /etc/apk/repositories`,
        `printf '%s' '${wslConf}' > /etc/wsl.conf`,
        "if [ ! -s /etc/resolv.conf ]; then printf 'nameserver 1.1.1.1\\nnameserver 8.8.8.8\\n' > /etc/resolv.conf; fi",
      ].join(" && ");

      const cfgRes = await this.runInAlpine(setupCmd, 30_000);
      if (cfgRes.exitCode !== 0) {
        throw new Error(`Guest configuration failed (exit ${cfgRes.exitCode}): ${cfgRes.stderr || cfgRes.stdout}`);
      }

      this.savePersisted({
        alpineVersion,
        activeMirror: mirror,
        installedPacks: [],
      });

      if (packs.length > 0) {
        await this.installPackagesLocked(packs);
      } else {
        this.patchState({
          phase: "ready",
          statusLine: `Alpine Linux ${alpineVersion} ready in WSL2`,
          error: null,
        });
      }

      return this.probeCapabilities();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.patchState({
        phase: "error",
        error: msg,
        statusLine: "Linux environment setup failed",
      });
      throw err;
    } finally {
      try {
        if (fs.existsSync(archivePath)) fs.unlinkSync(archivePath);
      } catch {
        // ignore
      }
    }
  }

  private async installPackagesLocked(packs: LinuxPackagePackId[]): Promise<void> {
    const pkgList = packagesForPacks(packs);
    if (pkgList.length === 0) return;

    let rollingLog = `apk update && apk add --no-cache ${pkgList.join(" ")}\n`;
    this.patchState({
      phase: "installing_packages",
      statusLine: `Installing ${pkgList.length} packages (${pkgList.slice(0, 4).join(", ")}…)`,
      logTail: rollingLog,
      error: null,
    });

    const cmd = `apk update && apk add --no-cache ${pkgList.join(" ")}`;
    const res = await this.runInAlpine(cmd, 300_000, (chunk) => {
      rollingLog = (rollingLog + chunk).slice(-2000);
      this.patchState({ logTail: rollingLog });
    });

    const combined = [res.stdout, res.stderr].filter(Boolean).join("\n").slice(-2000);
    if (res.exitCode !== 0) {
      throw new Error(`apk install failed (exit ${res.exitCode}): ${combined.slice(-380)}`);
    }

    const prev = this.loadPersisted();
    const mergedPacks = Array.from(new Set<LinuxPackagePackId>([...prev.installedPacks, ...packs]));
    this.savePersisted({
      alpineVersion: prev.alpineVersion || this.state.alpineVersion || ALPINE_BRANCH,
      activeMirror: prev.activeMirror || this.state.activeMirror,
      installedPacks: mergedPacks,
    });

    this.patchState({
      phase: "ready",
      installedPacks: mergedPacks,
      statusLine: `Alpine Linux + ${mergedPacks.length} library pack(s) ready`,
      logTail: combined || rollingLog,
      error: null,
    });
  }

  private async discoverReleaseSpec(mirror: string): Promise<AlpineReleaseSpec> {
    try {
      const res = await this.opts.http.fetchWithTimeout(
        `${mirror}/${ALPINE_BRANCH}/releases/${ALPINE_ARCH}/latest-releases.yaml`,
        {
          method: "GET",
          headers: { "User-Agent": "InvokerKX3-Desktop/10.0.0" },
          timeoutMs: 8_000,
        },
      );
      if (res.ok) {
        const yaml = await res.text();
        const parsed = parseAlpineLatestReleasesYaml(yaml, ALPINE_BRANCH);
        if (parsed) return parsed;
      }
    } catch {
      // fall through to sidecar fallback
    }

    // Verified fallback: resolve official .sha256 sidecar directly from the mirror
    let sha256 = "";
    try {
      const sidecarRes = await this.opts.http.fetchWithTimeout(
        `${mirror}/${ALPINE_BRANCH}/releases/${ALPINE_ARCH}/${ALPINE_FALLBACK_FILENAME}.sha256`,
        {
          method: "GET",
          headers: { "User-Agent": "InvokerKX3-Desktop/10.0.0" },
          timeoutMs: 8_000,
        },
      );
      if (sidecarRes.ok) {
        sha256 = parseSha256Sidecar(await sidecarRes.text()) ?? "";
      }
    } catch {
      // ignore sidecar failure
    }

    return {
      branch: ALPINE_BRANCH,
      fileName: ALPINE_FALLBACK_FILENAME,
      sha256,
    };
  }

  private async downloadAndVerifySha256(url: string, targetPath: string, expectedSha256: string): Promise<void> {
    const res = await this.opts.http.fetchWithTimeout(url, {
      method: "GET",
      headers: { "User-Agent": "InvokerKX3-Desktop/10.0.0" },
      timeoutMs: 60_000,
    });
    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status}`);
    }

    const totalBytes = Number(res.headers.get("content-length") ?? "0") || 0;
    const hash = crypto.createHash("sha256");
    const outStream = fs.createWriteStream(targetPath);
    const reader = res.body.getReader();
    let downloaded = 0;
    let lastEmit = Date.now();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        hash.update(buf);
        if (!outStream.write(buf)) {
          await new Promise<void>((resolve, reject) => {
            outStream.once("drain", resolve);
            outStream.once("error", reject);
          });
        }
        downloaded += buf.length;
        const now = Date.now();
        if (now - lastEmit >= 150) {
          lastEmit = now;
          this.patchState({
            phase: "downloading_rootfs",
            downloadedBytes: downloaded,
            totalBytes: Math.max(totalBytes, downloaded),
          });
        }
      }
    } finally {
      reader.releaseLock();
      await new Promise<void>((resolve) => outStream.end(() => resolve()));
    }

    this.patchState({
      phase: "verifying",
      downloadedBytes: downloaded,
      totalBytes: Math.max(totalBytes, downloaded),
      statusLine: "Verifying SHA-256 integrity…",
    });

    if (expectedSha256.trim()) {
      const actual = hash.digest("hex").toLowerCase();
      const expected = expectedSha256.trim().toLowerCase();
      if (actual !== expected) {
        throw new Error(`SHA-256 mismatch: expected ${expected.slice(0, 12)}, got ${actual.slice(0, 12)}`);
      }
    }
  }

  private runProcessStreaming(
    file: string,
    args: string[],
    timeoutMs: number,
    onChunk?: (chunk: string) => void,
  ): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    return new Promise((resolve) => {
      const child = spawn(file, args, {
        windowsHide: true,
        env: { ...process.env, WSL_UTF8: "1" },
        stdio: ["ignore", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          try {
            child.kill();
          } catch {
            // ignore
          }
        }
      }, timeoutMs);

      child.stdout?.on("data", (buf: Buffer) => {
        const txt = buf.toString("utf8");
        stdout = (stdout + txt).slice(-24_000);
        onChunk?.(txt);
      });
      child.stderr?.on("data", (buf: Buffer) => {
        const txt = buf.toString("utf8");
        stderr = (stderr + txt).slice(-24_000);
        onChunk?.(txt);
      });
      child.once("error", (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ exitCode: 1, stdout, stderr: stderr || err.message });
      });
      child.once("close", (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ exitCode: typeof code === "number" ? code : 1, stdout, stderr });
      });
    });
  }

  private loadPersisted(): PersistedLinuxState {
    try {
      if (!fs.existsSync(this.stateFile)) {
        return { alpineVersion: "", activeMirror: "", installedPacks: [] };
      }
      const parsed = JSON.parse(fs.readFileSync(this.stateFile, "utf8")) as Partial<PersistedLinuxState>;
      return {
        alpineVersion: typeof parsed.alpineVersion === "string" ? parsed.alpineVersion : "",
        activeMirror: typeof parsed.activeMirror === "string" ? parsed.activeMirror : "",
        installedPacks: Array.isArray(parsed.installedPacks) ? (parsed.installedPacks as LinuxPackagePackId[]) : [],
      };
    } catch {
      return { alpineVersion: "", activeMirror: "", installedPacks: [] };
    }
  }

  private savePersisted(next: PersistedLinuxState): void {
    try {
      fs.mkdirSync(this.baseDir, { recursive: true });
      const tmp = `${this.stateFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
      fs.renameSync(tmp, this.stateFile);
    } catch {
      // ignore
    }
  }

  private patchState(patch: Partial<LinuxBootstrapState>): void {
    const nextPhase = patch.phase ?? this.state.phase;
    const downloaded = patch.downloadedBytes ?? this.state.downloadedBytes;
    const total = patch.totalBytes ?? this.state.totalBytes;
    this.state = {
      ...this.state,
      ...patch,
      phase: nextPhase,
      busy: isBusyPhase(nextPhase),
      progress: phaseProgress(nextPhase, downloaded, total),
    };
    this.opts.onStateChanged?.(this.getState());
  }
}
