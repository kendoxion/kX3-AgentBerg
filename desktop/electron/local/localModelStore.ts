import fs from "node:fs";
import path from "node:path";
import {
  type InstalledLocalModel,
  LOCAL_PROVIDER_ID,
  type LocalDownloadTask,
  type LocalEngineSettings,
  type ModelDescriptor,
  createDefaultLocalEngineSettings,
  createLocalProviderProfile,
} from "../../shared/types/settings";
import { inferTaskStrengths, inferVendorKey } from "../../shared/domain/taskModelRouter";
import type { SettingsStore } from "../db/settingsStore";
import type { HttpPool } from "../llm/httpPool";
import { inspectGgufFile } from "./ggufHeaderReader";

const REGISTRY_FILE = "registry.json";

export interface LocalModelStoreOptions {
  defaultModelsDir: string;
  http: HttpPool;
  settings: SettingsStore;
  onModelsChanged?: (models: InstalledLocalModel[]) => void;
  onDownloadsChanged?: (downloads: LocalDownloadTask[]) => void;
  onModelReady?: (model: InstalledLocalModel) => void;
}

export interface StartGgufDownloadInput {
  repoId: string;
  fileName: string;
  displayName: string;
  downloadUrl: string;
  expectedSizeBytes?: number;
  thinkingCapable?: boolean;
}

export function sanitizeGgufFileName(raw: string): string {
  const base = raw
    .split(/[/\\]/)
    .pop()
    ?.replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/^\.+|\.+$/g, "");
  const clean = base && base.length > 0 ? base : "model.gguf";
  return clean.toLowerCase().endsWith(".gguf") ? clean : `${clean}.gguf`;
}

export function localModelIdFor(fileName: string): string {
  return `local/${fileName.replace(/\.gguf$/i, "")}`;
}

function isPathInsideDir(filePath: string, dirPath: string): boolean {
  const rel = path.relative(path.resolve(dirPath), path.resolve(filePath));
  return Boolean(rel && !rel.startsWith("..") && !path.isAbsolute(rel));
}

export class LocalModelStore {
  private models: InstalledLocalModel[] = [];
  private readonly downloads = new Map<string, LocalDownloadTask>();
  private readonly activeControllers = new Map<string, AbortController>();

  constructor(private readonly opts: LocalModelStoreOptions) {
    fs.mkdirSync(this.getModelsDir(), { recursive: true });
    this.loadRegistry();
  }

