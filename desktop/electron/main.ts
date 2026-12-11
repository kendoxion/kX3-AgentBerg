import {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  Menu,
  nativeImage,
  Notification,
  safeStorage,
  Tray,
} from "electron";
import fs from "node:fs";
import path from "node:path";
import { ChatStore } from "./db/chatStore";
import { openKx3Database } from "./db/database";
import { MemoryStore } from "./db/memoryStore";
import { RevisionStore } from "./db/revisionStore";
import { SettingsStore } from "./db/settingsStore";
import { ConversationRunner } from "./harness/conversationRunner";
import { HookEngine } from "./harness/hookEngine";
import { EmbeddingService } from "./harness/offlineEmbeddings";
import { PtyManager } from "./harness/ptyManager";
import { SchedulerService } from "./harness/schedulerService";
import { ToolRegistry } from "./harness/toolRegistry";
import { createFileTools } from "./harness/toolsFiles";
import { createHarnessTools } from "./harness/toolsHarness";
import { createInteractiveTools } from "./harness/toolsInteractive";
import { createSystemTools } from "./harness/toolsSystem";
import { createWebTools } from "./harness/toolsWeb";
import { registerIpcHandlers } from "./ipc/registerHandlers";
import { CompletionClient } from "./llm/completionClient";
import { Kx3GatewayClient } from "./llm/gatewayClient";
import { HttpPool } from "./llm/httpPool";
import { ModelCatalogService } from "./llm/modelCatalog";
import { VoiceService } from "./llm/voiceClient";
import { buildFirecrawlMcpConfig, McpManager } from "./mcp/mcpManager";
import { SkillManager } from "./mcp/skillManager";
import { createSecretVault } from "./security/secretVault";
import { looksLikeSetupLink } from "./security/setupDeepLink";

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let ptyManager: PtyManager | null = null;
let schedulerService: SchedulerService | null = null;
let mcpManager: McpManager | null = null;
let reminderInterval: ReturnType<typeof setInterval> | null = null;

function resolveRgBinary(): string | null {
  const candidates = [
    path.join(process.resourcesPath ?? "", "resources", "bin", "rg.exe"),
    path.resolve(__dirname, "..", "..", "resources", "bin", "rg.exe"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rg = require("@vscode/ripgrep") as { rgPath?: string };
    if (rg.rgPath && fs.existsSync(rg.rgPath)) return rg.rgPath;
  } catch {
    // ignore
  }
  return null;
}

function sendToRenderer(channel: string, payload?: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function resolveAppIcon(): string | undefined {
  const candidates = [
    path.resolve(__dirname, "..", "..", "dist-renderer", "assets", "invoker-icon.png"),
    path.resolve(__dirname, "..", "..", "public", "assets", "invoker-icon.png"),
  ];
  return candidates.find((c) => fs.existsSync(c));
}

function resolveModelsDir(): string {
  const packaged = path.join(process.resourcesPath ?? "", "resources", "models");
  if (fs.existsSync(packaged)) return packaged;
  return path.resolve(__dirname, "..", "..", "resources", "models");
}

function createWindow(): BrowserWindow {
  const iconPath = resolveAppIcon();
  const win = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1020,
    minHeight: 680,
    frame: false,
    titleBarStyle: "hidden",
    backgroundColor: "#050507",
    show: false,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true, // Enables Antigravity-style Live Browser <webview> in Right Workbench
    },
  });

  const devUrl = process.env.KX3_DEV_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    const indexHtml = path.resolve(__dirname, "..", "..", "dist-renderer", "index.html");
    void win.loadFile(indexHtml);
  }

  win.once("ready-to-show", () => {
    win.show();
    // Forward any kx3://setup deep link passed via CLI argv
    const link = process.argv.find((a) => looksLikeSetupLink(a));
    if (link) sendToRenderer("app:deepLink", link);
  });

  return win;
}

