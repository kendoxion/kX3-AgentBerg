import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { resolvePalette } from "../shared/domain/themes";
import { SettingsStore } from "../electron/db/settingsStore";
import { BrowserBridgeState } from "../electron/harness/browserDesignExtractor";
import { PtyManager } from "../electron/harness/ptyManager";
import { classifyToolRisk, ToolRegistry } from "../electron/harness/toolRegistry";
import {
  callGitHubApi,
  createMultitoolTools,
  deleteWorkspaceCheckpoint,
  listWorkspaceCheckpoints,
  parseHtmlSummary,
  restoreWorkspaceCheckpoint,
  runNetDiag,
  sanitizeCheckpointName,
  saveWorkspaceCheckpoint,
} from "../electron/harness/toolsMultitool";
import { LinuxEnvManager } from "../electron/linux/linuxEnvManager";
import type { CompletionClient } from "../electron/llm/completionClient";
import { HttpPool } from "../electron/llm/httpPool";
import { LocalLlamaEngine } from "../electron/local/localLlamaEngine";
import { LocalModelStore } from "../electron/local/localModelStore";
import { McpManager } from "../electron/mcp/mcpManager";
import { createSecretVault } from "../electron/security/secretVault";
import {
  chunkTelegramMessage,
  parseTelegramAllowedIds,
  parseTelegramUpdates,
  TelegramBridgeManager,
} from "../electron/telegram/telegramBridge";
import { DICT } from "../src/i18n/dict";

const tempDirs: string[] = [];
const openServers: Array<{ close: (cb?: () => void) => void }> = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (openServers.length > 0) {
    const srv = openServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      // ignore locked handles on Windows
    }
  }
});

