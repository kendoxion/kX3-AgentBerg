/**
 * Canonical per-model specifications, context windows, and API response parser.
 * Ported & unified from Android APK (`ModelFamily.kt` + `ModelInfoParser.kt`)
 * so Desktop and Android share exact model metadata, traits, and context limits.
 */

import type { ModelDescriptor } from "../types/settings";

export const DEEPSEEK_V4_CONTEXT_WINDOW = 1_048_576; // Exact 1024K (1M) tokens

const CONTEXT_KEYS = [
  "context_length",
  "context_window",
  "max_context_length",
  "inputTokenLimit",
  "max_model_len",
  "max_input_tokens",
  "contextLength",
  "context_size",
  "max_context_tokens",
  "context",
] as const;

const CONTEXT_LIMIT_KEYS = ["context", "context_length", "input"] as const;

function asPositiveInt(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val) && val >= 1024) {
    return Math.floor(val);
  }
  if (typeof val === "string" && /^\d+$/.test(val.trim())) {
    const n = Number.parseInt(val.trim(), 10);
    if (Number.isFinite(n) && n >= 1024) return n;
  }
  return undefined;
}

/**
 * Extracts context window length from any OpenAI / OpenRouter / Gemini / Anthropic /
 * vLLM / Ollama / custom provider JSON model object (ported from APK ModelInfoParser.kt).
 */
export function extractApiContextWindow(raw?: Record<string, unknown> | null): number | undefined {
  if (!raw) return undefined;
  for (const key of CONTEXT_KEYS) {
    const n = asPositiveInt(raw[key]);
    if (n) return n;
  }
  const topProv = raw.top_provider as Record<string, unknown> | undefined;
  if (topProv) {
    const n = asPositiveInt(topProv.context_length ?? topProv.context_window);
    if (n) return n;
  }
  const limits = (raw.limit ?? raw.limits) as Record<string, unknown> | undefined;
  if (limits) {
    for (const key of CONTEXT_LIMIT_KEYS) {
      const n = asPositiveInt(limits[key]);
      if (n) return n;
    }
  }
  return undefined;
}

/**
 * Returns the verified canonical context window for known model families when
 * an API omits `context_length` or returns a generic default.
 */
export function inferKnownContextWindow(modelId: string): number | undefined {
  const id = modelId.toLowerCase().trim();
  if (!id) return undefined;

  // DeepSeek V4 / V4.1 / Flash (exact 1,048,576 = 1024K / 1M tokens)
  if (
    /deepseek[-_.\s]?v?4(?:\.\d+)?/i.test(id) ||
    /deepseek[-_.\s]?flash/i.test(id)
  ) {
    return DEEPSEEK_V4_CONTEXT_WINDOW;
  }
  // DeepSeek V3 / R1 / Chat / Reasoner (128K)
  if (/deepseek[-_.]?(v3|r1|chat|reasoner|coder)/.test(id)) {
    return 131_072;
  }

  // Google Gemini families
  if (/gemini[-_.]?1\.5[-_.]?pro/.test(id)) return 2_097_152;
  if (/gemini[-_.]?(2|3|4|1\.5|flash|pro|carbon|neon|hydrogen)/.test(id)) return 1_048_576;
  if (/gemma[-_.]?[3-9]/.test(id)) return 131_072;

  // Anthropic Claude families
  if (/claude[-_.]?(opus|sonnet|haiku|fable)[-_.]?5|claude.*[-_.]1m\b/.test(id)) return 1_000_000;
  if (/claude[-_.]?(opus|sonnet|haiku)?[-_.]?(3|4)/.test(id)) return 200_000;

  // OpenAI GPT / o-series
  if (/gpt[-_.]?4\.1\b/.test(id)) return 1_048_576;
  if (/gpt[-_.]?6\.1[-_.]?terra/.test(id)) return 400_000;
  if (/gpt[-_.]?6[-_.]?luna/.test(id)) return 262_144;
  if (/gpt[-_.]?6/.test(id)) return 1_048_576;
  if (/gpt[-_.]?5/.test(id)) return 400_000;
  if (/(?<![a-z0-9])o[134](?![0-9])/.test(id)) return 200_000;
  if (/gpt[-_.]?4o|gpt[-_.]?4[-_.]?turbo/.test(id)) return 128_000;

  // Meta Llama 4 / 3
  if (/llama[-_.]?4[-_.]?scout/.test(id)) return 10_000_000;
  if (/llama[-_.]?4/.test(id)) return 1_048_576;
  if (/llama[-_.]?3\.[1-9]/.test(id)) return 131_072;

  // Moonshot Kimi / Qwen / xAI Grok / Z.ai GLM / Mistral / Perplexity
  if (/kimi[-_.]?k2/.test(id)) return 262_144;
  if (/qwen[-_.]?3/.test(id)) return 262_144;
  if (/qwen[-_.]?2\.5|qwq|qvq/.test(id)) return 131_072;
  if (/grok[-_.]?[4-9]/.test(id)) return 256_000;
  if (/grok[-_.]?3/.test(id)) return 131_072;
  if (/glm[-_.]?(4\.[5-9]|[5-9])/.test(id)) return 200_000;
  if (/glm[-_.]?4/.test(id)) return 128_000;
  if (/devstral|codestral|mistral[-_.]?(large|medium|small)[-_.]?3/.test(id)) return 256_000;
  if (/sonar[-_.]?(deep|pro|reasoning)/.test(id)) return 200_000;
  if (/sonar/.test(id)) return 128_000;

  return undefined;
}

