import type { CuratedGgufModel, HfGgufFile, HfRepoSummary } from "../../shared/types/settings";
import type { HttpPool } from "../llm/httpPool";
import { computeEstimatedRamMb, inferQuantFromFileName } from "./ggufHeaderReader";

const API_BASE = "https://huggingface.co/api";
const SPLIT_SHARD_REGEX = /-\d{5}-of-\d{5}\.gguf$/i;
const HF_URL_REGEX = /^https?:\/\/(?:www\.)?huggingface\.co\/([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)/i;
const DIRECT_REPO_REGEX = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

export const CURATED_DESKTOP_GGUF_MODELS: CuratedGgufModel[] = [
  {
    id: "qwen2.5-1.5b-q4km",
    displayName: "Qwen 2.5 1.5B Instruct",
    repoId: "Qwen/Qwen2.5-1.5B-Instruct-GGUF",
    fileName: "qwen2.5-1.5b-instruct-q4_k_m.gguf",
    sizeMb: 1117,
    minRamGb: 4,
    quantization: "Q4_K_M",
    badge: "FAST",
    tagline: "Ultra-fast starter (~1.1 GB) with strong Russian/English and instant CPU/GPU inference",
    downloadUrl: "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf?download=true",
  },
  {
    id: "qwen2.5-7b-q4km",
    displayName: "Qwen 2.5 7B Instruct",
    repoId: "bartowski/Qwen2.5-7B-Instruct-GGUF",
    fileName: "Qwen2.5-7B-Instruct-Q4_K_M.gguf",
    sizeMb: 4683,
    minRamGb: 8,
    quantization: "Q4_K_M",
    badge: "RECOMMENDED",
    tagline: "Best all-round PC offline model: crisp multilingual chat, analysis & native tool calls",
    downloadUrl: "https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/main/Qwen2.5-7B-Instruct-Q4_K_M.gguf?download=true",
  },
  {
    id: "qwen2.5-coder-7b-q4km",
    displayName: "Qwen 2.5 Coder 7B Instruct",
    repoId: "Qwen/Qwen2.5-Coder-7B-Instruct-GGUF",
    fileName: "qwen2.5-coder-7b-instruct-q4_k_m.gguf",
    sizeMb: 4683,
    minRamGb: 8,
    quantization: "Q4_K_M",
    badge: "CODE",
    tagline: "Dedicated offline coding specialist for TypeScript, Python, Rust, C++ & repo refactors",
    downloadUrl: "https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/main/qwen2.5-coder-7b-instruct-q4_k_m.gguf?download=true",
  },
  {
    id: "deepseek-r1-7b-q4km",
    displayName: "DeepSeek-R1-Distill-Qwen 7B",
    repoId: "bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF",
    fileName: "DeepSeek-R1-Distill-Qwen-7B-Q4_K_M.gguf",
    sizeMb: 4683,
    minRamGb: 8,
    quantization: "Q4_K_M",
    badge: "REASONING",
    tagline: "Full offline chain-of-thought reasoning (<think>) for math, debugging & architecture",
    downloadUrl: "https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-7B-Q4_K_M.gguf?download=true",
    thinkingCapable: true,
  },
  {
    id: "llama-3.2-3b-q4km",
    displayName: "Llama 3.2 3B Instruct",
    repoId: "bartowski/Llama-3.2-3B-Instruct-GGUF",
    fileName: "Llama-3.2-3B-Instruct-Q4_K_M.gguf",
    sizeMb: 2019,
    minRamGb: 6,
    quantization: "Q4_K_M",
    badge: "COMPACT",
    tagline: "Meta Llama 3.2 3B (~2.0 GB) — snappy responses on integrated GPUs & laptops",
    downloadUrl: "https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf?download=true",
  },
  {
    id: "gemma-3-4b-q4km",
    displayName: "Gemma 3 4B Instruct",
    repoId: "bartowski/google_gemma-3-4b-it-GGUF",
    fileName: "google_gemma-3-4b-it-Q4_K_M.gguf",
    sizeMb: 2490,
    minRamGb: 6,
    quantization: "Q4_K_M",
    badge: "BALANCED",
    tagline: "Google Gemma 3 4B (~2.5 GB) — sharp writing, summarization & 128K architecture",
    downloadUrl: "https://huggingface.co/bartowski/google_gemma-3-4b-it-GGUF/resolve/main/google_gemma-3-4b-it-Q4_K_M.gguf?download=true",
  },
];

export function normalizeRepoInput(input: string): string | null {
  const trimmed = input.trim().replace(/\/+$/, "");
  const urlMatch = HF_URL_REGEX.exec(trimmed);
  if (urlMatch?.[1]) return urlMatch[1];
  if (DIRECT_REPO_REGEX.test(trimmed)) return trimmed;
  return null;
}

export function quantRank(quant: string): number {
  switch (quant.toUpperCase()) {
    case "Q4_K_M": return 0;
    case "Q4_K_S": return 1;
    case "IQ4_XS":
    case "IQ4_NL": return 2;
    case "Q5_K_M": return 3;
    case "Q5_K_S": return 4;
    case "Q6_K": return 5;
    case "Q8_0": return 6;
    case "Q3_K_M": return 7;
    case "Q3_K_S": return 8;
    case "Q2_K": return 9;
    default: return 10;
  }
}

function parseRepoObject(obj: Record<string, unknown>): HfRepoSummary | null {
  const id = typeof obj.id === "string" && obj.id.includes("/") ? obj.id : null;
  if (!id) return null;
  const slashIdx = id.indexOf("/");
  const author = id.slice(0, slashIdx);
  const modelName = id.slice(slashIdx + 1);
  const downloads = typeof obj.downloads === "number" ? obj.downloads : Number(obj.downloads ?? 0) || 0;
  const likes = typeof obj.likes === "number" ? obj.likes : Number(obj.likes ?? 0) || 0;
  const tags = Array.isArray(obj.tags) ? obj.tags.filter((x): x is string => typeof x === "string") : [];
  const gatedRaw = obj.gated;
  const gated =
    gatedRaw === true ||
    (typeof gatedRaw === "string" && gatedRaw.length > 0 && gatedRaw.toLowerCase() !== "false");

  return {
    repoId: id,
    author,
    modelName,
    downloads,
    likes,
    tags,
    gated,
  };
}

export function parseSearchResponse(rawJson: string): HfRepoSummary[] {
  const parsed = JSON.parse(rawJson) as unknown;
  if (!Array.isArray(parsed)) return [];
  const results: HfRepoSummary[] = [];
  for (const item of parsed) {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const repo = parseRepoObject(item as Record<string, unknown>);
      if (repo) results.push(repo);
    }
  }
  return results;
}

