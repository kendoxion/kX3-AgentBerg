import type { CompletionEvent } from "../../shared/types/harness";
import type { ChatTurn, ChatWireStreamParser, WireRequestOptions } from "./sseClient";

export function buildOpenAiResponsesBody(opts: WireRequestOptions): Record<string, unknown> {
  const instructions = opts.turns
    .filter((t) => t.role === "system")
    .map((t) => t.content)
    .join("\n\n");

  const input: Array<Record<string, unknown>> = [];
  for (const turn of opts.turns) {
    if (turn.role === "system") continue;
    input.push(...turnToInputItems(turn));
  }

  const body: Record<string, unknown> = {
    model: opts.model,
    stream: true,
    store: false,
    input,
  };
  if (instructions.trim()) body.instructions = instructions;

  if (opts.tools.length > 0 || opts.imageOutput) {
    body.tool_choice = "auto";
    const tools: Array<Record<string, unknown>> = [];
    if (opts.imageOutput) tools.push({ type: "image_generation" });
    for (const t of opts.tools) {
      tools.push({ type: "function", name: t.name, description: t.description, parameters: t.parameters, strict: false });
    }
    body.tools = tools;
  }

  if (opts.reasoningEffort && opts.reasoningEffort !== "none") {
    body.reasoning = { effort: opts.reasoningEffort, summary: "auto" };
    body.include = ["reasoning.encrypted_content"];
  }

  return body;
}

function turnToInputItems(turn: ChatTurn): Array<Record<string, unknown>> {
  if (turn.role === "tool") {
    return [{ type: "function_call_output", call_id: turn.toolCallId ?? "", output: turn.content }];
  }
  if (turn.role === "user") {
    const content: Array<Record<string, unknown>> = [];
    if (turn.content) content.push({ type: "input_text", text: turn.content });
    for (const url of turn.imageUrls ?? []) content.push({ type: "input_image", image_url: url });
    return [{ type: "message", role: "user", content }];
  }
  const items: Array<Record<string, unknown>> = [];
  for (const b of turn.reasoningBlocks ?? []) {
    if (!b.anchor) items.push(b.raw);
  }
  if (turn.content) {
    items.push({ type: "message", role: "assistant", content: [{ type: "output_text", text: turn.content }] });
  }
  for (const call of turn.toolCalls ?? []) {
    for (const b of turn.reasoningBlocks ?? []) {
      if (b.anchor === call.id) items.push(b.raw);
    }
    items.push({ type: "function_call", call_id: call.id, name: call.name, arguments: call.arguments });
  }
  return items;
}

export function createOpenAiResponsesStreamParser(): ChatWireStreamParser {
  let bodyStarted = false;
  let sawToolCall = false;
  const lateReasoning: Array<Record<string, unknown>> = [];
  const streamedArgs = new Set<number>();

  return {
    push(chunk: Record<string, unknown>): CompletionEvent[] {
      const type = String(chunk.type ?? "");
      switch (type) {
        case "response.output_text.delta":
          bodyStarted = true;
          return typeof chunk.delta === "string" && chunk.delta ? [{ type: "content", text: chunk.delta }] : [];
        case "response.reasoning_summary_text.delta":
        case "response.reasoning_text.delta":
          return typeof chunk.delta === "string" && chunk.delta ? [{ type: "reasoning", text: chunk.delta }] : [];
        case "response.reasoning_summary_part.added":
          return Number(chunk.summary_index ?? 0) > 0 ? [{ type: "reasoning", text: "\n\n" }] : [];
        case "response.output_item.added": {
          const item = chunk.item as Record<string, unknown> | undefined;
          if (!item || item.type !== "function_call") return [];
          bodyStarted = true;
          sawToolCall = true;
          const callId = typeof item.call_id === "string" ? item.call_id : null;
          const out: CompletionEvent[] = lateReasoning.map((r) => ({ type: "reasoning_block", block: { raw: r, anchor: callId } }));
          lateReasoning.length = 0;
          out.push({
            type: "tool_call_delta",
            index: Number(chunk.output_index ?? 0),
            id: callId,
            name: typeof item.name === "string" ? item.name : null,
            arguments: null,
          });
          return out;
        }
        case "response.function_call_arguments.delta": {
          const idx = Number(chunk.output_index ?? 0);
          if (typeof chunk.delta !== "string") return [];
          streamedArgs.add(idx);
          return [{ type: "tool_call_delta", index: idx, id: null, name: null, arguments: chunk.delta }];
        }
        case "response.output_item.done": {
          const item = chunk.item as Record<string, unknown> | undefined;
          const idx = Number(chunk.output_index ?? 0);
          if (!item) return [];
          if (item.type === "reasoning" && typeof item.encrypted_content === "string" && item.encrypted_content) {
            const { id: _drop, ...replayable } = item;
            if (bodyStarted) {
              lateReasoning.push(replayable);
              return [];
            }
            return [{ type: "reasoning_block", block: { raw: replayable } }];
          }
          if (item.type === "image_generation_call" && typeof item.result === "string" && item.result) {
            return [{ type: "image", dataUrl: `data:image/png;base64,${item.result}` }];
          }
          if (item.type === "function_call" && typeof item.arguments === "string" && item.arguments && !streamedArgs.has(idx)) {
            return [{ type: "tool_call_delta", index: idx, id: null, name: null, arguments: item.arguments }];
          }
          return [];
        }
        case "response.completed":
        case "response.incomplete": {
          const response = chunk.response as Record<string, unknown> | undefined;
          const usage = response?.usage as Record<string, unknown> | undefined;
          const out: CompletionEvent[] = [];
          if (usage && typeof usage.input_tokens === "number" && typeof usage.output_tokens === "number") {
            const details = usage.input_tokens_details as Record<string, unknown> | undefined;
            out.push({
              type: "usage",
              usage: {
                promptTokens: usage.input_tokens,
                completionTokens: usage.output_tokens,
                cachedTokens: typeof details?.cached_tokens === "number" ? details.cached_tokens : 0,
              },
            });
          }
          const reason = sawToolCall ? "tool_calls" : type === "response.incomplete" ? "length" : "stop";
          out.push({ type: "finished", reason });
          return out;
        }
        case "response.failed": {
          const response = chunk.response as Record<string, unknown> | undefined;
          const err = response?.error as Record<string, unknown> | undefined;
          throw new Error(typeof err?.message === "string" ? err.message : "Response failed");
        }
        default:
          return [];
      }
    },
  };
}
