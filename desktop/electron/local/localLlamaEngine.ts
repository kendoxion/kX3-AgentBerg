import { type ChildProcess, execFile, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";
import type { CompletionEvent } from "../../shared/types/harness";
import type {
  LocalEngineSettings,
  LocalGpuBackend,
  LocalRuntimeInstallProgress,
  LocalRuntimeStatus,
} from "../../shared/types/settings";
import { type HttpPool, TIMEOUT_STREAM_MS } from "../llm/httpPool";
import { type WireRequestOptions, extractHttpErrorMessage, readSseCompletionStream } from "../llm/sseClient";
import { buildOpenAiChatBody, createOpenAiStreamParser } from "../llm/wireOpenAi";
import { buildXmlToolBridgePrompt, extractEmulatedToolCalls } from "../llm/xmlToolBridge";
import type { LocalModelStore } from "./localModelStore";

const LLAMA_RELEASE_API = "https://api.github.com/repos/ggml-org/llama.cpp/releases/latest";
const RUNTIME_META_FILE = "runtime.json";

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
}

export interface SelectedLlamaAssets {
  backend: LocalGpuBackend;
  assets: GitHubReleaseAsset[];
}

interface RuntimeMetadata {
  version: string;
  backend: LocalGpuBackend;
  binaryPath: string;
  installedAtMs: number;
}

interface HardwareProbeCache {
  probedAt: number;
  cpuCores: number;
  cpuModel: string;
  gpuName: string;
  gpuVramMb: number;
  cudaAvailable: boolean;
  vulkanAvailable: boolean;
  recommendedBackend: LocalGpuBackend;
}

function execFileAsync(file: string, args: string[], timeoutMs = 3000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 512 * 1024 }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout ?? ""));
    });
  });
}

/**
 * Selects the official Windows x64 `ggml-org/llama.cpp` release zip asset(s) for the chosen backend.
 * For CUDA, includes both the llama binary archive and the matching `cudart` DLL archive when present.
 */
export function selectLlamaReleaseAssets(
  assets: GitHubReleaseAsset[],
  preferredBackend: LocalGpuBackend,
): SelectedLlamaAssets | null {
  const zips = assets.filter((a) => /\.zip$/i.test(a.name) && /win/i.test(a.name) && /x64/i.test(a.name));

  const findVulkan = (): SelectedLlamaAssets | null => {
    const main = zips.find((a) => /^llama-.*-bin-win-vulkan-x64\.zip$/i.test(a.name));
    return main ? { backend: "vulkan", assets: [main] } : null;
  };

  const findCuda = (): SelectedLlamaAssets | null => {
    const cudaMains = zips
      .filter((a) => /^llama-.*-bin-win-cuda-[\d.]+-x64\.zip$/i.test(a.name))
      .sort((a, b) => b.name.localeCompare(a.name));
    if (cudaMains.length === 0) return null;
    const main = cudaMains[0];
    const verMatch = /cuda-([\d.]+)-x64/i.exec(main.name);
    const ver = verMatch?.[1];
    const cudart = ver
      ? zips.find((a) => a.name.toLowerCase().includes(`cudart-llama-bin-win-cuda-${ver.toLowerCase()}-x64.zip`))
      : zips.find((a) => /^cudart-llama-bin-win-cuda-.*-x64\.zip$/i.test(a.name));
    return { backend: "cuda", assets: cudart ? [main, cudart] : [main] };
  };

  const findCpu = (): SelectedLlamaAssets | null => {
    const main =
      zips.find((a) => /^llama-.*-bin-win-cpu-x64\.zip$/i.test(a.name)) ??
      zips.find((a) => /^llama-.*-bin-win-avx2-x64\.zip$/i.test(a.name)) ??
      zips.find((a) => /^llama-.*-bin-win-(?:openblas|noavx)-x64\.zip$/i.test(a.name));
    return main ? { backend: "cpu", assets: [main] } : null;
  };

  if (preferredBackend === "cuda") return findCuda() ?? findVulkan() ?? findCpu();
  if (preferredBackend === "vulkan") return findVulkan() ?? findCpu();
  if (preferredBackend === "cpu") return findCpu();
  // auto
  return findVulkan() ?? findCuda() ?? findCpu();
}

