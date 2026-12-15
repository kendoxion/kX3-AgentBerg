import type { CompletionEvent } from "../../shared/types/harness";
import type { ChatTurn, ChatWireStreamParser, WireRequestOptions } from "./sseClient";
import { PerplexityCitationsCollector } from "./wirePerplexity";

const COST_KEYS = ["cost", "total_cost", "cost_usd", "estimated_cost"];

export function buildOpenAiChatBody(opts: WireRequestOptions, isDeepSeek = false): Record<string, unknown> {
  // Per DeepSeek & OpenAI-compatible reasoning specs, replay `reasoning_content` ONLY on
  // assistant tool-call turns that belong to the CURRENT user turn (after the last user message).
  let lastUserIdx = -1;
  for (let i = opts.turns.length - 1; i >= 0; i--) {
    if (opts.turns[i].role === "user") {
      lastUserIdx = i;
      break;
    }
  }

  const messages = opts.turns.map((turn, idx) =>
    formatOpenAiMessage(
      turn,
      Boolean(opts.explicitCaching && turn.cacheBreakpoint),
      idx > lastUserIdx,
      isDeepSeek,
    ),
  );

  const body: Record<string, unknown> = {
    model: opts.model,
    stream: opts.disableStreaming ? false : true,
    messages,
  };

  if (!opts.disableStreaming && !opts.omitStreamOptions) {
    body.stream_options = { include_usage: true };
  }

  if (opts.reasoningEffort && opts.reasoningEffort !== "none" && !isDeepSeek && !opts.omitReasoningEffort) {
    body.reasoning_effort = opts.reasoningEffort;
  }

  if (opts.imageOutput && !opts.omitModalities) {
    body.modalities = ["image", "text"];
  }

  if (opts.sampling) {
    if (typeof opts.sampling.temperature === "number") body.temperature = opts.sampling.temperature;
    if (typeof opts.sampling.topP === "number") body.top_p = opts.sampling.topP;
    if (typeof opts.sampling.minP === "number") body.min_p = opts.sampling.minP;
    if (typeof opts.sampling.repetitionPenalty === "number") body.repetition_penalty = opts.sampling.repetitionPenalty;
    if (typeof opts.sampling.maxTokens === "number" && opts.sampling.maxTokens > 0) body.max_tokens = opts.sampling.maxTokens;
    if (Array.isArray(opts.sampling.stop) && opts.sampling.stop.length > 0) body.stop = opts.sampling.stop;
  }

  if (opts.tools.length > 0 && !opts.omitTools) {
    body.tools = opts.tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
  }

  return body;
}

function formatOpenAiMessage(
  turn: ChatTurn,
  markCache: boolean,
  inActiveUserTurn: boolean,
  isDeepSeek: boolean,
): Record<string, unknown> {
  const msg: Record<string, unknown> = { role: turn.role };

  if (turn.role === "tool") {
    msg.tool_call_id = turn.toolCallId ?? "";
    msg.content = turn.content;
    return msg;
  }

  const images = turn.imageUrls ?? [];
  if (images.length > 0 || (markCache && turn.content.length > 0)) {
    const parts: Array<Record<string, unknown>> = [];
    if (turn.content.length > 0) {
      const textPart: Record<string, unknown> = { type: "text", text: turn.content };
      if (markCache && images.length === 0) textPart.cache_control = { type: "ephemeral" };
      parts.push(textPart);
    }
    images.forEach((url, idx) => {
      const imgPart: Record<string, unknown> = { type: "image_url", image_url: { url } };
      if (markCache && idx === images.length - 1) imgPart.cache_control = { type: "ephemeral" };
      parts.push(imgPart);
    });
    msg.content = parts;
  } else {
    msg.content = turn.content;
  }

  if (turn.role === "assistant" && turn.toolCalls && turn.toolCalls.length > 0) {
    msg.tool_calls = turn.toolCalls.map((c) => ({
      id: c.id,
      type: "function",
      function: { name: c.name, arguments: c.arguments },
    }));
    // Replay reasoning_content for ALL reasoning models (DeepSeek R1/V3-Reasoner, QwQ,
    // Kimi Thinking, GLM-Z1 via DeepSeek direct, OpenRouter, vLLM, SiliconFlow, Ollama)
    // during active tool-call loops, while omitting it on earlier user turns.
    if (turn.reasoning && (inActiveUserTurn || isDeepSeek)) {
      msg.reasoning_content = turn.reasoning;
    }
  }

  if (turn.role === "assistant" && turn.reasoningBlocks && turn.reasoningBlocks.length > 0) {
    msg.reasoning_details = turn.reasoningBlocks.map((b) => b.raw);
  }

  return msg;
}