export function parseTreeResponse(repoId: string, rawJson: string): HfGgufFile[] {
  const parsed = JSON.parse(rawJson) as unknown;
  if (!Array.isArray(parsed)) return [];

  const files: HfGgufFile[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const entryType = typeof obj.type === "string" ? obj.type : null;
    if (entryType !== null && entryType !== "file") continue;
    const filePath = typeof obj.path === "string" ? obj.path : null;
    if (!filePath || !filePath.toLowerCase().endsWith(".gguf")) continue;

    const fileName = filePath.includes("/") ? filePath.slice(filePath.lastIndexOf("/") + 1) : filePath;
    // Skip vision mmproj projector files from text chat model list
    if (fileName.toLowerCase().includes("mmproj")) continue;

    const lfsObj = obj.lfs && typeof obj.lfs === "object" ? (obj.lfs as Record<string, unknown>) : null;
    const lfsSize = typeof lfsObj?.size === "number" ? lfsObj.size : null;
    const rawSize = typeof obj.size === "number" ? obj.size : 0;
    const sizeBytes = lfsSize ?? rawSize;
    const quantization = inferQuantFromFileName(fileName);
    const isSplitShard = SPLIT_SHARD_REGEX.test(fileName);
    const encodedPath = filePath
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");

    files.push({
      repoId,
      path: filePath,
      fileName,
      sizeBytes,
      quantization,
      downloadUrl: `https://huggingface.co/${repoId}/resolve/main/${encodedPath}?download=true`,
      isSplitShard,
      estimatedRamMb: computeEstimatedRamMb(sizeBytes, 4096),
    });
  }

  return files.sort((a, b) => {
    if (a.isSplitShard !== b.isSplitShard) return a.isSplitShard ? 1 : -1;
    const qDiff = quantRank(a.quantization) - quantRank(b.quantization);
    if (qDiff !== 0) return qDiff;
    return a.sizeBytes - b.sizeBytes;
  });
}

export class HuggingFaceClient {
  constructor(private readonly http: HttpPool) {}

  private buildHeaders(token: string): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": "InvokerKX3-Desktop/10.0.0",
    };
    const clean = token.trim();
    if (clean) headers.Authorization = `Bearer ${clean}`;
    return headers;
  }

  async searchGgufRepos(query: string, limit = 25, token = ""): Promise<HfRepoSummary[]> {
    const cleaned = query.trim();
    const directRepo = normalizeRepoInput(cleaned);
    if (directRepo) {
      const single = await this.fetchSingleRepo(directRepo, token);
      if (single) return [single];
    }

    const params = new URLSearchParams({
      filter: "gguf",
      sort: "downloads",
      direction: "-1",
      limit: String(Math.max(1, Math.min(50, limit))),
    });
    if (cleaned) params.set("search", cleaned);

    const res = await this.http.fetchWithTimeout(`${API_BASE}/models?${params.toString()}`, {
      method: "GET",
      headers: this.buildHeaders(token),
      timeoutMs: 20_000,
    });
    const body = await res.text();
    if (!res.ok) {
      throw new Error(`Hugging Face search failed (HTTP ${res.status})`);
    }
    return parseSearchResponse(body);
  }

  async listGgufFiles(repoId: string, token = ""): Promise<HfGgufFile[]> {
    const safeRepo = normalizeRepoInput(repoId) ?? repoId.trim().replace(/^\/+|\/+$/g, "");
    const url = `${API_BASE}/models/${safeRepo}/tree/main?recursive=1`;
    const res = await this.http.fetchWithTimeout(url, {
      method: "GET",
      headers: this.buildHeaders(token),
      timeoutMs: 20_000,
    });
    const body = await res.text();
    if (res.status === 401 || res.status === 403) {
      throw new Error("This Hugging Face repo is gated or private. Add your Hugging Face token in Local AI Engine settings.");
    }
    if (!res.ok) {
      throw new Error(`Could not list GGUF files in ${safeRepo} (HTTP ${res.status})`);
    }
    return parseTreeResponse(safeRepo, body);
  }

  private async fetchSingleRepo(repoId: string, token: string): Promise<HfRepoSummary | null> {
    try {
      const res = await this.http.fetchWithTimeout(`${API_BASE}/models/${repoId}`, {
        method: "GET",
        headers: this.buildHeaders(token),
        timeoutMs: 15_000,
      });
      if (!res.ok) return null;
      const parsed = JSON.parse(await res.text()) as Record<string, unknown>;
      return parseRepoObject(parsed);
    } catch {
      return null;
    }
  }
}
