import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { HarnessMode } from "../../shared/types/entities";
import type { ToolOutcome, ToolSpec } from "../../shared/types/harness";
import type { AppSettings, ToolPermission } from "../../shared/types/settings";
import type { McpManager } from "../mcp/mcpManager";
import { redactSecrets } from "../../shared/domain/secretRedactor";

export interface ToolExecContext {
  chatId: string;
  toolCallId: string;
  workspaceRoot: string;
  harnessMode: HarnessMode;
  settings: AppSettings;
  signal?: AbortSignal;
  emitArtifact?: (artifact: NonNullable<ToolOutcome["artifact"]>) => void;
}

export interface AgentTool {
  spec: ToolSpec;
  defaultPermission: ToolPermission;
  endsTurn?: boolean;
  readOnly?: boolean;
  timeoutMs?: number;
  execute(args: Record<string, unknown>, ctx: ToolExecContext): Promise<ToolOutcome>;
}

const SENSITIVE_TOOLS = new Set([
  "run_command",
  "run_in_pty",
  "run_python",
  "write_file",
  "edit_file",
  "hash_patch_file",
  "multi_edit_files",
  "http_request",
  "create_skill",
  "capture_screen",
  "spawn_subagent",
  "spawn_parallel_subagents",
  "generate_image",
  "edit_image",
  "generate_video",
  "pkg_install",
  "bg_shell",
  "workspace_checkpoint",
  "git_tool",
]);

const OVERFLOW_CHAR_LIMIT = 24_000;

export function classifyToolRisk(toolName: string): "low" | "sensitive" | "mcp" {
  if (toolName.startsWith("mcp_")) return "mcp";
  if (SENSITIVE_TOOLS.has(toolName)) return "sensitive";
  return "low";
}

export function resolveSafePath(workspaceRoot: string, rawPath: string | undefined, allowOutside: boolean): string {
  const base = path.resolve(workspaceRoot);
  if (!rawPath || !rawPath.trim()) return base;
  const resolved = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(base, rawPath);
  if (!allowOutside) {
    const rel = path.relative(base, resolved);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new Error(`Path "${rawPath}" escapes the bound project folder "${base}". Switch File Scope to ALL_FILES in Settings → Tools to allow outside access.`);
    }
  }
  return resolved;
}

export class ToolRegistry {
  private readonly builtIn = new Map<string, AgentTool>();
  private readonly sessionApproved = new Map<string, Set<string>>();

  constructor(
    tools: AgentTool[],
    private readonly mcp: McpManager,
    private readonly overflowDir: string,
  ) {
    fs.mkdirSync(overflowDir, { recursive: true });
    for (const t of tools) {
      if (this.builtIn.has(t.spec.name)) throw new Error(`Duplicate tool name: ${t.spec.name}`);
      this.builtIn.set(t.spec.name, t);
    }
  }

  allowForSession(chatId: string, toolName: string): void {
    let set = this.sessionApproved.get(chatId);
    if (!set) {
      set = new Set();
      this.sessionApproved.set(chatId, set);
    }
    set.add(toolName);
  }

  isSessionApproved(chatId: string, toolName: string): boolean {
    return this.sessionApproved.get(chatId)?.has(toolName) ?? false;
  }

  permissionOf(toolName: string, settings: AppSettings, agentOverrides: Record<string, ToolPermission>): ToolPermission {
    if (agentOverrides[toolName]) return agentOverrides[toolName];
    if (settings.tools.permissions[toolName]) return settings.tools.permissions[toolName];
    const tool = this.builtIn.get(toolName);
    if (tool) return tool.defaultPermission;
    if (this.mcp.hasTool(toolName)) return "ASK";
    return "OFF";
  }

  listAvailableSpecs(settings: AppSettings, agentOverrides: Record<string, ToolPermission>, harnessMode: HarnessMode): ToolSpec[] {
    const specs: ToolSpec[] = [];
    for (const tool of this.builtIn.values()) {
      if (harnessMode === "plan" && !tool.readOnly) continue;
      if (this.permissionOf(tool.spec.name, settings, agentOverrides) !== "OFF") {
        specs.push(tool.spec);
      }
    }
    for (const mcpSpec of this.mcp.listToolSpecs()) {
      if (this.permissionOf(mcpSpec.name, settings, agentOverrides) !== "OFF") {
        specs.push(mcpSpec);
      }
    }
    return specs;
  }

  endsTurn(toolName: string): boolean {
    return this.builtIn.get(toolName)?.endsTurn === true;
  }

  listConnectedMcpSummary(): Array<{ serverName: string; tools: string[] }> {
    return this.mcp.listConnectedSummary();
  }

  async run(
    toolName: string,
    rawArgs: string,
    ctx: ToolExecContext,
    agentOverrides: Record<string, ToolPermission>,
  ): Promise<ToolOutcome> {
    if (this.permissionOf(toolName, ctx.settings, agentOverrides) === "OFF") {
      return { output: `Tool "${toolName}" is disabled or does not exist.`, isError: true };
    }
    let args: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawArgs || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { output: "Tool arguments must be a JSON object.", isError: true };
      }
      args = parsed as Record<string, unknown>;
    } catch (err) {
      return { output: `Invalid JSON arguments: ${err instanceof Error ? err.message : String(err)}`, isError: true };
    }

    const builtIn = this.builtIn.get(toolName);
    let outcome: ToolOutcome;
    try {
      if (builtIn) {
        if (ctx.harnessMode === "plan" && !builtIn.readOnly) {
          return { output: `Tool "${toolName}" is blocked in Plan Mode (read-only). Switch to Build/Harness mode to modify files or execute commands.`, isError: true };
        }
        outcome = await builtIn.execute(args, ctx);
      } else if (this.mcp.hasTool(toolName)) {
        outcome = await this.mcp.callTool(toolName, args);
      } else {
        return { output: `Unknown tool "${toolName}".`, isError: true };
      }
    } catch (err) {
      return { output: `Tool "${toolName}" failed: ${err instanceof Error ? err.message : String(err)}`, isError: true };
    }

    if (ctx.settings.chat.redactSecrets !== false && outcome.output) {
      outcome = { ...outcome, output: redactSecrets(outcome.output) };
    }

    return this.boundOverflow(toolName, outcome);
  }

  private boundOverflow(toolName: string, outcome: ToolOutcome): ToolOutcome {
    if (outcome.output.length <= OVERFLOW_CHAR_LIMIT) return outcome;
    const id = `${toolName}_${crypto.randomUUID().slice(0, 8)}.txt`;
    const file = path.join(this.overflowDir, id);
    fs.writeFileSync(file, outcome.output, "utf8");
    const preview = outcome.output.slice(0, OVERFLOW_CHAR_LIMIT);
    return {
      ...outcome,
      output: `${preview}\n\n…[output truncated: ${outcome.output.length} chars total; full output saved to ${file} — use read_file with offset/limit to inspect]`,
    };
  }
}
