import type { CompletionEvent } from "../../shared/types/harness";
import { LOCAL_PROVIDER_ID, type ProviderProfile } from "../../shared/types/settings";
import type { LocalLlamaEngine } from "../local/localLlamaEngine";
import { HttpPool, TIMEOUT_PROBE_MS, TIMEOUT_STREAM_MS } from "./httpPool";
import type { ModelQuirks, ModelQuirksStore } from "./modelQuirksStore";
import {
  type ChatTurn,
  type ChatWireStreamParser,
  type WireRequestOptions,
  extractHttpErrorMessage,
  readSseCompletionStream,
} from "./sseClient";
import { buildAnthropicBody, createAnthropicStreamParser } from "./wireAnthropic";
import { buildGeminiBody, createGeminiStreamParser, geminiStreamUrl } from "./wireGemini";
import { buildOpenAiChatBody, createOpenAiStreamParser } from "./wireOpenAi";
import { buildOpenAiResponsesBody, createOpenAiResponsesStreamParser } from "./wireOpenAiResponses";
import { buildPerplexityBody, createPerplexityStreamParser } from "./wirePerplexity";
import { buildXmlToolBridgePrompt, extractEmulatedToolCalls } from "./xmlToolBridge";

function normalizeBase(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function authHeaders(provider: ProviderProfile, acceptJsonOnly = false): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: acceptJsonOnly ? "application/json" : "text/event-stream, application/json",
  };
  const key = provider.chatGptAuth?.accessToken || provider.apiKey;

  if (provider.format === "ANTHROPIC") {
    if (key) headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
    headers["anthropic-beta"] = "interleaved-thinking-2025-05-14";
  } else if (provider.format === "GEMINI") {
    if (key) headers["x-goog-api-key"] = key;
  } else {
    if (key) headers.Authorization = `Bearer ${key}`;
  }

  for (const h of provider.extraHeaders ?? []) {
    if (h.name.trim()) headers[h.name.trim()] = h.value;
  }
  return headers;
}

function foldSystemTurnsIntoUser(turns: ChatTurn[]): ChatTurn[] {
  const sysTexts: string[] = [];
  const rest: ChatTurn[] = [];
  for (const t of turns) {
    if (t.role === "system") sysTexts.push(t.content);
    else rest.push({ ...t });
  }
  if (sysTexts.length === 0) return rest;
  const sysBlock = `[System Instructions]\n${sysTexts.join("\n\n")}\n\n`;
  const firstUser = rest.find((t) => t.role === "user");
  if (firstUser) {
    firstUser.content = sysBlock + firstUser.content;
    return rest;
  }
  return [{ role: "user", content: sysBlock.trim() }, ...rest];
}

function injectXmlToolBridge(turns: ChatTurn[], opts: WireRequestOptions): ChatTurn[] {
  const bridge = buildXmlToolBridgePrompt(opts.tools);
  if (!bridge) return turns;
  const cloned = turns.map((t) => ({ ...t }));
  // Convert prior tool turns to user-formatted observations so non-tool endpoints accept them cleanly
  for (let i = 0; i < cloned.length; i++) {
    if (cloned[i].role === "tool") {
      cloned[i] = {
        role: "user",
        content: `<tool_result id="${cloned[i].toolCallId ?? ""}">\n${cloned[i].content}\n</tool_result>`,
      };
    } else if (cloned[i].role === "assistant" && cloned[i].toolCalls?.length) {
      const renderedCalls = cloned[i].toolCalls!
        .map((c) => `<tool_call>\n${JSON.stringify({ name: c.name, arguments: c.arguments })}\n</tool_call>`)
        .join("\n");
      cloned[i].content = [cloned[i].content, renderedCalls].filter(Boolean).join("\n");
      cloned[i].toolCalls = undefined;
    }
  }
  const sysTurn = cloned.find((t) => t.role === "system");
  if (sysTurn) {
    sysTurn.content = `${sysTurn.content}\n\n${bridge}`;
  } else {
    cloned.unshift({ role: "system", content: bridge });
  }
  return cloned;
}

export interface ModelRepairReport {
  ok: boolean;
  providerId: string;
  modelId: string;
  ttftMs: number | null;
  repairsApplied: string[];
  quirks: ModelQuirks | null;
  error?: string;
}

export class CompletionClient {
  constructor(
    private readonly http: HttpPool,
    private readonly quirks?: ModelQuirksStore,
    private readonly localEngine?: LocalLlamaEngine,
  ) {}

