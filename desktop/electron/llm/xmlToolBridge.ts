import crypto from "node:crypto";
import type { ToolCall } from "../../shared/types/entities";
import type { ToolSpec } from "../../shared/types/harness";

/**
 * Builds concise XML/JSON-fence tool-calling instructions for uncensored, open-weight,
 * or local models whose API rejects native OpenAI `tools` schemas.
 */
export function buildXmlToolBridgePrompt(tools: ToolSpec[]): string {
  if (tools.length === 0) return "";
  const compact = tools
    .slice(0, 40)
    .map((t) => {
      const props = (t.parameters?.properties as Record<string, unknown> | undefined) ?? {};
      const required = Array.isArray(t.parameters?.required) ? (t.parameters.required as string[]) : [];
      const keys = Object.keys(props)
        .map((k) => (required.includes(k) ? `${k}*` : k))
        .join(", ");
      return `- ${t.name}(${keys}): ${t.description.slice(0, 140)}`;
    })
    .join("\n");

  return [
    "TOOL CALLING PROTOCOL (XML BRIDGE):",
    "To invoke any tool below, output one or more blocks using this EXACT format:",
    "<tool_call>",
    '{"name": "tool_name", "arguments": {"param": "value"}}',
    "</tool_call>",
    "Wait for the tool result before continuing. Available tools (* = required):",
    compact,
  ].join("\n");
}

/**
 * Attempts strict JSON.parse first, then applies targeted lenient repairs for common
 * open-weight / uncensored model syntax quirks (trailing commas, single quotes, raw newlines).
 */
export function parseLenientJson(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const tryParse = (s: string): Record<string, unknown> | null => {
    try {
      const val = JSON.parse(s);
      return val && typeof val === "object" && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };

  const direct = tryParse(trimmed);
  if (direct) return direct;

  // Strip optional markdown code fences inside <tool_call>
  let repaired = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  // Remove trailing commas before } or ]
  repaired = repaired.replace(/,\s*([}\]])/g, "$1");
  // Convert single-quoted object keys/values when double quotes are absent
  if (!repaired.includes('"') && repaired.includes("'")) {
    repaired = repaired.replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, '"$1"');
  } else {
    // Fix single-quoted property keys like {'name': "read_file"}
    repaired = repaired.replace(/([{,]\s*)'([a-zA-Z0-9_-]+)'\s*:/g, '$1"$2":');
  }
  // Escape unescaped literal newlines inside JSON string values
  repaired = repaired.replace(/"([^"\\]*(?:\\.[^"\\]*)*)"/g, (m) => m.replace(/\r?\n/g, "\\n"));

  const second = tryParse(repaired);
  if (second) return second;

  // Last resort: extract outermost {...} substring
  const firstBrace = repaired.indexOf("{");
  const lastBrace = repaired.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return tryParse(repaired.slice(firstBrace, lastBrace + 1));
  }
  return null;
}

export interface ParsedEmulatedTools {
  cleanedText: string;
  toolCalls: ToolCall[];
}

/**
 * Extracts `<tool_call>...</tool_call>` or ```` ```tool_call ... ``` ```` blocks from model text output.
 */
export function extractEmulatedToolCalls(text: string): ParsedEmulatedTools {
  const toolCalls: ToolCall[] = [];
  const patterns = [
    /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi,
    /```(?:tool_call|tool)\s*\n([\s\S]*?)```/gi,
  ];

  let cleaned = text;
  for (const re of patterns) {
    cleaned = cleaned.replace(re, (fullMatch, inner: string) => {
      const obj = parseLenientJson(inner);
      if (!obj || typeof obj.name !== "string" || !obj.name.trim()) {
        return fullMatch;
      }
      const rawArgs = obj.arguments ?? obj.args ?? obj.parameters ?? {};
      const argsStr =
        typeof rawArgs === "string"
          ? rawArgs
          : JSON.stringify(rawArgs && typeof rawArgs === "object" ? rawArgs : {});
      toolCalls.push({
        id: `xmlcall_${crypto.randomUUID().slice(0, 8)}`,
        name: obj.name.trim(),
        arguments: argsStr,
        signature: null,
      });
      return "";
    });
  }

  return { cleanedText: cleaned.trim(), toolCalls };
}
