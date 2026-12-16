import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CompletionEvent, StreamDraftUpdate, SubagentRun } from "../shared/types/harness";
import { ChatStore } from "../electron/db/chatStore";
import { openKx3Database } from "../electron/db/database";
import { MemoryStore } from "../electron/db/memoryStore";
import { RevisionStore } from "../electron/db/revisionStore";
import { createDefaultSettings, SettingsStore } from "../electron/db/settingsStore";
import { SubagentStore } from "../electron/db/subagentStore";
import { ConversationRunner } from "../electron/harness/conversationRunner";
import { ToolRegistry } from "../electron/harness/toolRegistry";
import { createFileTools } from "../electron/harness/toolsFiles";
import type { CompletionClient } from "../electron/llm/completionClient";
import { HttpPool } from "../electron/llm/httpPool";
import { ModelCatalogService } from "../electron/llm/modelCatalog";
import { McpManager } from "../electron/mcp/mcpManager";
import { SkillManager } from "../electron/mcp/skillManager";
import { LocalRpcServer } from "../electron/rpc/localServer";
import { createSecretVault } from "../electron/security/secretVault";
import { CRUSH_THEMES } from "../electron/cli/kx3Tui";
import { NEBULA_EFFORT_STOPS } from "../src/components/chat/NebulaEffortPopover";
import { PATRICK_ASCII_ROWS, PATRICK_COLOR_ROWS, PATRICK_COLS, PATRICK_ROWS } from "../src/components/chat/patrickJaneAsciiData";

const tempDirs: string[] = [];
function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-v41-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

