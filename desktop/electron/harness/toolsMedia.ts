import type { AgentTool } from "./toolRegistry";
import type { MediaAspectRatio, MediaBackendKind, MediaGenClient, VideoJobProgress } from "../llm/mediaGenClient";

export function createMediaTools(opts: {
  media: MediaGenClient;
  onVideoProgress?: (progress: VideoJobProgress) => void;
}): AgentTool[] {
  return [
    {
      spec: {
        name: "generate_image",
        description:
          "Generate an image using OpenAI (gpt-image-1/dall-e-3), Gemini/Imagen, OpenRouter, Flux REST, or local A1111/ComfyUI and save it into <workspace>/generated/images/.",
        parameters: {
          type: "object",
          properties: {
            prompt: { type: "string", description: "Detailed visual generation prompt." },
            negative_prompt: { type: "string", description: "Optional elements to avoid (used by local A1111/ComfyUI/Imagen)." },
            backend: {
              type: "string",
              enum: ["auto", "openai", "gemini", "openrouter", "flux_rest", "a1111", "comfyui"],
              description: "Backend adapter (default auto).",
            },
            model: { type: "string", description: "Optional explicit image model ID." },
            aspect_ratio: { type: "string", enum: ["1:1", "16:9", "9:16", "4:3", "3:4"] },
            seed: { type: "number" },
            style_preset: { type: "string" },
            local_endpoint: { type: "string", description: "Optional custom/local endpoint URL (e.g. http://127.0.0.1:7860)." },
          },
          required: ["prompt"],
        },
      },
      defaultPermission: "ASK",
      readOnly: false,
      timeoutMs: 180_000,
      async execute(args, ctx) {
        const prompt = String(args.prompt ?? "").trim();
        if (!prompt) return { isError: true, output: "Missing prompt" };
        const entry = await opts.media.generateImage(
          {
            prompt,
            negativePrompt: typeof args.negative_prompt === "string" ? args.negative_prompt : undefined,
            backend: (args.backend as MediaBackendKind | undefined) ?? "auto",
            model: typeof args.model === "string" ? args.model : undefined,
            aspectRatio: (args.aspect_ratio as MediaAspectRatio | undefined) ?? "1:1",
            seed: typeof args.seed === "number" ? args.seed : undefined,
            stylePreset: typeof args.style_preset === "string" ? args.style_preset : undefined,
            localEndpoint: typeof args.local_endpoint === "string" ? args.local_endpoint : undefined,
          },
          ctx.settings,
          ctx.workspaceRoot,
        );
        return {
          output: `Generated image (${entry.backend}/${entry.model}, ${entry.sizeBytes} bytes) saved to: ${entry.localPath}`,
          images: entry.dataUrl ? [entry.dataUrl] : undefined,
        };
      },
    },
    {
      spec: {
        name: "edit_image",
        description:
          "Edit or restyle an existing local image file using image-to-image (A1111/Forge img2img or compatible image backend).",
        parameters: {
          type: "object",
          properties: {
            reference_image_path: { type: "string", description: "Absolute or workspace-relative path to source image." },
            prompt: { type: "string", description: "Requested edit or restyle prompt." },
            backend: { type: "string", enum: ["auto", "a1111", "openai", "gemini", "comfyui"] },
            aspect_ratio: { type: "string", enum: ["1:1", "16:9", "9:16", "4:3", "3:4"] },
            local_endpoint: { type: "string" },
          },
          required: ["reference_image_path", "prompt"],
        },
      },
      defaultPermission: "ASK",
      readOnly: false,
      timeoutMs: 180_000,
      async execute(args, ctx) {
        const refPath = String(args.reference_image_path ?? "").trim();
        const prompt = String(args.prompt ?? "").trim();
        if (!refPath || !prompt) return { isError: true, output: "Missing reference_image_path or prompt" };
        const entry = await opts.media.generateImage(
          {
            prompt,
            referenceImagePath: refPath,
            backend: (args.backend as MediaBackendKind | undefined) ?? "a1111",
            aspectRatio: (args.aspect_ratio as MediaAspectRatio | undefined) ?? "1:1",
            localEndpoint: typeof args.local_endpoint === "string" ? args.local_endpoint : undefined,
          },
          ctx.settings,
          ctx.workspaceRoot,
        );
        return {
          output: `Edited image saved to: ${entry.localPath} (${entry.sizeBytes} bytes)`,
          images: entry.dataUrl ? [entry.dataUrl] : undefined,
        };
      },
    },
    {
      spec: {
        name: "generate_video",
        description:
          "Generate a short video clip via Veo/Gemini Video API or configured Runway/Kling/Luma/fal/ComfyUI REST endpoint, poll progress until ready, and save MP4/WebM into <workspace>/generated/videos/.",
        parameters: {
          type: "object",
          properties: {
            prompt: { type: "string", description: "Cinematic video prompt describing subject, camera motion, lighting." },
            backend: { type: "string", enum: ["gemini", "runway_rest", "comfyui"] },
            model: { type: "string" },
            aspect_ratio: { type: "string", enum: ["16:9", "9:16", "1:1"] },
            duration_sec: { type: "number", description: "Clip duration in seconds (default 5)." },
            local_endpoint: { type: "string", description: "Optional REST endpoint URL for custom/local video generation." },
          },
          required: ["prompt"],
        },
      },
      defaultPermission: "ASK",
      readOnly: false,
      timeoutMs: 240_000,
      async execute(args, ctx) {
        const prompt = String(args.prompt ?? "").trim();
        if (!prompt) return { isError: true, output: "Missing prompt" };
        const entry = await opts.media.generateVideo(
          {
            prompt,
            backend: (args.backend as MediaBackendKind | undefined) ?? "gemini",
            model: typeof args.model === "string" ? args.model : undefined,
            aspectRatio: (args.aspect_ratio as MediaAspectRatio | undefined) ?? "16:9",
            durationSec: typeof args.duration_sec === "number" ? args.duration_sec : 5,
            localEndpoint: typeof args.local_endpoint === "string" ? args.local_endpoint : undefined,
          },
          ctx.settings,
          ctx.workspaceRoot,
          opts.onVideoProgress,
        );
        return {
          output: `Generated video (${entry.backend}/${entry.model}, ${entry.sizeBytes} bytes) saved to: ${entry.localPath}`,
        };
      },
    },
  ];
}
