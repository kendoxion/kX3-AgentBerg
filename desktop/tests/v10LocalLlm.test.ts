import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SettingsStore } from "../electron/db/settingsStore";
import { CompletionClient } from "../electron/llm/completionClient";
import { HttpPool } from "../electron/llm/httpPool";
import { ModelCatalogService } from "../electron/llm/modelCatalog";
import {
  computeEstimatedRamMb,
  inferQuantFromFileName,
  inspectGgufBuffer,
  inspectGgufFile,
  isValidGgufMagic,
} from "../electron/local/ggufHeaderReader";
import {
  CURATED_DESKTOP_GGUF_MODELS,
  normalizeRepoInput,
  parseSearchResponse,
  parseTreeResponse,
} from "../electron/local/huggingFaceClient";
import {
  type GitHubReleaseAsset,
  LocalLlamaEngine,
  ThinkTagStreamSplitter,
  buildLlamaServerArgs,
  selectLlamaReleaseAssets,
} from "../electron/local/localLlamaEngine";
import { LocalModelStore } from "../electron/local/localModelStore";
import { createSecretVault } from "../electron/security/secretVault";
import {
  LOCAL_PROVIDER_ID,
  createDefaultLocalEngineSettings,
  createLocalProviderProfile,
} from "../shared/types/settings";
import { t } from "../src/i18n/dict";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error on Windows handles
    }
  }
});

/**
 * Helper to synthesize a spec-compliant GGUF v2/v3 binary header for unit tests.
 */
function buildSyntheticGguf(opts: {
  version?: number;
  tensorCount?: bigint;
  kvs?: Array<
    | { key: string; type: "string"; value: string }
    | { key: string; type: "uint32"; value: number }
    | { key: string; type: "uint64"; value: bigint }
    | { key: string; type: "uint32_array"; values: number[] }
  >;
  padBytes?: number;
}): Buffer {
  const parts: Buffer[] = [];
  const pushStr = (s: string) => {
    const b = Buffer.from(s, "utf8");
    const len = Buffer.alloc(8);
    len.writeBigUInt64LE(BigInt(b.length), 0);
    parts.push(len, b);
  };
  const pushU32 = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n, 0);
    parts.push(b);
  };
  const pushU64 = (n: bigint) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(n, 0);
    parts.push(b);
  };

  parts.push(Buffer.from("GGUF", "ascii"));
  pushU32(opts.version ?? 3);
  pushU64(opts.tensorCount ?? 42n);
  const kvs = opts.kvs ?? [];
  pushU64(BigInt(kvs.length));

  for (const kv of kvs) {
    pushStr(kv.key);
    if (kv.type === "string") {
      pushU32(8);
      pushStr(kv.value);
    } else if (kv.type === "uint32") {
      pushU32(4);
      pushU32(kv.value);
    } else if (kv.type === "uint64") {
      pushU32(10);
      pushU64(kv.value);
    } else if (kv.type === "uint32_array") {
      pushU32(9); // ARRAY
      pushU32(4); // UINT32 elem
      pushU64(BigInt(kv.values.length));
      for (const v of kv.values) pushU32(v);
    }
  }

  if (opts.padBytes && opts.padBytes > 0) {
    parts.push(Buffer.alloc(opts.padBytes, 0xab));
  }
  return Buffer.concat(parts);
}

