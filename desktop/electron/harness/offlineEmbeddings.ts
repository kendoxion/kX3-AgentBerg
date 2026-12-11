import type { MemorySettings } from "../../shared/types/settings";
import { HttpPool, TIMEOUT_STATUS_MS } from "../llm/httpPool";

const FALLBACK_DIM = 192;

/**
 * Deterministic hashed char-trigram + word-token embedding fallback (instant, zero network,
 * multilingual Latin + Cyrillic) when ONNX model hasn't been downloaded yet.
 */
export function computeLocalHashEmbedding(text: string): number[] {
  const vec = new Float64Array(FALLBACK_DIM);
  const clean = text.toLowerCase().replace(/\s+/g, " ").trim();
  const words = clean.split(/[^a-z0-9а-яёіїєґ]+/i).filter((w) => w.length >= 2);

  const addFeature = (feat: string, weight: number) => {
    let h = 2166136261;
    for (let i = 0; i < feat.length; i++) {
      h ^= feat.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % FALLBACK_DIM;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (const w of words) {
    addFeature(`w:${w}`, 2.0);
    for (let i = 0; i <= w.length - 3; i++) {
      addFeature(`g:${w.slice(i, i + 3)}`, 1.0);
    }
  }

  let norm = 0;
  for (let i = 0; i < FALLBACK_DIM; i++) norm += vec[i] * vec[i];
  const denom = Math.sqrt(norm) || 1;
  return Array.from(vec, (v) => v / denom);
}

export class EmbeddingService {
  private onnxPipeline: ((text: string, opts: { pooling: string; normalize: boolean }) => Promise<{ data: Float32Array }>) | null = null;
  private onnxFailed = false;

  constructor(
    private readonly http: HttpPool,
    private readonly modelsCacheDir: string,
  ) {}

  async embed(text: string, settings: MemorySettings): Promise<{ vector: number[]; model: string } | null> {
    if (settings.embeddingKind === "OFF") return null;

    if (settings.embeddingKind === "LOCAL_ONNX") {
      const onnxVec = await this.tryOnnxEmbed(text);
      if (onnxVec) return { vector: onnxVec, model: "local:all-MiniLM-L6-v2" };
      return { vector: computeLocalHashEmbedding(text), model: "local:trigram-192" };
    }

    if (settings.embeddingKind === "GEMINI" && settings.embeddingApiKey) {
      const model = settings.embeddingModel || "gemini-embedding-001";
      const base = (settings.embeddingBaseUrl || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
      const res = await this.http.fetchWithTimeout(`${base}/models/${encodeURIComponent(model)}:embedContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": settings.embeddingApiKey },
        body: JSON.stringify({ content: { parts: [{ text }] } }),
        timeoutMs: TIMEOUT_STATUS_MS,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { embedding?: { values?: number[] } };
      return data.embedding?.values ? { vector: data.embedding.values, model: `GEMINI:${model}` } : null;
    }

    if (settings.embeddingKind === "OPENAI" && settings.embeddingApiKey && settings.embeddingBaseUrl) {
      const model = settings.embeddingModel || "text-embedding-3-small";
      const base = settings.embeddingBaseUrl.replace(/\/+$/, "").replace(/\/embeddings$/, "");
      const res = await this.http.fetchWithTimeout(`${base}/embeddings`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.embeddingApiKey}` },
        body: JSON.stringify({ model, input: text }),
        timeoutMs: TIMEOUT_STATUS_MS,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
      const vec = data.data?.[0]?.embedding;
      return vec ? { vector: vec, model: `OPENAI:${model}` } : null;
    }

    return null;
  }

  private async tryOnnxEmbed(text: string): Promise<number[] | null> {
    if (this.onnxFailed) return null;
    try {
      if (!this.onnxPipeline) {
        const tf = await import("@huggingface/transformers");
        tf.env.cacheDir = this.modelsCacheDir;
        tf.env.allowLocalModels = true;
        // Only load if already cached locally OR download cleanly on demand
        this.onnxPipeline = (await tf.pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2")) as unknown as typeof this.onnxPipeline;
      }
      if (!this.onnxPipeline) return null;
      const out = await this.onnxPipeline(text.slice(0, 2000), { pooling: "mean", normalize: true });
      return Array.from(out.data);
    } catch {
      this.onnxFailed = true;
      return null;
    }
  }
}