describe("Phase 4 — Telegram Remote Bridge", () => {
  it("parses allowed chat IDs, chunks long replies, and extracts text updates", () => {
    const ids = parseTelegramAllowedIds("12345, -987654321; invalid  42\n99");
    expect(ids).toEqual(new Set([12345, -987654321, 42, 99]));

    const longText = Array.from({ length: 30 }, (_, i) => `Paragraph line ${i} with some payload text.`).join("\n");
    const chunks = chunkTelegramMessage(longText, 220);
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(220);
    }

    const updates = parseTelegramUpdates({
      ok: true,
      result: [
        { update_id: 101, message: { chat: { id: 777 }, from: { username: "alice" }, text: "Hello bot" } },
        { update_id: 102, message: { chat: { id: 777 }, from: { first_name: "Bob" } } }, // no text -> skipped
        { update_id: 103, message: { chat: { id: 888 }, from: { first_name: "Eve" }, text: "/status" } },
      ],
    });
    expect(updates).toHaveLength(2);
    expect(updates[0]).toEqual({ updateId: 101, chatId: 777, fromName: "@alice", text: "Hello bot" });
    expect(updates[1]).toEqual({ updateId: 103, chatId: 888, fromName: "Eve", text: "/status" });
  });

  it("encrypts Telegram botToken and GitHub PAT at rest via SecretVault", () => {
    const dir = makeTempDir("kx3-p4-vault-");
    const settingsPath = path.join(dir, "settings.json");
    const vault = createSecretVault(undefined, dir);
    const store = new SettingsStore(settingsPath, vault);

    const botSecret = "999888777:AAH_SUPER_SECRET_BOT_TOKEN_TEST";
    const ghSecret = "ghp_SUPER_SECRET_GITHUB_PAT_1234567890";

    store.update((s) => ({
      ...s,
      telegram: {
        ...(s.telegram ?? { enabled: false, botToken: "", allowedChatIds: "", botUsername: "", systemPrefix: "" }),
        botToken: botSecret,
        allowedChatIds: "12345",
      },
      multitool: { githubToken: ghSecret },
    }));

    const rawDisk = fs.readFileSync(settingsPath, "utf8");
    expect(rawDisk).not.toContain(botSecret);
    expect(rawDisk).not.toContain(ghSecret);

    const reloaded = new SettingsStore(settingsPath, vault).get();
    expect(reloaded.telegram?.botToken).toBe(botSecret);
    expect(reloaded.multitool?.githubToken).toBe(ghSecret);
  });

  it("verifies getMe, blocks unauthorized chats, and routes authorized messages through CompletionClient", async () => {
    const dir = makeTempDir("kx3-p4-tg-");
    const sentMessages: Array<{ chat_id: number; text: string }> = [];

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c as Buffer));
      req.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        res.setHeader("Content-Type", "application/json");
        if (req.url?.endsWith("/getMe")) {
          res.end(JSON.stringify({ ok: true, result: { username: "invokerkx3_test_bot" } }));
          return;
        }
        if (req.url?.endsWith("/sendChatAction")) {
          res.end(JSON.stringify({ ok: true, result: true }));
          return;
        }
        if (req.url?.endsWith("/sendMessage")) {
          const parsed = JSON.parse(body) as { chat_id: number; text: string };
          sentMessages.push(parsed);
          res.end(JSON.stringify({ ok: true, result: { message_id: sentMessages.length } }));
          return;
        }
        res.statusCode = 404;
        res.end(JSON.stringify({ ok: false }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    openServers.push(server);
    const port = (server.address() as net.AddressInfo).port;

    const vault = createSecretVault(undefined, dir);
    const settings = new SettingsStore(path.join(dir, "settings.json"), vault);
    settings.update((s) => ({
      ...s,
      activeSelection: { providerId: "openai-default", modelId: "gpt-test", reasoningEffort: null },
      providers: s.providers.map((p) => (p.id === "openai-default" ? { ...p, apiKey: "sk-test" } : p)),
    }));

    const mockCompletions = {
      async *stream() {
        yield { type: "content" as const, text: "Hello from " };
        yield { type: "content" as const, text: "InvokerKX3 Desktop!" };
      },
    } as unknown as CompletionClient;

    const bridge = new TelegramBridgeManager({
      settings,
      http: new HttpPool(),
      completions: mockCompletions,
      apiBaseUrl: `http://127.0.0.1:${port}`,
      pollTimeoutSec: 1,
    });

    bridge.saveConfig({ botToken: "111:TEST_TOKEN", allowedChatIds: "4242" });

    const check = await bridge.testConnection();
    expect(check.ok).toBe(true);
    expect(check.username).toBe("invokerkx3_test_bot");

    // Unauthorized chat -> MUST be blocked
    await bridge.handleIncomingMessage({ updateId: 1, chatId: 9999, fromName: "Intruder", text: "hack" });
    expect(sentMessages).toHaveLength(0);
    expect(bridge.getStatus().recentLog.some((l) => l.includes("Blocked unauthorized chat 9999"))).toBe(true);

    // Authorized chat -> routes through CompletionClient and replies
    await bridge.handleIncomingMessage({ updateId: 2, chatId: 4242, fromName: "@owner", text: "ping" });
    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0]).toMatchObject({ chat_id: 4242, text: "Hello from InvokerKX3 Desktop!" });
    expect(bridge.getStatus().messagesHandled).toBe(1);

    // /clear command
    await bridge.handleIncomingMessage({ updateId: 3, chatId: 4242, fromName: "@owner", text: "/clear" });
    expect(sentMessages[1].text).toContain("cleared");
  });
});

