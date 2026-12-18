import {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  Menu,
  nativeImage,
  Notification,
  safeStorage,
  screen,
  Tray,
} from "electron";
import fs from "node:fs";
import path from "node:path";
import { ChatStore } from "./db/chatStore";
import { openKx3Database } from "./db/database";
import { MemoryStore } from "./db/memoryStore";
import { RevisionStore } from "./db/revisionStore";
import { SettingsStore } from "./db/settingsStore";
import { SubagentStore } from "./db/subagentStore";
import { BrowserBridgeState, createBrowserDesignTools } from "./harness/browserDesignExtractor";
import { ConversationRunner } from "./harness/conversationRunner";
import { HookEngine } from "./harness/hookEngine";
import { LearningEngine } from "./harness/learningEngine";
import { LspManager } from "./harness/lspManager";
import { NativeCoreBridge } from "./harness/nativeCoreBridge";
import { EmbeddingService } from "./harness/offlineEmbeddings";
import { PtyManager } from "./harness/ptyManager";
import { SchedulerService } from "./harness/schedulerService";
import { ToolRegistry } from "./harness/toolRegistry";
import { createFileTools } from "./harness/toolsFiles";
import { createDoctorTools } from "./harness/toolsDoctor";
import { createHarnessTools } from "./harness/toolsHarness";
import { createInteractiveTools } from "./harness/toolsInteractive";
import { createLspTools } from "./harness/toolsLsp";
import { createMediaTools } from "./harness/toolsMedia";
import { createMultitoolTools } from "./harness/toolsMultitool";
import { createSystemTools } from "./harness/toolsSystem";
import { createWebTools } from "./harness/toolsWeb";
import { registerIpcHandlers } from "./ipc/registerHandlers";
import { LocalRpcServer } from "./rpc/localServer";
import { CompletionClient } from "./llm/completionClient";
import { Kx3GatewayClient } from "./llm/gatewayClient";
import { HttpPool } from "./llm/httpPool";
import { MediaGenClient } from "./llm/mediaGenClient";
import { ModelCatalogService } from "./llm/modelCatalog";
import { ModelQuirksStore } from "./llm/modelQuirksStore";
import { VoiceService } from "./llm/voiceClient";
import {
  buildFirecrawlMcpConfig,
  buildHiggsfieldMcpConfig,
  isHiggsfieldMcpServer,
  McpManager,
} from "./mcp/mcpManager";
import { RobloxStudioWatcher } from "./mcp/robloxWatcher";
import { SkillManager } from "./mcp/skillManager";
import { VpnManager } from "./network/vpnManager";
import { SshManager } from "./ssh/sshManager";
import { createSecretVaultAsync } from "./security/secretVault";
import { looksLikeSetupLink } from "./security/setupDeepLink";
import { HuggingFaceClient } from "./local/huggingFaceClient";
import { LocalLlamaEngine } from "./local/localLlamaEngine";
import { LocalModelStore } from "./local/localModelStore";
import { LinuxEnvManager } from "./linux/linuxEnvManager";
import { TelegramBridgeManager } from "./telegram/telegramBridge";

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let ptyManager: PtyManager | null = null;
let schedulerService: SchedulerService | null = null;
let mcpManager: McpManager | null = null;
let robloxWatcher: RobloxStudioWatcher | null = null;
let lspManager: LspManager | null = null;
let nativeCore: NativeCoreBridge | null = null;
let rpcServer: LocalRpcServer | null = null;
let vpnManager: VpnManager | null = null;
let sshManager: SshManager | null = null;
let localEngine: LocalLlamaEngine | null = null;
let telegramBridge: TelegramBridgeManager | null = null;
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

// Universal PC GPU compatibility & lean RAM footprint across Windows 10/11, Intel/AMD/NVIDIA & VMs
if (process.env.KX3_SAFE_GPU === "1" || process.argv.includes("--safe-gpu")) {
  app.disableHardwareAcceleration();
}
app.commandLine.appendSwitch(
  "disable-features",
  "DirectCompositionVideoOverlays,HardwareMediaKeyHandling,CalculateNativeWinOcclusion",
);
app.commandLine.appendSwitch("disk-cache-size", "67108864"); // 64 MB disk cache cap
app.commandLine.appendSwitch("js-flags", "--max-old-space-size=1024");

