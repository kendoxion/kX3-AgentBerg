import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openKx3Database } from "../electron/db/database";
import { ChatStore } from "../electron/db/chatStore";
import { NativeCoreBridge } from "../electron/harness/nativeCoreBridge";
import { createSecretVaultAsync } from "../electron/security/secretVault";
import { t } from "../src/i18n/dict";

const tmpDirs: string[] = [];
function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-part6-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe("Part 6 — Rust NativeCoreBridge, Compression Packaging, Bundle Splitting & QA", () => {
  it("indexes files, computes line hashes, extracts symbol outlines, and searches via TS fallback cleanly", async () => {
    const dir = makeTmpDir();
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.mkdirSync(path.join(dir, "node_modules", "ignored-pkg"), { recursive: true });
    const sampleFile = path.join(dir, "src", "engine.ts");
    fs.writeFileSync(
      sampleFile,
      [
        "export interface EngineConfig { port: number }",
        "export class CoreRunner {",
        "  run() { return 42; }",
        "}",
        "export async function bootEngine(cfg: EngineConfig) {",
        "  return cfg.port;",
        "}",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(path.join(dir, "node_modules", "ignored-pkg", "index.js"), "console.log('skip')", "utf8");

    const bridge = new NativeCoreBridge(null);
    expect(bridge.isNativeAvailable()).toBe(false);

    const indexed = await bridge.indexWorkspace(dir);
    expect(indexed.engine).toBe("ts-fallback");
    expect(indexed.files.map((f) => f.rel_path)).toEqual(["src/engine.ts"]);

    const hashed = await bridge.hashFileLines(sampleFile);
    expect(hashed.lines).toHaveLength(7);
    expect(hashed.lines[0].hash).toMatch(/^[0-9a-f]{4}$/);

    const outline = await bridge.extractOutline(sampleFile);
    expect(outline.symbols.map((s) => `${s.kind}:${s.name}`)).toEqual([
      "class:EngineConfig",
      "class:CoreRunner",
      "function:bootEngine",
    ]);

    const search = await bridge.searchWorkspace(dir, "bootEngine");
    expect(search.hits).toHaveLength(1);
    expect(search.hits[0].line).toBe(5);
  });

  it("ships lean Rust crate manifest and maximum-compression electron-builder + split vite config", () => {
    const root = path.resolve(__dirname, "..");

    const cargoToml = fs.readFileSync(path.join(root, "crates", "kx3-core", "Cargo.toml"), "utf8");
    expect(cargoToml).toContain('opt-level = "z"');
    expect(cargoToml).toContain("lto = true");
    expect(cargoToml).toContain("strip = true");
    expect(cargoToml).toContain('panic = "abort"');

    const builderYml = fs.readFileSync(path.join(root, "electron-builder.yml"), "utf8");
    expect(builderYml).toContain("compression: maximum");
    expect(builderYml).toContain("asar: true");
    expect(builderYml).toContain("electronLanguages:");
    expect(builderYml).toContain("!**/*.map");
    expect(builderYml).toContain("kx3-core");

    const viteCfg = fs.readFileSync(path.join(root, "vite.config.ts"), "utf8");
    for (const chunk of ["chunk-three", "chunk-monaco", "chunk-xterm", "chunk-echarts", "chunk-mermaid", "chunk-shiki"]) {
      expect(viteCfg).toContain(chunk);
    }
  });

  it("verifies SQLite v4 schema migration integrity and trilingual v4 dictionary keys", () => {
    const dir = makeTmpDir();
    const db = openKx3Database(path.join(dir, "smoke.db"));
    try {
      const tables = db.db
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map((r) => String((r as { name: string }).name));
      for (const reqTable of ["chats", "messages", "memories", "file_revisions", "subagent_runs", "model_quirks", "trajectories"]) {
        expect(tables).toContain(reqTable);
      }
      const chats = new ChatStore(db.db);
      const created = chats.createChat({ title: "Smoke Test", harnessMode: "ultra_codex" });
      expect(created.harnessMode).toBe("ultra_codex");
    } finally {
      db.close();
    }

    expect(t("ru", "servers")).toBe("Серверы (SSH)");
    expect(t("en", "mediaStudio")).toBe("Media Studio");
    expect(t("uk", "ultraCodex")).toBe("Ультра Кодекс");
  });

  it("initializes Electron 45 async DPAPI vault with zero deprecated sync safeStorage calls", async () => {
    const dir = makeTmpDir();
    const settingsFile = path.join(dir, "settings.json");
    const legacyEnc = "dpapi:" + Buffer.from("legacy-secret-key", "utf8").toString("base64");
    fs.writeFileSync(settingsFile, JSON.stringify({ apiKey: legacyEnc }), "utf8");

    const mockAsyncStorage = {
      isEncryptionAvailable: () => {
        throw new Error("deprecated sync API should not be called");
      },
      encryptString: () => {
        throw new Error("deprecated sync API should not be called");
      },
      decryptString: () => {
        throw new Error("deprecated sync API should not be called");
      },
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (s: string) => Buffer.from(s, "utf8"),
      decryptStringAsync: async (b: Buffer) => ({ result: b.toString("utf8"), shouldReencrypt: false }),
    };

    const vault = await createSecretVaultAsync(mockAsyncStorage, dir, settingsFile);
    expect(vault.backend).toBe("dpapi");
    expect(vault.decrypt(legacyEnc)).toBe("legacy-secret-key");

    const freshEnc = vault.encrypt("new-v4-secret");
    expect(freshEnc.startsWith("dpapi-aes:")).toBe(true);
    expect(vault.decrypt(freshEnc)).toBe("new-v4-secret");

    // Re-open from persisted vault.dpapi.key
    const vault2 = await createSecretVaultAsync(mockAsyncStorage, dir, settingsFile);
    expect(vault2.decrypt(freshEnc)).toBe("new-v4-secret");
  });
});
