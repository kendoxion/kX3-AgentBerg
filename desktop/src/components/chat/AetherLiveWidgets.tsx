import React, { useEffect, useMemo, useState } from "react";
import { Ban, Check, CheckCircle2, ChevronDown, ChevronUp, Loader2, Sparkles, Target, Wrench } from "lucide-react";
import type { MessageEntity } from "@shared/types/entities";
import type { GoalState } from "@shared/domain/goalJudge";
import type { StreamDraftUpdate } from "@shared/types/harness";

export interface ExtractedTodoItem {
  content: string;
  status: "pending" | "in_progress" | "completed";
}

/**
 * Extracts the latest `todo_write` checklist from chat tool calls (zero extra IPC overhead).
 */
export function extractLatestTodos(messages: MessageEntity[]): ExtractedTodoItem[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "ASSISTANT" || !m.toolCallsJson) continue;
    try {
      const calls = JSON.parse(m.toolCallsJson) as Array<{ name: string; arguments: string }>;
      for (let j = calls.length - 1; j >= 0; j--) {
        if (calls[j]?.name !== "todo_write") continue;
        const parsed = JSON.parse(calls[j].arguments || "{}") as { todos?: unknown[] };
        if (!Array.isArray(parsed.todos)) continue;
        const items: ExtractedTodoItem[] = [];
        for (const raw of parsed.todos) {
          if (!raw || typeof raw !== "object") continue;
          const r = raw as Record<string, unknown>;
          const content = String(r.content ?? r.title ?? r.task ?? "").trim();
          if (!content) continue;
          const rawSt = String(r.status ?? "pending").toLowerCase();
          const status: ExtractedTodoItem["status"] =
            rawSt === "completed" || rawSt === "done"
              ? "completed"
              : rawSt === "in_progress" || rawSt === "active"
                ? "in_progress"
                : "pending";
          items.push({ content, status });
        }
        if (items.length > 0) return items;
      }
    } catch {
      // ignore malformed args
    }
  }
  return [];
}

/**
 * Animated SVG wavy progress line inspired by Aether's expressive running-tools bar,
 * styled in InvokerKX3's specular sage/magenta glass aesthetic.
 */
export const WavyProgressLine: React.FC<{ active?: boolean; tone?: "sage" | "nebula" }> = ({
  active = true,
  tone = "sage",
}) => (
  <div className="relative h-2.5 w-full overflow-hidden">
    <svg
      viewBox="0 0 240 12"
      preserveAspectRatio="none"
      className={`h-full w-full ${active ? "kx-wavy-slide" : "opacity-35"}`}
    >
      <defs>
        <linearGradient id={`kxWave_${tone}`} x1="0%" y1="0%" x2="100%" y2="0%">
          {tone === "sage" ? (
            <>
              <stop offset="0%" stopColor="rgba(134, 239, 172, 0.25)" />
              <stop offset="50%" stopColor="rgba(134, 239, 172, 0.95)" />
              <stop offset="100%" stopColor="rgba(168, 85, 247, 0.75)" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="rgba(236, 72, 153, 0.35)" />
              <stop offset="50%" stopColor="rgba(168, 85, 247, 0.95)" />
              <stop offset="100%" stopColor="rgba(94, 196, 255, 0.85)" />
            </>
          )}
        </linearGradient>
      </defs>
      <path
        d="M 0 6 Q 10 1 20 6 T 40 6 T 60 6 T 80 6 T 100 6 T 120 6 T 140 6 T 160 6 T 180 6 T 200 6 T 220 6 T 240 6"
        fill="none"
        stroke={`url(#kxWave_${tone})`}
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  </div>
);

const LiveTimer = React.memo(({ startedAt }: { startedAt: number }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [startedAt]);
  return <>{(Math.max(100, now - startedAt) / 1000).toFixed(1)}s</>;
});

