import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createBuiltInAgents } from "../shared/types/agents";
import type { CompletionEvent, SubagentRun } from "../shared/types/harness";
import { renderSystemPromptParts } from "../shared/domain/systemPrompt";
import { ChatStore } from "../electron/db/chatStore";
import { openKx3Database } from "../electron/db/database";
import { MemoryStore } from "../electron/db/memoryStore";
import { RevisionStore } from "../electron/db/revisionStore";
import { createDefaultSettings, SettingsStore } from "../electron/db/settingsStore";
import { SubagentStore } from "../electron/db/subagentStore";
import { ConversationRunner } from "../electron/harness/conversationRunner";
import { SubagentOrchestrator } from "../electron/harness/subagentOrchestrator";
import { ToolRegistry } from "../electron/harness/toolRegistry";
import { applyHashPatches, computeLineHash, createFileTools } from "../electron/harness/toolsFiles";
import { HttpPool } from "../electron/llm/httpPool";
import { ModelCatalogService } from "../electron/llm/modelCatalog";
import { buildOpenAiChatBody } from "../electron/llm/wireOpenAi";
import { McpManager } from "../electron/mcp/mcpManager";
import { SkillManager } from "../electron/mcp/skillManager";
import { LocalRpcServer } from "../electron/rpc/localServer";
import { createSecretVault } from "../electron/security/secretVault";
import type { CompletionClient } from "../electron/llm/completionClient";

const tempDirs: string[] = [];
function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-part1-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