describe("Phase 1 — GGUF binary header reader", () => {
  it("parses GGUF v3 header metadata, skipping arrays and mapping quantization file_type", () => {
    const buf = buildSyntheticGguf({
      version: 3,
      tensorCount: 339n,
      kvs: [
        { key: "general.architecture", type: "string", value: "qwen2" },
        { key: "general.name", type: "string", value: "Qwen 2.5 Coder 7B Instruct" },
        { key: "tokenizer.scores", type: "uint32_array", values: [1, 2, 3, 4, 5] },
        { key: "general.file_type", type: "uint32", value: 15 }, // Q4_K_M
        { key: "qwen2.context_length", type: "uint32", value: 32768 },
      ],
      padBytes: 64,
    });

    expect(isValidGgufMagic(buf)).toBe(true);
    const meta = inspectGgufBuffer(buf, "qwen2.5-coder-7b.gguf", 4_683 * 1024 * 1024);
    expect(meta).not.toBeNull();
    expect(meta!.version).toBe(3);
    expect(meta!.tensorCount).toBe(339);
    expect(meta!.architecture).toBe("qwen2");
    expect(meta!.name).toBe("Qwen 2.5 Coder 7B Instruct");
    expect(meta!.quantization).toBe("Q4_K_M");
    expect(meta!.contextLength).toBe(32768);
    expect(meta!.estimatedRamMb).toBe(computeEstimatedRamMb(4_683 * 1024 * 1024, 32768));
  });

  it("reads GGUF v2 files from disk and falls back to filename quantization & architecture", () => {
    const dir = makeTempDir("kx3-gguf-");
    const file = path.join(dir, "DeepSeek-V2-Lite-Chat-IQ4_XS.gguf");
    const buf = buildSyntheticGguf({
      version: 2,
      kvs: [{ key: "deepseek.context_length", type: "uint64", value: 16384n }],
    });
    fs.writeFileSync(file, buf);

    const meta = inspectGgufFile(file);
    expect(meta).not.toBeNull();
    expect(meta!.version).toBe(2);
    expect(meta!.architecture).toBe("deepseek");
    expect(meta!.quantization).toBe("IQ4_XS");
    expect(meta!.contextLength).toBe(16384);
    expect(inferQuantFromFileName("model-Q8_0.gguf")).toBe("Q8_0");
  });

  it("rejects non-GGUF files, unsupported versions, and tiny buffers", () => {
    expect(isValidGgufMagic(Buffer.from("NOTG"))).toBe(false);
    expect(inspectGgufBuffer(Buffer.from("hello world this is definitely not gguf binary data"))).toBeNull();
    expect(inspectGgufBuffer(buildSyntheticGguf({ version: 1 }))).toBeNull();
    expect(inspectGgufBuffer(Buffer.from("GGUF"))).toBeNull();
  });
});

describe("Phase 1 — Hugging Face GGUF client parsers & curated catalog", () => {
  it("normalizes direct repo IDs and Hugging Face URLs", () => {
    expect(normalizeRepoInput("bartowski/Qwen2.5-7B-Instruct-GGUF")).toBe("bartowski/Qwen2.5-7B-Instruct-GGUF");
    expect(normalizeRepoInput("https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/tree/main")).toBe(
      "Qwen/Qwen2.5-Coder-7B-Instruct-GGUF",
    );
    expect(normalizeRepoInput("qwen coder 7b")).toBeNull();
  });

  it("parses search results including gated flags", () => {
    const repos = parseSearchResponse(
      JSON.stringify([
        { id: "bartowski/Qwen2.5-7B-Instruct-GGUF", downloads: 120000, likes: 450, tags: ["gguf"], gated: false },
        { id: "meta-llama/Llama-3.2-3B-GGUF", downloads: 90000, likes: 300, tags: ["gguf"], gated: "manual" },
        { id: "invalid-no-slash", downloads: 10 },
      ]),
    );
    expect(repos).toHaveLength(2);
    expect(repos[0].author).toBe("bartowski");
    expect(repos[0].gated).toBe(false);
    expect(repos[1].gated).toBe(true);
  });

  it("ranks Q4_K_M/Q4_K_S/IQ4_XS first, skips mmproj, and flags split shards last", () => {
    const files = parseTreeResponse(
      "bartowski/Test-GGUF",
      JSON.stringify([
        { type: "file", path: "README.md", size: 2048 },
        { type: "file", path: "mmproj-model-f16.gguf", size: 500_000_000 },
        { type: "file", path: "Test-Q8_0.gguf", lfs: { size: 7_500_000_000 }, size: 128 },
        { type: "file", path: "Test-IQ4_XS.gguf", lfs: { size: 3_800_000_000 }, size: 128 },
        { type: "file", path: "Test-Q4_K_M-00001-of-00002.gguf", lfs: { size: 2_100_000_000 }, size: 128 },
        { type: "file", path: "Test-Q4_K_M.gguf", lfs: { size: 4_200_000_000 }, size: 128 },
        { type: "file", path: "Test-Q4_K_S.gguf", lfs: { size: 4_000_000_000 }, size: 128 },
      ]),
    );

    expect(files.map((f) => f.fileName)).toEqual([
      "Test-Q4_K_M.gguf",
      "Test-Q4_K_S.gguf",
      "Test-IQ4_XS.gguf",
      "Test-Q8_0.gguf",
      "Test-Q4_K_M-00001-of-00002.gguf",
    ]);
    expect(files[0].sizeBytes).toBe(4_200_000_000);
    expect(files[0].isSplitShard).toBe(false);
    expect(files[4].isSplitShard).toBe(true);
    expect(files[0].downloadUrl).toBe("https://huggingface.co/bartowski/Test-GGUF/resolve/main/Test-Q4_K_M.gguf?download=true");
  });

  it("includes 6 curated PC starter GGUF models", () => {
    expect(CURATED_DESKTOP_GGUF_MODELS).toHaveLength(6);
    const names = CURATED_DESKTOP_GGUF_MODELS.map((m) => m.displayName).join(" | ");
    expect(names).toContain("Qwen 2.5 1.5B");
    expect(names).toContain("Qwen 2.5 7B");
    expect(names).toContain("Qwen 2.5 Coder 7B");
    expect(names).toContain("DeepSeek-R1");
    expect(names).toContain("Llama 3.2 3B");
    expect(names).toContain("Gemma 3 4B");
  });
});

