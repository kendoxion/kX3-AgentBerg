import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { AppSettings, ProviderProfile } from "../../shared/types/settings";
import type { HttpPool } from "./httpPool";

export type MediaBackendKind =
  | "auto"
  | "openai"
  | "gemini"
  | "openrouter"
  | "flux_rest"
  | "a1111"
  | "comfyui"
  | "runway_rest";

export type MediaAspectRatio = "1:1" | "16:9" | "9:16" | "4:3" | "3:4";

export interface ImageGenRequest {
  prompt: string;
  negativePrompt?: string;
  backend?: MediaBackendKind;
  providerId?: string;
  model?: string;
  aspectRatio?: MediaAspectRatio;
  size?: string;
  seed?: number;
  stylePreset?: string;
  referenceImagePath?: string;
  localEndpoint?: string;
  customApiKey?: string;
}

export interface VideoGenRequest {
  prompt: string;
  negativePrompt?: string;
  backend?: MediaBackendKind;
  providerId?: string;
  model?: string;
  aspectRatio?: MediaAspectRatio;
  durationSec?: number;
  seed?: number;
  referenceImagePath?: string;
  localEndpoint?: string;
  customApiKey?: string;
}

export interface GeneratedMediaEntry {
  id: string;
  kind: "image" | "video";
  prompt: string;
  backend: string;
  model: string;
  localPath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
  aspectRatio?: string;
  seed?: number;
  dataUrl?: string;
}

export interface VideoJobProgress {
  jobId: string;
  status: "queued" | "rendering" | "downloading" | "done" | "error";
  progressPct: number;
  message: string;
  entry?: GeneratedMediaEntry;
  error?: string;
}

export function aspectRatioToDimensions(aspect: MediaAspectRatio = "1:1"): { width: number; height: number; openaiSize: string } {
  switch (aspect) {
    case "16:9":
      return { width: 1344, height: 768, openaiSize: "1536x1024" };
    case "9:16":
      return { width: 768, height: 1344, openaiSize: "1024x1536" };
    case "4:3":
      return { width: 1152, height: 896, openaiSize: "1536x1024" };
    case "3:4":
      return { width: 896, height: 1152, openaiSize: "1024x1536" };
    default:
      return { width: 1024, height: 1024, openaiSize: "1024x1024" };
  }
}