/**
 * Resolves the exact context window for any model using priority:
 *  1. User explicit override (`settings.chat.contextWindows[modelId]`)
 *  2. Verified canonical context window for flagship models when API value is missing/undercounted
 *  3. Provider API reported `contextWindow`
 *  4. Safe fallback (`128_000`)
 */
export function resolveModelContextWindow(params: {
  modelId?: string | null;
  apiContextWindow?: number | null;
  userOverrides?: Record<string, number> | null;
}): number {
  const id = params.modelId?.trim() ?? "";
  if (id && params.userOverrides?.[id] && params.userOverrides[id] >= 1024) {
    return params.userOverrides[id];
  }
  const known = id ? inferKnownContextWindow(id) : undefined;
  const apiWin = params.apiContextWindow && params.apiContextWindow >= 1024 ? params.apiContextWindow : undefined;

  // DeepSeek-V4.1-Flash-1214 / DeepSeek-V4 always have 1,048,576 tokens even if a proxy omits or rounds to 128K
  if (known === DEEPSEEK_V4_CONTEXT_WINDOW && (!apiWin || apiWin < 512_000 || apiWin === 1_000_000)) {
    return DEEPSEEK_V4_CONTEXT_WINDOW;
  }
  return apiWin ?? known ?? 128_000;
}

/**
 * Formats a context window cleanly for UI badges (e.g. `1024K` for 1,048,576, `1M` for 1,000,000, `200K`, `128K`).
 */
export function formatContextWindowLabel(tokens?: number | null): string {
  if (!tokens || tokens <= 0) return "";
  if (tokens === 1_048_576) return "1024K";
  if (tokens >= 1_048_576 && tokens % 1_048_576 === 0) return `${tokens / 1_048_576}M`;
  if (tokens >= 1_000_000 && tokens % 1_000_000 === 0) return `${tokens / 1_000_000}M`;
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  return `${Math.round(tokens / 1024) === 128 && tokens === 131_072 ? 128 : Math.round(tokens / 1000)}K`;
}

/**
 * Accurate model capability inference unified with Android APK `ModelHeuristics` (`ModelFamily.kt`).
 */
