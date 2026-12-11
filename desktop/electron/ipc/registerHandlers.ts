import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, shell } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PermissionMode, ScheduleCadence } from "../../shared/types/claudeCode";
import type { ChatEntity, HarnessMode, MemoryTier } from "../../shared/types/entities";
import type { ApprovalDecision, AskUserResponse, FileTreeNode } from "../../shared/types/harness";
import type { AppSettings, EngineMode, McpServerConfig, ModelSelection, ProviderProfile } from "../../shared/types/settings";
import {
  applyEngineModeSwitch,
  DEFAULT_GOD_MODE_MODEL,
  isCloudConnected,
  normalizedGatewayUrl,
} from "../../shared/domain/engineModeSwitcher";
import { DEFAULT_GATEWAY_URL, MANAGED_PROVIDER_ID } from "../../shared/types/settings";
import type { ChatStore } from "../db/chatStore";
import {
  buildMemoryZipBytes,
  decryptMemorySnapshot,
  encodeMemoryJson,
  encryptMemorySnapshot,
  parseMemoryZipOrJson,
  sha256Hex,
} from "../db/memoryBackup";
import type { MemoryStore } from "../db/memoryStore";
import type { RevisionStore } from "../db/revisionStore";
import type { SettingsStore } from "../db/settingsStore";
import type { ConversationRunner } from "../harness/conversationRunner";
import { prepareAttachment } from "../harness/documentExtractor";
import { createGitWorktree, getGitBranch, listGitWorktrees, removeGitWorktree, runGit } from "../harness/gitManager";
import type { PtyManager } from "../harness/ptyManager";
import type { SchedulerService } from "../harness/schedulerService";
import type { Kx3GatewayClient } from "../llm/gatewayClient";
import type { HttpPool } from "../llm/httpPool";
import type { ModelCatalogService } from "../llm/modelCatalog";
import type { VoiceService } from "../llm/voiceClient";
import { buildFirecrawlMcpConfig, FIRECRAWL_MCP_URL, type McpManager } from "../mcp/mcpManager";
import type { SkillManager } from "../mcp/skillManager";
import { parseSetupDeepLink } from "../security/setupDeepLink";

export interface IpcServices {
  getMainWindow: () => BrowserWindow | null;
  settings: SettingsStore;
  http: HttpPool;
  gateway: Kx3GatewayClient;
  catalog: ModelCatalogService;
  voice: VoiceService;
  chats: ChatStore;
  incognitoChats: ChatStore;
  memories: MemoryStore;
  revisions: RevisionStore;
  runner: ConversationRunner;
  pty: PtyManager;
  scheduler: SchedulerService;
  mcp: McpManager;
  skills: SkillManager;
  paths: { userData: string; uploads: string; workspace: string; rgBinary: string | null };
}

const TREE_IGNORED = new Set([".git", "node_modules", "build", ".gradle", "__pycache__", ".venv", "dist", "dist-electron", "dist-renderer", "release", "target"]);

function buildFileTree(root: string, dir: string, depth: number): FileTreeNode[] {
  if (depth <= 0 || !fs.existsSync(dir)) return [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  } catch {
    return [];
  }
  const nodes: FileTreeNode[] = [];
  for (const e of entries.slice(0, 150)) {
    if (TREE_IGNORED.has(e.name)) continue;
    const full = path.join(dir, e.name);
    const rel = path.relative(root, full).replace(/\\/g, "/");
    if (e.isDirectory()) {
      nodes.push({ name: e.name, path: full, relPath: rel, isDir: true, children: buildFileTree(root, full, depth - 1) });
    } else if (e.isFile()) {
      let size = 0;
      try { size = fs.statSync(full).size; } catch { /* ignore */ }
      nodes.push({ name: e.name, path: full, relPath: rel, isDir: false, size });
    }
  }
  return nodes;
}

