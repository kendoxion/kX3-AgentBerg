import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { McpRuntimeState, ToolOutcome, ToolSpec } from "../../shared/types/harness";
import type { McpServerConfig } from "../../shared/types/settings";
import { resilientFetch } from "../llm/httpPool";

interface ConnectedMcpClient {
  server: McpServerConfig;
  close: () => Promise<void>;
  callTool: (toolName: string, args: Record<string, unknown>) => Promise<ToolOutcome>;
  tools: Array<{ prefixedName: string; rawName: string; spec: ToolSpec }>;
}

function safeSlug(raw: string, maxLen = 40): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, maxLen) || "srv";
}

export const FIRECRAWL_MCP_URL = "https://mcp.firecrawl.dev/v2/mcp";
export const FIRECRAWL_MCP_ID = "firecrawl_cli_mcp";

function firecrawlCredentialsPaths(): string[] {
  const home = os.homedir();
  const candidates: string[] = [];
  if (process.platform === "win32") {
    candidates.push(path.join(home, "AppData", "Roaming", "firecrawl-cli", "credentials.json"));
    if (process.env.APPDATA) {
      candidates.push(path.join(process.env.APPDATA, "firecrawl-cli", "credentials.json"));
    }
  } else if (process.platform === "darwin") {
    candidates.push(path.join(home, "Library", "Application Support", "firecrawl-cli", "credentials.json"));
  } else {
    candidates.push(path.join(home, ".config", "firecrawl-cli", "credentials.json"));
  }
  return Array.from(new Set(candidates));
}

function readFirecrawlCliApiKey(): { apiKey: string | null; credPath?: string } {
  const envKey = process.env.FIRECRAWL_API_KEY?.trim();
  if (envKey) return { apiKey: envKey, credPath: "env:FIRECRAWL_API_KEY" };
  for (const p of firecrawlCredentialsPaths()) {
    if (!fs.existsSync(p)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(p, "utf8")) as { apiKey?: string };
      const key = parsed.apiKey?.trim();
      if (key) return { apiKey: key, credPath: p };
    } catch {
      // ignore malformed file
    }
  }
  return { apiKey: null };
}

export function buildFirecrawlMcpConfig(): McpServerConfig {
  return {
    id: FIRECRAWL_MCP_ID,
    name: "Firecrawl",
    transport: "streamable_http",
    url: FIRECRAWL_MCP_URL,
    apiKey: "",
    headers: [],
    enabled: true,
  };
}

/**
 * Full Desktop MCP Manager powered by @modelcontextprotocol/sdk:
 * Supports BOTH local stdio MCP servers (npx/uvx/binaries) AND remote Streamable HTTP MCP servers.
 * Also supports 1-click import from claude_desktop_config.json / .cursor/mcp.json and Firecrawl CLI auth!
 */
function sanitizeMcpSchema(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { type: "object", properties: {} };
  }
  const src = raw as Record<string, unknown>;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === "$schema" || k === "$id" || k === "$defs" || k === "definitions") continue;
    clean[k] = v;
  }
  if (clean.type !== "object") clean.type = "object";
  if (!clean.properties || typeof clean.properties !== "object" || Array.isArray(clean.properties)) {
    clean.properties = {};
  }
  return clean;
}

export class McpManager {
  private readonly clients = new Map<string, ConnectedMcpClient>();
  private readonly states = new Map<string, McpRuntimeState>();
  private onStatesChanged?: (states: McpRuntimeState[]) => void;

  setStatesListener(cb: (states: McpRuntimeState[]) => void): void {
    this.onStatesChanged = cb;
  }

  private emitStates(): void {
    this.onStatesChanged?.(this.listStates());
  }

  detectFirecrawlCliAuth(): { authenticated: boolean; source?: string } {
    const { apiKey, credPath } = readFirecrawlCliApiKey();
    return { authenticated: Boolean(apiKey), source: credPath };
  }

