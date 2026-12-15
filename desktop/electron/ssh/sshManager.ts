import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client, type ClientChannel, type SFTPWrapper } from "ssh2";
import type { SshServerConfig } from "../../shared/types/settings";
import { computeLineHash } from "../harness/toolsFiles";

export interface SshRemoteEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  mtime: number;
  permissions: string;
}

export interface SshServerTelemetry {
  serverId: string;
  hostname: string;
  osInfo: string;
  uptime: string;
  loadAvg: string;
  memUsedMb: number;
  memTotalMb: number;
  diskUsage: string;
  gpuSummary: string | null;
  checkedAt: number;
}

interface PooledConnection {
  client: Client;
  sftp: SFTPWrapper | null;
  connected: boolean;
  config: SshServerConfig;
}

/**
 * Parses standard OpenSSH `~/.ssh/config` blocks into SshServerConfig entries.
 */
export function parseSshConfigFile(rawText: string): SshServerConfig[] {
  const results: SshServerConfig[] = [];
  let current: Partial<SshServerConfig> | null = null;

  const flush = () => {
    if (!current || !current.name || current.name.includes("*") || current.name.includes("?")) return;
    results.push({
      id: `ssh_${crypto.createHash("sha1").update(current.name).digest("hex").slice(0, 8)}`,
      name: current.name,
      host: current.host || current.name,
      port: current.port || 22,
      username: current.username || os.userInfo().username || "root",
      authType: current.privateKeyPath ? "key_file" : "agent",
      privateKeyPath: current.privateKeyPath,
      proxyJump: current.proxyJump,
      defaultPath: "~",
    });
  };

  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const match = /^([A-Za-z0-9]+)(?:\s*=|\s+)(.+)$/.exec(line);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const val = match[2].trim().replace(/^"|"$/g, "");

    if (key === "host") {
      flush();
      const firstAlias = val.split(/\s+/)[0];
      current = { name: firstAlias };
    } else if (current) {
      if (key === "hostname") current.host = val;
      else if (key === "user") current.username = val;
      else if (key === "port") current.port = Number(val) || 22;
      else if (key === "identityfile") {
        current.privateKeyPath = val.startsWith("~/") ? path.join(os.homedir(), val.slice(2)) : val;
      } else if (key === "proxyjump") {
        current.proxyJump = val;
      }
    }
  }
  flush();
  return results;
}

export class SshManager {
  private readonly pool = new Map<string, PooledConnection>();
  private readonly shells = new Map<string, ClientChannel>();

  constructor(
    private readonly onShellData: (shellId: string, data: string) => void,
    private readonly onShellExit: (shellId: string) => void,
  ) {}

  importLocalSshConfig(): SshServerConfig[] {
    const cfgPath = path.join(os.homedir(), ".ssh", "config");
    if (!fs.existsSync(cfgPath)) return [];
    try {
      return parseSshConfigFile(fs.readFileSync(cfgPath, "utf8"));
    } catch {
      return [];
    }
  }

