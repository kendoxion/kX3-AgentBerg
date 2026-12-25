import { useEffect, useState } from "react";
import { Cpu, Server } from "lucide-react";
import { isTauriRuntime, tauriBridge } from "@/transport/tauriBridge";
import type { ApiFormat } from "@/types";

/** Crisp OpenAI / Codex hexagonal knot logo matching T3 Code 1:1 */
export function CodexLogo({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.476 4.476 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365l2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z" />
    </svg>
  );
}

/** Crisp Claude coral 12-ray starburst logo matching T3 Code 1:1 */
export function ClaudeLogo({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 1.8c.55 0 .95.44.95 1.05l-.12 5.45 3.68-4.1c.38-.42 1.02-.44 1.42-.04.4.4.38 1.04-.04 1.42l-4.12 3.66 5.46-.12c.6 0 1.05.4 1.05.95s-.45.95-1.05.95l-5.46-.12 4.12 3.66c.42.38.44 1.02.04 1.42-.4.4-1.04.38-1.42-.04l-3.68-4.1.12 5.45c0 .6-.4 1.05-.95 1.05s-.95-.45-.95-1.05l.12-5.45-3.68 4.1c-.38.42-1.02.44-1.42.04-.4-.4-.38-1.04.04-1.42l4.12-3.66-5.46.12c-.6 0-1.05-.4-1.05-.95s.45-.95 1.05-.95l5.46.12-4.12-3.66c-.42-.38-.44-1.02-.04-1.42.4-.4 1.04-.38 1.42.04l3.68 4.1-.12-5.45c0-.61.4-1.05.95-1.05z" />
    </svg>
  );
}

export function VendorSvgIcon({ vendor, className = "h-3.5 w-3.5" }: { vendor: string; className?: string }) {
  return (
    <img
      src={`/assets/vendors/ic_vendor_${vendor}.svg`}
      alt={vendor}
      className={`${className} shrink-0 object-contain`}
    />
  );
}

/** Match all 19 bundled high-res vendor SVGs instantaneously offline */
function matchLocalVendor(modelId?: string | null, baseUrl?: string | null): string | null {
  const m = (modelId ?? "").toLowerCase();
  const u = (baseUrl ?? "").toLowerCase();
  if (m.includes("deepseek")) return "deepseek";
  if (m.includes("gemini")) return "gemini";
  if (m.includes("gemma")) return "gemma";
  if (m.includes("qwen") || m.includes("qwq")) return "qwen";
  if (m.includes("mistral") || m.includes("mixtral") || m.includes("codestral") || m.includes("pixtral") || m.includes("devstral")) return "mistral";
  if (m.includes("grok") || m.includes("xai") || m.includes("x-ai") || u.includes("x.ai")) return "xai";
  if (m.includes("llama") || m.includes("meta-llama")) return "meta";
  if (m.includes("sonar") || m.includes("perplexity")) return "perplexity";
  if (m.includes("kimi") || m.includes("moonshot") || u.includes("moonshot.")) return "moonshot";
  if (m.includes("minimax") || m.includes("abab")) return "minimax";
  if (m.includes("cohere") || m.includes("command-r") || m.includes("command-a")) return "cohere";
  if (m.includes("nemotron") || m.includes("nvidia")) return "nvidia";
  if (m.includes("phi-") || m.includes("phi3") || m.includes("phi4") || m.includes("microsoft")) return "microsoft";
  if (m.includes("doubao") || m.includes("bytedance") || m.includes("seed-")) return "bytedance";
  if (m.includes("step-") || m.includes("stepfun")) return "stepfun";
  if (m.includes("glm") || m.includes("zhipu") || m.includes("z-ai") || u.includes("z.ai") || u.includes("bigmodel.cn")) return "zai";
  if (m.includes("xiaomi") || m.includes("mimo")) return "xiaomi";
  return null;
}

// In-memory cache + inflight deduplication for Rust auto-resolved model icons
const resolvedIconCache = new Map<string, string | null>();
const inflightIconLookups = new Map<string, Promise<string | null>>();

