import type { CompletionEvent } from "../../shared/types/harness";
import type { ChatTurn, ChatWireStreamParser, WireRequestOptions } from "./sseClient";

const OUTPUT_TOKENS = 8_000;

function thinkingBudget(effort?: string | null): number | null {
  switch (effort) {
    case "minimal": return 1_024;
    case "low": return 2_048;
    case "medium": return 8_192;
    case "high": return 16_384;
    case "xhigh": return 24_000;
    case "max": return 32_000;
    default: return null;
  }
}

function parseDataUrl(url: string): { mimeType: string; base64: string } | null {
  const m = url.match(/^data:([^;]+);base64,(.+)$/);
  return m ? { mimeType: m[1], base64: m[2] } : null;
}

export function buildAnthropicBody(opts: WireRequestOptions): Record<string, unknown> {
  const budget = thinkingBudget(opts.reasoningEffort);
  const systemText = opts.turns
    .filter((t) => t.role === "system")
    .map((t) => t.content)
    .join("\n\n");

  const messages: Array<{ role: "user" | "assistant"; content: Array<Record<string, unknown>> }> = [];

  for (const turn of opts.turns) {
    if (turn.role === "system") continue;
    const blocks = turnToAnthropicBlocks(turn);
    if (blocks.length === 0) continue;
    if (turn.cacheBreakpoint) {
      blocks[blocks.length - 1] = { ...blocks[blocks.length - 1], cache_control: { type: "ephemeral" } };
    }
    const role: "user" | "assistant" = turn.role === "assistant" ? "assistant" : "user";
    const prev = messages[messages.length - 1];
    if (prev && prev.role === role) prev.content.push(...blocks);
    else messages.push({ role, content: blocks });
  }

  const body: Record<string, unknown> = {
    model: opts.model,
    stream: true,
    max_tokens: OUTPUT_TOKENS + (budget ?? 0),
    messages,
  };

  if (budget) {
    body.thinking = { type: "enabled", budget_tokens: budget };
  }
  if (systemText.trim()) {
    body.system = [{ type: "text", text: systemText, cache_control: { type: "ephemeral" } }];
  }
  if (opts.tools.length > 0) {
    body.tools = opts.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters,
    }));
  }
  return body;
}

function turnToAnthropicBlocks(turn: ChatTurn): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = [];
  if (turn.role === "tool") {
    blocks.push({ type: "tool_result", tool_use_id: turn.toolCallId ?? "", content: turn.content });
    return blocks;
  }
  for (const rb of turn.reasoningBlocks ?? []) {
    if (!rb.anchor) blocks.push(rb.raw);
  }
  if (turn.content.trim()) blocks.push({ type: "text", text: turn.content });
  for (const url of turn.imageUrls ?? []) {
    const inline = parseDataUrl(url);
    blocks.push(
      inline
        ? { type: "image", source: { type: "base64", media_type: inline.mimeType, data: inline.base64 } }
        : { type: "image", source: { type: "url", url } },
    );
  }
  for (const call of turn.toolCalls ?? []) {
    for (const rb of turn.reasoningBlocks ?? []) {
      if (rb.anchor === call.id) blocks.push(rb.raw);
    }
    let inputObj: Record<string, unknown> = {};
    try {
      inputObj = JSON.parse(call.arguments || "{}") as Record<string, unknown>;
    } catch {
      inputObj = {};
    }
    blocks.push({ type: "tool_use", id: call.id, name: call.name, input: inputObj });
  }
  return blocks;
}

export function createAnthropicStreamParser(): ChatWireStreamParser {
  let promptTokens = 0;
  let cachedTokens = 0;
  let openThinking: { type: string; thinking: string; signature: string; data: string } | null = null;
  let toolIndex = 0;
  const blockToToolIndex = new Map<number, number>();

  return {
    push(chunk: Record<string, unknown>): CompletionEvent[] {
      const type = String(chunk.type ?? "");
      switch (type) {
        case "message_start": {
          const msg = chunk.message as Record<string, unknown> | undefined;
          const usage = msg?.usage as Record<string, unknown> | undefined;
          if (usage) {
            promptTokens = Number(usage.input_tokens ?? 0);
            cachedTokens = Number(usage.cache_read_input_tokens ?? 0);
          }
          return [];
        }
        case "content_block_start": {
          const idx = Number(chunk.index ?? 0);
          const cb = chunk.content_block as Record<string, unknown> | undefined;
          if (!cb) return [];
          if (cb.type === "thinking" || cb.type === "redacted_thinking") {
            openThinking = {
              type: String(cb.type),
              thinking: String(cb.thinking ?? ""),
              signature: String(cb.signature ?? ""),
              data: String(cb.data ?? ""),
            };
          } else if (cb.type === "tool_use") {
            const mappedIdx = toolIndex++;
            blockToToolIndex.set(idx, mappedIdx);
            return [
              {
                type: "tool_call_delta",
                index: mappedIdx,
                id: typeof cb.id === "string" ? cb.id : null,
                name: typeof cb.name === "string" ? cb.name : null,
                arguments: null,
              },
            ];
          }
          return [];
        }
        case "content_block_delta": {
          const idx = Number(chunk.index ?? 0);
          const delta = chunk.delta as Record<string, unknown> | undefined;
          if (!delta) return [];
          if (delta.type === "text_delta" && typeof delta.text === "string") {
            return [{ type: "content", text: delta.text }];
          }
          if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
            if (openThinking) openThinking.thinking += delta.thinking;
            return [{ type: "reasoning", text: delta.thinking }];
          }
          if (delta.type === "signature_delta" && typeof delta.signature === "string") {
            if (openThinking) openThinking.signature += delta.signature;
            return [];
          }
          if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
            const mappedIdx = blockToToolIndex.get(idx) ?? 0;
            return [{ type: "tool_call_delta", index: mappedIdx, id: null, name: null, arguments: delta.partial_json }];
          }
          return [];
        }
        case "content_block_stop": {
          if (openThinking) {
            const finished = openThinking;
            openThinking = null;
            const raw =
              finished.type === "redacted_thinking"
                ? { type: "redacted_thinking", data: finished.data }
                : { type: "thinking", thinking: finished.thinking, signature: finished.signature };
            return [{ type: "reasoning_block", block: { raw } }];
          }
          return [];
        }
        case "message_delta": {
          const delta = chunk.delta as Record<string, unknown> | undefined;
          const usage = chunk.usage as Record<string, unknown> | undefined;
          const out: CompletionEvent[] = [];
          if (usage && typeof usage.output_tokens === "number") {
            out.push({
              type: "usage",
              usage: { promptTokens, completionTokens: usage.output_tokens, cachedTokens },
            });
          }
          if (typeof delta?.stop_reason === "string") {
            out.push({ type: "finished", reason: delta.stop_reason });
          }
          return out;
        }
        default:
          return [];
      }
    },
  };
}
