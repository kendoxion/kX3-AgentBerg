import katex from "katex";
import { marked, Renderer } from "marked";

export interface FileLinkTarget {
  localPath: string;
  line: number | null;
}

/** Convert a local file URL into a Windows path and its optional #L line anchor. */
export function parseFileLinkTarget(href: string): FileLinkTarget | null {
  if (!href.startsWith("file:///")) return null;

  let encodedPath = href.slice("file:///".length);
  let line: number | null = null;
  const anchor = encodedPath.match(/#L(\d+)(?:-L\d+)?$/i);
  if (anchor) {
    line = Number(anchor[1]);
    encodedPath = encodedPath.slice(0, anchor.index);
  }

  try {
    const localPath = decodeURIComponent(encodedPath).replace(/\//g, "\\");
    return localPath ? { localPath, line } : null;
  } catch {
    return null;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replace(/`/g, "&#96;");
}

function findFenceEnd(
  source: string,
  from: number,
  fenceChar: string,
  fenceLength: number,
  quoteDepth: number,
  startsListItem: boolean,
): number {
  const quotePrefix = `(?:[ \\t]{0,3}>[ \\t]?){${quoteDepth}}`;
  const indentLimit = startsListItem ? 6 : 3;
  const close = new RegExp(`^${quotePrefix}[ \\t]{0,${indentLimit}}${fenceChar}{${fenceLength},}[ \\t]*(?:\\r?\\n|$)`, "gm");
  close.lastIndex = from;
  const match = close.exec(source);
  return match ? close.lastIndex : source.length;
}

function protectCode(source: string, token: (kind: string) => string): { source: string; restore: Map<string, string> } {
  const restore = new Map<string, string>();
  let protectedSource = "";
  let cursor = 0;
  const openingFence = /^((?:[ \t]{0,3}>[ \t]?)*)[ \t]{0,3}(?:([-+*]|\d+[.)])[ \t]+)?(`{3,}|~{3,})[^\r\n]*(?:\r?\n|$)/gm;

  for (const opening of source.matchAll(openingFence)) {
    const start = opening.index ?? 0;
    if (start < cursor) continue;
    const fence = opening[3];
    const quoteDepth = (opening[1].match(/>/g) ?? []).length;
    const end = findFenceEnd(source, start + opening[0].length, fence[0], fence.length, quoteDepth, Boolean(opening[2]));
    protectedSource += source.slice(cursor, start);
    const placeholder = token("CODE");
    restore.set(placeholder, source.slice(start, end));
    protectedSource += placeholder;
    cursor = end;
    openingFence.lastIndex = end;
  }
  protectedSource += source.slice(cursor);

  // CommonMark code spans use equal length backtick runs as delimiters. This
  // scanner also handles delimiters containing shorter backtick runs.
  let inlineSafe = "";
  cursor = 0;
  while (cursor < protectedSource.length) {
    const open = protectedSource.indexOf("`", cursor);
    if (open < 0) {
      inlineSafe += protectedSource.slice(cursor);
      break;
    }
    let openEnd = open + 1;
    while (protectedSource[openEnd] === "`") openEnd++;
    const runLength = openEnd - open;
    let searchAt = openEnd;
    let closeStart = -1;
    let closeEnd = -1;
    while (searchAt < protectedSource.length) {
      const candidate = protectedSource.indexOf("`", searchAt);
      if (candidate < 0) break;
      let candidateEnd = candidate + 1;
      while (protectedSource[candidateEnd] === "`") candidateEnd++;
      if (candidateEnd - candidate === runLength) {
        closeStart = candidate;
        closeEnd = candidateEnd;
        break;
      }
      searchAt = candidateEnd;
    }
    if (closeStart < 0) {
      inlineSafe += protectedSource.slice(cursor, openEnd);
      cursor = openEnd;
      continue;
    }
    inlineSafe += protectedSource.slice(cursor, open);
    const placeholder = token("CODE");
    restore.set(placeholder, protectedSource.slice(open, closeEnd));
    inlineSafe += placeholder;
    cursor = closeEnd;
  }
  return { source: inlineSafe, restore };
}

function sanitizeRenderedHtml(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/\s+on[a-z][\w:-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

function sanitizeRawHtml(text: string): string {
  return text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/\s+on[a-z][\w:-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

export interface SplitMarkdownBlocks {
  stableBlocks: string[];
  tailBlock: string;
}

/**
 * Split streaming markdown into completed top-level blocks and the active tail block.
 * Never splits inside an open fenced code block (``` / ~~~) or open $$ display-math block,
 * allowing completed blocks to stay memoized at O(1) while only the tail re-parses.
 */
export function splitStableMarkdownBlocks(md: string): SplitMarkdownBlocks {
  if (!md) return { stableBlocks: [], tailBlock: "" };

  const lines = md.split("\n");
  const blocks: string[] = [];
  let current: string[] = [];

  let fenceChar: string | null = null;
  let fenceLen = 0;
  let fenceQuoteDepth = 0;
  let fenceStartsList = false;
  let inDisplayMath = false;

  const openingFenceRe = /^((?:[ \t]{0,3}>[ \t]?)*)[ \t]{0,3}(?:([-+*]|\d+[.)])[ \t]+)?(`{3,}|~{3,})[^\r\n]*$/;

  const flushCurrent = () => {
    const joined = current.join("\n").trimEnd();
    if (joined.trim().length > 0) {
      blocks.push(joined);
    }
    current = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const clean = line.endsWith("\r") ? line.slice(0, -1) : line;

    if (fenceChar) {
      current.push(line);
      const quotePrefix = `(?:[ \\t]{0,3}>[ \\t]?){${fenceQuoteDepth}}`;
      const indentLimit = fenceStartsList ? 6 : 3;
      const closeRe = new RegExp(`^${quotePrefix}[ \\t]{0,${indentLimit}}${fenceChar}{${fenceLen},}[ \\t]*$`);
      if (closeRe.test(clean)) {
        fenceChar = null;
        fenceLen = 0;
        fenceQuoteDepth = 0;
        fenceStartsList = false;
      }
      continue;
    }

    if (inDisplayMath) {
      current.push(line);
      if (/^[ \t]*\$\$[ \t]*$/.test(clean)) {
        inDisplayMath = false;
      }
      continue;
    }

    const fenceMatch = clean.match(openingFenceRe);
    if (fenceMatch) {
      fenceChar = fenceMatch[3][0];
      fenceLen = fenceMatch[3].length;
      fenceQuoteDepth = (fenceMatch[1].match(/>/g) ?? []).length;
      fenceStartsList = Boolean(fenceMatch[2]);
      current.push(line);
      continue;
    }

    if (/^[ \t]*\$\$[ \t]*$/.test(clean)) {
      inDisplayMath = true;
      current.push(line);
      continue;
    }

    if (clean.trim().length === 0) {
      if (current.length > 0) {
        flushCurrent();
      }
      continue;
    }

    current.push(line);
  }

  // If the stream ends right after a blank line (current is empty), keep the last block in tailBlock
  // unless we want completed blocks frozen. Actually if current is empty and we have blocks,
  // all blocks are already closed by a trailing blank line, so tailBlock is "".
  if (current.length > 0) {
    const tail = current.join("\n");
    return { stableBlocks: blocks, tailBlock: tail };
  }

  return { stableBlocks: blocks, tailBlock: "" };
}

/** Render markdown while keeping math/mark transforms out of code and raw HTML inert. */
export function renderMarkdownWithKatex(md: string): string {
  let nonce = 0;
  let prefix = "\uE000KX3_0_";
  while (md.includes(prefix)) prefix = `\uE000KX3_${++nonce}_`;
  let tokenIndex = 0;
  const nextToken = (kind: string) => `${prefix}${kind}_${tokenIndex++}\uE001`;

  const protectedCode = protectCode(md, nextToken);
  const trustedMarkup = new Map<string, string>();
  let processed = protectedCode.source;

  const addMath = (expr: string, displayMode: boolean): string => {
    const marker = nextToken("MATH");
    let rendered: string;
    try {
      const math = katex.renderToString(expr.trim(), { displayMode, throwOnError: false });
      rendered = displayMode ? `<span class="kx-math-display">${math}</span>` : math;
    } catch {
      rendered = escapeHtml(displayMode ? `$$${expr}$$` : `$${expr}$`);
    }
    trustedMarkup.set(marker, rendered);
    return marker;
  };

  processed = processed.replace(/\$\$([\s\S]+?)\$\$/g, (_match, expr: string) => addMath(expr, true));
  processed = processed.replace(/(^|[^\\$])\$([^\n$]+?)\$/g, (match, before: string, expr: string) => {
    if (/^\d/.test(expr.trim()) && expr.trim().length < 5) return match;
    return `${before}${addMath(expr, false)}`;
  });
  processed = processed.replace(/==([^=\n]+)==/g, (_match, text: string) => {
    const marker = nextToken("MARK");
    trustedMarkup.set(marker, `<mark>${escapeHtml(text)}</mark>`);
    return marker;
  });

  for (const [placeholder, originalCode] of protectedCode.restore) {
    processed = processed.split(placeholder).join(originalCode);
  }

  const renderer = new Renderer();
  renderer.html = ({ text }) => escapeHtml(sanitizeRawHtml(text));
  renderer.code = ({ text, lang }) => {
    const language = (lang ?? "").trim().split(/[\s,]+/)[0] || "text";
    const code = text.endsWith("\n") ? text : `${text}\n`;
    return `<div class="kx-code-block"><div class="kx-code-header"><span class="kx-code-language">${escapeHtml(language)}</span><button type="button" class="kx-code-copy" data-kx-copy-code="true" aria-label="Copy code">Copy</button></div><pre><code class="language-${escapeAttribute(language)}">${escapeHtml(code)}</code></pre></div>\n`;
  };

  let html = marked.parse(processed, { gfm: true, breaks: true, renderer }) as string;
  for (const [placeholder, markup] of trustedMarkup) {
    html = html.split(placeholder).join(markup);
  }
  return sanitizeRenderedHtml(html);
}
