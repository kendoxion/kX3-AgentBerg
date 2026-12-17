import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { McpRuntimeState, ToolOutcome, ToolSpec } from "../../shared/types/harness";
import type { McpOAuthSession, McpServerConfig } from "../../shared/types/settings";
import { resilientFetch } from "../llm/httpPool";
import {
  createMcpOAuthProvider,
  OAuthSignInRequiredError,
  runInteractiveMcpOAuth,
  type InteractiveOAuthOptions,
} from "./mcpOAuth";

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
export const HIGGSFIELD_MCP_URL = "https://mcp.higgsfield.ai/mcp";
export const HIGGSFIELD_MCP_ID = "higgsfield_mcp";
export const HIGGSFIELD_SKILLS_REPO = "higgsfield-ai/skills";

export function isHiggsfieldMcpServer(srv: Pick<McpServerConfig, "name" | "url">): boolean {
  return /higgsfield/i.test(srv.name) || /mcp\.higgsfield\.ai/i.test(srv.url);
}

function higgsfieldCredentialsPaths(): string[] {
  const home = os.homedir();
  const candidates: string[] = [
    path.join(home, ".config", "higgsfield", "credentials.json"),
    path.join(home, ".higgsfield", "credentials.json"),
    path.join(home, ".config", "higgsfield", "config.json"),
    path.join(home, ".higgsfield", "config.json"),
  ];
  if (process.platform === "win32") {
    candidates.push(path.join(home, "AppData", "Roaming", "higgsfield", "credentials.json"));
    if (process.env.APPDATA) {
      candidates.push(path.join(process.env.APPDATA, "higgsfield", "credentials.json"));
    }
  } else if (process.platform === "darwin") {
    candidates.push(path.join(home, "Library", "Application Support", "higgsfield", "credentials.json"));
  }
  return Array.from(new Set(candidates));
}

export function readHiggsfieldCliToken(): { token: string | null; source?: string } {
  const envKey = process.env.HIGGSFIELD_API_KEY?.trim() || process.env.HF_API_KEY?.trim();
  if (envKey) {
    return {
      token: envKey,
      source: process.env.HIGGSFIELD_API_KEY?.trim() ? "env:HIGGSFIELD_API_KEY" : "env:HF_API_KEY",
    };
  }
  for (const p of higgsfieldCredentialsPaths()) {
    if (!fs.existsSync(p)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(p, "utf8")) as {
        accessToken?: string;
        access_token?: string;
        token?: string;
        apiKey?: string;
        api_key?: string;
      };
      const tok = (
        parsed.accessToken ||
        parsed.access_token ||
        parsed.token ||
        parsed.apiKey ||
        parsed.api_key ||
        ""
      ).trim();
      if (tok) return { token: tok, source: p };
    } catch {
      // ignore malformed credentials file
    }
  }
  return { token: null };
}

export function buildHiggsfieldMcpConfig(): McpServerConfig {
  return {
    id: HIGGSFIELD_MCP_ID,
    name: "Higgsfield AI",
    transport: "streamable_http",
    url: HIGGSFIELD_MCP_URL,
    apiKey: "",
    headers: [],
    enabled: true,
  };
}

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

export interface HiggsfieldModelInfo {
  id: string;
  name: string;
  category: "image" | "video" | "audio" | "tool";
  toolName?: string;
  description?: string;
  source: "live_mcp" | "mcp_tool";
}

export interface HiggsfieldModelsSnapshot {
  connected: boolean;
  requiresAuth: boolean;
  models: HiggsfieldModelInfo[];
  tools: Array<{ prefixedName: string; rawName: string; description: string }>;
  accountSummary?: string;
  error?: string;
}

function inferHiggsfieldCategory(idOrName: string, desc = ""): "image" | "video" | "audio" | "tool" {
  const txt = `${idOrName} ${desc}`.toLowerCase();
  if (/video|seedance|kling|wan|sora|veo|minimax|hailuo|motion|dop|speak|lip|cinema/.test(txt)) return "video";
  if (/audio|voice|music|tts|sound|sfx/.test(txt)) return "audio";
  if (/image|soul|seedream|flux|nano|banana|imagen|gpt-image|photo|portrait|character|upscale|edit/.test(txt)) return "image";
  return "tool";
}