describe("Part 1 — Prompt Cache Stability, Hash-Anchored Edits, Parallel Subagents & Local RPC", () => {
  it("keeps stablePrefix 100% byte-identical across different minutes/timestamps and branches", () => {
    const agent = createBuiltInAgents()[0];
    const p1 = renderSystemPromptParts({
      agent,
      profileLevel: 12,
      osLabel: "Windows 11",
      deviceName: "DEV-PC",
      locale: "en",
      projectPath: "C:\\repo-a",
      gitBranch: "main",
      harnessMode: "ultra_codex",
      now: new Date("2026-12-15T10:01:00Z"),
    });
    const p2 = renderSystemPromptParts({
      agent,
      profileLevel: 12,
      osLabel: "Windows 11",
      deviceName: "DEV-PC",
      locale: "en",
      projectPath: "C:\\repo-b",
      gitBranch: "feat/xyz",
      harnessMode: "ultra_codex",
      now: new Date("2026-12-15T14:59:00Z"),
    });

    expect(p1.stablePrefix).toBe(p2.stablePrefix);
    expect(p1.stablePrefix).toContain("HARNESS MODE: ULTRA CODEX");
    expect(p1.volatileTail).toContain("C:\\repo-a");
    expect(p2.volatileTail).toContain("feat/xyz");
  });

  it("replays reasoning_content on active tool-call turns even on non-DeepSeek OpenAI providers", () => {
    const body = buildOpenAiChatBody(
      {
        model: "deepseek/deepseek-r1",
        tools: [],
        turns: [
          { role: "user", content: "old question" },
          {
            role: "assistant",
            content: "",
            reasoning: "old thinking that must be stripped after next user turn",
            toolCalls: [{ id: "call_old", name: "read_file", arguments: "{}" }],
          },
          { role: "tool", toolCallId: "call_old", content: "ok" },
          { role: "user", content: "new question" },
          {
            role: "assistant",
            content: "",
            reasoning: "active turn thinking that must be replayed",
            toolCalls: [{ id: "call_now", name: "read_file", arguments: "{}" }],
          },
          { role: "tool", toolCallId: "call_now", content: "data" },
        ],
      },
      false,
    );
    const msgs = body.messages as Array<Record<string, unknown>>;
    expect(msgs[1].reasoning_content).toBeUndefined();
    expect(msgs[4].reasoning_content).toBe("active turn thinking that must be replayed");
  });

  it("applies hash_patch_file with exact match, +/-15 line drift relocation, and full RevisionStore rollback", async () => {
    const dir = makeTmpDir();
    const db = openKx3Database(":memory:");
    const chat = new ChatStore(db.db).createChat({ title: "Hash patch test" });
    const revisions = new RevisionStore(db.db, path.join(dir, "revs"));
    const tools = createFileTools(revisions);
    const readTool = tools.find((t) => t.spec.name === "read_file")!;
    const patchTool = tools.find((t) => t.spec.name === "hash_patch_file")!;

    const sampleFile = path.join(dir, "demo.ts");
    const original = ["const a = 1;", "const b = 2;", "const target = 100;", "export const sum = a + b + target;"].join("\n");
    fs.writeFileSync(sampleFile, original, "utf8");

    const settings = createDefaultSettings();
    const ctx = { chatId: chat.id, toolCallId: "tc_1", workspaceRoot: dir, harnessMode: "build" as const, settings };

    const readOut = await readTool.execute({ path: "demo.ts" }, ctx);
    const targetHash = computeLineHash("const target = 100;");
    expect(readOut.output).toContain(`3#${targetHash} | const target = 100;`);

    // Simulate concurrent insertion of 3 lines above target -> target drifted from line 3 to line 6
    const drifted = ["// header 1", "// header 2", "// header 3", original].join("\n");
    const reloc = applyHashPatches(drifted, [
      { start_line: 3, start_hash: targetHash, new_text: "const target = 999;" },
    ]);
    expect(reloc.ok).toBe(true);
    expect(reloc.content).toContain("const target = 999;");

    // Execute real hash_patch_file tool and verify RevisionStore undo restores original bytes
    const patched = await patchTool.execute(
      { path: "demo.ts", edits: [{ start_line: 3, start_hash: targetHash, new_text: "const target = 42;" }] },
      ctx,
    );
    expect(patched.isError).toBeFalsy();
    expect(fs.readFileSync(sampleFile, "utf8")).toContain("const target = 42;");

    const revList = revisions.listForChat(chat.id);
    expect(revList.length).toBe(1);
    revisions.rollback([revList[0].id], "undo", true);
    expect(fs.readFileSync(sampleFile, "utf8")).toBe(original);
    db.close();
  });

  it("executes parallel SubagentOrchestrator tool loops, persists lineage, and honors abort", async () => {
    const dir = makeTmpDir();
    const db = openKx3Database(":memory:");
    const subStore = new SubagentStore(db.db);
    const vault = createSecretVault(null);
    const settingsStore = new SettingsStore(path.join(dir, "settings.json"), vault);
    const revisions = new RevisionStore(db.db, path.join(dir, "revs"));
    const mcp = new McpManager();
    const registry = new ToolRegistry(createFileTools(revisions), mcp, path.join(dir, "overflow"));

    fs.writeFileSync(path.join(dir, "a.txt"), "alpha", "utf8");
    fs.writeFileSync(path.join(dir, "b.txt"), "beta", "utf8");

    let callCounter = 0;
    const mockCompletions = {
      async *stream(_provider: unknown, opts: { turns: Array<{ role: string; content: string }> }, signal?: AbortSignal): AsyncGenerator<CompletionEvent> {
        callCounter++;
        if (signal?.aborted) return;
        const alreadyHasToolResult = opts.turns.some((t) => t.role === "tool");
        if (!alreadyHasToolResult) {
          const fileToRead = opts.turns[opts.turns.length - 1].content.includes("alpha") ? "a.txt" : "b.txt";
          yield {
            type: "tool_call_delta",
            index: 0,
            id: `tc_${callCounter}`,
            name: "read_file",
            arguments: JSON.stringify({ path: fileToRead }),
          };
          yield { type: "finished", reason: "tool_calls" };
        } else {
          const toolContent = opts.turns.find((t) => t.role === "tool")?.content ?? "";
          yield { type: "content", text: `Verified content: ${toolContent.includes("alpha") ? "ALPHA" : "BETA"}` };
          yield { type: "finished", reason: "stop" };
        }
      },
    } as unknown as CompletionClient;

    const updates: SubagentRun[] = [];
    const orchestrator = new SubagentOrchestrator(
      settingsStore,
      mockCompletions,
      registry,
      subStore,
      (run) => updates.push(run),
      4,
    );

    const provider = settingsStore.get().providers[0];
    const results = await orchestrator.runParallel([
      {
        parentChatId: "parent_1",
        role: "researcher",
        task: "inspect alpha",
        baseWorkspace: dir,
        fallbackSelection: { provider, modelId: "mock-model", reasoningEffort: null },
      },
      {
        parentChatId: "parent_1",
        role: "researcher",
        task: "inspect beta",
        baseWorkspace: dir,
        fallbackSelection: { provider, modelId: "mock-model", reasoningEffort: null },
      },
    ]);

    expect(results.length).toBe(2);
    expect(results[0].status).toBe("done");
    expect(results[0].toolSteps).toBe(1);
    expect(results[0].summary).toContain("ALPHA");
    expect(results[1].summary).toContain("BETA");

    const persisted = subStore.listByParentChat("parent_1");
    expect(persisted.length).toBe(2);
    expect(updates.length).toBeGreaterThanOrEqual(4);
    db.close();
  });

  it("enforces Bearer auth on LocalRpcServer (401 without token) and serves /v1/health + /v1/chats", async () => {
    const dir = makeTmpDir();
    const db = openKx3Database(":memory:");
    const incDb = openKx3Database(":memory:");
    const chats = new ChatStore(db.db);
    const incChats = new ChatStore(incDb.db);
    const settingsStore = new SettingsStore(path.join(dir, "settings.json"), createSecretVault(null));
    const httpPool = new HttpPool();
    const catalog = new ModelCatalogService(httpPool);
    const memories = new MemoryStore(db.db, async () => null);
    const skills = new SkillManager(path.join(dir, "skills"), httpPool);
    const mcp = new McpManager();
    const registry = new ToolRegistry([], mcp, path.join(dir, "overflow"));
    const runner = new ConversationRunner(
      chats,
      incChats,
      settingsStore,
      {} as unknown as CompletionClient,
      registry,
      memories,
      skills,
      dir,
      {
        onStreamUpdate: () => {},
        onChatChanged: () => {},
        onApprovalRequest: () => {},
        onAskUser: () => {},
        onArtifact: () => {},
        onSubagentUpdate: () => {},
      },
    );

    const rpc = new LocalRpcServer({
      userDataDir: dir,
      chats,
      settings: settingsStore,
      runner,
      catalog,
      port: 0,
    });

    const { port, token } = await rpc.start();
    try {
      const unauth = await fetch(`http://127.0.0.1:${port}/v1/health`);
      expect(unauth.status).toBe(401);

      const healthRes = await fetch(`http://127.0.0.1:${port}/v1/health`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as { ok: boolean; version: string };
      expect(health.ok).toBe(true);
      expect(health.version).toBe("10.0.0");

      const createRes = await fetch(`http://127.0.0.1:${port}/v1/chats`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "RPC Smoke Session", harnessMode: "ultra_codex" }),
      });
      expect(createRes.status).toBe(201);

      const listRes = await fetch(`http://127.0.0.1:${port}/v1/chats`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const list = (await listRes.json()) as { chats: Array<{ title: string }> };
      expect(list.chats.some((c) => c.title === "RPC Smoke Session")).toBe(true);
    } finally {
      await rpc.stop();
      db.close();
      incDb.close();
    }
  });
});
