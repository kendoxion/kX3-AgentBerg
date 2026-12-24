import { Cpu, Globe, Server, Sparkles } from "lucide-react";
import type { ApiFormat } from "@/types";

export function CodexLogo({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className}>
      <path d="M12 3.2c2.2 0 4.1 1.2 5.1 3.1 1.9.4 3.4 2.1 3.4 4.2 0 1.3-.5 2.4-1.4 3.2.2 2-1 4-3 4.6-1.2.4-2.5.2-3.5-.4-1.4 1.4-3.7 1.7-5.5.6-1.6-1-2.5-2.7-2.4-4.5-1.5-1.2-2-3.3-1.2-5.1.8-1.7 2.5-2.7 4.3-2.6C8.8 4.4 10.3 3.2 12 3.2Z" />
      <circle cx="12" cy="12" r="2.7" />
    </svg>
  );
}

export function ClaudeLogo({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 2.2 13.6 8.3 18.8 4.6 15.6 10.1 21.8 11.4 15.8 13.2 19.6 18.4 13.8 15.4 12.6 21.8 10.7 15.7 5.2 19.2 8.5 13.8 2.2 12.6 8.3 10.8 4.6 5.5 10.3 8.6Z" />
    </svg>
  );
}

export function ProviderFormatIcon({
  format,
  className = "h-3.5 w-3.5",
}: {
  format?: ApiFormat | string;
  className?: string;
}) {
  switch (format) {
    case "CODEX_CLI":
    case "OPENAI":
    case "OPENAI_RESPONSES":
      return <CodexLogo className={className} />;
    case "CLAUDE_CLI":
    case "ANTHROPIC":
      return <ClaudeLogo className={`${className} text-[#d97757]`} />;
    case "GEMINI":
      return <Sparkles className={`${className} text-sky-400`} />;
    case "DEEPSEEK":
    case "PERPLEXITY":
      return <Globe className={`${className} text-indigo-300`} />;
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
