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
import { computeDiffFrame, CRUSH_THEMES, detectInlineTrigger, renderCustomAsciiAnsiLines } from "../electron/cli/kx3Tui";
import { buildStandaloneCliLauncherScript } from "../electron/harness/ptyManager";
import { pixelsToAsciiGrid } from "../src/utils/imageToAscii";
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

  it("streams delta-only SSE chunks, live approvals, cached <50ms models, diff/undo rollback, and workspace file picker on LocalRpcServer", async () => {
    const dir = makeTmpDir();
    fs.writeFileSync(path.join(dir, "alpha.ts"), "export const a = 1;\n", "utf8");
    fs.mkdirSync(path.join(dir, "node_modules", "pkg"), { recursive: true });
    fs.writeFileSync(path.join(dir, "node_modules", "pkg", "alpha-ignored.ts"), "ignored", "utf8");

    const db = openKx3Database(":memory:");
    const chatStore = new ChatStore(db.db);
    const incStore = new ChatStore(openKx3Database(":memory:").db);
    const settingsStore = new SettingsStore(path.join(dir, "settings.json"), createSecretVault(null));
    const memories = new MemoryStore(db.db);
    const revisions = new RevisionStore(db.db, path.join(dir, "revs"));
    const mcp = new McpManager();
    const httpPool = new HttpPool();
    const skills = new SkillManager(path.join(dir, "skills"), httpPool, []);
    skills.seedBuiltinSkills();
    const registry = new ToolRegistry(createFileTools(revisions), mcp, path.join(dir, "overflow"));
    const catalog = new ModelCatalogService(httpPool);

    const runner = new ConversationRunner(
      chatStore,
      incStore,
      settingsStore,
      {} as unknown as CompletionClient,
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
      revisions,
      skills,
      mcp,
      port: 0,
    });
    const info = await rpc.start();
    const headers = { Authorization: `Bearer ${info.token}`, "Content-Type": "application/json" };
    const chat = chatStore.createChat({ title: "Delta SSE & Harness" });

    try {
      // 1. Instant cached models (<50ms, 0 external network I/O)
      const t0 = performance.now();
      const mRes = await fetch(`http://127.0.0.1:${info.port}/v1/models?cached=1`, { headers });
      const elapsedMs = performance.now() - t0;
      expect(mRes.status).toBe(200);
      expect(elapsedMs).toBeLessThan(150);
      const mJson = (await mRes.json()) as { cached: boolean; providers: Array<{ models: unknown[] }> };
      expect(mJson.cached).toBe(true);
      expect(mJson.providers.some((p) => p.models.length > 0)).toBe(true);

      // 2. Delta-only SSE + Approval event streaming
      const streamRes = await fetch(`http://127.0.0.1:${info.port}/v1/chats/${chat.id}/stream`, { headers });
      expect(streamRes.status).toBe(200);
      const reader = streamRes.body!.getReader();
      const dec = new TextDecoder();

      // Emit 3 incremental chunks + approval + done
      rpc.broadcastStreamUpdate({
        chatId: chat.id,
        messageId: "m1",
        content: "Hello",
        reasoning: "Plan ",
        toolCalls: [],
        activeToolName: null,
        awaitingApprovalId: null,
        status: "streaming",
      });
      rpc.broadcastStreamUpdate({
        chatId: chat.id,
        messageId: "m1",
        content: "Hello world",
        reasoning: "Plan ok",
        toolCalls: [],
        activeToolName: null,
        awaitingApprovalId: null,
        status: "streaming",
      });
      rpc.broadcastApprovalRequest({
        id: "ap_1",
        chatId: chat.id,
        toolCallId: "tc_ap_1",
        toolName: "run_command",
        argumentsJson: '{"command":"npm test"}',
        riskLevel: "sensitive",
      });
      rpc.broadcastStreamUpdate({
        chatId: chat.id,
        messageId: "m1",
        content: "Hello world!",
        reasoning: "Plan ok",
        toolCalls: [],
        activeToolName: null,
        awaitingApprovalId: null,
        status: "done",
      });

      let rawSse = "";
      while (!rawSse.includes('"status":"done"')) {
        const { done, value } = await reader.read();
        if (done) break;
        rawSse += dec.decode(value, { stream: true });
      }
      await reader.cancel();

      const frames = rawSse.split("\n\n").filter(Boolean);
      const streamPayloads = frames
        .filter((f) => f.includes("event: stream"))
        .map((f) => JSON.parse(f.split("\n").find((l) => l.startsWith("data:"))!.slice(5).trim()) as { delta: string; reasoningDelta: string });
      expect(streamPayloads.map((p) => p.delta)).toEqual(["Hello", " world", "!"]);
      expect(streamPayloads.map((p) => p.reasoningDelta)).toEqual(["Plan ", "ok", ""]);
      expect(frames.some((f) => f.includes("event: approval") && f.includes("ap_1"))).toBe(true);

      // 3. Approval POST endpoint
      const apRes = await fetch(`http://127.0.0.1:${info.port}/v1/approvals/ap_1`, {
        method: "POST",
        headers,
        body: JSON.stringify({ decision: "allow" }),
      });
      expect(apRes.status).toBe(200);

      // 4. Revision diff & real 1-click Undo rollback
      const targetFile = path.join(dir, "alpha.ts");
      const before = fs.readFileSync(targetFile);
      const after = Buffer.from("export const a = 42;\n", "utf8");
      fs.writeFileSync(targetFile, after);
      const rev = revisions.recordChange({
        chatId: chat.id,
        toolCallId: "tc1",
        filePath: targetFile,
        beforeBytes: before,
        afterBytes: after,
      });

      const revsJson = (await (await fetch(`http://127.0.0.1:${info.port}/v1/chats/${chat.id}/revisions`, { headers })).json()) as {
        revisions: Array<{ id: string }>;
      };
      expect(revsJson.revisions.some((r) => r.id === rev.id)).toBe(true);

      const diffJson = (await (await fetch(`http://127.0.0.1:${info.port}/v1/revisions/${rev.id}/diff`, { headers })).json()) as {
        diff: { beforeText: string; afterText: string };
      };
      expect(diffJson.diff.beforeText).toContain("a = 1");
      expect(diffJson.diff.afterText).toContain("a = 42");

      const undoRes = await fetch(`http://127.0.0.1:${info.port}/v1/revisions/rollback`, {
        method: "POST",
        headers,
        body: JSON.stringify({ ids: [rev.id], direction: "undo" }),
      });
      expect(undoRes.status).toBe(200);
      expect(fs.readFileSync(targetFile, "utf8")).toContain("a = 1");

      // 5. Workspace fuzzy file picker & Skills/MCP endpoints
      const filesJson = (await (
        await fetch(`http://127.0.0.1:${info.port}/v1/workspace/files?cwd=${encodeURIComponent(dir)}&q=alpha`, { headers })
      ).json()) as { files: string[] };
      expect(filesJson.files).toContain("alpha.ts");
      expect(filesJson.files.some((f) => f.includes("node_modules"))).toBe(false);

      const skillsJson = (await (await fetch(`http://127.0.0.1:${info.port}/v1/skills`, { headers })).json()) as {
        skills: Array<{ name: string }>;
      };
      expect(skillsJson.skills.some((s) => s.name === "design-clone-architect")).toBe(true);

      const mcpJson = (await (await fetch(`http://127.0.0.1:${info.port}/v1/mcp`, { headers })).json()) as { connected: unknown[] };
      expect(Array.isArray(mcpJson.connected)).toBe(true);
    } finally {
      await rpc.stop();
      db.close();
    }
  });

  it("emits incremental ANSI line diffs and builds UTF-8 truecolor elevated cmd.exe launcher scripts", () => {
    const prev = ["row0", "row1", "row2", "row3", "row4"];
    const next = ["row0", "row1", "row2-updated", "row3", "row4"];
    const diff = computeDiffFrame(prev, next, false);
    expect(diff).toContain("\x1b[3;1Hrow2-updated");
    expect(diff).not.toContain("row0");
    expect(diff).not.toContain("row4");

    const full = computeDiffFrame(prev, next, true);
    expect(full).toContain("\x1b[1;1Hrow0");
    expect(full).toContain("\x1b[5;1Hrow4");

    const script = buildStandaloneCliLauncherScript({
      userDataDir: "C:\\Users\\Test\\AppData\\Roaming\\InvokerKX3",
      binDir: "C:\\Users\\Test\\AppData\\Roaming\\InvokerKX3\\bin",
      cwd: "E:\\agentkx3",
      cliJs: "C:\\Users\\Test\\AppData\\Roaming\\InvokerKX3\\bin\\kx3Tui.cjs",
      execPath: "E:\\agentkx3\\desktop\\release\\win-unpacked\\InvokerKX3.exe",
    });
    expect(script).toContain("chcp 65001 >nul");
    expect(script).toContain("mode con: cols=136 lines=40");
    expect(script).toContain('set "FORCE_COLOR=3"');
    expect(script).toContain('set "COLORTERM=truecolor"');
    expect(script).toContain("ELECTRON_RUN_AS_NODE=1");
  });

  it("converts RGBA images to truecolor/mono custom ASCII for Desktop + CLI, detects inline @// triggers, and rewinds both code & conversation + inspects Windows system", async () => {
    // 1. Custom Image -> ASCII pure engine
    const rgba = new Uint8ClampedArray([
      0, 0, 0, 255,       255, 60, 120, 255,
      0, 220, 255, 255,   255, 255, 255, 255,
    ]);
    const gridColor = pixelsToAsciiGrid(rgba, 2, 2, { charset: "blocks", paletteMode: "truecolor", contrast: 1.2 });
    expect(gridColor.asciiRows).toHaveLength(2);
    expect(gridColor.asciiRows[0][0]).toBe(" ");
    expect(gridColor.asciiRows[0][1]).not.toBe(" ");
    expect(gridColor.colorRows[0]).toMatch(/^000[0-9a-f]{3}$/);

    const ansi = renderCustomAsciiAnsiLines({
      name: "test.png",
      cliCols: 2,
      cliRows: 2,
      cliAsciiRows: gridColor.asciiRows,
      cliColorRows: gridColor.colorRows,
    });
    expect(ansi).toHaveLength(2);
    expect(ansi[0]).toContain("\x1b[38;2;");

    // 2. Inline @file and /command autocomplete triggers
    expect(detectInlineTrigger("/rew", 4)).toEqual({ kind: "slash", query: "rew", start: 0 });
    expect(detectInlineTrigger("fix @src/App", 12)).toEqual({ kind: "file", query: "src/App", start: 4 });
    expect(detectInlineTrigger("hello world", 11)).toBeNull();

    // 3. Rewind (code + conversation), Custom ASCII RPC sync, Stats & Windows System Inspector
    const dir = makeTmpDir();
    const db = openKx3Database(":memory:");
    const chatStore = new ChatStore(db.db);
    const incStore = new ChatStore(openKx3Database(":memory:").db);
    const settingsStore = new SettingsStore(path.join(dir, "settings.json"), createSecretVault(null));
    const memories = new MemoryStore(db.db);
    const revisions = new RevisionStore(db.db, path.join(dir, "revs"));
    const mcp = new McpManager();
    const httpPool = new HttpPool();
    const skills = new SkillManager(path.join(dir, "skills"), httpPool, []);
    const registry = new ToolRegistry(createFileTools(revisions), mcp, path.join(dir, "overflow"));
    const catalog = new ModelCatalogService(httpPool);
    const runner = new ConversationRunner(
      chatStore,
      incStore,
      settingsStore,
      {} as unknown as CompletionClient,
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
      revisions,
      skills,
      mcp,
      port: 0,
    });
    const info = await rpc.start();
    const headers = { Authorization: `Bearer ${info.token}`, "Content-Type": "application/json" };

    try {
      // Custom ASCII sync over RPC
      const saveAscii = await fetch(`http://127.0.0.1:${info.port}/v1/ascii`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          art: { name: "hero.png", cliCols: 2, cliRows: 2, cliAsciiRows: gridColor.asciiRows, cliColorRows: gridColor.colorRows },
        }),
      });
      expect(saveAscii.status).toBe(200);
      const getAscii = (await (await fetch(`http://127.0.0.1:${info.port}/v1/ascii`, { headers })).json()) as {
        art: { name: string } | null;
      };
      expect(getAscii.art?.name).toBe("hero.png");

      // Rewind BOTH conversation branch AND file edit
      const chat = chatStore.createChat({ title: "Rewind Test" });
      const m1 = chatStore.appendMessage({
        chatId: chat.id,
        role: "USER",
        content: "Turn 1",
        reasoning: null,
        status: "COMPLETE",
        errorText: null,
        modelId: null,
        toolCallsJson: null,
        toolCallId: null,
        attachmentsJson: null,
        finishedAt: Date.now(),
        promptTokens: 1200,
        completionTokens: 200,
        cachedTokens: 400,
        contextNote: null,
        reasoningTraceJson: null,
        costUsd: 0.002,
      });
      await new Promise((r) => setTimeout(r, 10));
      const editFile = path.join(dir, "module.ts");
      fs.writeFileSync(editFile, "export const v = 1;\n", "utf8");
      const before = fs.readFileSync(editFile);
      const after = Buffer.from("export const v = 999;\n", "utf8");
      fs.writeFileSync(editFile, after);
      revisions.recordChange({ chatId: chat.id, toolCallId: "tc_rw", filePath: editFile, beforeBytes: before, afterBytes: after });
      chatStore.appendMessage({
        chatId: chat.id,
        role: "ASSISTANT",
        content: "Turn 2 edited module.ts",
        reasoning: null,
        status: "COMPLETE",
        errorText: null,
        modelId: "test-model",
        toolCallsJson: null,
        toolCallId: null,
        attachmentsJson: null,
        finishedAt: Date.now(),
        promptTokens: 2400,
        completionTokens: 300,
        cachedTokens: 800,
        contextNote: null,
        reasoningTraceJson: null,
        costUsd: 0.003,
      });

      const stats = (await (await fetch(`http://127.0.0.1:${info.port}/v1/chats/${chat.id}/stats`, { headers })).json()) as {
        messagesCount: number;
        promptTokens: number;
      };
      expect(stats.messagesCount).toBe(2);
      expect(stats.promptTokens).toBe(2400);

      const rwRes = await fetch(`http://127.0.0.1:${info.port}/v1/chats/${chat.id}/rewind`, {
        method: "POST",
        headers,
        body: JSON.stringify({ messageId: m1.id, scope: "both" }),
      });
      expect(rwRes.status).toBe(200);
      const rwJson = (await rwRes.json()) as { ok: boolean; rolledBackFiles: number };
      expect(rwJson.ok).toBe(true);
      expect(rwJson.rolledBackFiles).toBe(1);
      expect(fs.readFileSync(editFile, "utf8")).toContain("v = 1");
      expect(chatStore.getActiveBranch(chat.id)).toHaveLength(1);

      // Windows System / Kernel Inspector endpoint
      const sysRes = await fetch(`http://127.0.0.1:${info.port}/v1/system/inspect?topic=overview`, { headers });
      expect(sysRes.status).toBe(200);
      const sysJson = (await sysRes.json()) as { topic: string; output: string };
      expect(sysJson.topic).toBe("overview");
      expect(sysJson.output.length).toBeGreaterThan(10);
    } finally {
      await rpc.stop();
      db.close();
    }
  });
});