  getConnectionStates(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const [id, entry] of this.pool.entries()) {
      out[id] = entry.connected;
    }
    return out;
  }

  async connect(cfg: SshServerConfig): Promise<{ ok: boolean; error?: string }> {
    const existing = this.pool.get(cfg.id);
    if (existing?.connected) return { ok: true };
    if (existing) this.disconnect(cfg.id);

    const client = new Client();
    const connectOpts: Record<string, unknown> = {
      host: cfg.host,
      port: cfg.port || 22,
      username: cfg.username,
      readyTimeout: 15_000,
      keepaliveInterval: 15_000,
      keepaliveCountMax: 4,
    };

    if (cfg.authType === "password" && cfg.password) {
      connectOpts.password = cfg.password;
    } else if (cfg.authType === "key_inline" && cfg.privateKeyPem) {
      connectOpts.privateKey = cfg.privateKeyPem;
      if (cfg.passphrase) connectOpts.passphrase = cfg.passphrase;
    } else if (cfg.authType === "key_file" && cfg.privateKeyPath) {
      const resolvedKey = cfg.privateKeyPath.startsWith("~/")
        ? path.join(os.homedir(), cfg.privateKeyPath.slice(2))
        : cfg.privateKeyPath;
      if (!fs.existsSync(resolvedKey)) {
        return { ok: false, error: `Private key not found: ${resolvedKey}` };
      }
      connectOpts.privateKey = fs.readFileSync(resolvedKey);
      if (cfg.passphrase) connectOpts.passphrase = cfg.passphrase;
    } else {
      connectOpts.agent = process.platform === "win32" ? "\\\\.\\pipe\\openssh-ssh-agent" : process.env.SSH_AUTH_SOCK;
    }

    return new Promise((resolve) => {
      let settled = false;
      const done = (res: { ok: boolean; error?: string }) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };

      client.once("ready", () => {
        this.pool.set(cfg.id, { client, sftp: null, connected: true, config: cfg });
        done({ ok: true });
      });

      client.once("error", (err) => {
        this.pool.delete(cfg.id);
        done({ ok: false, error: err.message });
      });

      client.on("close", () => {
        const cur = this.pool.get(cfg.id);
        if (cur && cur.client === client) {
          cur.connected = false;
          cur.sftp = null;
        }
      });

      try {
        client.connect(connectOpts);
      } catch (err) {
        done({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    });
  }

  disconnect(serverId: string): void {
    const entry = this.pool.get(serverId);
    if (!entry) return;
    this.pool.delete(serverId);
    try { entry.sftp?.end(); } catch { /* ignore */ }
    try { entry.client.end(); } catch { /* ignore */ }
  }

  disconnectAll(): void {
    for (const sid of Array.from(this.shells.keys())) {
      this.closeShell(sid);
    }
    for (const id of Array.from(this.pool.keys())) {
      this.disconnect(id);
    }
  }

  private async ensureSftp(serverId: string): Promise<SFTPWrapper> {
    const entry = this.pool.get(serverId);
    if (!entry || !entry.connected) throw new Error(`SSH server "${serverId}" is not connected`);
    if (entry.sftp) return entry.sftp;
    return new Promise((resolve, reject) => {
      entry.client.sftp((err, sftp) => {
        if (err) return reject(err);
        entry.sftp = sftp;
        resolve(sftp);
      });
    });
  }

  async execCommand(serverId: string, command: string, timeoutMs = 30_000): Promise<{ code: number; stdout: string; stderr: string }> {
    const entry = this.pool.get(serverId);
    if (!entry || !entry.connected) throw new Error(`SSH server "${serverId}" is not connected`);

    return new Promise((resolve, reject) => {
      let stdout = "";
      let stderr = "";
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve({ code: -1, stdout, stderr: `${stderr}\n[SSH command timed out after ${timeoutMs / 1000}s]`.trim() });
        }
      }, timeoutMs);

      entry.client.exec(command, (err, stream) => {
        if (err) {
          clearTimeout(timer);
          return reject(err);
        }
        stream.on("data", (d: Buffer) => {
          if (stdout.length < 128_000) stdout += d.toString("utf8");
        });
        stream.stderr.on("data", (d: Buffer) => {
          if (stderr.length < 64_000) stderr += d.toString("utf8");
        });
        stream.on("close", (code: number) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve({ code: code ?? 0, stdout, stderr });
          }
        });
      });
    });
  }

  async getTelemetry(serverId: string): Promise<SshServerTelemetry> {
    const probeCmd = [
      "hostname",
      "uname -sr",
      "uptime -p 2>/dev/null || uptime",
      "cat /proc/loadavg 2>/dev/null | awk '{print $1,$2,$3}' || echo n/a",
      "free -m 2>/dev/null | awk '/Mem:/ {print $3,$2}' || echo '0 0'",
      "df -h / 2>/dev/null | awk 'NR==2 {print $3\"/\"$2\" (\"$5\")\"}' || echo n/a",
      "nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total --format=csv,noheader 2>/dev/null | head -n 1 || echo ''",
    ].join(" && echo '---KX3---' && ");

    const res = await this.execCommand(serverId, probeCmd, 10_000);
    const parts = res.stdout.split("---KX3---").map((s) => s.trim());
    const [memUsed, memTotal] = (parts[4] ?? "0 0").split(/\s+/).map((n) => Number(n) || 0);
    return {
      serverId,
      hostname: parts[0] || serverId,
      osInfo: parts[1] || "Linux",
      uptime: parts[2] || "",
      loadAvg: parts[3] || "n/a",
      memUsedMb: memUsed,
      memTotalMb: memTotal,
      diskUsage: parts[5] || "n/a",
      gpuSummary: parts[6] || null,
      checkedAt: Date.now(),
    };
  }

  async sftpListDir(serverId: string, remoteDir: string): Promise<{ resolvedPath: string; entries: SshRemoteEntry[] }> {
    const sftp = await this.ensureSftp(serverId);
    const resolvedPath = await new Promise<string>((resolve) => {
      sftp.realpath(remoteDir || ".", (err, abs) => resolve(err || !abs ? remoteDir || "/" : abs));
    });
    const list = await new Promise<Array<{ filename: string; longname: string; attrs: { mode: number; size: number; mtime: number } }>>((resolve, reject) => {
      sftp.readdir(resolvedPath, (err, items) => {
        if (err) return reject(err);
        resolve(items as unknown as Array<{ filename: string; longname: string; attrs: { mode: number; size: number; mtime: number } }>);
      });
    });

    const entries: SshRemoteEntry[] = list
      .map((item) => {
        const isDir = (item.attrs.mode & 0o170000) === 0o040000;
        const full = resolvedPath.endsWith("/") ? `${resolvedPath}${item.filename}` : `${resolvedPath}/${item.filename}`;
        return {
          name: item.filename,
          path: full,
          isDir,
          size: item.attrs.size,
          mtime: item.attrs.mtime * 1000,
          permissions: item.longname.split(/\s+/)[0] || "",
        };
      })
      .sort((a, b) => (a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.localeCompare(b.name)));

    return { resolvedPath, entries };
  }

  async sftpReadFile(serverId: string, remotePath: string, withHashes = false): Promise<{ content: string; hashedContent?: string }> {
    const sftp = await this.ensureSftp(serverId);
    const buf = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      const stream = sftp.createReadStream(remotePath);
      stream.on("data", (c: Buffer) => {
        total += c.length;
        if (total <= 2 * 1024 * 1024) chunks.push(c);
      });
      stream.on("error", reject);
      stream.on("end", () => resolve(Buffer.concat(chunks)));
    });
    const content = buf.toString("utf8");
    if (!withHashes) return { content };
    const hashed = content
      .split(/\r?\n/)
      .map((line, i) => `${String(i + 1).padStart(4, " ")}#${computeLineHash(line)} | ${line}`)
      .join("\n");
    return { content, hashedContent: hashed };
  }

  async sftpWriteFile(serverId: string, remotePath: string, content: string): Promise<void> {
    const sftp = await this.ensureSftp(serverId);
    await new Promise<void>((resolve, reject) => {
      const ws = sftp.createWriteStream(remotePath);
      ws.on("error", reject);
      ws.on("close", () => resolve());
      ws.end(Buffer.from(content, "utf8"));
    });
  }

  async sftpUploadLocal(serverId: string, localPath: string, remotePath: string): Promise<void> {
    const sftp = await this.ensureSftp(serverId);
    await new Promise<void>((resolve, reject) => {
      sftp.fastPut(localPath, remotePath, (err) => (err ? reject(err) : resolve()));
    });
  }

  async sftpDownloadToLocal(serverId: string, remotePath: string, localPath: string): Promise<void> {
    const sftp = await this.ensureSftp(serverId);
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    await new Promise<void>((resolve, reject) => {
      sftp.fastGet(remotePath, localPath, (err) => (err ? reject(err) : resolve()));
    });
  }

  async openShell(serverId: string, cols = 100, rows = 28): Promise<{ shellId: string }> {
    const entry = this.pool.get(serverId);
    if (!entry || !entry.connected) throw new Error(`SSH server "${serverId}" is not connected`);
    const shellId = `sshsh_${crypto.randomUUID().slice(0, 8)}`;

    return new Promise((resolve, reject) => {
      entry.client.shell({ term: "xterm-256color", cols, rows }, (err, stream) => {
        if (err) return reject(err);
        this.shells.set(shellId, stream);
        stream.on("data", (d: Buffer) => this.onShellData(shellId, d.toString("utf8")));
        stream.stderr.on("data", (d: Buffer) => this.onShellData(shellId, d.toString("utf8")));
        stream.on("close", () => {
          this.shells.delete(shellId);
          this.onShellExit(shellId);
        });
        resolve({ shellId });
      });
    });
  }

  writeShell(shellId: string, data: string): void {
    this.shells.get(shellId)?.write(data);
  }

  resizeShell(shellId: string, cols: number, rows: number): void {
    this.shells.get(shellId)?.setWindow(rows, cols, 0, 0);
  }

  closeShell(shellId: string): void {
    const sh = this.shells.get(shellId);
    if (!sh) return;
    this.shells.delete(shellId);
    try { sh.close(); } catch { /* ignore */ }
  }
}
