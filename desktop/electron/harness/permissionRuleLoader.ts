import fs from "node:fs";
import path from "node:path";
import type { PermissionRule, PermissionRuleAction } from "../../shared/domain/permissionRules";

const cache = new Map<string, { rules: PermissionRule[]; at: number }>();

/**
 * Loads declarative permission rules from `<workspaceRoot>/.kx3/permissions.json` with a 5s TTL.
 * Supports both:
 *   1) `{ "rules": [{ "id": "...", "action": "deny", "pattern": "read_file(.env*)" }] }`
 *   2) Claude Code compact style `{ "allow": ["run_command(npm test*)"], "ask": [...], "deny": ["read_file(.env*)"] }`
 */
export function loadWorkspacePermissionRules(workspaceRoot: string): PermissionRule[] {
  if (!workspaceRoot) return [];
  const now = Date.now();
  const cached = cache.get(workspaceRoot);
  if (cached && now - cached.at < 5_000) return cached.rules;

  const file = path.join(workspaceRoot, ".kx3", "permissions.json");
  let rules: PermissionRule[] = [];
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
      if (Array.isArray(parsed.rules)) {
        for (let i = 0; i < parsed.rules.length; i++) {
          const r = parsed.rules[i] as Partial<PermissionRule> | null;
          if (
            r &&
            (r.action === "allow" || r.action === "ask" || r.action === "deny") &&
            typeof r.pattern === "string" &&
            r.pattern.trim()
          ) {
            rules.push({
              id: typeof r.id === "string" && r.id ? r.id : `ws_${i}`,
              action: r.action,
              pattern: r.pattern.trim(),
              note: typeof r.note === "string" ? r.note : undefined,
            });
          }
        }
      }
      for (const action of ["deny", "allow", "ask"] as PermissionRuleAction[]) {
        const list = parsed[action];
        if (!Array.isArray(list)) continue;
        for (let i = 0; i < list.length; i++) {
          if (typeof list[i] === "string" && list[i].trim()) {
            rules.push({
              id: `ws_${action}_${i}`,
              action,
              pattern: list[i].trim(),
            });
          }
        }
      }
    } catch {
      rules = [];
    }
  }
  cache.set(workspaceRoot, { rules, at: now });
  return rules;
}

export function clearWorkspacePermissionRulesCache(workspaceRoot?: string): void {
  if (workspaceRoot) cache.delete(workspaceRoot);
  else cache.clear();
}