  listStates(): McpRuntimeState[] {
    return Array.from(this.states.values());
  }

  listConnectedSummary(): Array<{ serverName: string; tools: string[] }> {
    const out: Array<{ serverName: string; tools: string[] }> = [];
    for (const c of this.clients.values()) {
      out.push({ serverName: c.server.name, tools: c.tools.map((t) => t.prefixedName) });
    }
    return out;
  }

  listToolSpecs(): ToolSpec[] {
    const out: ToolSpec[] = [];
    for (const c of this.clients.values()) {
      for (const t of c.tools) out.push(t.spec);
    }
    return out;
  }

  hasTool(prefixedName: string): boolean {
    for (const c of this.clients.values()) {
      if (c.tools.some((t) => t.prefixedName === prefixedName)) return true;
    }
    return false;
  }

  async callTool(prefixedName: string, args: Record<string, unknown>): Promise<ToolOutcome> {
    for (const c of this.clients.values()) {
      const found = c.tools.find((t) => t.prefixedName === prefixedName);
      if (found) return c.callTool(found.rawName, args);
    }
    return { output: `MCP tool '${prefixedName}' is not connected`, isError: true };
  }

  async disconnect(serverId: string): Promise<void> {
    const existing = this.clients.get(serverId);
    if (existing) {
      await existing.close().catch(() => undefined);
      this.clients.delete(serverId);
    }
    this.states.delete(serverId);
  }

  async syncServers(servers: McpServerConfig[]): Promise<McpRuntimeState[]> {
    const wantedIds = new Set(servers.filter((s) => s.enabled).map((s) => s.id));

    // Close removed/disabled servers
    for (const [id, client] of Array.from(this.clients.entries())) {
      if (!wantedIds.has(id)) {
        await client.close().catch(() => undefined);
        this.clients.delete(id);
        this.states.delete(id);
      }
    }

    for (const srv of servers) {
      if (!srv.enabled) {
        this.states.set(srv.id, { serverId: srv.id, status: "disconnected", toolCount: 0, tools: [] });
        continue;
      }
      if (this.clients.has(srv.id)) continue;
      await this.connectOne(srv);
    }

    return this.listStates();
  }