export function inferModelTraits(
  id: string,
  raw?: Record<string, unknown> | null,
): Pick<ModelDescriptor, "vision" | "reasoning" | "imageOutput" | "videoOutput" | "webSearch" | "contextWindow"> {
  const lower = id.toLowerCase();
  const caps = raw?.capabilities as Record<string, unknown> | undefined;
  const arch = raw?.architecture as Record<string, unknown> | undefined;
  const inputMods = Array.isArray(arch?.input_modalities)
    ? (arch.input_modalities as unknown[]).map((x) => String(x).toLowerCase())
    : [];
  const outputMods = Array.isArray(arch?.output_modalities)
    ? (arch.output_modalities as unknown[]).map((x) => String(x).toLowerCase())
    : [];

  const heuristicImageOnly =
    /dall-e|imagen|(?<![a-z])flux|seedream|stable-diffusion|sdxl|sd3|midjourney|recraft|ideogram|cogview|hidream|qwen-image(?!-edit)|hunyuan-image|kolors/.test(
      lower,
    );
  const heuristicImageOutput =
    heuristicImageOnly ||
    /nano-banana|gemini-[0-9.]+-(flash|pro)-image|gpt-image|gpt-[0-9.]+-image|muse-image|grok-[0-9.]*-?image|qwen-image-edit/.test(
      lower,
    );
  const heuristicVideoOutput = /veo|sora|kling|runway|luma|wan2|seedance|hunyuan-video/.test(lower);
  const heuristicReasoning =
    !heuristicImageOnly &&
    /(?<![a-z0-9])o[134](?![0-9])|gpt-5|gpt-6|astra|sol|gpt-oss|thinking|reason|(?<![a-z0-9])r1(?![0-9])|qwq|qvq|magistral|claude-(3[.-]7|opus-4|sonnet-4|haiku-4|(opus|sonnet|haiku|fable)-[5-9]|[4-9])|gemini-(2\.5|[3-9])|carbon|neon|grok-(3-mini|[4-9])|kimi-k2[.-]?(5|thinking)|glm-(4\.[5-9]|[5-9])|qwen3|qwen-?[4-9]|deepseek-(v3\.[1-9]|v[4-9]|flash)|minimax-m|nemotron.*(super|ultra|nano)|mimo|step-?3|seed-?[1-9]|phi-4-(mini-)?reasoning/.test(
      lower,
    );
  const heuristicVision =
    /gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-5|gpt-6|(?<![a-z0-9])o[34](?![0-9])|claude-(3|sonnet|opus|haiku|fable|[4-9])|gemini|gemma-?[3-9]|llama-?4|llama-3\.2-.*vision|pixtral|mistral-(small|medium)-3|(?<![a-z])vl(?![a-z])|vision|qvq|omni|kimi-k2\.5|grok-[4-9]|glm-[0-9.]+v|deepseek-v?4|deepseek-flash|sonar|minimax-(m2\.5|vl)|phi-4-multimodal/.test(
      lower,
    );
  const heuristicWebSearch = /\b(sonar|perplexity|kx3\/auto)\b/.test(lower);

  const apiContext = extractApiContextWindow(raw);
  const contextWindow = resolveModelContextWindow({ modelId: id, apiContextWindow: apiContext });

  return {
    contextWindow,
    vision:
      typeof caps?.vision === "boolean"
        ? caps.vision
        : inputMods.length > 0
          ? inputMods.includes("image")
          : heuristicVision,
    reasoning:
      typeof caps?.reasoning === "boolean"
        ? caps.reasoning
        : typeof caps?.thinking === "boolean"
          ? caps.thinking
          : heuristicReasoning,
    imageOutput:
      typeof caps?.image_generation === "boolean"
        ? caps.image_generation
        : outputMods.length > 0
          ? outputMods.includes("image")
          : heuristicImageOutput,
    videoOutput: heuristicVideoOutput,
    webSearch: typeof caps?.web_search === "boolean" ? caps.web_search : heuristicWebSearch,
  };
}
