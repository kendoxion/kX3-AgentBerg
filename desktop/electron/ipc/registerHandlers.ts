import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, shell, webContents } from "electron";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import type { PermissionMode, ScheduleCadence } from "../../shared/types/claudeCode";
import type { ChatEntity, HarnessMode, MemoryTier } from "../../shared/types/entities";
import type { ApprovalDecision, AskUserResponse, FileTreeNode, MultiModelRunRequest } from "../../shared/types/harness";
import type { AppSettings, EngineMode, McpServerConfig, ModelSelection, ProviderProfile, VpnNodeConfig, VpnSettings } from "../../shared/types/settings";
import {
  applyEngineModeSwitch,
  DEFAULT_GOD_MODE_MODEL,
  isCloudConnected,
  normalizedGatewayUrl,
} from "../../shared/domain/engineModeSwitcher";
import {
  DEFAULT_GATEWAY_URL,
  LOCAL_PROVIDER_ID,
  type LinuxPackagePackId,
  type LocalEngineSettings,
  type LocalGpuBackend,
  MANAGED_PROVIDER_ID,
  type TelegramBridgeConfig,
} from "../../shared/types/settings";
import { periodStartTimestamp, summarizeGlobalUsage, type UsagePeriod } from "../../shared/domain/usageStats";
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
import { compareVersions, pickWindowsAsset } from "../updater/updateUtils";
import {
  buildRobloxMcpConfig,
  detectRobloxEnvironment,
  pickRobloxPluginAsset,
  robloxHint,
  robloxPluginsDir,
  ROBLOX_COMMUNITY_ID,
  ROBLOX_COMMUNITY_RELEASES_API,
  ROBLOX_OFFICIAL_ID,
} from "../mcp/robloxMcp";
import {
  cleanupWorktree,
  commitWorktree,
  createGitWorktree,
  getGitBranch,
  getWorktreeDiffStats,
  listGitWorktrees,
  mergeWorktreeToBranch,
  runGit,
} from "../harness/gitManager";
import {
  type BrowserBridgeState,
  listCapturedDesigns,
  type RawWebviewDesignPayload,
  readCapturedDesignBundle,
  saveDesignCaptureBundle,
} from "../harness/browserDesignExtractor";
import type { LearningEngine } from "../harness/learningEngine";
import type { NativeCoreBridge } from "../harness/nativeCoreBridge";
import { runEnvironmentDiagnostics } from "../harness/toolsDoctor";
import type { ImageGenRequest, MediaGenClient, VideoGenRequest } from "../llm/mediaGenClient";
import type { PtyManager } from "../harness/ptyManager";
import type { SchedulerService } from "../harness/schedulerService";
import type { CompletionClient } from "../llm/completionClient";
import type { Kx3GatewayClient } from "../llm/gatewayClient";
import type { HttpPool } from "../llm/httpPool";
import type { ModelCatalogService } from "../llm/modelCatalog";
import type { VoiceService } from "../llm/voiceClient";
import {
  buildFirecrawlMcpConfig,
  buildHiggsfieldMcpConfig,
  FIRECRAWL_MCP_URL,
  HIGGSFIELD_MCP_URL,
  isHiggsfieldMcpServer,
  type McpManager,
} from "../mcp/mcpManager";
import type { SkillManager } from "../mcp/skillManager";
import { parseVpnBatch, type VpnManager } from "../network/vpnManager";
import type { SshManager } from "../ssh/sshManager";
import { parseSetupDeepLink } from "../security/setupDeepLink";
import { CURATED_DESKTOP_GGUF_MODELS, type HuggingFaceClient } from "../local/huggingFaceClient";
import type { LocalLlamaEngine } from "../local/localLlamaEngine";
import type { LocalModelStore, StartGgufDownloadInput } from "../local/localModelStore";
import type { LinuxEnvManager } from "../linux/linuxEnvManager";
import type { TelegramBridgeManager } from "../telegram/telegramBridge";
import {
  deleteWorkspaceCheckpoint,
  formatEnvStatusMarkdown,
  listWorkspaceCheckpoints,
  readWindowsSystemLogs,
  restoreWorkspaceCheckpoint,
  runNetDiag,
  saveWorkspaceCheckpoint,
} from "../harness/toolsMultitool";