export const LiveExecutionCard: React.FC<{
  streamingDraft?: StreamDraftUpdate;
  pendingLabel?: string;
  startedAt: number;
  goal?: GoalState | null;
  locale: string;
  onOpenGoal: () => void;
  onCancel: () => void;
}> = ({ streamingDraft, pendingLabel, startedAt, goal, locale, onOpenGoal, onCancel }) => {
  const isRu = locale !== "en";
  const toolCount = streamingDraft?.toolCalls.length ?? 0;

  return (
    <div className="relative border-b border-white/[0.08] bg-[var(--kx-surface-1)] px-5 py-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-[var(--kx-text)]">
          {streamingDraft?.activeToolName ? (
            <>
              <Wrench size={13} className="shrink-0 animate-spin text-[var(--kx-tertiary)]" />
              <span className="truncate">
                {isRu ? "Выполняется:" : "Running:"}{" "}
                <strong className="font-mono text-[var(--kx-tertiary)]">{streamingDraft.activeToolName}</strong>
              </span>
              {toolCount > 1 && (
                <span className="font-mono text-[10px] text-[var(--kx-text-muted)]">({toolCount})</span>
              )}
            </>
          ) : pendingLabel && !streamingDraft ? (
            <>
              <Loader2 size={13} className="shrink-0 animate-spin text-[var(--kx-primary)]" />
              <span className="truncate">{pendingLabel}</span>
            </>
          ) : streamingDraft?.reasoning && !streamingDraft.content ? (
            <>
              <Sparkles size={13} className="shrink-0 animate-pulse text-[var(--kx-secondary)]" />
              <span>{isRu ? "Модель размышляет…" : "Model is thinking…"}</span>
            </>
          ) : (
            <>
              <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[var(--kx-primary)]" />
              <span>{isRu ? "Генерация ответа…" : "Streaming response…"}</span>
            </>
          )}

          <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.2 font-mono text-[10.5px] text-[var(--kx-text-muted)]">
            <LiveTimer startedAt={startedAt} />
          </span>

          {goal && (
            <button
              type="button"
              onClick={onOpenGoal}
              className="kx-btn hidden items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-emerald-300 sm:inline-flex"
              title={goal.text}
            >
              <Target size={10} />
              <span>
                Goal {goal.turns}/{goal.turnLimit}
              </span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="kx-btn-danger flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium"
          title="Esc"
        >
          <Ban size={12} />
          <span>{isRu ? "Отменить (Esc)" : "Stop (Esc)"}</span>
        </button>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] opacity-80">
        <WavyProgressLine tone={streamingDraft?.activeToolName ? "sage" : "nebula"} />
      </div>
    </div>
  );
};

/**
 * Floating collapsible task pill (inspired by Aether's FloatingTaskDock),
 * showing active `todo_write` items or autonomous Goal milestones right above the composer.
 */
export const FloatingTaskPill: React.FC<{
  messages: MessageEntity[];
  goal?: GoalState | null;
  locale: string;
  onOpenGoal?: () => void;
}> = ({ messages, goal, locale, onOpenGoal }) => {
  const isRu = locale !== "en";
  const [expanded, setExpanded] = useState(false);

  const items: ExtractedTodoItem[] = useMemo(() => {
    if (goal && goal.parts.length > 0) {
      return goal.parts.map((p, idx) => ({
        content: p.name,
        status: p.done
          ? "completed"
          : goal.status === "active" && idx === goal.parts.findIndex((x) => !x.done)
            ? "in_progress"
            : "pending",
      }));
    }
    return extractLatestTodos(messages);
  }, [messages, goal]);

  if (items.length === 0) return null;
  const doneCount = items.filter((i) => i.status === "completed").length;
  const activeItem = items.find((i) => i.status === "in_progress") ?? items.find((i) => i.status === "pending");
  const allDone = doneCount === items.length;

  return (
    <div className="pointer-events-auto mx-auto mb-1.5 w-full max-w-[980px] px-5">
      <div className="inline-flex max-w-full flex-col">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="kx-glass-btn flex max-w-full items-center gap-2 rounded-full px-3 py-1 text-[11px] text-zinc-100"
        >
          <span
            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${
              allDone ? "bg-emerald-500/25 text-emerald-300" : "bg-pink-500/25 text-pink-200"
            }`}
          >
            {allDone ? <Check size={10} /> : doneCount}
          </span>
          <span className="font-mono text-[10.5px] text-zinc-400">
            {doneCount}/{items.length}
          </span>
          <span className="max-w-[360px] truncate font-medium">
            {allDone
              ? isRu
                ? "Все шаги выполнены"
                : "All tasks completed"
              : activeItem?.content}
          </span>
          {goal && onOpenGoal && (
            <span
              onClick={(e) => {
                e.stopPropagation();
                onOpenGoal();
              }}
              className="rounded-full bg-emerald-500/18 px-1.5 py-0.2 font-mono text-[9.5px] text-emerald-300 hover:bg-emerald-500/30"
            >
              Goal {goal.turns}/{goal.turnLimit}
            </span>
          )}
          {expanded ? <ChevronDown size={11} className="opacity-65" /> : <ChevronUp size={11} className="opacity-65" />}
        </button>

        {expanded && (
          <div className="kx-glass-surface mt-1.5 w-[420px] max-w-[90vw] space-y-1 rounded-2xl p-2.5 text-[11.5px]">
            {items.map((item, idx) => (
              <div
                key={`${idx}:${item.content}`}
                className={`flex items-start gap-2 rounded-lg px-2 py-1 ${
                  item.status === "in_progress" ? "bg-white/[0.06] text-white" : "text-zinc-300"
                }`}
              >
                {item.status === "completed" ? (
                  <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-400" />
                ) : item.status === "in_progress" ? (
                  <Loader2 size={13} className="mt-0.5 shrink-0 animate-spin text-pink-300" />
                ) : (
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border border-zinc-500" />
                )}
                <span className={item.status === "completed" ? "line-through opacity-65" : ""}>
                  {item.content}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
