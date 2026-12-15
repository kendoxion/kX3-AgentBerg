import type { CompletionEvent } from "../../shared/types/harness";

export interface ChatTurn {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  imageUrls?: string[];
  toolCalls?: Array<{ id: string; name: string; arguments: string; signature?: string | null }>;
  toolCallId?: string | null;
  reasoning?: string | null;
  reasoningBlocks?: Array<{ raw: Record<string, unknown>; anchor?: string | null }>;
  cacheBreakpoint?: boolean;
}

export interface WireSamplingOptions {
  temperature?: number | null;
  topP?: number | null;
  minP?: number | null;
  repetitionPenalty?: number | null;
  maxTokens?: number | null;
  stop?: string[] | null;
}

export interface WireRequestOptions {
  model: string;
  turns: ChatTurn[];
  tools: Array<{ name: string; description: string; parameters: Record<string, unknown> }>;
  reasoningEffort?: string | null;
  imageOutput?: boolean;
  explicitCaching?: boolean;
  omitStreamOptions?: boolean;
  omitReasoningEffort?: boolean;
  omitModalities?: boolean;
  omitTools?: boolean;
  disableStreaming?: boolean;
  sampling?: WireSamplingOptions;
}

export interface ChatWireStreamParser {
  push(chunk: Record<string, unknown>): CompletionEvent[];
  flush?(): CompletionEvent[];
}

export const SSE_FINISH_GRACE_MS = 350;

/**
 * Reads an SSE ReadableStream and emits parsed CompletionEvents.
 * Fixes AUDIT P1 #2 (ChatCompletionClient.kt:65):
 * Once `Finished` is received, applies a bounded grace timeout (`graceMs`, default 1500ms)
 * waiting for an optional trailing `usage` chunk or `[DONE]` so proxies/Ollama/LiteLLM that
 * omit `usage` and keep HTTP/2 alive never hang the chat.
 */
export async function* readSseCompletionStream(
  body: ReadableStream<Uint8Array>,
  parser: ChatWireStreamParser,
  options: { graceMs?: number; signal?: AbortSignal } = {},
): AsyncGenerator<CompletionEvent> {
  const graceMs = options.graceMs ?? SSE_FINISH_GRACE_MS;
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");

  let buffer = "";
  let finished = false;
  let usageSeen = false;
  let sawDone = false;

  const readNextWithOptionalGrace = async (): Promise<ReadableStreamReadResult<Uint8Array> | { timedOut: true }> => {
    if (!finished || usageSeen) {
      return reader.read();
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        reader.read(),
        new Promise<{ timedOut: true }>((resolve) => {
          timer = setTimeout(() => resolve({ timedOut: true }), graceMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  try {
    while (!sawDone && !(finished && usageSeen)) {
      if (options.signal?.aborted) break;
      const result = await readNextWithOptionalGrace();
      if ("timedOut" in result) {
        // Post-finish grace period expired without a trailing usage chunk -> close cleanly!
        await reader.cancel().catch(() => undefined);
        break;
      }
      if (result.done) break;

      buffer += decoder.decode(result.value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const rawLine of lines) {
        const line = rawLine.trimEnd();
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === "[DONE]") {
          sawDone = true;
          break;
        }
        let parsed: Record<string, unknown>;
        try {
          const val = JSON.parse(data);
          if (!val || typeof val !== "object" || Array.isArray(val)) continue;
          parsed = val as Record<string, unknown>;
        } catch {
          continue;
        }

        if (parsed.error) {
          const errObj = parsed.error as Record<string, unknown> | string;
          const msg =
            typeof errObj === "string"
              ? errObj
              : typeof errObj?.message === "string"
                ? errObj.message
                : JSON.stringify(errObj).slice(0, 300);
          throw new Error(msg);
        }

        for (const ev of parser.push(parsed)) {
          yield ev;
          if (ev.type === "finished") finished = true;
          if (ev.type === "usage") usageSeen = true;
        }
      }
    }

    if (parser.flush) {
      for (const ev of parser.flush()) {
        yield ev;
        if (ev.type === "finished") finished = true;
      }
    }
    if (!finished) {
      yield { type: "finished", reason: null };
    }
  } finally {
    reader.releaseLock();
  }
}

export function extractHttpErrorMessage(bodyText: string, status: number): string {
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown> | Array<Record<string, unknown>>;
    const root = Array.isArray(parsed) ? parsed[0] : parsed;
    const err = root?.error;
    if (typeof err === "string") return `HTTP ${status}: ${err}`;
    if (err && typeof err === "object" && typeof (err as Record<string, unknown>).message === "string") {
      return `HTTP ${status}: ${(err as Record<string, unknown>).message}`;
    }
    if (typeof root?.message === "string") return `HTTP ${status}: ${root.message}`;
  } catch {
    // ignore JSON error
  }
  const clean = bodyText.replace(/\s+/g, " ").trim().slice(0, 300);
  return clean ? `HTTP ${status}: ${clean}` : `HTTP ${status}`;
}
