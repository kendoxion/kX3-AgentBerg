import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

export interface LspDiagnostic {
  file: string;
  line: number;
  character: number;
  severity: "error" | "warning" | "info" | "hint";
  message: string;
  source?: string;
  code?: string | number;
}

interface ServerSpec {
  id: string;
  extensions: string[];
  languageIdByExt: Record<string, string>;
  command: string;
  args: string[];
}

const SERVER_SPECS: ServerSpec[] = [
  {
    id: "typescript",
    extensions: [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts"],
    languageIdByExt: {
      ".ts": "typescript",
      ".tsx": "typescriptreact",
      ".js": "javascript",
      ".jsx": "javascriptreact",
      ".mts": "typescript",
      ".cts": "typescript",
    },
    command: process.platform === "win32" ? "typescript-language-server.cmd" : "typescript-language-server",
    args: ["--stdio"],
  },
  {
    id: "rust",
    extensions: [".rs"],
    languageIdByExt: { ".rs": "rust" },
    command: process.platform === "win32" ? "rust-analyzer.exe" : "rust-analyzer",
    args: [],
  },
  {
    id: "python",
    extensions: [".py"],
    languageIdByExt: { ".py": "python" },
    command: process.platform === "win32" ? "pyright-langserver.cmd" : "pyright-langserver",
    args: ["--stdio"],
  },
  {
    id: "go",
    extensions: [".go"],
    languageIdByExt: { ".go": "go" },
    command: process.platform === "win32" ? "gopls.exe" : "gopls",
    args: [],
  },
  {
    id: "cpp",
    extensions: [".c", ".cc", ".cpp", ".cxx", ".h", ".hpp"],
    languageIdByExt: { ".c": "c", ".cc": "cpp", ".cpp": "cpp", ".cxx": "cpp", ".h": "cpp", ".hpp": "cpp" },
    command: process.platform === "win32" ? "clangd.exe" : "clangd",
    args: [],
  },
  {
    id: "lua",
    extensions: [".lua", ".luau"],
    languageIdByExt: { ".lua": "lua", ".luau": "lua" },
    command: process.platform === "win32" ? "lua-language-server.exe" : "lua-language-server",
    args: [],
  },
];

const SEVERITY_MAP: Record<number, LspDiagnostic["severity"]> = {
  1: "error",
  2: "warning",
  3: "info",
  4: "hint",
};

function commandExists(cmd: string, cwd: string): string | null {
  // Check local node_modules/.bin first for JS/TS servers
  const localBin = path.join(cwd, "node_modules", ".bin", cmd);
  if (fs.existsSync(localBin)) return localBin;
  try {
    const checker = process.platform === "win32" ? "where" : "which";
    const out = execFileSync(checker, [cmd], { encoding: "utf8", timeout: 2_000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    const first = out.trim().split(/\r?\n/)[0]?.trim();
    return first || null;
  } catch {
    return null;
  }
}

class LspClientInstance {
  private proc: ChildProcess | null = null;
  private nextId = 1;
  private buffer = Buffer.alloc(0);
  private readonly pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private readonly diagnosticsByUri = new Map<string, LspDiagnostic[]>();
  private readonly openVersions = new Map<string, number>();
  private initialized = false;
  private lastActivity = Date.now();

  constructor(
    public readonly spec: ServerSpec,
    public readonly workspaceRoot: string,
    private readonly executablePath: string,
  ) {}

  get isAlive(): boolean {
    return Boolean(this.proc && !this.proc.killed && this.proc.exitCode === null);
  }

  get idleMs(): number {
    return Date.now() - this.lastActivity;
  }

  async ensureStarted(): Promise<boolean> {
    if (this.initialized && this.isAlive) {
      this.lastActivity = Date.now();
      return true;
    }
    this.proc = spawn(this.executablePath, this.spec.args, {
      cwd: this.workspaceRoot,
      windowsHide: true,
      shell: process.platform === "win32" && this.executablePath.endsWith(".cmd"),
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.proc.stdout?.on("data", (chunk: Buffer) => this.handleData(chunk));
    this.proc.on("exit", () => {
      this.initialized = false;
      for (const [, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error(`LSP server ${this.spec.id} exited`));
      }
      this.pending.clear();
    });

    try {
      const rootUri = pathToFileURL(path.resolve(this.workspaceRoot)).toString();
      await this.request("initialize", {
        processId: process.pid,
        rootUri,
        capabilities: {
          textDocument: {
            publishDiagnostics: { relatedInformation: true },
            hover: { contentFormat: ["markdown", "plaintext"] },
            definition: {},
            references: {},
            documentSymbol: {},
          },
          workspace: { symbol: {} },
        },
      }, 10_000);
      this.notify("initialized", {});
      this.initialized = true;
      this.lastActivity = Date.now();
      return true;
    } catch {
      this.shutdown();
      return false;
    }
  }

  private writeMessage(payload: Record<string, unknown>): void {
    if (!this.proc?.stdin || this.proc.stdin.destroyed) return;
    const json = JSON.stringify({ jsonrpc: "2.0", ...payload });
    const byteLen = Buffer.byteLength(json, "utf8");
    this.proc.stdin.write(`Content-Length: ${byteLen}\r\n\r\n${json}`, "utf8");
  }

  private handleData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const sepIdx = this.buffer.indexOf("\r\n\r\n");
      if (sepIdx < 0) return;
      const header = this.buffer.subarray(0, sepIdx).toString("ascii");
      const m = /Content-Length:\s*(\d+)/i.exec(header);
      if (!m) {
        this.buffer = this.buffer.subarray(sepIdx + 4);
        continue;
      }
      const length = Number(m[1]);
      const msgStart = sepIdx + 4;
      if (this.buffer.length < msgStart + length) return;
      const bodyStr = this.buffer.subarray(msgStart, msgStart + length).toString("utf8");
      this.buffer = this.buffer.subarray(msgStart + length);
      try {
        const msg = JSON.parse(bodyStr) as Record<string, unknown>;
        this.handleMessage(msg);
      } catch {
        // ignore malformed LSP frame
      }
    }
  }

  private handleMessage(msg: Record<string, unknown>): void {
    if (typeof msg.id === "number" && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id)!;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) {
        const errObj = msg.error as { message?: string };
        p.reject(new Error(errObj.message ?? "LSP request error"));
      } else {
        p.resolve(msg.result);
      }
      return;
    }

    if (msg.method === "textDocument/publishDiagnostics" && msg.params && typeof msg.params === "object") {
      const params = msg.params as { uri?: string; diagnostics?: Array<Record<string, unknown>> };
      if (!params.uri) return;
      let filePath = params.uri;
      try { filePath = fileURLToPath(params.uri); } catch { /* keep uri */ }
      const list: LspDiagnostic[] = (params.diagnostics ?? []).map((d) => {
        const range = d.range as { start?: { line?: number; character?: number } } | undefined;
        return {
          file: filePath,
          line: (range?.start?.line ?? 0) + 1,
          character: (range?.start?.character ?? 0) + 1,
          severity: SEVERITY_MAP[Number(d.severity ?? 1)] ?? "error",
          message: String(d.message ?? ""),
          source: typeof d.source === "string" ? d.source : undefined,
          code: typeof d.code === "string" || typeof d.code === "number" ? d.code : undefined,
        };
      });
      this.diagnosticsByUri.set(params.uri, list);
    }
  }

  request(method: string, params: unknown, timeoutMs = 8_000): Promise<unknown> {
    this.lastActivity = Date.now();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`LSP ${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.writeMessage({ id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    this.lastActivity = Date.now();
    this.writeMessage({ method, params });
  }

  async syncFile(filePath: string): Promise<string> {
    const abs = path.resolve(filePath);
    const uri = pathToFileURL(abs).toString();
    const ext = path.extname(abs).toLowerCase();
    const langId = this.spec.languageIdByExt[ext] ?? "plaintext";
    const text = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : "";
    const prevVer = this.openVersions.get(uri);
    if (prevVer == null) {
      this.openVersions.set(uri, 1);
      this.notify("textDocument/didOpen", {
        textDocument: { uri, languageId: langId, version: 1, text },
      });
    } else {
      const nextVer = prevVer + 1;
      this.openVersions.set(uri, nextVer);
      this.notify("textDocument/didChange", {
        textDocument: { uri, version: nextVer },
        contentChanges: [{ text }],
      });
      this.notify("textDocument/didSave", { textDocument: { uri }, text });
    }
    return uri;
  }

  getDiagnostics(filePath?: string): LspDiagnostic[] {
    if (filePath) {
      const uri = pathToFileURL(path.resolve(filePath)).toString();
      return this.diagnosticsByUri.get(uri) ?? [];
    }
    const all: LspDiagnostic[] = [];
    for (const list of this.diagnosticsByUri.values()) {
      all.push(...list);
    }
    return all;
  }

  shutdown(): void {
    try {
      this.notify("exit", {});
    } catch {
      // ignore
    }
    try {
      this.proc?.kill();
    } catch {
      // ignore
    }
    this.proc = null;
    this.initialized = false;
  }
}

export class LspManager {
  private readonly clients = new Map<string, LspClientInstance>();
  private readonly missingCache = new Set<string>();
  private idleTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly idleShutdownMs = 5 * 60_000) {
    this.idleTimer = setInterval(() => this.reapIdle(), 60_000);
    this.idleTimer.unref?.();
  }

  private findSpecForFile(filePath: string): ServerSpec | null {
    const ext = path.extname(filePath).toLowerCase();
    return SERVER_SPECS.find((s) => s.extensions.includes(ext)) ?? null;
  }

  private async getClient(workspaceRoot: string, filePath: string): Promise<LspClientInstance | null> {
    const spec = this.findSpecForFile(filePath);
    if (!spec) return null;
    const key = `${path.resolve(workspaceRoot)}::${spec.id}`;
    const existing = this.clients.get(key);
    if (existing && existing.isAlive) {
      await existing.ensureStarted();
      return existing;
    }
    if (this.missingCache.has(key)) return null;

    const exe = commandExists(spec.command, workspaceRoot);
    if (!exe) {
      this.missingCache.add(key);
      return null;
    }

    const client = new LspClientInstance(spec, workspaceRoot, exe);
    const ok = await client.ensureStarted();
    if (!ok) {
      this.missingCache.add(key);
      return null;
    }
    this.clients.set(key, client);
    return client;
  }

  async notifyAndGetDiagnostics(
    workspaceRoot: string,
    filePath: string,
    waitMs = 450,
  ): Promise<{ available: boolean; serverId?: string; diagnostics: LspDiagnostic[] }> {
    const client = await this.getClient(workspaceRoot, filePath);
    if (!client) return { available: false, diagnostics: [] };
    await client.syncFile(filePath);
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    return {
      available: true,
      serverId: client.spec.id,
      diagnostics: client.getDiagnostics(filePath),
    };
  }

  async getAllCachedDiagnostics(workspaceRoot: string): Promise<LspDiagnostic[]> {
    const normRoot = path.resolve(workspaceRoot);
    const out: LspDiagnostic[] = [];
    for (const [key, client] of this.clients.entries()) {
      if (key.startsWith(`${normRoot}::`)) {
        out.push(...client.getDiagnostics());
      }
    }
    return out;
  }

  async definition(workspaceRoot: string, filePath: string, line: number, character: number): Promise<unknown> {
    const client = await this.getClient(workspaceRoot, filePath);
    if (!client) return null;
    const uri = await client.syncFile(filePath);
    return client.request("textDocument/definition", {
      textDocument: { uri },
      position: { line: Math.max(0, line - 1), character: Math.max(0, character - 1) },
    });
  }

  async references(workspaceRoot: string, filePath: string, line: number, character: number): Promise<unknown> {
    const client = await this.getClient(workspaceRoot, filePath);
    if (!client) return null;
    const uri = await client.syncFile(filePath);
    return client.request("textDocument/references", {
      textDocument: { uri },
      position: { line: Math.max(0, line - 1), character: Math.max(0, character - 1) },
      context: { includeDeclaration: true },
    });
  }

  async hover(workspaceRoot: string, filePath: string, line: number, character: number): Promise<unknown> {
    const client = await this.getClient(workspaceRoot, filePath);
    if (!client) return null;
    const uri = await client.syncFile(filePath);
    return client.request("textDocument/hover", {
      textDocument: { uri },
      position: { line: Math.max(0, line - 1), character: Math.max(0, character - 1) },
    });
  }

  async symbols(workspaceRoot: string, filePath?: string, query = ""): Promise<unknown> {
    if (filePath) {
      const client = await this.getClient(workspaceRoot, filePath);
      if (!client) return null;
      const uri = await client.syncFile(filePath);
      return client.request("textDocument/documentSymbol", { textDocument: { uri } });
    }
    const normRoot = path.resolve(workspaceRoot);
    for (const [key, client] of this.clients.entries()) {
      if (key.startsWith(`${normRoot}::`) && client.isAlive) {
        return client.request("workspace/symbol", { query });
      }
    }
    return null;
  }

  listAvailableServers(workspaceRoot: string): Array<{ id: string; executable: string }> {
    const found: Array<{ id: string; executable: string }> = [];
    for (const spec of SERVER_SPECS) {
      const exe = commandExists(spec.command, workspaceRoot);
      if (exe) found.push({ id: spec.id, executable: exe });
    }
    return found;
  }

  private reapIdle(): void {
    for (const [key, client] of this.clients.entries()) {
      if (client.idleMs > this.idleShutdownMs) {
        client.shutdown();
        this.clients.delete(key);
      }
    }
  }

  shutdownAll(): void {
    if (this.idleTimer) {
      clearInterval(this.idleTimer);
      this.idleTimer = null;
    }
    for (const client of this.clients.values()) {
      client.shutdown();
    }
    this.clients.clear();
  }
}
