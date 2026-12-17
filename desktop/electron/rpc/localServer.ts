import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { HarnessMode, ReasoningEffort } from "../../shared/types/entities";
import type { ApprovalDecision, ApprovalRequest, AskUserRequest, AskUserResponse, StreamDraftUpdate } from "../../shared/types/harness";
import type { ChatStore } from "../db/chatStore";
import type { RevisionStore } from "../db/revisionStore";
import type { SettingsStore } from "../db/settingsStore";
import type { ConversationRunner } from "../harness/conversationRunner";
import { getGitBranch, runGit } from "../harness/gitManager";
import type { NativeCoreBridge } from "../harness/nativeCoreBridge";
import { inspectWindowsSystemSnapshot, type SystemInspectTopic } from "../harness/toolsSystem";
import type { ModelCatalogService } from "../llm/modelCatalog";
import type { McpManager } from "../mcp/mcpManager";
import type { SkillManager } from "../mcp/skillManager";

const SKIP_SCAN_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "dist-renderer",
  "dist-electron",
  "release",
  "target",
  ".venv",
  "__pycache__",
  "build",
  ".next",
  ".turbo",
  "out",
]);

function scanWorkspaceFiles(rootDir: string, query: string, limit = 120): string[] {
  if (!rootDir || !fs.existsSync(rootDir)) return [];
  const q = query.trim().toLowerCase();
  const matches: Array<{ rel: string; score: number }> = [];
  const queue: Array<{ dir: string; prefix: string; depth: number }> = [{ dir: rootDir, prefix: "", depth: 0 }];
  let visited = 0;
  const MAX_VISITED = 2400;

  while (queue.length > 0 && visited < MAX_VISITED) {
    const cur = queue.shift()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(cur.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (visited >= MAX_VISITED) break;
      visited++;
      if (ent.name.startsWith(".") && ent.name !== ".env" && ent.name !== ".gitignore" && ent.name !== ".github") {
        if (ent.isDirectory()) continue;
      }
      if (ent.isDirectory()) {
        if (SKIP_SCAN_DIRS.has(ent.name)) continue;
        if (cur.depth < 6) {
          queue.push({
            dir: path.join(cur.dir, ent.name),
            prefix: cur.prefix ? `${cur.prefix}/${ent.name}` : ent.name,
            depth: cur.depth + 1,
          });
        }
        continue;
      }
      if (!ent.isFile()) continue;
      const rel = cur.prefix ? `${cur.prefix}/${ent.name}` : ent.name;
      if (!q) {
        matches.push({ rel, score: cur.depth });
      } else {
        const lower = rel.toLowerCase();
        const base = ent.name.toLowerCase();
        if (base === q) matches.push({ rel, score: 0 });
        else if (base.startsWith(q)) matches.push({ rel, score: 1 });
        else if (base.includes(q)) matches.push({ rel, score: 2 });
        else if (lower.includes(q)) matches.push({ rel, score: 3 });
      }
    }
  }

  matches.sort((a, b) => a.score - b.score || a.rel.length - b.rel.length || a.rel.localeCompare(b.rel));
  return matches.slice(0, limit).map((m) => m.rel);
}

export interface LocalRpcDeps {
  userDataDir: string;
  chats: ChatStore;
  settings: SettingsStore;
  runner: ConversationRunner;
  catalog: ModelCatalogService;
  revisions?: RevisionStore;
  skills?: SkillManager;
  mcp?: McpManager;
  nativeCore?: NativeCoreBridge;
  port?: number;
}

export class LocalRpcServer {
  private server: http.Server | null = null;
  private token = "";
  private actualPort = 0;
  private readonly sseClients = new Map<string, Set<http.ServerResponse>>();
  private readonly lastStreamState = new Map<string, { messageId: string; contentLen: number; reasoningLen: number }>();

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
    const prev = this.lastStreamState.get(update.chatId);
    const reset =
      !prev ||
      prev.messageId !== update.messageId ||
      update.content.length < prev.contentLen ||
      update.reasoning.length < prev.reasoningLen;

    const prevContentLen = reset ? 0 : prev.contentLen;
    const prevReasoningLen = reset ? 0 : prev.reasoningLen;
    const delta = update.content.slice(prevContentLen);
    const reasoningDelta = update.reasoning.slice(prevReasoningLen);

