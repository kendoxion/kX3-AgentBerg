import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  FileCode2,
  FileDiff,
  Layers,
  RotateCcw,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { MessageEntity, RevisionEntity } from "@shared/types/entities";
import type { SubagentRun } from "@shared/types/harness";
import { inferVendorKey } from "@shared/domain/taskModelRouter";
import { useWorkstationStore } from "@/store/useWorkstationStore";

interface AggregatedFileEdit {
  path: string;
  fileName: string;
  relDir: string;
  added: number;
  removed: number;
  operation: "CREATED" | "MODIFIED";
  revisionIds: string[];
  latestRevisionId: string;
  allRolledBack: boolean;
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0.1s";
  const sec = ms / 1000;
  if (sec < 60) return `${sec < 10 ? sec.toFixed(1) : Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${m}m ${rem}s`;
}

export const WorkSummaryCard: React.FC<{
  messages: MessageEntity[];
  revisions: RevisionEntity[];
  subagents: SubagentRun[];
  locale: string;
}> = ({ messages, revisions, subagents, locale }) => {
  const activeChatId = useWorkstationStore((s) => s.activeChatId);
  const openRevisionInWorkbench = useWorkstationStore((s) => s.openRevisionInWorkbench);
  const selectChat = useWorkstationStore((s) => s.selectChat);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [collapsed, setCollapsed] = useState(false);
  const [busyPath, setBusyPath] = useState<string | null>(null);

  const summary = useMemo(() => {
    let lastUserIdx = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "USER") {
        lastUserIdx = i;
        break;
      }
    }
    if (lastUserIdx < 0) return null;
    const turnMsgs = messages.slice(lastUserIdx);
    const assistants = turnMsgs.filter((m) => m.role === "ASSISTANT");
    const lastAssistant = assistants[assistants.length - 1];
    if (!lastAssistant || lastAssistant.status === "STREAMING") return null;

    const toolMsgs = turnMsgs.filter((m) => m.role === "TOOL");
    const toolErrors = toolMsgs.filter((m) => m.status === "ERROR").length;

    const turnStart = turnMsgs[0].createdAt;
    const turnEnd = lastAssistant.finishedAt ?? lastAssistant.createdAt;
    const elapsedMs = Math.max(100, turnEnd - turnStart);

    // Collect distinct models involved in this turn (including orchestrator / subagents)
    const modelSet = new Set<string>();
    for (const a of assistants) {
      if (a.contextNote) {
        try {
          const parsed = JSON.parse(a.contextNote) as { models?: Array<{ modelId?: string }> };
          if (Array.isArray(parsed.models)) {
            for (const m of parsed.models) {
              if (m.modelId) modelSet.add(m.modelId);
            }
          }
        } catch {
          // plain note
        }
      }
      if (a.modelId && !a.modelId.startsWith("orchestrator:")) {
        modelSet.add(a.modelId);
      }
    }
    const turnSubagents = subagents.filter((r) => r.startedAt >= turnStart - 2000);
    for (const r of turnSubagents) {
      if (r.modelId) modelSet.add(r.modelId);
    }

    let promptTokens = 0;
    let completionTokens = 0;
    let cachedTokens = 0;
    for (const a of assistants) {
      promptTokens += a.promptTokens ?? 0;
      completionTokens += a.completionTokens ?? 0;
      cachedTokens += a.cachedTokens ?? 0;
    }

    // Aggregate edited files from session revisions (most recent first)
    const fileMap = new Map<string, AggregatedFileEdit>();
    for (const rev of revisions) {
      const norm = rev.path.replace(/\\/g, "/");
      const parts = norm.split("/");
      const fileName = parts.pop() || norm;
      const relDir = parts.slice(-2).join("/");
      const existing = fileMap.get(norm);
      if (!existing) {
        fileMap.set(norm, {
          path: rev.path,
          fileName,
          relDir,
          added: rev.added,
          removed: rev.removed,
          operation: rev.operation,
          revisionIds: [rev.id],
          latestRevisionId: rev.id,
          allRolledBack: rev.rolledBack,
        });
      } else {
        existing.added += rev.added;
        existing.removed += rev.removed;
        existing.revisionIds.push(rev.id);
        existing.latestRevisionId = rev.id;
        existing.allRolledBack = existing.allRolledBack && rev.rolledBack;
      }
    }
    const editedFiles = Array.from(fileMap.values());
    const totalAdded = editedFiles.reduce((acc, f) => acc + (f.allRolledBack ? 0 : f.added), 0);
    const totalRemoved = editedFiles.reduce((acc, f) => acc + (f.allRolledBack ? 0 : f.removed), 0);

    return {
      status: lastAssistant.status,
      elapsedMs,
      models: Array.from(modelSet),
      toolCount: toolMsgs.length,
      toolErrors,
      subagentCount: turnSubagents.length,
      promptTokens,
      completionTokens,
      cachedTokens,
      editedFiles,
      totalAdded,
      totalRemoved,
      hasUnrolled: revisions.some((r) => !r.rolledBack),
    };
  }, [messages, revisions, subagents]);

  if (!summary) return null;

  const cachePct =
    summary.promptTokens > 0 && summary.cachedTokens > 0
      ? Math.min(99, Math.round((summary.cachedTokens / summary.promptTokens) * 100))
      : 0;

  const rollbackFile = async (file: AggregatedFileEdit) => {
    setBusyPath(file.path);
    try {
      const dir = file.allRolledBack ? "redo" : "undo";
      const ids = dir === "undo" ? [...file.revisionIds].reverse() : file.revisionIds;
      const outcomes = await window.kx3.workspace.rollbackRevisions(ids, dir, false);
      const ok = outcomes.some((o) => o.status === "done");
      if (activeChatId) await selectChat(activeChatId);
      showToast(
        ok
          ? `${dir === "undo" ? "Откачено" : "Повторено"}: ${file.fileName}`
          : "Файл изменён вручную — откройте Diff",
      );
    } finally {
      setBusyPath(null);
    }
  };

  const undoAll = async () => {
    const activeIds = revisions
      .filter((r) => !r.rolledBack)
      .map((r) => r.id)
      .reverse();
    if (activeIds.length === 0) return;
    setBusyPath("__all__");
    try {
      const outcomes = await window.kx3.workspace.rollbackRevisions(activeIds, "undo", false);
      const count = outcomes.filter((o) => o.status === "done").length;
      if (activeChatId) await selectChat(activeChatId);
      showToast(locale === "en" ? `Reverted ${count} revision(s)` : `Откачено правок: ${count}`);
    } finally {
      setBusyPath(null);
    }
  };

  const copySummaryText = () => {
    const lines = [
      `Work Summary (${formatDuration(summary.elapsedMs)})`,
      summary.models.length ? `Models: ${summary.models.join(", ")}` : "",
      summary.toolCount ? `Tools: ${summary.toolCount} (${summary.toolErrors} err)` : "",
      summary.editedFiles.length
        ? `Edited Files (${summary.editedFiles.length}, +${summary.totalAdded}/-${summary.totalRemoved}):\n` +
          summary.editedFiles.map((f) => `  - ${f.path} (+${f.added} -${f.removed})`).join("\n")
        : "",
    ].filter(Boolean);
    void navigator.clipboard.writeText(lines.join("\n"));
    showToast(locale === "en" ? "Work summary copied" : "Сводка скопирована");
  };

  return (
    <div className="kx-iridescent-card my-4 overflow-hidden rounded-2xl text-xs">
      {/* Summary Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 font-semibold text-[var(--kx-text)]">
            <CheckCircle2
              size={14}
              className={summary.status === "CANCELLED" ? "text-amber-400" : summary.status === "ERROR" ? "text-rose-400" : "text-emerald-400"}
            />
            <span>{locale === "en" ? "Work Summary" : "Итог работы"}</span>
          </span>

          <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-black/35 px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--kx-text-muted)]">
            <Clock size={10} className="text-sky-400" />
            {formatDuration(summary.elapsedMs)}
          </span>

          {summary.toolCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-black/35 px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--kx-text-muted)]">
              <Wrench size={10} className="text-violet-400" />
              {summary.toolCount} {locale === "en" ? "tools" : "инстр."}
              {summary.toolErrors > 0 && <span className="text-rose-400">({summary.toolErrors} err)</span>}
            </span>
          )}

          {summary.subagentCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md border border-violet-400/30 bg-violet-500/12 px-1.5 py-0.5 font-mono text-[10.5px] text-violet-200">
              <Layers size={10} />
              {summary.subagentCount} {locale === "en" ? "agents" : "агент."}
            </span>
          )}

          {summary.editedFiles.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10.5px]">
              <span className="text-emerald-300">+{summary.totalAdded}</span>
              <span className="text-rose-300">-{summary.totalRemoved}</span>
              <span className="text-[var(--kx-text-muted)]">
                · {summary.editedFiles.length} {locale === "en" ? "files" : "файл."}
              </span>
            </span>
          )}

          {(summary.promptTokens > 0 || summary.completionTokens > 0) && (
            <span className="inline-flex items-center gap-1 rounded-md border border-white/[0.07] bg-black/25 px-1.5 py-0.5 font-mono text-[10px] text-[var(--kx-text-muted)]">
              <Sparkles size={9} className="text-rose-400" />
              {((summary.promptTokens + summary.completionTokens) / 1000).toFixed(1)}k tok
              {cachePct > 0 && <span className="text-emerald-300">· {cachePct}% cache</span>}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {summary.models.slice(0, 4).map((m) => (
            <span
              key={m}
              className="hidden items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-[var(--kx-text-muted)] sm:inline-flex"
              title={m}
            >
              <img src={`./assets/vendors/ic_vendor_${inferVendorKey(m)}.svg`} alt="" className="h-3 w-3 object-contain" />
              <span className="max-w-[110px] truncate">{m}</span>
            </span>
          ))}
          <button
            type="button"
            onClick={copySummaryText}
            className="rounded-md p-1 text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-white"
            title={locale === "en" ? "Copy summary" : "Скопировать сводку"}
          >
            <Copy size={12} />
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="rounded-md p-1 text-[var(--kx-text-muted)] transition hover:bg-white/[0.06] hover:text-white"
            title={collapsed ? "Expand" : "Collapse"}
          >
            {collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          </button>
        </div>
      </div>

      {/* Edited Files Breakdown */}
      {!collapsed && summary.editedFiles.length > 0 && (
        <div className="px-3.5 py-2.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--kx-text-muted)]">
              <FileCode2 size={12} className="text-[var(--kx-primary)]" />
              <span>
                {locale === "en" ? "Edited Files" : "Изменённые файлы"} ({summary.editedFiles.length})
              </span>
            </span>
            {summary.hasUnrolled && (
              <button
                type="button"
                disabled={busyPath === "__all__"}
                onClick={() => void undoAll()}
                className="flex items-center gap-1 rounded-md border border-rose-400/35 bg-rose-500/12 px-2 py-0.5 text-[10.5px] font-medium text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-40"
              >
                <RotateCcw size={10} />
                <span>{locale === "en" ? "Undo All" : "Откатить все"}</span>
              </button>
            )}
          </div>

          <div className="space-y-1">
            {summary.editedFiles.map((file) => (
              <div
                key={file.path}
                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 transition ${
                  file.allRolledBack
                    ? "border-white/[0.05] bg-black/20 opacity-55"
                    : "border-white/[0.08] bg-black/35 hover:border-white/[0.18]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => openRevisionInWorkbench(file.latestRevisionId)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  title={file.path}
                >
                  <span
                    className={`shrink-0 rounded px-1 py-0.2 font-mono text-[9.5px] font-semibold ${
                      file.operation === "CREATED"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-sky-500/20 text-sky-300"
                    }`}
                  >
                    {file.operation === "CREATED" ? "NEW" : "MOD"}
                  </span>
                  <span className="truncate font-mono text-[11.5px] font-medium text-[var(--kx-text)]">
                    {file.fileName}
                  </span>
                  {file.relDir && (
                    <span className="hidden truncate font-mono text-[10.5px] text-[var(--kx-text-muted)]/60 sm:inline">
                      {file.relDir}
                    </span>
                  )}
                </button>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-[10.5px]">
                    <span className="text-emerald-300">+{file.added}</span>{" "}
                    <span className="text-rose-300">-{file.removed}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => openRevisionInWorkbench(file.latestRevisionId)}
                    className="flex items-center gap-1 rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 text-[10.5px] text-[var(--kx-text)] hover:bg-white/[0.1]"
                  >
                    <FileDiff size={10} className="text-[var(--kx-primary)]" />
                    <span>Diff</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyPath === file.path}
                    onClick={() => void rollbackFile(file)}
                    className="flex items-center gap-1 rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 text-[10.5px] text-[var(--kx-text-muted)] hover:border-rose-400/40 hover:text-rose-200 disabled:opacity-40"
                    title={file.allRolledBack ? "Redo edit" : "Undo edit"}
                  >
                    <RotateCcw size={10} />
                    <span>{file.allRolledBack ? "Redo" : "Undo"}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
