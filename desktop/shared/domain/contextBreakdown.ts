/**
 * Live Context Window Breakdown & Accurate Prompt Cache Telemetry.
 *
 * Ported & fixed from Aether's ContextBreakdown.kt + CacheUsage.kt:
 *  - Fix #1: Counts reasoning traces AND image attachments (~1,200 tok/img) rather than
 *    silently omitting them from the radial meter.
 *  - Fix #2: Uses Math.ceil aggregation so fractional slices do not vanish.
 *  - Fix #3: Fixes Aether's CacheUsage cost bug where `cached > 0` skipped uncached input
 *    and cache-write costs; total cost now sums cachedRead + uncachedInput + cacheWrite.
 */

import type { Attachment, MessageEntity } from "../types/entities";

export type ContextSliceKind =
  | "system"
  | "tools_mcp"
  | "user"
  | "assistant"
  | "tool_results"
  | "reasoning"
  | "attachments";

export interface ContextSlice {
  kind: ContextSliceKind;
  labelEn: string;
  labelRu: string;
  tokens: number;
  color: string;
}

export type ContextHintKind = "NEAR_LIMIT" | "TOOL_RESULTS" | "MCP_TOOLS" | "REASONING";

export interface ContextHint {
  kind: ContextHintKind;
  tokens: number;
  detail?: string;
}

export interface ContextBreakdownResult {
  usedTokens: number;
  reportedPromptTokens: number;
  limitTokens: number;
  fraction: number;
  slices: ContextSlice[];
  hints: ContextHint[];
  cacheSummary: CacheTelemetrySummary;
  compactedCount: number;
}

export interface CacheTelemetrySummary {
  totalInput: number;
  totalCached: number;
  totalOutput: number;
  hitRatePct: number | null;
  hitLabel: string;
  totalCostUsd: number | null;
}

const IMAGE_TOKENS_ESTIMATE = 1200;
const FILE_ATTACHMENT_TOKENS_ESTIMATE = 350;

function estimateTokens(chars: number): number {
  return chars <= 0 ? 0 : Math.ceil(chars / 3.8);
}

export function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}K`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1)}K`;
  return String(Math.max(0, Math.round(n)));
}

/**
 * Computes accurate cache read + uncached input + cache write cost (in USD) for a turn.
 * Unlike Aether's CacheUsage.kt, uncached tokens are ALWAYS billed alongside cached reads.
 */
export function computeTurnInputCostUsd(input: {
  inputTokens: number;
  cachedTokens: number;
  cacheWriteTokens?: number;
  pricePerMillionInput: number;
  pricePerMillionCacheRead: number;
  pricePerMillionCacheWrite?: number;
}): number {
  const total = Math.max(0, input.inputTokens);
  const cached = Math.min(total, Math.max(0, input.cachedTokens));
  const writes = Math.min(total - cached, Math.max(0, input.cacheWriteTokens ?? 0));
  const uncached = Math.max(0, total - cached - writes);
  const writeRate = input.pricePerMillionCacheWrite ?? input.pricePerMillionInput;
  return (
    (cached * input.pricePerMillionCacheRead +
      writes * writeRate +
      uncached * input.pricePerMillionInput) /
    1_000_000
  );
}