export function buildOpenAiImageRequest(
  req: ImageGenRequest,
  baseUrl: string,
  apiKey: string,
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const url = cleanBase.endsWith("/v1") ? `${cleanBase}/images/generations` : `${cleanBase}/v1/images/generations`;
  const dims = aspectRatioToDimensions(req.aspectRatio);
  const model = req.model || "gpt-image-2.6";
  const body: Record<string, unknown> = {
    model,
    prompt: req.stylePreset ? `${req.prompt}\nStyle: ${req.stylePreset}` : req.prompt,
    n: 1,
    size: req.size || dims.openaiSize,
  };
  if (!model.startsWith("gpt-image")) {
    body.response_format = "b64_json";
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  return { url, headers, body };
}

export function buildGeminiImagenRequest(
  req: ImageGenRequest,
  baseUrl: string,
  apiKey: string,
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const cleanBase = (baseUrl || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
  const model = req.model || "imagen-3.0-generate-002";
  const isImagen = /imagen/i.test(model);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers["x-goog-api-key"] = apiKey;

  if (isImagen) {
    return {
      url: `${cleanBase}/models/${encodeURIComponent(model)}:predict`,
      headers,
      body: {
        instances: [{ prompt: req.prompt }],
        parameters: {
          sampleCount: 1,
          aspectRatio: req.aspectRatio || "1:1",
          ...(req.negativePrompt ? { negativePrompt: req.negativePrompt } : {}),
        },
      },
    };
  }
  return {
    url: `${cleanBase}/models/${encodeURIComponent(model)}:generateContent`,
    headers,
    body: {
      contents: [{ parts: [{ text: req.prompt }] }],
      generationConfig: { responseModalities: ["IMAGE", "TEXT"] },
    },
  };
}

export function buildA1111ImageRequest(
  req: ImageGenRequest,
  endpoint = "http://127.0.0.1:7860",
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const clean = endpoint.replace(/\/+$/, "");
  const dims = aspectRatioToDimensions(req.aspectRatio);
  const isEdit = Boolean(req.referenceImagePath && fs.existsSync(req.referenceImagePath));
  const body: Record<string, unknown> = {
    prompt: req.stylePreset ? `${req.prompt}, ${req.stylePreset}` : req.prompt,
    negative_prompt: req.negativePrompt || "blurry, watermark, lowres, deformed",
    width: dims.width,
    height: dims.height,
    steps: 24,
    cfg_scale: 6.5,
    seed: typeof req.seed === "number" ? req.seed : -1,
    sampler_name: "DPM++ 2M Karras",
  };
  if (isEdit && req.referenceImagePath) {
    const b64 = fs.readFileSync(req.referenceImagePath).toString("base64");
    body.init_images = [b64];
    body.denoising_strength = 0.62;
  }
  return {
    url: `${clean}/sdapi/v1/${isEdit ? "img2img" : "txt2img"}`,
    headers: { "Content-Type": "application/json" },
    body,
  };
}

export function buildComfyUiPromptWorkflow(
  req: ImageGenRequest,
  endpoint = "http://127.0.0.1:8188",
): { url: string; headers: Record<string, string>; body: Record<string, unknown>; clientId: string } {
  const clean = endpoint.replace(/\/+$/, "");
  const dims = aspectRatioToDimensions(req.aspectRatio);
  const clientId = `kx3_${crypto.randomBytes(4).toString("hex")}`;
  const seed = typeof req.seed === "number" && req.seed >= 0 ? req.seed : Math.floor(Math.random() * 2_000_000_000);
  const checkpoint = req.model || "sd_xl_base_1.0.safetensors";
  const workflow = {
    "3": {
      class_type: "KSampler",
      inputs: {
        seed,
        steps: 22,
        cfg: 6.5,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: 1,
        model: ["4", 0],
        positive: ["6", 0],
        negative: ["7", 0],
        latent_image: ["5", 0],
      },
    },
    "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: checkpoint } },
    "5": { class_type: "EmptyLatentImage", inputs: { width: dims.width, height: dims.height, batch_size: 1 } },
    "6": { class_type: "CLIPTextEncode", inputs: { text: req.prompt, clip: ["4", 1] } },
    "7": { class_type: "CLIPTextEncode", inputs: { text: req.negativePrompt || "blurry, watermark", clip: ["4", 1] } },
    "8": { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
    "9": { class_type: "SaveImage", inputs: { filename_prefix: "kx3_gen", images: ["8", 0] } },
  };
  return {
    url: `${clean}/prompt`,
    headers: { "Content-Type": "application/json" },
    body: { prompt: workflow, client_id: clientId },
    clientId,
  };
}

export interface VideoPollStepResult {
  status: "queued" | "rendering" | "done" | "error";
  progressPct: number;
  videoUrl?: string;
  videoBase64?: string;
  mimeType?: string;
  error?: string;
}

/**
 * Pure async video job polling state machine (tested cleanly in unit tests and used by live adapters).
 */
export async function pollVideoJobStateMachine(opts: {
  pollFn: (attempt: number) => Promise<VideoPollStepResult>;
  maxAttempts?: number;
  intervalMs?: number;
  onProgress?: (step: VideoPollStepResult) => void;
}): Promise<VideoPollStepResult> {
  const maxAttempts = opts.maxAttempts ?? 60;
  const intervalMs = opts.intervalMs ?? 2_500;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await opts.pollFn(attempt);
    opts.onProgress?.(res);
    if (res.status === "done" || res.status === "error") {
      return res;
    }
    if (attempt < maxAttempts && intervalMs > 0) {
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  }
  return { status: "error", progressPct: 0, error: `Video generation timed out after ${maxAttempts} polls` };
}

function resolveMediaStorageDir(workspaceDir: string | null, fallbackDir: string, sub: "images" | "videos"): string {
  const base = workspaceDir && !workspaceDir.startsWith("ssh://") && fs.existsSync(workspaceDir)
    ? path.join(workspaceDir, "generated", sub)
    : path.join(fallbackDir, sub);
  fs.mkdirSync(base, { recursive: true });
  return base;
}

function pickProviderForMedia(settings: AppSettings, backend: MediaBackendKind, providerId?: string): ProviderProfile | null {
  if (providerId) {
    const exact = settings.providers.find((p) => p.id === providerId);
    if (exact) return exact;
  }
  if (backend === "gemini") {
    return settings.providers.find((p) => p.format === "GEMINI" || /generativelanguage|gemini/i.test(p.baseUrl)) ?? null;
  }
  if (backend === "openrouter") {
    return settings.providers.find((p) => /openrouter/i.test(p.baseUrl) || /openrouter/i.test(p.name)) ?? null;
  }
  if (backend === "openai" || backend === "auto") {
    const openai = settings.providers.find((p) => /api\.openai\.com/i.test(p.baseUrl) && p.apiKey);
    if (openai) return openai;
    const active = settings.providers.find((p) => p.id === settings.activeSelection?.providerId);
    if (active) return active;
    return settings.providers.find((p) => Boolean(p.apiKey)) ?? settings.providers[0] ?? null;
  }
  return settings.providers.find((p) => p.id === settings.activeSelection?.providerId) ?? settings.providers[0] ?? null;
}

export class MediaGenClient {
  constructor(
    private readonly http: HttpPool,
    private readonly fallbackMediaDir: string,
  ) {
    fs.mkdirSync(fallbackMediaDir, { recursive: true });
  }

  async generateImage(
    req: ImageGenRequest,
    settings: AppSettings,
    workspaceDir: string | null,
  ): Promise<GeneratedMediaEntry> {
    const backend = req.backend ?? "auto";
    const outDir = resolveMediaStorageDir(workspaceDir, this.fallbackMediaDir, "images");
    const id = `img_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    let imageBuffer: Buffer | null = null;
    let mimeType = "image/png";
    let usedBackend: string = backend;
    let usedModel = req.model || "";

    if (backend === "a1111") {
      const built = buildA1111ImageRequest(req, req.localEndpoint || "http://127.0.0.1:7860");
      const res = await this.http.fetch(built.url, { method: "POST", headers: built.headers, body: JSON.stringify(built.body) }, 180_000);
      if (!res.ok) throw new Error(`A1111/Forge HTTP ${res.status}: ${(await res.text()).slice(0, 260)}`);
      const json = (await res.json()) as { images?: string[] };
      const b64 = json.images?.[0];
      if (!b64) throw new Error("A1111 returned no image payload");
      imageBuffer = Buffer.from(b64.replace(/^data:image\/\w+;base64,/, ""), "base64");
      usedBackend = "a1111";
      usedModel = req.model || "local-a1111";
    } else if (backend === "comfyui") {
      const endpoint = (req.localEndpoint || "http://127.0.0.1:8188").replace(/\/+$/, "");
      const built = buildComfyUiPromptWorkflow(req, endpoint);
      const submit = await this.http.fetch(built.url, { method: "POST", headers: built.headers, body: JSON.stringify(built.body) }, 30_000);
      if (!submit.ok) throw new Error(`ComfyUI HTTP ${submit.status}: ${(await submit.text()).slice(0, 260)}`);
      const submitted = (await submit.json()) as { prompt_id?: string };
      const promptId = submitted.prompt_id;
      if (!promptId) throw new Error("ComfyUI did not return prompt_id");

      let fileInfo: { filename: string; subfolder?: string; type?: string } | null = null;
      for (let i = 0; i < 45; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const hist = await this.http.fetch(`${endpoint}/history/${encodeURIComponent(promptId)}`, { method: "GET" }, 10_000);
        if (!hist.ok) continue;
        const hJson = (await hist.json()) as Record<string, { outputs?: Record<string, { images?: Array<{ filename: string; subfolder?: string; type?: string }> }> }>;
        const outputs = hJson[promptId]?.outputs;
        if (outputs) {
          for (const nodeOut of Object.values(outputs)) {
            if (nodeOut.images && nodeOut.images.length > 0) {
              fileInfo = nodeOut.images[0];
              break;
            }
          }
          if (fileInfo) break;
        }
      }
      if (!fileInfo) throw new Error("ComfyUI generation timed out waiting for output image");
      const viewUrl = `${endpoint}/view?filename=${encodeURIComponent(fileInfo.filename)}&subfolder=${encodeURIComponent(fileInfo.subfolder ?? "")}&type=${encodeURIComponent(fileInfo.type ?? "output")}`;
      const imgRes = await this.http.fetch(viewUrl, { method: "GET" }, 20_000);
      if (!imgRes.ok) throw new Error(`ComfyUI /view HTTP ${imgRes.status}`);
      imageBuffer = Buffer.from(await imgRes.arrayBuffer());
      usedBackend = "comfyui";
      usedModel = req.model || "comfyui-workflow";
    } else if (backend === "gemini" || (backend === "auto" && pickProviderForMedia(settings, "auto", req.providerId)?.format === "GEMINI")) {
      const prov = pickProviderForMedia(settings, "gemini", req.providerId);
      const apiKey = req.customApiKey || prov?.apiKey || "";
      if (!apiKey) throw new Error("Gemini API key is required for Gemini/Imagen image generation.");
      const built = buildGeminiImagenRequest(req, prov?.baseUrl || "https://generativelanguage.googleapis.com/v1beta", apiKey);
      const res = await this.http.fetch(built.url, { method: "POST", headers: built.headers, body: JSON.stringify(built.body) }, 120_000);
      if (!res.ok) throw new Error(`Gemini Image HTTP ${res.status}: ${(await res.text()).slice(0, 280)}`);
      const json = (await res.json()) as {
        predictions?: Array<{ bytesBase64Encoded?: string; mimeType?: string }>;
        candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> } }>;
      };
      const pred = json.predictions?.[0];
      if (pred?.bytesBase64Encoded) {
        imageBuffer = Buffer.from(pred.bytesBase64Encoded, "base64");
        mimeType = pred.mimeType || "image/png";
      } else {
        const part = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
        if (part?.inlineData?.data) {
          imageBuffer = Buffer.from(part.inlineData.data, "base64");
          mimeType = part.inlineData.mimeType || "image/png";
        }
      }
      usedBackend = "gemini";
      usedModel = req.model || "imagen-3.0-generate-002";
    } else if (backend === "openrouter") {
      const prov = pickProviderForMedia(settings, "openrouter", req.providerId);
      const apiKey = req.customApiKey || prov?.apiKey || "";
      const base = (prov?.baseUrl || "https://openrouter.ai/api/v1").replace(/\/+$/, "");
      if (!apiKey) throw new Error("OpenRouter API key is required.");
      const model = req.model || "black-forest-labs/flux.2-pro";
      const res = await this.http.fetch(
        `${base}/chat/completions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model,
            modalities: ["image", "text"],
            messages: [{ role: "user", content: req.prompt }],
          }),
        },
        120_000,
      );
      if (!res.ok) throw new Error(`OpenRouter Image HTTP ${res.status}: ${(await res.text()).slice(0, 280)}`);
      const json = (await res.json()) as {
        choices?: Array<{ message?: { images?: Array<{ image_url?: { url?: string } }> } }>;
      };
      const imgUrl = json.choices?.[0]?.message?.images?.[0]?.image_url?.url;
      if (!imgUrl) throw new Error("OpenRouter response did not include generated image data.");
      if (imgUrl.startsWith("data:")) {
        const m = imgUrl.match(/^data:(image\/[^;]+);base64,(.+)$/);
        if (m) {
          mimeType = m[1];
          imageBuffer = Buffer.from(m[2], "base64");
        }
      } else {
        const dl = await this.http.fetch(imgUrl, { method: "GET" }, 30_000);
        imageBuffer = Buffer.from(await dl.arrayBuffer());
        mimeType = dl.headers.get("content-type") || "image/png";
      }
      usedBackend = "openrouter";
      usedModel = model;
    } else if (backend === "flux_rest") {
      const endpoint = (req.localEndpoint || "https://fal.run/fal-ai/flux/schnell").trim();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (req.customApiKey) headers.Authorization = `Key ${req.customApiKey}`;
      const dims = aspectRatioToDimensions(req.aspectRatio);
      const res = await this.http.fetch(
        endpoint,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            prompt: req.prompt,
            image_size: { width: dims.width, height: dims.height },
            ...(typeof req.seed === "number" ? { seed: req.seed } : {}),
          }),
        },
        120_000,
      );
      if (!res.ok) throw new Error(`Flux/REST HTTP ${res.status}: ${(await res.text()).slice(0, 260)}`);
      const json = (await res.json()) as { images?: Array<{ url?: string; content_type?: string }>; data?: Array<{ b64_json?: string; url?: string }> };
      const url = json.images?.[0]?.url ?? json.data?.[0]?.url;
      const b64 = json.data?.[0]?.b64_json;
      if (b64) {
        imageBuffer = Buffer.from(b64, "base64");
      } else if (url) {
        const dl = await this.http.fetch(url, { method: "GET" }, 30_000);
        imageBuffer = Buffer.from(await dl.arrayBuffer());
        mimeType = dl.headers.get("content-type") || "image/png";
      }
      usedBackend = "flux_rest";
      usedModel = req.model || "flux";
    } else {
      // OpenAI / OpenAI-compatible `/v1/images/generations`
      const prov = pickProviderForMedia(settings, "openai", req.providerId);
      const baseUrl = req.localEndpoint || prov?.baseUrl || "https://api.openai.com/v1";
      const apiKey = req.customApiKey || prov?.apiKey || "";
      const built = buildOpenAiImageRequest(req, baseUrl, apiKey);
      const res = await this.http.fetch(built.url, { method: "POST", headers: built.headers, body: JSON.stringify(built.body) }, 120_000);
      if (!res.ok) throw new Error(`Images API HTTP ${res.status}: ${(await res.text()).slice(0, 280)}`);
      const json = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
      const first = json.data?.[0];
      if (first?.b64_json) {
        imageBuffer = Buffer.from(first.b64_json, "base64");
      } else if (first?.url) {
        const dl = await this.http.fetch(first.url, { method: "GET" }, 30_000);
        imageBuffer = Buffer.from(await dl.arrayBuffer());
        mimeType = dl.headers.get("content-type") || "image/png";
      }
      usedBackend = "openai";
      usedModel = req.model || "gpt-image-1";
    }

    if (!imageBuffer || imageBuffer.byteLength === 0) {
      throw new Error("Image provider returned an empty image payload.");
    }

    const ext = mimeType.includes("webp") ? "webp" : mimeType.includes("jpeg") || mimeType.includes("jpg") ? "jpg" : "png";
    const fileName = `${id}.${ext}`;
    const localPath = path.join(outDir, fileName);
    fs.writeFileSync(localPath, imageBuffer);

    const entry: GeneratedMediaEntry = {
      id,
      kind: "image",
      prompt: req.prompt,
      backend: usedBackend,
      model: usedModel,
      localPath,
      fileName,
      mimeType,
      sizeBytes: imageBuffer.byteLength,
      createdAt: Date.now(),
      aspectRatio: req.aspectRatio || "1:1",
      seed: req.seed,
      dataUrl: `data:${mimeType};base64,${imageBuffer.toString("base64")}`,
    };
    this.writeMetaSidecar(localPath, entry);
    return entry;
  }

  async generateVideo(
    req: VideoGenRequest,
    settings: AppSettings,
    workspaceDir: string | null,
    onProgress?: (p: VideoJobProgress) => void,
  ): Promise<GeneratedMediaEntry> {
    const jobId = `vid_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const backend = req.backend ?? "gemini";
    const outDir = resolveMediaStorageDir(workspaceDir, this.fallbackMediaDir, "videos");

    onProgress?.({ jobId, status: "queued", progressPct: 5, message: `Submitting video job (${backend})…` });

    let videoBuffer: Buffer | null = null;
    let mimeType = "video/mp4";
    const usedModel = req.model || (backend === "gemini" ? "veo-2.0-generate-001" : "video-gen");

    if (backend === "gemini" || backend === "auto") {
      const prov = pickProviderForMedia(settings, "gemini", req.providerId);
      const apiKey = req.customApiKey || prov?.apiKey || "";
      const base = (prov?.baseUrl || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
      if (!apiKey) throw new Error("Gemini API key required for Veo video generation (or choose a local/REST video endpoint).");

      const startRes = await this.http.fetch(
        `${base}/models/${encodeURIComponent(usedModel)}:predictLongRunning`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            instances: [{ prompt: req.prompt }],
            parameters: {
              aspectRatio: req.aspectRatio || "16:9",
              durationSeconds: req.durationSec || 5,
            },
          }),
        },
        30_000,
      );
      if (!startRes.ok) throw new Error(`Veo Video API HTTP ${startRes.status}: ${(await startRes.text()).slice(0, 280)}`);
      const op = (await startRes.json()) as { name?: string };
      if (!op.name) throw new Error("Veo API did not return an operation name.");

      const polled = await pollVideoJobStateMachine({
        maxAttempts: 48,
        intervalMs: 3_000,
        pollFn: async (attempt) => {
          const r = await this.http.fetch(`${base}/${op.name}`, { method: "GET", headers: { "x-goog-api-key": apiKey } }, 20_000);
          if (!r.ok) return { status: "error", progressPct: 0, error: `Poll HTTP ${r.status}` };
          const j = (await r.json()) as {
            done?: boolean;
            error?: { message?: string };
            response?: { generateVideoResponse?: { generatedSamples?: Array<{ video?: { uri?: string } }> } };
          };
          if (j.error?.message) return { status: "error", progressPct: 0, error: j.error.message };
          if (j.done) {
            const uri = j.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
            if (!uri) return { status: "error", progressPct: 100, error: "Completed without video URI" };
            return { status: "done", progressPct: 100, videoUrl: uri, mimeType: "video/mp4" };
          }
          return { status: "rendering", progressPct: Math.min(92, 10 + attempt * 4) };
        },
        onProgress: (step) => {
          onProgress?.({
            jobId,
            status: step.status === "done" ? "downloading" : step.status,
            progressPct: step.progressPct,
            message: step.status === "done" ? "Downloading rendered MP4…" : `Rendering video (${step.progressPct}%)…`,
          });
        },
      });

      if (polled.status !== "done" || !polled.videoUrl) {
        throw new Error(polled.error || "Video rendering failed");
      }
      const dl = await this.http.fetch(polled.videoUrl, { method: "GET", headers: { "x-goog-api-key": apiKey } }, 60_000);
      if (!dl.ok) throw new Error(`Video download HTTP ${dl.status}`);
      videoBuffer = Buffer.from(await dl.arrayBuffer());
    } else {
      // Generic REST async video adapter (Runway / Kling / Luma / fal.ai / Replicate / ComfyUI bridge)
      const endpoint = (req.localEndpoint || "").trim();
      if (!endpoint) throw new Error("Specify a video generation endpoint URL for custom REST / ComfyUI video backend.");
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (req.customApiKey) headers.Authorization = `Bearer ${req.customApiKey}`;
      const startRes = await this.http.fetch(
        endpoint,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            prompt: req.prompt,
            negative_prompt: req.negativePrompt,
            aspect_ratio: req.aspectRatio || "16:9",
            duration: req.durationSec || 5,
            model: usedModel,
            ...(typeof req.seed === "number" ? { seed: req.seed } : {}),
          }),
        },
        60_000,
      );
      if (!startRes.ok) throw new Error(`Video endpoint HTTP ${startRes.status}: ${(await startRes.text()).slice(0, 260)}`);
      const initJson = (await startRes.json()) as {
        video_url?: string;
        output?: string | string[];
        status_url?: string;
        urls?: { get?: string };
      };
      const directUrl =
        initJson.video_url ||
        (typeof initJson.output === "string" ? initJson.output : Array.isArray(initJson.output) ? initJson.output[0] : undefined);
      let finalVideoUrl = directUrl;

      const pollUrl = initJson.status_url || initJson.urls?.get;
      if (!finalVideoUrl && pollUrl) {
        const polled = await pollVideoJobStateMachine({
          maxAttempts: 48,
          intervalMs: 3_000,
          pollFn: async (attempt) => {
            const pr = await this.http.fetch(pollUrl, { method: "GET", headers }, 20_000);
            if (!pr.ok) return { status: "error", progressPct: 0, error: `Poll HTTP ${pr.status}` };
            const pj = (await pr.json()) as {
              status?: string;
              progress?: number;
              video_url?: string;
              output?: string | string[];
              error?: string;
            };
            const st = (pj.status || "").toLowerCase();
            if (st === "failed" || st === "error" || st === "canceled") {
              return { status: "error", progressPct: 0, error: pj.error || `Job ${st}` };
            }
            const url = pj.video_url || (typeof pj.output === "string" ? pj.output : Array.isArray(pj.output) ? pj.output[0] : undefined);
            if (url && (st === "succeeded" || st === "completed" || st === "done" || !st)) {
              return { status: "done", progressPct: 100, videoUrl: url };
            }
            return { status: "rendering", progressPct: pj.progress ?? Math.min(90, 12 + attempt * 4) };
          },
          onProgress: (step) => {
            onProgress?.({
              jobId,
              status: step.status === "done" ? "downloading" : step.status,
              progressPct: step.progressPct,
              message: `Rendering video (${step.progressPct}%)…`,
            });
          },
        });
        if (polled.status !== "done" || !polled.videoUrl) throw new Error(polled.error || "Video polling failed");
        finalVideoUrl = polled.videoUrl;
      }

      if (!finalVideoUrl) throw new Error("Video endpoint returned neither video_url nor status_url.");
      const dl = await this.http.fetch(finalVideoUrl, { method: "GET" }, 60_000);
      if (!dl.ok) throw new Error(`Video download HTTP ${dl.status}`);
      mimeType = dl.headers.get("content-type") || "video/mp4";
      videoBuffer = Buffer.from(await dl.arrayBuffer());
    }

    if (!videoBuffer || videoBuffer.byteLength === 0) {
      throw new Error("Video download returned empty file.");
    }

    const ext = mimeType.includes("webm") ? "webm" : "mp4";
    const fileName = `${jobId}.${ext}`;
    const localPath = path.join(outDir, fileName);
    fs.writeFileSync(localPath, videoBuffer);

    const entry: GeneratedMediaEntry = {
      id: jobId,
      kind: "video",
      prompt: req.prompt,
      backend,
      model: usedModel,
      localPath,
      fileName,
      mimeType,
      sizeBytes: videoBuffer.byteLength,
      createdAt: Date.now(),
      aspectRatio: req.aspectRatio || "16:9",
      seed: req.seed,
    };
    this.writeMetaSidecar(localPath, entry);
    onProgress?.({ jobId, status: "done", progressPct: 100, message: "Video saved", entry });
    return entry;
  }

  private writeMetaSidecar(mediaPath: string, entry: GeneratedMediaEntry): void {
    try {
      const { dataUrl: _d, ...meta } = entry;
      fs.writeFileSync(`${mediaPath}.json`, JSON.stringify(meta, null, 2), "utf8");
    } catch {
      // ignore metadata write errors
    }
  }

  listGenerated(workspaceDir: string | null): GeneratedMediaEntry[] {
    const dirs = [
      resolveMediaStorageDir(workspaceDir, this.fallbackMediaDir, "images"),
      resolveMediaStorageDir(workspaceDir, this.fallbackMediaDir, "videos"),
    ];
    const items: GeneratedMediaEntry[] = [];
    for (const d of dirs) {
      if (!fs.existsSync(d)) continue;
      for (const f of fs.readdirSync(d)) {
        if (f.endsWith(".json")) continue;
        const full = path.join(d, f);
        const ext = path.extname(f).toLowerCase();
        const isImg = [".png", ".jpg", ".jpeg", ".webp"].includes(ext);
        const isVid = [".mp4", ".webm"].includes(ext);
        if (!isImg && !isVid) continue;
        try {
          const stat = fs.statSync(full);
          const metaFile = `${full}.json`;
          let meta: Partial<GeneratedMediaEntry> = {};
          if (fs.existsSync(metaFile)) {
            meta = JSON.parse(fs.readFileSync(metaFile, "utf8")) as Partial<GeneratedMediaEntry>;
          }
          const mimeType =
            meta.mimeType ??
            (ext === ".webp"
              ? "image/webp"
              : ext === ".jpg" || ext === ".jpeg"
                ? "image/jpeg"
                : ext === ".webm"
                  ? "video/webm"
                  : ext === ".mp4"
                    ? "video/mp4"
                    : "image/png");
          let dataUrl: string | undefined;
          if (isImg && stat.size <= 4 * 1024 * 1024) {
            dataUrl = `data:${mimeType};base64,${fs.readFileSync(full).toString("base64")}`;
          }
          items.push({
            id: meta.id ?? path.basename(f, ext),
            kind: isVid ? "video" : "image",
            prompt: meta.prompt ?? f,
            backend: meta.backend ?? "local",
            model: meta.model ?? "unknown",
            localPath: full,
            fileName: f,
            mimeType,
            sizeBytes: stat.size,
            createdAt: meta.createdAt ?? stat.mtimeMs,
            aspectRatio: meta.aspectRatio,
            seed: meta.seed,
            dataUrl,
          });
        } catch {
          // skip unreadable entry
        }
      }
    }
    return items.sort((a, b) => b.createdAt - a.createdAt).slice(0, 60);
  }
}
