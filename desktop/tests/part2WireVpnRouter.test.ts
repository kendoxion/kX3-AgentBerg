import { describe, expect, it } from "vitest";
import { openKx3Database } from "../electron/db/database";
import { createDefaultSettings } from "../electron/db/settingsStore";
import { LearningEngine } from "../electron/harness/learningEngine";
import { CompletionClient } from "../electron/llm/completionClient";
import { HttpPool } from "../electron/llm/httpPool";
import { ModelQuirksStore } from "../electron/llm/modelQuirksStore";
import { extractEmulatedToolCalls, parseLenientJson } from "../electron/llm/xmlToolBridge";
import { buildSingBoxConfig, parseVpnBatch, parseVpnUri } from "../electron/network/vpnManager";
import { classifyTaskPrompt, inferModelPolicy, pickBestModelForPrompt } from "../shared/domain/taskModelRouter";
import type { ModelDescriptor, ProviderProfile } from "../shared/types/settings";

describe("Part 2 — Self-Healing Wire, XML Tool Bridge, Task Router, Built-in VPN & Learning Engine", () => {
  it("auto-repairs rejected stream_options & reasoning_effort on HTTP 400 and persists quirks in SQLite", async () => {
    const db = openKx3Database(":memory:");
    const quirks = new ModelQuirksStore(db.db);

    const seenBodies: Array<Record<string, unknown>> = [];
    const mockHttp = {
      async fetchWithTimeout(_url: string, init: { body?: string }) {
        const parsed = JSON.parse(init.body ?? "{}") as Record<string, unknown>;
        seenBodies.push(parsed);
        if (parsed.stream_options) {
          return new Response(JSON.stringify({ error: { message: "Unknown field: stream_options" } }), { status: 400 });
        }
        if (parsed.reasoning_effort) {
          return new Response(JSON.stringify({ error: { message: "Unsupported parameter reasoning_effort" } }), { status: 400 });
        }
        return new Response(
          JSON.stringify({ choices: [{ message: { content: "Healed OK" }, finish_reason: "stop" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    } as unknown as HttpPool;

    const client = new CompletionClient(mockHttp, quirks);
    const provider: ProviderProfile = {
      id: "custom-uncensored",
      name: "Venice",
      baseUrl: "https://api.venice.ai/api/v1",
      apiKey: "test-key",
      extraHeaders: [],
      format: "OPENAI",
    };

    const events = [];
    for await (const ev of client.stream(provider, {
      model: "dolphin-2.9-mistral",
      turns: [{ role: "user", content: "hi" }],
      tools: [],
      reasoningEffort: "high",
    })) {
      events.push(ev);
    }

    expect(seenBodies.length).toBe(3);
    expect(events.some((e) => e.type === "diagnostic" && e.text.includes("stream_options"))).toBe(true);
    expect(events.some((e) => e.type === "diagnostic" && e.text.includes("reasoning_effort"))).toBe(true);
    expect(events.some((e) => e.type === "content" && e.text === "Healed OK")).toBe(true);

    const saved = quirks.get("custom-uncensored", "dolphin-2.9-mistral");
    expect(saved.supportsStreamOptions).toBe(false);
    expect(saved.supportsReasoningEffort).toBe(false);
    expect(saved.lastHealthyAt).toBeTypeOf("number");
    db.close();
  });

  it("extracts tool calls from lenient/malformed XML & JSON blocks emitted by uncensored/local models", () => {
    expect(parseLenientJson("{'name': 'read_file', 'arguments': {'path': 'index.ts',},}")).toEqual({
      name: "read_file",
      arguments: { path: "index.ts" },
    });

    const raw = [
      "Checking the file now.",
      "<tool_call>",
      "```json",
      '{"name": "edit_file", "arguments": {"path": "src/app.ts", "old_text": "foo", "new_text": "bar",}}',
      "```",
      "</tool_call>",
    ].join("\n");

    const parsed = extractEmulatedToolCalls(raw);
    expect(parsed.cleanedText).toBe("Checking the file now.");
    expect(parsed.toolCalls.length).toBe(1);
    expect(parsed.toolCalls[0].name).toBe("edit_file");
    expect(JSON.parse(parsed.toolCalls[0].arguments)).toEqual({
      path: "src/app.ts",
      old_text: "foo",
      new_text: "bar",
    });
  });

  it("classifies prompts and routes across All / Uncensored / Censored / Local models", () => {
    const settings = createDefaultSettings();
    settings.providers = [
      { id: "ds", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", apiKey: "sk-ds", extraHeaders: [], format: "DEEPSEEK" },
      { id: "ven", name: "Venice", baseUrl: "https://api.venice.ai/api/v1", apiKey: "sk-ven", extraHeaders: [], format: "OPENAI" },
      { id: "loc", name: "Ollama", baseUrl: "http://127.0.0.1:11434/v1", apiKey: "local", extraHeaders: [], format: "OPENAI" },
    ];
    const catalog: Record<string, ModelDescriptor[]> = {
      ds: [{ id: "deepseek-reasoner", name: "DeepSeek R1", providerId: "ds", reasoning: true, healthStatus: "working" }],
      ven: [{ id: "dolphin-2.9-mistral-uncensored", name: "Dolphin 2.9", providerId: "ven", healthStatus: "working" }],
      loc: [{ id: "qwen2.5-coder:14b", name: "Qwen Coder", providerId: "loc", healthStatus: "working" }],
    };

    expect(inferModelPolicy("dolphin-2.9-mistral-uncensored", "https://api.venice.ai/api/v1")).toBe("uncensored");
    expect(inferModelPolicy("qwen2.5-coder:14b", "http://127.0.0.1:11434/v1")).toBe("local");
    expect(classifyTaskPrompt("Create a Three.js 3D landing page with shaders").category).toBe("frontend_3d_ui");
    expect(classifyTaskPrompt("Generate a cinematic video clip of neon Tokyo").category).toBe("video_generation");

    const uncensoredPick = pickBestModelForPrompt("Write an uncensored creative sci-fi story", settings, catalog, {
      policyFilter: "uncensored",
    });
    expect(uncensoredPick.pick?.model.id).toBe("dolphin-2.9-mistral-uncensored");

    const localPick = pickBestModelForPrompt("Refactor TypeScript function", settings, catalog, {
      policyFilter: "local",
    });
    expect(localPick.pick?.model.id).toBe("qwen2.5-coder:14b");
  });

  it("parses vless://, ss://, socks5:// URIs and builds sing-box split-tunnel config bypassing localhost", () => {
    const vless = parseVpnUri("vless://11111111-2222-3333-4444-555555555555@nl.example.com:443?security=reality&sni=google.com&pbk=abc&sid=01#NL-Fast");
    expect(vless?.protocol).toBe("vless");
    expect(vless?.name).toBe("NL-Fast");

    const batch = parseVpnBatch([
      "socks5://user:pass@10.20.30.40:1080#MySocks",
      "ss://YWVzLTI1Ni1nY206c2VjcmV0@ss.example.com:8388#ShadowsocksNode",
    ].join("\n"));
    expect(batch.length).toBe(2);
    expect(batch[0].protocol).toBe("socks5");
    expect(batch[1].protocol).toBe("shadowsocks");

    const cfg = buildSingBoxConfig(vless!, { localSocksPort: 10808, localHttpPort: 10809, routingMode: "AI_AND_BROWSER" });
    const route = cfg.route as { rules: Array<Record<string, unknown>>; final: string };
    expect(route.final).toBe("proxy");
    expect(route.rules.some((r) => Array.isArray(r.domain) && (r.domain as string[]).includes("localhost"))).toBe(true);
    expect(route.rules.some((r) => r.ip_is_private === true && r.outbound === "direct")).toBe(true);
  });

  it("records verified trajectories and exports OpenAI JSONL, ShareGPT JSON & Ollama Modelfile", () => {
    const db = openKx3Database(":memory:");
    const learning = new LearningEngine(db.db);
    learning.recordTrajectory({
      chatId: "c1",
      taskCategory: "ultra_coding",
      prompt: "Fix SSE timeout bug",
      modelId: "deepseek-reasoner",
      providerId: "deepseek-default",
      toolSequence: ["read_file", "hash_patch_file", "run_command"],
      outcome: "verified_pass",
      userRating: 1,
      chosenResponse: "Added bounded grace timeout to readSseCompletionStream.",
      rejectedResponse: "Old broken answer.",
    });

    const openaiJsonl = learning.exportDataset("openai_jsonl");
    expect(JSON.parse(openaiJsonl).messages[2].content).toContain("grace timeout");

    const sharegpt = JSON.parse(learning.exportDataset("sharegpt_json")) as Array<{ conversations: unknown[] }>;
    expect(sharegpt.length).toBe(1);

    const dpo = JSON.parse(learning.exportDataset("dpo_jsonl")) as { chosen: string; rejected: string };
    expect(dpo.rejected).toBe("Old broken answer.");

    const modelfile = learning.generateOllamaModelfile("qwen2.5-coder:14b", "Be concise.");
    expect(modelfile).toContain("FROM qwen2.5-coder:14b");
    db.close();
  });
});
