import { execFile } from "node:child_process";
import crypto from "node:crypto";
import dns from "node:dns";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { promisify } from "node:util";
import { unzipSync, zipSync } from "fflate";
import { redactSecrets } from "../../shared/domain/secretRedactor";
import type { WorkspaceCheckpointInfo } from "../../shared/types/settings";
import type { SettingsStore } from "../db/settingsStore";
import type { LinuxEnvManager } from "../linux/linuxEnvManager";
import type { HttpPool } from "../llm/httpPool";
import type { LocalLlamaEngine } from "../local/localLlamaEngine";
import type { LocalModelStore } from "../local/localModelStore";
import type { VpnManager } from "../network/vpnManager";
import type { TelegramBridgeManager } from "../telegram/telegramBridge";
import type { BrowserBridgeState } from "./browserDesignExtractor";
import { runGit } from "./gitManager";
import type { PtyManager } from "./ptyManager";
import type { AgentTool } from "./toolRegistry";

const execFileAsync = promisify(execFile);

const CHECKPOINT_SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "build",
  ".gradle",
  "dist",
  "dist-renderer",
  "dist-electron",
  "release",
  "target",
  ".venv",
  "__pycache__",
  ".next",
]);
const CHECKPOINT_MAX_FILE_BYTES = 16 * 1024 * 1024;
const CHECKPOINT_MAX_TOTAL_BYTES = 128 * 1024 * 1024;
const GITHUB_REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