export function computeContextBreakdown(params: {
  messages: MessageEntity[];
  modelContextLimit: number;
  mcpToolCount?: number;
  baseSystemTokens?: number;
}): ContextBreakdownResult {
  const limitTokens = Math.max(4096, params.modelContextLimit || 128_000);
  const messages = params.messages;

  // Respect latest compaction boundary when estimating active context window
  let startIdx = 0;
  let compactedCount = 0;
  for (let i = 0; i < messages.length; i++) {
    if (messages[i].role === "COMPACTION") {
      startIdx = i;
      compactedCount++;
    }
  }
  const activeMessages = messages.slice(startIdx);

  let userChars = 0;
  let assistantChars = 0;
  let toolResultChars = 0;
  let reasoningChars = 0;
  let attachmentTokens = 0;
  let largestToolTokens = 0;

  for (const m of activeMessages) {
    if (m.role === "USER") {
      userChars += m.content.length;
    } else if (m.role === "ASSISTANT") {
      assistantChars += m.content.length + (m.toolCallsJson?.length ?? 0);
      if (m.reasoning) reasoningChars += m.reasoning.length;
    } else if (m.role === "TOOL") {
      toolResultChars += m.content.length;
      const t = estimateTokens(m.content.length);
      if (t > largestToolTokens) largestToolTokens = t;
    } else if (m.role === "COMPACTION") {
      assistantChars += m.content.length;
    }

    if (m.attachmentsJson) {
      try {
        const atts = JSON.parse(m.attachmentsJson) as Attachment[];
        for (const a of atts) {
          attachmentTokens += a.mimeType?.startsWith("image/")
            ? IMAGE_TOKENS_ESTIMATE
            : FILE_ATTACHMENT_TOKENS_ESTIMATE;
        }
      } catch {
        // ignore malformed attachment metadata
      }
    }
  }

  const systemTokens = params.baseSystemTokens ?? 1800;
  const toolsTokens = 1600 + (params.mcpToolCount ?? 0) * 145;
  const userTokens = estimateTokens(userChars);
  const assistantTokens = estimateTokens(assistantChars);
  const toolResultTokens = estimateTokens(toolResultChars);
  const reasoningTokens = estimateTokens(reasoningChars);

  const slices: ContextSlice[] = (
    [
      { kind: "system", labelEn: "System & Rules", labelRu: "Система и правила", tokens: systemTokens, color: "#94A3B8" },
      { kind: "tools_mcp", labelEn: "Tools & MCP", labelRu: "Инструменты и MCP", tokens: toolsTokens, color: "#A855F7" },
      { kind: "user", labelEn: "User Prompts", labelRu: "Запросы", tokens: userTokens, color: "#38BDF8" },
      { kind: "assistant", labelEn: "Assistant", labelRu: "Ответы модели", tokens: assistantTokens, color: "#EC4899" },
      { kind: "tool_results", labelEn: "Tool Outputs", labelRu: "Выводы тулов", tokens: toolResultTokens, color: "#F59E0B" },
      { kind: "reasoning", labelEn: "Thoughts", labelRu: "Размышления", tokens: reasoningTokens, color: "#34D399" },
      { kind: "attachments", labelEn: "Vision / Files", labelRu: "Изображения / файлы", tokens: attachmentTokens, color: "#FB7185" },
    ] satisfies ContextSlice[]
  ).filter((s) => s.tokens > 0);

  const estimatedTotal = slices.reduce((acc, s) => acc + s.tokens, 0);

  // Aggregate real provider usage telemetry across the chat
  let totalInput = 0;
  let totalCached = 0;
  let totalOutput = 0;
  let totalCost = 0;
  let hasCost = false;
  let latestPrompt = 0;

  for (const m of messages) {
    if (m.promptTokens && m.promptTokens > 0) {
      totalInput += m.promptTokens;
      latestPrompt = m.promptTokens;
    }
    if (m.cachedTokens && m.cachedTokens > 0) {
      totalCached += Math.min(m.cachedTokens, m.promptTokens ?? m.cachedTokens);
    }
    if (m.completionTokens && m.completionTokens > 0) {
      totalOutput += m.completionTokens;
    }
    if (typeof m.costUsd === "number" && Number.isFinite(m.costUsd) && m.costUsd >= 0) {
      totalCost += m.costUsd;
      hasCost = true;
    }
  }

  const usedTokens = Math.max(latestPrompt, estimatedTotal);
  const fraction = Math.min(1, Math.max(0, usedTokens / limitTokens));

  const hitRatePct =
    totalInput > 0 ? Math.min(100, Math.round((totalCached / totalInput) * 1000) / 10) : null;
  const hitLabel =
    hitRatePct === null
      ? "Cache n/a"
      : totalCached === 0
        ? "Cache missed"
        : `Cache hit · ${hitRatePct}%`;

  const hints: ContextHint[] = [];
  if (fraction >= 0.8) {
    hints.push({ kind: "NEAR_LIMIT", tokens: usedTokens });
  }
  const safeTotal = Math.max(1, estimatedTotal);
  if (toolResultTokens >= 1500 && toolResultTokens / safeTotal >= 0.3) {
    hints.push({ kind: "TOOL_RESULTS", tokens: toolResultTokens });
  }
  if (toolsTokens >= 3500 && toolsTokens / safeTotal >= 0.2) {
    hints.push({ kind: "MCP_TOOLS", tokens: toolsTokens });
  }
  if (reasoningTokens >= 3000 && reasoningTokens / safeTotal >= 0.25) {
    hints.push({ kind: "REASONING", tokens: reasoningTokens });
  }

  return {
    usedTokens,
    reportedPromptTokens: latestPrompt,
    limitTokens,
    fraction,
    slices,
    hints,
    compactedCount,
    cacheSummary: {
      totalInput,
      totalCached,
      totalOutput,
      hitRatePct,
      hitLabel,
      totalCostUsd: hasCost ? totalCost : null,
    },
  };
}
