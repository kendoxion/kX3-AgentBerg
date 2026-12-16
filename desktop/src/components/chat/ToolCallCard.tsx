import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  FilePenLine,
  FolderSearch,
  GitBranch,
  Globe,
  Terminal,
  Wrench,
} from "lucide-react";
import type { MessageEntity } from "@shared/types/entities";

export interface ToolCallMeta {
  name: string;
  arguments: string;
}

interface Props {
  message: MessageEntity;
  meta?: ToolCallMeta;
  defaultExpanded: boolean;
  locale: string;
  onOpenFile?: (filePath: string) => void;
  onCopy?: (text: string) => void;
}

const TOOL_LABELS: Record<string, { label: string; kind: "read" | "edit" | "shell" | "search" | "git" | "web" | "other" }> = {
  read_file: { label: "Read", kind: "read" },
  list_dir: { label: "List", kind: "read" },
  write_file: { label: "Write", kind: "edit" },
  edit_file: { label: "Edit", kind: "edit" },
  hash_patch_file: { label: "Patch", kind: "edit" },
  multi_edit_files: { label: "Multi-Edit", kind: "edit" },
  delete_file: { label: "Delete", kind: "edit" },
  run_command: { label: "Shell", kind: "shell" },
  exec_command: { label: "Shell", kind: "shell" },
  grep_files: { label: "Search", kind: "search" },
  index_project: { label: "Index", kind: "search" },
  repo_map: { label: "Repo Map", kind: "search" },
  lsp_diagnostics: { label: "LSP Diag", kind: "search" },
  lsp_definition: { label: "LSP Def", kind: "search" },
  lsp_references: { label: "LSP Refs", kind: "search" },
  lsp_hover: { label: "LSP Hover", kind: "search" },
  lsp_symbols: { label: "LSP Sym", kind: "search" },
  git_diff: { label: "Git Diff", kind: "git" },
  git_status: { label: "Git", kind: "git" },
  web_search: { label: "Web Search", kind: "web" },
  web_fetch: { label: "Fetch", kind: "web" },
  browser_navigate: { label: "Browser", kind: "web" },
};

function parseToolSummary(meta?: ToolCallMeta): { target: string | null; filePath: string | null } {
  if (!meta?.arguments) return { target: null, filePath: null };
  try {
    const parsed = JSON.parse(meta.arguments) as Record<string, unknown>;
    const pathVal =
      (typeof parsed.path === "string" && parsed.path) ||
      (typeof parsed.file === "string" && parsed.file) ||
      (typeof parsed.filePath === "string" && parsed.filePath) ||
      null;
    if (pathVal) {
      return { target: pathVal, filePath: pathVal };
    }
    if (Array.isArray(parsed.edits) && parsed.edits.length > 0) {
      const first = parsed.edits[0] as Record<string, unknown> | undefined;
      if (typeof first?.path === "string") {
        return { target: `${first.path}${parsed.edits.length > 1 ? ` +${parsed.edits.length - 1}` : ""}`, filePath: first.path };
      }
    }
    const cmd =
      (typeof parsed.command === "string" && parsed.command) ||
      (typeof parsed.cmd === "string" && parsed.cmd) ||
      (typeof parsed.query === "string" && parsed.query) ||
      (typeof parsed.pattern === "string" && parsed.pattern) ||
      (typeof parsed.url === "string" && parsed.url) ||
      null;
    return { target: cmd ? cmd.replace(/\s+/g, " ").trim() : null, filePath: null };
  } catch {
    return { target: null, filePath: null };
  }
}

function detectDiffStats(output: string): { isDiff: boolean; added: number; removed: number } {
  let added = 0;
  let removed = 0;
  let sawHunk = false;
  for (const line of output.split("\n")) {
    if (line.startsWith("@@ ") || line.startsWith("+++ ") || line.startsWith("--- ")) {
      sawHunk = true;
      continue;
    }
    if (line.startsWith("+") && !line.startsWith("+++")) added++;
    else if (line.startsWith("-") && !line.startsWith("---")) removed++;
  }
  return { isDiff: sawHunk && (added > 0 || removed > 0), added, removed };
}

