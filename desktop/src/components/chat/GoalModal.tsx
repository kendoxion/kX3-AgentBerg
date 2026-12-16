import React, { useState } from "react";
import { CheckCircle2, Play, Square, Stethoscope, Target, Trash2, X } from "lucide-react";
import type { GoalState } from "@shared/domain/goalJudge";
import { GlassSwitch } from "@/components/ui/GlassSwitch";

export const GoalModal: React.FC<{
  open: boolean;
  goal: GoalState | null;
  locale: string;
  onStart: (input: { text: string; turnLimit: number; checkCommand: string; keepImproving: boolean }) => void;
  onStop: (clear: boolean) => void;
  onClose: () => void;
}> = ({ open, goal, locale, onStart, onStop, onClose }) => {
  const isRu = locale !== "en";
  const [text, setText] = useState(goal?.text ?? "");
  const [turnLimit, setTurnLimit] = useState(goal?.turnLimit ?? 8);
  const [checkCommand, setCheckCommand] = useState(goal?.checkCommand ?? "");
  const [keepImproving, setKeepImproving] = useState(goal?.keepImproving ?? false);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="kx-glass-surface w-full max-w-[520px] rounded-2xl p-4 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
              <Target size={15} />
            </span>
            <div>
              <div className="text-[13px] font-semibold text-white">
                {isRu ? "Автономная цель (/goal)" : "Autonomous Goal Loop (/goal)"}
              </div>
              <div className="text-[10.5px] text-zinc-400">
                {isRu
                  ? "Агент работает шаг за шагом, пока независимая проверка GoalJudge не подтвердит результат"
                  : "Keeps working turn after turn until GoalJudge verifies concrete completion evidence"}
              </div>
            </div>
          </div>
          <button type="button" onClick={onClose} className="kx-glass-icon h-7 w-7">
            <X size={13} />
          </button>
        </div>

        {/* Active / Past Goal Telemetry */}
        {goal && (
          <div className="mb-3 rounded-xl border border-emerald-400/20 bg-black/35 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold uppercase text-emerald-300">
                {goal.status} · {goal.turns}/{goal.turnLimit}
              </span>
              <div className="flex items-center gap-1.5">
                {goal.status === "active" && (
                  <button
                    type="button"
                    onClick={() => onStop(false)}
                    className="kx-glass-danger flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10.5px]"
                  >
                    <Square size={10} /> {isRu ? "Пауза" : "Pause"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onStop(true)}
                  className="kx-glass-btn flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10.5px]"
                >
                  <Trash2 size={10} /> {isRu ? "Сбросить" : "Clear"}
                </button>
              </div>
            </div>
            {goal.lastReason && (
              <div className="mt-1.5 text-[11px] text-zinc-300">{goal.lastReason}</div>
            )}
            {goal.parts.length > 0 && (
              <div className="mt-2 space-y-1 border-t border-white/[0.07] pt-2">
                {goal.parts.map((p) => (
                  <div key={p.name} className="flex items-center gap-1.5 text-[11px]">
                    <CheckCircle2 size={12} className={p.done ? "text-emerald-400" : "text-zinc-600"} />
                    <span className={p.done ? "text-zinc-400 line-through" : "text-zinc-200"}>{p.name}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="space-y-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-300">
              {isRu ? "Описание цели" : "Goal objective"}
            </label>
            <textarea
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                isRu
                  ? "Например: Реализуй парсер, добавь unit-тесты и убедись, что сборка проходит без ошибок"
                  : "e.g. Implement parser, add unit tests, and ensure the build passes cleanly"
              }
              className="w-full resize-none rounded-xl border border-white/[0.12] bg-black/45 p-2.5 text-[12px] text-zinc-100 outline-none focus:border-pink-400/50"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-300">
                {isRu ? "Команда проверки (опционально)" : "Check command (optional)"}
              </label>
              <input
                value={checkCommand}
                onChange={(e) => setCheckCommand(e.target.value)}
                placeholder="npm test"
                className="w-full rounded-lg border border-white/[0.12] bg-black/45 px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-pink-400/50"
              />
            </div>

            <div>
              <label className="mb-1 flex justify-between text-[11px] font-medium text-zinc-300">
                <span>{isRu ? "Лимит ходов" : "Turn limit"}</span>
                <span className="font-mono text-pink-300">{turnLimit}</span>
              </label>
              <input
                type="range"
                min={2}
                max={30}
                value={turnLimit}
                onChange={(e) => setTurnLimit(Number(e.target.value))}
                className="mt-2 w-full accent-pink-400"
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-black/30 px-3 py-2">
            <div>
              <div className="text-[11.5px] font-medium text-zinc-100">
                {isRu ? "Продолжать полировку (Keep improving)" : "Keep improving after goal is met"}
              </div>
              <div className="text-[10px] text-zinc-400">
                {isRu
                  ? "После достижения цели тратить оставшиеся ходы на исправление шероховатостей"
                  : "Spend remaining turns fixing subtle edge cases and UX polish"}
              </div>
            </div>
            <GlassSwitch checked={keepImproving} onChange={setKeepImproving} label="Keep improving" />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="kx-glass-btn rounded-xl px-3 py-1.5 text-[11.5px]">
              {isRu ? "Закрыть" : "Close"}
            </button>
            <button
              type="button"
              disabled={!text.trim()}
              onClick={() => {
                onStart({ text: text.trim(), turnLimit, checkCommand: checkCommand.trim(), keepImproving });
                onClose();
              }}
              className="kx-btn-primary flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[11.5px] font-semibold disabled:opacity-40"
            >
              <Play size={12} />
              <span>{isRu ? "Запустить Goal Loop" : "Start Goal Loop"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const DoctorModal: React.FC<{
  report: {
    ok: boolean;
    summary: string;
    checks: Array<{ status: "ok" | "warn" | "fail"; area: string; detail: string }>;
  } | null;
  locale: string;
  onClose: () => void;
}> = ({ report, locale, onClose }) => {
  if (!report) return null;
  const isRu = locale !== "en";
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="kx-glass-surface w-full max-w-[540px] rounded-2xl p-4 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-pink-500/15 text-pink-300">
              <Stethoscope size={15} />
            </span>
            <div>
              <div className="text-[13px] font-semibold text-white">
                InvokerKX3 Doctor
              </div>
              <div className="font-mono text-[10.5px] text-zinc-400">{report.summary}</div>
            </div>
          </div>
          <button type="button" onClick={onClose} className="kx-glass-icon h-7 w-7">
            <X size={13} />
          </button>
        </div>

        <div className="max-h-[360px] space-y-1.5 overflow-y-auto pr-1">
          {report.checks.map((c) => (
            <div
              key={c.area}
              className="flex items-start gap-2 rounded-xl border border-white/[0.08] bg-black/35 px-2.5 py-2"
            >
              <span
                className={`mt-0.5 shrink-0 rounded px-1.5 py-0.2 font-mono text-[9.5px] font-bold uppercase ${
                  c.status === "ok"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : c.status === "warn"
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-rose-500/20 text-rose-300"
                }`}
              >
                {c.status}
              </span>
              <div className="min-w-0">
                <div className="font-semibold text-zinc-100">{c.area}</div>
                <div className="break-words font-mono text-[10.5px] text-zinc-400">{c.detail}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-3 flex justify-end">
          <button type="button" onClick={onClose} className="kx-btn-primary rounded-xl px-3.5 py-1.5 text-[11.5px]">
            {isRu ? "Готово" : "Done"}
          </button>
        </div>
      </div>
    </div>
  );
};