describe("Phase 4 — Multitool Checkpoints, Zip-Slip Protection, Net Diag & GitHub API", () => {
  it("saves, lists, restores, deletes checkpoints and skips node_modules/.git", () => {
    const wsDir = makeTempDir("kx3-p4-ws-");
    const cpDir = makeTempDir("kx3-p4-cp-");

    fs.mkdirSync(path.join(wsDir, "src"), { recursive: true });
    fs.mkdirSync(path.join(wsDir, "node_modules", "pkg"), { recursive: true });
    fs.writeFileSync(path.join(wsDir, "src", "index.ts"), "export const v = 1;\n");
    fs.writeFileSync(path.join(wsDir, "node_modules", "pkg", "ignored.js"), "ignored");

    expect(sanitizeCheckpointName("../my snap!?.zip")).toBe("_my_snap_");

    const saved = saveWorkspaceCheckpoint(wsDir, cpDir, "before_edit");
    expect(saved.ok).toBe(true);
    expect(saved.fileCount).toBe(1);

    const list = listWorkspaceCheckpoints(cpDir);
    expect(list.map((c) => c.name)).toContain("before_edit");

    // Mutate workspace and restore
    fs.writeFileSync(path.join(wsDir, "src", "index.ts"), "export const v = 999;\n");
    const restored = restoreWorkspaceCheckpoint(wsDir, cpDir, "before_edit");
    expect(restored.ok).toBe(true);
    expect(restored.restoredCount).toBe(1);
    expect(fs.readFileSync(path.join(wsDir, "src", "index.ts"), "utf8")).toBe("export const v = 1;\n");

    expect(deleteWorkspaceCheckpoint(cpDir, "before_edit")).toBe(true);
    expect(listWorkspaceCheckpoints(cpDir)).toHaveLength(0);
  });

  it("blocks Zip-Slip path traversal archives without writing outside workspace", () => {
    const baseDir = makeTempDir("kx3-p4-zipslip-");
    const wsDir = path.join(baseDir, "workspace");
    const cpDir = path.join(baseDir, "checkpoints");
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(cpDir, { recursive: true });

    const maliciousZip = zipSync({
      "safe.txt": new TextEncoder().encode("ok"),
      "../escaped.txt": new TextEncoder().encode("pwned"),
    });
    fs.writeFileSync(path.join(cpDir, "evil.zip"), maliciousZip);

    const res = restoreWorkspaceCheckpoint(wsDir, cpDir, "evil");
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/Zip-Slip|traversal|unsafe/i);
    expect(fs.existsSync(path.join(baseDir, "escaped.txt"))).toBe(false);
    // Atomic validation: safe.txt should not have been extracted either
    expect(fs.existsSync(path.join(wsDir, "safe.txt"))).toBe(false);
  });

  it("runs net_diag lan_info & tcp_port against a local TCP listener and parses HTML summaries", async () => {
    const lan = await runNetDiag({ action: "lan_info" });
    expect(lan.ok).toBe(true);
    expect(lan.output).toContain("Host:");

    const tcpSrv = net.createServer((sock) => sock.end());
    await new Promise<void>((resolve) => tcpSrv.listen(0, "127.0.0.1", () => resolve()));
    openServers.push(tcpSrv);
    const port = (tcpSrv.address() as net.AddressInfo).port;

    const tcpRes = await runNetDiag({ action: "tcp_port", host: "127.0.0.1", port });
    expect(tcpRes.ok).toBe(true);
    expect(tcpRes.output).toContain("OPEN");

    const html = `<html><head><title>Invoker Page</title><script>evil()</script></head><body><a href="/docs">Docs</a><p>Hello &amp; welcome</p></body></html>`;
    const parsed = parseHtmlSummary(html, "https://example.com/start");
    expect(parsed.title).toBe("Invoker Page");
    expect(parsed.links[0]).toBe("Docs -> https://example.com/docs");
    expect(parsed.text).toContain("Hello & welcome");
    expect(parsed.text).not.toContain("evil()");
  });

  it("calls github_api cleanly with repo validation and base64 file decoding", async () => {
    const httpPool = new HttpPool();
    const bad = await callGitHubApi(httpPool, "", { action: "repo_info", repo: "../../bad" });
    expect(bad.ok).toBe(false);

    let receivedAuth = "";
    const srv = http.createServer((req, res) => {
      receivedAuth = String(req.headers.authorization ?? "");
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/repos/acme/demo") {
        res.end(JSON.stringify({ full_name: "acme/demo", stargazers_count: 99, default_branch: "main" }));
        return;
      }
      if (req.url === "/repos/acme/demo/contents/README.md") {
        res.end(
          JSON.stringify({
            path: "README.md",
            encoding: "base64",
            content: Buffer.from("# Demo Repo\nHello").toString("base64"),
          }),
        );
        return;
      }
      if (req.url === "/repos/acme/demo/issues" && req.method === "POST") {
        res.end(JSON.stringify({ number: 42, html_url: "https://github.com/acme/demo/issues/42" }));
        return;
      }
      res.statusCode = 404;
      res.end("{}");
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
    openServers.push(srv);
    const base = `http://127.0.0.1:${(srv.address() as net.AddressInfo).port}`;

    const info = await callGitHubApi(httpPool, "ghp_test123", { action: "repo_info", repo: "acme/demo" }, base);
    expect(info.ok).toBe(true);
    expect(info.output).toContain("Stars: 99");
    expect(receivedAuth).toBe("Bearer ghp_test123");

    const file = await callGitHubApi(httpPool, "ghp_test123", { action: "read_file", repo: "acme/demo", path: "README.md" }, base);
    expect(file.ok).toBe(true);
    expect(file.output).toContain("# Demo Repo");

    const issue = await callGitHubApi(httpPool, "ghp_test123", { action: "create_issue", repo: "acme/demo", title: "Bug" }, base);
    expect(issue.ok).toBe(true);
    expect(issue.output).toContain("#42");
  });

  it("registers all 10 Phase 4 multitool AgentTools cleanly in ToolRegistry with proper risk levels", () => {
    const dir = makeTempDir("kx3-p4-tools-");
    const vault = createSecretVault(undefined, dir);
    const settings = new SettingsStore(path.join(dir, "settings.json"), vault);
    const httpPool = new HttpPool();
    const linuxEnv = new LinuxEnvManager({ userDataDir: dir, http: httpPool });
    const localModels = new LocalModelStore({
      defaultModelsDir: path.join(dir, "models"),
      http: httpPool,
      settings,
    });
    const localEngine = new LocalLlamaEngine({ userDataDir: dir, http: httpPool, store: localModels });
    const pty = new PtyManager(() => undefined, () => undefined, undefined, dir, dir);
    const telegram = new TelegramBridgeManager({
      settings,
      http: httpPool,
      completions: {} as CompletionClient,
    });

    const tools = createMultitoolTools({
      userDataDir: dir,
      settings,
      http: httpPool,
      pty,
      linuxEnv,
      localEngine,
      localModels,
      telegram,
      browserBridge: new BrowserBridgeState(),
      getVpnStatus: () => null,
    });

    const registry = new ToolRegistry(tools, new McpManager(), path.join(dir, "overflow"));
    const specs = registry.listAvailableSpecs(settings.get(), {}, "build").map((s) => s.name);
    for (const expected of [
      "pkg_install",
      "bg_shell",
      "env_status",
      "github_api",
      "net_diag",
      "workspace_checkpoint",
      "system_logs",
      "git_tool",
      "render_artifact",
      "web_browser",
    ]) {
      expect(specs).toContain(expected);
    }

    expect(classifyToolRisk("pkg_install")).toBe("sensitive");
    expect(classifyToolRisk("bg_shell")).toBe("sensitive");
    expect(classifyToolRisk("workspace_checkpoint")).toBe("sensitive");
    expect(classifyToolRisk("git_tool")).toBe("sensitive");
    expect(classifyToolRisk("net_diag")).toBe("low");
    pty.killAll();
  });
});

