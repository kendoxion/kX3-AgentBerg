import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { createTwoFilesPatch } from "diff";
import type { SkillManager } from "../mcp/skillManager";
import { createGitWorktree, listGitWorktrees, runGit } from "./gitManager";
import { NativeCoreBridge } from "./nativeCoreBridge";
import { type AgentTool, resolveSafePath } from "./toolRegistry";

const execFileAsync = promisify(execFile);

const IGNORED_DIRS = new Set([".git", "node_modules", "build", ".gradle", "__pycache__", ".venv", "dist", "dist-electron", "dist-renderer", "release", ".idea", "target"]);
const KEY_MANIFESTS = new Set(["build.gradle.kts", "settings.gradle.kts", "AndroidManifest.xml", "package.json", "tsconfig.json", "wrangler.jsonc", "pyproject.toml", "Cargo.toml", "go.mod", "Dockerfile", "README.md", "PROGRESS.md", "AGENTS.md", "SKILL.md"]);
const CODE_EXTS = new Set(["kt", "kts", "java", "py", "ts", "tsx", "js", "jsx", "go", "rs", "c", "cpp", "h", "cs", "md"]);
const SYMBOL_REGEX = /^(?:public|private|internal|protected|open|abstract|sealed|data|export|default|async|suspend|override|static|\s)*\b(class|object|interface|enum|fun|def|function|struct|trait)\s+([A-Za-z_][A-Za-z0-9_]*)/;

function extractSymbols(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim();
    if (!t || t.startsWith("//") || t.startsWith("#") || t.startsWith("*")) continue;
    const m = t.match(SYMBOL_REGEX);
    if (m && m[2] && !seen.has(`${m[1]} ${m[2]}`)) {
      seen.add(`${m[1]} ${m[2]}`);
      out.push(`${m[1]} ${m[2]}`);
      if (out.length >= 10) break;
    }
  }
  return out;
}

function isBinaryBuffer(buf: Buffer): boolean {
  const len = Math.min(buf.length, 1024);
  for (let i = 0; i < len; i++) if (buf[i] === 0) return true;
  return false;
}

