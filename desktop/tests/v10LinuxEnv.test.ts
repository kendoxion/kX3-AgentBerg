import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PtyManager, resolveShellBinary, stripControlNoise } from "../electron/harness/ptyManager";
import {
  ALPINE_BRANCH,
  ALPINE_DISTRO_NAME,
  ALPINE_MIRRORS,
  LinuxEnvManager,
  computeFallbackShell,
  detectWindowsBashPaths,
  packagesForPacks,
  parseAlpineLatestReleasesYaml,
  parseSha256Sidecar,
  parseWslDistroList,
  parseWslOutput,
  sanitizePackageNames,
} from "../electron/linux/linuxEnvManager";
import { HttpPool } from "../electron/llm/httpPool";
import { t } from "../src/i18n/dict";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup locks
    }
  }
});

describe("Phase 2 — Alpine v3.22 mirrors, YAML/SHA-256 parsing & package sanitization", () => {
  it("defines 6 global Alpine v3.22 mirrors and parses x86_64 latest-releases.yaml", () => {
    expect(ALPINE_MIRRORS).toHaveLength(6);
    expect(ALPINE_BRANCH).toBe("v3.22");

    const yaml = [
      "- arch: x86_64",
      "  branch: v3.22",
      "  flavor: alpine-standard",
      "  file: alpine-standard-3.22.8-x86_64.iso",
      "  sha256: 0000000000000000000000000000000000000000000000000000000000000000",
      "- arch: x86_64",
      "  branch: v3.22",
      "  flavor: alpine-minirootfs",
      '  file: "alpine-minirootfs-3.22.8-x86_64.tar.gz"',
      "  sha256: a1b2c3d4e5f60718293a4b5c6d7e8f901234567890abcdef1234567890abcdef",
    ].join("\n");

    const spec = parseAlpineLatestReleasesYaml(yaml, "v3.22");
    expect(spec).toEqual({
      branch: "v3.22",
      fileName: "alpine-minirootfs-3.22.8-x86_64.tar.gz",
      sha256: "a1b2c3d4e5f60718293a4b5c6d7e8f901234567890abcdef1234567890abcdef",
    });

    expect(
      parseSha256Sidecar(
        "A1B2C3D4E5F60718293A4B5C6D7E8F901234567890ABCDEF1234567890ABCDEF  alpine-minirootfs-3.22.8-x86_64.tar.gz\n",
      ),
    ).toBe("a1b2c3d4e5f60718293a4b5c6d7e8f901234567890abcdef1234567890abcdef");
  });

  it("expands selectable library packs and sanitizes raw package names against shell injection", () => {
    const pkgs = packagesForPacks(["NODE_JS", "BASE_CLI", "PYTHON_DEV", "BUILD_SSH"]);
    expect(pkgs).toContain("bash");
    expect(pkgs).toContain("git");
    expect(pkgs).toContain("python3");
    expect(pkgs).toContain("nodejs");
    expect(pkgs).toContain("gcc");

    const clean = sanitizePackageNames([
      "ffmpeg",
      "jq",
      "python3",
      "Git.Git",
      "bad;rm -rf /",
      "$(whoami)",
      "a&&b",
      "ffmpeg",
    ]);
    expect(clean).toEqual(["ffmpeg", "jq", "python3", "Git.Git"]);
  });

  it("decodes Windows WSL UTF-16LE distro lists and computes graceful fallback shells", () => {
    const utf16WithBom = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(`* Ubuntu-24.04\r\n${ALPINE_DISTRO_NAME}\r\n`, "utf16le"),
    ]);
    expect(parseWslOutput(utf16WithBom)).toContain(ALPINE_DISTRO_NAME);
    expect(parseWslDistroList(utf16WithBom)).toEqual(["Ubuntu-24.04", ALPINE_DISTRO_NAME]);

    const bashPaths = detectWindowsBashPaths(
      { ProgramFiles: "C:\\Program Files" },
      (p) => p === "C:\\Program Files\\Git\\bin\\bash.exe",
    );
    expect(bashPaths.gitBashPath).toBe("C:\\Program Files\\Git\\bin\\bash.exe");
    expect(bashPaths.msys2BashPath).toBeNull();

    expect(
      computeFallbackShell({
        alpineDistroInstalled: true,
        wslDistros: [ALPINE_DISTRO_NAME],
        gitBashPath: bashPaths.gitBashPath,
        msys2BashPath: null,
      }),
    ).toBe("linux");
    expect(
      computeFallbackShell({
        alpineDistroInstalled: false,
        wslDistros: ["Ubuntu"],
        gitBashPath: bashPaths.gitBashPath,
        msys2BashPath: null,
      }),
    ).toBe("wsl");
    expect(
      computeFallbackShell({
        alpineDistroInstalled: false,
        wslDistros: [],
        gitBashPath: bashPaths.gitBashPath,
        msys2BashPath: null,
      }),
    ).toBe("bash");
    expect(
      computeFallbackShell({
        alpineDistroInstalled: false,
        wslDistros: [],
        gitBashPath: null,
        msys2BashPath: null,
      }),
    ).toBe("pwsh");
  });
});

