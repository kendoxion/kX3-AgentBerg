import type { CompletionEvent } from "../../shared/types/harness";
import type { ChatTurn, ChatWireStreamParser, WireRequestOptions } from "./sseClient";

interface PerplexitySource {
  title: string;
  url: string;
  date?: string;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
}

export class PerplexityCitationsCollector {
  private readonly sources = new Map<string, PerplexitySource>();
  private readonly related = new Set<string>();
  private flushed = false;

  ingest(chunk: Record<string, unknown>): void {
    if (Array.isArray(chunk.search_results)) {
      for (const item of chunk.search_results as Array<Record<string, unknown>>) {
        const url = typeof item?.url === "string" ? item.url.trim() : "";
        if (!url) continue;
        const title = typeof item.title === "string" && item.title.trim() ? item.title.trim() : hostOf(url);
        const date = typeof item.date === "string" && item.date.trim() ? item.date.trim() : undefined;
        this.sources.set(url, { title, url, date });
      }
    }
    if (Array.isArray(chunk.citations)) {
      for (const item of chunk.citations) {
        const url = typeof item === "string" ? item.trim() : "";
        if (url && !this.sources.has(url)) {
          this.sources.set(url, { title: hostOf(url), url });
        }
      }
    }
    if (Array.isArray(chunk.related_questions)) {
      for (const item of chunk.related_questions) {
        const q = typeof item === "string" ? item.trim() : "";
        if (q) this.related.add(q);
      }
    }
  }

  flushMarkdown(): string | null {
    if (this.flushed) return null;
    this.flushed = true;
    if (this.sources.size === 0 && this.related.size === 0) return null;

    const lines: string[] = [];
    if (this.sources.size > 0) {
      lines.push("\n\n---\n**Sources**");
      let idx = 1;
      for (const src of this.sources.values()) {
        const safeTitle = src.title.replace(/\[/g, "(").replace(/\]/g, ")");
        const datePart = src.date ? ` *(${src.date})*` : "";
        lines.push(`${idx++}. [${safeTitle}](${src.url})${datePart}`);
      }
    }
    if (this.related.size > 0) {
      lines.push("\n**Related questions**");
      for (const q of Array.from(this.related).slice(0, 4)) {
        lines.push(`- ${q}`);
      }
    }
    return lines.join("\n") + "\n";
  }
}

export function buildPerplexityBody(opts: WireRequestOptions): Record<string, unknown> {
  const normalized: ChatTurn[] = [];
  for (const turn of opts.turns) {
    // Perplexity rejects role="tool": fold tool output cleanly into user turn
    const mapped: ChatTurn = turn.role === "tool" ? { role: "user", content: turn.content } : turn;
    if (!mapped.content.trim() && !(mapped.imageUrls && mapped.imageUrls.length > 0)) continue;
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === mapped.role && mapped.role !== "system") {
      prev.content = [prev.content, mapped.content].filter(Boolean).join("\n\n");
      prev.imageUrls = [...(prev.imageUrls ?? []), ...(mapped.imageUrls ?? [])];
    } else {
      normalized.push({ ...mapped });
    }
  }

  return {
    model: opts.model,
    stream: true,
    return_related_questions: true,
    messages: normalized.map((t) => {
      if (t.imageUrls && t.imageUrls.length > 0) {
        const content: Array<Record<string, unknown>> = [];
        if (t.content) content.push({ type: "text", text: t.content });
        for (const url of t.imageUrls) content.push({ type: "image_url", image_url: { url } });
        return { role: t.role, content };
      }
      return { role: t.role, content: t.content };
    }),
  };
}

const THINK_OPEN = "<think>";
const THINK_CLOSE = "</think>";

function partialSuffixLength(buf: string, tag: string): number {
  const max = Math.min(buf.length, tag.length - 1);
  for (let len = max; len >= 1; len--) {
    if (buf.endsWith(tag.slice(0, len))) return len;
  }
  return 0;
}

/**
 * Exact port of PerplexityChatWire.kt: chunk-boundary-safe <think>...</think> splitter
 * + clickable Markdown citations/related_questions footer.
 */
export function createPerplexityStreamParser(): ChatWireStreamParser {
  const citations = new PerplexityCitationsCollector();
  let thinkBuffer = "";
  let inThink = false;

  const splitThink = (piece: string): CompletionEvent[] => {
    thinkBuffer += piece;
    const out: CompletionEvent[] = [];
    while (thinkBuffer.length > 0) {
      if (!inThink) {
        const openIdx = thinkBuffer.indexOf(THINK_OPEN);
        if (openIdx >= 0) {
          if (openIdx > 0) out.push({ type: "content", text: thinkBuffer.slice(0, openIdx) });
          thinkBuffer = thinkBuffer.slice(openIdx + THINK_OPEN.length);
          inThink = true;
        } else {
          const keep = partialSuffixLength(thinkBuffer, THINK_OPEN);
          const emitLen = thinkBuffer.length - keep;
          if (emitLen > 0) {
            out.push({ type: "content", text: thinkBuffer.slice(0, emitLen) });
            thinkBuffer = thinkBuffer.slice(emitLen);
          }
          break;
        }
      } else {
        const closeIdx = thinkBuffer.indexOf(THINK_CLOSE);
        if (closeIdx >= 0) {
          if (closeIdx > 0) out.push({ type: "reasoning", text: thinkBuffer.slice(0, closeIdx) });
          thinkBuffer = thinkBuffer.slice(closeIdx + THINK_CLOSE.length);
          inThink = false;
        } else {
          const keep = partialSuffixLength(thinkBuffer, THINK_CLOSE);
          const emitLen = thinkBuffer.length - keep;
          if (emitLen > 0) {
            out.push({ type: "reasoning", text: thinkBuffer.slice(0, emitLen) });
            thinkBuffer = thinkBuffer.slice(emitLen);
          }
          break;
        }
      }
    }
    return out;
  };

  const flushPending = (): CompletionEvent[] => {
    const out: CompletionEvent[] = [];
    if (thinkBuffer.length > 0) {
      out.push(inThink ? { type: "reasoning", text: thinkBuffer } : { type: "content", text: thinkBuffer });
      thinkBuffer = "";
    }
    const md = citations.flushMarkdown();
    if (md) out.push({ type: "content", text: md });
    return out;
  };

  return {
    push(chunk: Record<string, unknown>): CompletionEvent[] {
      citations.ingest(chunk);
      const events: CompletionEvent[] = [];
      const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
      const choice = choices[0] as Record<string, unknown> | undefined;
      const delta = (choice?.delta ?? choice?.message) as Record<string, unknown> | undefined;

      if (typeof delta?.content === "string" && delta.content) {
        events.push(...splitThink(delta.content));
      }
      const usage = chunk.usage as Record<string, unknown> | undefined;
      if (usage && typeof usage.prompt_tokens === "number" && typeof usage.completion_tokens === "number") {
        events.push({
          type: "usage",
          usage: { promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens, cachedTokens: 0 },
        });
      }
      if (typeof choice?.finish_reason === "string" && choice.finish_reason) {
        events.push(...flushPending(), { type: "finished", reason: choice.finish_reason });
      }
      return events;
    },
    flush: flushPending,
  };
}