export interface IpcServices {
  getMainWindow: () => BrowserWindow | null;
  settings: SettingsStore;
  http: HttpPool;
  gateway: Kx3GatewayClient;
  completions: CompletionClient;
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
  vpn: VpnManager;
  ssh: SshManager;
  learning: LearningEngine;
  browserBridge: BrowserBridgeState;
  media: MediaGenClient;
  localModels: LocalModelStore;
  localEngine: LocalLlamaEngine;
  hfClient: HuggingFaceClient;
  linuxEnv: LinuxEnvManager;
  telegram: TelegramBridgeManager;
  nativeCore?: NativeCoreBridge;
  emitMediaProgress: (p: { jobId: string; status: string; progressPct: number; message: string; error?: string }) => void;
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
  ipcMain.handle("settings:probeSystemToolchains", async () => {
    const probeCmd = (cmd: string, args: string[]): Promise<string | null> =>
      new Promise((resolve) => {
        execFile(cmd, args, { timeout: 2500, windowsHide: true }, (err, stdout, stderr) => {
          if (err) return resolve(null);
          const line = String(stdout || stderr || "").trim().split(/\r?\n/)[0]?.trim();
          resolve(line || "ok");
        });
      });

    const checkAdmin = async (): Promise<boolean> => {
      if (process.platform !== "win32") return typeof process.getuid === "function" && process.getuid() === 0;
      return (await probeCmd("net.exe", ["session"])) !== null;
    };

    const bundledPy = [
      path.join(process.resourcesPath ?? "", "resources", "python", "python.exe"),
      path.resolve(__dirname, "..", "..", "..", "resources", "python", "python.exe"),
    ].find((c) => fs.existsSync(c));

    const rgCmd = svc.paths.rgBinary || "rg";
    const [isAdmin, git, node, pyPath, ripgrep, linuxState] = await Promise.all([
      checkAdmin(),
      probeCmd("git", ["--version"]),
      probeCmd("node", ["-v"]),
      bundledPy ? Promise.resolve("Embedded Python") : probeCmd("python", ["--version"]),
      probeCmd(rgCmd, ["--version"]),
      svc.linuxEnv.probeCapabilities().catch(() => svc.linuxEnv.getState()),
    ]);

    let kx3ProtocolRegistered = false;
    try {
      kx3ProtocolRegistered = app.isDefaultProtocolClient("kx3");
    } catch {
      kx3ProtocolRegistered = false;
    }

    return {
      isAdmin,
      kx3ProtocolRegistered,
      git,
      node: node ?? `Electron ${process.version}`,
      python: pyPath,
      ripgrep,
      rustCoreReady: Boolean(svc.nativeCore?.isNativeAvailable()),
      rustCorePath: svc.nativeCore?.getBinaryPath() ?? null,
      wsl2Enabled: linuxState.capabilities.wsl2Enabled,
      alpineReady: linuxState.capabilities.alpineDistroInstalled,
      osLabel: `${os.platform()} ${os.release()} (${os.arch()})`,
    };
  });
  ipcMain.handle("settings:relaunchAsAdmin", () => {
    if (process.platform !== "win32") {
      return { ok: false, error: "Administrator elevation relaunch is Windows-specific." };
    }
    try {
      const exe = process.execPath.replace(/'/g, "''");
      const extraArgs = process.defaultApp && process.argv[1] ? ` -ArgumentList '${path.resolve(process.argv[1]).replace(/'/g, "''")}'` : "";
      const psScript = `Start-Process -FilePath '${exe}'${extraArgs} -Verb RunAs`;
      const encoded = Buffer.from(psScript, "utf16le").toString("base64");
      const child = spawn(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
        { detached: true, stdio: "ignore", windowsHide: true },
      );
      child.unref();
      setTimeout(() => app.quit(), 400);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("settings:registerKx3Protocol", () => {
    try {
      const ok = process.defaultApp && process.argv.length >= 2
        ? app.setAsDefaultProtocolClient("kx3", process.execPath, [path.resolve(process.argv[1])])
        : app.setAsDefaultProtocolClient("kx3");
      return { ok, registered: app.isDefaultProtocolClient("kx3") };
    } catch {
      return { ok: false, registered: false };
    }
  });
  ipcMain.handle("settings:importCustomFont", async (_, kind: "ui" | "mono") => {
    const res = await dialog.showOpenDialog({
      title: kind === "mono" ? "Import Custom Code / Terminal Font" : "Import Custom UI Font",
      properties: ["openFile"],
      filters: [{ name: "Font Files", extensions: ["ttf", "otf", "woff2", "woff"] }],
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false };
    try {
      const srcPath = res.filePaths[0];
      const ext = path.extname(srcPath).toLowerCase();
      const baseName = path.basename(srcPath, ext).replace(/[^a-zA-Z0-9 _-]+/g, " ").trim() || "CustomFont";
      const fontsDir = path.join(svc.paths.userData, "fonts");
      fs.mkdirSync(fontsDir, { recursive: true });
      const id = `font_${Date.now().toString(36)}`;
      const destPath = path.join(fontsDir, `${id}${ext}`);
      fs.copyFileSync(srcPath, destPath);
      const mime = ext === ".woff2" ? "font/woff2" : ext === ".woff" ? "font/woff" : ext === ".otf" ? "font/otf" : "font/ttf";
      const dataUrl = `data:${mime};base64,${fs.readFileSync(destPath).toString("base64")}`;
      const entry = { id, name: baseName, filePath: destPath, kind, dataUrl };
      const saved = svc.settings.update((s) => ({
        ...s,
        ui: {
          ...s.ui,
          customFonts: [...(s.ui.customFonts ?? []), entry],
          ...(kind === "ui" ? { fontFamily: "custom" as const, customUiFontName: baseName } : { codeFontFamily: baseName }),
        },
      }));
      return { ok: true, font: entry, settings: saved };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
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
  ipcMain.handle("chats:runMultiModel", (_, req: MultiModelRunRequest) => svc.runner.runMultiModelOrchestration(req));
  ipcMain.handle("chats:editMessage", (_, chatId: string, messageId: string, text: string, incognito?: boolean) =>
    svc.runner.editAndResend(chatId, messageId, text, incognito),
  );
  ipcMain.handle("chats:regenerateMessage", (_, chatId: string, messageId: string, incognito?: boolean) =>
    svc.runner.regenerate(chatId, messageId, incognito),
  );
  ipcMain.handle("chats:cancelStream", (_, chatId: string) => svc.runner.cancel(chatId));
  ipcMain.handle("chats:compactChat", (_, chatId: string, incognito?: boolean) => svc.runner.compact(chatId, incognito));
  ipcMain.handle("chats:prepareAttachmentBuffers", async (_, files: Array<{ name: string; mimeType?: string; bytes: Uint8Array }>) => {
    const MAX = 64 * 1024 * 1024;
    const dir = path.join(svc.paths.uploads, "_incoming");
    fs.mkdirSync(dir, { recursive: true });
    const out = [];
    for (const f of files.slice(0, 20)) {
      if (!f.bytes || f.bytes.byteLength === 0 || f.bytes.byteLength > MAX) continue;
      const mimeExt = ({ "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif" } as Record<string, string>)[f.mimeType ?? ""] ?? "";
      let base = path.basename(f.name || "pasted").replace(/[^\w.\- ]/g, "_") || "pasted";
      if (!path.extname(base)) base += mimeExt;
      const tmp = path.join(dir, `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}_${base}`);
      fs.writeFileSync(tmp, Buffer.from(f.bytes));
      try {
        out.push(await prepareAttachment(tmp, svc.paths.uploads));
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
    return out;
  });
  ipcMain.handle("chats:prepareAttachments", async (_, filePaths: string[]) =>
    Promise.all(filePaths.map((fp) => prepareAttachment(fp, svc.paths.uploads))),
  );
  ipcMain.handle("chats:resolveApproval", (_, reqId: string, decision: ApprovalDecision) => svc.runner.resolveApproval(reqId, decision));
  ipcMain.handle("chats:resolveAskUser", (_, reqId: string, response: AskUserResponse) => svc.runner.resolveAskUser(reqId, response));
  ipcMain.handle("chats:listSubagents", (_, chatId?: string | null) =>
    chatId ? svc.runner.listSubagents(chatId) : svc.runner.listRecentSubagents(),
  );
  ipcMain.handle("chats:stopSubagent", (_, runId: string) => svc.runner.stopSubagent(runId));
  ipcMain.handle("chats:sendSubagentFollowUp", (_, runId: string, instruction: string) =>
    svc.runner.sendSubagentFollowUp(runId, instruction),
  );
  ipcMain.handle("chats:askSideQuestion", (_, chatId: string | null, question: string, incognito?: boolean) =>
    svc.runner.askSideQuestion(chatId, question, Boolean(incognito)),
  );
  ipcMain.handle("chats:startGoal", (_, input) => svc.runner.startGoal(input));
  ipcMain.handle("chats:stopGoal", (_, chatId: string, clear?: boolean) => svc.runner.stopGoal(chatId, Boolean(clear)));
  ipcMain.handle("chats:getGoalState", (_, chatId: string) => svc.runner.getGoalState(chatId));
  ipcMain.handle("chats:getQueue", (_, chatId: string) => svc.runner.getQueue(chatId));
  ipcMain.handle("chats:removeQueued", (_, chatId: string, queueId: string) => svc.runner.removeQueuedMessage(chatId, queueId));
  ipcMain.handle("chats:clearQueue", (_, chatId: string) => svc.runner.clearQueue(chatId));
  ipcMain.handle("chats:runDoctor", (_, workspaceRoot?: string | null) =>
    runEnvironmentDiagnostics({
      settings: svc.settings.get(),
      workspaceRoot: workspaceRoot?.trim() || svc.paths.workspace,
      mcp: svc.mcp,
      nativeCore: svc.nativeCore ?? null,
      rgBinary: svc.paths.rgBinary || "rg",
      vpnStatus: svc.vpn?.getStatus() ?? null,
    }),
  );
  ipcMain.handle("chats:getUsageSummary", (_, period: UsagePeriod = "month") => {
    const since = periodStartTimestamp(period);
    const rows = svc.chats.listUsageRows(since);
    return summarizeGlobalUsage(rows, period);
  });
  ipcMain.handle("app:checkForUpdates", async () => {
    const currentVersion = app.getVersion();
    try {
      const res = await svc.http.fetchWithTimeout(
        "https://api.github.com/repos/kendoxion/kX3-AgentBerg/releases/latest",
        {
          method: "GET",
          headers: { Accept: "application/vnd.github+json", "User-Agent": `InvokerKX3-Desktop/${currentVersion}` },
          timeoutMs: 10_000,
        },
      );
      if (res.status === 404) {
        return { status: "not_published" as const, currentVersion };
      }
      if (!res.ok) {
        return { status: "unreachable" as const, currentVersion, error: `HTTP ${res.status}` };
      }
      const data = (await res.json()) as {
        tag_name?: string;
        html_url?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      const latestTag = (data.tag_name ?? "").replace(/^v/i, "").trim();
      if (!latestTag || compareVersions(latestTag, currentVersion) <= 0) {
        return { status: "up_to_date" as const, currentVersion, latestVersion: latestTag || currentVersion };
      }
      const picked = pickWindowsAsset(data.assets ?? [], Boolean(process.env.PORTABLE_EXECUTABLE_DIR));
      const exeAsset = picked?.asset;
      return {
        status: "available" as const,
        currentVersion,
        latestVersion: latestTag,
        pageUrl: data.html_url || "https://github.com/kendoxion/kX3-AgentBerg/releases/latest",
        downloadUrl: exeAsset?.browser_download_url ?? null,
      };
    } catch (err) {
      return {
        status: "unreachable" as const,
        currentVersion,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
  ipcMain.handle("app:downloadAndInstallUpdate", async (_, downloadUrl: string) => {
    const fail = (error: string) => ({ ok: false as const, error });
    try {
      const url = new URL(downloadUrl);
      if (url.protocol !== "https:" || !/(^|\.)github(usercontent)?\.com$/i.test(url.hostname)) {
        return fail("Untrusted update URL");
      }
      const portable = Boolean(process.env.PORTABLE_EXECUTABLE_DIR);
      const dir = path.join(app.getPath("temp"), "InvokerKX3-update");
      fs.mkdirSync(dir, { recursive: true });
      const fileName = decodeURIComponent(path.basename(url.pathname)).replace(/[^\w.\- ]/g, "_") || "InvokerKX3-update.exe";
      const dest = path.join(dir, fileName);
      const res = await fetch(downloadUrl, { headers: { "User-Agent": `InvokerKX3-Desktop/${app.getVersion()}` }, redirect: "follow" });
      if (!res.ok || !res.body) return fail(`HTTP ${res.status}`);
      const total = Number(res.headers.get("content-length") ?? 0);
      const out = fs.createWriteStream(dest);
      let received = 0;
      let lastEmit = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.length;
        if (!out.write(value)) await new Promise<void>((r) => out.once("drain", () => r()));
        const now = Date.now();
        if (now - lastEmit > 150) {
          lastEmit = now;
          svc.getMainWindow()?.webContents.send("app:updateProgress", { received, total });
        }
      }
      await new Promise<void>((r, j) => out.end((e?: Error | null) => (e ? j(e) : r())));
      if (total > 0 && received !== total) return fail("Download incomplete");
      svc.getMainWindow()?.webContents.send("app:updateProgress", { received, total: total || received });
      const child = spawn(dest, [], { detached: true, stdio: "ignore", cwd: dir });
      child.unref();
      setTimeout(() => app.quit(), 600);
      return { ok: true as const, kind: portable ? "portable" : "installer" };
    } catch (err) {
      return fail(err instanceof Error ? err.message : String(err));
    }
  });
  ipcMain.handle(
    "chats:rewind",
    (
      _,
      input: {
        chatId: string;
        messageId: string;
        scope: "both" | "conversation" | "code";
        overwrite?: boolean;
        incognito?: boolean;
      },
    ) => {
      const store = storeFor(input.incognito);
      const branch = store.getActiveBranch(input.chatId);
      const targetMsg = branch.find((m) => m.id === input.messageId);
      if (!targetMsg) return { ok: false, error: "Checkpoint message not found" };
      let rolledBackFiles = 0;
      if (input.scope === "code" || input.scope === "both") {
        const toUndo = svc.revisions
          .listForChat(input.chatId)
          .filter((r) => !r.rolledBack && r.createdAt >= targetMsg.createdAt)
          .map((r) => r.id);
        if (toUndo.length > 0) {
          const outcomes = svc.revisions.rollback(toUndo, "undo", Boolean(input.overwrite));
          rolledBackFiles = outcomes.filter((o) => o.status === "done").length;
        }
      }
      if (input.scope === "conversation" || input.scope === "both") {
        store.updateChat(input.chatId, { leafId: targetMsg.id });
      }
      return { ok: true, rewoundTo: targetMsg.id, rolledBackFiles };
    },
  );
  ipcMain.handle(
    "chats:fork",
    (_, chatId: string, messageId?: string | null, incognito?: boolean) => {
      const store = storeFor(incognito);
      return store.forkChatFromMessage(chatId, messageId);
    },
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
  ipcMain.handle("workspace:searchFiles", async (_, rootPath: string, query = "", limit = 60) => {
    const dir = rootPath && fs.existsSync(rootPath) ? rootPath : svc.paths.workspace;
    if (svc.nativeCore) {
      return svc.nativeCore.searchFiles(dir, query, limit);
    }
    return [];
  });
  ipcMain.handle("workspace:getRepoMap", async (_, rootPath: string, maxBytes = 4096) => {
    const dir = rootPath && fs.existsSync(rootPath) ? rootPath : svc.paths.workspace;
    if (svc.nativeCore) {
      return svc.nativeCore.generateRepoMap(dir, 4_000, maxBytes);
    }
    return { engine: "ts-fallback", root: dir, total_files: 0, included_files: 0, text: "" };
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
  ipcMain.handle("workspace:gitDiffStats", (_, cwd: string) => getWorktreeDiffStats(cwd));
  ipcMain.handle("workspace:gitCommit", (_, cwd: string, message: string, stageAll = true) =>
    commitWorktree(cwd, message, stageAll),
  );
  ipcMain.handle(
    "workspace:gitLandWorktree",
    (_, mainRepoPath: string, sourceBranch: string, targetBranch?: string, squash = false) =>
      mergeWorktreeToBranch(mainRepoPath, sourceBranch, targetBranch, squash),
  );
  ipcMain.handle("workspace:gitCreateWorktree", (_, rootPath: string, branchName: string) => createGitWorktree(rootPath, branchName));
  ipcMain.handle("workspace:gitRemoveWorktree", (_, rootPath: string, wtPath: string, deleteBranch?: string) =>
    cleanupWorktree(rootPath, wtPath, deleteBranch),
  );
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
  ipcMain.handle("pty:list", () => svc.pty.list());
  ipcMain.handle("pty:attach", (_, id: string) => svc.pty.attach(id));
  ipcMain.handle("pty:write", (_, id: string, data: string) => svc.pty.write(id, data));
  ipcMain.handle("pty:resize", (_, id: string, cols: number, rows: number) => svc.pty.resize(id, cols, rows));
  ipcMain.handle("pty:kill", (_, id: string) => svc.pty.kill(id));
  ipcMain.handle("pty:handBackToAgent", (_, id: string) => svc.pty.handBackToAgent(id));
  ipcMain.handle("pty:openExternalTerminal", (_, cwd: string, shellName?: string) => svc.pty.openExternalTerminal(cwd, shellName));
  ipcMain.handle("pty:openStandaloneCli", (_, cwd: string) => svc.pty.openStandaloneCli(cwd));
  ipcMain.handle(
    "pty:bgStart",
    (_, input: { command: string; cwd?: string; useLinux?: boolean; mode?: "linux" | "wsl" | "bash" | "pwsh" | "cmd" }) =>
      svc.pty.startBgJob(input),
  );
  ipcMain.handle("pty:bgPoll", (_, jobId: string, tailChars?: number, redact?: boolean) =>
    svc.pty.pollBgJob(jobId, tailChars, redact),
  );
  ipcMain.handle("pty:bgStop", (_, jobId: string) => svc.pty.stopBgJob(jobId));
  ipcMain.handle("pty:bgList", (_, redact?: boolean) => svc.pty.listBgJobs(redact));

  // ---- Remote SSH / SFTP ----
  ipcMain.handle("ssh:importLocalConfig", () => {
    const discovered = svc.ssh.importLocalSshConfig();
    if (discovered.length === 0) return { ok: false, added: 0, servers: svc.settings.get().network.sshServers ?? [] };
    let added = 0;
    const saved = svc.settings.update((s) => {
      const existing = s.network.sshServers ?? [];
      const existingKeys = new Set(existing.map((x) => `${x.host}:${x.port}:${x.username}`));
      const fresh = discovered.filter((d) => !existingKeys.has(`${d.host}:${d.port}:${d.username}`));
      added = fresh.length;
      return { ...s, network: { ...s.network, sshServers: [...existing, ...fresh] } };
    });
    return { ok: true, added, servers: saved.network.sshServers ?? [] };
  });
  ipcMain.handle("ssh:getStates", () => svc.ssh.getConnectionStates());
  ipcMain.handle("ssh:connect", (_, serverId: string) => {
    const srv = (svc.settings.get().network.sshServers ?? []).find((x) => x.id === serverId);
    if (!srv) return { ok: false, error: "Server profile not found" };
    return svc.ssh.connect(srv);
  });
  ipcMain.handle("ssh:disconnect", (_, serverId: string) => { svc.ssh.disconnect(serverId); });
  ipcMain.handle("ssh:getTelemetry", (_, serverId: string) => svc.ssh.getTelemetry(serverId));
  ipcMain.handle("ssh:sftpListDir", (_, serverId: string, remoteDir: string) => svc.ssh.sftpListDir(serverId, remoteDir));
  ipcMain.handle("ssh:sftpReadFile", (_, serverId: string, remotePath: string) => svc.ssh.sftpReadFile(serverId, remotePath, false));
  ipcMain.handle("ssh:sftpWriteFile", (_, serverId: string, remotePath: string, content: string) =>
    svc.ssh.sftpWriteFile(serverId, remotePath, content),
  );
  ipcMain.handle("ssh:sftpUploadDialog", async (_, serverId: string, remoteDir: string) => {
    const res = await dialog.showOpenDialog({ properties: ["openFile", "multiSelections"] });
    if (res.canceled || res.filePaths.length === 0) return { ok: false, count: 0 };
    try {
      for (const lp of res.filePaths) {
        const name = path.basename(lp);
        const target = remoteDir.endsWith("/") ? `${remoteDir}${name}` : `${remoteDir}/${name}`;
        await svc.ssh.sftpUploadLocal(serverId, lp, target);
      }
      return { ok: true, count: res.filePaths.length };
    } catch (err) {
      return { ok: false, count: 0, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("ssh:sftpDownloadDialog", async (_, serverId: string, remotePath: string) => {
    const res = await dialog.showSaveDialog({ defaultPath: path.basename(remotePath) });
    if (res.canceled || !res.filePath) return { ok: false };
    try {
      await svc.ssh.sftpDownloadToLocal(serverId, remotePath, res.filePath);
      return { ok: true, localPath: res.filePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("ssh:openShell", (_, serverId: string, cols = 100, rows = 28) => svc.ssh.openShell(serverId, cols, rows));
  ipcMain.handle("ssh:writeShell", (_, shellId: string, data: string) => svc.ssh.writeShell(shellId, data));
  ipcMain.handle("ssh:resizeShell", (_, shellId: string, cols: number, rows: number) => svc.ssh.resizeShell(shellId, cols, rows));
  ipcMain.handle("ssh:closeShell", (_, shellId: string) => svc.ssh.closeShell(shellId));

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
  ipcMain.handle("mcp:getRobloxStatus", () => {
    const env = detectRobloxEnvironment();
    const states = svc.mcp.listStates();
    const servers = svc.settings.get().tools.mcpServers;
    const info = (kind: "official" | "community", id: string) => {
      const st = states.find((s) => s.serverId === id);
      return {
        configured: servers.some((s) => s.id === id),
        status: st?.status ?? ("not_configured" as const),
        toolCount: st?.toolCount ?? 0,
        error: st?.error,
        hint: robloxHint(kind, env, st?.error),
      };
    };
    return { env, official: info("official", ROBLOX_OFFICIAL_ID), community: info("community", ROBLOX_COMMUNITY_ID) };
  });
  ipcMain.handle("mcp:connectRoblox", async (_, kind: "official" | "community") => {
    const env = detectRobloxEnvironment();
    const wanted = buildRobloxMcpConfig(kind, env.officialLauncherPath);
    const cur = svc.settings.get();
    const has = cur.tools.mcpServers.some((s) => s.id === wanted.id);
    const nextServers = has
      ? cur.tools.mcpServers.map((s) => (s.id === wanted.id ? { ...s, ...wanted } : s))
      : [...cur.tools.mcpServers, wanted];
    const saved = svc.settings.save({ ...cur, tools: { ...cur.tools, mcpServers: nextServers } });
    await svc.mcp.disconnect(wanted.id);
    const states = await svc.mcp.syncServers(saved.tools.mcpServers);
    const st = states.find((m) => m.serverId === wanted.id);
    return {
      ok: st?.status === "connected",
      status: st?.status ?? "error",
      toolCount: st?.toolCount ?? 0,
      error: st?.error,
      hint: st?.status === "connected" ? undefined : robloxHint(kind, env, st?.error),
    };
  });
  ipcMain.handle("mcp:installRobloxPlugin", async () => {
    try {
      const res = await svc.http.fetchWithTimeout(ROBLOX_COMMUNITY_RELEASES_API, {
        method: "GET",
        headers: { Accept: "application/vnd.github+json", "User-Agent": "InvokerKX3-Desktop" },
        timeoutMs: 15_000,
      });
      if (!res.ok) return { ok: false as const, error: `HTTP ${res.status}` };
      const data = (await res.json()) as { assets?: Array<{ name?: string; browser_download_url?: string }> };
      const asset = pickRobloxPluginAsset(data.assets ?? []);
      if (!asset) return { ok: false as const, error: "Plugin asset not found in latest release" };
      const file = await fetch(asset.url, { redirect: "follow" });
      if (!file.ok) return { ok: false as const, error: `HTTP ${file.status}` };
      const dir = robloxPluginsDir();
      fs.mkdirSync(dir, { recursive: true });
      const dest = path.join(dir, path.basename(asset.name));
      fs.writeFileSync(dest, Buffer.from(await file.arrayBuffer()));
      return { ok: true as const, path: dest };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
    }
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
  ipcMain.handle("mcp:authorizeOAuth", async (_, serverId: string, forceReauth?: boolean) => {
    const cur = svc.settings.get();
    const target = cur.tools.mcpServers.find((s) => s.id === serverId);
    if (!target) return { ok: false, status: "error" as const, toolCount: 0, error: "MCP server not found" };
    try {
      const oauth = await svc.mcp.authorizeOAuthServer(target, {
        openBrowser: (url) => shell.openExternal(url),
        onCallbackComplete: () => {
          const win = svc.getMainWindow();
          if (win) {
            if (win.isMinimized()) win.restore();
            win.show();
            win.focus();
          }
        },
        forceReauth: Boolean(forceReauth),
      });
      const updated = svc.settings.update((s) => ({
        ...s,
        tools: {
          ...s.tools,
          mcpServers: s.tools.mcpServers.map((m) =>
            m.id === serverId ? { ...m, enabled: true, oauth } : m,
          ),
        },
      }));
      await svc.mcp.disconnect(serverId);
      const states = await svc.mcp.syncServers(updated.tools.mcpServers);
      const st = states.find((m) => m.serverId === serverId);
      return {
        ok: st?.status === "connected",
        status: st?.status ?? "error",
        toolCount: st?.toolCount ?? 0,
        error: st?.error,
      };
    } catch (err) {
      return {
        ok: false,
        status: "error" as const,
        toolCount: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
  ipcMain.handle("mcp:getHiggsfieldStatus", () => {
    const hfSrv = svc.settings.get().tools.mcpServers.find((s) => isHiggsfieldMcpServer(s));
    const auth = svc.mcp.detectHiggsfieldAuth(hfSrv);
    const st = hfSrv ? svc.mcp.listStates().find((m) => m.serverId === hfSrv.id) : undefined;
    const hfSkills = svc.skills.list().filter((sk) => sk.name.toLowerCase().includes("higgsfield"));
    return {
      authenticated: auth.authenticated,
      method: auth.method,
      source: auth.source,
      configured: Boolean(hfSrv),
      status: st?.status ?? (hfSrv ? "disconnected" : "not_configured"),
      toolCount: st?.toolCount ?? 0,
      higgsfieldSkillsCount: hfSkills.length,
      error: st?.error,
    };
  });
  ipcMain.handle("mcp:connectHiggsfield", async (_, forceReauth?: boolean) => {
    const cur = svc.settings.get();
    const existing = cur.tools.mcpServers.find((s) => isHiggsfieldMcpServer(s));
    const nextServers = existing
      ? cur.tools.mcpServers.map((s) =>
          s.id === existing.id
            ? { ...s, url: HIGGSFIELD_MCP_URL, transport: "streamable_http" as const, enabled: true }
            : s,
        )
      : [...cur.tools.mcpServers, buildHiggsfieldMcpConfig()];
    let saved = svc.settings.save({ ...cur, tools: { ...cur.tools, mcpServers: nextServers } });
    let target = saved.tools.mcpServers.find((s) => isHiggsfieldMcpServer(s))!;
    let auth = svc.mcp.detectHiggsfieldAuth(target);

    if (!auth.authenticated || forceReauth) {
      try {
        const oauth = await svc.mcp.authorizeOAuthServer(target, {
          openBrowser: (url) => shell.openExternal(url),
          onCallbackComplete: () => {
            const win = svc.getMainWindow();
            if (win) {
              if (win.isMinimized()) win.restore();
              win.show();
              win.focus();
            }
          },
          forceReauth: Boolean(forceReauth),
        });
        saved = svc.settings.update((s) => ({
          ...s,
          tools: {
            ...s.tools,
            mcpServers: s.tools.mcpServers.map((m) => (m.id === target.id ? { ...m, enabled: true, oauth } : m)),
          },
        }));
        target = saved.tools.mcpServers.find((m) => m.id === target.id)!;
        auth = svc.mcp.detectHiggsfieldAuth(target);
      } catch (err) {
        const skillsCount = svc.skills.list().filter((sk) => sk.name.toLowerCase().includes("higgsfield")).length;
        return {
          ok: false,
          authenticated: auth.authenticated,
          method: auth.method,
          status: "error" as const,
          toolCount: 0,
          skillsCount,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    await svc.mcp.disconnect(target.id);
    const states = await svc.mcp.syncServers(saved.tools.mcpServers);
    const st = states.find((m) => m.serverId === target.id);
    const skillsCount = svc.skills.list().filter((sk) => sk.name.toLowerCase().includes("higgsfield")).length;
    return {
      ok: st?.status === "connected",
      authenticated: auth.authenticated,
      method: auth.method,
      status: st?.status ?? "error",
      toolCount: st?.toolCount ?? 0,
      skillsCount,
      error: st?.error,
    };
  });
  ipcMain.handle("mcp:listHiggsfieldModels", async (_, forceRefresh?: boolean) => {
    return svc.mcp.listHiggsfieldModels(Boolean(forceRefresh));
  });
  ipcMain.handle(
    "media:generateHiggsfield",
    async (
      _,
      input: {
        kind: "image" | "video";
        prompt: string;
        model?: string;
        aspectRatio?: string;
        durationSec?: number;
        negativePrompt?: string;
        workspaceDir?: string | null;
      },
    ) => {
      try {
        const res = await svc.mcp.generateViaHiggsfieldMcp(input);
        if (!res.ok) return { ok: false, error: res.error || "Higgsfield MCP generation failed", output: res.output };

        const ws = input.workspaceDir && fs.existsSync(input.workspaceDir) ? input.workspaceDir : svc.paths.workspace;
        const folder = path.join(ws, "generated", input.kind === "video" ? "videos" : "images");
        fs.mkdirSync(folder, { recursive: true });

        // Save first inline base64 image or downloadable media URL cleanly into <workspace>/generated/
        let savedPath: string | null = null;
        let mimeType = input.kind === "video" ? "video/mp4" : "image/png";
        let dataUrl: string | undefined;

        if (res.images?.[0]) {
          const m = /^data:([^;]+);base64,([\s\S]+)$/.exec(res.images[0]);
          if (m) {
            mimeType = m[1];
            const ext = mimeType.includes("jpeg") || mimeType.includes("jpg") ? "jpg" : mimeType.includes("webp") ? "webp" : "png";
            savedPath = path.join(folder, `higgsfield_${Date.now()}.${ext}`);
            fs.writeFileSync(savedPath, Buffer.from(m[2], "base64"));
            dataUrl = res.images[0];
          }
        } else if (res.mediaUrls.length > 0) {
          const mediaUrl =
            res.mediaUrls.find((u) => /\.(png|jpe?g|webp|mp4|webm|mov)(\?|$)/i.test(u)) ?? res.mediaUrls[0];
          try {
            const dl = await svc.http.fetchWithTimeout(mediaUrl, { method: "GET", timeoutMs: 45_000 });
            if (dl.ok) {
              const ct = dl.headers.get("content-type") ?? "";
              if (/image\/|video\//i.test(ct)) {
                mimeType = ct.split(";")[0].trim();
                const ext = mimeType.includes("mp4")
                  ? "mp4"
                  : mimeType.includes("webm")
                    ? "webm"
                    : mimeType.includes("jpeg")
                      ? "jpg"
                      : mimeType.includes("webp")
                        ? "webp"
                        : input.kind === "video"
                          ? "mp4"
                          : "png";
                const buf = Buffer.from(await dl.arrayBuffer());
                savedPath = path.join(folder, `higgsfield_${Date.now()}.${ext}`);
                fs.writeFileSync(savedPath, buf);
                if (input.kind === "image" && buf.length <= 4 * 1024 * 1024) {
                  dataUrl = `data:${mimeType};base64,${buf.toString("base64")}`;
                }
              }
            }
          } catch {
            // Return raw MCP output & URLs even if asset is still queued asynchronously
          }
        }

        if (savedPath && fs.existsSync(savedPath)) {
          const stat = fs.statSync(savedPath);
          return {
            ok: true,
            output: res.output,
            mediaUrls: res.mediaUrls,
            toolUsed: res.toolUsed,
            entry: {
              id: `hf_${Date.now().toString(36)}`,
              kind: input.kind,
              prompt: input.prompt,
              backend: "higgsfield",
              model: input.model || res.toolUsed || "higgsfield",
              localPath: savedPath,
              fileName: path.basename(savedPath),
              mimeType,
              sizeBytes: stat.size,
              createdAt: Date.now(),
              aspectRatio: input.aspectRatio,
              dataUrl,
            },
          };
        }

        return { ok: true, output: res.output, mediaUrls: res.mediaUrls, toolUsed: res.toolUsed };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
  );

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
  ipcMain.handle("providers:diagnoseAndRepairModel", async (_, providerId: string, modelId: string) => {
    const provider = svc.settings.get().providers.find((p) => p.id === providerId);
    if (!provider) return { ok: false, ttftMs: null, repairsApplied: [], error: "Provider not found" };
    const report = await svc.completions.diagnoseAndRepairModel(provider, modelId);
    return {
      ok: report.ok,
      ttftMs: report.ttftMs,
      repairsApplied: report.repairsApplied,
      error: report.error,
    };
  });

  // ---- Built-in VPN & Split-Tunnel ----
  ipcMain.handle("vpn:getStatus", () => svc.vpn.getStatus());
  ipcMain.handle("vpn:connect", async (_, vpnSettings?: VpnSettings) => {
    const cur = svc.settings.get();
    const target: VpnSettings = vpnSettings ??
      cur.network.vpn ?? {
        enabled: true,
        routingMode: "AI_AND_BROWSER",
        activeNodeId: null,
        autoFastest: true,
        killSwitch: false,
        localSocksPort: 10808,
        localHttpPort: 10809,
        nodes: [],
        subscriptionUrls: [],
      };
    const nextVpn = { ...target, enabled: true };
    svc.settings.update((s) => ({ ...s, network: { ...s.network, vpn: nextVpn } }));
    return svc.vpn.connect(nextVpn);
  });
  ipcMain.handle("vpn:disconnect", () => {
    svc.vpn.disconnect();
    svc.settings.update((s) => ({
      ...s,
      network: {
        ...s.network,
        vpn: s.network.vpn ? { ...s.network.vpn, enabled: false } : undefined,
      },
    }));
  });
  ipcMain.handle("vpn:pingAll", (_, nodes: VpnNodeConfig[]) => svc.vpn.pingAllNodes(nodes));
  ipcMain.handle("vpn:importUris", (_, rawText: string) => {
    const parsed = parseVpnBatch(rawText);
    if (parsed.length === 0) return { ok: false, added: 0, nodes: [] };
    const saved = svc.settings.update((s) => {
      const existing = s.network.vpn ?? {
        enabled: false,
        routingMode: "AI_AND_BROWSER" as const,
        activeNodeId: null,
        autoFastest: true,
        killSwitch: false,
        localSocksPort: 10808,
        localHttpPort: 10809,
        nodes: [],
        subscriptionUrls: [],
      };
      const merged = [...existing.nodes, ...parsed];
      return {
        ...s,
        network: {
          ...s.network,
          vpn: { ...existing, nodes: merged, activeNodeId: existing.activeNodeId ?? merged[0]?.id ?? null },
        },
      };
    });
    return { ok: true, added: parsed.length, nodes: saved.network.vpn?.nodes ?? [] };
  });

  // ---- Learning Engine & Dataset Exporter ----
  ipcMain.handle("learning:listTrajectories", (_, limit = 100) => svc.learning.listTrajectories(limit));
  ipcMain.handle("learning:rateTrajectory", (_, id: string, rating: number) => svc.learning.rateTrajectory(id, rating));
  ipcMain.handle("learning:exportDataset", async (_, format: "openai_jsonl" | "sharegpt_json" | "dpo_jsonl") => {
    const ext = format === "sharegpt_json" ? "json" : "jsonl";
    const res = await dialog.showSaveDialog({
      defaultPath: `kx3-dataset-${format}.${ext}`,
      filters: [{ name: "Training Dataset", extensions: [ext] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, count: 0 };
    const body = svc.learning.exportDataset(format);
    fs.writeFileSync(res.filePath, body, "utf8");
    const count = format === "sharegpt_json" ? (JSON.parse(body || "[]") as unknown[]).length : body.split("\n").filter(Boolean).length;
    return { ok: true, path: res.filePath, count };
  });
  ipcMain.handle("learning:exportOllamaModelfile", async (_, baseModel: string) => {
    const res = await dialog.showSaveDialog({ defaultPath: "Modelfile" });
    if (res.canceled || !res.filePath) return { ok: false };
    const activeAgent = svc.settings.get().agents.agents[0];
    fs.writeFileSync(res.filePath, svc.learning.generateOllamaModelfile(baseModel, activeAgent?.systemPromptTemplate ?? ""), "utf8");
    return { ok: true, path: res.filePath };
  });
  ipcMain.handle("learning:exportUnslothScript", async (_, baseModel: string) => {
    const res = await dialog.showSaveDialog({
      defaultPath: "train_kx3_lora.py",
      filters: [{ name: "Python Script", extensions: ["py"] }],
    });
    if (res.canceled || !res.filePath) return { ok: false };
    fs.writeFileSync(res.filePath, svc.learning.generateUnslothLoRaScript(baseModel), "utf8");
    return { ok: true, path: res.filePath };
  });

  // ---- Pro Dev Browser & Design Cloner ----
  ipcMain.handle("browser:captureWebviewPage", async (_, webContentsId: number) => {
    const wc = webContents.fromId(webContentsId);
    if (!wc || wc.isDestroyed()) return null;
    try {
      const img = await wc.capturePage();
      const png = img.toPNG();
      fs.mkdirSync(svc.paths.uploads, { recursive: true });
      const name = `webview_${Date.now()}.png`;
      const localPath = path.join(svc.paths.uploads, name);
      fs.writeFileSync(localPath, png);
      return { dataUrl: `data:image/png;base64,${png.toString("base64")}`, localPath, name };
    } catch {
      return null;
    }
  });

  ipcMain.handle("browser:toggleDevTools", (_, webContentsId: number) => {
    const wc = webContents.fromId(webContentsId);
    if (!wc || wc.isDestroyed()) return false;
    if (wc.isDevToolsOpened()) {
      wc.closeDevTools();
      return false;
    }
    wc.openDevTools({ mode: "detach" });
    return true;
  });

  ipcMain.handle("browser:probeLocalDevServers", async () => {
    const ports = [
      { port: 5173, label: "Vite :5173" },
      { port: 3000, label: "Next/React :3000" },
      { port: 4173, label: "Preview :4173" },
      { port: 4321, label: "Astro :4321" },
      { port: 8000, label: "Python :8000" },
      { port: 8080, label: "App :8080" },
    ];
    const probePort = (port: number): Promise<boolean> =>
      new Promise((resolve) => {
        const sock = net.createConnection({ host: "127.0.0.1", port });
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          try { sock.destroy(); } catch { /* ignore */ }
          resolve(ok);
        };
        sock.setTimeout(220);
        sock.once("connect", () => finish(true));
        sock.once("timeout", () => finish(false));
        sock.once("error", () => finish(false));
      });
    return Promise.all(
      ports.map(async (p) => ({
        port: p.port,
        label: p.label,
        url: `http://localhost:${p.port}`,
        alive: await probePort(p.port),
      })),
    );
  });

  ipcMain.handle(
    "browser:saveDesignCapture",
    async (_, payload: { raw: RawWebviewDesignPayload; webContentsId?: number; workspaceDir?: string | null }) => {
      try {
        const ws =
          payload.workspaceDir && !payload.workspaceDir.startsWith("ssh://") && fs.existsSync(payload.workspaceDir)
            ? payload.workspaceDir
            : svc.paths.workspace;
        let screenshotPng: Buffer | null = null;
        if (typeof payload.webContentsId === "number") {
          const wc = webContents.fromId(payload.webContentsId);
          if (wc && !wc.isDestroyed()) {
            const img = await wc.capturePage();
            screenshotPng = img.toPNG();
          }
        }
        const bundle = await saveDesignCaptureBundle({
          workspaceDir: ws,
          raw: payload.raw,
          screenshotPng,
          http: svc.http,
        });
        svc.browserBridge.setLatestCapture(bundle);
        return {
          ok: true,
          slug: bundle.slug,
          dir: bundle.dir,
          screenshotPath: bundle.screenshotPath,
          screenshotDataUrl: screenshotPng ? `data:image/png;base64,${screenshotPng.toString("base64")}` : null,
          tokensPath: bundle.tokensPath,
          blueprintPath: bundle.blueprintPath,
          manifestPath: bundle.manifestPath,
          assetCount: bundle.assets.length,
        };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
  );

  ipcMain.handle("browser:listCapturedDesigns", (_, workspaceDir?: string | null) => {
    const ws = workspaceDir && !workspaceDir.startsWith("ssh://") && fs.existsSync(workspaceDir) ? workspaceDir : svc.paths.workspace;
    return listCapturedDesigns(ws);
  });

  ipcMain.handle("browser:readCapturedDesign", (_, slug: string, workspaceDir?: string | null) => {
    const ws = workspaceDir && !workspaceDir.startsWith("ssh://") && fs.existsSync(workspaceDir) ? workspaceDir : svc.paths.workspace;
    return readCapturedDesignBundle(ws, slug);
  });

  ipcMain.handle(
    "browser:reportConsoleEvent",
    (_, entry: { level: "error" | "warn" | "info" | "network"; message: string; source?: string; line?: number; url?: string }) => {
      svc.browserBridge.pushConsole(entry);
    },
  );
  ipcMain.handle("browser:setActiveUrl", (_, url: string) => svc.browserBridge.setActiveUrl(url));
  ipcMain.handle("browser:listConsole", (_, errorsOnly?: boolean) => svc.browserBridge.listConsole(errorsOnly));
  ipcMain.handle("browser:clearConsole", () => svc.browserBridge.clearConsole());

  // ---- Media Studio (Image & Video Generation) ----
  ipcMain.handle("media:generateImage", async (_, req: ImageGenRequest & { workspaceDir?: string | null }) => {
    try {
      const entry = await svc.media.generateImage(req, svc.settings.get(), req.workspaceDir ?? svc.paths.workspace);
      return { ok: true, entry };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle("media:generateVideo", async (_, req: VideoGenRequest & { workspaceDir?: string | null }) => {
    try {
      const entry = await svc.media.generateVideo(req, svc.settings.get(), req.workspaceDir ?? svc.paths.workspace, (p) => {
        svc.emitMediaProgress({
          jobId: p.jobId,
          status: p.status,
          progressPct: p.progressPct,
          message: p.message,
          error: p.error,
        });
      });
      return { ok: true, entry };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle("media:listGenerated", (_, workspaceDir?: string | null) =>
    svc.media.listGenerated(workspaceDir ?? svc.paths.workspace),
  );

  // ---- Custom Image-to-ASCII Art (shared live between Desktop Landing & kx3 CLI TUI) ----
  const customAsciiFile = path.join(svc.paths.userData, "custom-ascii.json");
  ipcMain.handle("ascii:get", () => {
    try {
      if (!fs.existsSync(customAsciiFile)) return null;
      return JSON.parse(fs.readFileSync(customAsciiFile, "utf8")) as import("../../shared/types/ascii").CustomAsciiArt;
    } catch {
      return null;
    }
  });
  ipcMain.handle("ascii:save", (_, art: import("../../shared/types/ascii").CustomAsciiArt) => {
    try {
      fs.mkdirSync(svc.paths.userData, { recursive: true });
      fs.writeFileSync(customAsciiFile, JSON.stringify(art), "utf8");
      return { ok: true, art };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("ascii:clear", () => {
    try {
      if (fs.existsSync(customAsciiFile)) fs.unlinkSync(customAsciiFile);
    } catch {
      /* ignore */
    }
    return { ok: true };
  });

  // ---- Local Offline AI (llama.cpp + Hugging Face GGUF Hub) ----
  ipcMain.handle("local:getState", async () => {
    const status = await svc.localEngine.probeHardware(false);
    return {
      status,
      models: svc.localModels.listModels(),
      downloads: svc.localModels.listDownloads(),
      settings: svc.localModels.getEngineSettings(),
      curated: CURATED_DESKTOP_GGUF_MODELS,
      resolvedModelsDir: svc.localModels.getModelsDir(),
    };
  });
  ipcMain.handle("local:probeHardware", () => svc.localEngine.probeHardware(true));
  ipcMain.handle("local:updateSettings", (_, patch: Partial<LocalEngineSettings>) =>
    svc.localModels.updateEngineSettings(patch),
  );
  ipcMain.handle("local:installRuntime", async (_, backend?: LocalGpuBackend) => {
    try {
      const status = await svc.localEngine.installRuntime(backend);
      return { ok: true, status };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("local:searchHf", async (_, query: string, limit?: number) => {
    try {
      const token = svc.localModels.getEngineSettings().hfToken;
      const repos = await svc.hfClient.searchGgufRepos(query, limit ?? 25, token);
      return { ok: true, repos };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("local:listHfFiles", async (_, repoId: string) => {
    try {
      const token = svc.localModels.getEngineSettings().hfToken;
      const files = await svc.hfClient.listGgufFiles(repoId, token);
      return { ok: true, files };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("local:startDownload", (_, input: StartGgufDownloadInput) => {
    try {
      const { key } = svc.localModels.startDownload(input);
      return { ok: true, key };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("local:cancelDownload", (_, key: string) => {
    svc.localModels.cancelDownload(key);
  });
  ipcMain.handle("local:dismissDownload", (_, key: string) => {
    svc.localModels.dismissDownload(key);
  });
  ipcMain.handle("local:importGgufDialog", async () => {
    const res = await dialog.showOpenDialog({
      title: "Import Local GGUF Model(s)",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "GGUF Models (*.gguf)", extensions: ["gguf"] }],
    });
    if (res.canceled || res.filePaths.length === 0) return { ok: false };
    const imported = [];
    const errors: string[] = [];
    for (const fp of res.filePaths) {
      try {
        imported.push(svc.localModels.importFromFilePath(fp, false));
      } catch (err) {
        errors.push(`${path.basename(fp)}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return { ok: imported.length > 0, models: imported, errors };
  });
  ipcMain.handle("local:importGgufPaths", (_, filePaths: string[]) => {
    const imported = [];
    const errors: string[] = [];
    for (const fp of filePaths) {
      try {
        imported.push(svc.localModels.importFromFilePath(fp, false));
      } catch (err) {
        errors.push(`${path.basename(fp)}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return { ok: imported.length > 0, models: imported, errors };
  });
  ipcMain.handle("local:deleteModel", async (_, modelId: string) => {
    const status = svc.localEngine.getStatusSnapshot();
    if (status.loadedModelId === modelId) {
      await svc.localEngine.unloadModel();
    }
    const models = svc.localModels.deleteModel(modelId);
    return { ok: true, models };
  });
  ipcMain.handle("local:loadModel", async (_, modelId: string) => {
    try {
      const status = await svc.localEngine.loadModel(modelId);
      return { ok: true, status };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle("local:unloadModel", async () => {
    const status = await svc.localEngine.unloadModel();
    return { ok: true, status };
  });
  ipcMain.handle("local:activateModel", (_, modelId: string) => {
    const model = svc.localModels.findById(modelId);
    if (!model) return { ok: false, error: `Model not found: ${modelId}` };
    svc.localModels.ensureLocalProviderRegistered();
    const updated = svc.settings.update((s) => ({
      ...s,
      activeSelection: {
        providerId: LOCAL_PROVIDER_ID,
        modelId: model.id,
        reasoningEffort: model.thinkingCapable ? "medium" : null,
      },
      rememberedModels: {
        ...s.rememberedModels,
        [LOCAL_PROVIDER_ID]: {
          modelId: model.id,
          reasoningEffort: model.thinkingCapable ? "medium" : null,
        },
      },
    }));
    return { ok: true, settings: updated };
  });
  ipcMain.handle("local:openModelsDir", () => {
    void shell.openPath(svc.localModels.getModelsDir());
  });

  // ---- Embedded Linux Environment (WSL2 Alpine v3.22 + Multi-Mirror + Packs) ----
  ipcMain.handle("linux:getState", () => svc.linuxEnv.getState());
  ipcMain.handle("linux:probe", () => svc.linuxEnv.probeCapabilities());
  ipcMain.handle("linux:install", async (_, packs?: LinuxPackagePackId[]) => {
    try {
      const state = await svc.linuxEnv.install(packs ?? ["BASE_CLI"]);
      return { ok: true, state };
    } catch (err) {
      return {
        ok: false,
        state: svc.linuxEnv.getState(),
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
  ipcMain.handle("linux:installPacks", async (_, packs: LinuxPackagePackId[]) => {
    try {
      const state = await svc.linuxEnv.installPacks(packs);
      return { ok: true, state };
    } catch (err) {
      return {
        ok: false,
        state: svc.linuxEnv.getState(),
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
  ipcMain.handle("linux:installRawPackages", (_, packages: string[]) => svc.linuxEnv.installRawPackages(packages));
  ipcMain.handle("linux:runCommand", async (_, command: string, timeoutMs?: number) => {
    const res = await svc.linuxEnv.runInAlpine(command, timeoutMs);
    return { ok: res.exitCode === 0, ...res };
  });
  ipcMain.handle("linux:remove", async () => {
    try {
      const state = await svc.linuxEnv.remove();
      return { ok: true, state };
    } catch (err) {
      return {
        ok: false,
        state: svc.linuxEnv.getState(),
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
  ipcMain.handle("linux:launchWslEnableElevated", () => svc.linuxEnv.launchWslEnableElevated());

  // ---- Telegram Remote Bot Bridge (v10 Parity) ----
  ipcMain.handle("telegram:getState", () => ({
    config: svc.telegram.getConfig(),
    status: svc.telegram.getStatus(),
  }));
  ipcMain.handle("telegram:saveConfig", (_, patch: Partial<TelegramBridgeConfig>) => svc.telegram.saveConfig(patch));
  ipcMain.handle("telegram:testConnection", (_, botToken?: string) => svc.telegram.testConnection(botToken));
  ipcMain.handle("telegram:start", () => svc.telegram.start());
  ipcMain.handle("telegram:stop", () => ({ ok: true, status: svc.telegram.stop() }));
  ipcMain.handle("telegram:clearLog", () => svc.telegram.clearLog());

  // ---- Multitool Command Center IPC (v10 Parity) ----
  const checkpointsDir = path.join(svc.paths.userData, "checkpoints");
  const maskSecret = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    if (trimmed.length <= 8) return "••••••••";
    return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
  };
  ipcMain.handle("multitool:getEnvStatus", (_, workspaceRoot?: string | null) =>
    formatEnvStatusMarkdown(
      {
        userDataDir: svc.paths.userData,
        settings: svc.settings,
        http: svc.http,
        pty: svc.pty,
        linuxEnv: svc.linuxEnv,
        localEngine: svc.localEngine,
        localModels: svc.localModels,
        telegram: svc.telegram,
        browserBridge: svc.browserBridge,
        getVpnStatus: () => svc.vpn.getStatus(),
      },
      workspaceRoot && fs.existsSync(workspaceRoot) ? workspaceRoot : svc.paths.workspace,
    ).then((markdown) => ({ markdown })),
  );
  ipcMain.handle(
    "multitool:runNetDiag",
    (_, input: { action: "dns" | "tcp_port" | "tls_cert" | "lan_info"; host?: string; port?: number }) =>
      runNetDiag(input),
  );
  ipcMain.handle(
    "multitool:readSystemLogs",
    (
      _,
      input?: {
        source?: "events" | "app" | "both";
        channel?: "Application" | "System";
        lines?: number;
        level?: string;
        query?: string;
      },
    ) => readWindowsSystemLogs({ ...(input ?? {}), userDataDir: svc.paths.userData }),
  );
  ipcMain.handle("multitool:listCheckpoints", () => listWorkspaceCheckpoints(checkpointsDir));
  ipcMain.handle("multitool:saveCheckpoint", (_, workspaceRoot: string, name?: string) => {
    const targetWs = workspaceRoot && fs.existsSync(workspaceRoot) ? workspaceRoot : svc.paths.workspace;
    const res = saveWorkspaceCheckpoint(targetWs, checkpointsDir, name);
    return { ok: res.ok, message: res.message, checkpoints: listWorkspaceCheckpoints(checkpointsDir) };
  });
  ipcMain.handle("multitool:restoreCheckpoint", (_, workspaceRoot: string, name: string) => {
    const targetWs = workspaceRoot && fs.existsSync(workspaceRoot) ? workspaceRoot : svc.paths.workspace;
    const res = restoreWorkspaceCheckpoint(targetWs, checkpointsDir, name);
    return { ok: res.ok, message: res.message };
  });
  ipcMain.handle("multitool:deleteCheckpoint", (_, name: string) => {
    const ok = deleteWorkspaceCheckpoint(checkpointsDir, name);
    return { ok, checkpoints: listWorkspaceCheckpoints(checkpointsDir) };
  });
  ipcMain.handle("multitool:saveGithubToken", (_, token: string) => {
    const cleaned = token.trim();
    svc.settings.update((s) => ({
      ...s,
      multitool: { ...(s.multitool ?? { githubToken: "" }), githubToken: cleaned },
    }));
    return { ok: true, configured: cleaned.length > 0, masked: maskSecret(cleaned) };
  });
  ipcMain.handle("multitool:getGithubStatus", () => {
    const token = svc.settings.get().multitool?.githubToken ?? "";
    return { configured: token.trim().length > 0, masked: maskSecret(token) };
  });

  // Expose app path helper cleanly
  void app.getVersion();
  void DEFAULT_GOD_MODE_MODEL;
}