export function buildLlamaServerArgs(
  modelPath: string,
  modelId: string,
  port: number,
  settings: LocalEngineSettings,
  effectiveBackend: LocalGpuBackend,
): string[] {
  const ctxSize = Math.max(1024, Math.min(131_072, Math.round(settings.contextSize || 8192)));
  const ngl =
    effectiveBackend === "cpu" || settings.gpuLayers === 0
      ? 0
      : settings.gpuLayers < 0
        ? 99
        : Math.min(999, Math.round(settings.gpuLayers));

  const args = [
    "--model", modelPath,
    "--host", "127.0.0.1",
    "--port", String(port),
    "--ctx-size", String(ctxSize),
    "--n-gpu-layers", String(ngl),
    "--jinja",
    "--alias", modelId,
  ];

  if (settings.threads > 0) {
    args.push("--threads", String(Math.max(1, Math.min(128, Math.round(settings.threads)))));
  }
  return args;
}

/**
 * Stateful streaming splitter that extracts inline `<think>...</think>` reasoning blocks
 * from models that emit reasoning inside `delta.content` across arbitrary chunk boundaries.
 */
export class ThinkTagStreamSplitter {
  private inThink = false;
  private carry = "";
  private readonly openTag = "<think>";
  private readonly closeTag = "</think>";

  constructor(private readonly enabled = true) {}

  push(chunk: string): Array<{ type: "reasoning" | "content"; text: string }> {
    if (!chunk) return [];
    if (!this.enabled) return [{ type: "content", text: chunk }];

    let buf = this.carry + chunk;
    this.carry = "";
    const out: Array<{ type: "reasoning" | "content"; text: string }> = [];

    while (buf.length > 0) {
      const target = this.inThink ? this.closeTag : this.openTag;
      const idx = buf.indexOf(target);
      if (idx !== -1) {
        const before = buf.slice(0, idx);
        if (before) out.push({ type: this.inThink ? "reasoning" : "content", text: before });
        this.inThink = !this.inThink;
        buf = buf.slice(idx + target.length);
        continue;
      }

      // Check whether the tail could be a partial prefix of target tag
      let partialLen = 0;
      const maxCheck = Math.min(buf.length, target.length - 1);
      for (let len = maxCheck; len >= 1; len--) {
        if (target.startsWith(buf.slice(buf.length - len))) {
          partialLen = len;
          break;
        }
      }

      const emit = partialLen > 0 ? buf.slice(0, buf.length - partialLen) : buf;
      if (emit) out.push({ type: this.inThink ? "reasoning" : "content", text: emit });
      this.carry = partialLen > 0 ? buf.slice(buf.length - partialLen) : "";
      break;
    }

    return out;
  }

  flush(): Array<{ type: "reasoning" | "content"; text: string }> {
    if (!this.carry) return [];
    const text = this.carry;
    this.carry = "";
    return [{ type: this.inThink ? "reasoning" : "content", text }];
  }
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Could not allocate local ephemeral port")));
        return;
      }
      const { port } = addr;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

export interface LocalLlamaEngineOptions {
  userDataDir: string;
  http: HttpPool;
  store: LocalModelStore;
  onStatusChanged?: (status: LocalRuntimeStatus) => void;
  onInstallProgress?: (progress: LocalRuntimeInstallProgress) => void;
}

export class LocalLlamaEngine {
  private readonly runtimeDir: string;
  private hwCache: HardwareProbeCache | null = null;
  private child: ChildProcess | null = null;
  private serverPort: number | null = null;
  private loadedModelId: string | null = null;
  private loadedModelPath: string | null = null;
  private loadedConfigKey: string | null = null;
  private activeBackend = "";
  private busy = false;
  private stage = "";
  private lastError: string | null = null;
  private loadingPromise: Promise<void> | null = null;
  private stderrTail = "";

