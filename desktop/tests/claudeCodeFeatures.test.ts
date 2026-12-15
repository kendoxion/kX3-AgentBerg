import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { THEME_PRESETS, THEME_PRESET_LIST, resolvePalette } from "../shared/domain/themes";
import { PERMISSION_MODES, STARTER_HOOK_TEMPLATES, type HookRule } from "../shared/types/claudeCode";
import { HookEngine } from "../electron/harness/hookEngine";
import { SchedulerService } from "../electron/harness/schedulerService";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-cc-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup lock
    }
  }
});

describe("Claude Code Desktop theme & permission contracts", () => {
  it("exposes T3_OBSIDIAN & CLAUDE_CODE theme presets with warm charcoal dark and warm light palettes", () => {
    expect(THEME_PRESET_LIST[0].id).toBe("T3_OBSIDIAN");
    expect(THEME_PRESET_LIST.length).toBe(10);
    const dark = resolvePalette("CLAUDE_CODE", true);
    const light = resolvePalette("CLAUDE_CODE", false);
    expect(dark.primary).toBe("#D97757");
    expect(dark.bg).toBe("#161614");
    expect(light.canvas).toBe("#FAF9F5");
    expect(THEME_PRESETS.INVOKER_OBSIDIAN).toBeDefined();
  });

  it("defines all 5 Claude Code permission modes and starter hook templates", () => {
    expect(PERMISSION_MODES.map((m) => m.id)).toEqual([
      "default",
      "acceptEdits",
      "plan",
      "auto",
      "bypassPermissions",
    ]);
    expect(PERMISSION_MODES.find((m) => m.id === "bypassPermissions")?.danger).toBe(true);
    expect(STARTER_HOOK_TEMPLATES.length).toBeGreaterThanOrEqual(3);
  });
});

describe("HookEngine (Claude Code lifecycle hooks)", () => {
  it("blocks PreToolUse when command hook exits with code 2 and forwards stderr reason", async () => {
    const dir = makeTempDir();
    const engine = new HookEngine();
    const rule: HookRule = {
      id: "h1",
      name: "Block destructive command",
      event: "PreToolUse",
      matcher: "run_command",
      kind: "command",
      commandOrUrl: "node -e \"console.error('Blocked dangerous op'); process.exit(2)\"",
      enabled: true,
      timeoutSeconds: 8,
    };

    const res = await engine.runEvent([rule], {
      event: "PreToolUse",
      chatId: "chat_1",
      workspaceRoot: dir,
      toolName: "run_command",
      arguments: { command: "rm -rf /" },
    });

    expect(res.blocked).toBe(true);
    expect(res.reason).toContain("Blocked dangerous op");
    expect(engine.getRecentLogs()[0]?.blocked).toBe(true);
    expect(engine.getRecentLogs()[0]?.exitCode).toBe(2);
  });

  it("runs matching PostToolUse hook and skips non-matching matchers", async () => {
    const dir = makeTempDir();
    const engine = new HookEngine();
    const rules: HookRule[] = [
      {
        id: "h_match",
        name: "Echo tool",
        event: "PostToolUse",
        matcher: "write_file",
        kind: "command",
        commandOrUrl: "node -e \"const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log('saw:' + d.toolName)\"",
        enabled: true,
        timeoutSeconds: 8,
      },
      {
        id: "h_skip",
        name: "Only git",
        event: "PostToolUse",
        matcher: "git_diff",
        kind: "command",
        commandOrUrl: "node -e \"console.log('should-not-run')\"",
        enabled: true,
        timeoutSeconds: 8,
      },
    ];

    const res = await engine.runEvent(rules, {
      event: "PostToolUse",
      chatId: "chat_2",
      workspaceRoot: dir,
      toolName: "write_file",
      output: "ok",
    });

    expect(res.blocked).toBe(false);
    expect(res.logs.length).toBe(1);
    expect(res.logs[0].output).toContain("saw:write_file");
  });

  it("blocks destructive rm -rf using the built-in STARTER_HOOK_TEMPLATES[0] rule on Windows", async () => {
    const dir = makeTempDir();
    const engine = new HookEngine();
    const starter: HookRule = { ...STARTER_HOOK_TEMPLATES[0], id: "starter_0", enabled: true };
    const res = await engine.runEvent([starter], {
      event: "PreToolUse",
      chatId: "chat_3",
      workspaceRoot: dir,
      toolName: "run_command",
      arguments: { command: "rm -rf /important" },
    });
    expect(res.blocked).toBe(true);
    expect(res.reason).toContain("Blocked destructive shell command");
  });
});

describe("SchedulerService (Claude Code scheduled tasks)", () => {
  it("creates, runs, toggles, persists, and deletes recurring tasks", async () => {
    const dir = makeTempDir();
    const filePath = path.join(dir, "scheduled-tasks.json");
    const triggered: string[] = [];

    const svc = new SchedulerService(filePath, async (task) => {
      triggered.push(task.id);
      return { chatId: `chat_for_${task.id}` };
    });

    const created = svc.create({
      name: "Nightly audit",
      prompt: "Check tests and git diff",
      cadence: "1h",
      permissionMode: "plan",
    });
    expect(created.intervalMinutes).toBe(60);
    expect(created.permissionMode).toBe("plan");
    expect(svc.list().length).toBe(1);

    const ran = await svc.runNow(created.id);
    expect(ran?.lastStatus).toBe("ok");
    expect(ran?.lastChatId).toBe(`chat_for_${created.id}`);
    expect(triggered).toEqual([created.id]);

    svc.setEnabled(created.id, false);
    expect(svc.list()[0].enabled).toBe(false);

    // Reload from disk to verify persistence
    const reloaded = new SchedulerService(filePath, async () => ({ chatId: "x" }));
    expect(reloaded.list().length).toBe(1);
    expect(reloaded.list()[0].name).toBe("Nightly audit");
    expect(reloaded.list()[0].enabled).toBe(false);

    reloaded.remove(created.id);
    expect(reloaded.list().length).toBe(0);
  });
});
