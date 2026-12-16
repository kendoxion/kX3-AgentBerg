import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { HarnessMode, ReasoningEffort } from "../../shared/types/entities";
import type { StreamDraftUpdate } from "../../shared/types/harness";
import type { ChatStore } from "../db/chatStore";
import type { SettingsStore } from "../db/settingsStore";
import type { ConversationRunner } from "../harness/conversationRunner";
import type { ModelCatalogService } from "../llm/modelCatalog";

export interface LocalRpcDeps {
  userDataDir: string;
  chats: ChatStore;
  settings: SettingsStore;
  runner: ConversationRunner;
  catalog: ModelCatalogService;
  port?: number;
}

export class LocalRpcServer {
  private server: http.Server | null = null;
  private token = "";
  private actualPort = 0;
  private readonly sseClients = new Map<string, Set<http.ServerResponse>>();

  constructor(private readonly deps: LocalRpcDeps) {}

  getPort(): number {
    return this.actualPort;
  }

  getToken(): string {
    return this.token;
  }

  getBaseUrl(): string {
    return `http://127.0.0.1:${this.actualPort}`;
  }

  private loadOrCreateToken(): string {
    const tokenFile = path.join(this.deps.userDataDir, "rpc-token");
    try {
      if (fs.existsSync(tokenFile)) {
        const existing = fs.readFileSync(tokenFile, "utf8").trim();
        if (existing.length >= 32) return existing;
      }
    } catch {
      // regenerate
    }
    const fresh = crypto.randomBytes(32).toString("hex");
    fs.mkdirSync(this.deps.userDataDir, { recursive: true });
    fs.writeFileSync(tokenFile, fresh, { encoding: "utf8", mode: 0o600 });
    return fresh;
  }

  broadcastStreamUpdate(update: StreamDraftUpdate): void {
    const clients = this.sseClients.get(update.chatId);
    if (!clients || clients.size === 0) return;
    const payload = `event: stream\ndata: ${JSON.stringify(update)}\n\n`;
    for (const res of Array.from(clients)) {
      if (res.writableEnded || res.destroyed) {
        clients.delete(res);
      } else {
        res.write(payload);
      }
    }
  }

  broadcastChatChanged(chatId: string): void {
    const clients = this.sseClients.get(chatId);
    if (!clients || clients.size === 0) return;
    const payload = `event: changed\ndata: ${JSON.stringify({ chatId })}\n\n`;
    for (const res of Array.from(clients)) {
      if (res.writableEnded || res.destroyed) {
        clients.delete(res);
      } else {
        res.write(payload);
      }
    }
  }