/** Parses model entries from a Higgsfield MCP `list_models` tool output (JSON or Markdown/text). */
export function parseHiggsfieldModelsOutput(rawText: string, defaultToolName?: string): HiggsfieldModelInfo[] {
  const out: HiggsfieldModelInfo[] = [];
  const seen = new Set<string>();
  const add = (id: string, name: string, catHint?: string, desc?: string) => {
    const cleanId = id.trim();
    if (!cleanId || seen.has(cleanId.toLowerCase())) return;
    seen.add(cleanId.toLowerCase());
    const cat =
      catHint && /video/i.test(catHint)
        ? "video"
        : catHint && /image/i.test(catHint)
          ? "image"
          : catHint && /audio|voice|music/i.test(catHint)
            ? "audio"
            : inferHiggsfieldCategory(`${cleanId} ${name}`, desc ?? "");
    out.push({
      id: cleanId,
      name: name.trim() || cleanId,
      category: cat,
      toolName: defaultToolName,
      description: desc?.trim() || undefined,
      source: "live_mcp",
    });
  };

  const trimmed = rawText.trim();
  if (!trimmed) return out;

  // 1) Try JSON object/array extraction
  const jsonCandidates = [trimmed];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1]) jsonCandidates.unshift(fenced[1].trim());
  for (const cand of jsonCandidates) {
    try {
      const parsed = JSON.parse(cand) as unknown;
      const visit = (node: unknown, catHint?: string) => {
        if (Array.isArray(node)) {
          for (const item of node) {
            if (typeof item === "string") {
              add(item, item, catHint);
            } else if (item && typeof item === "object") {
              const o = item as Record<string, unknown>;
              const id = String(o.id ?? o.model_id ?? o.slug ?? o.key ?? o.name ?? "").trim();
              const name = String(o.name ?? o.display_name ?? o.title ?? id).trim();
              const typeHint = String(o.category ?? o.type ?? o.modality ?? o.kind ?? catHint ?? "");
              const desc = typeof o.description === "string" ? o.description : undefined;
              if (id) add(id, name, typeHint, desc);
            }
          }
        } else if (node && typeof node === "object") {
          for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
            if (Array.isArray(v) || (v && typeof v === "object")) {
              const nextHint = /video|image|audio/i.test(k) ? k : catHint;
              visit(v, nextHint);
            }
          }
        }
      };
      visit(parsed);
      if (out.length > 0) return out;
    } catch {
      // fall through to text parsing
    }
  }

  // 2) Fallback: structured bullet/table lines (e.g. `- `seedance-2.5` — Cinematic video...`)
  for (const line of trimmed.split(/\r?\n/)) {
    const bullet = /^\s*[-*•]\s*`?([a-zA-Z0-9._:/-]{2,64})`?(?:\s*[-—:(]\s*(.+))?$/.exec(line);
    if (bullet?.[1] && !/^(http|https|model|models|id|name)$/i.test(bullet[1])) {
      add(bullet[1], bullet[1], undefined, bullet[2]?.replace(/\)\s*$/, ""));
    }
  }
  return out;
}

export class McpManager {
  private readonly clients = new Map<string, ConnectedMcpClient>();
  private readonly states = new Map<string, McpRuntimeState>();
  private higgsfieldModelsCache: { at: number; snapshot: HiggsfieldModelsSnapshot } | null = null;
  private onStatesChanged?: (states: McpRuntimeState[]) => void;
  private onOAuthSessionChanged?: (serverId: string, oauth: McpOAuthSession | null) => void;

  setStatesListener(cb: (states: McpRuntimeState[]) => void): void {
    this.onStatesChanged = cb;
  }

  setOAuthSessionListener(cb: (serverId: string, oauth: McpOAuthSession | null) => void): void {
    this.onOAuthSessionChanged = cb;
  }

  private emitStates(): void {
    this.onStatesChanged?.(this.listStates());
  }

  detectFirecrawlCliAuth(): { authenticated: boolean; source?: string } {
    const { apiKey, credPath } = readFirecrawlCliApiKey();
    return { authenticated: Boolean(apiKey), source: credPath };
  }

  detectHiggsfieldAuth(srv?: McpServerConfig): {
    authenticated: boolean;
    method: "oauth" | "cli" | "api_key" | "none";
    source?: string;
    expiresAt?: number | null;
  } {
    if (srv?.oauth?.accessToken || srv?.oauth?.refreshToken) {
      return {
        authenticated: true,
        method: "oauth",
        source: srv.oauth.issuer || HIGGSFIELD_MCP_URL,
        expiresAt: srv.oauth.expiresAt ?? null,
      };
    }
    if (srv?.apiKey?.trim()) {
      return { authenticated: true, method: "api_key", source: "settings" };
    }
    const cli = readHiggsfieldCliToken();
    if (cli.token) {
      return { authenticated: true, method: "cli", source: cli.source };
    }
    return { authenticated: false, method: "none" };
  }

