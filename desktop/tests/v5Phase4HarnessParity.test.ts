import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildScopedRulePattern,
  evaluatePermissionRules,
  type PermissionRule,
} from "../shared/domain/permissionRules";
import {
  clearWorkspacePermissionRulesCache,
  loadWorkspacePermissionRules,
} from "../electron/harness/permissionRuleLoader";
import { openKx3Database } from "../electron/db/database";
import { ChatStore } from "../electron/db/chatStore";
import { SettingsStore } from "../electron/db/settingsStore";
import { MemoryStore } from "../electron/db/memoryStore";
import { RevisionStore } from "../electron/db/revisionStore";
import { createSecretVault } from "../electron/security/secretVault";
import { HttpPool } from "../electron/llm/httpPool";
import { ModelCatalogService } from "../electron/llm/modelCatalog";
import { CompletionClient } from "../electron/llm/completionClient";
import { McpManager } from "../electron/mcp/mcpManager";
import { SkillManager } from "../electron/mcp/skillManager";
import { ToolRegistry } from "../electron/harness/toolRegistry";
import { ConversationRunner } from "../electron/harness/conversationRunner";
import { LocalRpcServer } from "../electron/rpc/localServer";
import { NativeCoreBridge } from "../electron/harness/nativeCoreBridge";
import { buildRpcAuthHeaders, loadTuiPrefs, saveTuiPrefs } from "../electron/cli/kx3Tui";

const tempDirs: string[] = [];

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-phase4-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  clearWorkspacePermissionRulesCache();
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("v5 Phase 4 — Declarative Permission Rules Engine", () => {
  it("enforces strict deny > allow > ask precedence across file and shell globs", () => {
    const rules: PermissionRule[] = [
      { id: "r1", action: "allow", pattern: "read_file(*)" },
      { id: "r2", action: "deny", pattern: "read_file(.env*)" },
      { id: "r3", action: "allow", pattern: "run_command(npm test*)" },
      { id: "r4", action: "ask", pattern: "run_command(rm *)" },
      { id: "r5", action: "allow", pattern: "write_file(src/**)" },
    ];

    // Deny overrides allow even for nested paths matching basename .env*
    const envCheck = evaluatePermissionRules(rules, "read_file", { path: "config/.env.production" });
    expect(envCheck?.action).toBe("deny");
    expect(envCheck?.matchedRule.id).toBe("r2");

    // Normal read allowed
    const readmeCheck = evaluatePermissionRules(rules, "read_file", { path: "README.md" });
    expect(readmeCheck?.action).toBe("allow");

    // Shell command glob
    expect(evaluatePermissionRules(rules, "run_command", { command: "npm test -- --run" })?.action).toBe("allow");
    expect(evaluatePermissionRules(rules, "run_command", { command: "rm -rf tmp" })?.action).toBe("ask");

    // Recursive directory glob relative to workspace root
    const ws = "E:\\proj\\app";
    expect(evaluatePermissionRules(rules, "write_file", { path: "E:\\proj\\app\\src\\ui\\App.tsx" }, ws)?.action).toBe("allow");
    expect(evaluatePermissionRules(rules, "write_file", { path: "E:\\proj\\app\\tests\\App.test.tsx" }, ws)).toBeNull();

    // Scoped rule suggestion
    expect(buildScopedRulePattern("run_command", JSON.stringify({ command: "npm test --watch" }))).toBe("run_command(npm test*)");
    expect(buildScopedRulePattern("write_file", JSON.stringify({ path: "src/components/App.tsx" }))).toBe("write_file(src/**)");
  });

  it("loads workspace .kx3/permissions.json in compact and array forms", () => {
    const dir = makeTmpDir();
    fs.mkdirSync(path.join(dir, ".kx3"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, ".kx3", "permissions.json"),
      JSON.stringify({
        deny: ["read_file(*.pem)"],
        allow: ["run_command(vitest*)"],
        rules: [{ id: "custom", action: "ask", pattern: "write_file(package.json)" }],
      }),
      "utf8",
    );

    const rules = loadWorkspacePermissionRules(dir);
    expect(rules.length).toBe(3);
    expect(evaluatePermissionRules(rules, "read_file", { path: "certs/server.pem" })?.action).toBe("deny");
    expect(evaluatePermissionRules(rules, "run_command", { command: "vitest run" })?.action).toBe("allow");
    expect(evaluatePermissionRules(rules, "write_file", { path: "package.json" })?.action).toBe("ask");
  });
});