export function sanitizeCheckpointName(raw?: string): string {
  const cleaned = (raw ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^\.+/, "")
    .replace(/\.zip$/i, "")
    .slice(0, 64);
  if (!cleaned || cleaned === "." || cleaned === "..") {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    return `cp_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  }
  return cleaned;
}

export function listWorkspaceCheckpoints(checkpointsDir: string): WorkspaceCheckpointInfo[] {
  if (!fs.existsSync(checkpointsDir)) return [];
  const entries = fs.readdirSync(checkpointsDir, { withFileTypes: true });
  const out: WorkspaceCheckpointInfo[] = [];
  for (const e of entries) {
    if (!e.isFile() || !e.name.toLowerCase().endsWith(".zip")) continue;
    const full = path.join(checkpointsDir, e.name);
    try {
      const st = fs.statSync(full);
      out.push({
        name: e.name.replace(/\.zip$/i, ""),
        fileName: e.name,
        sizeBytes: st.size,
        modifiedAtMs: st.mtimeMs,
      });
    } catch {
      // ignore vanished files
    }
  }
  return out.sort((a, b) => b.modifiedAtMs - a.modifiedAtMs);
}

export function saveWorkspaceCheckpoint(
  workspaceRoot: string,
  checkpointsDir: string,
  rawName?: string,
): { ok: boolean; name: string; fileCount: number; sizeBytes: number; message: string } {
  const rootAbs = path.resolve(workspaceRoot);
  if (!fs.existsSync(rootAbs) || !fs.statSync(rootAbs).isDirectory()) {
    return { ok: false, name: "", fileCount: 0, sizeBytes: 0, message: `Workspace directory does not exist: ${rootAbs}` };
  }
  fs.mkdirSync(checkpointsDir, { recursive: true });
  const safeName = sanitizeCheckpointName(rawName);
  const filesMap: Record<string, Uint8Array> = {};
  let totalRawBytes = 0;
  let skippedLarge = 0;

  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (CHECKPOINT_SKIP_DIRS.has(e.name)) continue;
        walk(path.join(dir, e.name));
      } else if (e.isFile()) {
        const abs = path.join(dir, e.name);
        const st = fs.statSync(abs);
        if (st.size > CHECKPOINT_MAX_FILE_BYTES || totalRawBytes + st.size > CHECKPOINT_MAX_TOTAL_BYTES) {
          skippedLarge++;
          continue;
        }
        const rel = path.relative(rootAbs, abs).split(path.sep).join("/");
        filesMap[rel] = new Uint8Array(fs.readFileSync(abs));
        totalRawBytes += st.size;
      }
    }
  };
  walk(rootAbs);

  const fileCount = Object.keys(filesMap).length;
  const archiveBytes = zipSync(filesMap, { level: 6 });
  const outPath = path.join(checkpointsDir, `${safeName}.zip`);
  fs.writeFileSync(outPath, archiveBytes);

  const note = skippedLarge > 0 ? ` (skipped ${skippedLarge} large file(s))` : "";
  return {
    ok: true,
    name: safeName,
    fileCount,
    sizeBytes: archiveBytes.byteLength,
    message: `Saved checkpoint "${safeName}" (${fileCount} files, ${(archiveBytes.byteLength / 1024).toFixed(1)} KB)${note}.`,
  };
}

/**
 * Restores a zip snapshot into workspaceRoot with strict Zip-Slip traversal validation.
 * Validates EVERY entry BEFORE writing a single byte to disk.
 */
export function restoreWorkspaceCheckpoint(
  workspaceRoot: string,
  checkpointsDir: string,
  rawName: string,
): { ok: boolean; restoredCount: number; message: string } {
  const safeName = sanitizeCheckpointName(rawName);
  const archivePath = path.join(checkpointsDir, `${safeName}.zip`);
  if (!fs.existsSync(archivePath)) {
    return { ok: false, restoredCount: 0, message: `Checkpoint "${safeName}" not found.` };
  }

  const rootAbs = path.resolve(workspaceRoot);
  fs.mkdirSync(rootAbs, { recursive: true });
  const rootPrefix = rootAbs.endsWith(path.sep) ? rootAbs : `${rootAbs}${path.sep}`;

  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(new Uint8Array(fs.readFileSync(archivePath)));
  } catch (err) {
    return {
      ok: false,
      restoredCount: 0,
      message: `Invalid checkpoint archive: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  // Phase 1: Validate every entry path against Zip-Slip traversal BEFORE writing any file
  const plannedWrites: Array<{ dest: string; data: Uint8Array; isDir: boolean }> = [];
  for (const [entryName, data] of Object.entries(extracted)) {
    const normalizedSlashes = entryName.replace(/\\/g, "/");
    if (
      !normalizedSlashes ||
      normalizedSlashes.includes("\0") ||
      normalizedSlashes.startsWith("/") ||
      /^[a-zA-Z]:/.test(normalizedSlashes)
    ) {
      return { ok: false, restoredCount: 0, message: `Blocked unsafe archive entry (Zip-Slip): "${entryName}"` };
    }
    const segments = normalizedSlashes.split("/").filter(Boolean);
    if (segments.some((seg) => seg === ".." || seg === ".")) {
      return { ok: false, restoredCount: 0, message: `Blocked path traversal entry (Zip-Slip): "${entryName}"` };
    }
    const dest = path.resolve(rootAbs, ...segments);
    if (!dest.startsWith(rootPrefix)) {
      return { ok: false, restoredCount: 0, message: `Blocked archive entry escaping workspace root: "${entryName}"` };
    }
    plannedWrites.push({ dest, data, isDir: normalizedSlashes.endsWith("/") });
  }

  // Phase 2: All entries verified safe -> write to workspace
  let restoredCount = 0;
  for (const item of plannedWrites) {
    if (item.isDir) {
      fs.mkdirSync(item.dest, { recursive: true });
      continue;
    }
    fs.mkdirSync(path.dirname(item.dest), { recursive: true });
    fs.writeFileSync(item.dest, item.data);
    restoredCount++;
  }

  return {
    ok: true,
    restoredCount,
    message: `Restored checkpoint "${safeName}" (${restoredCount} files into ${rootAbs}).`,
  };
}

export function deleteWorkspaceCheckpoint(checkpointsDir: string, rawName: string): boolean {
  const safeName = sanitizeCheckpointName(rawName);
  const archivePath = path.join(checkpointsDir, `${safeName}.zip`);
  if (!fs.existsSync(archivePath)) return false;
  fs.unlinkSync(archivePath);
  return true;
}

export async function runNetDiag(input: {
  action: "dns" | "tcp_port" | "tls_cert" | "lan_info";
  host?: string;
  port?: number;
}): Promise<{ ok: boolean; output: string }> {
  const action = input.action;

  if (action === "lan_info") {
    const ifaces = os.networkInterfaces();
    const lines: string[] = [`Host: ${os.hostname()} (${os.platform()} ${os.arch()})`];
    for (const [name, list] of Object.entries(ifaces)) {
      if (!list) continue;
      for (const addr of list) {
        if (addr.internal) continue;
        lines.push(`- ${name}: ${addr.family} ${addr.address} (${addr.cidr ?? addr.netmask}) MAC=${addr.mac}`);
      }
    }
    if (lines.length === 1) lines.push("(No external network interfaces detected)");
    return { ok: true, output: lines.join("\n") };
  }

  const host = (input.host ?? "").trim();
  if (!host) return { ok: false, output: "Parameter 'host' is required for this net_diag action." };

  if (action === "dns") {
    try {
      const t0 = Date.now();
      const records = await dns.promises.lookup(host, { all: true });
      const elapsed = Date.now() - t0;
      const lines = [`DNS lookup for ${host} (${elapsed} ms):`];
      for (const r of records) {
        lines.push(`- IPv${r.family}: ${r.address}`);
      }
      return { ok: true, output: lines.join("\n") };
    } catch (err) {
      return { ok: false, output: `DNS lookup failed for ${host}: ${err instanceof Error ? err.message : String(err)}` };
    }
  }

  if (action === "tcp_port") {
    const port = Number(input.port ?? 443);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { ok: false, output: `Invalid TCP port: ${input.port}` };
    }
    return new Promise((resolve) => {
      const t0 = Date.now();
      const socket = net.createConnection({ host, port });
      let settled = false;
      const finish = (ok: boolean, output: string) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve({ ok, output });
      };
      socket.setTimeout(6000);
      socket.once("connect", () => {
        finish(true, `TCP ${host}:${port} is OPEN (${Date.now() - t0} ms).`);
      });
      socket.once("timeout", () => {
        finish(false, `TCP ${host}:${port} TIMED OUT after 6000 ms.`);
      });
      socket.once("error", (err) => {
        finish(false, `TCP ${host}:${port} CLOSED/ERROR (${Date.now() - t0} ms): ${err.message}`);
      });
    });
  }

  if (action === "tls_cert") {
    const port = Number(input.port ?? 443);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { ok: false, output: `Invalid TLS port: ${input.port}` };
    }
    return new Promise((resolve) => {
      const t0 = Date.now();
      let settled = false;
      const socket = tls.connect({
        host,
        port,
        servername: net.isIP(host) ? undefined : host,
        rejectUnauthorized: false,
      });
      const finish = (ok: boolean, output: string) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve({ ok, output });
      };
      socket.setTimeout(8000);
      socket.once("secureConnect", () => {
        const cert = socket.getPeerCertificate();
        const proto = socket.getProtocol() ?? "unknown";
        const cipher = socket.getCipher();
        const lines = [
          `TLS Certificate for ${host}:${port} (${Date.now() - t0} ms)`,
          `Protocol: ${proto} | Cipher: ${cipher?.name ?? "unknown"}`,
          `Authorized: ${socket.authorized ? "YES" : `NO (${socket.authorizationError ?? "untrusted"})`}`,
          `Subject: CN=${cert.subject?.CN ?? "?"}${cert.subject?.O ? `, O=${cert.subject.O}` : ""}`,
          `Issuer: CN=${cert.issuer?.CN ?? "?"}${cert.issuer?.O ? `, O=${cert.issuer.O}` : ""}`,
          `Valid From: ${cert.valid_from ?? "?"}`,
          `Valid To: ${cert.valid_to ?? "?"}`,
        ];
        if (cert.subjectaltname) lines.push(`SANs: ${cert.subjectaltname}`);
        if (cert.fingerprint256) lines.push(`SHA-256: ${cert.fingerprint256}`);
        finish(true, lines.join("\n"));
      });
      socket.once("timeout", () => finish(false, `TLS handshake to ${host}:${port} timed out.`));
      socket.once("error", (err) => finish(false, `TLS probe failed for ${host}:${port}: ${err.message}`));
    });
  }

  return { ok: false, output: `Unknown net_diag action: ${String(action)}` };
}