  private buildRequest(
    provider: ProviderProfile,
    opts: WireRequestOptions,
    state: {
      omitStreamOptions: boolean;
      omitReasoningEffort: boolean;
      omitModalities: boolean;
      useXmlToolBridge: boolean;
      foldSystemRole: boolean;
      omitCacheControl: boolean;
      disableStreaming: boolean;
      forceChatCompletions: boolean;
    },
  ): { url: string; body: Record<string, unknown>; parser: ChatWireStreamParser } {
    const base = normalizeBase(provider.baseUrl);
    let turns = opts.turns;
    if (state.useXmlToolBridge && opts.tools.length > 0) {
      turns = injectXmlToolBridge(turns, opts);
    }
    if (state.foldSystemRole) {
      turns = foldSystemTurnsIntoUser(turns);
    }

    const effectiveOpts: WireRequestOptions = {
      ...opts,
      turns,
      tools: state.useXmlToolBridge ? [] : opts.tools,
      explicitCaching: state.omitCacheControl ? false : opts.explicitCaching,
      omitStreamOptions: state.omitStreamOptions,
      omitReasoningEffort: state.omitReasoningEffort,
      omitModalities: state.omitModalities,
      omitTools: state.useXmlToolBridge,
      disableStreaming: state.disableStreaming,
    };

    const effectiveFormat =
      state.forceChatCompletions && provider.format === "OPENAI_RESPONSES" ? "OPENAI" : provider.format;

    switch (effectiveFormat) {
      case "ANTHROPIC":
        return {
          url: `${base}/messages`,
          body: buildAnthropicBody(effectiveOpts),
          parser: createAnthropicStreamParser(),
        };
      case "GEMINI":
        return {
          url: geminiStreamUrl(base, effectiveOpts.model),
          body: buildGeminiBody(effectiveOpts),
          parser: createGeminiStreamParser(),
        };
      case "PERPLEXITY":
        return {
          url: `${base}/chat/completions`,
          body: buildPerplexityBody(effectiveOpts),
          parser: createPerplexityStreamParser(),
        };
      case "OPENAI_RESPONSES":
        return {
          url: `${base}/responses`,
          body: buildOpenAiResponsesBody(effectiveOpts),
          parser: createOpenAiResponsesStreamParser(),
        };
      case "DEEPSEEK":
        return {
          url: `${base}/chat/completions`,
          body: buildOpenAiChatBody(effectiveOpts, true),
          parser: createOpenAiStreamParser(),
        };
      case "OPENAI":
      default:
        return {
          url: `${base}/chat/completions`,
          body: buildOpenAiChatBody(effectiveOpts, false),
          parser: createOpenAiStreamParser(),
        };
    }
  }