  private async connectOne(srv: McpServerConfig): Promise<void> {
    this.states.set(srv.id, { serverId: srv.id, status: "connecting", toolCount: 0, tools: [] });
    try {
      const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
      const client = new Client({ name: "InvokerKX3-Desktop", version: "2.1.0" }, { capabilities: {} });

      if (srv.transport === "stdio") {
        if (!srv.command?.trim()) throw new Error("stdio MCP server requires a command");
        const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
        const transport = new StdioClientTransport({
          command: srv.command.trim(),
          args: srv.args ?? [],
          env: { ...(process.env as Record<string, string>), ...(srv.env ?? {}) },
        });
        await client.connect(transport);
      } else {
        if (!srv.url?.trim()) throw new Error("Streamable HTTP MCP server requires a URL");
        const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
        const headers: Record<string, string> = {};
        for (const h of srv.headers ?? []) {
          if (h.name.trim()) headers[h.name.trim()] = h.value;
        }
        const isFirecrawlHost = /mcp\.firecrawl\.dev/i.test(srv.url);
        const dynamicFirecrawlKey = isFirecrawlHost && !srv.apiKey && !srv.oauth?.accessToken
          ? readFirecrawlCliApiKey().apiKey ?? ""
          : "";
        const bearer = srv.oauth?.accessToken || srv.apiKey || dynamicFirecrawlKey;
        if (bearer) headers.Authorization = `Bearer ${bearer}`;
        const normalizedUrl = isFirecrawlHost && srv.url.trim().endsWith("/mcp") && !srv.url.includes("/v2/mcp")
          ? FIRECRAWL_MCP_URL
          : srv.url.trim();
        const transport = new StreamableHTTPClientTransport(new URL(normalizedUrl), {
          requestInit: { headers },
          fetch: resilientFetch as unknown as typeof fetch,
        });
        await client.connect(transport);
      }

      const listed = await client.listTools();
      const srvSlug = safeSlug(srv.name, 16);
      const prefix = `mcp_${srvSlug}`;
      const tools = (listed.tools ?? []).map((t) => {
        const rawSlug = safeSlug(t.name, 44);
        const dedupSlug = rawSlug.startsWith(`${srvSlug}_`) ? rawSlug.slice(srvSlug.length + 1) : rawSlug;
        const prefixedName = `${prefix}_${dedupSlug}`.slice(0, 62);
        return {
          prefixedName,
          rawName: t.name,
          spec: {
            name: prefixedName,
            description: `[MCP: ${srv.name}] ${t.description ?? t.name}`,
            parameters: sanitizeMcpSchema(t.inputSchema),
          },
        };
      });

      this.clients.set(srv.id, {
        server: srv,
        tools,
        close: async () => {
          await client.close();
        },
        callTool: async (rawName, args) => {
          const res = await client.callTool({ name: rawName, arguments: args });
          const content = Array.isArray(res.content) ? res.content : [];
          const text = content
            .map((item) => {
              if (item && typeof item === "object" && "text" in item && typeof item.text === "string") return item.text;
              return JSON.stringify(item);
            })
            .join("\n");
          return { output: text || "(empty MCP response)", isError: Boolean(res.isError) };
        },
      });

      this.states.set(srv.id, {
        serverId: srv.id,
        status: "connected",
        toolCount: tools.length,
        tools: tools.map((t) => t.prefixedName),
      });
      this.emitStates();
    } catch (err) {
      this.states.set(srv.id, {
        serverId: srv.id,
        status: "error",
        toolCount: 0,
        tools: [],
        error: err instanceof Error ? err.message : String(err),
      });
      this.emitStates();
    }
  }

  async closeAll(): Promise<void> {
    for (const c of this.clients.values()) {
      await c.close().catch(() => undefined);
    }
    this.clients.clear();
  }

  /**
   * 1-click importer for Claude Desktop (claude_desktop_config.json) and Cursor (.cursor/mcp.json).
   */
  discoverExternalMcpConfigs(): { servers: McpServerConfig[]; source?: string } {
    const home = os.homedir();
    const candidates = [
      path.join(home, "AppData", "Roaming", "Claude", "claude_desktop_config.json"),
      path.join(process.env.APPDATA ?? "", "Claude", "claude_desktop_config.json"),
      path.join(home, ".cursor", "mcp.json"),
      path.join(home, ".gemini", "settings.json"),
      path.join(home, ".claude.json"),
    ];
    for (const candidate of candidates) {
      if (!candidate || !fs.existsSync(candidate)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(candidate, "utf8")) as {
          mcpServers?: Record<string, { command?: string; args?: string[]; env?: Record<string, string>; url?: string; headers?: Record<string, string> }>;
        };
        if (!raw.mcpServers) continue;
        const servers: McpServerConfig[] = [];
        for (const [name, def] of Object.entries(raw.mcpServers)) {
          if (def.command) {
            servers.push({
              id: `import_stdio_${safeSlug(name)}_${Math.random().toString(36).slice(2, 6)}`,
              name,
              transport: "stdio",
              url: "",
              apiKey: "",
              headers: [],
              command: def.command,
              args: def.args ?? [],
              env: def.env ?? {},
              enabled: true,
            });
          } else if (def.url) {
            servers.push({
              id: `import_http_${safeSlug(name)}_${Math.random().toString(36).slice(2, 6)}`,
              name,
              transport: "streamable_http",
              url: def.url,
              apiKey: "",
              headers: Object.entries(def.headers ?? {}).map(([k, v]) => ({ name: k, value: v })),
              enabled: true,
            });
          }
        }
        if (servers.length > 0) return { servers, source: candidate };
      } catch {
        // try next candidate
      }
    }
    return { servers: [] };
  }
}