export async function readWindowsSystemLogs(input?: {
  source?: "events" | "app" | "both";
  channel?: "Application" | "System";
  lines?: number;
  level?: string;
  query?: string;
  userDataDir?: string;
}): Promise<{ ok: boolean; output: string }> {
  const source = input?.source ?? "events";
  const channel = input?.channel === "System" ? "System" : "Application";
  const maxEvents = Math.max(5, Math.min(80, Number(input?.lines ?? 25)));
  const levelFilter = (input?.level ?? "").trim().toLowerCase();
  const queryFilter = (input?.query ?? "").trim().toLowerCase();
  const sections: string[] = [];

  if (source === "events" || source === "both") {
    if (process.platform === "win32") {
      try {
        const { stdout } = await execFileAsync(
          "wevtutil.exe",
          ["qe", channel, `/c:${maxEvents}`, "/rd:true", "/f:text"],
          { timeout: 10_000, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
        );
        let blocks = stdout.split(/\r?\nEvent\[\d+\]:\r?\n/).filter((b) => b.trim().length > 0);
        if (levelFilter) {
          blocks = blocks.filter((b) => b.toLowerCase().includes(levelFilter));
        }
        if (queryFilter) {
          blocks = blocks.filter((b) => b.toLowerCase().includes(queryFilter));
        }
        const trimmed = blocks
          .slice(0, maxEvents)
          .map((b, i) => `--- Event #${i + 1} (${channel}) ---\n${b.trim().slice(0, 900)}`)
          .join("\n\n");
        sections.push(trimmed || `(No matching Windows ${channel} events found)`);
      } catch (err) {
        sections.push(`Windows Event Log query failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      sections.push(`Windows Event Log unavailable on platform ${process.platform}.`);
    }
  }

  if (source === "app" || source === "both") {
    const mem = process.memoryUsage();
    const runtimeLines = [
      `=== InvokerKX3 Runtime Telemetry ===`,
      `PID: ${process.pid} | Uptime: ${Math.round(process.uptime())}s | Node: ${process.version}`,
      `RSS: ${(mem.rss / 1048576).toFixed(1)} MB | Heap Used: ${(mem.heapUsed / 1048576).toFixed(1)} MB`,
      `OS: ${os.type()} ${os.release()} (${os.arch()}) | Free RAM: ${Math.round(os.freemem() / 1048576)} MB`,
    ];
    if (input?.userDataDir) {
      const logsDir = path.join(input.userDataDir, "logs");
      if (fs.existsSync(logsDir)) {
        const logFiles = fs
          .readdirSync(logsDir)
          .filter((f) => f.endsWith(".log") || f.endsWith(".txt"))
          .sort()
          .slice(-2);
        for (const lf of logFiles) {
          try {
            const raw = fs.readFileSync(path.join(logsDir, lf), "utf8");
            const tail = raw
              .split(/\r?\n/)
              .filter((l) => (!queryFilter || l.toLowerCase().includes(queryFilter)) && (!levelFilter || l.toLowerCase().includes(levelFilter)))
              .slice(-40)
              .join("\n");
            if (tail) runtimeLines.push(`\n[${lf}]\n${tail}`);
          } catch {
            // ignore unreadable log
          }
        }
      }
    }
    sections.push(runtimeLines.join("\n"));
  }

  return { ok: true, output: redactSecrets(sections.join("\n\n").slice(0, 18_000)) };
}

export async function callGitHubApi(
  http: HttpPool,
  token: string,
  args: {
    action: string;
    repo?: string;
    path?: string;
    title?: string;
    body?: string;
  },
  apiBaseUrl = "https://api.github.com",
): Promise<{ ok: boolean; output: string }> {
  const repo = (args.repo ?? "").trim();
  if (!GITHUB_REPO_RE.test(repo)) {
    return { ok: false, output: `Invalid repo format "${repo}". Expected "owner/repo".` };
  }
  const base = apiBaseUrl.replace(/\/+$/, "");
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "InvokerKX3-Desktop/10.0.0",
  };
  if (token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }

  const action = (args.action ?? "").trim();
  try {
    if (action === "repo_info") {
      const res = await http.fetchWithTimeout(`${base}/repos/${repo}`, { headers, timeoutMs: 15_000 });
      if (!res.ok) return { ok: false, output: `GitHub HTTP ${res.status}: ${await res.text()}` };
      const j = (await res.json()) as Record<string, unknown>;
      return {
        ok: true,
        output: [
          `Repository: ${j.full_name ?? repo}`,
          `Description: ${j.description ?? "(none)"}`,
          `Stars: ${j.stargazers_count ?? 0} | Forks: ${j.forks_count ?? 0} | Open Issues: ${j.open_issues_count ?? 0}`,
          `Default Branch: ${j.default_branch ?? "main"} | Language: ${j.language ?? "?"}`,
          `URL: ${j.html_url ?? ""}`,
        ].join("\n"),
      };
    }

    if (action === "list_issues") {
      const res = await http.fetchWithTimeout(`${base}/repos/${repo}/issues?state=open&per_page=15`, {
        headers,
        timeoutMs: 15_000,
      });
      if (!res.ok) return { ok: false, output: `GitHub HTTP ${res.status}: ${await res.text()}` };
      const items = (await res.json()) as Array<{ number?: number; title?: string; state?: string; pull_request?: unknown }>;
      const issues = items.filter((i) => !i.pull_request);
      if (issues.length === 0) return { ok: true, output: `No open issues in ${repo}.` };
      return {
        ok: true,
        output: issues.map((i) => `#${i.number} [${i.state}] ${i.title}`).join("\n"),
      };
    }

    if (action === "list_prs") {
      const res = await http.fetchWithTimeout(`${base}/repos/${repo}/pulls?state=open&per_page=15`, {
        headers,
        timeoutMs: 15_000,
      });
      if (!res.ok) return { ok: false, output: `GitHub HTTP ${res.status}: ${await res.text()}` };
      const prs = (await res.json()) as Array<{ number?: number; title?: string; state?: string; head?: { ref?: string } }>;
      if (prs.length === 0) return { ok: true, output: `No open pull requests in ${repo}.` };
      return {
        ok: true,
        output: prs.map((p) => `#${p.number} [${p.state}] ${p.title} (${p.head?.ref ?? "?"})`).join("\n"),
      };
    }

    if (action === "workflow_runs") {
      const res = await http.fetchWithTimeout(`${base}/repos/${repo}/actions/runs?per_page=10`, {
        headers,
        timeoutMs: 15_000,
      });
      if (!res.ok) return { ok: false, output: `GitHub HTTP ${res.status}: ${await res.text()}` };
      const j = (await res.json()) as {
        workflow_runs?: Array<{ id?: number; name?: string; status?: string; conclusion?: string; head_branch?: string }>;
      };
      const runs = j.workflow_runs ?? [];
      if (runs.length === 0) return { ok: true, output: `No workflow runs found for ${repo}.` };
      return {
        ok: true,
        output: runs
          .map((r) => `Run #${r.id} [${r.status}/${r.conclusion ?? "pending"}] ${r.name} (${r.head_branch ?? "?"})`)
          .join("\n"),
      };
    }

    if (action === "read_file") {
      const filePath = (args.path ?? "").trim().replace(/^\/+/, "");
      if (!filePath) return { ok: false, output: "Parameter 'path' is required for read_file." };
      const res = await http.fetchWithTimeout(`${base}/repos/${repo}/contents/${filePath}`, {
        headers,
        timeoutMs: 15_000,
      });
      if (!res.ok) return { ok: false, output: `GitHub HTTP ${res.status}: ${await res.text()}` };
      const j = (await res.json()) as { content?: string; encoding?: string; size?: number; path?: string };
      if (j.encoding === "base64" && j.content) {
        const decoded = Buffer.from(j.content.replace(/\n/g, ""), "base64").toString("utf8");
        return { ok: true, output: `File ${j.path ?? filePath} (${j.size ?? decoded.length} bytes):\n\n${decoded.slice(0, 16_000)}` };
      }
      return { ok: true, output: JSON.stringify(j, null, 2).slice(0, 16_000) };
    }

    if (action === "create_issue") {
      if (!token.trim()) {
        return { ok: false, output: "GitHub Personal Access Token (PAT) is required to create issues. Configure it in Multitool Hub." };
      }
      const title = (args.title ?? "").trim();
      if (!title) return { ok: false, output: "Parameter 'title' is required for create_issue." };
      const res = await http.fetchWithTimeout(`${base}/repos/${repo}/issues`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ title, body: args.body ?? "" }),
        timeoutMs: 15_000,
      });
      if (!res.ok) return { ok: false, output: `GitHub HTTP ${res.status}: ${await res.text()}` };
      const j = (await res.json()) as { number?: number; html_url?: string };
      return { ok: true, output: `Created issue #${j.number}: ${j.html_url ?? ""}` };
    }

    return {
      ok: false,
      output: `Unknown github_api action "${action}". Use repo_info, list_issues, create_issue, list_prs, workflow_runs, or read_file.`,
    };
  } catch (err) {
    return { ok: false, output: `GitHub API error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export function parseHtmlSummary(html: string, pageUrl: string): { title: string; links: string[]; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] ?? "").replace(/\s+/g, " ").trim() || pageUrl;

  const links: string[] = [];
  const seen = new Set<string>();
  const linkRe = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null && links.length < 25) {
    try {
      const href = new URL(m[1], pageUrl).toString();
      const label = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
      if (!seen.has(href)) {
        seen.add(href);
        links.push(label ? `${label} -> ${href}` : href);
      }
    } catch {
      // ignore invalid relative URLs
    }
  }

  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 6000);

  return { title, links, text };
}

export interface MultitoolDeps {
  userDataDir: string;
  settings: SettingsStore;
  http: HttpPool;
  pty: PtyManager;
  linuxEnv: LinuxEnvManager;
  localEngine: LocalLlamaEngine;
  localModels: LocalModelStore;
  telegram: TelegramBridgeManager;
  browserBridge: BrowserBridgeState;
  getVpnStatus: () => ReturnType<VpnManager["getStatus"]> | null;
}

export async function formatEnvStatusMarkdown(deps: MultitoolDeps, workspaceRoot: string): Promise<string> {
  const linux = deps.linuxEnv.getState();
  const local = deps.localEngine.getStatusSnapshot();
  const models = deps.localModels.listModels();
  const bgJobs = deps.pty.listBgJobs(true);
  const tg = deps.telegram.getStatus();
  const vpn = deps.getVpnStatus();
  const checkpoints = listWorkspaceCheckpoints(path.join(deps.userDataDir, "checkpoints"));
  const ghConfigured = Boolean(deps.settings.get().multitool?.githubToken?.trim());

  const lines = [
    `## InvokerKX3 Desktop Environment Status`,
    `- **Workspace**: \`${workspaceRoot}\``,
    `- **Host OS**: ${os.type()} ${os.release()} (${os.arch()}), ${local.cpuCores} cores, ${Math.round(local.freeRamMb)}/${Math.round(local.totalRamMb)} MB RAM free`,
    `- **GPU**: ${local.gpuName || "Unknown"} (${local.gpuVramMb} MB VRAM | CUDA=${local.cudaAvailable} | Vulkan=${local.vulkanAvailable})`,
    `- **Local Offline AI**: llama-server ${local.llamaServerInstalled ? (local.llamaServerRunning ? `RUNNING (port ${local.serverPort}, model=${local.loadedModelId})` : "installed (idle)") : "not installed"} | Installed GGUF models: ${models.length}`,
    `- **Embedded Linux**: ${linux.capabilities.alpineDistroInstalled ? `InvokerKX3-Alpine v${linux.alpineVersion} READY` : `Not installed (fallback: ${linux.capabilities.fallbackShell})`} | Packs: ${linux.installedPacks.join(", ") || "none"}`,
    `- **Background Shell Jobs**: ${bgJobs.filter((j) => j.running).length} running / ${bgJobs.length} total`,
    `- **Telegram Remote Bridge**: ${tg.running ? `ONLINE (@${tg.botUsername}, ${tg.messagesHandled} msgs)` : "OFFLINE"}`,
    `- **VPN**: ${vpn?.connected ? `CONNECTED (${vpn.activeNodeName ?? "node"})` : "DISCONNECTED"}`,
    `- **GitHub PAT**: ${ghConfigured ? "Configured (DPAPI encrypted)" : "Not set"} | **Checkpoints**: ${checkpoints.length}`,
  ];
  return lines.join("\n");
}

