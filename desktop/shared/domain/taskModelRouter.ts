import type { HarnessMode } from "../types/entities";
import type { AppSettings, ModelDescriptor, ModelPolicyKind, ModelTaskStrength } from "../types/settings";

export type TaskCategory =
  | "ultra_coding"
  | "architecture_reasoning"
  | "debug_trace"
  | "frontend_3d_ui"
  | "uncensored_creative"
  | "vision_analysis"
  | "image_generation"
  | "video_generation"
  | "fast_qa";

export interface TaskClassification {
  category: TaskCategory;
  labelEn: string;
  labelRu: string;
  preferredStrengths: ModelTaskStrength[];
  preferUncensored?: boolean;
}

export interface RankedModelCandidate {
  providerId: string;
  providerName: string;
  model: ModelDescriptor;
  score: number;
  reason: string;
}

const UNCENSORED_PATTERN =
  /(dolphin|venice|uncensored|abliterated|unfiltered|hermes|mythomax|midnight|euryale|rogue|darkidol|wizardlm-uncensored|nous|lumimaid|magnum|eva-|command-r-plus-uncensored|lorablated|heretic)/i;

export function inferModelPolicy(modelId: string, baseUrl?: string, override?: ModelPolicyKind): ModelPolicyKind {
  if (override) return override;
  const lowerUrl = (baseUrl ?? "").toLowerCase();
  if (
    lowerUrl.startsWith("local://") ||
    modelId.toLowerCase().startsWith("local/") ||
    lowerUrl.includes("127.0.0.1") ||
    lowerUrl.includes("localhost") ||
    lowerUrl.includes(":11434") ||
    lowerUrl.includes(":1234") ||
    lowerUrl.includes(":8080") ||
    lowerUrl.includes(":8000") ||
    lowerUrl.includes(":5000") ||
    lowerUrl.includes(":5001")
  ) {
    return "local";
  }
  if (UNCENSORED_PATTERN.test(modelId) || lowerUrl.includes("venice.ai") || lowerUrl.includes("featherless")) {
    return "uncensored";
  }
  return "censored";
}

export function inferVendorKey(modelId: string, providerName = "", format = ""): string {
  const s = `${modelId} ${providerName} ${format}`.toLowerCase();
  if (s.includes("anthropic") || s.includes("claude")) return "anthropic";
  if (s.includes("deepseek")) return "deepseek";
  if (s.includes("gemini")) return "gemini";
  if (s.includes("gemma")) return "gemma";
  if (s.includes("openai") || /\b(gpt-|o1|o3|o4|codex)\b/.test(s)) return "openai";
  if (s.includes("xai") || s.includes("grok")) return "xai";
  if (s.includes("qwen") || s.includes("qwq")) return "qwen";
  if (s.includes("llama") || s.includes("meta")) return "meta";
  if (s.includes("mistral") || s.includes("mixtral") || s.includes("codestral") || s.includes("devstral")) return "mistral";
  if (s.includes("moonshot") || s.includes("kimi")) return "moonshot";
  if (s.includes("perplexity") || s.includes("sonar")) return "perplexity";
  if (s.includes("nvidia") || s.includes("nemotron")) return "nvidia";
  if (s.includes("minimax")) return "minimax";
  if (s.includes("cohere") || s.includes("command")) return "cohere";
  if (s.includes("glm") || s.includes("zhipu") || s.includes("zai")) return "zai";
  if (s.includes("stepfun") || s.includes("step-")) return "stepfun";
  if (s.includes("doubao") || s.includes("bytedance") || s.includes("seed")) return "bytedance";
  if (s.includes("phi-") || s.includes("microsoft")) return "microsoft";
  return "openai";
}

