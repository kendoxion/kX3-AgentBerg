import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import type { SkillEntry } from "../../shared/types/harness";
import { HttpPool } from "../llm/httpPool";

export interface ExternalSkillRoot {
  dir: string;
  source: NonNullable<SkillEntry["source"]>;
}

export function defaultExternalSkillRoots(): ExternalSkillRoot[] {
  const home = os.homedir();
  return [
    { dir: path.join(home, ".agents", "skills"), source: "agents" },
    { dir: path.join(home, ".gemini", "skills"), source: "gemini" },
    { dir: path.join(home, ".claude", "skills"), source: "claude" },
    { dir: path.join(home, ".codex", "skills"), source: "codex" },
    { dir: path.join(home, ".config", "opencode", "skills"), source: "opencode" },
  ];
}

const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TOTAL_BYTES = 40 * 1024 * 1024;
const IGNORED_SEGMENTS = new Set(["__MACOSX", ".git", "node_modules"]);
const IGNORED_MARKDOWN = new Set(["readme.md", "license.md", "changelog.md", "contributing.md", "security.md"]);

export function normalizeSkillName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function parseSkillFrontmatter(raw: string, fallbackName?: string): { name: string; description: string; body: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fmMatch = trimmed.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (fmMatch) {
    const fm = fmMatch[1];
    const body = fmMatch[2].trim();
    const nameMatch = fm.match(/^name:\s*["']?([^"'\r\n]+)["']?/m);
    let rawDesc = "";
    const descBlockMatch = fm.match(/^description:\s*[>|]-?\r?\n((?:[ \t]+[^\r\n]+\r?\n?)+)/m);
    if (descBlockMatch) {
      rawDesc = descBlockMatch[1]
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .join(" ");
    } else {
      const descMatch = fm.match(/^description:\s*["']?([^"'\r\n]+)["']?/m);
      rawDesc = descMatch?.[1] ?? "";
    }
    const name = normalizeSkillName(nameMatch?.[1] ?? fallbackName ?? "");
    if (!name) return null;
    const description = (rawDesc || body.split(/\r?\n/)[0] || name).trim().slice(0, 300);
    return { name, description, body };
  }
  const name = normalizeSkillName(fallbackName ?? "");
  if (!name) return null;
  const firstLine = trimmed.split(/\r?\n/).find((l) => l.trim().length > 0)?.replace(/^#+\s*/, "") ?? name;
  return { name, description: firstLine.slice(0, 300), body: trimmed };
}

function sanitizeZipPath(rawName: string, stripRoot: boolean): string | null {
  const segments = rawName.replace(/\\/g, "/").split("/").filter(Boolean);
  if (segments.some((s) => s === ".." || s === "." || IGNORED_SEGMENTS.has(s))) return null;
  const kept = stripRoot ? segments.slice(1) : segments;
  return kept.length > 0 ? kept.join("/") : null;
}

export class SkillManager {
  private readonly stateFile: string;
  private readonly externalRoots: ExternalSkillRoot[];
  private disabled = new Set<string>();

  constructor(
    private readonly skillsDir: string,
    private readonly http: HttpPool,
    externalRoots?: ExternalSkillRoot[],
  ) {
    fs.mkdirSync(skillsDir, { recursive: true });
    this.stateFile = path.join(skillsDir, ".disabled.json");
    this.externalRoots = externalRoots ?? defaultExternalSkillRoots();
    this.loadDisabled();
  }

  private loadDisabled(): void {
    if (!fs.existsSync(this.stateFile)) return;
    try {
      const arr = JSON.parse(fs.readFileSync(this.stateFile, "utf8")) as string[];
      this.disabled = new Set(arr);
    } catch {
      this.disabled = new Set();
    }
  }

  private saveDisabled(): void {
    fs.writeFileSync(this.stateFile, JSON.stringify(Array.from(this.disabled)), "utf8");
  }

  private scanRoot(rootDir: string, source: NonNullable<SkillEntry["source"]>, seen: Map<string, SkillEntry>, depth = 0): void {
    if (!rootDir || depth > 2 || !fs.existsSync(rootDir)) return;
    let items: string[];
    try {
      items = fs.readdirSync(rootDir);
    } catch {
      return;
    }
    for (const dirName of items) {
      if (dirName.startsWith(".") || IGNORED_SEGMENTS.has(dirName)) continue;
      const fullDir = path.join(rootDir, dirName);
      try {
        if (!fs.statSync(fullDir).isDirectory()) continue;
      } catch {
        continue;
      }
      const skillFile = path.join(fullDir, "SKILL.md");
      if (fs.existsSync(skillFile)) {
        try {
          const raw = fs.readFileSync(skillFile, "utf8");
          const parsed = parseSkillFrontmatter(raw, dirName);
          if (!parsed || seen.has(parsed.name)) continue;
          const files = this.listRelativeFiles(fullDir, fullDir);
          seen.set(parsed.name, {
            name: parsed.name,
            description: parsed.description,
            enabled: !this.disabled.has(parsed.name),
            path: fullDir,
            files,
            body: parsed.body,
            source,
          });
        } catch {
          // skip unreadable skill
        }
      } else if (depth < 2) {
        this.scanRoot(fullDir, source, seen, depth + 1);
      }
    }
  }

  list(): SkillEntry[] {
    const seen = new Map<string, SkillEntry>();
    this.scanRoot(this.skillsDir, "local", seen);
    for (const ext of this.externalRoots) {
      this.scanRoot(ext.dir, ext.source, seen);
    }
    return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  find(name: string): SkillEntry | null {
    const norm = normalizeSkillName(name);
    return this.list().find((s) => s.name === norm) ?? null;
  }

  setEnabled(name: string, enabled: boolean): SkillEntry[] {
    const norm = normalizeSkillName(name);
    if (enabled) this.disabled.delete(norm);
    else this.disabled.add(norm);
    this.saveDisabled();
    return this.list();
  }

  setBulkEnabled(names: string[], enabled: boolean): SkillEntry[] {
    for (const raw of names) {
      const norm = normalizeSkillName(raw);
      if (!norm) continue;
      if (enabled) this.disabled.delete(norm);
      else this.disabled.add(norm);
    }
    this.saveDisabled();
    return this.list();
  }

  remove(name: string): SkillEntry[] {
    const norm = normalizeSkillName(name);
    const dir = path.join(this.skillsDir, norm);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
      this.disabled.delete(norm);
    } else {
      // External skill (e.g. ~/.agents/skills): disable cleanly instead of deleting user's global skills folder
      this.disabled.add(norm);
    }
    this.saveDisabled();
    return this.list();
  }

  createOrUpdateSkill(input: {
    name: string;
    description: string;
    instructions: string;
    helperFilename?: string | null;
    helperContent?: string | null;
  }): SkillEntry {
    const norm = normalizeSkillName(input.name);
    if (!norm) throw new Error("Invalid skill name");
    const safeDesc = input.description.replace(/[\r\n]+/g, " ").replace(/"/g, "'").trim().slice(0, 300);
    const md = `---\nname: ${norm}\ndescription: "${safeDesc}"\n---\n\n${input.instructions.trim()}\n`;

    const targetDir = path.join(this.skillsDir, norm);
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, "SKILL.md"), md, "utf8");

    if (input.helperFilename) {
      const safeRel = sanitizeZipPath(input.helperFilename, false);
      if (!safeRel || safeRel.toLowerCase() === "skill.md") {
        throw new Error(`Invalid helper_filename: ${input.helperFilename}`);
      }
      const helperFull = path.join(targetDir, safeRel);
      fs.mkdirSync(path.dirname(helperFull), { recursive: true });
      fs.writeFileSync(helperFull, input.helperContent ?? "", "utf8");
    }

    this.disabled.delete(norm);
    this.saveDisabled();
    return this.find(norm)!;
  }

  installFromZipBytes(zipBytes: Uint8Array, stripRoot = false, subPathFilter?: string): number {
    const rawEntries = unzipSync(zipBytes);
    const safeMap = new Map<string, Uint8Array>();
    let total = 0;
    const normSub = subPathFilter ? subPathFilter.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "") + "/" : "";

    for (const [entryPath, bytes] of Object.entries(rawEntries)) {
      if (entryPath.endsWith("/")) continue;
      if (bytes.byteLength > MAX_FILE_BYTES) continue;
      const safe = sanitizeZipPath(entryPath, stripRoot);
      if (!safe) continue;
      if (normSub && !safe.startsWith(normSub)) continue;
      total += bytes.byteLength;
      if (total > MAX_TOTAL_BYTES) throw new Error("Skill archive exceeds 40 MB safety cap");
      safeMap.set(safe, bytes);
    }

    const skillRoots = Array.from(safeMap.keys())
      .filter((k) => path.posix.basename(k).toLowerCase() === "skill.md")
      .map((k) => {
        const d = path.posix.dirname(k);
        return d === "." ? "" : d;
      });

    let installed = 0;
    if (skillRoots.length > 0) {
      for (const root of new Set(skillRoots)) {
        const prefix = root ? `${root}/` : "";
        const skillKey = Array.from(safeMap.keys()).find(
          (k) => k.startsWith(prefix) && k.slice(prefix.length).toLowerCase() === "skill.md",
        );
        if (!skillKey) continue;
        const parsed = parseSkillFrontmatter(strFromU8(safeMap.get(skillKey)!), root ? path.posix.basename(root) : "skill");
        if (!parsed) continue;

        const targetDir = path.join(this.skillsDir, parsed.name);
        fs.mkdirSync(targetDir, { recursive: true });
        for (const [k, b] of safeMap.entries()) {
          if (!k.startsWith(prefix)) continue;
          const rel = k.slice(prefix.length);
          if (!rel) continue;
          const out = path.join(targetDir, rel);
          fs.mkdirSync(path.dirname(out), { recursive: true });
          fs.writeFileSync(out, b);
        }
        installed++;
      }
      return installed;
    }

    // Fallback: standalone .md skill files
    for (const [k, b] of safeMap.entries()) {
      const base = path.posix.basename(k).toLowerCase();
      if (!base.endsWith(".md") || IGNORED_MARKDOWN.has(base)) continue;
      const stem = base.replace(/\.md$/i, "");
      const raw = strFromU8(b);
      const parsed = parseSkillFrontmatter(raw, stem);
      if (!parsed) continue;
      this.createOrUpdateSkill({ name: parsed.name, description: parsed.description, instructions: parsed.body });
      installed++;
    }
    return installed;
  }

  installFromDirectory(sourceDir: string): number {
    if (!sourceDir || !fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
      throw new Error(`Directory not found: ${sourceDir}`);
    }
    const skillDirs: string[] = [];
    const walk = (dir: string, depth: number) => {
      if (depth > 5) return;
      const directSkill = path.join(dir, "SKILL.md");
      if (fs.existsSync(directSkill) && fs.statSync(directSkill).isFile()) {
        skillDirs.push(dir);
        return;
      }
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (!e.isDirectory() || e.name.startsWith(".") || IGNORED_SEGMENTS.has(e.name)) continue;
        walk(path.join(dir, e.name), depth + 1);
      }
    };
    walk(sourceDir, 0);

    let installed = 0;
    if (skillDirs.length > 0) {
      for (const dir of skillDirs) {
        const skillMdPath = path.join(dir, "SKILL.md");
        const parsed = parseSkillFrontmatter(fs.readFileSync(skillMdPath, "utf8"), path.basename(dir));
        if (!parsed) continue;
        const targetDir = path.join(this.skillsDir, parsed.name);
        if (path.resolve(dir) !== path.resolve(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
          this.copySkillTree(dir, targetDir);
        }
        this.disabled.delete(parsed.name);
        installed++;
      }
      this.saveDisabled();
      return installed;
    }

    // Fallback: standalone .md files directly inside folder
    for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (!lower.endsWith(".md") || IGNORED_MARKDOWN.has(lower)) continue;
      const raw = fs.readFileSync(path.join(sourceDir, entry.name), "utf8");
      const parsed = parseSkillFrontmatter(raw, entry.name.replace(/\.md$/i, ""));
      if (!parsed) continue;
      this.createOrUpdateSkill({ name: parsed.name, description: parsed.description, instructions: parsed.body });
      installed++;
    }
    return installed;
  }

  private copySkillTree(srcDir: string, dstDir: string): void {
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || IGNORED_SEGMENTS.has(entry.name)) continue;
      const src = path.join(srcDir, entry.name);
      const dst = path.join(dstDir, entry.name);
      if (entry.isDirectory()) {
        fs.mkdirSync(dst, { recursive: true });
        this.copySkillTree(src, dst);
      } else if (entry.isFile()) {
        const st = fs.statSync(src);
        if (st.size <= MAX_FILE_BYTES) {
          fs.copyFileSync(src, dst);
        }
      }
    }
  }

  async installFromGithubUrl(rawUrl: string): Promise<number> {
    const trimmed = rawUrl.trim();
    if (/^https?:\/\/.+\.zip(\?.*)?$/i.test(trimmed)) {
      const res = await this.http.fetchWithTimeout(trimmed, { timeoutMs: 30_000 });
      if (!res.ok) throw new Error(`Could not download archive (HTTP ${res.status})`);
      const count = this.installFromZipBytes(new Uint8Array(await res.arrayBuffer()), false);
      if (count === 0) throw new Error("No SKILL.md or skill markdown files found in archive");
      return count;
    }

    // Support both full https://github.com/owner/repo(/tree/branch/subpath) and shorthand owner/repo
    const treeMatch = trimmed.match(/github\.com\/([^/\s]+)\/([^/\s#?]+)\/tree\/([^/\s#?]+)(?:\/([^\s#?]+))?/i);
    const repoMatch = trimmed.match(/(?:github\.com\/|^)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\.git)?\/?$/i);
    const owner = treeMatch?.[1] ?? repoMatch?.[1];
    const repo = (treeMatch?.[2] ?? repoMatch?.[2] ?? "").replace(/\.git$/i, "");
    const explicitBranch = treeMatch?.[3] ?? null;
    const subPath = treeMatch?.[4]?.replace(/^\/+|\/+$/g, "") ?? "";

    if (!owner || !repo) {
      throw new Error("Укажите GitHub URL (https://github.com/owner/repo), owner/repo или прямую ссылку на .zip");
    }

    const branches = explicitBranch ? [explicitBranch] : ["main", "master"];
    let res: Response | null = null;
    for (const br of branches) {
      const attempt = await this.http.fetchWithTimeout(`https://codeload.github.com/${owner}/${repo}/zip/refs/heads/${br}`, { timeoutMs: 30_000 });
      if (attempt.ok) {
        res = attempt;
        break;
      }
      res = attempt;
    }
    if (!res || !res.ok) throw new Error(`Не удалось скачать GitHub-архив (HTTP ${res?.status ?? "network"})`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const count = this.installFromZipBytes(bytes, true, subPath || undefined);
    if (count === 0) throw new Error("В репозитории не найдено файлов SKILL.md");
    return count;
  }

  private listRelativeFiles(root: string, dir: string): string[] {
    const out: string[] = [];
    for (const item of fs.readdirSync(dir)) {
      const full = path.join(dir, item);
      if (fs.statSync(full).isDirectory()) out.push(...this.listRelativeFiles(root, full));
      else out.push(path.relative(root, full).replace(/\\/g, "/"));
    }
    return out;
  }
}