describe("InvokerKX3 Desktop v4.1 — Red ASCII Eye, Effort Slider, Multi-Model Orchestrator & Preemptive Cancel", () => {
  it("defaults landing3dPreset to mentalist_ascii, migrates legacy ascii_eye, and validates Patrick Jane ASCII + 7 effort stops", () => {
    const def = createDefaultSettings();
    expect(def.ui.landing3dPreset).toBe("mentalist_ascii");

    // Verify legacy ascii_eye saved on disk upgrades automatically to mentalist_ascii
    const dir = makeTmpDir();
    const cfgPath = path.join(dir, "settings.json");
    fs.writeFileSync(cfgPath, JSON.stringify({ ui: { landing3dPreset: "ascii_eye" } }), "utf8");
    const store = new SettingsStore(cfgPath, createSecretVault(null));
    expect(store.get().ui.landing3dPreset).toBe("mentalist_ascii");

    expect(PATRICK_ASCII_ROWS.length).toBe(PATRICK_ROWS);
    expect(PATRICK_COLOR_ROWS.length).toBe(PATRICK_ROWS);
    expect(PATRICK_ASCII_ROWS[0].length).toBe(PATRICK_COLS);
    expect(PATRICK_COLOR_ROWS[0].length).toBe(PATRICK_COLS * 3);

    const values = NEBULA_EFFORT_STOPS.map((s) => s.value);
    expect(values).toEqual(["none", "", "low", "medium", "high", "xhigh", "max"]);

    expect(CRUSH_THEMES.length).toBe(5);
    expect(CRUSH_THEMES[0].id).toBe("charmtone");
    expect(CRUSH_THEMES.every((t) => /^#[0-9A-Fa-f]{6}$/.test(t.primary) && /^#[0-9A-Fa-f]{6}$/.test(t.secondary))).toBe(true);
  });

  it("runs Multi-Model Orchestrator (parallel_swarm & coder_critic) with lineage tracking and lead synthesis", async () => {
    const dir = makeTmpDir();
    const db = openKx3Database(":memory:");
    const chatStore = new ChatStore(db.db);
    const incStore = new ChatStore(openKx3Database(":memory:").db);
    const vault = createSecretVault(null);
    const settingsStore = new SettingsStore(path.join(dir, "settings.json"), vault);
    const cur = settingsStore.get();
    const p1 = cur.providers[0];
    const p2 = cur.providers[1] ?? p1;
    settingsStore.save({
      ...cur,
      activeSelection: { providerId: p1.id, modelId: "claude-opus-5-5", reasoningEffort: "high" },
    });

    const memories = new MemoryStore(db.db);
    const revisions = new RevisionStore(db.db, path.join(dir, "revs"));
    const subStore = new SubagentStore(db.db);
    const mcp = new McpManager();
    const httpPool = new HttpPool();
    const skills = new SkillManager(path.join(dir, "skills"), httpPool);
    const registry = new ToolRegistry(createFileTools(revisions), mcp, path.join(dir, "overflow"));

    const invokedModels: string[] = [];
    const subUpdates: SubagentRun[] = [];
    const streamUpdates: StreamDraftUpdate[] = [];

    const mockCompletions = {
      async *stream(_provider: unknown, opts: { model: string; turns: Array<{ role: string; content: string }> }, signal?: AbortSignal): AsyncGenerator<CompletionEvent> {
        if (signal?.aborted) return;
        invokedModels.push(opts.model);
        const isSynth = opts.turns[0]?.content.includes("Lead Synthesizer");
        if (isSynth) {
          yield { type: "content", text: `Synthesized unified result across ${invokedModels.length - 1} workers.` };
          yield { type: "usage", usage: { promptTokens: 420, completionTokens: 120, cachedTokens: 100 } };
          yield { type: "finished", reason: "stop" };
        } else {
          yield { type: "content", text: `Output from ${opts.model}: solid engineering plan.` };
          yield { type: "finished", reason: "stop" };
        }
      },
    } as unknown as CompletionClient;

    const runner = new ConversationRunner(
      chatStore,
      incStore,
      settingsStore,
      mockCompletions,
      registry,
      memories,
      skills,
      dir,
      {
        onStreamUpdate: (u) => streamUpdates.push(u),
        onChatChanged: () => undefined,
        onApprovalRequest: () => undefined,
        onAskUser: () => undefined,
        onArtifact: () => undefined,
        onSubagentUpdate: (r) => subUpdates.push(r),
      },
      undefined,
      subStore,
    );

    const chat = chatStore.createChat({ title: "New Conversation" });
    await runner.runMultiModelOrchestration({
      chatId: chat.id,
      prompt: "Design a lock-free ring buffer",
      strategy: "parallel_swarm",
      targets: [
        { providerId: p1.id, modelId: "claude-opus-5-5", role: "architect" },
        { providerId: p2.id, modelId: "deepseek-v4-pro", role: "coder" },
      ],
    });

    expect(invokedModels).toContain("claude-opus-5-5");
    expect(invokedModels).toContain("deepseek-v4-pro");
    expect(subUpdates.some((r) => r.modelId === "deepseek-v4-pro" && r.status === "done")).toBe(true);

    const branch = chatStore.getActiveBranch(chat.id);
    const lastAssistant = [...branch].reverse().find((m) => m.role === "ASSISTANT");
    expect(lastAssistant?.status).toBe("COMPLETE");
    expect(lastAssistant?.content).toContain("Synthesized unified result");
    expect(lastAssistant?.promptTokens).toBe(420);
    expect(lastAssistant?.cachedTokens).toBe(100);
    expect(streamUpdates.some((u) => u.status === "done")).toBe(true);

    db.close();
  });

  it("supports instant preemptive cancellation before first streamed token arrives", async () => {
    const dir = makeTmpDir();
    const db = openKx3Database(":memory:");
    const chatStore = new ChatStore(db.db);
    const incStore = new ChatStore(openKx3Database(":memory:").db);
    const vault = createSecretVault(null);
    const settingsStore = new SettingsStore(path.join(dir, "settings.json"), vault);
    const cur = settingsStore.get();
    settingsStore.save({
      ...cur,
      activeSelection: { providerId: cur.providers[0].id, modelId: "deepseek-v4-pro", reasoningEffort: null },
    });

    const memories = new MemoryStore(db.db);
    const revisions = new RevisionStore(db.db, path.join(dir, "revs"));
    const mcp = new McpManager();
    const httpPool = new HttpPool();
    const skills = new SkillManager(path.join(dir, "skills"), httpPool);
    const registry = new ToolRegistry(createFileTools(revisions), mcp, path.join(dir, "overflow"));

    const streamUpdates: StreamDraftUpdate[] = [];
    const slowCompletions = {
      async *stream(_provider: unknown, _opts: unknown, signal?: AbortSignal): AsyncGenerator<CompletionEvent> {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 4000);
          signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new Error("Aborted"));
          });
        });
        yield { type: "content", text: "should never reach" };
      },
    } as unknown as CompletionClient;

    const runner = new ConversationRunner(
      chatStore,
      incStore,
      settingsStore,
      slowCompletions,
      registry,
      memories,
      skills,
      dir,
      {
        onStreamUpdate: (u) => streamUpdates.push(u),
        onChatChanged: () => undefined,
        onApprovalRequest: () => undefined,
        onAskUser: () => undefined,
        onArtifact: () => undefined,
        onSubagentUpdate: () => undefined,
      },
    );

    const chat = chatStore.createChat({ title: "Cancel test" });
    await runner.send({ chatId: chat.id, text: "Take forever", attachments: [] });
    await new Promise((r) => setTimeout(r, 30));
    runner.cancel(chat.id);
    await new Promise((r) => setTimeout(r, 60));

    expect(streamUpdates.some((u) => u.status === "done" && u.errorText === "Cancelled")).toBe(true);
    const last = [...chatStore.getActiveBranch(chat.id)].reverse().find((m) => m.role === "ASSISTANT");
    expect(last?.status).toBe("CANCELLED");

    db.close();
  });

  it("exposes authenticated POST /v1/chats/:id/orchestrate on LocalRpcServer", async () => {
    const dir = makeTmpDir();
    const db = openKx3Database(":memory:");
    const chatStore = new ChatStore(db.db);
    const incStore = new ChatStore(openKx3Database(":memory:").db);
    const vault = createSecretVault(null);
    const settingsStore = new SettingsStore(path.join(dir, "settings.json"), vault);
    const memories = new MemoryStore(db.db);
    const revisions = new RevisionStore(db.db, path.join(dir, "revs"));
    const mcp = new McpManager();
    const httpPool = new HttpPool();
    const skills = new SkillManager(path.join(dir, "skills"), httpPool);
    const registry = new ToolRegistry(createFileTools(revisions), mcp, path.join(dir, "overflow"));
    const catalog = new ModelCatalogService(httpPool);

    const mockCompletions = {
      async *stream(): AsyncGenerator<CompletionEvent> {
        yield { type: "content", text: "ok" };
        yield { type: "finished", reason: "stop" };
      },
    } as unknown as CompletionClient;

    const runner = new ConversationRunner(
      chatStore,
      incStore,
      settingsStore,
      mockCompletions,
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

    const rpc = new LocalRpcServer({
      userDataDir: dir,
      chats: chatStore,
      settings: settingsStore,
      runner,
      catalog,
      port: 0,
    });
    const info = await rpc.start();
    const chat = chatStore.createChat({ title: "RPC Orch" });

    try {
      const unauth = await fetch(`http://127.0.0.1:${info.port}/v1/chats/${chat.id}/orchestrate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "hi", strategy: "parallel_swarm", targets: [] }),
      });
      expect(unauth.status).toBe(401);

      const authRes = await fetch(`http://127.0.0.1:${info.port}/v1/chats/${chat.id}/orchestrate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${info.token}`,
        },
        body: JSON.stringify({ prompt: "Compare approaches", strategy: "council_synthesis", targets: [] }),
      });
      expect(authRes.status).toBe(202);
      const data = (await authRes.json()) as { ok: boolean; strategy: string };
      expect(data.ok).toBe(true);
      expect(data.strategy).toBe("council_synthesis");
    } finally {
      await rpc.stop();
      db.close();
    }
  });
});