describe("Phase 1 — LocalModelStore, resumable Range download & SettingsStore encryption", () => {
  it("hydrates safe localLlm defaults from v7 settings and encrypts hfToken at rest", () => {
    const dir = makeTempDir("kx3-settings-");
    const settingsPath = path.join(dir, "settings.json");
    // Simulate legacy v7 settings.json without localLlm field
    fs.writeFileSync(settingsPath, JSON.stringify({ ui: { locale: "ru" } }), "utf8");

    const vault = createSecretVault(null, "test-local-llm-seed");
    const store = new SettingsStore(settingsPath, vault);
    const loaded = store.get();
    expect(loaded.localLlm?.gpuBackend).toBe("auto");
    expect(loaded.localLlm?.contextSize).toBe(8192);
    expect(loaded.localLlm?.hfToken).toBe("");

    store.update((s) => ({
      ...s,
      localLlm: { ...createDefaultLocalEngineSettings(), ...(s.localLlm ?? {}), hfToken: "hf_super_secret_token_123" },
    }));

    const diskRaw = fs.readFileSync(settingsPath, "utf8");
    expect(diskRaw).not.toContain("hf_super_secret_token_123");

    const reloaded = new SettingsStore(settingsPath, vault).get();
    expect(reloaded.localLlm?.hfToken).toBe("hf_super_secret_token_123");
  });

  it("imports valid GGUF, rejects invalid files, auto-registers kx3-local-gguf, and resumes HTTP Range downloads", async () => {
    const dir = makeTempDir("kx3-local-store-");
    const modelsDir = path.join(dir, "models");
    const settingsPath = path.join(dir, "settings.json");
    const vault = createSecretVault(null, "store-test");
    const settings = new SettingsStore(settingsPath, vault);
    const httpPool = new HttpPool();

    const store = new LocalModelStore({ defaultModelsDir: modelsDir, http: httpPool, settings });

    // 1. Reject invalid file
    const badPath = path.join(dir, "fake.gguf");
    fs.writeFileSync(badPath, "definitely not a gguf file", "utf8");
    expect(() => store.importFromFilePath(badPath)).toThrow(/valid GGUF/i);

    // 2. Import valid GGUF file (external reference)
    const extPath = path.join(dir, "Qwen2.5-Coder-7B-Q4_K_M.gguf");
    const validBuf = buildSyntheticGguf({
      version: 3,
      kvs: [
        { key: "general.architecture", type: "string", value: "qwen2" },
        { key: "general.name", type: "string", value: "Qwen2.5 Coder 7B" },
        { key: "general.file_type", type: "uint32", value: 15 },
        { key: "qwen2.context_length", type: "uint32", value: 32768 },
      ],
      padBytes: 1024,
    });
    fs.writeFileSync(extPath, validBuf);

    const imported = store.importFromFilePath(extPath, false);
    expect(imported.id).toBe("local/Qwen2.5-Coder-7B-Q4_K_M");
    expect(imported.quantization).toBe("Q4_K_M");
    expect(imported.isExternalReference).toBe(true);
    expect(settings.get().providers.some((p) => p.id === LOCAL_PROVIDER_ID && p.format === "LOCAL_GGUF")).toBe(true);

    // Deleting an external reference removes it from registry without deleting the user's external file
    store.deleteModel(imported.id);
    expect(store.listModels()).toHaveLength(0);
    expect(fs.existsSync(extPath)).toBe(true);

    // 3. Resumable HTTP Range (206 Partial Content) download test
    const fullPayload = buildSyntheticGguf({
      version: 3,
      kvs: [
        { key: "general.architecture", type: "string", value: "llama" },
        { key: "general.name", type: "string", value: "Llama 3.2 3B Test" },
        { key: "general.file_type", type: "uint32", value: 15 },
      ],
      padBytes: 4096,
    });
    const halfOffset = Math.floor(fullPayload.length / 2);
    const partPath = path.join(modelsDir, "Llama-3.2-3B-Q4_K_M.gguf.part");
    fs.writeFileSync(partPath, fullPayload.subarray(0, halfOffset));

    let receivedRangeHeader = "";
    const server = http.createServer((req, res) => {
      receivedRangeHeader = String(req.headers.range ?? "");
      const m = /^bytes=(\d+)-$/.exec(receivedRangeHeader);
      if (m) {
        const start = Number(m[1]);
        const slice = fullPayload.subarray(start);
        res.writeHead(206, {
          "Content-Type": "application/octet-stream",
          "Content-Length": String(slice.length),
          "Content-Range": `bytes ${start}-${fullPayload.length - 1}/${fullPayload.length}`,
        });
        res.end(slice);
      } else {
        res.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Length": String(fullPayload.length),
        });
        res.end(fullPayload);
      }
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const { promise } = store.startDownload({
        repoId: "bartowski/Llama-3.2-3B-Instruct-GGUF",
        fileName: "Llama-3.2-3B-Q4_K_M.gguf",
        displayName: "Llama 3.2 3B Test",
        downloadUrl: `http://127.0.0.1:${port}/model.gguf`,
        expectedSizeBytes: fullPayload.length,
      });
      const result = await promise;
      expect(receivedRangeHeader).toBe(`bytes=${halfOffset}-`);
      expect(result).not.toBeNull();
      expect(result!.sizeBytes).toBe(fullPayload.length);
      expect(result!.quantization).toBe("Q4_K_M");
      expect(fs.existsSync(partPath)).toBe(false);

      // ModelCatalogService returns installed local models without making network requests
      const catalog = new ModelCatalogService(httpPool, undefined, store);
      const listed = await catalog.listModels(createLocalProviderProfile());
      expect(listed).toHaveLength(1);
      expect(listed[0].id).toBe("local/Llama-3.2-3B-Q4_K_M");
      expect(listed[0].policy).toBe("local");
    } finally {
      server.close();
    }
  });
});

