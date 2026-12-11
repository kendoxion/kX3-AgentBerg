import crypto from "node:crypto";
import type { CompletionEvent } from "../../shared/types/harness";
import type { ChatTurn, ChatWireStreamParser, WireRequestOptions } from "./sseClient";

const SKIP_SIGNATURE = "skip_thought_signature_validator";

function geminiBudget(effort?: string | null): number {
  switch (effort) {
    case "minimal": return 512;
    case "low": return 1_024;
    case "medium": return 8_192;
    case "high": return 16_384;
    case "xhigh": return 24_576;
    case "max": return 32_768;
    default: return 0;
  }
}

export function geminiStreamUrl(baseUrl: string, model: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, "");
  const cleanModel = model.replace(/^models\//, "");
  return `${cleanBase}/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse`;
}

export function buildGeminiBody(opts: WireRequestOptions): Record<string, unknown> {
  const systemText = opts.turns
    .filter((t) => t.role === "system")
    .map((t) => t.content)
    .join("\n\n");

  const toolNames = new Map<string, string>();
  for (const t of opts.turns) {
    for (const c of t.toolCalls ?? []) toolNames.set(c.id, c.name);
  }

  const contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> = [];
  for (const turn of opts.turns) {
    if (turn.role === "system") continue;
    const parts = turnToGeminiParts(turn, toolNames);
    if (parts.length === 0) continue;
    const role: "user" | "model" = turn.role === "assistant" ? "model" : "user";
    const prev = contents[contents.length - 1];
    if (prev && prev.role === role) prev.parts.push(...parts);
    else contents.push({ role, parts });
  }

  const generationConfig: Record<string, unknown> = {};
  if (opts.reasoningEffort) {
    const includeThoughts = opts.reasoningEffort !== "none";
    if (opts.model.includes("gemini-3")) {
      generationConfig.thinkingConfig = {
        includeThoughts,
        thinkingLevel: opts.reasoningEffort === "minimal" || opts.reasoningEffort === "low" ? "low" : "high",
      };
    } else {
      const rawBudget = geminiBudget(opts.reasoningEffort);
      const budget = opts.model.includes("pro") ? Math.max(128, rawBudget) : Math.min(24_576, rawBudget);
      generationConfig.thinkingConfig = { includeThoughts, thinkingBudget: budget };
    }
  }
  if (opts.imageOutput) {
    generationConfig.responseModalities = ["TEXT", "IMAGE"];
  }

  const body: Record<string, unknown> = { contents, generationConfig };
  if (systemText.trim()) {
    body.systemInstruction = { parts: [{ text: systemText }] };
  }
  if (opts.tools.length > 0) {
    body.tools = [
      {
        functionDeclarations: opts.tools.map((t) => ({
          name: t.name,
          description: t.description,
          parametersJsonSchema: t.parameters,
        })),
      },
    ];
  }
  return body;
}

function turnToGeminiParts(turn: ChatTurn, toolNames: Map<string, string>): Array<Record<string, unknown>> {
  const parts: Array<Record<string, unknown>> = [];
  if (turn.role === "tool") {
    const id = turn.toolCallId ?? "";
    parts.push({
      functionResponse: { id, name: toolNames.get(id) ?? "tool", response: { result: turn.content } },
    });
    return parts;
  }
  if (turn.content.trim()) parts.push({ text: turn.content });
  for (const url of turn.imageUrls ?? []) {
    const m = url.match(/^data:([^;]+);base64,(.+)$/);
    if (m) parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
    else parts.push({ text: url });
  }
  for (const call of turn.toolCalls ?? []) {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(call.arguments || "{}") as Record<string, unknown>;
    } catch {
      args = {};
    }
    parts.push({
      functionCall: { id: call.id, name: call.name, args },
      thoughtSignature: call.signature ?? SKIP_SIGNATURE,
    });
  }
  return parts;
}

export function createGeminiStreamParser(): ChatWireStreamParser {
  let nextCallIndex = 0;

  return {
    push(chunk: Record<string, unknown>): CompletionEvent[] {
      const feedback = chunk.promptFeedback as Record<string, unknown> | undefined;
      if (typeof feedback?.blockReason === "string") {
        throw new Error(`Blocked by Gemini: ${feedback.blockReason}`);
      }
      const events: CompletionEvent[] = [];
      const candidates = Array.isArray(chunk.candidates) ? chunk.candidates : [];
      const cand = candidates[0] as Record<string, unknown> | undefined;
      const content = cand?.content as Record<string, unknown> | undefined;
      const parts = Array.isArray(content?.parts) ? (content.parts as Array<Record<string, unknown>>) : [];

      for (const part of parts) {
        if (typeof part.text === "string" && part.text) {
          events.push(part.thought === true ? { type: "reasoning", text: part.text } : { type: "content", text: part.text });
        }
        const inline = part.inlineData as Record<string, unknown> | undefined;
        if (typeof inline?.data === "string" && typeof inline?.mimeType === "string") {
          events.push({ type: "image", dataUrl: `data:${inline.mimeType};base64,${inline.data}` });
        }
        const fc = part.functionCall as Record<string, unknown> | undefined;
        if (fc && typeof fc.name === "string") {
          events.push({
            type: "tool_call_delta",
            index: nextCallIndex++,
            id: typeof fc.id === "string" ? fc.id : `gemini_${crypto.randomUUID().slice(0, 8)}`,
            name: fc.name,
            arguments: JSON.stringify(fc.args ?? {}),
            signature: typeof part.thoughtSignature === "string" ? part.thoughtSignature : null,
          });
        }
      }

      const usage = chunk.usageMetadata as Record<string, unknown> | undefined;
      if (usage && typeof usage.promptTokenCount === "number") {
        events.push({
          type: "usage",
          usage: {
            promptTokens: Number(usage.promptTokenCount ?? 0),
            completionTokens: Number(usage.candidatesTokenCount ?? 0) + Number(usage.thoughtsTokenCount ?? 0),
            cachedTokens: Number(usage.cachedContentTokenCount ?? 0),
          },
        });
      }

      if (typeof cand?.finishReason === "string" && cand.finishReason) {
        events.push({ type: "finished", reason: cand.finishReason });
      }
      return events;
    },
  };
}