function requestAutoModelIcon(
  modelId: string,
  format?: string | null,
  baseUrl?: string | null,
): Promise<string | null> {
  const key = `${modelId.toLowerCase()}|${format ?? ""}|${baseUrl ?? ""}`;
  if (resolvedIconCache.has(key)) {
    return Promise.resolve(resolvedIconCache.get(key) ?? null);
  }
  const existing = inflightIconLookups.get(key);
  if (existing) return existing;

  const p = isTauriRuntime()
    ? tauriBridge.modelIcons
        .resolve(modelId, format, baseUrl)
        .then((res) => {
          const url = res?.dataUrl ?? null;
          resolvedIconCache.set(key, url);
          return url;
        })
        .catch(() => {
          resolvedIconCache.set(key, null);
          return null;
        })
        .finally(() => {
          inflightIconLookups.delete(key);
        })
    : Promise.resolve(null);

  inflightIconLookups.set(key, p);
  return p;
}

export function ProviderFormatIcon({
  format,
  modelId,
  baseUrl,
  className = "h-3.5 w-3.5",
}: {
  format?: ApiFormat | string;
  modelId?: string | null;
  baseUrl?: string | null;
  className?: string;
}) {
  const localVendor = matchLocalVendor(modelId, baseUrl);
  const m = (modelId ?? "").toLowerCase();
  const isKnownOpenAi =
    m.includes("gpt") ||
    m.includes("astra") ||
    m.includes("sol") ||
    m.includes("terra") ||
    m.includes("luna") ||
    m.includes("codex") ||
    /\bo[134]\b|o[134]-/.test(m);
  const isKnownClaude = m.includes("claude") || m.includes("fable") || m.includes("anthropic");

  // Only invoke Rust network/disk auto-icon resolver when no local vector SVG matched this specific model
  const needsAutoResolve = Boolean(modelId && !localVendor && !isKnownOpenAi && !isKnownClaude);
  const cacheKey = needsAutoResolve ? `${m}|${format ?? ""}|${baseUrl ?? ""}` : "";
  const [autoDataUrl, setAutoDataUrl] = useState<string | null>(() =>
    needsAutoResolve ? (resolvedIconCache.get(cacheKey) ?? null) : null,
  );

  useEffect(() => {
    if (!needsAutoResolve || !modelId) {
      setAutoDataUrl(null);
      return;
    }
    if (resolvedIconCache.has(cacheKey)) {
      setAutoDataUrl(resolvedIconCache.get(cacheKey) ?? null);
      return;
    }
    let alive = true;
    void requestAutoModelIcon(modelId, format ?? null, baseUrl ?? null).then((url) => {
      if (alive && url) setAutoDataUrl(url);
    });
    return () => {
      alive = false;
    };
  }, [needsAutoResolve, cacheKey, modelId, format, baseUrl]);

  if (localVendor) {
    return <VendorSvgIcon vendor={localVendor} className={className} />;
  }
  if (isKnownClaude) {
    return <ClaudeLogo className={`${className} text-[#d97757]`} />;
  }
  if (isKnownOpenAi) {
    return <CodexLogo className={className} />;
  }
  if (autoDataUrl) {
    return (
      <img
        src={autoDataUrl}
        alt={modelId ?? "model"}
        className={`${className} shrink-0 rounded-[3px] object-contain`}
      />
    );
  }

  switch (format) {
    case "CODEX_CLI":
    case "OPENAI":
    case "OPENAI_RESPONSES":
      return <CodexLogo className={className} />;
    case "CLAUDE_CLI":
    case "ANTHROPIC":
      return <ClaudeLogo className={`${className} text-[#d97757]`} />;
    case "GEMINI":
      return <VendorSvgIcon vendor="gemini" className={className} />;
    case "DEEPSEEK":
      return <VendorSvgIcon vendor="deepseek" className={className} />;
    case "PERPLEXITY":
      return <VendorSvgIcon vendor="perplexity" className={className} />;
    case "KX3_GATEWAY":
      return <img src="/kx3-icon.png" alt="KX3" className={`${className} rounded-[3px] object-cover`} />;
    case "LOCAL_OPENAI":
      return <Cpu className={`${className} text-emerald-400`} />;
    default:
      return <Server className={`${className} text-muted-foreground`} />;
  }
}

export function shortModelLabel(modelId: string | null | undefined): string {
  if (!modelId) return "Select model";
  const clean = modelId.includes("/") ? modelId.split("/").pop() ?? modelId : modelId;
  return clean
    .replace(/^gpt-/i, "")
    .replace(/^claude-/i, "Claude ")
    .replace(/^gemini-/i, "Gemini ")
    .replace(/^deepseek-/i, "DeepSeek ")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