describe("Phase 1 — LocalLlamaEngine helpers, <think> splitter, CompletionClient routing & i18n", () => {
  it("selects official ggml-org/llama.cpp Windows x64 assets for Vulkan, CUDA (+cudart), and CPU", () => {
    const assets: GitHubReleaseAsset[] = [
      { name: "llama-b5200-bin-win-vulkan-x64.zip", browser_download_url: "https://example.com/vulkan.zip" },
      { name: "llama-b5200-bin-win-cuda-12.4-x64.zip", browser_download_url: "https://example.com/cuda.zip" },
      { name: "cudart-llama-bin-win-cuda-12.4-x64.zip", browser_download_url: "https://example.com/cudart.zip" },
      { name: "llama-b5200-bin-win-cpu-x64.zip", browser_download_url: "https://example.com/cpu.zip" },
    ];

    const cuda = selectLlamaReleaseAssets(assets, "cuda");
    expect(cuda?.backend).toBe("cuda");
    expect(cuda?.assets.map((a) => a.name)).toEqual([
      "llama-b5200-bin-win-cuda-12.4-x64.zip",
      "cudart-llama-bin-win-cuda-12.4-x64.zip",
    ]);

    const vulkan = selectLlamaReleaseAssets(assets, "vulkan");
    expect(vulkan?.backend).toBe("vulkan");
    expect(vulkan?.assets).toHaveLength(1);

    const cpu = selectLlamaReleaseAssets(assets, "cpu");
    expect(cpu?.backend).toBe("cpu");
    expect(cpu?.assets[0].name).toContain("cpu-x64.zip");
  });

  it("builds llama-server CLI arguments accurately for GPU vs CPU modes", () => {
    const cfg = { ...createDefaultLocalEngineSettings(), contextSize: 16384, gpuLayers: -1, threads: 8 };
    const gpuArgs = buildLlamaServerArgs("C:\\models\\qwen.gguf", "local/qwen", 51234, cfg, "cuda");
    expect(gpuArgs).toContain("--ctx-size");
    expect(gpuArgs).toContain("16384");
    expect(gpuArgs).toContain("--n-gpu-layers");
    expect(gpuArgs).toContain("99");
    expect(gpuArgs).toContain("--threads");
    expect(gpuArgs).toContain("8");
    expect(gpuArgs).toContain("--jinja");

    const cpuArgs = buildLlamaServerArgs("C:\\models\\qwen.gguf", "local/qwen", 51234, cfg, "cpu");
    expect(cpuArgs[cpuArgs.indexOf("--n-gpu-layers") + 1]).toBe("0");
  });

  it("splits <think>...</think> reasoning tokens across arbitrary chunk boundaries", () => {
    const splitter = new ThinkTagStreamSplitter(true);
    const chunks = ["Hello ", "<thi", "nk>step 1 ", "step 2</th", "ink>Final answer!"];
    const events = [...chunks.flatMap((c) => splitter.push(c)), ...splitter.flush()];

    const reasoning = events.filter((e) => e.type === "reasoning").map((e) => e.text).join("");
    const content = events.filter((e) => e.type === "content").map((e) => e.text).join("");
    expect(reasoning).toBe("step 1 step 2");
    expect(content).toBe("Hello Final answer!");
  });

  it("routes LOCAL_GGUF CompletionClient streams directly into LocalLlamaEngine", async () => {
    const fakeEngine = {
      async *stream() {
        yield { type: "reasoning" as const, text: "thinking locally" };
        yield { type: "content" as const, text: "offline reply" };
        yield { type: "finished" as const, reason: "stop" };
      },
    } as unknown as LocalLlamaEngine;

    const client = new CompletionClient(new HttpPool(), undefined, fakeEngine);
    const received = [];
    for await (const ev of client.stream(createLocalProviderProfile(), {
      model: "local/qwen",
      turns: [{ role: "user", content: "hi" }],
      tools: [],
    })) {
      received.push(ev);
    }

    expect(received).toEqual([
      { type: "reasoning", text: "thinking locally" },
      { type: "content", text: "offline reply" },
      { type: "finished", reason: "stop" },
    ]);
  });

  it("provides full RU, UK, and EN translations for Local AI keys", () => {
    for (const locale of ["ru", "uk", "en"] as const) {
      expect(t(locale, "localAi").length).toBeGreaterThan(2);
      expect(t(locale, "localAiTitle").length).toBeGreaterThan(5);
      expect(t(locale, "localInstallRuntimeBtn").length).toBeGreaterThan(5);
      expect(t(locale, "localTabInstalled").length).toBeGreaterThan(3);
      expect(t(locale, "localTabHub").length).toBeGreaterThan(3);
      expect(t(locale, "localTabRuntime").length).toBeGreaterThan(3);
    }
  });
});