  async start(): Promise<{ port: number; token: string }> {
    if (this.server) return { port: this.actualPort, token: this.token };
    this.token = this.loadOrCreateToken();
    const desiredPort = this.deps.port ?? 41731;

    const srv = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });

    const listenOn = (port: number) =>
      new Promise<number>((resolve, reject) => {
        const onErr = (err: NodeJS.ErrnoException) => {
          srv.off("listening", onListen);
          reject(err);
        };
        const onListen = () => {
          srv.off("error", onErr);
          const addr = srv.address();
          resolve(typeof addr === "object" && addr ? addr.port : port);
        };
        srv.once("error", onErr);
        srv.once("listening", onListen);
        srv.listen(port, "127.0.0.1");
      });

    try {
      this.actualPort = await listenOn(desiredPort);
    } catch {
      // If 41731 is occupied, bind an ephemeral localhost port
      this.actualPort = await listenOn(0);
    }
    this.server = srv;

    // Write active port alongside token so `kx3` CLI discovers the live instance automatically
    try {
      fs.writeFileSync(
        path.join(this.deps.userDataDir, "rpc-endpoint.json"),
        JSON.stringify({ host: "127.0.0.1", port: this.actualPort, pid: process.pid }),
        { encoding: "utf8", mode: 0o600 },
      );
    } catch {
      // ignore non-critical discovery file failure
    }

    return { port: this.actualPort, token: this.token };
  }

  async stop(): Promise<void> {
    for (const set of this.sseClients.values()) {
      for (const res of set) {
        try { res.end(); } catch { /* ignore */ }
      }
    }
    this.sseClients.clear();
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }

  private verifyAuth(req: http.IncomingMessage): boolean {
    const auth = req.headers.authorization ?? "";
    const supplied = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (!supplied || supplied.length !== this.token.length) return false;
    return crypto.timingSafeEqual(Buffer.from(supplied, "utf8"), Buffer.from(this.token, "utf8"));
  }

  private readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      req.on("data", (c: Buffer) => {
        total += c.length;
        if (total > 2 * 1024 * 1024) {
          reject(new Error("Payload too large"));
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        if (!raw) return resolve({});
        try {
          const parsed = JSON.parse(raw);
          resolve(parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {});
        } catch {
          reject(new Error("Invalid JSON body"));
        }
      });
      req.on("error", reject);
    });
  }

  private sendJson(res: http.ServerResponse, status: number, data: unknown): void {
    const payload = JSON.stringify(data);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(payload, "utf8"),
      "Cache-Control": "no-store",
    });
    res.end(payload);
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!this.verifyAuth(req)) {
      this.sendJson(res, 401, { error: "Unauthorized — valid Bearer token required" });
      return;
    }

    const url = new URL(req.url || "/", "http://127.0.0.1");
    const method = (req.method || "GET").toUpperCase();
    const pathname = url.pathname;

    try {
      if (method === "GET" && pathname === "/v1/health") {
        const s = this.deps.settings.get();
        this.sendJson(res, 200, {
          ok: true,
          service: "invokerkx3-desktop-rpc",
          version: "4.0.0",
          port: this.actualPort,
          activeSelection: s.activeSelection,
          providersCount: s.providers.length,
          permissionMode: s.tools.permissionMode ?? "acceptEdits",
          autoTaskRouting: Boolean(s.chat.autoTaskRouting),
        });
        return;
      }

      if (method === "POST" && pathname === "/v1/settings/permission") {
        const body = await this.readJsonBody(req);
        const mode = typeof body.permissionMode === "string" ? body.permissionMode : null;
        if (!mode) {
          this.sendJson(res, 400, { error: "permissionMode is required" });
          return;
        }
        const saved = this.deps.settings.update((cur) => ({
          ...cur,
          tools: {
            ...cur.tools,
            permissionMode: mode as import("../../shared/types/claudeCode").PermissionMode,
          },
        }));
        this.sendJson(res, 200, { ok: true, permissionMode: saved.tools.permissionMode });
        return;
      }

      if (method === "GET" && pathname === "/v1/models") {
        const s = this.deps.settings.get();
        const providerId = url.searchParams.get("providerId");
        const providers = providerId ? s.providers.filter((p) => p.id === providerId) : s.providers;
        const grouped = await Promise.all(
          providers.map(async (p) => ({
            providerId: p.id,
            providerName: p.name,
            format: p.format,
            configured: Boolean(p.apiKey.trim() || p.chatGptAuth?.accessToken),
            models: await this.deps.catalog.listModels(p).catch(() => []),
          })),
        );
        this.sendJson(res, 200, { activeSelection: s.activeSelection, providers: grouped });
        return;
      }

      if (method === "GET" && pathname === "/v1/chats") {
        this.sendJson(res, 200, { chats: this.deps.chats.listChats({}) });
        return;
      }

      if (method === "POST" && pathname === "/v1/chats") {
        const body = await this.readJsonBody(req);
        const s = this.deps.settings.get();
        const chat = this.deps.chats.createChat({
          title: typeof body.title === "string" ? body.title : undefined,
          folderId: typeof body.folderId === "string" ? body.folderId : null,
          agentId: typeof body.agentId === "string" ? body.agentId : s.agents.activeAgentId,
          selection: s.activeSelection ?? null,
          harnessMode: (body.harnessMode as HarnessMode | undefined) ?? "build",
        });
        this.sendJson(res, 201, { chat });
        return;
      }

      if (method === "GET" && pathname === "/v1/subagents") {
        const chatId = url.searchParams.get("chatId");
        const runs = chatId ? this.deps.runner.listSubagents(chatId) : this.deps.runner.listRecentSubagents();
        this.sendJson(res, 200, { subagents: runs });
        return;
      }

      const chatMessagesMatch = /^\/v1\/chats\/([^/]+)\/messages$/.exec(pathname);
      if (method === "GET" && chatMessagesMatch) {
        const chatId = decodeURIComponent(chatMessagesMatch[1]);
        this.sendJson(res, 200, { messages: this.deps.chats.getActiveBranch(chatId) });
        return;
      }

      const chatSendMatch = /^\/v1\/chats\/([^/]+)\/send$/.exec(pathname);
      if (method === "POST" && chatSendMatch) {
        const chatId = decodeURIComponent(chatSendMatch[1]);
        const body = await this.readJsonBody(req);
        const text = String(body.text ?? "").trim();
        if (!text) {
          this.sendJson(res, 400, { error: "text is required" });
          return;
        }
        await this.deps.runner.send({
          chatId,
          text,
          attachments: [],
          harnessMode: body.harnessMode as HarnessMode | undefined,
        });
        this.sendJson(res, 202, { ok: true, chatId });
        return;
      }

      const chatOrchMatch = /^\/v1\/chats\/([^/]+)\/orchestrate$/.exec(pathname);
      if (method === "POST" && chatOrchMatch) {
        const chatId = decodeURIComponent(chatOrchMatch[1]);
        const body = await this.readJsonBody(req);
        const prompt = String(body.prompt ?? "").trim();
        const strategy = (body.strategy as "parallel_swarm" | "council_synthesis" | "coder_critic" | undefined) ?? "parallel_swarm";
        const targets = Array.isArray(body.targets)
          ? (body.targets as Array<{ providerId: string; modelId: string; role: "architect" | "coder" | "reviewer" | "researcher" | "synthesizer" }>)
          : [];
        if (!prompt) {
          this.sendJson(res, 400, { error: "prompt is required" });
          return;
        }
        void this.deps.runner.runMultiModelOrchestration({
          chatId,
          prompt,
          strategy,
          targets,
          harnessMode: (body.harnessMode as HarnessMode | undefined) ?? "ultra_codex",
        });
        this.sendJson(res, 202, { ok: true, chatId, strategy, targetsCount: targets.length });
        return;
      }

      const chatCancelMatch = /^\/v1\/chats\/([^/]+)\/cancel$/.exec(pathname);
      if (method === "POST" && chatCancelMatch) {
        const chatId = decodeURIComponent(chatCancelMatch[1]);
        this.deps.runner.cancel(chatId);
        this.sendJson(res, 200, { ok: true });
        return;
      }

      const chatCompactMatch = /^\/v1\/chats\/([^/]+)\/compact$/.exec(pathname);
      if (method === "POST" && chatCompactMatch) {
        const chatId = decodeURIComponent(chatCompactMatch[1]);
        const result = await this.deps.runner.compact(chatId, false);
        this.sendJson(res, result.ok ? 200 : 400, result);
        return;
      }

      const chatModelMatch = /^\/v1\/chats\/([^/]+)\/model$/.exec(pathname);
      if (method === "POST" && chatModelMatch) {
        const chatId = decodeURIComponent(chatModelMatch[1]);
        const body = await this.readJsonBody(req);
        const providerId = typeof body.providerId === "string" ? body.providerId : undefined;
        const modelId = typeof body.modelId === "string" ? body.modelId : undefined;
        const reasoningEffort = (body.reasoningEffort as ReasoningEffort | null | undefined) ?? undefined;
        if (!providerId || !modelId) {
          this.sendJson(res, 400, { error: "providerId and modelId are required" });
          return;
        }
        const updated = this.deps.chats.updateChat(chatId, {
          providerId,
          modelId,
          ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
        });
        this.deps.settings.update((cur) => ({
          ...cur,
          activeSelection: {
            providerId,
            modelId,
            reasoningEffort: reasoningEffort ?? cur.activeSelection?.reasoningEffort ?? null,
          },
        }));
        this.sendJson(res, 200, { ok: true, chat: updated });
        return;
      }

      const chatStreamMatch = /^\/v1\/chats\/([^/]+)\/stream$/.exec(pathname);
      if (method === "GET" && chatStreamMatch) {
        const chatId = decodeURIComponent(chatStreamMatch[1]);
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });
        res.write(`event: ready\ndata: ${JSON.stringify({ chatId })}\n\n`);
        let set = this.sseClients.get(chatId);
        if (!set) {
          set = new Set();
          this.sseClients.set(chatId, set);
        }
        set.add(res);
        req.on("close", () => {
          set?.delete(res);
          if (set && set.size === 0) this.sseClients.delete(chatId);
        });
        return;
      }

      this.sendJson(res, 404, { error: `Unknown route: ${method} ${pathname}` });
    } catch (err) {
      this.sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  }
}
