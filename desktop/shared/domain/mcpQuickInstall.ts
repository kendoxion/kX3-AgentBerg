/**
 * Smart 1-Click MCP & Plugin Quick Installer parser.
 * Accepts:
 *  - Raw JSON (`{ "mcpServers": { ... } }` or single server JSON)
 *  - `claude mcp add <name> ...` CLI commands
 *  - Direct `npx -y ...` / `uvx ...` / `node ...` / `python ...` stdio commands
 *  - Direct Streamable HTTP / SSE MCP URLs (`https://...`)
 */

import type { McpServerConfig } from "../types/settings";

export interface CuratedSkillPack {
  id: string;
  name: string;
  repo: string;
  descEn: string;
  descRu: string;
  badge: string;
}

export const CURATED_SKILL_PACKS: CuratedSkillPack[] = [
  {
    id: "higgsfield",
    name: "Higgsfield AI Skills",
    repo: "higgsfield-ai/skills",
    descEn: "Cinema video & photorealistic Soul/Seedance prompt workflows",
    descRu: "Промпт-воркфлоу для генерации видео и фото (Soul, Seedance, Kling)",
    badge: "Media",
  },
  {
    id: "anthropic-skills",
    name: "Anthropic Official Skills",
    repo: "anthropics/skills",
    descEn: "Document, frontend design, MCP builder, and workflow skills",
    descRu: "Официальные навыки дизайна, MCP-билдера, документов и воркфлоу",
    badge: "Official",
  },
  {
    id: "vercel-skills",
    name: "Vercel React & Next.js Skills",
    repo: "vercel-labs/agent-skills",
    descEn: "React performance, composition patterns, and web guidelines",
    descRu: "Оптимизация React/Next.js, архитектура и гайдлайны UI",
    badge: "Frontend",
  },
  {
    id: "superpowers",
    name: "Superpowers Engineering",
    repo: "obra/superpowers",
    descEn: "TDD, systematic debugging, planning, and verification skills",
    descRu: "TDD, системная отладка, планирование и строгая верификация",
    badge: "Coding",
  },
];

function splitShellArgs(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) {
        out.push(cur);
        cur = "";
      }
    } else {
      cur += ch;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function deriveNameFromUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^(www|mcp|api)\./i, "").split(".")[0] || "mcp";
    return host.charAt(0).toUpperCase() + host.slice(1);
  } catch {
    return "Custom MCP";
  }
}