export function inferTaskStrengths(modelId: string, traits: Partial<ModelDescriptor>): ModelTaskStrength[] {
  const lower = modelId.toLowerCase();
  const out = new Set<ModelTaskStrength>();

  if (
    traits.reasoning ||
    /(reasoner|r1|o1|o3|o4|thinking|opus|sonnet-4|sonnet-5|fable|mythos|gpt-6|astra|sol|deepseek-v4|deepseek-flash|gemini-2\.5-pro|gemini-3|gemini-4|carbon|neon|qwq|kimi-k2)/.test(
      lower,
    )
  ) {
    out.add("reasoning");
  }
  if (
    /(coder|codex|sonnet|opus|fable|deepseek|gpt-4\.1|gpt-5|gpt-6|astra|sol|terra|qwen.*coder|devstral|codestral|gemini-2\.5-pro|gemini-3|gemini-4|carbon|neon|hydrogen|o3|o4)/.test(
      lower,
    )
  ) {
    out.add("coding");
  }
  if (
    traits.vision ||
    /(vision|vl|gpt-4o|gpt-5|gpt-6|claude-3|claude-4|claude-5|opus-5|sonnet-5|haiku-5|fable|deepseek-v4|deepseek-flash|gemini|sonar|pixtral)/.test(
      lower,
    )
  ) {
    out.add("vision");
  }
  if (traits.imageOutput || /(dall-e|gpt-image|imagen|flux|sdxl|stable-diffusion|midjourney|image-gen)/.test(lower)) {
    out.add("image");
  }
  if (/(veo|sora|kling|runway|luma|video|wan2|hunyuan-video|cogvideo)/.test(lower)) {
    out.add("video");
  }
  if (/(flash|mini|haiku|nano|luna|hydrogen|instant|turbo|8b|7b|3b|deepseek-chat|grok-3-mini|llama-3\.3)/.test(lower)) {
    out.add("fast");
  }
  if (
    (traits.contextWindow ?? 0) >= 128_000 ||
    /(gemini|claude|gpt-4\.1|gpt-5|gpt-6|deepseek|kimi|qwen3)/.test(lower)
  ) {
    out.add("long_context");
  }
  if (UNCENSORED_PATTERN.test(lower) || /(creative|roleplay|story|opus|sonnet|fable|gpt-4\.5|gpt-6|grok|mistral-large)/.test(lower)) {
    out.add("creative");
  }
  return Array.from(out);
}

/**
 * Deterministic <2ms zero-LLM-latency task classifier for automatic model routing.
 */
export function classifyTaskPrompt(
  prompt: string,
  opts: { harnessMode?: HarnessMode; hasImages?: boolean } = {},
): TaskClassification {
  const text = prompt.trim();
  const lower = text.toLowerCase();

  if (/(generate|create|make|render|сгенер|нарисуй|сделай)\s+.*(video|clip|animation mp4|видео|ролик|клип)/i.test(lower)) {
    return { category: "video_generation", labelEn: "Video Gen", labelRu: "Видео", preferredStrengths: ["video", "creative"] };
  }
  if (/(generate|create|draw|render|нарисуй|сгенерируй|картинк|изображен).*(image|picture|photo|logo|banner|art|иллюстр|арт|баннер|логотип)/i.test(lower)) {
    return { category: "image_generation", labelEn: "Image Gen", labelRu: "Изображения", preferredStrengths: ["image", "vision"] };
  }
  if (opts.hasImages || /(screenshot|image attached|look at this picture|на скрине|на картинке|скриншот)/i.test(lower)) {
    return { category: "vision_analysis", labelEn: "Vision", labelRu: "Зрение", preferredStrengths: ["vision", "reasoning"] };
  }
  if (opts.harnessMode === "design_3d" || /(three\.js|webgl|shader|3d scene|3д|лендинг|landing page|framer|gsap|clone design|дизайн|ui kit|css animation)/i.test(lower)) {
    return { category: "frontend_3d_ui", labelEn: "3D & UI", labelRu: "3D и UI", preferredStrengths: ["coding", "creative", "vision"] };
  }
  if (opts.harnessMode === "debug" || /(stack trace|traceback|exception|segfault|error:|typeerror|crash|баг|ошибка|исправь падение|fix bug)/i.test(lower)) {
    return { category: "debug_trace", labelEn: "Debug", labelRu: "Отладка", preferredStrengths: ["coding", "reasoning"] };
  }
  if (opts.harnessMode === "ultra_codex" || opts.harnessMode === "build" || /(refactor|implement|write code|typescript|rust|c\+\+|python|electron|function|class|api endpoint|реализуй|напиши код|рефакторинг|перепиши)/i.test(lower)) {
    return { category: "ultra_coding", labelEn: "Coding", labelRu: "Кодинг", preferredStrengths: ["coding", "reasoning"] };
  }
  if (opts.harnessMode === "plan" || /(architecture|design doc|prove|math|theorem|algorithm|trade-off|план|архитектур|докажи|анализ)/i.test(lower)) {
    return { category: "architecture_reasoning", labelEn: "Reasoning", labelRu: "Анализ", preferredStrengths: ["reasoning", "long_context"] };
  }
  if (/(uncensored|unfiltered|roleplay|creative story|анцензур|без цензуры|ролеплей|рассказ)/i.test(lower)) {
    return {
      category: "uncensored_creative",
      labelEn: "Uncensored",
      labelRu: "Без фильтров",
      preferredStrengths: ["creative", "fast"],
      preferUncensored: true,
    };
  }
  return { category: "fast_qa", labelEn: "Fast Q&A", labelRu: "Быстрый ответ", preferredStrengths: ["fast", "coding"] };
}