export function createOpenAiStreamParser(): ChatWireStreamParser {
  const citations = new PerplexityCitationsCollector();

  return {
    push(chunk: Record<string, unknown>): CompletionEvent[] {
      citations.ingest(chunk);
      const events: CompletionEvent[] = [];

      const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
      const choice = choices[0] as Record<string, unknown> | undefined;
      if (choice) {
        const delta = (choice.delta ?? choice.message) as Record<string, unknown> | undefined;
        if (delta) {
          const reasoningText =
            typeof delta.reasoning_content === "string" && delta.reasoning_content
              ? delta.reasoning_content
              : typeof delta.reasoning === "string" && delta.reasoning
                ? delta.reasoning
                : null;
          if (reasoningText) events.push({ type: "reasoning", text: reasoningText });

          if (Array.isArray(delta.reasoning_details)) {
            for (const detail of delta.reasoning_details) {
              if (detail && typeof detail === "object") {
                events.push({ type: "reasoning_block", block: { raw: detail as Record<string, unknown> } });
              }
            }
          }

          if (typeof delta.content === "string" && delta.content) {
            events.push({ type: "content", text: delta.content });
          } else if (Array.isArray(delta.content)) {
            for (const part of delta.content as Array<Record<string, unknown>>) {
              if (typeof part?.text === "string" && part.text) {
                events.push({ type: "content", text: part.text });
              }
              const imgUrl = (part?.image_url as Record<string, unknown>)?.url ?? part?.image_url ?? part?.url;
              if (typeof imgUrl === "string") events.push({ type: "image", dataUrl: imgUrl });
              else if (typeof part?.b64_json === "string") {
                events.push({ type: "image", dataUrl: `data:image/png;base64,${part.b64_json}` });
              }
            }
          }

          if (Array.isArray(delta.images)) {
            for (const img of delta.images as Array<Record<string, unknown>>) {
              const url = (img?.image_url as Record<string, unknown>)?.url ?? img?.url;
              if (typeof url === "string") events.push({ type: "image", dataUrl: url });
            }
          }

          if (Array.isArray(delta.tool_calls)) {
            (delta.tool_calls as Array<Record<string, unknown>>).forEach((call, pos) => {
              const fn = call.function as Record<string, unknown> | undefined;
              events.push({
                type: "tool_call_delta",
                index: typeof call.index === "number" ? call.index : pos,
                id: typeof call.id === "string" ? call.id : null,
                name: typeof fn?.name === "string" ? fn.name : null,
                arguments:
                  typeof fn?.arguments === "string"
                    ? fn.arguments
                    : fn?.arguments != null
                      ? JSON.stringify(fn.arguments)
                      : null,
              });
            });
          }
        }

        if (typeof choice.finish_reason === "string" && choice.finish_reason) {
          const citeMd = citations.flushMarkdown();
          if (citeMd) events.push({ type: "content", text: citeMd });
          events.push({ type: "finished", reason: choice.finish_reason });
        }
      }

      const usage = chunk.usage as Record<string, unknown> | undefined;
      if (usage && typeof usage.prompt_tokens === "number" && typeof usage.completion_tokens === "number") {
        const promptDetails = usage.prompt_tokens_details as Record<string, unknown> | undefined;
        const cached =
          (typeof promptDetails?.cached_tokens === "number" ? promptDetails.cached_tokens : undefined) ??
          (typeof usage.prompt_cache_hit_tokens === "number" ? usage.prompt_cache_hit_tokens : undefined) ??
          (typeof usage.cache_read_input_tokens === "number" ? usage.cache_read_input_tokens : undefined) ??
          0;
        let costUsd: number | null = null;
        for (const k of COST_KEYS) {
          const val = usage[k];
          if (typeof val === "number" && val >= 0) {
            costUsd = val;
            break;
          }
        }
        events.push({
          type: "usage",
          usage: { promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens, cachedTokens: cached, costUsd },
        });
      }

      return events;
    },
  };
}
