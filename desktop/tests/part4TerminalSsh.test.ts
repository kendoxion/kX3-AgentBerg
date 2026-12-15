import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildRpcAuthHeaders, parseKx3CliArgs } from "../electron/cli/kx3Tui";
import { SettingsStore } from "../electron/db/settingsStore";
import { PtyManager } from "../electron/harness/ptyManager";
import { parseSshWorkspaceUri } from "../electron/harness/toolsFiles";
import { createSecretVault } from "../electron/security/secretVault";
import { parseSshConfigFile } from "../electron/ssh/sshManager";

const tmpDirs: string[] = [];
function makeTmpDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-part4-"));
  tmpDirs.push(d);
  return d;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

describe("Part 4 — Persistent PTY Ring Buffer, kx3 TUI CLI & SSH/SFTP Engine", () => {
  it("retains bounded 100KB scrollback ring buffer across re-attach and builds kx3 CLI shim", () => {
    const dir = makeTmpDir();
    const pty = new PtyManager(() => {}, () => {}, undefined, dir);
    const binDir = pty.ensureCliShim(dir);
    expect(binDir).toBeTruthy();
    expect(fs.existsSync(path.join(binDir!, process.platform === "win32" ? "kx3.cmd" : "kx3"))).toBe(true);

    pty._registerMockSessionForTest("s1", dir);
    pty._appendToRingBufferForTest("s1", "line-1\n");
    pty._appendToRingBufferForTest("s1", "A".repeat(120_000));
    const attached = pty.attach("s1");
    expect(attached).not.toBeNull();
    expect(attached!.replay.length).toBe(100_000);
    expect(pty.list().length).toBe(1);
  });

  it("parses ~/.ssh/config blocks with Host, HostName, User, Port, IdentityFile & ProxyJump", () => {
    const sample = `
# Ignore wildcard blocks
Host *
  ServerAliveInterval 60

Host gpu-prod
  HostName 203.0.113.10
  User ubuntu
  Port 2222
  IdentityFile ~/.ssh/id_ed25519
  ProxyJump bastion.internal

Host staging
  HostName 198.51.100.42
  User deploy
`;
    const parsed = parseSshConfigFile(sample);
    expect(parsed.length).toBe(2);
    expect(parsed[0].name).toBe("gpu-prod");
    expect(parsed[0].host).toBe("203.0.113.10");
    expect(parsed[0].port).toBe(2222);
    expect(parsed[0].username).toBe("ubuntu");
    expect(parsed[0].proxyJump).toBe("bastion.internal");
    expect(parsed[0].authType).toBe("key_file");
    expect(parsed[1].name).toBe("staging");
    expect(parsed[1].port).toBe(22);

    expect(parseSshWorkspaceUri("ssh://srv_1/home/ubuntu/app")).toEqual({
      serverId: "srv_1",
      remoteRoot: "/home/ubuntu/app",
    });
  });

  it("encrypts SSH server passwords and passphrases on disk via SecretVault", () => {
    const dir = makeTmpDir();
    const file = path.join(dir, "settings.json");
    const mockVault = createSecretVault({
      isEncryptionAvailable: () => true,
      encryptString: (s: string) => Buffer.from(`ENC:${s}`, "utf8"),
      decryptString: (b: Buffer) => b.toString("utf8").replace(/^ENC:/, ""),
    });
    const store = new SettingsStore(file, mockVault);
    store.update((s) => ({
      ...s,
      network: {
        ...s.network,
        sshServers: [
          {
            id: "srv_secret",
            name: "SecretBox",
            host: "10.0.0.5",
            port: 22,
            username: "root",
            authType: "password",
            password: "super-secret-ssh-password",
            passphrase: "my-key-passphrase",
          },
        ],
      },
    }));

    const diskRaw = fs.readFileSync(file, "utf8");
    expect(diskRaw).not.toContain("super-secret-ssh-password");
    expect(diskRaw).not.toContain("my-key-passphrase");

    const reloaded = new SettingsStore(file, mockVault);
    expect(reloaded.get().network.sshServers?.[0].password).toBe("super-secret-ssh-password");
    expect(reloaded.get().network.sshServers?.[0].passphrase).toBe("my-key-passphrase");
  });

  it("parses kx3 TUI CLI arguments and builds Bearer RPC headers", () => {
    expect(parseKx3CliArgs(["run", "fix", "all", "tests", "--model", "deepseek-reasoner", "--mode", "ultra_codex"])).toEqual({
      command: "run",
      prompt: "fix all tests",
      model: "deepseek-reasoner",
      mode: "ultra_codex",
      policy: "all",
    });
    expect(parseKx3CliArgs(["models", "--policy", "uncensored"])).toEqual({
      command: "models",
      model: undefined,
      mode: undefined,
      policy: "uncensored",
    });
    expect(buildRpcAuthHeaders("tok_123").Authorization).toBe("Bearer tok_123");
  });
});
