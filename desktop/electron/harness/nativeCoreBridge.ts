import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { computeLineHash } from "./toolsFiles";

const execFileAsync = promisify(execFile);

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

/**
 * Unified Native Accelerator Bridge:
 * Uses the compiled Rust `kx3-core` binary when bundled/built, and transparently falls back
 * to async pure TypeScript so dev, CI, and tests never require a Rust toolchain.
 */
export class NativeCoreBridge {
  private readonly binaryPath: string | null;

  constructor(explicitBinaryPath?: string | null) {
    this.binaryPath = explicitBinaryPath !== undefined ? explicitBinaryPath : resolveKx3CoreBinary();
  }

  isNativeAvailable(): boolean {
    return Boolean(this.binaryPath);
  }

  getBinaryPath(): string | null {
    return this.binaryPath;
  }

  private async runNativeJson<T>(args: string[]): Promise<T | null> {
    if (!this.binaryPath) return null;
    try {
      const { stdout } = await execFileAsync(this.binaryPath, args, {
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
        timeout: 20_000,
      });
      return JSON.parse(stdout) as T;
    } catch {
      return null;
    }
  }

  async indexWorkspace(rootDir: string, maxFiles = 20_000): Promise<{ engine: "rust" | "ts-fallback"; files: NativeIndexedFile[] }> {
    const nativeRes = await this.runNativeJson<NativeIndexedFile[]>(["index", rootDir, String(maxFiles)]);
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

  async hashFileLines(filePath: string): Promise<{ engine: "rust" | "ts-fallback"; lines: NativeHashedLine[] }> {
    const nativeRes = await this.runNativeJson<NativeHashedLine[]>(["hash_file", filePath]);
    if (nativeRes) return { engine: "rust", lines: nativeRes };

    const text = await fs.promises.readFile(filePath, "utf8");
    const lines = text.split("\n").map((line, idx) => {
      const clean = line.replace(/\r+$/, "");
      return { line: idx + 1, hash: computeLineHash(clean), text: clean };
    });
    return { engine: "ts-fallback", lines };
  }

  async extractOutline(filePath: string): Promise<{ engine: "rust" | "ts-fallback"; symbols: NativeOutlineSymbol[] }> {
    const nativeRes = await this.runNativeJson<NativeOutlineSymbol[]>(["outline", filePath]);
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
    const nativeRes = await this.runNativeJson<NativeSearchHit[]>(["search", rootDir, pattern]);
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
}