  /**
   * Streams completion events with automatic Self-Healing Wire Repair:
   * - Strips rejected stream_options / reasoning_effort / cache_control / modalities on HTTP 400/422
   * - Falls back from /responses -> /chat/completions on 404/405/501
   * - Switches to XML Tool Bridge automatically when uncensored/local models reject native `tools`
   * - Handles non-SSE application/json fallback transparently
   * - Persists verified compatibility quirks & smoothed TTFT latency in SQLite `model_quirks`
   */
  async *stream(
    provider: ProviderProfile,
    opts: WireRequestOptions,
    signal?: AbortSignal,
  ): AsyncGenerator<CompletionEvent> {
    if (provider.format === "LOCAL_GGUF" || provider.id === LOCAL_PROVIDER_ID) {
      if (!this.localEngine) {
        throw new Error("Local offline llama.cpp engine is not initialized.");
      }
      yield* this.localEngine.stream(opts, signal);
      return;
    }

    const saved = this.quirks?.getOptional(provider.id, opts.model);
    const state = {
      omitStreamOptions: saved ? !saved.supportsStreamOptions : Boolean(opts.omitStreamOptions),
      omitReasoningEffort: saved ? !saved.supportsReasoningEffort : Boolean(opts.omitReasoningEffort),
      omitModalities: Boolean(opts.omitModalities),
      useXmlToolBridge: saved ? !saved.supportsNativeTools && opts.tools.length > 0 : false,
      foldSystemRole: saved ? !saved.supportsSystemRole : false,
      omitCacheControl: saved ? !saved.supportsCacheControl : false,
      disableStreaming: saved ? !saved.supportsStreaming : Boolean(opts.disableStreaming),
      forceChatCompletions: saved ? saved.preferredEndpoint === "chat_completions" && provider.format === "OPENAI_RESPONSES" : false,
    };

    const MAX_REPAIR_ATTEMPTS = 5;
    let transientRetries = 0;

    for (let attempt = 0; attempt < MAX_REPAIR_ATTEMPTS; attempt++) {
      const t0 = Date.now();
      const { url, body, parser } = this.buildRequest(provider, opts, state);

      const res = await this.http.fetchWithTimeout(url, {
        method: "POST",
        headers: authHeaders(provider, state.disableStreaming),
        body: JSON.stringify(body),
        timeoutMs: TIMEOUT_STREAM_MS,
        externalSignal: signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        const errLower = errText.toLowerCase();
        const errMsg = extractHttpErrorMessage(errText, res.status);

        // 1) Transient rate limit / upstream 5xx backoff (max 2 fast retries)
        if ((res.status === 429 || res.status === 502 || res.status === 503 || res.status === 524) && transientRetries < 2 && !signal?.aborted) {
          transientRetries++;
          const jitter = Math.floor(Math.random() * 350);
          await new Promise((r) => setTimeout(r, transientRetries * 700 + jitter));
          continue;
        }

        // 2) Endpoint fallback: /v1/responses unsupported -> fall back to /v1/chat/completions
        if ((res.status === 404 || res.status === 405 || res.status === 501) && provider.format === "OPENAI_RESPONSES" && !state.forceChatCompletions) {
          state.forceChatCompletions = true;
          this.quirks?.patch(provider.id, opts.model, { preferredEndpoint: "chat_completions" });
          yield { type: "diagnostic", text: "Auto-repaired: fell back from /responses to /chat/completions" };
          continue;
        }

        // 3) HTTP 400 / 422 / 500 parameter auto-repair
        if (res.status === 400 || res.status === 422) {
          let repaired: string | null = null;
          if (!state.omitStreamOptions && /stream_options|include_usage/.test(errLower)) {
            state.omitStreamOptions = true;
            this.quirks?.patch(provider.id, opts.model, { supportsStreamOptions: false });
            repaired = "stripped unsupported stream_options";
          } else if (!state.omitReasoningEffort && /reasoning_effort|reasoning|effort/.test(errLower)) {
            state.omitReasoningEffort = true;
            this.quirks?.patch(provider.id, opts.model, { supportsReasoningEffort: false });
            repaired = "stripped unsupported reasoning_effort";
          } else if (!state.useXmlToolBridge && opts.tools.length > 0 && /\btools\b|tool_choice|function calling|does not support tools/.test(errLower)) {
            state.useXmlToolBridge = true;
            this.quirks?.patch(provider.id, opts.model, { supportsNativeTools: false });
            repaired = "switched to XML tool-calling bridge";
          } else if (!state.foldSystemRole && /system.*not supported|developer.*not supported|role.*system/.test(errLower)) {
            state.foldSystemRole = true;
            this.quirks?.patch(provider.id, opts.model, { supportsSystemRole: false });
            repaired = "folded system prompt into user message";
          } else if (!state.omitCacheControl && /cache_control|ephemeral/.test(errLower)) {
            state.omitCacheControl = true;
            this.quirks?.patch(provider.id, opts.model, { supportsCacheControl: false });
            repaired = "disabled cache_control blocks";
          } else if (!state.omitModalities && /modalit/.test(errLower)) {
            state.omitModalities = true;
            repaired = "stripped unsupported modalities";
          } else if (!state.disableStreaming && /stream.*not supported|streaming.*disabled/.test(errLower)) {
            state.disableStreaming = true;
            this.quirks?.patch(provider.id, opts.model, { supportsStreaming: false });
            repaired = "switched to non-streaming JSON mode";
          } else if (!state.omitStreamOptions && attempt === 0) {
            // Generic unknown-param fallback on strict local proxies: drop stream_options first
            state.omitStreamOptions = true;
            this.quirks?.patch(provider.id, opts.model, { supportsStreamOptions: false });
            repaired = "stripped stream_options for compatibility";
          }

          if (repaired) {
            yield { type: "diagnostic", text: `Auto-repaired: ${repaired}` };
            continue;
          }
        }

        this.quirks?.recordFailure(provider.id, opts.model, errMsg);
        throw new Error(errMsg);
      }

      if (!res.body) {
        const msg = "Upstream returned an empty response body";
        this.quirks?.recordFailure(provider.id, opts.model, msg);
        throw new Error(msg);
      }

      const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
      let recordedTtft = false;
      const markTtft = () => {
        if (!recordedTtft) {
          recordedTtft = true;
          this.quirks?.recordSuccess(provider.id, opts.model, Date.now() - t0);
        }
      };

      // Non-SSE JSON response fallback (for proxies/local models returning application/json)
      if (state.disableStreaming || (contentType.includes("application/json") && !contentType.includes("text/event-stream"))) {
        const rawJson = await res.text();
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(rawJson) as Record<string, unknown>;
        } catch {
          throw new Error(`Malformed JSON response: ${rawJson.slice(0, 200)}`);
        }
        markTtft();
        let fullText = "";
        const emittedEvents = parser.push(parsed);
        for (const ev of emittedEvents) {
          if (state.useXmlToolBridge && ev.type === "content") {
            fullText += ev.text;
          } else {
            yield ev;
          }
        }
        if (state.useXmlToolBridge && fullText) {
          const { cleanedText, toolCalls } = extractEmulatedToolCalls(fullText);
          if (cleanedText) yield { type: "content", text: cleanedText };
          for (let idx = 0; idx < toolCalls.length; idx++) {
            const tc = toolCalls[idx];
            yield { type: "tool_call_delta", index: idx, id: tc.id, name: tc.name, arguments: tc.arguments };
          }
        }
        yield { type: "finished", reason: "stop" };
        return;
      }

      // Standard SSE streaming path (with optional XML tool-call post-extraction)
      let bufferedForXml = "";
      let nativeToolSeen = false;
      for await (const ev of readSseCompletionStream(res.body, parser, { signal })) {
        if (ev.type === "content" || ev.type === "reasoning" || ev.type === "tool_call_delta") {
          markTtft();
        }
        if (ev.type === "tool_call_delta") nativeToolSeen = true;

        if (state.useXmlToolBridge && ev.type === "content") {
          bufferedForXml += ev.text;
          // Emit non-tag text promptly unless inside a potential `<tool_call>` block
          if (!bufferedForXml.includes("<tool_call") && !bufferedForXml.includes("```tool")) {
            yield ev;
            bufferedForXml = "";
          }
        } else {
          yield ev;
        }
      }

      // Flush any XML-bridged text & tool calls (also catch uncensored models that spontaneously emit <tool_call>)
      if (state.useXmlToolBridge && bufferedForXml) {
        const { cleanedText, toolCalls } = extractEmulatedToolCalls(bufferedForXml);
        if (cleanedText) yield { type: "content", text: cleanedText };
        if (!nativeToolSeen) {
          for (let idx = 0; idx < toolCalls.length; idx++) {
            const tc = toolCalls[idx];
            yield { type: "tool_call_delta", index: idx, id: tc.id, name: tc.name, arguments: tc.arguments };
          }
        }
      }
      if (!recordedTtft) {
        this.quirks?.recordSuccess(provider.id, opts.model, Date.now() - t0);
      }
      return;
    }

    throw new Error(`Exceeded maximum auto-repair attempts for ${opts.model}`);
  }