  constructor(private readonly opts: LocalLlamaEngineOptions) {
    this.runtimeDir = path.join(opts.userDataDir, "runtimes", "llama-cpp");
  }

  getRuntimeDir(): string {
    return this.runtimeDir;
  }

  resolveServerBinary(): { path: string | null; meta: RuntimeMetadata | null } {
    const exeName = process.platform === "win32" ? "llama-server.exe" : "llama-server";
    const metaPath = path.join(this.runtimeDir, RUNTIME_META_FILE);
    let meta: RuntimeMetadata | null = null;
    if (fs.existsSync(metaPath)) {
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as RuntimeMetadata;
      } catch {
        meta = null;
      }
    }

    const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? "";
    const candidates = [
      meta?.binaryPath,
      path.join(this.runtimeDir, exeName),
      resourcesPath ? path.join(resourcesPath, "resources", "bin", exeName) : "",
    ].filter((x): x is string => Boolean(x));

    for (const c of candidates) {
      if (fs.existsSync(c)) return { path: c, meta };
    }
    return { path: null, meta: null };
  }

  getStatusSnapshot(): LocalRuntimeStatus {
    const { path: binPath, meta } = this.resolveServerBinary();
    const cpus = os.cpus();
    const hw = this.hwCache;
    return {
      cpuCores: hw?.cpuCores ?? Math.max(2, cpus.length),
      cpuModel: hw?.cpuModel ?? (cpus[0]?.model?.trim() || "CPU"),
      totalRamMb: Math.round(os.totalmem() / (1024 * 1024)),
      freeRamMb: Math.round(os.freemem() / (1024 * 1024)),
      gpuName: hw?.gpuName ?? "",
      gpuVramMb: hw?.gpuVramMb ?? 0,
      cudaAvailable: hw?.cudaAvailable ?? false,
      vulkanAvailable: hw?.vulkanAvailable ?? false,
      recommendedBackend: hw?.recommendedBackend ?? "cpu",
      llamaServerInstalled: Boolean(binPath),
      llamaServerPath: binPath,
      llamaServerBackend: meta?.backend ?? null,
      llamaServerVersion: meta?.version ?? null,
      llamaServerRunning: Boolean(this.child && !this.child.killed && this.serverPort),
      serverPort: this.serverPort,
      loadedModelId: this.loadedModelId,
      loadedModelPath: this.loadedModelPath,
      activeBackend: this.activeBackend,
      busy: this.busy,
      stage: this.stage,
      lastError: this.lastError,
    };
  }

  async probeHardware(force = false): Promise<LocalRuntimeStatus> {
    if (!force && this.hwCache && Date.now() - this.hwCache.probedAt < 60_000) {
      const snap = this.getStatusSnapshot();
      this.emitStatus(snap);
      return snap;
    }

    const cpus = os.cpus();
    const cpuCores = Math.max(2, cpus.length);
    const cpuModel = cpus[0]?.model?.trim() || "CPU";
    let gpuName = "";
    let gpuVramMb = 0;
    let cudaAvailable = false;
    let vulkanAvailable = false;

    // 1. Probe NVIDIA GPU + VRAM via nvidia-smi
    try {
      const out = await execFileAsync(
        "nvidia-smi",
        ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
        2500,
      );
      const firstLine = out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find(Boolean);
      if (firstLine) {
        const parts = firstLine.split(",").map((p) => p.trim());
        gpuName = parts[0] || "NVIDIA GPU";
        gpuVramMb = Number.parseInt(parts[1] ?? "0", 10) || 0;
        cudaAvailable = true;
      }
    } catch {
      // nvidia-smi unavailable
    }

    // 2. Supplement via Windows WMI Win32_VideoController
    if (process.platform === "win32") {
      if (!gpuName) {
        try {
          const psOut = await execFileAsync(
            "powershell",
            [
              "-NoProfile",
              "-NonInteractive",
              "-Command",
              "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Json -Compress",
            ],
            3500,
          );
          if (psOut.trim()) {
            const parsed = JSON.parse(psOut) as
              | { Name?: string; AdapterRAM?: number }
              | Array<{ Name?: string; AdapterRAM?: number }>;
            const list = Array.isArray(parsed) ? parsed : [parsed];
            const best =
              list.find((g) => /nvidia|geforce|rtx|gtx|radeon|amd|arc/i.test(g.Name ?? "")) ??
              list.find((g) => g.Name && !/microsoft basic|virtual|remote/i.test(g.Name)) ??
              list[0];
            if (best?.Name) {
              gpuName = best.Name.trim();
              if (typeof best.AdapterRAM === "number" && best.AdapterRAM > 0) {
                gpuVramMb = Math.round(best.AdapterRAM / (1024 * 1024));
              }
            }
          }
        } catch {
          // ignore WMI fallback failure
        }
      }
      const sysRoot = process.env.SystemRoot || "C:\\Windows";
      const hasVulkanDll = fs.existsSync(path.join(sysRoot, "System32", "vulkan-1.dll"));
      const hasRealGpu = Boolean(gpuName && !/microsoft basic/i.test(gpuName));
      vulkanAvailable = hasVulkanDll && (hasRealGpu || cudaAvailable);
    }

    const recommendedBackend: LocalGpuBackend = cudaAvailable
      ? "cuda"
      : vulkanAvailable
        ? "vulkan"
        : "cpu";

    this.hwCache = {
      probedAt: Date.now(),
      cpuCores,
      cpuModel,
      gpuName,
      gpuVramMb,
      cudaAvailable,
      vulkanAvailable,
      recommendedBackend,
    };

    const snap = this.getStatusSnapshot();
    this.emitStatus(snap);
    return snap;
  }

  async installRuntime(requestedBackend?: LocalGpuBackend): Promise<LocalRuntimeStatus> {
    if (process.platform !== "win32") {
      throw new Error("Managed 1-click llama-server installer currently targets Windows x64.");
    }

    const hw = await this.probeHardware();
    const targetBackend: LocalGpuBackend =
      !requestedBackend || requestedBackend === "auto" ? hw.recommendedBackend : requestedBackend;

    this.emitInstall({
      status: "checking",
      backend: targetBackend,
      message: "Checking latest official ggml-org/llama.cpp Windows x64 release…",
    });

    const releaseRes = await this.opts.http.fetchWithTimeout(LLAMA_RELEASE_API, {
      method: "GET",
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "InvokerKX3-Desktop/10.0.0",
      },
      timeoutMs: 20_000,
    });
    if (!releaseRes.ok) {
      const msg = `GitHub Releases API failed (HTTP ${releaseRes.status})`;
      this.emitInstall({ status: "error", backend: targetBackend, error: msg });
      throw new Error(msg);
    }

    const releaseJson = (await releaseRes.json()) as {
      tag_name?: string;
      assets?: GitHubReleaseAsset[];
    };
    const releaseTag = releaseJson.tag_name ?? "latest";
    const selected = selectLlamaReleaseAssets(releaseJson.assets ?? [], targetBackend);
    if (!selected || selected.assets.length === 0) {
      const msg = `No Windows x64 binary found in llama.cpp ${releaseTag} for backend ${targetBackend}`;
      this.emitInstall({ status: "error", backend: targetBackend, error: msg });
      throw new Error(msg);
    }

    await this.unloadModel();
    fs.mkdirSync(this.runtimeDir, { recursive: true });

    try {
      for (let i = 0; i < selected.assets.length; i++) {
        const asset = selected.assets[i];
        const totalExpected = asset.size ?? 0;
        this.emitInstall({
          status: "downloading",
          backend: selected.backend,
          releaseTag,
          assetName: asset.name,
          downloadedBytes: 0,
          totalBytes: totalExpected,
          progress: 0,
          message: `Downloading ${asset.name} (${i + 1}/${selected.assets.length})…`,
        });

        const dlRes = await this.opts.http.fetchWithTimeout(asset.browser_download_url, {
          method: "GET",
          headers: { "User-Agent": "InvokerKX3-Desktop/10.0.0" },
          timeoutMs: 15 * 60 * 1000,
        });
        if (!dlRes.ok || !dlRes.body) {
          throw new Error(`Failed to download ${asset.name} (HTTP ${dlRes.status})`);
        }

        const contentLen = Number(dlRes.headers.get("content-length") ?? "0") || totalExpected;
        const chunks: Buffer[] = [];
        let downloaded = 0;
        let lastEmit = Date.now();
        const reader = dlRes.body.getReader();

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
            downloaded += value.byteLength;
            const now = Date.now();
            if (now - lastEmit >= 200) {
              lastEmit = now;
              this.emitInstall({
                status: "downloading",
                backend: selected.backend,
                releaseTag,
                assetName: asset.name,
                downloadedBytes: downloaded,
                totalBytes: Math.max(contentLen, downloaded),
                progress: contentLen > 0 ? Math.min(1, downloaded / contentLen) : 0,
                message: `Downloading ${asset.name}…`,
              });
            }
          }
        } finally {
          reader.releaseLock();
        }

        this.emitInstall({
          status: "extracting",
          backend: selected.backend,
          releaseTag,
          assetName: asset.name,
          downloadedBytes: downloaded,
          totalBytes: downloaded,
          progress: 1,
          message: `Extracting ${asset.name}…`,
        });

        const zipBuf = new Uint8Array(Buffer.concat(chunks));
        const extracted = unzipSync(zipBuf);
        for (const [entryName, data] of Object.entries(extracted)) {
          if (entryName.endsWith("/")) continue;
          const base = path.basename(entryName);
          if (!base || base === "." || base === ".." || base.includes("..")) continue;
          // Extract binaries & DLLs flat into runtimeDir so llama-server.exe resolves all DLLs cleanly
          if (!/\.(exe|dll)$/i.test(base)) continue;
          const dest = path.resolve(this.runtimeDir, base);
          if (!dest.startsWith(path.resolve(this.runtimeDir))) continue;
          fs.writeFileSync(dest, data);
        }
      }

      const exePath = path.join(this.runtimeDir, "llama-server.exe");
      if (!fs.existsSync(exePath)) {
        throw new Error("llama-server.exe was not found inside the downloaded archive.");
      }

      const meta: RuntimeMetadata = {
        version: releaseTag,
        backend: selected.backend,
        binaryPath: exePath,
        installedAtMs: Date.now(),
      };
      fs.writeFileSync(path.join(this.runtimeDir, RUNTIME_META_FILE), JSON.stringify(meta, null, 2), "utf8");

      const status = this.getStatusSnapshot();
      this.emitStatus(status);
      this.emitInstall({
        status: "done",
        backend: selected.backend,
        releaseTag,
        progress: 1,
        message: `Installed llama-server ${releaseTag} (${selected.backend.toUpperCase()})`,
      });
      return status;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError = msg;
      this.emitInstall({ status: "error", backend: selected.backend, error: msg });
      this.emitStatus(this.getStatusSnapshot());
      throw err;
    }
  }

  async loadModel(modelId: string): Promise<LocalRuntimeStatus> {
    if (this.loadingPromise) {
      await this.loadingPromise;
    }

    const model = this.opts.store.findById(modelId);
    if (!model) {
      throw new Error(`Local model not found: ${modelId}`);
    }
    if (!fs.existsSync(model.filePath)) {
      throw new Error(`GGUF model file is missing on disk: ${model.filePath}`);
    }

    const { path: serverBin, meta } = this.resolveServerBinary();
    if (!serverBin) {
      throw new Error(
        "llama-server.exe runtime is not installed yet. Open Local AI -> Engine & Runtime and click Download llama-server.",
      );
    }

    const settings = this.opts.store.getEngineSettings();
    const hw = await this.probeHardware();
    const effectiveBackend: LocalGpuBackend =
      settings.gpuBackend === "auto" ? (meta?.backend ?? hw.recommendedBackend) : settings.gpuBackend;
    const configKey = `${model.id}|${model.filePath}|${settings.contextSize}|${settings.gpuLayers}|${settings.threads}|${effectiveBackend}`;

    if (this.child && !this.child.killed && this.serverPort && this.loadedConfigKey === configKey) {
      const healthy = await this.checkHealth(this.serverPort);
      if (healthy) return this.getStatusSnapshot();
    }

    this.loadingPromise = (async () => {
      await this.unloadModel();
      this.busy = true;
      this.lastError = null;
      this.stage = `Starting llama-server for ${model.displayName}…`;
      this.emitStatus(this.getStatusSnapshot());

      try {
        const port = await findFreePort();
        const args = buildLlamaServerArgs(model.filePath, model.id, port, settings, effectiveBackend);
        this.stderrTail = "";

        const child = spawn(serverBin, args, {
          cwd: path.dirname(serverBin),
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
        });
        this.child = child;
        this.serverPort = port;

        const appendLog = (chunk: Buffer) => {
          this.stderrTail = (this.stderrTail + chunk.toString("utf8")).slice(-2500);
        };
        child.stderr?.on("data", appendLog);
        child.stdout?.on("data", appendLog);

        let exitedEarly: { code: number | null; signal: string | null } | null = null;
        child.once("exit", (code, signal) => {
          exitedEarly = { code, signal: signal ? String(signal) : null };
          if (this.child === child) {
            this.child = null;
            this.serverPort = null;
            this.loadedModelId = null;
            this.loadedModelPath = null;
            this.loadedConfigKey = null;
            this.activeBackend = "";
            this.emitStatus(this.getStatusSnapshot());
          }
        });

        const deadline = Date.now() + 120_000;
        while (Date.now() < deadline) {
          if (exitedEarly) {
            const detail = this.stderrTail.trim().split(/\r?\n/).slice(-4).join(" | ");
            throw new Error(
              `llama-server exited prematurely (code ${(exitedEarly as { code: number | null }).code ?? "?"})${detail ? `: ${detail}` : ""}`,
            );
          }
          const h = await this.probeHealthDetailed(port);
          if (h === "ok") {
            this.loadedModelId = model.id;
            this.loadedModelPath = model.filePath;
            this.loadedConfigKey = configKey;
            this.activeBackend =
              effectiveBackend === "cpu" || settings.gpuLayers === 0
                ? "CPU"
                : effectiveBackend === "cuda"
                  ? `CUDA (${hw.gpuName || "NVIDIA"})`
                  : `Vulkan (${hw.gpuName || "GPU"})`;
            this.stage = "";
            this.busy = false;
            this.emitStatus(this.getStatusSnapshot());
            return;
          }
          if (h === "loading") {
            this.stage = `Loading ${model.displayName} into memory…`;
            this.emitStatus(this.getStatusSnapshot());
          }
          await new Promise((r) => setTimeout(r, 250));
        }

        throw new Error("Timed out waiting for llama-server /health to become ready (120s).");
      } catch (err) {
        await this.unloadModel();
        this.lastError = err instanceof Error ? err.message : String(err);
        this.busy = false;
        this.stage = "";
        this.emitStatus(this.getStatusSnapshot());
        throw err;
      } finally {
        this.busy = false;
        this.stage = "";
        this.emitStatus(this.getStatusSnapshot());
      }
    })();

    try {
      await this.loadingPromise;
      return this.getStatusSnapshot();
    } finally {
      this.loadingPromise = null;
    }
  }

  async unloadModel(): Promise<LocalRuntimeStatus> {
    const proc = this.child;
    this.child = null;
    this.serverPort = null;
    this.loadedModelId = null;
    this.loadedModelPath = null;
    this.loadedConfigKey = null;
    this.activeBackend = "";
    this.stage = "";
    this.busy = false;

    if (proc && !proc.killed) {
      try {
        proc.kill("SIGTERM");
      } catch {
        // ignore
      }
      const pid = proc.pid;
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        proc.once("exit", finish);
        setTimeout(() => {
          if (!settled && pid && process.platform === "win32") {
            try {
              execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }, () => finish());
            } catch {
              finish();
            }
          } else {
            try { proc.kill("SIGKILL"); } catch { /* ignore */ }
            finish();
          }
        }, 1200);
      });
    }

    const snap = this.getStatusSnapshot();
    this.emitStatus(snap);
    return snap;
  }

  dispose(): void {
    const proc = this.child;
    this.child = null;
    this.serverPort = null;
    this.loadedModelId = null;
    this.loadedModelPath = null;
    this.loadedConfigKey = null;
    if (proc && !proc.killed) {
      try {
        proc.kill();
      } catch {
        // ignore
      }
      if (proc.pid && process.platform === "win32") {
        try {
          spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { windowsHide: true, detached: true }).unref();
        } catch {
          // ignore
        }
      }
    }
  }

  /**
   * Streams completions from the managed local `llama-server.exe` process directly into
   * InvokerKX3's `CompletionEvent` pipeline, including `<think>` reasoning and tool calls.
   */
  async *stream(opts: WireRequestOptions, signal?: AbortSignal): AsyncGenerator<CompletionEvent> {
    const model = this.opts.store.findById(opts.model) ?? this.opts.store.listModels()[0];
    if (!model) {
      throw new Error(
        "No local GGUF model installed. Open Local Offline AI to download a model from Hugging Face or import a .gguf file.",
      );
    }

    await this.loadModel(model.id);
    if (!this.serverPort) {
      throw new Error("Local llama-server is not running.");
    }

    const settings = this.opts.store.getEngineSettings();
    const enableThinking = settings.enableThinking && opts.reasoningEffort !== "none";
    const cappedTools = opts.tools.slice(0, 16);
    const mergedSampling = {
      temperature: opts.sampling?.temperature ?? settings.temperature,
      topP: opts.sampling?.topP ?? settings.topP,
      minP: opts.sampling?.minP,
      repetitionPenalty: opts.sampling?.repetitionPenalty,
      maxTokens: opts.sampling?.maxTokens ?? settings.maxOutputTokens ?? 2048,
      stop: opts.sampling?.stop,
    };

    const url = `http://127.0.0.1:${this.serverPort}/v1/chat/completions`;
    let useXmlBridge = false;
    let omitStreamOptions = false;

    for (let attempt = 0; attempt < 3; attempt++) {
      let turns = opts.turns;
      if (useXmlBridge && cappedTools.length > 0) {
        const bridge = buildXmlToolBridgePrompt(cappedTools);
        turns = opts.turns.map((t) => {
          if (t.role === "tool") {
            return {
              role: "user" as const,
              content: `<tool_result id="${t.toolCallId ?? ""}">\n${t.content}\n</tool_result>`,
            };
          }
          if (t.role === "assistant" && t.toolCalls?.length) {
            const rendered = t.toolCalls
              .map((c) => `<tool_call>\n${JSON.stringify({ name: c.name, arguments: c.arguments })}\n</tool_call>`)
              .join("\n");
            return { ...t, content: [t.content, rendered].filter(Boolean).join("\n"), toolCalls: undefined };
          }
          return { ...t };
        });
        const sys = turns.find((t) => t.role === "system");
        if (sys) sys.content = `${sys.content}\n\n${bridge}`;
        else turns.unshift({ role: "system", content: bridge });
      }

      const body = buildOpenAiChatBody(
        {
          ...opts,
          model: model.id,
          turns,
          tools: useXmlBridge ? [] : cappedTools,
          omitTools: useXmlBridge,
          omitStreamOptions,
          omitReasoningEffort: true,
          omitModalities: true,
          explicitCaching: false,
          sampling: mergedSampling,
        },
        false,
      );

      // Pass chat_template_kwargs.enable_thinking for Qwen3 / DeepSeek-R1 templates in llama-server
      body.chat_template_kwargs = { enable_thinking: enableThinking };

      const res = await this.opts.http.fetchWithTimeout(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream, application/json",
        },
        body: JSON.stringify(body),
        timeoutMs: TIMEOUT_STREAM_MS,
        externalSignal: signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        const lower = errText.toLowerCase();
        if (res.status === 400 || res.status === 422 || res.status === 500) {
          if (!useXmlBridge && cappedTools.length > 0 && /tool|jinja|template|grammar/.test(lower)) {
            useXmlBridge = true;
            yield { type: "diagnostic", text: "Local llama.cpp: switched to XML tool-calling bridge" };
            continue;
          }
          if (!omitStreamOptions) {
            omitStreamOptions = true;
            continue;
          }
        }
        throw new Error(extractHttpErrorMessage(errText, res.status));
      }

      if (!res.body) {
        throw new Error("Local llama-server returned an empty response body.");
      }

      const parser = createOpenAiStreamParser();
      const thinkSplitter = new ThinkTagStreamSplitter(enableThinking);
      let xmlBuffer = "";
      let nativeToolSeen = false;

      for await (const ev of readSseCompletionStream(res.body, parser, { signal })) {
        if (ev.type === "tool_call_delta") {
          nativeToolSeen = true;
          yield ev;
          continue;
        }
        if (ev.type === "content") {
          const parts = thinkSplitter.push(ev.text);
          for (const part of parts) {
            if (part.type === "reasoning") {
              yield { type: "reasoning", text: part.text };
            } else if (useXmlBridge) {
              xmlBuffer += part.text;
              if (!xmlBuffer.includes("<tool_call") && !xmlBuffer.includes("```tool")) {
                yield { type: "content", text: xmlBuffer };
                xmlBuffer = "";
              }
            } else {
              yield { type: "content", text: part.text };
            }
          }
          continue;
        }
        if (ev.type === "finished") {
          for (const tail of thinkSplitter.flush()) {
            if (tail.type === "reasoning") yield { type: "reasoning", text: tail.text };
            else if (useXmlBridge) xmlBuffer += tail.text;
            else yield { type: "content", text: tail.text };
          }
          if (useXmlBridge && xmlBuffer) {
            const { cleanedText, toolCalls } = extractEmulatedToolCalls(xmlBuffer);
            if (cleanedText) yield { type: "content", text: cleanedText };
            if (!nativeToolSeen) {
              for (let idx = 0; idx < toolCalls.length; idx++) {
                const tc = toolCalls[idx];
                yield { type: "tool_call_delta", index: idx, id: tc.id, name: tc.name, arguments: tc.arguments };
              }
            }
            xmlBuffer = "";
          }
          yield ev;
          continue;
        }
        yield ev;
      }
      return;
    }
  }

  private async checkHealth(port: number): Promise<boolean> {
    return (await this.probeHealthDetailed(port)) === "ok";
  }

  private async probeHealthDetailed(port: number): Promise<"ok" | "loading" | "down"> {
    try {
      const res = await this.opts.http.fetchWithTimeout(`http://127.0.0.1:${port}/health`, {
        method: "GET",
        timeoutMs: 1500,
      });
      if (res.status === 200) return "ok";
      if (res.status === 503) return "loading";
      return "down";
    } catch {
      return "down";
    }
  }

  private emitStatus(status: LocalRuntimeStatus): void {
    this.opts.onStatusChanged?.(status);
  }

  private emitInstall(progress: LocalRuntimeInstallProgress): void {
    this.opts.onInstallProgress?.(progress);
  }
}