export function createMultitoolTools(deps: MultitoolDeps): AgentTool[] {
  const checkpointsDir = path.join(deps.userDataDir, "checkpoints");

  const pkgInstall: AgentTool = {
    defaultPermission: "ASK",
    spec: {
      name: "pkg_install",
      description:
        "Install, search, or list packages inside the Embedded Alpine Linux environment (with automatic apt/winget fallback when Alpine is not provisioned).",
      parameters: {
        type: "object",
        required: ["action"],
        properties: {
          action: { type: "string", enum: ["install", "search", "list_installed"] },
          packages: { type: "string", description: "Space- or comma-separated package names (or search query)." },
        },
      },
    },
    async execute(args) {
      const action = String(args.action ?? "list_installed");
      const rawPkgs = String(args.packages ?? "").trim();
      const pkgs = rawPkgs
        .split(/[\s,]+/)
        .map((p) => p.trim())
        .filter((p) => /^[a-zA-Z0-9.+_:@-]+$/.test(p));

      if (action === "install") {
        if (pkgs.length === 0) return { output: "No valid package names provided.", isError: true };
        const res = await deps.linuxEnv.installRawPackages(pkgs);
        return {
          output: `[${res.manager}] exit=${res.exitCode}\n${redactSecrets(res.output || res.error || "")}`,
          isError: !res.ok,
        };
      }
      if (action === "search") {
        if (!rawPkgs) return { output: "Provide a search query in 'packages'.", isError: true };
        const q = rawPkgs.replace(/[^a-zA-Z0-9.+_-]/g, "");
        const res = await deps.linuxEnv.runInAlpine(`apk search -v "${q}" | head -n 40`, 20_000);
        return {
          output: redactSecrets((res.stdout || res.stderr || "No matches.").trim()),
          isError: res.exitCode !== 0,
        };
      }
      const res = await deps.linuxEnv.runInAlpine("apk info | sort | head -n 120", 15_000);
      return {
        output: redactSecrets((res.stdout || res.stderr || "No installed Alpine packages reported.").trim()),
        isError: res.exitCode !== 0,
      };
    },
  };

  const bgShell: AgentTool = {
    defaultPermission: "ASK",
    spec: {
      name: "bg_shell",
      description:
        "Start, poll, stop, or list persistent background shell processes (dev servers, watchers, daemons) with ANSI stripping and secret redaction.",
      parameters: {
        type: "object",
        required: ["action"],
        properties: {
          action: { type: "string", enum: ["start", "poll", "stop", "list"] },
          command: { type: "string", description: "Shell command to run (for action=start)." },
          job_id: { type: "string", description: "Background job ID (for poll/stop)." },
          use_linux: { type: "boolean", description: "Run inside Embedded Alpine Linux / WSL if available." },
          tail_chars: { type: "number", description: "Max output tail characters for poll (default 4000)." },
        },
      },
    },
    async execute(args, ctx) {
      const action = String(args.action ?? "list");
      if (action === "start") {
        const command = String(args.command ?? "").trim();
        if (!command) return { output: "Parameter 'command' is required for bg_shell start.", isError: true };
        const job = deps.pty.startBgJob({
          command,
          cwd: ctx.workspaceRoot,
          useLinux: Boolean(args.use_linux),
        });
        return { output: `Started background job ${job.id} (${job.mode}, pid=${job.pid ?? "?"}): ${job.command}` };
      }
      if (action === "poll") {
        const jobId = String(args.job_id ?? "").trim();
        if (!jobId) return { output: "Parameter 'job_id' is required for bg_shell poll.", isError: true };
        const job = deps.pty.pollBgJob(jobId, Number(args.tail_chars ?? 4000), ctx.settings.chat.redactSecrets !== false);
        if (!job) return { output: `Background job "${jobId}" not found.`, isError: true };
        return {
          output: `Job ${job.id} [${job.running ? "RUNNING" : `EXITED (${job.exitCode ?? "?"})`}] (${job.mode})\n${job.outputTail || "(no output yet)"}`,
        };
      }
      if (action === "stop") {
        const jobId = String(args.job_id ?? "").trim();
        if (!jobId) return { output: "Parameter 'job_id' is required for bg_shell stop.", isError: true };
        const stopped = deps.pty.stopBgJob(jobId);
        return { output: stopped ? `Stopped background job ${jobId}.` : `Job ${jobId} not found.`, isError: !stopped };
      }
      const list = deps.pty.listBgJobs(ctx.settings.chat.redactSecrets !== false);
      if (list.length === 0) return { output: "No background shell jobs." };
      return {
        output: list
          .map((j) => `- ${j.id} [${j.running ? "RUNNING" : `EXIT ${j.exitCode ?? "?"}`}] (${j.mode}) ${j.command}`)
          .join("\n"),
      };
    },
  };

  const envStatus: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "env_status",
      description:
        "Returns a live summary of the workspace, Embedded Alpine Linux packs, Local Offline AI runtime/GPU, background shell jobs, Telegram bridge, and VPN.",
      parameters: { type: "object", properties: {} },
    },
    async execute(_args, ctx) {
      return { output: await formatEnvStatusMarkdown(deps, ctx.workspaceRoot) };
    },
  };

  const githubApi: AgentTool = {
    defaultPermission: "ASK",
    spec: {
      name: "github_api",
      description:
        "Interact with the GitHub REST API (repo_info, list_issues, create_issue, list_prs, workflow_runs, read_file) using the encrypted GitHub PAT if configured.",
      parameters: {
        type: "object",
        required: ["action", "repo"],
        properties: {
          action: {
            type: "string",
            enum: ["repo_info", "list_issues", "create_issue", "list_prs", "workflow_runs", "read_file"],
          },
          repo: { type: "string", description: "Repository in owner/repo format." },
          path: { type: "string", description: "File path inside repo (for read_file)." },
          title: { type: "string", description: "Issue title (for create_issue)." },
          body: { type: "string", description: "Issue body (for create_issue)." },
        },
      },
    },
    async execute(args, ctx) {
      const token = ctx.settings.multitool?.githubToken ?? "";
      const res = await callGitHubApi(deps.http, token, {
        action: String(args.action ?? ""),
        repo: String(args.repo ?? ""),
        path: args.path ? String(args.path) : undefined,
        title: args.title ? String(args.title) : undefined,
        body: args.body ? String(args.body) : undefined,
      });
      return { output: res.output, isError: !res.ok };
    },
  };

  const netDiag: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "net_diag",
      description:
        "Run live network diagnostics: DNS resolution (dns), TCP port reachability (tcp_port), TLS X.509 certificate inspection (tls_cert), or local LAN interface listing (lan_info).",
      parameters: {
        type: "object",
        required: ["action"],
        properties: {
          action: { type: "string", enum: ["dns", "tcp_port", "tls_cert", "lan_info"] },
          host: { type: "string" },
          port: { type: "number" },
        },
      },
    },
    async execute(args) {
      const res = await runNetDiag({
        action: String(args.action ?? "lan_info") as "dns" | "tcp_port" | "tls_cert" | "lan_info",
        host: args.host ? String(args.host) : undefined,
        port: args.port !== undefined ? Number(args.port) : undefined,
      });
      return { output: res.output, isError: !res.ok };
    },
  };

  const workspaceCheckpoint: AgentTool = {
    defaultPermission: "ASK",
    spec: {
      name: "workspace_checkpoint",
      description:
        "Save, list, restore (Zip-Slip protected), or delete compressed zip snapshots of the current workspace.",
      parameters: {
        type: "object",
        required: ["action"],
        properties: {
          action: { type: "string", enum: ["save", "list", "restore", "delete"] },
          name: { type: "string", description: "Checkpoint snapshot name." },
        },
      },
    },
    async execute(args, ctx) {
      const action = String(args.action ?? "list");
      if (action === "list") {
        const list = listWorkspaceCheckpoints(checkpointsDir);
        if (list.length === 0) return { output: "No workspace checkpoints saved yet." };
        return {
          output: list
            .map(
              (c) =>
                `- ${c.name} (${(c.sizeBytes / 1024).toFixed(1)} KB, ${new Date(c.modifiedAtMs).toISOString()})`,
            )
            .join("\n"),
        };
      }
      if (action === "save") {
        const res = saveWorkspaceCheckpoint(ctx.workspaceRoot, checkpointsDir, args.name ? String(args.name) : undefined);
        return { output: res.message, isError: !res.ok };
      }
      if (action === "restore") {
        const name = String(args.name ?? "").trim();
        if (!name) return { output: "Parameter 'name' is required to restore a checkpoint.", isError: true };
        const res = restoreWorkspaceCheckpoint(ctx.workspaceRoot, checkpointsDir, name);
        return { output: res.message, isError: !res.ok };
      }
      if (action === "delete") {
        const name = String(args.name ?? "").trim();
        if (!name) return { output: "Parameter 'name' is required to delete a checkpoint.", isError: true };
        const ok = deleteWorkspaceCheckpoint(checkpointsDir, name);
        return { output: ok ? `Deleted checkpoint "${name}".` : `Checkpoint "${name}" not found.`, isError: !ok };
      }
      return { output: `Unknown workspace_checkpoint action "${action}".`, isError: true };
    },
  };

  const systemLogs: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "system_logs",
      description: "Inspect recent Windows Event Logs (Application/System) and InvokerKX3 runtime diagnostics logs.",
      parameters: {
        type: "object",
        properties: {
          source: { type: "string", enum: ["events", "app", "both"] },
          channel: { type: "string", enum: ["Application", "System"] },
          lines: { type: "number" },
          level: { type: "string" },
          query: { type: "string" },
        },
      },
    },
    async execute(args) {
      const res = await readWindowsSystemLogs({
        source: (args.source as "events" | "app" | "both") ?? "events",
        channel: (args.channel as "Application" | "System") ?? "Application",
        lines: args.lines !== undefined ? Number(args.lines) : 25,
        level: args.level ? String(args.level) : undefined,
        query: args.query ? String(args.query) : undefined,
        userDataDir: deps.userDataDir,
      });
      return { output: res.output, isError: !res.ok };
    },
  };

  // Compatibility aliases with InvokerKX3 APK v10 tool names
  const gitTool: AgentTool = {
    defaultPermission: "ASK",
    spec: {
      name: "git_tool",
      description:
        "APK v10 compatible Git workflow tool: status, log, branch, checkout, commit, init, clone, pull inside the active workspace.",
      parameters: {
        type: "object",
        required: ["action"],
        properties: {
          action: { type: "string", enum: ["status", "log", "branch", "checkout", "commit", "init", "clone", "pull"] },
          arg: { type: "string", description: "Branch name, commit message, or clone URL." },
        },
      },
    },
    async execute(args, ctx) {
      const action = String(args.action ?? "status");
      const arg = String(args.arg ?? "").trim();
      let gitArgs: string[];
      switch (action) {
        case "status":
          gitArgs = ["status", "-sb"];
          break;
        case "log":
          gitArgs = ["log", "--oneline", "-n", "15"];
          break;
        case "branch":
          gitArgs = ["branch", "-a"];
          break;
        case "checkout":
          if (!arg) return { output: "Specify branch name in 'arg'.", isError: true };
          gitArgs = ["checkout", arg];
          break;
        case "commit": {
          if (!arg) return { output: "Specify commit message in 'arg'.", isError: true };
          const addRes = await runGit(ctx.workspaceRoot, ["add", "-A"]);
          if (!addRes.ok) return { output: addRes.stderr || "git add failed", isError: true };
          gitArgs = ["commit", "-m", arg];
          break;
        }
        case "init":
          gitArgs = ["init"];
          break;
        case "clone":
          if (!arg) return { output: "Specify repository URL in 'arg'.", isError: true };
          gitArgs = ["clone", arg];
          break;
        case "pull":
          gitArgs = ["pull"];
          break;
        default:
          return { output: `Unknown git_tool action "${action}".`, isError: true };
      }
      const res = await runGit(ctx.workspaceRoot, gitArgs, 30_000);
      const text = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join("\n") || "(no output)";
      return { output: redactSecrets(text), isError: !res.ok };
    },
  };

  const renderArtifact: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "render_artifact",
      description:
        "APK v10 compatible artifact renderer: opens HTML, SVG, Mermaid, Markdown, or Code directly in the Desktop Workbench preview pane.",
      parameters: {
        type: "object",
        required: ["title", "content"],
        properties: {
          title: { type: "string" },
          kind: { type: "string", enum: ["html", "svg", "mermaid", "markdown", "code"] },
          content: { type: "string" },
          language: { type: "string" },
        },
      },
    },
    async execute(args, ctx) {
      const artifact = {
        id: crypto.randomUUID().slice(0, 8),
        title: String(args.title ?? "Artifact"),
        kind: (args.kind as "html" | "svg" | "mermaid" | "markdown" | "code") ?? "html",
        content: String(args.content ?? ""),
        language: args.language ? String(args.language) : undefined,
      };
      ctx.emitArtifact?.(artifact);
      return { output: `Artifact "${artifact.title}" (${artifact.kind}) rendered in Desktop Workbench.`, artifact };
    },
  };

  const webBrowser: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "web_browser",
      description:
        "APK v10 compatible browser inspector: stages a URL in the Dev Browser bridge and fetches its title, links, and readable text.",
      parameters: {
        type: "object",
        required: ["url"],
        properties: {
          action: { type: "string", enum: ["open", "inspect", "links"] },
          url: { type: "string" },
        },
      },
    },
    async execute(args) {
      const rawUrl = String(args.url ?? "").trim();
      if (!/^https?:\/\//i.test(rawUrl)) {
        return { output: "Only http:// and https:// URLs are supported.", isError: true };
      }
      deps.browserBridge.setActiveUrl(rawUrl);
      const res = await deps.http.fetchWithTimeout(rawUrl, {
        headers: { "User-Agent": "InvokerKX3-Desktop/10.0.0" },
        timeoutMs: 15_000,
      });
      if (!res.ok) {
        return { output: `HTTP ${res.status} fetching ${rawUrl}`, isError: true };
      }
      const html = await res.text();
      const summary = parseHtmlSummary(html, rawUrl);
      const action = String(args.action ?? "inspect");
      if (action === "links") {
        return {
          output: `Title: ${summary.title}\nLinks (${summary.links.length}):\n${summary.links.join("\n") || "(none)"}`,
        };
      }
      return {
        output: `Title: ${summary.title}\nURL: ${rawUrl}\n\n${summary.text}\n\nTop links:\n${summary.links.slice(0, 10).join("\n")}`,
      };
    },
  };

  return [
    pkgInstall,
    bgShell,
    envStatus,
    githubApi,
    netDiag,
    workspaceCheckpoint,
    systemLogs,
    gitTool,
    renderArtifact,
    webBrowser,
  ];
}