describe("v5 Phase 4 — Session Fork, Rules RPC & Bounded Repo Map", () => {
  it("forks a session at a specific message without altering the original and serves rules + repo-map via RPC", async () => {
    const dir = makeTmpDir();
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "fork-demo" }), "utf8");
    fs.writeFileSync(path.join(dir, "main.ts"), "export function launchEngine() { return 1; }\n", "utf8");

    const db = openKx3Database(":memory:");
    const chatStore = new ChatStore(db.db);
    const incStore = new ChatStore(openKx3Database(":memory:").db);
    const vault = createSecretVault(null);
    const settingsStore = new SettingsStore(path.join(dir, "settings.json"), vault);
    const memories = new MemoryStore(db.db);
    const revisions = new RevisionStore(db.db, path.join(dir, "revs"));
    const http = new HttpPool();
    const catalog = new ModelCatalogService(http);
    const completions = new CompletionClient(http);
    const mcp = new McpManager();
    const skills = new SkillManager(path.join(dir, "skills"), http);
    const registry = new ToolRegistry([], mcp, path.join(dir, "overflow"));
    const runner = new ConversationRunner(
      chatStore,
      incStore,
      settingsStore,
      completions,
      registry,
      memories,
      skills,
      dir,
      {
        onStreamUpdate: () => undefined,
        onChatChanged: () => undefined,
        onApprovalRequest: () => undefined,
        onAskUser: () => undefined,
        onArtifact: () => undefined,
        onSubagentUpdate: () => undefined,
      },
    );
    const nativeCore = new NativeCoreBridge();
    const rpc = new LocalRpcServer({
      userDataDir: dir,
      port: 0,
      chats: chatStore,
      settings: settingsStore,
      runner,
      catalog,
      revisions,
      nativeCore,
    });

    const { port, token } = await rpc.start();
    const headers = buildRpcAuthHeaders(token);

    try {
      const orig = chatStore.createChat({ title: "Main Session" });
      const baseFields = {
        chatId: orig.id,
        reasoning: null,
        status: "COMPLETE" as const,
        errorText: null,
        modelId: "test-model",
        toolCallsJson: null,
        toolCallId: null,
        attachmentsJson: null,
        finishedAt: Date.now(),
        promptTokens: null,
        completionTokens: null,
        cachedTokens: null,
        contextNote: null,
        reasoningTraceJson: null,
        costUsd: null,
      };
      const m1 = chatStore.appendMessage({ ...baseFields, role: "USER", content: "Turn 1" });
      const m2 = chatStore.appendMessage({ ...baseFields, role: "ASSISTANT", content: "Reply 1" });
      chatStore.appendMessage({ ...baseFields, role: "USER", content: "Turn 2" });
      chatStore.appendMessage({ ...baseFields, role: "ASSISTANT", content: "Reply 2" });

      // Fork via RPC at m2
      const forkResp = await fetch(`http://127.0.0.1:${port}/v1/chats/${orig.id}/fork`, {
        method: "POST",
        headers,
        body: JSON.stringify({ messageId: m2.id }),
      });
      expect(forkResp.status).toBe(201);
      const forkJson = (await forkResp.json()) as { ok: boolean; chat: { id: string; title: string } };
      expect(forkJson.ok).toBe(true);
      expect(forkJson.chat.id).not.toBe(orig.id);
      expect(forkJson.chat.title).toContain("(fork)");

      // Original chat untouched (4 msgs); forked chat has exactly 2 msgs (m1..m2)
      expect(chatStore.getActiveBranch(orig.id).length).toBe(4);
      const forkedMsgs = chatStore.getActiveBranch(forkJson.chat.id);
      expect(forkedMsgs.map((x) => x.content)).toEqual(["Turn 1", "Reply 1"]);
      expect(forkedMsgs[0].id).not.toBe(m1.id);

      // Rules RPC roundtrip
      const addRule = await fetch(`http://127.0.0.1:${port}/v1/settings/rules`, {
        method: "POST",
        headers,
        body: JSON.stringify({ op: "add", action: "deny", pattern: "read_file(.env*)" }),
      });
      expect(addRule.status).toBe(201);
      const addedData = (await addRule.json()) as { ok: boolean; rule: { id: string }; rules: PermissionRule[] };
      expect(addedData.rules.some((r) => r.pattern === "read_file(.env*)")).toBe(true);

      // Repo-map RPC returns bounded output containing symbol
      const mapResp = await fetch(
        `http://127.0.0.1:${port}/v1/workspace/repo-map?cwd=${encodeURIComponent(dir)}&maxBytes=2048`,
        { headers },
      );
      expect(mapResp.status).toBe(200);
      const mapData = (await mapResp.json()) as { text: string; total_files: number };
      expect(mapData.total_files).toBeGreaterThanOrEqual(2);
      expect(mapData.text).toContain("launchEngine");
    } finally {
      await rpc.stop();
      nativeCore.dispose();
      db.close();
    }
  });
});

describe("v5 Phase 4 — Persistent CLI TUI preferences", () => {
  it("saves, loads, and safely clamps tui-prefs.json across restarts", () => {
    const dir = makeTmpDir();
    expect(loadTuiPrefs(dir)).toEqual({ themeIdx: 0, showSidebar: true, policyFilter: "all" });

    saveTuiPrefs(dir, { themeIdx: 2, showSidebar: false, policyFilter: "uncensored" });
    expect(loadTuiPrefs(dir)).toEqual({ themeIdx: 2, showSidebar: false, policyFilter: "uncensored" });

    // Corrupted / out-of-range values fall back safely
    fs.writeFileSync(
      path.join(dir, "tui-prefs.json"),
      JSON.stringify({ themeIdx: 999, showSidebar: "bad", policyFilter: "unknown" }),
      "utf8",
    );
    expect(loadTuiPrefs(dir)).toEqual({ themeIdx: 0, showSidebar: true, policyFilter: "all" });
  });
});