function createWindow(): BrowserWindow {
  const iconPath = resolveAppIcon();
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const winWidth = Math.min(1440, Math.max(960, workArea.width - 48));
  const winHeight = Math.min(900, Math.max(620, workArea.height - 48));

  const win = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    minWidth: 860,
    minHeight: 560,
    center: true,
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
      backgroundThrottling: true,
      spellcheck: false,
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
    // Smooth, flicker-free window fade-in (120ms ease-out)
    try {
      win.setOpacity(0);
      win.show();
      const started = Date.now();
      const durationMs = 120;
      const timer = setInterval(() => {
        if (win.isDestroyed()) {
          clearInterval(timer);
          return;
        }
        const t = Math.min(1, (Date.now() - started) / durationMs);
        const eased = 1 - (1 - t) * (1 - t);
        win.setOpacity(eased);
        if (t >= 1) clearInterval(timer);
      }, 16);
    } catch {
      win.show();
    }
    // Forward any kx3://setup deep link passed via CLI argv
    const link = process.argv.find((a) => looksLikeSetupLink(a));
    if (link) sendToRenderer("app:deepLink", link);
  });

  return win;
}

const isHeadlessMode = process.argv.includes("--headless");

// Single-instance lock so kx3://setup deep links route to the open window,
// and launching GUI while a --headless CLI daemon is running seamlessly opens the Desktop window!
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_ev, argv) => {
    const secondIsHeadless = argv.includes("--headless");
    if (!secondIsHeadless) {
      if (!mainWindow || mainWindow.isDestroyed()) {
        mainWindow = createWindow();
      } else {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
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

  app.whenReady().then(async () => {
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

    const settingsPath = path.join(userData, "settings.json");
    const vault = await createSecretVaultAsync(safeStorage, userData, settingsPath);
    const settings = new SettingsStore(settingsPath, vault);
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
    const subagentStore = new SubagentStore(mainDb.db);
    subagentStore.recoverInterrupted();
    const quirksStore = new ModelQuirksStore(mainDb.db);
    const learningEngine = new LearningEngine(mainDb.db, memories);

    vpnManager = new VpnManager(userData, (proxyUrl) => {
      http.setVpnProxyOverride(proxyUrl);
      sendToRenderer("vpn:statusChanged", vpnManager?.getStatus());
    });

    const hfClient = new HuggingFaceClient(http);
    const localModels = new LocalModelStore({
      defaultModelsDir: path.join(userData, "local_models"),
      http,
      settings,
      onModelsChanged: (models) => sendToRenderer("local:modelsChanged", models),
      onDownloadsChanged: (downloads) => sendToRenderer("local:downloadUpdate", downloads),
    });
    localEngine = new LocalLlamaEngine({
      userDataDir: userData,
      http,
      store: localModels,
      onStatusChanged: (status) => sendToRenderer("local:runtimeStatus", status),
      onInstallProgress: (progress) => sendToRenderer("local:runtimeInstallProgress", progress),
    });

    const gateway = new Kx3GatewayClient(http);
    const completions = new CompletionClient(http, quirksStore, localEngine);
    const catalog = new ModelCatalogService(http, quirksStore, localModels);
    const voice = new VoiceService(http);
    const mediaClient = new MediaGenClient(http, path.join(userData, "media"));
    const browserBridge = new BrowserBridgeState();
    const skills = new SkillManager(skillsDir, http);
    mcpManager = new McpManager();
    lspManager = new LspManager();
    nativeCore = new NativeCoreBridge();
    const rgBinary = resolveRgBinary();

    const linuxEnv = new LinuxEnvManager({
      userDataDir: userData,
      http,
      onStateChanged: (state) => sendToRenderer("linux:stateChanged", state),
    });

    telegramBridge = new TelegramBridgeManager({
      settings,
      http,
      completions,
      localModels,
      onStatusChanged: (status) => sendToRenderer("telegram:statusChanged", status),
    });

    ptyManager = new PtyManager(
      (id, data) => sendToRenderer("pty:data", { id, data }),
      (id, exitCode) => sendToRenderer("pty:exit", { id, exitCode }),
      (payload) => sendToRenderer("pty:handover", payload),
      userData,
      workspace,
    );
    ptyManager.setLinuxEnv(linuxEnv);
    ptyManager.ensureCliShim(userData);

    sshManager = new SshManager(
      (shellId, data) => sendToRenderer("ssh:shellData", { shellId, data }),
      (shellId) => sendToRenderer("ssh:shellExit", { shellId }),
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
    const lspRef = lspManager;
    const sshRef = sshManager;
    const ptyRef = ptyManager;
    const tools = new ToolRegistry(
      [
        ...createFileTools(revisions, {
          ssh: sshRef,
          onFileModified: async (filePath, wsRoot) => {
            const res = await lspRef.notifyAndGetDiagnostics(wsRoot, filePath, 350);
            const errors = res.diagnostics.filter((d) => d.severity === "error");
            if (!res.available || errors.length === 0) return null;
            return errors
              .slice(0, 12)
              .map((d) => `ERROR ${d.file}:${d.line}:${d.character} — ${d.message}`)
              .join("\n");
          },
        }),
        ...createLspTools(lspRef),
        ...createBrowserDesignTools(browserBridge),
        ...createMediaTools({
          media: mediaClient,
          onVideoProgress: (p) => sendToRenderer("media:videoProgress", p),
        }),
        ...createHarnessTools(skills, rgBinary, nativeCore),
        ...createDoctorTools({
          mcp: mcpManager,
          nativeCore,
          rgBinary,
          getVpnStatus: () => vpnManager?.getStatus() ?? null,
        }),
        ...createWebTools(http, gateway),
        ...createSystemTools({
          captureScreen: captureScreenFn,
          pty: ptyRef,
          ssh: sshRef,
          runSubagent: (inp) => runnerRef!.runSubagent(inp),
          runParallelSubagents: (inp) => runnerRef!.runParallelSubagents(inp),
        }),
        ...createInteractiveTools({
          chats,
          memories,
          askUser: (req) => runnerRef!.requestAskUser(req),
        }),
        ...createMultitoolTools({
          userDataDir: userData,
          settings,
          http,
          pty: ptyRef,
          linuxEnv,
          localEngine,
          localModels,
          telegram: telegramBridge,
          browserBridge,
          getVpnStatus: () => vpnManager?.getStatus() ?? null,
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
        onStreamUpdate: (upd) => {
          sendToRenderer("chat:streamUpdate", upd);
          rpcServer?.broadcastStreamUpdate(upd);
        },
        onChatChanged: (chatId) => {
          sendToRenderer("chat:changed", chatId);
          rpcServer?.broadcastChatChanged(chatId);
        },
        onApprovalRequest: (req) => {
          sendToRenderer("chat:approvalRequest", req);
          rpcServer?.broadcastApprovalRequest(req);
        },
        onAskUser: (req) => {
          sendToRenderer("chat:askUser", req);
          rpcServer?.broadcastAskUserRequest(req);
        },
        onArtifact: (chatId, artifact) => sendToRenderer("chat:artifact", { chatId, artifact }),
        onSubagentUpdate: (run) => sendToRenderer("chat:subagentUpdate", run),
        onGoalUpdate: (chatId, goal) => sendToRenderer("chat:goalUpdate", { chatId, goal }),
        onQueueUpdate: (chatId, items) => sendToRenderer("chat:queueUpdate", { chatId, items }),
      },
      hookEngine,
      subagentStore,
      learningEngine,
    );
    runnerRef = runner;

    // Local headless RPC server (127.0.0.1) so Desktop GUI and `kx3` Terminal TUI share live state
    rpcServer = new LocalRpcServer({
      userDataDir: userData,
      chats,
      settings,
      runner,
      catalog,
      revisions,
      skills,
      mcp: mcpManager,
      nativeCore,
    });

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
      completions,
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
      vpn: vpnManager,
      ssh: sshManager,
      learning: learningEngine,
      browserBridge,
      media: mediaClient,
      localModels,
      localEngine,
      hfClient,
      linuxEnv,
      telegram: telegramBridge,
      nativeCore,
      emitMediaProgress: (p) => sendToRenderer("media:videoProgress", p),
      paths: { userData, uploads, workspace, rgBinary },
    });

    // Write launcher discovery metadata so standalone CLI / kx3-core.exe can auto-boot --headless
    try {
      const cliBinDir = path.join(userData, "bin");
      fs.mkdirSync(cliBinDir, { recursive: true });
      const cliJsCandidate = path.join(cliBinDir, "kx3Tui.cjs");
      const devCliJs = path.resolve(__dirname, "cli", "kx3Tui.js");
      fs.writeFileSync(
        path.join(userData, "rpc-launcher.json"),
        JSON.stringify(
          {
            execPath: process.execPath,
            appPath: app.getAppPath(),
            isPackaged: app.isPackaged,
            cliJs: fs.existsSync(cliJsCandidate) ? cliJsCandidate : devCliJs,
            userData,
            updatedAt: Date.now(),
          },
          null,
          2,
        ),
        { encoding: "utf8", mode: 0o600 },
      );
    } catch {
      // ignore non-critical launcher discovery metadata write failure
    }

    if (isHeadlessMode) {
      // Autonomous CLI daemon mode: start LocalRpcServer immediately with zero GUI window!
      skills.seedBuiltinSkills();
      await rpcServer.start().catch((err) => {
        console.error("[InvokerKX3] Headless RPC start failed:", err);
      });
      const initSettings = settings.get();
      if (initSettings.network.vpn?.enabled) {
        void vpnManager?.connect(initSettings.network.vpn);
      }
      void mcpManager?.syncServers(initSettings.tools.mcpServers);
    } else {
      mainWindow = createWindow();

      // Defer non-critical background initialization until after BrowserWindow is created/painted
      // so cold-start reaches first paint with zero synchronous network/filesystem stalls.
      setImmediate(() => {
        skills.seedBuiltinSkills();
        void rpcServer?.start().catch(() => undefined);
        void linuxEnv.probeCapabilities().catch(() => undefined);

        const initSettings = settings.get();
        if (initSettings.network.vpn?.enabled) {
          void vpnManager?.connect(initSettings.network.vpn);
        }
        if (initSettings.telegram?.enabled && initSettings.telegram.botToken.trim()) {
          void telegramBridge?.start().catch(() => undefined);
        }
        const activeProv = initSettings.providers.find((p) => p.id === initSettings.activeSelection?.providerId);
        if (activeProv?.baseUrl) {
          http.prewarmOrigin(activeProv.baseUrl);
        }

        // Auto-register Firecrawl MCP if user authenticated Firecrawl CLI on this PC
        const fcAuth = mcpManager?.detectFirecrawlCliAuth();
        if (fcAuth?.authenticated) {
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

        // Auto-register Higgsfield MCP if user authenticated @higgsfield/cli on this PC
        const hfAuth = mcpManager?.detectHiggsfieldAuth();
        if (hfAuth?.authenticated && hfAuth.method === "cli") {
          const curSettings = settings.get();
          const hasHiggsfield = curSettings.tools.mcpServers.some((s) => isHiggsfieldMcpServer(s));
          if (!hasHiggsfield) {
            settings.save({
              ...curSettings,
              tools: {
                ...curSettings.tools,
                mcpServers: [...curSettings.tools.mcpServers, buildHiggsfieldMcpConfig()],
              },
            });
          }
        }

        mcpManager?.setOAuthSessionListener((serverId, oauth) => {
          settings.update((cur) => ({
            ...cur,
            tools: {
              ...cur.tools,
              mcpServers: cur.tools.mcpServers.map((s) => (s.id === serverId ? { ...s, oauth } : s)),
            },
          }));
        });
        mcpManager?.setStatesListener((states) => sendToRenderer("mcp:statesChanged", states));
        void mcpManager?.syncServers(settings.get().tools.mcpServers);
        if (mcpManager) {
          robloxWatcher = new RobloxStudioWatcher({
            settings,
            mcp: mcpManager,
            emit: (e) => sendToRenderer("roblox:studioEvent", e),
          });
          robloxWatcher.start();
        }
      });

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
        try {
          const trayImg = nativeImage.createFromPath(iconFile);
          if (!trayImg.isEmpty()) {
            tray = new Tray(trayImg.resize({ width: 16, height: 16 }));
            tray.setToolTip("InvokerKX3 Workstation");
            tray.setContextMenu(
              Menu.buildFromTemplate([
                { label: "Open InvokerKX3", click: () => { if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createWindow(); else { mainWindow.show(); mainWindow.focus(); } } },
                { label: "Quick Summon", click: () => { if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createWindow(); else { mainWindow.show(); sendToRenderer("app:quickSummon"); } } },
                { type: "separator" },
                { label: "Quit", click: () => app.quit() },
              ]),
            );
            tray.on("click", () => { if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createWindow(); else { mainWindow.show(); mainWindow.focus(); } });
          }
        } catch {
          // ignore tray creation failure in restricted environments
        }
      }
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
  robloxWatcher?.stop();
      if (reminderInterval) clearInterval(reminderInterval);
      runner.cancelAll();
      schedulerService?.stop();
      globalShortcut.unregisterAll();
      ptyManager?.killAll();
      sshManager?.disconnectAll();
      lspManager?.shutdownAll();
      nativeCore?.dispose();
      localEngine?.dispose();
      telegramBridge?.dispose();
      vpnManager?.disconnect();
      void rpcServer?.stop();
      void mcpManager?.closeAll();
      mainDb.close();
      incognitoDb.close();
    });
  }).catch((err) => {
    console.error("[InvokerKX3] Fatal startup error:", err);
  });

  app.on("window-all-closed", () => {
    if (isHeadlessMode) return;
    if (process.platform !== "darwin") app.quit();
  });
}