  getModelsDir(): string {
    const configured = this.opts.settings.get().localLlm?.modelsDir?.trim();
    const dir = configured || this.opts.defaultModelsDir;
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  getEngineSettings(): LocalEngineSettings {
    return {
      ...createDefaultLocalEngineSettings(),
      ...(this.opts.settings.get().localLlm ?? {}),
    };
  }

  updateEngineSettings(patch: Partial<LocalEngineSettings>): LocalEngineSettings {
    const prevDir = this.getModelsDir();
    const updated = this.opts.settings.update((cur) => ({
      ...cur,
      localLlm: {
        ...createDefaultLocalEngineSettings(),
        ...(cur.localLlm ?? {}),
        ...patch,
      },
    }));
    const nextDir = this.getModelsDir();
    if (nextDir !== prevDir) {
      this.loadRegistry();
    }
    return {
      ...createDefaultLocalEngineSettings(),
      ...(updated.localLlm ?? {}),
    };
  }

  listModels(): InstalledLocalModel[] {
    // Prune entries deleted externally while preserving live registry
    const alive = this.models.filter((m) => fs.existsSync(m.filePath));
    if (alive.length !== this.models.length) {
      this.models = alive;
      this.persistRegistry();
    }
    return [...this.models];
  }

  findById(id: string): InstalledLocalModel | null {
    return this.listModels().find((m) => m.id === id) ?? null;
  }

  listDownloads(): LocalDownloadTask[] {
    return Array.from(this.downloads.values());
  }

  toModelDescriptors(): ModelDescriptor[] {
    return this.listModels().map((m) => {
      const reasoning =
        m.thinkingCapable ||
        /r1|qwq|think|reason/i.test(`${m.displayName} ${m.fileName}`);
      const base: ModelDescriptor = {
        id: m.id,
        name: `${m.displayName} (${m.quantization})`,
        providerId: LOCAL_PROVIDER_ID,
        ownedBy: m.sourceRepo || "local",
        contextWindow: Math.max(2048, m.contextLength || 4096),
        vision: false,
        reasoning,
        policy: "local",
        vendorKey: inferVendorKey(`${m.displayName} ${m.architecture} ${m.fileName}`, "local", "LOCAL_GGUF"),
      };
      base.taskStrengths = inferTaskStrengths(`${m.displayName} ${m.fileName}`, base);
      return base;
    });
  }

  ensureLocalProviderRegistered(): void {
    const cur = this.opts.settings.get();
    if (cur.providers.some((p) => p.id === LOCAL_PROVIDER_ID || p.format === "LOCAL_GGUF")) {
      return;
    }
    this.opts.settings.update((s) => ({
      ...s,
      providers: [...s.providers, createLocalProviderProfile()],
    }));
  }

  importFromFilePath(sourcePath: string, copyIntoStore = false): InstalledLocalModel {
    const resolved = path.resolve(sourcePath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`File not found: ${resolved}`);
    }
    const meta = inspectGgufFile(resolved);
    if (!meta) {
      throw new Error("Selected file is not a valid GGUF model (missing GGUF v2/v3 header).");
    }

    const modelsDir = this.getModelsDir();
    const safeName = sanitizeGgufFileName(path.basename(resolved));
    let targetPath = resolved;
    let isExternalReference = !isPathInsideDir(resolved, modelsDir);

    if (copyIntoStore && isExternalReference) {
      targetPath = path.join(modelsDir, safeName);
      const tmp = `${targetPath}.import`;
      fs.copyFileSync(resolved, tmp);
      if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
      fs.renameSync(tmp, targetPath);
      isExternalReference = false;
    }

    const stat = fs.statSync(targetPath);
    const installed: InstalledLocalModel = {
      id: localModelIdFor(safeName),
      displayName: meta.name,
      fileName: safeName,
      filePath: targetPath,
      sizeBytes: stat.size,
      sourceRepo: "local-import",
      quantization: meta.quantization,
      architecture: meta.architecture,
      contextLength: meta.contextLength,
      estimatedRamMb: meta.estimatedRamMb,
      addedAtMs: Date.now(),
      thinkingCapable: /r1|qwq|think/i.test(`${meta.name} ${safeName}`),
      isExternalReference,
    };

    this.upsertModel(installed);
    this.ensureLocalProviderRegistered();
    this.opts.onModelReady?.(installed);
    return installed;
  }

  startDownload(input: StartGgufDownloadInput): { key: string; promise: Promise<InstalledLocalModel | null> } {
    const safeFileName = sanitizeGgufFileName(input.fileName);
    const key = `${input.repoId}/${safeFileName}`;
    if (this.activeControllers.has(key)) {
      return { key, promise: Promise.resolve(null) };
    }

    const controller = new AbortController();
    this.activeControllers.set(key, controller);

    const promise = this.runDownloadTask(key, safeFileName, input, controller).finally(() => {
      this.activeControllers.delete(key);
    });

    return { key, promise };
  }

  cancelDownload(key: string): void {
    const ctrl = this.activeControllers.get(key);
    if (ctrl) {
      ctrl.abort(new Error("Cancelled"));
      this.activeControllers.delete(key);
    }
  }

  dismissDownload(key: string): void {
    if (this.downloads.delete(key)) {
      this.emitDownloads();
    }
  }

  deleteModel(modelId: string): InstalledLocalModel[] {
    const existing = this.models.find((m) => m.id === modelId);
    if (!existing) return this.listModels();

    const modelsDir = this.getModelsDir();
    try {
      // Only physically delete files stored inside InvokerKX3's managed models directory
      if (!existing.isExternalReference && isPathInsideDir(existing.filePath, modelsDir) && fs.existsSync(existing.filePath)) {
        fs.unlinkSync(existing.filePath);
      }
      const partPath = path.join(modelsDir, `${existing.fileName}.part`);
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
    } catch {
      // ignore filesystem cleanup failure
    }

    this.models = this.models.filter((m) => m.id !== modelId);
    this.persistRegistry();
    this.opts.onModelsChanged?.(this.listModels());
    return this.listModels();
  }