export function registerIpcHandlers(svc: IpcServices): void {
  const storeFor = (incognito?: boolean) => (incognito ? svc.incognitoChats : svc.chats);

  // ---- Window ----
  ipcMain.handle("window:minimize", () => svc.getMainWindow()?.minimize());
  ipcMain.handle("window:toggleMaximize", () => {
    const win = svc.getMainWindow();
    if (!win) return false;
    if (win.isMaximized()) { win.unmaximize(); return false; }
    win.maximize();
    return true;
  });
  ipcMain.handle("window:close", () => svc.getMainWindow()?.close());
  ipcMain.handle("window:isMaximized", () => svc.getMainWindow()?.isMaximized() ?? false);
  ipcMain.handle("window:openExternal", (_, url: string) => shell.openExternal(url));
  ipcMain.handle("window:showInFolder", (_, filePath: string) => shell.showItemInFolder(filePath));
  ipcMain.handle("window:openFolderPath", (_, dirPath: string) => shell.openPath(dirPath));
  ipcMain.handle("window:pickDirectory", async () => {
    const res = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });
  ipcMain.handle("window:pickFiles", async (_, filters?: Array<{ name: string; extensions: string[] }>) => {
    const res = await dialog.showOpenDialog({ properties: ["openFile", "multiSelections"], filters });
    return res.canceled ? [] : res.filePaths;
  });
  ipcMain.handle("window:captureScreen", async () => {
    const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1920, height: 1080 } });
    const primary = sources[0];
    if (!primary) return null;
    const png = primary.thumbnail.toPNG();
    fs.mkdirSync(svc.paths.uploads, { recursive: true });
    const name = `screenshot_${Date.now()}.png`;
    const localPath = path.join(svc.paths.uploads, name);
    fs.writeFileSync(localPath, png);
    return { dataUrl: `data:image/png;base64,${png.toString("base64")}`, localPath, name };
  });

  // ---- Settings & Deep Link ----
  ipcMain.handle("settings:get", () => svc.settings.get());
  ipcMain.handle("settings:save", (_, next: AppSettings) => {
    const saved = svc.settings.save(next);
    svc.http.updateSettings(saved.network);
    return saved;
  });
  ipcMain.handle("settings:switchEngineMode", (_, mode: EngineMode) => {
    const out = applyEngineModeSwitch(svc.settings.get(), mode);
    if (out.ok) svc.settings.save(out.settings);
    return out;
  });
  ipcMain.handle("settings:applySetupDeepLink", async (_, rawLink: string) => {
    const parsed = parseSetupDeepLink(rawLink, true);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    const { gatewayUrl, accessKey } = parsed.payload;
    const cur = svc.settings.get();
    const hasLocalByok = cur.providers.some((p) => p.id !== MANAGED_PROVIDER_ID && p.apiKey.trim().length > 0);
    const targetMode: EngineMode = hasLocalByok ? "HYBRID" : "GOD_MODE";

    let accessToken = accessKey;
    let refreshToken = "";
    let userLabel = "owner";
    let rpmLimit = cur.cloud.rpmLimit;
    let dailyTokenQuota = cur.cloud.dailyTokenQuota;
    try {
      const session = await svc.gateway.exchangeAccessKey(gatewayUrl, accessKey);
      if (session.accessToken) accessToken = session.accessToken;
      refreshToken = session.refreshToken;
      userLabel = session.user.label || "owner";
      rpmLimit = session.user.rpmLimit;
      dailyTokenQuota = session.user.dailyTokenQuota;
    } catch {
      // fallback to raw access key (supported by Worker Bearer middleware)
    }

    const updated = svc.settings.update((s) => ({
      ...s,
      cloud: {
        ...s.cloud,
        mode: targetMode,
        enabled: true,
        autoBaseUrl: gatewayUrl.toLowerCase() === DEFAULT_GATEWAY_URL.toLowerCase(),
        baseUrl: gatewayUrl,
        accessToken,
        refreshToken,
        userLabel,
        rpmLimit,
        dailyTokenQuota,
      },
    }));
    const switched = applyEngineModeSwitch(updated, targetMode);
    const finalSettings = svc.settings.save(switched.settings);
    const ping = await svc.gateway.pingHealth(gatewayUrl);
    return { ok: true, mode: targetMode, latencyMs: ping.ok ? ping.latencyMs : null, settings: finalSettings };
  });
  ipcMain.handle("settings:exportEncryptedKeys", async (_, passphrase: string) => {
    const res = await dialog.showSaveDialog({
      defaultPath: "invokerkx3-keys.kx3backup",
      filters: [{ name: "InvokerKX3 Encrypted Backup", extensions: ["kx3backup"] }],
    });
    if (res.canceled || !res.filePath) return { ok: false };
    fs.writeFileSync(res.filePath, svc.settings.exportEncryptedProfile(passphrase), "utf8");
    return { ok: true, path: res.filePath };
  });
  ipcMain.handle("settings:importEncryptedKeys", async (_, passphrase: string) => {
    const res = await dialog.showOpenDialog({
      properties: ["openFile"],
      filters: [{ name: "InvokerKX3 Encrypted Backup", extensions: ["kx3backup", "json"] }],
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false };
    try {
      const raw = fs.readFileSync(res.filePaths[0], "utf8");
      const settings = svc.settings.importEncryptedProfile(raw, passphrase);
      return { ok: true, settings };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Wrong passphrase or invalid file" };
    }
  });
  ipcMain.handle("settings:getRuntimeInfo", () => {
    const bundledPy = [
      path.join(process.resourcesPath ?? "", "resources", "python", "python.exe"),
      path.resolve(__dirname, "..", "..", "..", "resources", "python", "python.exe"),
    ].find((c) => fs.existsSync(c));
    return {
      node: process.version,
      python: bundledPy ? `Embedded Python 3.13 (${bundledPy})` : "System Python (PATH)",
      git: "Git Windows native",
      rgPath: svc.paths.rgBinary ?? "fallback",
      userDataDir: svc.paths.userData,
      osLabel: `${os.platform()} ${os.release()} (${os.arch()})`,
    };
  });

  // ---- Gateway & Models ----
  ipcMain.handle("gateway:pingHealth", (_, baseUrl: string) => svc.gateway.pingHealth(baseUrl));
  ipcMain.handle("gateway:fetchStatus", async () => {
    const cloud = svc.settings.get().cloud;
    if (!isCloudConnected(cloud)) return null;
    try { return await svc.gateway.fetchStatus(normalizedGatewayUrl(cloud), cloud.accessToken); } catch { return null; }
  });
  ipcMain.handle("gateway:probeModels", async () => {
    const cloud = svc.settings.get().cloud;
    if (!isCloudConnected(cloud)) return null;
    try { return await svc.gateway.probeModels(normalizedGatewayUrl(cloud), cloud.accessToken); } catch { return null; }
  });
  ipcMain.handle("gateway:exchangeAccessKey", async (_, baseUrl: string, accessKey: string) => {
    try {
      const session = await svc.gateway.exchangeAccessKey(baseUrl, accessKey);
      const updated = svc.settings.update((s) => ({
        ...s,
        cloud: {
          ...s.cloud,
          baseUrl: baseUrl.trim().replace(/\/+$/, ""),
          autoBaseUrl: baseUrl.trim().replace(/\/+$/, "").toLowerCase() === DEFAULT_GATEWAY_URL.toLowerCase(),
          accessToken: session.accessToken,
          refreshToken: session.refreshToken,
          userLabel: session.user.label || "owner",
          rpmLimit: session.user.rpmLimit,
          dailyTokenQuota: session.user.dailyTokenQuota,
          dailyTokensUsed: session.user.dailyTokensUsed,
          enabled: true,
        },
      }));
      const switched = applyEngineModeSwitch(updated, "GOD_MODE");
      return { ok: true, settings: svc.settings.save(switched.settings) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("gateway:listModels", async (_, providerId: string) => {
    const p = svc.settings.get().providers.find((x) => x.id === providerId);
    if (!p) return [];
    return svc.catalog.listModels(p);
  });
  ipcMain.handle("gateway:detectLocalServers", () => svc.catalog.detectLocalServers());
  ipcMain.handle("gateway:startChatGptOAuth", () => svc.catalog.startChatGptDeviceCode());
  ipcMain.handle("gateway:pollChatGptOAuth", async (_, providerId: string, deviceAuthId: string, userCode: string, intervalSeconds: number) => {
    try {
      const auth = await svc.catalog.pollChatGptDeviceAuth(deviceAuthId, userCode, intervalSeconds);
      svc.settings.update((s) => ({
        ...s,
        providers: s.providers.map((p) => (p.id === providerId ? { ...p, chatGptAuth: auth } : p)),
      }));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // ---- Chats & Folders ----
  ipcMain.handle("chats:listFolders", () => svc.chats.listFolders());
  ipcMain.handle("chats:createFolder", async (_, input: { name: string; workspacePath?: string | null; colorKey?: string | null; iconKey?: string | null }) => {
    let wsPath = input.workspacePath ?? null;
    if (!wsPath) {
      const slug = input.name.toLowerCase().replace(/[^a-z0-9а-яё]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "project";
      wsPath = path.join(svc.paths.workspace, "projects", slug);
      fs.mkdirSync(wsPath, { recursive: true });
      const readme = path.join(wsPath, "README.md");
      if (!fs.existsSync(readme)) fs.writeFileSync(readme, `# ${input.name}\n\nProject folder created in InvokerKX3 Desktop.\n`, "utf8");
    }
    const gitBranch = await getGitBranch(wsPath);
    return svc.chats.createFolder({ ...input, workspacePath: wsPath, gitBranch });
  });
  ipcMain.handle("chats:bindFolderWorkspace", async (_, folderId: string, workspacePath: string) => {
    const gitBranch = await getGitBranch(workspacePath);
    return svc.chats.updateFolder(folderId, { workspacePath, gitBranch });
  });
  ipcMain.handle("chats:deleteFolder", (_, folderId: string) => svc.chats.deleteFolder(folderId));
  ipcMain.handle("chats:listChats", (_, filter?: { archived?: boolean; trashed?: boolean; incognito?: boolean }) =>
    storeFor(filter?.incognito).listChats(filter),
  );
  ipcMain.handle("chats:createChat", (_, input: { title?: string; folderId?: string | null; agentId?: string | null; selection?: ModelSelection | null; harnessMode?: HarnessMode; incognito?: boolean }) =>
    storeFor(input.incognito).createChat(input),
  );
  ipcMain.handle("chats:updateChat", (_, chatId: string, patch: Partial<ChatEntity>, incognito?: boolean) =>
    storeFor(incognito).updateChat(chatId, patch),
  );
  ipcMain.handle("chats:trashChat", (_, chatId: string) => { svc.chats.updateChat(chatId, { trashedAt: Date.now() }); });
  ipcMain.handle("chats:restoreChat", (_, chatId: string) => { svc.chats.updateChat(chatId, { trashedAt: null }); });
  ipcMain.handle("chats:archiveChat", (_, chatId: string, archived: boolean) => { svc.chats.updateChat(chatId, { archivedAt: archived ? Date.now() : null }); });
  ipcMain.handle("chats:deleteChatPermanent", (_, chatId: string) => {
    svc.revisions.forgetForChat(chatId);
    svc.chats.deleteChatPermanent(chatId);
  });
  ipcMain.handle("chats:getMessages", (_, chatId: string, incognito?: boolean) => storeFor(incognito).getActiveBranch(chatId));
  ipcMain.handle("chats:searchMessages", (_, query: string) => svc.chats.searchMessages(query));
  ipcMain.handle("chats:exportChatMarkdown", async (_, chatId: string) => {
    const md = svc.chats.exportMarkdown(chatId);
    const res = await dialog.showSaveDialog({ defaultPath: `chat-${chatId.slice(0, 8)}.md`, filters: [{ name: "Markdown", extensions: ["md"] }] });
    if (res.canceled || !res.filePath) return { ok: false };
    fs.writeFileSync(res.filePath, md, "utf8");
    return { ok: true, path: res.filePath };
  });
  ipcMain.handle("chats:sendMessage", (_, input) => svc.runner.send(input));
  ipcMain.handle("chats:editMessage", (_, chatId: string, messageId: string, text: string, incognito?: boolean) =>
    svc.runner.editAndResend(chatId, messageId, text, incognito),
  );
  ipcMain.handle("chats:regenerateMessage", (_, chatId: string, messageId: string, incognito?: boolean) =>
    svc.runner.regenerate(chatId, messageId, incognito),
  );
  ipcMain.handle("chats:cancelStream", (_, chatId: string) => svc.runner.cancel(chatId));
  ipcMain.handle("chats:compactChat", (_, chatId: string, incognito?: boolean) => svc.runner.compact(chatId, incognito));
  ipcMain.handle("chats:prepareAttachments", async (_, filePaths: string[]) =>
    Promise.all(filePaths.map((fp) => prepareAttachment(fp, svc.paths.uploads))),
  );
  ipcMain.handle("chats:resolveApproval", (_, reqId: string, decision: ApprovalDecision) => svc.runner.resolveApproval(reqId, decision));
  ipcMain.handle("chats:resolveAskUser", (_, reqId: string, response: AskUserResponse) => svc.runner.resolveAskUser(reqId, response));
  ipcMain.handle("chats:askSideQuestion", (_, chatId: string | null, question: string, incognito?: boolean) =>
    svc.runner.askSideQuestion(chatId, question, Boolean(incognito)),
  );

  // ---- Claude Code Hooks & Scheduled Tasks ----
  ipcMain.handle("claude:getHookLogs", () => svc.runner.getHookLogs());
  ipcMain.handle("claude:listScheduledTasks", () => svc.scheduler.list());
  ipcMain.handle(
    "claude:createScheduledTask",
    (
      _,
      input: {
        name: string;
        prompt: string;
        folderId?: string | null;
        agentId?: string | null;
        permissionMode?: PermissionMode;
        cadence: ScheduleCadence;
        intervalMinutes?: number;
      },
    ) => svc.scheduler.create(input),
  );
  ipcMain.handle("claude:toggleScheduledTask", (_, id: string, enabled: boolean) => svc.scheduler.setEnabled(id, enabled));
  ipcMain.handle("claude:deleteScheduledTask", (_, id: string) => svc.scheduler.remove(id));
  ipcMain.handle("claude:runScheduledTaskNow", (_, id: string) => svc.scheduler.runNow(id));

  // ---- Workspace, Revisions, Git ----
  ipcMain.handle("workspace:listTree", (_, rootPath: string, depth = 3) => buildFileTree(rootPath, rootPath, depth));
  ipcMain.handle("workspace:readFile", (_, filePath: string) => {
    const stat = fs.statSync(filePath);
    const truncated = stat.size > 1024 * 1024;
    const content = fs.readFileSync(filePath, "utf8").slice(0, 512 * 1024);
    return { content, truncated };
  });
  ipcMain.handle("workspace:writeFile", (_, filePath: string, content: string) => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, "utf8");
  });
  ipcMain.handle("workspace:getIndex", (_, rootPath: string) => {
    const f = path.join(rootPath, ".kx3-index.json");
    return { raw: fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null };
  });
  ipcMain.handle("workspace:getProgressMd", (_, rootPath: string) => {
    const f = path.join(rootPath, "PROGRESS.md");
    return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
  });
  ipcMain.handle("workspace:listRevisions", (_, chatId: string) => svc.revisions.listForChat(chatId));
  ipcMain.handle("workspace:getRevisionDiff", (_, revisionId: string) => svc.revisions.getDiffPayload(revisionId));
  ipcMain.handle("workspace:rollbackRevisions", (_, ids: string[], direction: "undo" | "redo", overwrite?: boolean) =>
    svc.revisions.rollback(ids, direction, overwrite),
  );
  ipcMain.handle("workspace:gitStatus", async (_, rootPath: string) => {
    const [branch, statusRes, worktrees] = await Promise.all([
      getGitBranch(rootPath),
      runGit(rootPath, ["status", "--short", "--branch"], 6_000),
      listGitWorktrees(rootPath),
    ]);
    return { branch, status: statusRes.stdout.trim(), worktrees };
  });
  ipcMain.handle("workspace:gitCreateWorktree", (_, rootPath: string, branchName: string) => createGitWorktree(rootPath, branchName));
  ipcMain.handle("workspace:gitRemoveWorktree", (_, rootPath: string, wtPath: string) => removeGitWorktree(rootPath, wtPath));
  ipcMain.handle("workspace:listAppFiles", () => {
    const out: Array<{ name: string; path: string; size: number; modifiedAt: number; category: "upload" | "workspace" | "artifact" }> = [];
    const scan = (dir: string, cat: "upload" | "workspace") => {
      if (!fs.existsSync(dir)) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true }).slice(0, 100)) {
        if (!e.isFile()) continue;
        const p = path.join(dir, e.name);
        const st = fs.statSync(p);
        out.push({ name: e.name, path: p, size: st.size, modifiedAt: st.mtimeMs, category: cat });
      }
    };
    scan(svc.paths.uploads, "upload");
    scan(svc.paths.workspace, "workspace");
    return out.sort((a, b) => b.modifiedAt - a.modifiedAt);
  });

  // ---- PTY ----
  ipcMain.handle("pty:create", (_, cwd: string, shellName?: string) => svc.pty.create(cwd, shellName));
  ipcMain.handle("pty:write", (_, id: string, data: string) => svc.pty.write(id, data));
  ipcMain.handle("pty:resize", (_, id: string, cols: number, rows: number) => svc.pty.resize(id, cols, rows));
  ipcMain.handle("pty:kill", (_, id: string) => svc.pty.kill(id));

  // ---- MCP & Skills ----
  ipcMain.handle("mcp:listStates", () => svc.mcp.listStates());
  ipcMain.handle("mcp:syncServers", (_, servers: McpServerConfig[]) => svc.mcp.syncServers(servers));
  ipcMain.handle("mcp:importExternalConfig", async () => {
    const found = svc.mcp.discoverExternalMcpConfigs();
    if (found.servers.length === 0) return { imported: 0, servers: [] };
    svc.settings.update((s) => ({
      ...s,
      tools: { ...s.tools, mcpServers: [...s.tools.mcpServers, ...found.servers] },
    }));
    await svc.mcp.syncServers(svc.settings.get().tools.mcpServers);
    return { imported: found.servers.length, servers: found.servers, source: found.source };
  });
  ipcMain.handle("mcp:getFirecrawlStatus", () => {
    const auth = svc.mcp.detectFirecrawlCliAuth();
    const fcSrv = svc.settings.get().tools.mcpServers.find((s) => /firecrawl/i.test(s.name) || /mcp\.firecrawl\.dev/i.test(s.url));
    const st = fcSrv ? svc.mcp.listStates().find((m) => m.serverId === fcSrv.id) : undefined;
    const fcSkills = svc.skills.list().filter((sk) => sk.name.startsWith("firecrawl"));
    return {
      authenticated: auth.authenticated,
      source: auth.source,
      configured: Boolean(fcSrv),
      status: st?.status ?? (fcSrv ? "disconnected" : "not_configured"),
      toolCount: st?.toolCount ?? 0,
      firecrawlSkillsCount: fcSkills.length,
      error: st?.error,
    };
  });
  ipcMain.handle("mcp:connectFirecrawl", async () => {
    const auth = svc.mcp.detectFirecrawlCliAuth();
    const cur = svc.settings.get();
    const existing = cur.tools.mcpServers.find((s) => /firecrawl/i.test(s.name) || /mcp\.firecrawl\.dev/i.test(s.url));
    const nextServers = existing
      ? cur.tools.mcpServers.map((s) =>
          s.id === existing.id ? { ...s, url: FIRECRAWL_MCP_URL, transport: "streamable_http" as const, enabled: true } : s,
        )
      : [...cur.tools.mcpServers, buildFirecrawlMcpConfig()];
    const saved = svc.settings.save({ ...cur, tools: { ...cur.tools, mcpServers: nextServers } });
    const target = saved.tools.mcpServers.find((s) => /firecrawl/i.test(s.name) || /mcp\.firecrawl\.dev/i.test(s.url))!;
    await svc.mcp.disconnect(target.id);
    const states = await svc.mcp.syncServers(saved.tools.mcpServers);
    const st = states.find((m) => m.serverId === target.id);
    const skillsCount = svc.skills.list().filter((sk) => sk.name.startsWith("firecrawl")).length;
    return {
      ok: st?.status === "connected",
      authenticated: auth.authenticated,
      status: st?.status ?? "error",
      toolCount: st?.toolCount ?? 0,
      skillsCount,
      error: st?.error,
    };
  });

  ipcMain.handle("skills:list", () => svc.skills.list());
  ipcMain.handle("skills:setEnabled", (_, name: string, enabled: boolean) => svc.skills.setEnabled(name, enabled));
  ipcMain.handle("skills:setBulkEnabled", (_, names: string[], enabled: boolean) => svc.skills.setBulkEnabled(names, enabled));
  ipcMain.handle("skills:remove", (_, name: string) => svc.skills.remove(name));
  ipcMain.handle("skills:importZip", async () => {
    const res = await dialog.showOpenDialog({
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Skill Archive (.zip)", extensions: ["zip"] }],
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, count: 0, skills: svc.skills.list() };
    try {
      let total = 0;
      for (const fp of res.filePaths) {
        total += svc.skills.installFromZipBytes(new Uint8Array(fs.readFileSync(fp)), false);
      }
      return { ok: true, count: total, skills: svc.skills.list() };
    } catch (err) {
      return { ok: false, count: 0, error: err instanceof Error ? err.message : String(err), skills: svc.skills.list() };
    }
  });
  ipcMain.handle("skills:importFolder", async () => {
    const res = await dialog.showOpenDialog({
      title: "Выберите папку со скиллом или пакетом скиллов",
      properties: ["openDirectory"],
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false, count: 0, skills: svc.skills.list() };
    try {
      const count = svc.skills.installFromDirectory(res.filePaths[0]);
      if (count === 0) {
        return { ok: false, count: 0, error: "В выбранной папке не найдено файлов SKILL.md", skills: svc.skills.list() };
      }
      return { ok: true, count, skills: svc.skills.list() };
    } catch (err) {
      return { ok: false, count: 0, error: err instanceof Error ? err.message : String(err), skills: svc.skills.list() };
    }
  });
  ipcMain.handle("skills:importGithub", async (_, url: string) => {
    try {
      const count = await svc.skills.installFromGithubUrl(url);
      return { ok: true, count, skills: svc.skills.list() };
    } catch (err) {
      return { ok: false, count: 0, error: err instanceof Error ? err.message : String(err), skills: svc.skills.list() };
    }
  });

  // ---- Memory & Reminders ----
  ipcMain.handle("memory:list", () => svc.memories.list());
  ipcMain.handle("memory:save", (_, tier: MemoryTier, title: string, content: string) => svc.memories.save(tier, title, content));
  ipcMain.handle("memory:update", (_, id: string, patch: { tier?: MemoryTier; title?: string; content?: string }) => svc.memories.update(id, patch));
  ipcMain.handle("memory:remove", (_, id: string) => svc.memories.delete(id));
  ipcMain.handle("memory:search", (_, query: string, limit?: number) => svc.memories.search(query, limit));
  ipcMain.handle("memory:exportZip", async () => {
    const res = await dialog.showSaveDialog({ defaultPath: "invokerkx3-memories.zip", filters: [{ name: "ZIP Archive", extensions: ["zip"] }] });
    if (res.canceled || !res.filePath) return { ok: false };
    fs.writeFileSync(res.filePath, buildMemoryZipBytes(svc.memories.list()));
    return { ok: true, path: res.filePath };
  });
  ipcMain.handle("memory:importZipOrJson", async () => {
    const res = await dialog.showOpenDialog({ properties: ["openFile"], filters: [{ name: "Memory Backup", extensions: ["zip", "json"] }] });
    if (res.canceled || !res.filePaths[0]) return { ok: false, count: 0 };
    try {
      const items = parseMemoryZipOrJson(new Uint8Array(fs.readFileSync(res.filePaths[0])));
      const count = svc.memories.upsertImported(items);
      return { ok: true, count };
    } catch (err) {
      return { ok: false, count: 0, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("memory:cloudSyncPush", async (_, passphrase: string) => {
    const cloud = svc.settings.get().cloud;
    if (!isCloudConnected(cloud)) return { ok: false, error: "God Mode backend is not connected." };
    try {
      const json = encodeMemoryJson(svc.memories.list());
      const ciphertext = encryptMemorySnapshot(json, passphrase);
      await svc.gateway.pushSyncSnapshot(normalizedGatewayUrl(cloud), cloud.accessToken, ciphertext, sha256Hex(json), 1);
      svc.settings.update((s) => ({ ...s, cloud: { ...s.cloud, lastSyncAt: Date.now() } }));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("memory:cloudSyncPull", async (_, passphrase: string) => {
    const cloud = svc.settings.get().cloud;
    if (!isCloudConnected(cloud)) return { ok: false, error: "God Mode backend is not connected." };
    try {
      const snap = await svc.gateway.pullSyncSnapshot(normalizedGatewayUrl(cloud), cloud.accessToken);
      if (!snap) return { ok: true, count: 0 };
      const plaintext = decryptMemorySnapshot(snap.ciphertext, passphrase);
      const items = parseMemoryZipOrJson(new TextEncoder().encode(plaintext));
      const count = svc.memories.upsertImported(items);
      return { ok: true, count };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Decryption failed (check passphrase)" };
    }
  });
  ipcMain.handle("memory:listReminders", () => svc.memories.listReminders());
  ipcMain.handle("memory:createReminder", (_, text: string, triggerAt: number, chatId?: string | null) =>
    svc.memories.createReminder(text, triggerAt, chatId ?? null),
  );
  ipcMain.handle("memory:deleteReminder", (_, id: string) => { svc.memories.deleteReminder(id); });

  // ---- Voice & Provider Test ----
  ipcMain.handle("voice:transcribe", (_, wavBase64: string) => svc.voice.transcribe(wavBase64, svc.settings.get()));
  ipcMain.handle("voice:speak", (_, text: string, agentId?: string) => svc.voice.speak(text, svc.settings.get(), agentId));
  ipcMain.handle("providers:testConnection", async (_, provider: ProviderProfile) => {
    const t0 = Date.now();
    try {
      const models = await svc.catalog.listModels(provider, true);
      return { ok: true, latencyMs: Date.now() - t0, modelsCount: models.length };
    } catch (err) {
      return { ok: false, latencyMs: Date.now() - t0, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Expose app path helper cleanly
  void app.getVersion();
  void DEFAULT_GOD_MODE_MODEL;
}
