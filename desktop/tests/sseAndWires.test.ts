import { describe, expect, it } from "vitest";
import { HttpPool } from "../electron/llm/httpPool";
import { readSseCompletionStream } from "../electron/llm/sseClient";
import { createOpenAiStreamParser } from "../electron/llm/wireOpenAi";
import { createPerplexityStreamParser } from "../electron/llm/wirePerplexity";
import { createAnthropicStreamParser } from "../electron/llm/wireAnthropic";

describe("SSE Stream Grace Timeout Fix (AUDIT P1 #2) & Multi-Wire Parsers", () => {
  it("terminates cleanly via grace timeout when proxy sends finish_reason without usage and keeps connection open", async () => {
    const enc = new TextEncoder();
    const hangingStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          enc.encode(
            'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n' +
              'data: {"choices":[{"delta":{"content":"world"},"finish_reason":"stop"}]}\n\n',
          ),
        );
        // Intentionally never enqueue [DONE], usage, or close()!
      },
    });

    const t0 = Date.now();
    const events = [];
    for await (const ev of readSseCompletionStream(hangingStream, createOpenAiStreamParser(), { graceMs: 80 })) {
      events.push(ev);
    }
    const elapsed = Date.now() - t0;

    expect(elapsed).toBeLessThan(800);
    expect(events.filter((e) => e.type === "content").map((e) => (e as { text: string }).text).join("")).toBe("Hello world");
    expect(events.some((e) => e.type === "finished")).toBe(true);
  });

  it("splits Perplexity <think>...</think> across arbitrary chunk boundaries and appends clickable citations", () => {
    const parser = createPerplexityStreamParser();
    const out = [
      ...parser.push({ choices: [{ delta: { content: "<thi" } }] }),
      ...parser.push({ choices: [{ delta: { content: "nk>deep step 1</th" } }] }),
      ...parser.push({ choices: [{ delta: { content: "ink>Final answer." } }], citations: ["https://example.com/docs"] }),
      ...parser.push({ choices: [{ delta: {}, finish_reason: "stop" }], related_questions: ["What next?"] }),
    ];

    const reasoning = out.filter((e) => e.type === "reasoning").map((e) => (e as { text: string }).text).join("");
    const content = out.filter((e) => e.type === "content").map((e) => (e as { text: string }).text).join("");
    expect(reasoning).toBe("deep step 1");
    expect(content).toContain("Final answer.");
    expect(content).toContain("https://example.com/docs");
    expect(content).toContain("What next?");
  });

  it("parses DeepSeek reasoning_content and prompt_cache_hit_tokens cleanly", () => {
    const parser = createOpenAiStreamParser();
    const out = [
      ...parser.push({ choices: [{ delta: { reasoning_content: "checking edge cases" } }] }),
      ...parser.push({ choices: [{ delta: { content: "Done." }, finish_reason: "stop" }] }),
      ...parser.push({ usage: { prompt_tokens: 1000, completion_tokens: 40, prompt_cache_hit_tokens: 800 } }),
    ];
    expect(out.find((e) => e.type === "reasoning")).toEqual({ type: "reasoning", text: "checking edge cases" });
    expect(out.find((e) => e.type === "usage")).toEqual({
      type: "usage",
      usage: { promptTokens: 1000, completionTokens: 40, cachedTokens: 800, costUsd: null },
    });
  });

  it("captures Anthropic signed thinking blocks for replay", () => {
    const parser = createAnthropicStreamParser();
    const out = [
      ...parser.push({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } }),
      ...parser.push({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "reason" } }),
      ...parser.push({ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig_abc" } }),
      ...parser.push({ type: "content_block_stop", index: 0 }),
    ];
    expect(out.find((e) => e.type === "reasoning_block")).toEqual({
      type: "reasoning_block",
      block: { raw: { type: "thinking", thinking: "reason", signature: "sig_abc" } },
    });
  });

  it("HttpPool distinctUntilChanged avoids rebuilding on identical network config (AUDIT F1)", () => {
    const pool = new HttpPool();
    expect(pool.updateSettings({ dohEnabled: false, dohUrl: "", proxyUrl: "" })).toBe(true);
    expect(pool.updateSettings({ dohEnabled: false, dohUrl: "", proxyUrl: "" })).toBe(false);
    expect(pool.getRebuildCount()).toBe(1);
    expect(pool.updateSettings({ dohEnabled: true, dohUrl: "https://cloudflare-dns.com/dns-query", proxyUrl: "" })).toBe(true);
    expect(pool.getRebuildCount()).toBe(2);
  });
});
