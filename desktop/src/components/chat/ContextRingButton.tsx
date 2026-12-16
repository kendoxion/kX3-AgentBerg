import React, { useMemo, useRef, useState } from "react";
import { AlertTriangle, Minimize2, Sparkles } from "lucide-react";
import { computeContextBreakdown, formatCompactTokens } from "@shared/domain/contextBreakdown";
import type { MessageEntity } from "@shared/types/entities";
import { AnchoredPortal } from "@/components/ui/AnchoredPortal";

/**
 * Radial Context Window Ring button + Liquid Glass Context & Cache Breakdown Popover.
 * Inspired by Aether's circular context gauge in the composer dock, upgraded with
 * full slice breakdown (System, Tools/MCP, Prompts, Assistant, Tool Results, Thoughts, Vision)
 * and accurate cache-hit telemetry.
 */
export const ContextRingButton: React.FC<{
  messages: MessageEntity[];
  modelContextLimit: number;
  mcpToolCount: number;
  locale: string;
  canCompact: boolean;
  onCompact: () => void;
}> = ({ messages, modelContextLimit, mcpToolCount, locale, canCompact, onCompact }) => {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const isRu = locale !== "en";

  const breakdown = useMemo(
    () =>
      computeContextBreakdown({
        messages,
        modelContextLimit,
        mcpToolCount,
      }),
    [messages, modelContextLimit, mcpToolCount],
  );

  const pct = Math.round(breakdown.fraction * 100);
  const radius = 8.5;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - breakdown.fraction);
  const ringStroke =
    breakdown.fraction >= 0.9
      ? "#FB7185"
      : breakdown.fraction >= 0.75
        ? "#FBBF24"
        : "#6EE7B7";

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`kx-glass-icon relative h-[26px] w-[26px] rounded-full ${open ? "border-pink-300/45" : ""}`}
        title={
          isRu
            ? `Контекст: ${formatCompactTokens(breakdown.usedTokens)} / ${formatCompactTokens(breakdown.limitTokens)} (${pct}%)`
            : `Context: ${formatCompactTokens(breakdown.usedTokens)} / ${formatCompactTokens(breakdown.limitTokens)} (${pct}%)`
        }
      >
        <svg viewBox="0 0 22 22" className="h-[19px] w-[19px] -rotate-90">
          <circle
            cx="11"
            cy="11"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="2.1"
          />
          <circle
            cx="11"
            cy="11"
            r={radius}
            fill="none"
            stroke={ringStroke}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: "stroke-dashoffset 260ms ease, stroke 200ms ease" }}
          />
        </svg>
        <span
          className="pointer-events-none absolute h-1 w-1 rounded-full"
          style={{ background: ringStroke }}
        />
      </button>

      <AnchoredPortal open={open} anchorRef={btnRef} align="left" onClose={() => setOpen(false)}>
        <div
          className="kx-glass-surface w-[310px] rounded-2xl p-3 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-zinc-100">
              {isRu ? "Окно контекста и кэш" : "Context Window & Cache"}
            </span>
            <span className="font-mono text-[11px]" style={{ color: ringStroke }}>
              {pct}%
            </span>
          </div>

          <div className="mb-1 flex items-baseline justify-between font-mono text-[12px]">
            <span className="font-semibold text-white">
              {formatCompactTokens(breakdown.usedTokens)} / {formatCompactTokens(breakdown.limitTokens)}
            </span>
            <span className="text-[10.5px] text-[var(--kx-text-muted)]">
              {isRu ? "осталось" : "left"} {formatCompactTokens(Math.max(0, breakdown.limitTokens - breakdown.usedTokens))}
            </span>
          </div>

          {/* Multi-slice stacked progress bar */}
          <div className="mb-2.5 flex h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
            {breakdown.slices.map((sl) => {
              const widthPct = Math.max(1.5, (sl.tokens / Math.max(1, breakdown.limitTokens)) * 100);
              return (
                <div
                  key={sl.kind}
                  style={{ width: `${widthPct}%`, background: sl.color }}
                  title={`${isRu ? sl.labelRu : sl.labelEn}: ${formatCompactTokens(sl.tokens)}`}
                />
              );
            })}
          </div>

          {/* Breakdown Rows */}
          <div className="mb-2.5 space-y-1 text-[11px]">
            {breakdown.slices.map((sl) => (
              <div key={sl.kind} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-zinc-300">
                  <span className="h-2 w-2 rounded-full" style={{ background: sl.color }} />
                  <span>{isRu ? sl.labelRu : sl.labelEn}</span>
                </span>
                <span className="font-mono text-zinc-400">{formatCompactTokens(sl.tokens)}</span>
              </div>
            ))}
          </div>

          {/* Prompt Cache Telemetry */}
          <div className="mb-2.5 rounded-xl border border-white/[0.08] bg-black/30 px-2.5 py-2 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 text-zinc-300">
                <Sparkles size={11} className="text-emerald-300" />
                <span>{breakdown.cacheSummary.hitLabel}</span>
              </span>
              {breakdown.cacheSummary.totalCached > 0 && (
                <span className="font-mono text-emerald-300">
                  {formatCompactTokens(breakdown.cacheSummary.totalCached)} cached
                </span>
              )}
            </div>
            {breakdown.cacheSummary.totalCostUsd !== null && (
              <div className="mt-1 flex items-center justify-between text-[10.5px] text-zinc-400">
                <span>{isRu ? "Оценка стоимости чата" : "Estimated chat cost"}</span>
                <span className="font-mono text-zinc-200">
                  ${breakdown.cacheSummary.totalCostUsd.toFixed(4)}
                </span>
              </div>
            )}
          </div>

          {/* Actionable Hints */}
          {breakdown.hints.length > 0 && (
            <div className="mb-2.5 space-y-1">
              {breakdown.hints.slice(0, 2).map((h) => (
                <div
                  key={h.kind}
                  className="flex items-start gap-1.5 rounded-lg border border-amber-400/25 bg-amber-500/10 px-2 py-1 text-[10.5px] text-amber-200"
                >
                  <AlertTriangle size={11} className="mt-0.5 shrink-0" />
                  <span>
                    {h.kind === "NEAR_LIMIT"
                      ? isRu
                        ? "Контекст заполнен >80% — нажмите «Сжать контекст»."
                        : "Context >80% full — compact chat to keep quality sharp."
                      : h.kind === "TOOL_RESULTS"
                        ? isRu
                          ? `Выводы тулов занимают ${formatCompactTokens(h.tokens)} токенов.`
                          : `Tool outputs use ${formatCompactTokens(h.tokens)} tokens.`
                        : h.kind === "MCP_TOOLS"
                          ? isRu
                            ? `Схемы MCP-тулов занимают ~${formatCompactTokens(h.tokens)} токенов.`
                            : `MCP schemas take ~${formatCompactTokens(h.tokens)} tokens.`
                          : isRu
                            ? `Размышления занимают ${formatCompactTokens(h.tokens)} токенов.`
                            : `Reasoning traces take ${formatCompactTokens(h.tokens)} tokens.`}
                  </span>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            disabled={!canCompact}
            onClick={() => {
              setOpen(false);
              onCompact();
            }}
            className="kx-btn-primary flex w-full items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11px] font-medium disabled:opacity-40"
          >
            <Minimize2 size={12} />
            <span>{isRu ? "Сжать историю (/compact)" : "Compact History (/compact)"}</span>
          </button>
        </div>
      </AnchoredPortal>
    </>
  );
};