  private async runDownloadTask(
    key: string,
    safeFileName: string,
    input: StartGgufDownloadInput,
    controller: AbortController,
  ): Promise<InstalledLocalModel | null> {
    const modelsDir = this.getModelsDir();
    const finalFile = path.join(modelsDir, safeFileName);
    const partFile = path.join(modelsDir, `${safeFileName}.part`);
    const existingOffset = fs.existsSync(partFile) ? fs.statSync(partFile).size : 0;
    const expectedTotal = Math.max(0, input.expectedSizeBytes ?? 0);

    this.setDownload({
      key,
      repoId: input.repoId,
      fileName: safeFileName,
      displayName: input.displayName,
      downloadedBytes: existingOffset,
      totalBytes: Math.max(expectedTotal, existingOffset),
      bytesPerSec: 0,
      progress: expectedTotal > 0 ? Math.min(1, existingOffset / expectedTotal) : 0,
      status: "downloading",
      error: null,
    });

    try {
      const token = this.getEngineSettings().hfToken.trim();
      const headers: Record<string, string> = {
        "User-Agent": "InvokerKX3-Desktop/10.0.0",
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (existingOffset > 0) headers.Range = `bytes=${existingOffset}-`;

      let res = await this.opts.http.fetchWithTimeout(input.downloadUrl, {
        method: "GET",
        headers,
        timeoutMs: 2 * 60 * 60 * 1000,
        externalSignal: controller.signal,
      });

      if (res.status === 401 || res.status === 403) {
        throw new Error(`Access denied (HTTP ${res.status}). Add your Hugging Face token in Local AI settings for gated models.`);
      }

      // If Range returned 416, either the .part file is already complete or offset is stale -> verify or retry full download
      let alreadyCompletePart = false;
      if (res.status === 416 && existingOffset > 0) {
        if (inspectGgufFile(partFile)) {
          alreadyCompletePart = true;
        } else {
          delete headers.Range;
          res = await this.opts.http.fetchWithTimeout(input.downloadUrl, {
            method: "GET",
            headers,
            timeoutMs: 2 * 60 * 60 * 1000,
            externalSignal: controller.signal,
          });
        }
      }

      if (!alreadyCompletePart) {
        if (!res.ok && res.status !== 206) {
          throw new Error(`Download failed: HTTP ${res.status}`);
        }
        if (!res.body) {
          throw new Error("Download response body is empty");
        }

        const append = res.status === 206 && existingOffset > 0;
        const contentLenHeader = Number(res.headers.get("content-length") ?? "0") || 0;
        const totalBytes =
          append && contentLenHeader > 0
            ? existingOffset + contentLenHeader
            : contentLenHeader > 0
              ? contentLenHeader
              : expectedTotal;
        let downloaded = append ? existingOffset : 0;

        const outStream = fs.createWriteStream(partFile, { flags: append ? "a" : "w" });
        const reader = res.body.getReader();
        let lastTickMs = Date.now();
        let bytesSinceTick = 0;

        try {
          while (true) {
            if (controller.signal.aborted) {
              await reader.cancel().catch(() => undefined);
              throw new Error("Cancelled");
            }
            const { done, value } = await reader.read();
            if (done) break;
            if (!value || value.byteLength === 0) continue;

            const ok = outStream.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
            if (!ok) {
              await new Promise<void>((resolve, reject) => {
                outStream.once("drain", resolve);
                outStream.once("error", reject);
              });
            }

            downloaded += value.byteLength;
            bytesSinceTick += value.byteLength;

            const now = Date.now();
            const elapsed = now - lastTickMs;
            if (elapsed >= 200) {
              const bps = Math.round((bytesSinceTick * 1000) / Math.max(1, elapsed));
              lastTickMs = now;
              bytesSinceTick = 0;
              const effectiveTotal = Math.max(totalBytes, downloaded);
              this.setDownload({
                key,
                repoId: input.repoId,
                fileName: safeFileName,
                displayName: input.displayName,
                downloadedBytes: downloaded,
                totalBytes: effectiveTotal,
                bytesPerSec: bps,
                progress: effectiveTotal > 0 ? Math.min(1, downloaded / effectiveTotal) : 0,
                status: "downloading",
                error: null,
              });
            }
          }
        } finally {
          reader.releaseLock();
          await new Promise<void>((resolve) => outStream.end(() => resolve()));
        }
      }

      const partSize = fs.existsSync(partFile) ? fs.statSync(partFile).size : 0;
      this.setDownload({
        key,
        repoId: input.repoId,
        fileName: safeFileName,
        displayName: input.displayName,
        downloadedBytes: partSize,
        totalBytes: partSize,
        bytesPerSec: 0,
        progress: 1,
        status: "verifying",
        error: null,
      });

      const meta = inspectGgufFile(partFile);
      if (!meta) {
        throw new Error("Downloaded file is not a valid GGUF model (missing GGUF v2/v3 header).");
      }

      if (fs.existsSync(finalFile)) fs.unlinkSync(finalFile);
      try {
        fs.renameSync(partFile, finalFile);
      } catch {
        fs.copyFileSync(partFile, finalFile);
        fs.unlinkSync(partFile);
      }

      const finalSize = fs.statSync(finalFile).size;
      const installed: InstalledLocalModel = {
        id: localModelIdFor(safeFileName),
        displayName: input.displayName.trim() || meta.name,
        fileName: safeFileName,
        filePath: finalFile,
        sizeBytes: finalSize,
        sourceRepo: input.repoId,
        quantization: meta.quantization,
        architecture: meta.architecture,
        contextLength: meta.contextLength,
        estimatedRamMb: meta.estimatedRamMb,
        addedAtMs: Date.now(),
        thinkingCapable: Boolean(input.thinkingCapable || /r1|qwq|think/i.test(`${input.repoId} ${safeFileName}`)),
        isExternalReference: false,
      };

      this.upsertModel(installed);
      this.ensureLocalProviderRegistered();
      this.opts.onModelReady?.(installed);

      this.setDownload({
        key,
        repoId: input.repoId,
        fileName: safeFileName,
        displayName: input.displayName,
        downloadedBytes: finalSize,
        totalBytes: finalSize,
        bytesPerSec: 0,
        progress: 1,
        status: "done",
        error: null,
      });

      return installed;
    } catch (err) {
      const cancelled = controller.signal.aborted || (err instanceof Error && err.message === "Cancelled");
      const currentPart = fs.existsSync(partFile) ? fs.statSync(partFile).size : 0;
      this.setDownload({
        key,
        repoId: input.repoId,
        fileName: safeFileName,
        displayName: input.displayName,
        downloadedBytes: currentPart,
        totalBytes: Math.max(expectedTotal, currentPart),
        bytesPerSec: 0,
        progress: expectedTotal > 0 ? Math.min(1, currentPart / expectedTotal) : 0,
        status: cancelled ? "cancelled" : "error",
        error: cancelled ? null : err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }

  private upsertModel(model: InstalledLocalModel): void {
    this.models = [model, ...this.models.filter((m) => m.id !== model.id)].sort((a, b) => b.addedAtMs - a.addedAtMs);
    this.persistRegistry();
    this.opts.onModelsChanged?.(this.listModels());
  }

  private loadRegistry(): void {
    const dir = this.getModelsDir();
    const regFile = path.join(dir, REGISTRY_FILE);
    let loaded: InstalledLocalModel[] = [];
    if (fs.existsSync(regFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(regFile, "utf8")) as { models?: InstalledLocalModel[] };
        if (Array.isArray(parsed.models)) {
          loaded = parsed.models.filter((m) => m && typeof m.filePath === "string" && fs.existsSync(m.filePath));
        }
      } catch {
        loaded = [];
      }
    }

    // Also auto-discover any `.gguf` files dropped manually into modelsDir
    const knownPaths = new Set(loaded.map((m) => path.resolve(m.filePath).toLowerCase()));
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".gguf")) continue;
        const full = path.join(dir, entry.name);
        if (knownPaths.has(path.resolve(full).toLowerCase())) continue;
        const meta = inspectGgufFile(full);
        if (!meta) continue;
        const stat = fs.statSync(full);
        loaded.push({
          id: localModelIdFor(entry.name),
          displayName: meta.name,
          fileName: entry.name,
          filePath: full,
          sizeBytes: stat.size,
          sourceRepo: "local-folder",
          quantization: meta.quantization,
          architecture: meta.architecture,
          contextLength: meta.contextLength,
          estimatedRamMb: meta.estimatedRamMb,
          addedAtMs: stat.mtimeMs || Date.now(),
          thinkingCapable: /r1|qwq|think/i.test(`${meta.name} ${entry.name}`),
          isExternalReference: false,
        });
      }
    } catch {
      // ignore folder scan errors
    }

    this.models = loaded.sort((a, b) => b.addedAtMs - a.addedAtMs);
    if (this.models.length > 0) {
      this.ensureLocalProviderRegistered();
    }
  }

  private persistRegistry(): void {
    try {
      const dir = this.getModelsDir();
      fs.mkdirSync(dir, { recursive: true });
      const regFile = path.join(dir, REGISTRY_FILE);
      const tmp = `${regFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ models: this.models }, null, 2), "utf8");
      fs.renameSync(tmp, regFile);
    } catch {
      // ignore registry write failure
    }
  }

  private setDownload(task: LocalDownloadTask): void {
    this.downloads.set(task.key, task);
    this.emitDownloads();
  }

  private emitDownloads(): void {
    this.opts.onDownloadsChanged?.(this.listDownloads());
  }
}