  async authorizeOAuthServer(
    srv: McpServerConfig,
    options: InteractiveOAuthOptions,
  ): Promise<McpOAuthSession> {
    if (srv.transport !== "streamable_http" || !srv.url?.trim()) {
      throw new Error("OAuth поддерживается только для Streamable HTTP MCP-серверов с URL");
    }
    const normalizedUrl = this.normalizeHttpUrl(srv.url);
    const oauth = await runInteractiveMcpOAuth(normalizedUrl, srv.oauth ?? null, options);
    this.onOAuthSessionChanged?.(srv.id, oauth);
    return oauth;
  }

  private normalizeHttpUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (/mcp\.firecrawl\.dev/i.test(trimmed) && trimmed.endsWith("/mcp") && !trimmed.includes("/v2/mcp")) {
      return FIRECRAWL_MCP_URL;
    }
    if (/^https?:\/\/mcp\.higgsfield\.ai\/?$/i.test(trimmed)) {
      return HIGGSFIELD_MCP_URL;
    }
    return trimmed;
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
      if (isHiggsfieldMcpServer(existing.server)) {
        this.higgsfieldModelsCache = null;
      }
      await existing.close().catch(() => undefined);
      this.clients.delete(serverId);
    }
    this.states.delete(serverId);
  }

  /**
   * Queries the live connected Higgsfield MCP server for its real models, generation tools,
   * and account summary. Returns `requiresAuth: true` when not yet authenticated.
   */
  async listHiggsfieldModels(forceRefresh = false): Promise<HiggsfieldModelsSnapshot> {
    if (!forceRefresh && this.higgsfieldModelsCache && Date.now() - this.higgsfieldModelsCache.at < 60_000) {
      return this.higgsfieldModelsCache.snapshot;
    }

    const hfClient = Array.from(this.clients.values()).find((c) => isHiggsfieldMcpServer(c.server));
    if (!hfClient) {
      const errState = Array.from(this.states.values()).find(
        (st) => st.status === "error" && /higgsfield/i.test(st.serverId),
      );
      return {
        connected: false,
        requiresAuth: true,
        models: [],
        tools: [],
        error: errState?.error,
      };
    }

    const tools = hfClient.tools.map((t) => ({
      prefixedName: t.prefixedName,
      rawName: t.rawName,
      description: t.spec.description.replace(/^\[MCP:[^\]]+\]\s*/, ""),
    }));

    const models: HiggsfieldModelInfo[] = [];
    const seen = new Set<string>();
    const addModel = (m: HiggsfieldModelInfo) => {
      const k = m.id.toLowerCase();
      if (!m.id.trim() || seen.has(k)) return;
      seen.add(k);
      models.push(m);
    };

    // 1. Live call to `list_models` / `get_models` MCP tool if exposed by Higgsfield MCP
    const listModelsTool = hfClient.tools.find((t) => /^(list|get)_?models$/i.test(t.rawName) || /list.*model/i.test(t.rawName));
    const genToolDefault = hfClient.tools.find((t) => /generate/i.test(t.rawName))?.rawName;
    if (listModelsTool) {
      try {
        const res = await hfClient.callTool(listModelsTool.rawName, {});
        if (!res.isError && res.output) {
          for (const parsed of parseHiggsfieldModelsOutput(res.output, genToolDefault)) {
            addModel(parsed);
          }
        }
      } catch {
        // non-fatal — fall through to tool schema introspection
      }
    }

    // 2. Introspect `model` parameter enums across all Higgsfield MCP tools
    for (const tool of hfClient.tools) {
      const props = (tool.spec.parameters?.properties ?? {}) as Record<string, Record<string, unknown>>;
      for (const [propName, propDef] of Object.entries(props)) {
        if (!/model/i.test(propName)) continue;
        const enumVals = Array.isArray(propDef?.enum) ? propDef.enum : [];
        for (const val of enumVals) {
          if (typeof val === "string" && val.trim()) {
            addModel({
              id: val.trim(),
              name: val.trim(),
              category: inferHiggsfieldCategory(val, `${tool.rawName} ${tool.spec.description}`),
              toolName: tool.rawName,
              description: tool.spec.description.replace(/^\[MCP:[^\]]+\]\s*/, ""),
              source: "live_mcp",
            });
          }
        }
      }
    }

    // 3. Expose generation-capable Higgsfield MCP tools themselves as selectable models if list_models returned few/none
    for (const tool of hfClient.tools) {
      if (/^(list|get|auth|account|queue|status|cancel|check)/i.test(tool.rawName)) continue;
      const cat = inferHiggsfieldCategory(tool.rawName, tool.spec.description);
      if (cat === "image" || cat === "video" || cat === "audio") {
        addModel({
          id: tool.rawName,
          name: tool.rawName.replace(/_/g, " "),
          category: cat,
          toolName: tool.rawName,
          description: tool.spec.description.replace(/^\[MCP:[^\]]+\]\s*/, ""),
          source: "mcp_tool",
        });
      }
    }

    // 4. Optional live account info summary
    let accountSummary: string | undefined;
    const acctTool = hfClient.tools.find((t) => /^(account_info|auth_status|get_account|me|whoami)$/i.test(t.rawName));
    if (acctTool) {
      try {
        const res = await hfClient.callTool(acctTool.rawName, {});
        if (!res.isError && res.output) {
          accountSummary = res.output.replace(/\s+/g, " ").trim().slice(0, 180);
        }
      } catch {
        // ignore optional account info errors
      }
    }

    const snapshot: HiggsfieldModelsSnapshot = {
      connected: true,
      requiresAuth: false,
      models,
      tools,
      accountSummary,
    };
    this.higgsfieldModelsCache = { at: Date.now(), snapshot };
    return snapshot;
  }

  /**
   * Executes an image or video generation request directly through the connected Higgsfield MCP server.
   */
  async generateViaHiggsfieldMcp(input: {
    kind: "image" | "video";
    prompt: string;
    model?: string;
    aspectRatio?: string;
    durationSec?: number;
    negativePrompt?: string;
  }): Promise<{ ok: boolean; output: string; images?: string[]; mediaUrls: string[]; toolUsed?: string; error?: string }> {
    const hfClient = Array.from(this.clients.values()).find((c) => isHiggsfieldMcpServer(c.server));
    if (!hfClient) {
      return {
        ok: false,
        output: "",
        mediaUrls: [],
        error: "Higgsfield MCP не подключён — войдите в аккаунт Higgsfield (OAuth).",
      };
    }

    // Pick best matching generation tool (exact tool match if model === rawName, else category match)
    const exactTool = input.model ? hfClient.tools.find((t) => t.rawName === input.model) : undefined;
    const categoryTool =
      exactTool ??
      hfClient.tools.find((t) => {
        const n = `${t.rawName} ${t.spec.description}`.toLowerCase();
        if (input.kind === "video") return /generate|create|render/.test(n) && /video|seedance|kling|wan|sora|veo|motion/.test(n);
        return /generate|create/.test(n) && /image|soul|seedream|flux|photo/.test(n);
      }) ??
      hfClient.tools.find((t) => /generate/i.test(t.rawName));

    if (!categoryTool) {
      return {
        ok: false,
        output: "",
        mediaUrls: [],
        error: `Не найден инструмент генерации ${input.kind} в Higgsfield MCP (${hfClient.tools.map((t) => t.rawName).join(", ")})`,
      };
    }

    const props = (categoryTool.spec.parameters?.properties ?? {}) as Record<string, unknown>;
    const args: Record<string, unknown> = {};
    if ("prompt" in props || Object.keys(props).length === 0) args.prompt = input.prompt;
    else if ("text" in props) args.text = input.prompt;
    else args.prompt = input.prompt;

    if (input.model && !exactTool) {
      if ("model" in props) args.model = input.model;
      else if ("model_id" in props) args.model_id = input.model;
    }
    if (input.aspectRatio) {
      if ("aspect_ratio" in props) args.aspect_ratio = input.aspectRatio;
      else if ("aspectRatio" in props) args.aspectRatio = input.aspectRatio;
    }
    if (input.durationSec && input.kind === "video") {
      if ("duration" in props) args.duration = input.durationSec;
      else if ("duration_sec" in props) args.duration_sec = input.durationSec;
    }
    if (input.negativePrompt) {
      if ("negative_prompt" in props) args.negative_prompt = input.negativePrompt;
      else if ("negativePrompt" in props) args.negativePrompt = input.negativePrompt;
    }

    const res = await hfClient.callTool(categoryTool.rawName, args);
    const urls = Array.from(new Set(res.output.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? []));
    return {
      ok: !res.isError,
      output: res.output,
      images: res.images,
      mediaUrls: urls,
      toolUsed: categoryTool.rawName,
      error: res.isError ? res.output : undefined,
    };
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
      const client = new Client({ name: "InvokerKX3-Desktop", version: "10.0.0" }, { capabilities: {} });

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
        const normalizedUrl = this.normalizeHttpUrl(srv.url);
        const isFirecrawlHost = /mcp\.firecrawl\.dev/i.test(normalizedUrl);
        const isHiggsfieldHost = /mcp\.higgsfield\.ai/i.test(normalizedUrl);
        const hasOAuthSession = Boolean(srv.oauth?.accessToken || srv.oauth?.refreshToken);

        const dynamicFirecrawlKey =
          isFirecrawlHost && !srv.apiKey && !hasOAuthSession ? readFirecrawlCliApiKey().apiKey ?? "" : "";
        const dynamicHiggsfieldKey =
          isHiggsfieldHost && !srv.apiKey && !hasOAuthSession ? readHiggsfieldCliToken().token ?? "" : "";
        const staticBearer = srv.apiKey?.trim() || dynamicFirecrawlKey || dynamicHiggsfieldKey;

        // If static Bearer/CLI key is present, use it directly; otherwise wire silent OAuth 2.1 provider
        // (supports stored OAuth tokens + automatic refresh_token renewal + clean sign-in prompt on 401).
        let authProvider: ReturnType<typeof createMcpOAuthProvider>["provider"] | undefined;
        if (staticBearer) {
          headers.Authorization = `Bearer ${staticBearer}`;
        } else if (hasOAuthSession || isHiggsfieldHost) {
          authProvider = createMcpOAuthProvider({
            initialSession: srv.oauth ?? null,
            interactive: false,
            onSessionUpdate: (nextSession) => {
              this.onOAuthSessionChanged?.(srv.id, nextSession);
            },
          }).provider;
        }

        const transport = new StreamableHTTPClientTransport(new URL(normalizedUrl), {
          requestInit: Object.keys(headers).length > 0 ? { headers } : undefined,
          authProvider,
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
          const textParts: string[] = [];
          const images: string[] = [];
          for (const item of content) {
            if (!item || typeof item !== "object") continue;
            const obj = item as Record<string, unknown>;
            if (obj.type === "image" && typeof obj.data === "string") {
              const mime = typeof obj.mimeType === "string" && obj.mimeType ? obj.mimeType : "image/png";
              images.push(`data:${mime};base64,${obj.data}`);
              textParts.push(`[Image: ${mime}]`);
              continue;
            }
            if (obj.type === "resource_link" && typeof obj.uri === "string") {
              const title = typeof obj.name === "string" && obj.name ? `${obj.name}: ` : "";
              textParts.push(`${title}${obj.uri}`);
              continue;
            }
            if (obj.type === "resource" && obj.resource && typeof obj.resource === "object") {
              const r = obj.resource as Record<string, unknown>;
              if (typeof r.text === "string" && r.text) {
                textParts.push(r.text);
              } else if (typeof r.uri === "string") {
                textParts.push(`[Resource: ${r.uri}]`);
              }
              continue;
            }
            if ("text" in obj && typeof obj.text === "string") {
              textParts.push(obj.text);
              continue;
            }
            textParts.push(JSON.stringify(obj));
          }
          return {
            output: textParts.join("\n") || "(empty MCP response)",
            isError: Boolean(res.isError),
            ...(images.length > 0 ? { images } : {}),
          };
        },
      });

      if (isHiggsfieldMcpServer(srv)) {
        this.higgsfieldModelsCache = null;
      }
      this.states.set(srv.id, {
        serverId: srv.id,
        status: "connected",
        toolCount: tools.length,
        tools: tools.map((t) => t.prefixedName),
      });
      this.emitStates();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isAuthErr =
        err instanceof OAuthSignInRequiredError ||
        (err instanceof Error && err.name === "UnauthorizedError") ||
        /\b401\b|unauthorized|oauth/i.test(rawMsg);
      this.states.set(srv.id, {
        serverId: srv.id,
        status: "error",
        toolCount: 0,
        tools: [],
        error: isAuthErr
          ? "Требуется OAuth-авторизация — нажмите «Войти (OAuth)» в Навыках и MCP"
          : rawMsg,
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
