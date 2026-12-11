import crypto from "node:crypto";
import { spawn } from "node:child_process";
import type { HookEventName, HookExecutionLog, HookRule } from "../../shared/types/claudeCode";
import { resilientFetch } from "../llm/httpPool";

export interface HookPayload {
  event: HookEventName;
  chatId: string;
  workspaceRoot: string;
  toolName?: string;
  arguments?: Record<string, unknown>;
  output?: string;
  prompt?: string;
}

export interface HookRunResult {
  blocked: boolean;
  reason?: string;
  logs: HookExecutionLog[];
}

function matchesHook(matcher: string, target: string): boolean {
  const m = matcher.trim();
  if (!m || m === "*") return true;
  try {
    return new RegExp(m, "i").test(target);
  } catch {
    return target.toLowerCase().includes(m.toLowerCase());
  }
}

/**
 * Claude Code Lifecycle Hooks Engine:
 * Runs configured shell command or HTTP hooks on SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, Stop.
 * Exit code 2 on PreToolUse / UserPromptSubmit blocks execution and feeds stderr back to the model!
 */
export class HookEngine {
  private readonly history: HookExecutionLog[] = [];

  getRecentLogs(): HookExecutionLog[] {
    return [...this.history];
  }

  private record(log: HookExecutionLog): void {
    this.history.unshift(log);
    if (this.history.length > 60) this.history.length = 60;
  }

  async runEvent(rules: HookRule[], payload: HookPayload): Promise<HookRunResult> {
    const target = payload.toolName || payload.event;
    const matching = rules.filter((r) => r.enabled && r.event === payload.event && matchesHook(r.matcher, target));
    const logs: HookExecutionLog[] = [];

    for (const rule of matching) {
      const log = rule.kind === "http" ? await this.runHttpHook(rule, payload) : await this.runCommandHook(rule, payload);
      this.record(log);
      logs.push(log);
      if (log.blocked && (payload.event === "PreToolUse" || payload.event === "UserPromptSubmit")) {
        return { blocked: true, reason: log.output || `Blocked by hook "${rule.name}"`, logs };
      }
    }

    return { blocked: false, logs };
  }

  private async runHttpHook(rule: HookRule, payload: HookPayload): Promise<HookExecutionLog> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(2, rule.timeoutSeconds || 10) * 1000);
    try {
      const res = await resilientFetch(rule.commandOrUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const text = await res.text().catch(() => "");
      let blocked = false;
      let reason = text.slice(0, 400);
      try {
        const j = JSON.parse(text) as { decision?: string; reason?: string };
        if (j.decision === "block" || j.decision === "deny") {
          blocked = true;
          reason = j.reason || reason;
        }
      } catch {
        // non-JSON body
      }
      return {
        id: crypto.randomUUID().slice(0, 8),
        hookId: rule.id,
        hookName: rule.name,
        event: payload.event,
        toolName: payload.toolName,
        blocked,
        exitCode: res.status,
        output: reason || `HTTP ${res.status}`,
        timestamp: Date.now(),
      };
    } catch (err) {
      return {
        id: crypto.randomUUID().slice(0, 8),
        hookId: rule.id,
        hookName: rule.name,
        event: payload.event,
        toolName: payload.toolName,
        blocked: false,
        exitCode: -1,
        output: err instanceof Error ? err.message : String(err),
        timestamp: Date.now(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private runCommandHook(rule: HookRule, payload: HookPayload): Promise<HookExecutionLog> {
    return new Promise((resolve) => {
      const child = spawn(rule.commandOrUrl, {
        shell: true,
        cwd: payload.workspaceRoot,
        windowsHide: true,
        env: { ...process.env, KX3_HOOK_EVENT: payload.event, KX3_HOOK_TOOL: payload.toolName ?? "" },
      });

      let stdout = "";
      let stderr = "";
      let done = false;
      const finish = (code: number | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        const blocked = code === 2;
        const out = [stderr.trim(), stdout.trim()].filter(Boolean).join("\n").slice(0, 600);
        resolve({
          id: crypto.randomUUID().slice(0, 8),
          hookId: rule.id,
          hookName: rule.name,
          event: payload.event,
          toolName: payload.toolName,
          blocked,
          exitCode: code,
          output: out || (blocked ? "Blocked (exit 2)" : "OK"),
          timestamp: Date.now(),
        });
      };

      const timer = setTimeout(() => {
        try { child.kill("SIGKILL"); } catch { /* ignore */ }
        finish(-1);
      }, Math.max(2, rule.timeoutSeconds || 10) * 1000);

      child.stdout?.on("data", (d: Buffer) => { if (stdout.length < 4000) stdout += d.toString("utf8"); });
      child.stderr?.on("data", (d: Buffer) => { if (stderr.length < 4000) stderr += d.toString("utf8"); });
      child.on("error", (err) => { stderr += err.message; finish(-1); });
      child.on("close", (code) => finish(code));
      try {
        child.stdin?.end(JSON.stringify(payload));
      } catch {
        // ignore broken pipe
      }
    });
  }
}
