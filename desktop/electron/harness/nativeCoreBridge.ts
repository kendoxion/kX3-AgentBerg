import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { computeLineHash } from "./toolsFiles";

export interface NativeIndexedFile {
  path: string;
  rel_path: string;
  size: number;
}

export interface NativeHashedLine {
  line: number;
  hash: string;
  text: string;
}

export interface NativeSearchHit {
  file: string;
  line: number;
  text: string;
}

export interface NativeOutlineSymbol {
  kind: string;
  name: string;
  line: number;
}

export interface NativeRepoMapResult {
  engine: "rust" | "ts-fallback";
  root: string;
  total_files: number;
  included_files: number;
  text: string;
}

const FALLBACK_IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "dist-electron",
  "dist-renderer",
  "target",
  "build",
  "release",
  ".venv",
  "__pycache__",
  ".next",
]);

const CODE_EXTS = new Set(["ts", "tsx", "js", "jsx", "rs", "py", "go", "kt", "java", "c", "cpp", "h", "hpp", "cs", "lua"]);
const MANIFEST_NAMES = new Set([
  "package.json",
  "Cargo.toml",
  "tsconfig.json",
  "pyproject.toml",
  "go.mod",
  "AGENTS.md",
  "README.md",
  "electron-builder.yml",
  "vite.config.ts",
  "wrangler.jsonc",
  "Dockerfile",
]);

export function resolveKx3CoreBinary(extraSearchDirs: string[] = []): string | null {
  const binName = process.platform === "win32" ? "kx3-core.exe" : "kx3-core";
  const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? "";
  const candidates = [
    ...extraSearchDirs.map((d) => path.join(d, binName)),
    resPath ? path.join(resPath, "resources", "bin", binName) : "",
    resPath ? path.join(resPath, "bin", binName) : "",
    path.resolve(__dirname, "..", "..", "..", "resources", "bin", binName),
    path.resolve(__dirname, "..", "..", "..", "crates", "kx3-core", "target", "release", binName),
    path.resolve(process.cwd(), "resources", "bin", binName),
    path.resolve(process.cwd(), "crates", "kx3-core", "target", "release", binName),
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // skip inaccessible candidate
    }
  }
  return null;
}

interface PendingRpcCall {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Persistent Native Accelerator Bridge:
 * Keeps a lazy-started, idle-reclaimed `kx3-core --stdio` JSON-RPC worker alive so
 * workspace indexing, line hashing, regex search, symbol outlines, and Aider-style repo maps
 * run with zero per-call process spawn latency, transparently falling back to async TS.
 */
export class NativeCoreBridge {
  private readonly binaryPath: string | null;
  private worker: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuf = "";
  private nextRpcId = 1;
  private readonly pending = new Map<number, PendingRpcCall>();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly fileListCache = new Map<string, { at: number; files: NativeIndexedFile[] }>();

  constructor(explicitBinaryPath?: string | null) {
    this.binaryPath = explicitBinaryPath !== undefined ? explicitBinaryPath : resolveKx3CoreBinary();
  }

  isNativeAvailable(): boolean {
    return Boolean(this.binaryPath);
  }

  getBinaryPath(): string | null {
    return this.binaryPath;
  }

  dispose(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.teardownWorker(new Error("NativeCoreBridge disposed"));
  }