export function rankModelsForTask(
  settings: AppSettings,
  modelsByProvider: Record<string, ModelDescriptor[]>,
  classification: TaskClassification,
  policyFilter: "all" | ModelPolicyKind = "all",
): RankedModelCandidate[] {
  const favorites = new Set((settings.favoriteModels ?? []).map((f) => `${f.providerId}::${f.modelId}`));
  const overrides = settings.chat.modelPolicyOverrides ?? {};
  const candidates: RankedModelCandidate[] = [];

  for (const prov of settings.providers) {
    const isLocal = prov.format === "LOCAL_GGUF" || inferModelPolicy("", prov.baseUrl) === "local";
    const hasAuth = Boolean(prov.apiKey.trim() || prov.chatGptAuth?.accessToken || isLocal || prov.id === "kx3ag-cloud-gateway");
    if (!hasAuth) continue;

    const list = modelsByProvider[prov.id] ?? [];
    for (const model of list) {
      const policy = model.policy ?? inferModelPolicy(model.id, prov.baseUrl, overrides[`${prov.id}::${model.id}`]);
      if (policyFilter !== "all" && policy !== policyFilter) continue;

      const strengths = model.taskStrengths ?? inferTaskStrengths(model.id, model);
      let score = 10;
      const reasons: string[] = [];

      classification.preferredStrengths.forEach((st, idx) => {
        if (strengths.includes(st)) {
          score += idx === 0 ? 35 : 20;
          reasons.push(st);
        }
      });

      if (classification.preferUncensored && (policy === "uncensored" || policy === "local")) {
        score += 40;
        reasons.push(policy);
      }

      if (favorites.has(`${prov.id}::${model.id}`)) {
        score += 12;
        reasons.push("favorite");
      }

      if (model.healthStatus === "working") score += 10;
      else if (model.healthStatus === "repaired") score += 6;
      else if (model.healthStatus === "degraded") score -= 30;

      if (typeof model.ttftMs === "number" && model.ttftMs > 0) {
        if (model.ttftMs < 600) score += 8;
        else if (model.ttftMs > 3500) score -= 5;
      }

      candidates.push({
        providerId: prov.id,
        providerName: prov.name,
        model: { ...model, policy, taskStrengths: strengths },
        score,
        reason: reasons.join(", ") || "available",
      });
    }
  }

  return candidates.sort((a, b) => b.score - a.score);
}

export function pickBestModelForPrompt(
  prompt: string,
  settings: AppSettings,
  modelsByProvider: Record<string, ModelDescriptor[]>,
  opts: { harnessMode?: HarnessMode; hasImages?: boolean; policyFilter?: "all" | ModelPolicyKind } = {},
): { classification: TaskClassification; pick: RankedModelCandidate | null } {
  const classification = classifyTaskPrompt(prompt, opts);
  const ranked = rankModelsForTask(settings, modelsByProvider, classification, opts.policyFilter ?? "all");
  return { classification, pick: ranked[0] ?? null };
}
