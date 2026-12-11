import type { CompletionEvent } from "../../shared/types/harness";
import type { ProviderProfile } from "../../shared/types/settings";
import { HttpPool, TIMEOUT_STREAM_MS } from "./httpPool";
import {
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

function normalizeBase(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function authHeaders(provider: ProviderProfile): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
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

export class CompletionClient {
  constructor(private readonly http: HttpPool) {}

  async *stream(
    provider: ProviderProfile,
    opts: WireRequestOptions,
    signal?: AbortSignal,
  ): AsyncGenerator<CompletionEvent> {
    const base = normalizeBase(provider.baseUrl);
    let url: string;
    let body: Record<string, unknown>;
    let parser: ChatWireStreamParser;

    switch (provider.format) {
      case "ANTHROPIC":
        url = `${base}/messages`;
        body = buildAnthropicBody(opts);
        parser = createAnthropicStreamParser();
        break;
      case "GEMINI":
        url = geminiStreamUrl(base, opts.model);
        body = buildGeminiBody(opts);
        parser = createGeminiStreamParser();
        break;
      case "PERPLEXITY":
        url = `${base}/chat/completions`;
        body = buildPerplexityBody(opts);
        parser = createPerplexityStreamParser();
        break;
      case "OPENAI_RESPONSES":
        url = `${base}/responses`;
        body = buildOpenAiResponsesBody(opts);
        parser = createOpenAiResponsesStreamParser();
        break;
      case "DEEPSEEK":
        url = `${base}/chat/completions`;
        body = buildOpenAiChatBody(opts, true);
        parser = createOpenAiStreamParser();
        break;
      case "OPENAI":
      default:
        url = `${base}/chat/completions`;
        body = buildOpenAiChatBody(opts, false);
        parser = createOpenAiStreamParser();
        break;
    }

    const res = await this.http.fetchWithTimeout(url, {
      method: "POST",
      headers: authHeaders(provider),
      body: JSON.stringify(body),
      timeoutMs: TIMEOUT_STREAM_MS,
      externalSignal: signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(extractHttpErrorMessage(errText, res.status));
    }

    if (!res.body) {
      throw new Error("Upstream returned an empty response body");
    }

    yield* readSseCompletionStream(res.body, parser, { signal });
  }
}