describe("Phase 2 — Multi-mirror latency ranking, SHA-256 verification & automatic failover", () => {
  it("rejects corrupted mirror SHA-256 and fails over cleanly to the verified Alpine mirror", async () => {
    const goodPayload = Buffer.from("synthetic-alpine-minirootfs-tar-gz-payload-v3.22.8", "utf8");
    const goodSha = crypto.createHash("sha256").update(goodPayload).digest("hex");
    const yamlBody = [
      "- arch: x86_64",
      "  branch: v3.22",
      "  flavor: alpine-minirootfs",
      "  file: alpine-minirootfs-3.22.8-x86_64.tar.gz",
      `  sha256: ${goodSha}`,
    ].join("\n");

    // Mirror 1: fast but serves corrupted payload (wrong SHA-256)
    const badMirror = http.createServer((req, res) => {
      if (req.url?.endsWith("latest-releases.yaml")) {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end(req.method === "HEAD" ? "" : yamlBody);
        return;
      }
      res.writeHead(200, { "Content-Type": "application/gzip" });
      res.end(Buffer.from("CORRUPTED_BYTES_WRONG_HASH"));
    });

    // Mirror 2: slightly slower HEAD, serves exact SHA-256-verified payload
    const goodMirror = http.createServer((req, res) => {
      if (req.url?.endsWith("latest-releases.yaml")) {
        setTimeout(() => {
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end(req.method === "HEAD" ? "" : yamlBody);
        }, 40);
        return;
      }
      res.writeHead(200, {
        "Content-Type": "application/gzip",
        "Content-Length": String(goodPayload.length),
      });
      res.end(goodPayload);
    });

    await new Promise<void>((r) => badMirror.listen(0, "127.0.0.1", () => r()));
    await new Promise<void>((r) => goodMirror.listen(0, "127.0.0.1", () => r()));
    const badPort = (badMirror.address() as { port: number }).port;
    const goodPort = (goodMirror.address() as { port: number }).port;

    const dir = makeTempDir("kx3-linux-mirror-");
    const archivePath = path.join(dir, "alpine.tar.gz");
    try {
      const mgr = new LinuxEnvManager({ userDataDir: dir, http: new HttpPool() });
      const { mirror, spec } = await mgr.downloadVerifiedRootfs(archivePath, [
        `http://127.0.0.1:${badPort}`,
        `http://127.0.0.1:${goodPort}`,
      ]);
      expect(mirror).toBe(`http://127.0.0.1:${goodPort}`);
      expect(spec.sha256).toBe(goodSha);
      expect(fs.readFileSync(archivePath).equals(goodPayload)).toBe(true);
    } finally {
      badMirror.close();
      goodMirror.close();
    }
  });
});

describe("Phase 2 — PtyManager linux profile, ANSI stripping, bg_shell redaction & i18n", () => {
  it("resolves linux profile to wsl.exe -d InvokerKX3-Alpine and falls back gracefully when Alpine is missing", () => {
    const alpineSpec = resolveShellBinary("linux", {
      platform: "win32",
      alpineReady: true,
      alpineDistroName: ALPINE_DISTRO_NAME,
    });
    expect(alpineSpec.file).toBe("wsl.exe");
    expect(alpineSpec.args).toEqual(["-d", ALPINE_DISTRO_NAME]);
    expect(alpineSpec.label).toBe("Alpine");

    const fallbackBash = resolveShellBinary("linux", {
      platform: "win32",
      alpineReady: false,
      hasOtherWsl: false,
      gitBashPath: "C:\\Program Files\\Git\\bin\\bash.exe",
      msys2BashPath: null,
    });
    expect(fallbackBash.file).toBe("C:\\Program Files\\Git\\bin\\bash.exe");
    expect(fallbackBash.effectiveProfile).toBe("bash");
  });

  it("strips ANSI CSI/OSC control noise and runs bg_shell jobs with secret redaction", async () => {
    expect(stripControlNoise("\u001B]0;title\u0007\u001B[32mhello\u001B[0m\r\nworld\r")).toBe("hello\nworld\n");

    const dir = makeTempDir("kx3-bg-shell-");
    const pty = new PtyManager(() => {}, () => {}, undefined, dir, dir);
    const cmd =
      process.platform === "win32"
        ? 'echo \u001B[31mREADY\u001B[0m sk-ant-api03-verysecretvalue1234567890'
        : 'printf "\\033[31mREADY\\033[0m sk-ant-api03-verysecretvalue1234567890\\n"';

    const started = pty.startBgJob({
      command: cmd,
      cwd: dir,
      mode: process.platform === "win32" ? "cmd" : "bash",
    });
    expect(started.id).toMatch(/^bg-/);

    // Wait briefly for the short echo command to finish
    let polled = pty.pollBgJob(started.id, 4000, true);
    for (let i = 0; i < 30 && polled?.running; i++) {
      await new Promise((r) => setTimeout(r, 50));
      polled = pty.pollBgJob(started.id, 4000, true);
    }

    expect(polled).not.toBeNull();
    expect(polled!.outputTail).toContain("READY");
    expect(polled!.outputTail).not.toContain("\u001B[");
    expect(polled!.outputTail).not.toContain("sk-ant-api03-verysecretvalue1234567890");
    expect(polled!.outputTail).toContain("[redacted]");
    expect(pty.listBgJobs(true).some((j) => j.id === started.id)).toBe(true);
    expect(pty.stopBgJob(started.id)).toBe(true);
    pty.killAll();
  });

  it("provides RU, UK, and EN translations for Embedded Linux and terminal keys", () => {
    for (const locale of ["ru", "uk", "en"] as const) {
      expect(t(locale, "linuxEnvTitle").length).toBeGreaterThan(5);
      expect(t(locale, "linuxInstallBtn").length).toBeGreaterThan(5);
      expect(t(locale, "linuxQuickPackages").length).toBeGreaterThan(2);
      expect(t(locale, "linuxBgJobsTitle").length).toBeGreaterThan(5);
    }
  });
});