    if (update.status === "done" || update.status === "error") {
      this.lastStreamState.delete(update.chatId);
    } else {
      this.lastStreamState.set(update.chatId, {
        messageId: update.messageId,
        contentLen: update.content.length,
        reasoningLen: update.reasoning.length,
      });
    }

    if (!clients || clients.size === 0) return;

    // Delta-only SSE wire frame: O(delta) bytes instead of O(N²) full-text resends!
    const frame = {
      chatId: update.chatId,
      messageId: update.messageId,
      delta,
      reasoningDelta,
      contentLen: update.content.length,
      reasoningLen: update.reasoning.length,
      reset,
      activeToolName: update.activeToolName,
      awaitingApprovalId: update.awaitingApprovalId,
      status: update.status,
      errorText: update.errorText,
    };
    const payload = `event: stream\ndata: ${JSON.stringify(frame)}\n\n`;
    for (const res of Array.from(clients)) {
      if (res.writableEnded || res.destroyed) {
        clients.delete(res);
      } else {
        res.write(payload);
      }
    }
  }

  broadcastApprovalRequest(req: ApprovalRequest): void {
    const clients = this.sseClients.get(req.chatId);
    if (!clients || clients.size === 0) return;
    const payload = `event: approval\ndata: ${JSON.stringify(req)}\n\n`;
    for (const res of Array.from(clients)) {
      if (res.writableEnded || res.destroyed) {
        clients.delete(res);
      } else {
        res.write(payload);
      }
    }
  }

  broadcastAskUserRequest(req: AskUserRequest): void {
    const clients = this.sseClients.get(req.chatId);
    if (!clients || clients.size === 0) return;
    const payload = `event: ask_user\ndata: ${JSON.stringify(req)}\n\n`;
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
    if (this.server) {
      const srv = this.server;
      this.server = null;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
    try {
      const endpointPath = path.join(this.deps.userDataDir, "rpc-endpoint.json");
      const endpoint = JSON.parse(fs.readFileSync(endpointPath, "utf8")) as { pid?: unknown };
      if (endpoint.pid === process.pid) fs.unlinkSync(endpointPath);
    } catch {
      // The endpoint is a best-effort discovery file and may already be absent or replaced.
    }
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
          version: "10.0.0",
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

      if (method === "GET" && pathname === "/v1/settings/rules") {
        const s = this.deps.settings.get();
        this.sendJson(res, 200, { rules: s.tools.permissionRules ?? [] });
        return;
      }

      if (method === "POST" && pathname === "/v1/settings/rules") {
        const body = await this.readJsonBody(req);
        const op = typeof body.op === "string" ? body.op : "add";
        const curRules = this.deps.settings.get().tools.permissionRules ?? [];
        if (op === "remove" && typeof body.id === "string") {
          const next = curRules.filter((r) => r.id !== body.id);
          this.deps.settings.update((cur) => ({ ...cur, tools: { ...cur.tools, permissionRules: next } }));
          this.sendJson(res, 200, { ok: true, rules: next });
          return;
        }
        const action: "allow" | "ask" | "deny" | null =
          body.action === "allow" || body.action === "ask" || body.action === "deny" ? body.action : null;
        const pattern = typeof body.pattern === "string" ? body.pattern.trim() : "";
        if (!action || !pattern) {
          this.sendJson(res, 400, { error: "action (allow|ask|deny) and pattern are required" });
          return;
        }
        const rule = {
          id: `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          action,
          pattern,
          note: typeof body.note === "string" ? body.note : undefined,
        };
        const next = [...curRules, rule];
        this.deps.settings.update((cur) => ({ ...cur, tools: { ...cur.tools, permissionRules: next } }));
        this.sendJson(res, 201, { ok: true, rule, rules: next });
        return;
      }

      if (method === "GET" && pathname === "/v1/models") {
        const s = this.deps.settings.get();
        const providerId = url.searchParams.get("providerId");
        const cachedOnly = url.searchParams.get("cached") === "1" || url.searchParams.get("cached") === "true";
        const forceRefresh = url.searchParams.get("refresh") === "1" || url.searchParams.get("refresh") === "true";
        const providers = providerId ? s.providers.filter((p) => p.id === providerId) : s.providers;
        const grouped = cachedOnly
          ? providers.map((p) => {
              const configured = Boolean(p.apiKey.trim() || p.chatGptAuth?.accessToken);
              // Trigger silent background warm-up for configured providers so next refresh has live remote models
              if (configured) {
                void this.deps.catalog.listModels(p).catch(() => undefined);
              }
              return {
                providerId: p.id,
                providerName: p.name,
                format: p.format,
                configured,
                models: this.deps.catalog.listModelsCached(p),
              };
            })
          : await Promise.all(
              providers.map(async (p) => ({
                providerId: p.id,
                providerName: p.name,
                format: p.format,
                configured: Boolean(p.apiKey.trim() || p.chatGptAuth?.accessToken),
                models: await this.deps.catalog.listModels(p, forceRefresh).catch(() => []),
              })),
            );
        this.sendJson(res, 200, { activeSelection: s.activeSelection, cached: cachedOnly, providers: grouped });
        return;
      }

      const approvalMatch = /^\/v1\/approvals\/([^/]+)$/.exec(pathname);
      if (method === "POST" && approvalMatch) {
        const requestId = decodeURIComponent(approvalMatch[1]);
        const body = await this.readJsonBody(req);
        const rawDecision = String(body.decision ?? "deny");
        const decision: ApprovalDecision | null =
          rawDecision === "allow"
            ? "allow"
            : rawDecision === "always_session" || rawDecision === "allow_always"
              ? "always_session"
              : rawDecision === "deny"
                ? "deny"
                : null;
        if (!decision) {
          this.sendJson(res, 400, { error: "decision must be allow, always_session, or deny" });
          return;
        }
        this.deps.runner.resolveApproval(requestId, decision);
        this.sendJson(res, 200, { ok: true, id: requestId, decision });
        return;
      }

      const askUserMatch = /^\/v1\/ask-user\/([^/]+)$/.exec(pathname);
      if (method === "POST" && askUserMatch) {
        const requestId = decodeURIComponent(askUserMatch[1]);
        const body = await this.readJsonBody(req);
        const response: AskUserResponse = {
          chosen: Array.isArray(body.chosen) ? body.chosen.map(String) : [],
          custom: typeof body.custom === "string" ? body.custom : undefined,
          skipped: Boolean(body.skipped),
        };
        this.deps.runner.resolveAskUser(requestId, response);
        this.sendJson(res, 200, { ok: true, id: requestId });
        return;
      }

      const chatForkMatch = /^\/v1\/chats\/([^/]+)\/fork$/.exec(pathname);
      if (method === "POST" && chatForkMatch) {
        const chatId = decodeURIComponent(chatForkMatch[1]);
        const body = await this.readJsonBody(req);
        const messageId = typeof body.messageId === "string" && body.messageId.trim() ? body.messageId.trim() : null;
        const forked = this.deps.chats.forkChatFromMessage(chatId, messageId);
        if (!forked) {
          this.sendJson(res, 404, { error: "Chat or target message not found" });
          return;
        }
        this.sendJson(res, 201, { ok: true, chat: forked });
        return;
      }

      const chatRewindMatch = /^\/v1\/chats\/([^/]+)\/rewind$/.exec(pathname);
      if (method === "POST" && chatRewindMatch) {
        const chatId = decodeURIComponent(chatRewindMatch[1]);
        const body = await this.readJsonBody(req);
        const messageId = typeof body.messageId === "string" ? body.messageId : "";
        const scope = (body.scope === "conversation" || body.scope === "code" ? body.scope : "both") as
          | "both"
          | "conversation"
          | "code";
        const branch = this.deps.chats.getActiveBranch(chatId);
        const targetMsg = branch.find((m) => m.id === messageId);
        if (!targetMsg) {
          this.sendJson(res, 404, { error: "Target checkpoint message not found in active branch" });
          return;
        }
        let outcomes: Array<{ path: string; status: string; message?: string }> = [];
        if ((scope === "code" || scope === "both") && this.deps.revisions) {
          const toUndo = this.deps.revisions
            .listForChat(chatId)
            .filter((r) => !r.rolledBack && r.createdAt >= targetMsg.createdAt)
            .map((r) => r.id);
          if (toUndo.length > 0) {
            outcomes = this.deps.revisions.rollback(toUndo, "undo", Boolean(body.overwrite));
          }
        }
        if (scope === "conversation" || scope === "both") {
          this.deps.chats.updateChat(chatId, { leafId: targetMsg.id });
          this.broadcastChatChanged(chatId);
        }
        this.sendJson(res, 200, {
          ok: true,
          scope,
          rewoundTo: targetMsg.id,
          rolledBackFiles: outcomes.length,
          outcomes,
        });
        return;
      }

      const chatStatsMatch = /^\/v1\/chats\/([^/]+)\/stats$/.exec(pathname);
      if (method === "GET" && chatStatsMatch) {
        const chatId = decodeURIComponent(chatStatsMatch[1]);
        const msgs = this.deps.chats.getActiveBranch(chatId);
        let promptTokens = 0;
        let completionTokens = 0;
        let cachedTokens = 0;
        let costUsd = 0;
        for (const m of msgs) {
          if (m.promptTokens) promptTokens = Math.max(promptTokens, m.promptTokens);
          if (m.completionTokens) completionTokens += m.completionTokens;
          if (m.cachedTokens) cachedTokens += m.cachedTokens;
          if (m.costUsd) costUsd += m.costUsd;
        }
        this.sendJson(res, 200, {
          chatId,
          messagesCount: msgs.length,
          promptTokens,
          completionTokens,
          cachedTokens,
          costUsd: Number(costUsd.toFixed(6)),
          revisionsCount: this.deps.revisions?.listForChat(chatId).length ?? 0,
        });
        return;
      }

      const asciiPath = path.join(this.deps.userDataDir, "custom-ascii.json");
      if (method === "GET" && pathname === "/v1/ascii") {
        let art: unknown = null;
        try {
          if (fs.existsSync(asciiPath)) {
            art = JSON.parse(fs.readFileSync(asciiPath, "utf8"));
          }
        } catch {
          art = null;
        }
        this.sendJson(res, 200, { art });
        return;
      }

      if (method === "POST" && pathname === "/v1/ascii") {
        const body = await this.readJsonBody(req);
        if (body.clear) {
          try {
            if (fs.existsSync(asciiPath)) fs.unlinkSync(asciiPath);
          } catch {
            /* ignore */
          }
          this.sendJson(res, 200, { ok: true, cleared: true });
          return;
        }
        if (!body.art || typeof body.art !== "object") {
          this.sendJson(res, 400, { error: "art object or clear: true is required" });
          return;
        }
        fs.mkdirSync(this.deps.userDataDir, { recursive: true });
        fs.writeFileSync(asciiPath, JSON.stringify(body.art), "utf8");
        this.sendJson(res, 200, { ok: true, art: body.art });
        return;
      }

      if (method === "GET" && pathname === "/v1/system/inspect") {
        const rawTopic = url.searchParams.get("topic") || "overview";
        const allowed: SystemInspectTopic[] = ["overview", "drivers", "processes", "services", "network", "kernel"];
        const topic: SystemInspectTopic = allowed.includes(rawTopic as SystemInspectTopic)
          ? (rawTopic as SystemInspectTopic)
          : "overview";
        const filter = url.searchParams.get("filter") || "";
        const snap = await inspectWindowsSystemSnapshot(topic, filter);
        this.sendJson(res, 200, snap);
        return;
      }

      const chatRevsMatch = /^\/v1\/chats\/([^/]+)\/revisions$/.exec(pathname);
      if (method === "GET" && chatRevsMatch) {
        const chatId = decodeURIComponent(chatRevsMatch[1]);
        const revisions = this.deps.revisions?.listForChat(chatId) ?? [];
        this.sendJson(res, 200, { revisions });
        return;
      }

      const revDiffMatch = /^\/v1\/revisions\/([^/]+)\/diff$/.exec(pathname);
      if (method === "GET" && revDiffMatch) {
        const revId = decodeURIComponent(revDiffMatch[1]);
        const diff = this.deps.revisions?.getDiffPayload(revId) ?? null;
        if (!diff) {
          this.sendJson(res, 404, { error: "Revision not found" });
          return;
        }
        this.sendJson(res, 200, { diff });
        return;
      }

      if (method === "POST" && pathname === "/v1/revisions/rollback") {
        const body = await this.readJsonBody(req);
        const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
        const direction = body.direction === "redo" ? "redo" : "undo";
        const overwrite = Boolean(body.overwrite);
        if (ids.length === 0) {
          this.sendJson(res, 400, { error: "ids array is required" });
          return;
        }
        const outcomes = this.deps.revisions?.rollback(ids, direction, overwrite) ?? [];
        this.sendJson(res, 200, { ok: true, direction, outcomes });
        return;
      }

      if (method === "GET" && pathname === "/v1/skills") {
        const skills = (this.deps.skills?.list() ?? []).map((s) => ({
          name: s.name,
          description: s.description,
          enabled: s.enabled,
          source: s.source ?? "local",
        }));
        this.sendJson(res, 200, { skills });
        return;
      }

      if (method === "GET" && pathname === "/v1/mcp") {
        this.sendJson(res, 200, {
          states: this.deps.mcp?.listStates() ?? [],
          connected: this.deps.mcp?.listConnectedSummary() ?? [],
        });
        return;
      }

      if (method === "GET" && pathname === "/v1/workspace/git") {
        const cwd = url.searchParams.get("cwd") || process.cwd();
        const [branch, statusRes] = await Promise.all([
          getGitBranch(cwd),
          runGit(cwd, ["status", "--short"], 4_000),
        ]);
        const files = statusRes.ok
          ? statusRes.stdout
              .split(/\r?\n/)
              .map((l) => l.trimEnd())
              .filter(Boolean)
          : [];
        this.sendJson(res, 200, { cwd, branch, dirtyCount: files.length, files: files.slice(0, 80) });
        return;
      }

      if (method === "POST" && pathname === "/v1/workspace/commit") {
        const body = await this.readJsonBody(req);
        const cwd = typeof body.cwd === "string" && body.cwd.trim() ? body.cwd.trim() : process.cwd();
        const message = typeof body.message === "string" ? body.message.trim() : "";
        if (!message) {
          this.sendJson(res, 400, { error: "Commit message is required" });
          return;
        }
        const addRes = await runGit(cwd, ["add", "-A"], 12_000);
        if (!addRes.ok) {
          this.sendJson(res, 400, { ok: false, error: addRes.stderr || "git add failed" });
          return;
        }
        const commitRes = await runGit(cwd, ["commit", "-m", message], 15_000);
        this.sendJson(res, commitRes.ok ? 200 : 400, {
          ok: commitRes.ok,
          stdout: commitRes.stdout.trim(),
          stderr: commitRes.stderr.trim(),
        });
        return;
      }

      if (method === "GET" && pathname === "/v1/workspace/files") {
        const cwd = url.searchParams.get("cwd") || process.cwd();
        const q = url.searchParams.get("q") || "";
        const files = this.deps.nativeCore
          ? await this.deps.nativeCore.searchFiles(cwd, q, 120)
          : scanWorkspaceFiles(cwd, q, 120);
        this.sendJson(res, 200, { cwd, files });
        return;
      }

      if (method === "GET" && pathname === "/v1/workspace/repo-map") {
        const cwd = url.searchParams.get("cwd") || process.cwd();
        const maxBytes = Number(url.searchParams.get("maxBytes") || 4096);
        if (this.deps.nativeCore) {
          const map = await this.deps.nativeCore.generateRepoMap(cwd, 4_000, maxBytes);
          this.sendJson(res, 200, map);
        } else {
          const files = scanWorkspaceFiles(cwd, "", 80);
          this.sendJson(res, 200, {
            engine: "ts-fallback",
            root: cwd,
            total_files: files.length,
            included_files: files.length,
            text: `Repo Map (${files.length} files):\n${files.map((f) => `- ${f}`).join("\n")}`,
          });
        }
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
        // Disable Nagle's algorithm so every streamed token flushes immediately with 0ms TCP buffering!
        req.socket?.setNoDelay(true);
        res.socket?.setNoDelay(true);
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        });
        res.flushHeaders?.();
        res.write(`event: ready\ndata: ${JSON.stringify({ chatId })}\n\n`);
        let set = this.sseClients.get(chatId);
        if (!set) {
          set = new Set();
          this.sseClients.set(chatId, set);
        }
        set.add(res);
        req.on("close", () => {
          set?.delete(res);
          if (set && set.size === 0) {
            this.sseClients.delete(chatId);
            this.lastStreamState.delete(chatId);
          }
        });
        return;
      }

      this.sendJson(res, 404, { error: `Unknown route: ${method} ${pathname}` });
    } catch (err) {
      this.sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  }
}