export function createHarnessTools(
  skills: SkillManager,
  rgBinaryPath: string | null,
  nativeCore?: NativeCoreBridge,
): AgentTool[] {
  const indexProject: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "index_project",
      description: "Indexes a project folder into a compact structural map (languages, manifests, file tree, symbols) and caches .kx3-index.json.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Project folder path (defaults to workspace root)" },
          max_files: { type: "integer", description: "Max files to index (10..500, default 200)" },
          save_cache: { type: "boolean", description: "Save .kx3-index.json inside folder (default true)" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const root = resolveSafePath(ctx.workspaceRoot, args.path as string | undefined, allowAll);
      const maxFiles = Math.max(10, Math.min(500, Number(args.max_files ?? 200)));
      const saveCache = args.save_cache !== false && ctx.harnessMode !== "plan";

      const indexed: Array<{ path: string; lang: string; lines: number; symbols: string[] }> = [];
      const langCounts = new Map<string, number>();
      const manifests: string[] = [];
      let totalLines = 0;

      if (nativeCore) {
        // Non-blocking persistent Rust kx3-core --stdio accelerator (or async TS fallback)
        const nativeIdx = await nativeCore.indexWorkspace(root, maxFiles);
        const files = nativeIdx.files.filter((f) => path.posix.basename(f.rel_path) !== ".kx3-index.json").slice(0, maxFiles);
        for (const f of files) {
          const base = path.posix.basename(f.rel_path);
          const ext = path.posix.extname(base).slice(1).toLowerCase() || "other";
          langCounts.set(ext, (langCounts.get(ext) ?? 0) + 1);
          if (KEY_MANIFESTS.has(base)) manifests.push(f.rel_path);

          let lines = 0;
          let symbols: string[] = [];
          if (f.size > 0 && f.size <= 256 * 1024 && CODE_EXTS.has(ext)) {
            try {
              const buf = await fs.promises.readFile(f.path);
              if (!isBinaryBuffer(buf)) {
                const text = buf.toString("utf8");
                lines = text.split(/\r?\n/).length;
                totalLines += lines;
                const outline = await nativeCore.extractOutline(f.path);
                symbols = outline.symbols.slice(0, 10).map((s) => `${s.kind} ${s.name}`);
              }
            } catch {
              // skip unreadable file
            }
          }
          indexed.push({ path: f.rel_path, lang: ext, lines, symbols });
        }
      } else {
        const queue: string[] = [root];
        while (queue.length > 0 && indexed.length < maxFiles) {
          const dir = queue.shift()!;
          let entries: fs.Dirent[];
          try {
            entries = (await fs.promises.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
          } catch {
            continue;
          }
          for (const e of entries) {
            const full = path.join(dir, e.name);
            if (e.isDirectory()) {
              if (!IGNORED_DIRS.has(e.name) && !e.name.startsWith(".")) queue.push(full);
            } else if (e.isFile()) {
              if (indexed.length >= maxFiles) break;
              if (e.name === ".kx3-index.json") continue;
              const rel = path.relative(root, full).replace(/\\/g, "/");
              const ext = path.extname(e.name).slice(1).toLowerCase() || "other";
              langCounts.set(ext, (langCounts.get(ext) ?? 0) + 1);
              if (KEY_MANIFESTS.has(e.name)) manifests.push(rel);

              let lines = 0;
              let symbols: string[] = [];
              try {
                const st = await fs.promises.stat(full);
                if (st.size > 0 && st.size <= 256 * 1024 && CODE_EXTS.has(ext)) {
                  const buf = await fs.promises.readFile(full);
                  if (!isBinaryBuffer(buf)) {
                    const text = buf.toString("utf8");
                    lines = text.split(/\r?\n/).length;
                    totalLines += lines;
                    symbols = extractSymbols(text);
                  }
                }
              } catch {
                // skip unreadable
              }
              indexed.push({ path: rel, lang: ext, lines, symbols });
            }
          }
        }
      }

      if (saveCache) {
        try {
          await fs.promises.writeFile(
            path.join(root, ".kx3-index.json"),
            JSON.stringify({ root, fileCount: indexed.length, totalLines, manifests, files: indexed }, null, 2),
            "utf8",
          );
        } catch {
          // ignore cache write failure
        }
      }

      const topLangs = Array.from(langCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([k, v]) => `${k}(${v})`)
        .join(", ");

      const lines = [
        `Project Index: ${root}`,
        `Files indexed: ${indexed.length} · Code LOC: ${totalLines}`,
        topLangs ? `Languages: ${topLangs}` : "",
        manifests.length ? `Key manifests: ${manifests.slice(0, 15).join(", ")}` : "",
        "",
        "Structure & Symbols:",
        ...indexed.slice(0, 80).map((f) => `- ${f.path}${f.lines ? ` (${f.lines}L)` : ""}${f.symbols.length ? ` → ${f.symbols.slice(0, 6).join(", ")}` : ""}`),
      ].filter(Boolean);

      return { output: lines.join("\n") };
    },
  };

  const grepFiles: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "grep_files",
      description: "Fast ripgrep-powered text/regex search across project files returning path:line:snippet.",
      parameters: {
        type: "object",
        required: ["pattern"],
        properties: {
          pattern: { type: "string", description: "Text or regex pattern to search" },
          path: { type: "string", description: "Directory or file path (defaults to workspace root)" },
          regex: { type: "boolean", description: "Treat pattern as regex (default false)" },
          ignore_case: { type: "boolean", description: "Case-insensitive search (default true)" },
          extension: { type: "string", description: "Optional extension filter without dot, e.g. 'ts', 'kt'" },
          max_results: { type: "integer", description: "Max matching lines (1..200, default 60)" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const target = resolveSafePath(ctx.workspaceRoot, args.path as string | undefined, allowAll);
      const pattern = String(args.pattern ?? "");
      const useRegex = Boolean(args.regex);
      const ignoreCase = args.ignore_case !== false;
      const ext = typeof args.extension === "string" ? args.extension.replace(/^\./, "").toLowerCase() : null;
      const maxResults = Math.max(1, Math.min(200, Number(args.max_results ?? 60)));

      if (rgBinaryPath && fs.existsSync(rgBinaryPath)) {
        const rgArgs = ["--line-number", "--no-heading", "--color=never", "--max-count", String(maxResults)];
        if (ignoreCase) rgArgs.push("-i");
        if (!useRegex) rgArgs.push("-F");
        if (ext) rgArgs.push("-g", `*.${ext}`);
        rgArgs.push("-g", "!node_modules/**", "-g", "!.git/**", "-g", "!build/**", "-g", "!dist*/**");
        rgArgs.push("--", pattern, target);

        try {
          const { stdout } = await execFileAsync(rgBinaryPath, rgArgs, { timeout: 15_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
          const lines = stdout
            .split(/\r?\n/)
            .filter(Boolean)
            .slice(0, maxResults)
            .map((l) => l.replace(target + path.sep, "").replace(/\\/g, "/"));
          return { output: lines.length ? `Found ${lines.length} match(es):\n${lines.join("\n")}` : `No matches for "${pattern}".` };
        } catch (err) {
          const e = err as { code?: number; stdout?: string };
          if (e.code === 1) return { output: `No matches for "${pattern}" in ${target}.` };
        }
      }

      // Pure Node recursive fallback (cross-platform Windows-safe)
      const rx = useRegex ? new RegExp(pattern, ignoreCase ? "i" : "") : null;
      const needle = ignoreCase ? pattern.toLowerCase() : pattern;
      const matches: string[] = [];
      const queue = [target];
      while (queue.length > 0 && matches.length < maxResults) {
        const cur = queue.shift()!;
        const st = fs.statSync(cur);
        const files = st.isFile() ? [cur] : fs.readdirSync(cur, { withFileTypes: true }).flatMap((d) => {
          const full = path.join(cur, d.name);
          if (d.isDirectory()) {
            if (!IGNORED_DIRS.has(d.name) && !d.name.startsWith(".")) queue.push(full);
            return [];
          }
          return [full];
        });
        for (const f of files) {
          if (matches.length >= maxResults) break;
          if (ext && path.extname(f).slice(1).toLowerCase() !== ext) continue;
          const buf = fs.readFileSync(f);
          if (buf.length > 512 * 1024 || isBinaryBuffer(buf)) continue;
          const rel = path.relative(target, f).replace(/\\/g, "/") || path.basename(f);
          const lines = buf.toString("utf8").split(/\r?\n/);
          lines.forEach((line, idx) => {
            if (matches.length >= maxResults) return;
            const hit = rx ? rx.test(line) : (ignoreCase ? line.toLowerCase() : line).includes(needle);
            if (hit) matches.push(`${rel}:${idx + 1}: ${line.trim().slice(0, 180)}`);
          });
        }
      }
      return { output: matches.length ? `Found ${matches.length} match(es):\n${matches.join("\n")}` : `No matches for "${pattern}".` };
    },
  };

  const gitDiff: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "git_diff",
      description: "Inspects Git status/diff/log/worktrees (native Windows git, zero /bin/sh) or computes Myers smart_diff between files.",
      parameters: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["smart_diff", "status", "diff", "log", "worktrees", "create_worktree"] },
          path: { type: "string", description: "Project folder path (defaults to workspace root)" },
          file_a: { type: "string" },
          file_b: { type: "string" },
          compare_text: { type: "string" },
          staged: { type: "boolean" },
          limit: { type: "integer" },
          branch: { type: "string", description: "Branch name when mode='create_worktree'" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const mode = String(args.mode ?? (args.file_a ? "smart_diff" : "status")).toLowerCase();
      const root = resolveSafePath(ctx.workspaceRoot, args.path as string | undefined, allowAll);

      if (mode === "smart_diff") {
        const leftPath = resolveSafePath(ctx.workspaceRoot, String(args.file_a ?? ""), allowAll);
        const leftText = fs.readFileSync(leftPath, "utf8");
        const rightText = args.file_b
          ? fs.readFileSync(resolveSafePath(ctx.workspaceRoot, String(args.file_b), allowAll), "utf8")
          : String(args.compare_text ?? "");
        const patch = createTwoFilesPatch(path.basename(leftPath), args.file_b ? path.basename(String(args.file_b)) : "<proposed>", leftText, rightText);
        return { output: patch.slice(0, 16_000) };
      }

      if (mode === "worktrees") {
        const wts = await listGitWorktrees(root);
        return { output: wts.length ? wts.map((w) => `${w.isMain ? "[MAIN]" : "[WT]  "} ${w.branch} (${w.head}) → ${w.path}`).join("\n") : "No git worktrees found." };
      }

      if (mode === "create_worktree") {
        const res = await createGitWorktree(root, String(args.branch ?? `kx3-${Date.now().toString(36)}`));
        return res.ok ? { output: `Created worktree at ${res.path}` } : { output: res.error ?? "Failed", isError: true };
      }

      if (mode === "status") {
        const res = await runGit(root, ["status", "--short", "--branch"]);
        return { output: (res.stdout || res.stderr || "(clean)").trim(), isError: !res.ok };
      }
      if (mode === "diff") {
        const gitArgs = ["diff"];
        if (args.staged) gitArgs.push("--staged");
        if (args.file_a) gitArgs.push("--", String(args.file_a));
        const res = await runGit(root, gitArgs);
        return { output: (res.stdout || res.stderr || "(no diff)").trim().slice(0, 16_000), isError: !res.ok };
      }
      if (mode === "log") {
        const n = Math.max(1, Math.min(50, Number(args.limit ?? 15)));
        const res = await runGit(root, ["log", "-n", String(n), "--oneline", "--decorate"]);
        return { output: (res.stdout || res.stderr || "(no commits)").trim(), isError: !res.ok };
      }
      return { output: `Unknown mode '${mode}'`, isError: true };
    },
  };

  const autoDebug: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "auto_debug",
      description: "Parses stack traces / compiler errors (TS/JS/Python/Kotlin/Java/Rust), locates files, and returns numbered source excerpts.",
      parameters: {
        type: "object",
        required: ["error_log"],
        properties: {
          error_log: { type: "string" },
          path: { type: "string" },
          context_lines: { type: "integer" },
        },
      },
    },
    async execute(args, ctx) {
      const log = String(args.error_log ?? "");
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const baseDir = resolveSafePath(ctx.workspaceRoot, args.path as string | undefined, allowAll);
      const ctxLines = Math.max(2, Math.min(20, Number(args.context_lines ?? 6)));

      const frames: Array<{ rawPath: string; line: number }> = [];
      const seen = new Set<string>();
      const patterns = [
        /File "([^"]+\.py)", line (\d+)/,
        /file:\/\/\/([^\s:()]+\.(?:kt|kts|java|ts|tsx|js|jsx|py|go|rs)):(\d+)/,
        /([A-Za-z0-9_./\\-]+\.(?:ts|tsx|js|jsx|kt|java))\((\d+),\d+\)/,
        /([A-Za-z0-9_./\\:-]+\.(?:kt|kts|java|py|ts|tsx|js|jsx|go|rs|xml|json)):(\d+)/,
      ];
      for (const line of log.split(/\r?\n/)) {
        for (const p of patterns) {
          const m = line.match(p);
          if (m) {
            const key = `${m[1]}:${m[2]}`;
            if (!seen.has(key)) {
              seen.add(key);
              frames.push({ rawPath: m[1], line: Number.parseInt(m[2], 10) });
            }
            break;
          }
        }
      }

      const headline =
        log.split(/\r?\n/).find((l) => /Exception|Error:|error:|FAILURE:|Traceback|AssertionError|TS\d+/i.test(l))?.trim().slice(0, 240) ??
        log.split(/\r?\n/)[0]?.slice(0, 240) ??
        "(empty log)";

      const out = ["=== AUTO DEBUG DIAGNOSTIC ===", `Primary error: ${headline}`];
      if (frames.length === 0) {
        out.push("No explicit file:line frames found. Use grep_files to locate referenced symbols.");
        return { output: out.join("\n") };
      }

      for (const frame of frames.slice(0, 6)) {
        out.push(`\n--- ${frame.rawPath}:${frame.line} ---`);
        const direct = path.isAbsolute(frame.rawPath) ? frame.rawPath : path.resolve(baseDir, frame.rawPath);
        if (!fs.existsSync(direct) || !fs.statSync(direct).isFile()) {
          out.push(`(File not found directly at ${direct}; use grep_files)`);
          continue;
        }
        const fileLines = fs.readFileSync(direct, "utf8").split(/\r?\n/);
        const start = Math.max(1, frame.line - ctxLines);
        const end = Math.min(fileLines.length, frame.line + ctxLines);
        for (let n = start; n <= end; n++) {
          const ptr = n === frame.line ? ">>>" : "   ";
          out.push(`${ptr} ${String(n).padStart(4, " ")} | ${fileLines[n - 1]}`);
        }
      }
      return { output: out.join("\n") };
    },
  };

  const progressTracker: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true, // Allowed in Plan mode to write PROGRESS.md checklist
    spec: {
      name: "progress_tracker",
      description: "Manages persistent PROGRESS.md inside a project folder (actions: read, init, update_step, log).",
      parameters: {
        type: "object",
        required: ["action"],
        properties: {
          action: { type: "string", enum: ["read", "init", "update_step", "log"] },
          path: { type: "string" },
          goal: { type: "string" },
          steps: { type: "array", items: { type: "string" } },
          step_number: { type: "integer" },
          status: { type: "string", enum: ["done", "in_progress", "blocked", "pending"] },
          note: { type: "string" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const base = resolveSafePath(ctx.workspaceRoot, args.path as string | undefined, allowAll);
      const file = base.toLowerCase().endsWith("progress.md") ? base : path.join(base, "PROGRESS.md");
      const action = String(args.action ?? "").toLowerCase();
      const ts = new Date().toISOString().slice(0, 16).replace("T", " ");

      if (action === "read") {
        return { output: fs.existsSync(file) ? fs.readFileSync(file, "utf8").slice(0, 16_000) : `${file} does not exist yet.` };
      }
      if (action === "init") {
        const goal = String(args.goal ?? "").trim();
        const steps = Array.isArray(args.steps) ? (args.steps as string[]).filter(Boolean) : [];
        if (!goal || steps.length === 0) return { output: "init requires goal and non-empty steps[]", isError: true };
        const body = [
          "# PROGRESS",
          "",
          `**Goal:** ${goal}`,
          `**Updated:** ${ts}`,
          "",
          "## Steps",
          ...steps.map((s, i) => `${i + 1}. - ${i === 0 ? "[~]" : "[ ]"} ${s}`),
          "",
          "## Log",
          `- [${ts}] Initialized plan with ${steps.length} steps.`,
          "",
        ].join("\n");
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, body, "utf8");
        return { output: `Created ${file} with ${steps.length} steps.` };
      }
      if (action === "update_step") {
        if (!fs.existsSync(file)) return { output: `${file} does not exist yet.`, isError: true };
        const num = Number(args.step_number);
        const status = String(args.status ?? "pending").toLowerCase();
        const marker = status === "done" ? "[x]" : status === "in_progress" ? "[~]" : status === "blocked" ? "[!]" : "[ ]";
        const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
        const idx = lines.findIndex((l) => l.trimStart().startsWith(`${num}. - `));
        if (idx < 0) return { output: `Step #${num} not found`, isError: true };
        lines[idx] = lines[idx].replace(/\[[ x~!]\]/, marker);
        const updIdx = lines.findIndex((l) => l.startsWith("**Updated:**"));
        if (updIdx >= 0) lines[updIdx] = `**Updated:** ${ts}`;
        if (args.note) lines.push(`- [${ts}] Step #${num} → ${status}: ${String(args.note)}`);
        fs.writeFileSync(file, lines.join("\n").trimEnd() + "\n", "utf8");
        return { output: `Updated step #${num} to ${status} in ${file}.` };
      }
      if (action === "log") {
        const entry = `- [${ts}] ${String(args.note ?? "")}\n`;
        fs.mkdirSync(path.dirname(file), { recursive: true });
        if (!fs.existsSync(file)) fs.writeFileSync(file, `# PROGRESS\n\n**Updated:** ${ts}\n\n## Log\n${entry}`, "utf8");
        else fs.appendFileSync(file, entry, "utf8");
        return { output: `Logged entry to ${file}.` };
      }
      return { output: `Unknown action '${action}'`, isError: true };
    },
  };

  const todoWrite: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "todo_write",
      description: "Maintains a structured multi-step working checklist visible to the user.",
      parameters: {
        type: "object",
        required: ["todos"],
        properties: {
          todos: {
            type: "array",
            items: {
              type: "object",
              required: ["content", "status"],
              properties: {
                content: { type: "string" },
                status: { type: "string", enum: ["pending", "in_progress", "completed"] },
              },
            },
          },
        },
      },
    },
    async execute(args) {
      const items = Array.isArray(args.todos) ? (args.todos as Array<{ content: string; status: string }>) : [];
      const done = items.filter((i) => i.status === "completed").length;
      const lines = items.map((i) => `${i.status === "completed" ? "[x]" : i.status === "in_progress" ? "[~]" : "[ ]"} ${i.content}`);
      return { output: `Plan (${done}/${items.length} done):\n${lines.join("\n")}` };
    },
  };

  const useSkill: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "use_skill",
      description: "Loads the full SKILL.md workflow instructions and directory path for an installed skill. Call this whenever a task matches an installed skill.",
      parameters: { type: "object", required: ["name"], properties: { name: { type: "string", description: "Exact skill name from the installed skills list" } } },
    },
    async execute(args) {
      const requested = String(args.name ?? "").replace(/^\/+/, "").trim();
      let skill = skills.find(requested);
      if (!skill) {
        const all = skills.list().filter((s) => s.enabled);
        const q = requested.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        skill = all.find((s) => s.name === q || s.name.includes(q) || q.includes(s.name)) ?? null;
      }
      if (!skill) {
        const available = skills.list().filter((s) => s.enabled).slice(0, 25).map((s) => s.name).join(", ");
        return { output: `Skill "${requested}" not found. Available enabled skills: ${available}`, isError: true };
      }
      return {
        output: `# Active Skill: ${skill.name}\nSkill directory: ${skill.path}\nFiles: ${skill.files.join(", ")}\n\n${skill.body}`,
      };
    },
  };

  const createSkill: AgentTool = {
    defaultPermission: "ASK",
    readOnly: false,
    spec: {
      name: "create_skill",
      description: "Creator Mode: creates or updates a reusable SKILL.md skill and hot-installs it immediately.",
      parameters: {
        type: "object",
        required: ["name", "description", "instructions"],
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          instructions: { type: "string" },
          helper_filename: { type: "string" },
          helper_content: { type: "string" },
        },
      },
    },
    async execute(args) {
      const entry = skills.createOrUpdateSkill({
        name: String(args.name ?? ""),
        description: String(args.description ?? ""),
        instructions: String(args.instructions ?? ""),
        helperFilename: args.helper_filename as string | undefined,
        helperContent: args.helper_content as string | undefined,
      });
      return { output: `Installed skill '${entry.name}'. Invoke via /${entry.name} or use_skill(name="${entry.name}").` };
    },
  };

  const repoMap: AgentTool = {
    defaultPermission: "AUTO",
    readOnly: true,
    spec: {
      name: "repo_map",
      description:
        "Aider-style ultra-fast repository symbol map powered by Rust kx3-core (parallel rayon): returns ranked manifests and top-level classes/functions/types in one compact snapshot.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Workspace folder path (defaults to bound project root)" },
          max_bytes: { type: "integer", description: "Max output budget in bytes (512..16384, default 4096)" },
        },
      },
    },
    async execute(args, ctx) {
      const allowAll = ctx.settings.tools.access.fileScope === "ALL_FILES";
      const root = resolveSafePath(ctx.workspaceRoot, args.path as string | undefined, allowAll);
      const maxBytes = Math.max(512, Math.min(16_384, Number(args.max_bytes ?? 4_096)));
      if (nativeCore) {
        const res = await nativeCore.generateRepoMap(root, 4_000, maxBytes);
        return { output: `[repo_map · ${res.engine} · ${res.included_files}/${res.total_files} files]\n${res.text}` };
      }
      const tmpBridge = new NativeCoreBridge(null);
      const res = await tmpBridge.generateRepoMap(root, 2_000, maxBytes);
      return { output: `[repo_map · ${res.engine} · ${res.included_files}/${res.total_files} files]\n${res.text}` };
    },
  };

  return [indexProject, repoMap, grepFiles, gitDiff, autoDebug, progressTracker, todoWrite, useSkill, createSkill];
}