function deriveNameFromCommand(cmd: string, args: string[]): string {
  const pkg = args.find((a) => !a.startsWith("-") && (a.includes("/") || a.includes("mcp") || a.includes("server")));
  if (pkg) {
    const clean = pkg.replace(/^@[^/]+\//, "").replace(/^server-/, "").replace(/^mcp-server-/, "").replace(/@[\d.]+$/, "");
    if (clean) return clean.charAt(0).toUpperCase() + clean.slice(1);
  }
  return cmd.charAt(0).toUpperCase() + cmd.slice(1);
}

export function parseQuickMcpInput(rawInput: string): {
  ok: boolean;
  servers: McpServerConfig[];
  error?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, servers: [], error: "Вставьте URL, команду npx/uvx, claude mcp add или JSON-конфиг." };
  }

  // 1) JSON config (`{ "mcpServers": { ... } }` or single server object)
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const mapObj = (parsed.mcpServers ?? parsed.servers) as Record<string, Record<string, unknown>> | undefined;
      const entries: Array<[string, Record<string, unknown>]> =
        mapObj && typeof mapObj === "object"
          ? Object.entries(mapObj)
          : [[String(parsed.name ?? "Custom MCP"), parsed]];

      const servers: McpServerConfig[] = [];
      for (const [name, def] of entries) {
        if (!def || typeof def !== "object") continue;
        const url = typeof def.url === "string" ? def.url.trim() : typeof def.serverUrl === "string" ? def.serverUrl.trim() : "";
        const command = typeof def.command === "string" ? def.command.trim() : "";
        const args = Array.isArray(def.args) ? def.args.map(String) : [];
        const env =
          def.env && typeof def.env === "object"
            ? Object.fromEntries(Object.entries(def.env as Record<string, unknown>).map(([k, v]) => [k, String(v)]))
            : undefined;
        const rawHeaders = def.headers && typeof def.headers === "object" ? (def.headers as Record<string, unknown>) : undefined;
        const headers = rawHeaders
          ? Object.entries(rawHeaders).map(([k, v]) => ({ name: k, value: String(v) }))
          : [];

        if (!url && !command) continue;
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || Date.now().toString(36);
        servers.push({
          id: `mcp_${slug}_${Math.random().toString(36).slice(2, 6)}`,
          name,
          transport: url ? "streamable_http" : "stdio",
          url,
          command: command || undefined,
          args: command ? args : undefined,
          env,
          apiKey: "",
          headers,
          enabled: true,
        });
      }
      if (servers.length > 0) return { ok: true, servers };
      return { ok: false, servers: [], error: "В JSON не найдены поля url или command." };
    } catch (err) {
      return { ok: false, servers: [], error: `Некорректный JSON: ${err instanceof Error ? err.message : String(err)}` };
    }
  }

  // 2) Direct HTTP(S) URL
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    const name = deriveNameFromUrl(trimmed);
    return {
      ok: true,
      servers: [
        {
          id: `mcp_${name.toLowerCase()}_${Date.now().toString(36)}`,
          name,
          transport: "streamable_http",
          url: trimmed,
          apiKey: "",
          headers: [],
          enabled: true,
        },
      ],
    };
  }

  // 3) `claude mcp add [--transport http] <name> <url | -- cmd args...>`
  const tokens = splitShellArgs(trimmed);
  if (tokens.length >= 4 && tokens[0].toLowerCase() === "claude" && tokens[1].toLowerCase() === "mcp" && tokens[2].toLowerCase() === "add") {
    let i = 3;
    const env: Record<string, string> = {};
    while (i < tokens.length && tokens[i].startsWith("-")) {
      const flag = tokens[i];
      if ((flag === "-t" || flag === "--transport" || flag === "-s" || flag === "--scope") && tokens[i + 1]) {
        i += 2;
      } else if ((flag === "-e" || flag === "--env") && tokens[i + 1]) {
        const kv = tokens[i + 1];
        const eq = kv.indexOf("=");
        if (eq > 0) env[kv.slice(0, eq)] = kv.slice(eq + 1);
        i += 2;
      } else {
        i += 1;
      }
    }
    const name = tokens[i] || "Custom MCP";
    const rest = tokens.slice(i + 1).filter((t, idx) => !(idx === 0 && t === "--"));
    if (rest.length === 0) {
      return { ok: false, servers: [], error: "Укажите URL или команду после имени MCP-сервера." };
    }
    if (/^https?:\/\//i.test(rest[0])) {
      return {
        ok: true,
        servers: [
          {
            id: `mcp_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${Date.now().toString(36)}`,
            name,
            transport: "streamable_http",
            url: rest[0],
            apiKey: "",
            headers: [],
            enabled: true,
          },
        ],
      };
    }
    return {
      ok: true,
      servers: [
        {
          id: `mcp_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${Date.now().toString(36)}`,
          name,
          transport: "stdio",
          url: "",
          command: rest[0],
          args: rest.slice(1),
          env: Object.keys(env).length > 0 ? env : undefined,
          apiKey: "",
          headers: [],
          enabled: true,
        },
      ],
    };
  }

  // 4) Direct command (`npx -y @modelcontextprotocol/server-github`, `uvx ...`, `node ...`)
  if (tokens.length >= 1) {
    const cmd = tokens[0];
    const args = tokens.slice(1);
    const name = deriveNameFromCommand(cmd, args);
    return {
      ok: true,
      servers: [
        {
          id: `mcp_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${Date.now().toString(36)}`,
          name,
          transport: "stdio",
          url: "",
          command: cmd,
          args,
          apiKey: "",
          headers: [],
          enabled: true,
        },
      ],
    };
  }

  return { ok: false, servers: [], error: "Не удалось распознать формат MCP-сервера." };
}