export const ToolCallCard: React.FC<Props> = React.memo(
  ({ message, meta, defaultExpanded, locale, onOpenFile, onCopy }) => {
    const [toggled, setToggled] = useState<boolean | null>(null);
    const expanded = toggled ?? defaultExpanded;
    const isError = message.status === "ERROR";

    const info = meta?.name ? TOOL_LABELS[meta.name] : undefined;
    const label = info?.label ?? meta?.name ?? (locale === "en" ? "Tool" : "Инструмент");
    const kind = info?.kind ?? "other";

    const { target, filePath } = useMemo(() => parseToolSummary(meta), [meta]);
    const diffStats = useMemo(() => detectDiffStats(message.content), [message.content]);
    const lineCount = useMemo(() => (message.content ? message.content.split("\n").length : 0), [message.content]);

    const icon =
      kind === "read" ? (
        <FileCode2 size={12} className="shrink-0 text-zinc-400" />
      ) : kind === "edit" ? (
        <FilePenLine size={12} className="shrink-0 text-amber-300/90" />
      ) : kind === "shell" ? (
        <Terminal size={12} className="shrink-0 text-sky-300/90" />
      ) : kind === "search" ? (
        <FolderSearch size={12} className="shrink-0 text-zinc-300" />
      ) : kind === "git" ? (
        <GitBranch size={12} className="shrink-0 text-emerald-300/90" />
      ) : kind === "web" ? (
        <Globe size={12} className="shrink-0 text-sky-300/90" />
      ) : (
        <Wrench size={12} className="shrink-0 text-zinc-400" />
      );

    return (
      <div className="my-1.5 max-w-[78ch] overflow-hidden rounded-lg border border-white/[0.08] bg-[var(--kx-surface-1)]">
        <div className="flex h-[30px] items-center justify-between gap-2 px-2.5 text-[11.5px]">
          <button
            type="button"
            onClick={() => setToggled(!expanded)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left text-zinc-300 transition hover:text-white"
          >
            {expanded ? <ChevronDown size={12} className="shrink-0 text-zinc-500" /> : <ChevronRight size={12} className="shrink-0 text-zinc-500" />}
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${isError ? "bg-rose-400" : "bg-emerald-400/80"}`} />
            {icon}
            <span className="shrink-0 font-medium text-zinc-200">{label}</span>
            {target && (
              <span className="min-w-0 truncate font-mono text-[11px] text-zinc-400" title={target}>
                {target}
              </span>
            )}
          </button>

          <div className="flex shrink-0 items-center gap-2">
            {diffStats.isDiff && (
              <span className="font-mono text-[10.5px]">
                <span className="text-emerald-400">+{diffStats.added}</span>{" "}
                <span className="text-rose-400">-{diffStats.removed}</span>
              </span>
            )}
            {filePath && onOpenFile && (
              <button
                type="button"
                onClick={() => onOpenFile(filePath)}
                className="rounded px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 transition hover:bg-white/[0.07] hover:text-zinc-100"
              >
                Open
              </button>
            )}
            <span className="font-mono text-[10px] text-zinc-500">{lineCount}L</span>
            {expanded && onCopy && (
              <button
                type="button"
                onClick={() => onCopy(message.content)}
                className="rounded p-1 text-zinc-500 transition hover:bg-white/[0.07] hover:text-zinc-200"
                title="Copy output"
              >
                <Copy size={11} />
              </button>
            )}
          </div>
        </div>

        {expanded && (
          <div className="max-h-72 overflow-auto border-t border-white/[0.06] bg-[#0a0a0d] p-2.5 font-mono text-[11.5px] leading-relaxed">
            {diffStats.isDiff ? (
              message.content.split("\n").map((line, i) => {
                const cls = line.startsWith("+++") || line.startsWith("---")
                  ? "text-zinc-500"
                  : line.startsWith("@@")
                    ? "bg-sky-500/10 text-sky-300"
                    : line.startsWith("+")
                      ? "bg-emerald-500/12 text-emerald-300"
                      : line.startsWith("-")
                        ? "bg-rose-500/12 text-rose-300"
                        : "text-zinc-400";
                return (
                  <div key={i} className={`whitespace-pre-wrap px-1 ${cls}`}>
                    {line || " "}
                  </div>
                );
              })
            ) : (
              <pre className={`m-0 whitespace-pre-wrap break-words ${isError ? "text-rose-300" : "text-zinc-400"}`}>
                {message.content}
              </pre>
            )}
          </div>
        )}
      </div>
    );
  },
);