  private bumpIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.pending.size === 0) {
        this.teardownWorker(new Error("idle shutdown"));
      }
    }, 60_000);
    this.idleTimer.unref?.();
  }

  private teardownWorker(reason: Error): void {
    const proc = this.worker;
    this.worker = null;
    this.stdoutBuf = "";
    for (const [id, entry] of Array.from(this.pending.entries())) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.reject(reason);
    }
    if (proc) {
      try {
        proc.kill();
      } catch {
        // ignore already exited worker
      }
    }
  }

  private ensureWorker(): ChildProcessWithoutNullStreams | null {
    if (!this.binaryPath) return null;
    if (this.worker && !this.worker.killed && this.worker.exitCode === null) {
      return this.worker;
    }
    try {
      const child = spawn(this.binaryPath, ["--stdio"], {
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      this.worker = child;
      this.stdoutBuf = "";

      child.stdout.on("data", (chunk: Buffer) => {
        this.stdoutBuf += chunk.toString("utf8");
        let nl: number;
        while ((nl = this.stdoutBuf.indexOf("\n")) !== -1) {
          const line = this.stdoutBuf.slice(0, nl).trim();
          this.stdoutBuf = this.stdoutBuf.slice(nl + 1);
          if (!line) continue;
          try {
            const resp = JSON.parse(line) as { id?: number; ok?: boolean; result?: unknown; error?: string };
            if (typeof resp.id === "number") {
              const call = this.pending.get(resp.id);
              if (call) {
                clearTimeout(call.timer);
                this.pending.delete(resp.id);
                if (resp.ok) call.resolve(resp.result);
                else call.reject(new Error(resp.error || "kx3-core RPC error"));
              }
            }
          } catch {
            // ignore non-JSON line
          }
        }
      });

      child.on("error", (err) => {
        if (this.worker === child) this.teardownWorker(err);
      });
      child.on("exit", (code) => {
        if (this.worker === child) {
          this.teardownWorker(new Error(`kx3-core exited (${code ?? "signal"})`));
        }
      });

      return child;
    } catch {
      return null;
    }
  }

  private async callNativeRpc<T>(method: string, params: Record<string, unknown>, timeoutMs = 15_000): Promise<T | null> {
    const proc = this.ensureWorker();
    if (!proc) return null;
    this.bumpIdleTimer();

    const id = this.nextRpcId++;
    return new Promise<T | null>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve(null);
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (val) => resolve(val as T),
        reject: () => resolve(null),
        timer,
      });

      try {
        proc.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(null);
      }
    });
  }

  async indexWorkspace(rootDir: string, maxFiles = 20_000): Promise<{ engine: "rust" | "ts-fallback"; files: NativeIndexedFile[] }> {
    const nativeRes = await this.callNativeRpc<NativeIndexedFile[]>("index", { dir: rootDir, maxFiles });
    if (nativeRes) {
      return { engine: "rust", files: nativeRes };
    }

    const out: NativeIndexedFile[] = [];
    const walk = async (dir: string) => {
      if (out.length >= maxFiles) return;
      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (out.length >= maxFiles) break;
        if (FALLBACK_IGNORED_DIRS.has(e.name)) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          await walk(full);
        } else if (e.isFile()) {
          try {
            const st = await fs.promises.stat(full);
            out.push({
              path: full,
              rel_path: path.relative(rootDir, full).replace(/\\/g, "/"),
              size: st.size,
            });
          } catch {
            // skip unreadable file
          }
        }
      }
    };
    await walk(rootDir);
    out.sort((a, b) => a.rel_path.localeCompare(b.rel_path));
    return { engine: "ts-fallback", files: out };
  }

  /**
   * Cached fuzzy workspace file search (<5ms hot path for GUI + CLI `@file` autocomplete).
   */
  async searchFiles(rootDir: string, query: string, limit = 120): Promise<string[]> {
    const resolved = path.resolve(rootDir);
    if (!fs.existsSync(resolved)) return [];

    const now = Date.now();
    let cached = this.fileListCache.get(resolved);
    if (!cached || now - cached.at > 5_000) {
      const idx = await this.indexWorkspace(resolved, 12_000);
      cached = { at: now, files: idx.files };
      this.fileListCache.set(resolved, cached);
      if (this.fileListCache.size > 16) {
        const oldest = this.fileListCache.keys().next().value;
        if (oldest) this.fileListCache.delete(oldest);
      }
    }

    const q = query.trim().toLowerCase();
    const matches: Array<{ rel: string; score: number }> = [];
    for (const f of cached.files) {
      const rel = f.rel_path;
      if (!q) {
        matches.push({ rel, score: rel.split("/").length });
        continue;
      }
      const lower = rel.toLowerCase();
      const base = path.posix.basename(lower);
      if (base === q) matches.push({ rel, score: 0 });
      else if (base.startsWith(q)) matches.push({ rel, score: 1 });
      else if (base.includes(q)) matches.push({ rel, score: 2 });
      else if (lower.includes(q)) matches.push({ rel, score: 3 });
    }
    matches.sort((a, b) => a.score - b.score || a.rel.length - b.rel.length || a.rel.localeCompare(b.rel));
    return matches.slice(0, limit).map((m) => m.rel);
  }

  async hashFileLines(filePath: string): Promise<{ engine: "rust" | "ts-fallback"; lines: NativeHashedLine[] }> {
    const nativeRes = await this.callNativeRpc<NativeHashedLine[]>("hash_file", { path: filePath });
    if (nativeRes) return { engine: "rust", lines: nativeRes };

    const text = await fs.promises.readFile(filePath, "utf8");
    const lines = text.split("\n").map((line, idx) => {
      const clean = line.replace(/\r+$/, "");
      return { line: idx + 1, hash: computeLineHash(clean), text: clean };
    });
    return { engine: "ts-fallback", lines };
  }

  async extractOutline(filePath: string): Promise<{ engine: "rust" | "ts-fallback"; symbols: NativeOutlineSymbol[] }> {
    const nativeRes = await this.callNativeRpc<NativeOutlineSymbol[]>("outline", { path: filePath });
    if (nativeRes) return { engine: "rust", symbols: nativeRes };

    const text = await fs.promises.readFile(filePath, "utf8");
    const patterns: Array<[string, RegExp]> = [
      ["function", /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:fn|function|def|func)\s+([A-Za-z_][A-Za-z0-9_]*)/],
      ["class", /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:class|struct|interface|enum|trait|type)\s+([A-Za-z_][A-Za-z0-9_]*)/],
      ["const", /^\s*export\s+const\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?::|=)/],
    ];
    const symbols: NativeOutlineSymbol[] = [];
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      for (const [kind, re] of patterns) {
        const m = lines[i].match(re);
        if (m?.[1]) {
          symbols.push({ kind, name: m[1], line: i + 1 });
          break;
        }
      }
    }
    return { engine: "ts-fallback", symbols };
  }

  async searchWorkspace(
    rootDir: string,
    pattern: string,
    maxHits = 200,
  ): Promise<{ engine: "rust" | "ts-fallback"; hits: NativeSearchHit[] }> {
    const nativeRes = await this.callNativeRpc<NativeSearchHit[]>("search", { dir: rootDir, pattern, maxHits });
    if (nativeRes) return { engine: "rust", hits: nativeRes.slice(0, maxHits) };

    const re = new RegExp(pattern);
    const { files } = await this.indexWorkspace(rootDir, 8_000);
    const hits: NativeSearchHit[] = [];
    for (const f of files) {
      if (hits.length >= maxHits) break;
      if (f.size > 1.5 * 1024 * 1024) continue;
      try {
        const content = await fs.promises.readFile(f.path, "utf8");
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (re.test(lines[i])) {
            hits.push({ file: f.rel_path, line: i + 1, text: lines[i].slice(0, 240) });
            if (hits.length >= maxHits) break;
          }
        }
      } catch {
        // skip binary/unreadable
      }
    }
    return { engine: "ts-fallback", hits };
  }

  /**
   * Aider-style compact structural repository symbol map (Rust parallel rayon + async TS fallback).
   */
  async generateRepoMap(rootDir: string, maxFiles = 2_000, maxBytes = 4_096): Promise<NativeRepoMapResult> {
    const nativeRes = await this.callNativeRpc<{ root: string; total_files: number; included_files: number; text: string }>(
      "repo_map",
      { dir: rootDir, maxFiles, maxBytes },
    );
    if (nativeRes) {
      return { engine: "rust", ...nativeRes };
    }

    const { files } = await this.indexWorkspace(rootDir, maxFiles);
    const ranked: Array<{ score: number; rel: string; syms: string[] }> = [];
    const fnRe = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:fn|function|def|func)\s+([A-Za-z_][A-Za-z0-9_]*)/;
    const typeRe = /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:class|struct|interface|enum|trait|type)\s+([A-Za-z_][A-Za-z0-9_]*)/;

    for (const f of files) {
      const base = path.posix.basename(f.rel_path);
      const ext = path.posix.extname(f.rel_path).slice(1).toLowerCase();
      const isManifest = MANIFEST_NAMES.has(base);
      const isCode = CODE_EXTS.has(ext) && f.size <= 512 * 1024;
      if (!isManifest && !isCode) continue;
      const syms: string[] = [];
      if (isCode) {
        try {
          const content = await fs.promises.readFile(f.path, "utf8");
          for (const line of content.split(/\r?\n/)) {
            const m = typeRe.exec(line) ?? fnRe.exec(line);
            if (m?.[1] && !syms.includes(m[1])) {
              syms.push(m[1]);
              if (syms.length >= 8) break;
            }
          }
        } catch {
          // ignore unreadable
        }
      }
      const depth = f.rel_path.split("/").length - 1;
      const score = (isManifest ? 1000 : 0) + syms.length * 12 - depth * 4;
      ranked.push({ score, rel: f.rel_path, syms });
    }

    ranked.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));
    const budget = Math.max(512, Math.min(32_768, maxBytes));
    let text = `Repo Map (${files.length} files):\n`;
    let included = 0;
    for (const item of ranked) {
      const line = item.syms.length > 0 ? `- ${item.rel}: ${item.syms.join(", ")}\n` : `- ${item.rel}\n`;
      if (text.length + line.length > budget) break;
      text += line;
      included++;
    }
    return { engine: "ts-fallback", root: rootDir, total_files: files.length, included_files: included, text };
  }
}
