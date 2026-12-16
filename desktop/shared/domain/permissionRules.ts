export type PermissionRuleAction = "allow" | "ask" | "deny";

export interface PermissionRule {
  id: string;
  action: PermissionRuleAction;
  /** Declarative matcher: e.g. "run_command(npm test*)", "read_file(.env*)", "write_file(src/**)", "run_command" */
  pattern: string;
  note?: string;
}

export interface ParsedPermissionRule {
  toolPattern: string;
  argPattern: string | null;
}

export interface PermissionRuleEvaluation {
  action: PermissionRuleAction;
  matchedRule: PermissionRule;
}

const FILE_TOOLS = new Set([
  "read_file",
  "write_file",
  "edit_file",
  "hash_patch_file",
  "multi_edit_files",
  "delete_file",
  "list_dir",
]);

const SHELL_TOOLS = new Set(["run_command", "exec_command", "run_in_pty", "run_python"]);

export function parsePermissionRulePattern(raw: string): ParsedPermissionRule {
  const trimmed = raw.trim();
  const open = trimmed.indexOf("(");
  if (open > 0 && trimmed.endsWith(")")) {
    const toolPattern = trimmed.slice(0, open).trim();
    const argPattern = trimmed.slice(open + 1, -1).trim();
    return { toolPattern: toolPattern || "*", argPattern: argPattern || null };
  }
  return { toolPattern: trimmed || "*", argPattern: null };
}

function escapeRegexChar(ch: string): string {
  return ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
}

/**
 * Glob matcher supporting `*`, `**`, and `?`.
 * For path-oriented matching, `*` stays inside a path segment unless `crossSlash` is true (commands/URLs).
 */
export function globMatch(pattern: string, value: string, crossSlash = false): boolean {
  const normPat = pattern.replace(/\\/g, "/");
  const normVal = value.replace(/\\/g, "/");
  let re = "^";
  for (let i = 0; i < normPat.length; i++) {
    const ch = normPat[i];
    if (ch === "*") {
      if (normPat[i + 1] === "*") {
        i++;
        if (normPat[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else {
          re += ".*";
        }
      } else {
        re += crossSlash ? ".*" : "[^/]*";
      }
    } else if (ch === "?") {
      re += crossSlash ? "." : "[^/]";
    } else {
      re += escapeRegexChar(ch);
    }
  }
  re += "$";
  try {
    return new RegExp(re, "i").test(normVal);
  } catch {
    return false;
  }
}

function normalizeRelativeTarget(rawPath: string, workspaceRoot?: string): string {
  const normTarget = rawPath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!workspaceRoot) return normTarget;
  const normRoot = workspaceRoot.replace(/\\/g, "/").replace(/\/+$/, "");
  if (normTarget.toLowerCase().startsWith(`${normRoot.toLowerCase()}/`)) {
    return normTarget.slice(normRoot.length + 1);
  }
  return normTarget;
}

export function extractToolTargets(
  toolName: string,
  args: Record<string, unknown>,
  workspaceRoot?: string,
): { targets: string[]; isPathTool: boolean } {
  if (FILE_TOOLS.has(toolName)) {
    const out: string[] = [];
    const direct =
      (typeof args.path === "string" && args.path) ||
      (typeof args.file === "string" && args.file) ||
      (typeof args.filePath === "string" && args.filePath) ||
      null;
    if (direct) out.push(normalizeRelativeTarget(direct, workspaceRoot));
    if (Array.isArray(args.edits)) {
      for (const item of args.edits) {
        if (item && typeof item === "object" && typeof (item as Record<string, unknown>).path === "string") {
          out.push(normalizeRelativeTarget(String((item as Record<string, unknown>).path), workspaceRoot));
        }
      }
    }
    return { targets: out, isPathTool: true };
  }

  if (SHELL_TOOLS.has(toolName)) {
    const cmd =
      (typeof args.command === "string" && args.command) ||
      (typeof args.cmd === "string" && args.cmd) ||
      (typeof args.code === "string" && args.code) ||
      "";
    return { targets: cmd ? [cmd.trim()] : [], isPathTool: false };
  }

  const generic =
    (typeof args.url === "string" && args.url) ||
    (typeof args.query === "string" && args.query) ||
    (typeof args.pattern === "string" && args.pattern) ||
    (typeof args.path === "string" && normalizeRelativeTarget(args.path, workspaceRoot)) ||
    "";
  return { targets: generic ? [generic.trim()] : [], isPathTool: false };
}

function ruleMatchesCall(
  rule: PermissionRule,
  toolName: string,
  args: Record<string, unknown>,
  workspaceRoot?: string,
): boolean {
  const { toolPattern, argPattern } = parsePermissionRulePattern(rule.pattern);
  if (!globMatch(toolPattern, toolName, true)) return false;
  if (!argPattern || argPattern === "*") return true;

  const { targets, isPathTool } = extractToolTargets(toolName, args, workspaceRoot);
  if (targets.length === 0) return false;

  const hasSlashInPattern = argPattern.replace(/\\/g, "/").includes("/");
  return targets.some((target) => {
    if (globMatch(argPattern, target, !isPathTool)) return true;
    // Allow shorthand filename rules like `read_file(.env*)` to match `config/.env.local`
    if (isPathTool && !hasSlashInPattern) {
      const base = target.split("/").pop() ?? target;
      if (globMatch(argPattern, base, false)) return true;
    }
    return false;
  });
}

/**
 * Evaluates declarative permission rules with strict precedence:
 *   deny > allow > ask
 * Returns null if no rule matches (caller falls back to coarse permissionMode).
 */
export function evaluatePermissionRules(
  rules: PermissionRule[],
  toolName: string,
  args: Record<string, unknown>,
  workspaceRoot?: string,
): PermissionRuleEvaluation | null {
  if (!rules || rules.length === 0) return null;

  for (const action of ["deny", "allow", "ask"] as const) {
    for (const rule of rules) {
      if (rule.action !== action) continue;
      if (ruleMatchesCall(rule, toolName, args, workspaceRoot)) {
        return { action, matchedRule: rule };
      }
    }
  }
  return null;
}

/** Build a sensible scoped rule string from an approved tool call (e.g. `run_command(npm test*)`). */
export function buildScopedRulePattern(
  toolName: string,
  rawArgs: string,
  workspaceRoot?: string,
): string {
  try {
    const parsed = JSON.parse(rawArgs || "{}") as Record<string, unknown>;
    const { targets, isPathTool } = extractToolTargets(toolName, parsed, workspaceRoot);
    if (targets.length === 0) return toolName;
    const first = targets[0];
    if (isPathTool) {
      const parts = first.split("/").filter(Boolean);
      if (parts.length >= 2) return `${toolName}(${parts[0]}/**)`;
      return `${toolName}(${first})`;
    }
    const tokens = first.split(/\s+/).filter(Boolean);
    if (tokens.length >= 2) return `${toolName}(${tokens[0]} ${tokens[1]}*)`;
    if (tokens.length === 1) return `${toolName}(${tokens[0]}*)`;
  } catch {
    // fall through
  }
  return toolName;
}