// Single-instance lock so kx3://setup deep links route to the open window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_ev, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
    const link = argv.find((a) => looksLikeSetupLink(a));
    if (link) sendToRenderer("app:deepLink", link);
  });

  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient("kx3", process.execPath, [path.resolve(process.argv[1])]);
    }
  } else {
    app.setAsDefaultProtocolClient("kx3");
  }

  app.whenReady().then(() => {
    const userData = app.getPath("userData");
    const uploads = path.join(userData, "uploads");
    const workspace = path.join(userData, "workspace");
    const revisionsDir = path.join(userData, "revisions");
    const skillsDir = path.join(userData, "skills");
    const overflowDir = path.join(userData, "tool-overflow");
    const modelsDir = resolveModelsDir();
    for (const d of [uploads, workspace, revisionsDir, skillsDir, overflowDir]) {
      fs.mkdirSync(d, { recursive: true });
    }

    const vault = createSecretVault(safeStorage);
    const settings = new SettingsStore(path.join(userData, "settings.json"), vault);
    const http = new HttpPool();
    http.updateSettings(settings.get().network);

    const mainDb = openKx3Database(path.join(userData, "assistant.db"));
    const incognitoDb = openKx3Database(":memory:");
    const chats = new ChatStore(mainDb.db);
    const incognitoChats = new ChatStore(incognitoDb.db);
    chats.recoverInterruptedStreams();
    chats.purgeExpiredTrash();

    const embedder = new EmbeddingService(http, modelsDir);
    const memories = new MemoryStore(mainDb.db, (txt) => embedder.embed(txt, settings.get().tools.memory));
    const revisions = new RevisionStore(mainDb.db, revisionsDir);

    const gateway = new Kx3GatewayClient(http);
    const completions = new CompletionClient(http);
    const catalog = new ModelCatalogService(http);
    const voice = new VoiceService(http);
    const skills = new SkillManager(skillsDir, http);
    mcpManager = new McpManager();
    const rgBinary = resolveRgBinary();

    ptyManager = new PtyManager(
      (id, data) => sendToRenderer("pty:data", { id, data }),
      (id, exitCode) => sendToRenderer("pty:exit", { id, exitCode }),
    );

    const captureScreenFn = async () => {
      const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1920, height: 1080 } });
      const primary = sources[0];
      if (!primary) return null;
      const png = primary.thumbnail.toPNG();
      const name = `screenshot_${Date.now()}.png`;
      const localPath = path.join(uploads, name);
      fs.writeFileSync(localPath, png);
      return { dataUrl: `data:image/png;base64,${png.toString("base64")}`, localPath, name };
    };

    let runnerRef: ConversationRunner | null = null;
    const tools = new ToolRegistry(
      [
        ...createFileTools(revisions),
        ...createHarnessTools(skills, rgBinary),
        ...createWebTools(http, gateway),
        ...createSystemTools({
          captureScreen: captureScreenFn,
          runSubagent: (inp) => runnerRef!.runSubagent(inp),
        }),
        ...createInteractiveTools({
          chats,
          memories,
          askUser: (req) => runnerRef!.requestAskUser(req),
        }),
      ],
      mcpManager,
      overflowDir,
    );

    const hookEngine = new HookEngine();
    const runner = new ConversationRunner(
      chats,
      incognitoChats,
      settings,
      completions,
      tools,
      memories,
      skills,
      workspace,
      {
        onStreamUpdate: (upd) => sendToRenderer("chat:streamUpdate", upd),
        onChatChanged: (chatId) => sendToRenderer("chat:changed", chatId),
        onApprovalRequest: (req) => sendToRenderer("chat:approvalRequest", req),
        onAskUser: (req) => sendToRenderer("chat:askUser", req),
        onArtifact: (chatId, artifact) => sendToRenderer("chat:artifact", { chatId, artifact }),
        onSubagentUpdate: (run) => sendToRenderer("chat:subagentUpdate", run),
      },
      hookEngine,
    );
    runnerRef = runner;

    schedulerService = new SchedulerService(path.join(userData, "scheduled-tasks.json"), async (task) => {
      const s = settings.get();
      const chat = chats.createChat({
        title: `[Auto] ${task.name}`,
        folderId: task.folderId,
        agentId: task.agentId ?? s.agents.activeAgentId,
        selection: s.activeSelection ?? null,
        harnessMode: task.permissionMode === "plan" ? "plan" : "build",
      });
      sendToRenderer("chat:changed", chat.id);
      await runner.send({
        chatId: chat.id,
        text: task.prompt,
        attachments: [],
        harnessMode: task.permissionMode === "plan" ? "plan" : "build",
      });
      return { chatId: chat.id };
    });
    schedulerService.start();

    registerIpcHandlers({
      getMainWindow: () => mainWindow,
      settings,
      http,
      gateway,
      catalog,
      voice,
      chats,
      incognitoChats,
      memories,
      revisions,
      runner,
      pty: ptyManager,
      scheduler: schedulerService,
      mcp: mcpManager,
      skills,
      paths: { userData, uploads, workspace, rgBinary },
    });

    mainWindow = createWindow();

    // Auto-register Firecrawl MCP if user authenticated Firecrawl CLI on this PC
    const fcAuth = mcpManager.detectFirecrawlCliAuth();
    if (fcAuth.authenticated) {
      const curSettings = settings.get();
      const hasFirecrawl = curSettings.tools.mcpServers.some(
        (s) => /firecrawl/i.test(s.name) || /mcp\.firecrawl\.dev/i.test(s.url),
      );
      if (!hasFirecrawl) {
        settings.save({
          ...curSettings,
          tools: {
            ...curSettings.tools,
            mcpServers: [...curSettings.tools.mcpServers, buildFirecrawlMcpConfig()],
          },
        });
      }
    }

    // Push live MCP runtime states to renderer whenever background connect finishes
    mcpManager.setStatesListener((states) => sendToRenderer("mcp:statesChanged", states));

    // Sync enabled MCP servers in background
    void mcpManager.syncServers(settings.get().tools.mcpServers);

    // Global Quick-Summon Hotkey (default Alt+Space)
    const hotkey = settings.get().ui.globalShortcut || "Alt+Space";
    try {
      globalShortcut.register(hotkey, () => {
        if (!mainWindow) return;
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        sendToRenderer("app:quickSummon");
      });
    } catch {
      // ignore shortcut collision
    }

    // System Tray
    const iconFile = resolveAppIcon();
    if (iconFile) {
      tray = new Tray(nativeImage.createFromPath(iconFile).resize({ width: 16, height: 16 }));
      tray.setToolTip("InvokerKX3 Workstation");
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: "Open InvokerKX3", click: () => { mainWindow?.show(); mainWindow?.focus(); } },
          { label: "Quick Summon", click: () => { mainWindow?.show(); sendToRenderer("app:quickSummon"); } },
          { type: "separator" },
          { label: "Quit", click: () => app.quit() },
        ]),
      );
      tray.on("click", () => { mainWindow?.show(); mainWindow?.focus(); });
    }

    // Reminder notification ticker (every 15s)
    reminderInterval = setInterval(() => {
      const now = Date.now();
      for (const r of memories.listReminders()) {
        if (r.triggerAt <= now) {
          if (Notification.isSupported()) {
            const n = new Notification({ title: "InvokerKX3 Reminder", body: r.text });
            n.on("click", () => {
              mainWindow?.show();
              mainWindow?.focus();
            });
            n.show();
          }
          memories.deleteReminder(r.id);
        }
      }
    }, 15_000);

    app.on("before-quit", () => {
      if (reminderInterval) clearInterval(reminderInterval);
      schedulerService?.stop();
      globalShortcut.unregisterAll();
      ptyManager?.killAll();
      void mcpManager?.closeAll();
      mainDb.close();
      incognitoDb.close();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