  /**
   * 1-Click "Fix / Diagnose Model" micro-probe: sends a minimal probe with a dummy tool,
   * lets the Self-Healing engine discover and persist exact compatibility quirks, and reports TTFT.
   */
  async diagnoseAndRepairModel(provider: ProviderProfile, modelId: string): Promise<ModelRepairReport> {
    const t0 = Date.now();
    const repairs: string[] = [];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("Probe timeout")), TIMEOUT_PROBE_MS);
    try {
      let ttft: number | null = null;
      for await (const ev of this.stream(
        provider,
        {
          model: modelId,
          turns: [
            { role: "system", content: "Reply with OK." },
            { role: "user", content: "Ping" },
          ],
          tools: [
            {
              name: "ping_check",
              description: "No-op diagnostic tool",
              parameters: { type: "object", properties: {} },
            },
          ],
          sampling: { maxTokens: 16 },
        },
        controller.signal,
      )) {
        if (ev.type === "diagnostic") repairs.push(ev.text);
        if (ttft === null && (ev.type === "content" || ev.type === "reasoning")) {
          ttft = Date.now() - t0;
        }
      }
      const savedQuirks = this.quirks?.getOptional(provider.id, modelId) ?? null;
      return {
        ok: true,
        providerId: provider.id,
        modelId,
        ttftMs: ttft ?? Date.now() - t0,
        repairsApplied: repairs,
        quirks: savedQuirks,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        providerId: provider.id,
        modelId,
        ttftMs: null,
        repairsApplied: repairs,
        quirks: this.quirks?.getOptional(provider.id, modelId) ?? null,
        error: msg,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