describe("Phase 4 — Aether Obsidian Glass, Upgrade Defaults & RU/UK/EN i18n", () => {
  it("applies True AMOLED pure-black override on dark theme while preserving accents", () => {
    const normal = resolvePalette("T3_OBSIDIAN", true, false);
    const amoled = resolvePalette("T3_OBSIDIAN", true, true);
    expect(amoled.bg).toBe("#000000");
    expect(amoled.canvas).toBe("#000000");
    expect(amoled.primary).toBe(normal.primary);

    // Light theme ignores trueAmoledOverride
    const light = resolvePalette("T3_OBSIDIAN", false, true);
    expect(light.bg).not.toBe("#000000");
  });

  it("provides safe upgrade defaults for legacy v7 settings.json files", () => {
    const dir = makeTempDir("kx3-p4-upgrade-");
    const settingsPath = path.join(dir, "settings.json");
    // Simulate a legacy v7 settings.json lacking telegram, multitool, glassMode, progressBarStyle, trueAmoledOverride
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({
        ui: { themePreset: "INVOKER_OBSIDIAN", darkTheme: true, locale: "ru" },
      }),
    );
    const vault = createSecretVault(undefined, dir);
    const loaded = new SettingsStore(settingsPath, vault).get();
    expect(loaded.ui.trueAmoledOverride).toBe(false);
    expect(loaded.ui.glassMode).toBe("LIQUID");
    expect(loaded.ui.progressBarStyle).toBe("WAVY");
    expect(loaded.telegram?.enabled).toBe(false);
    expect(loaded.telegram?.botToken).toBe("");
    expect(loaded.multitool?.githubToken).toBe("");
  });

  it("keeps RU, UK, and EN i18n dictionaries 100% key-synchronized for all v10 strings", () => {
    const enKeys = Object.keys(DICT.en).sort();
    const ruKeys = Object.keys(DICT.ru).sort();
    const ukKeys = Object.keys(DICT.uk).sort();
    expect(ruKeys).toEqual(enKeys);
    expect(ukKeys).toEqual(enKeys);
    for (const k of enKeys as Array<keyof typeof DICT.en>) {
      expect(DICT.ru[k].trim().length).toBeGreaterThan(0);
      expect(DICT.uk[k].trim().length).toBeGreaterThan(0);
      expect(DICT.en[k].trim().length).toBeGreaterThan(0);
    }
  });
});
