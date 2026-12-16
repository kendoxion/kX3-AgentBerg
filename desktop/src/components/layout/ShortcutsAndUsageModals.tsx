import React, { useEffect, useMemo, useState } from "react";
import { Download, Gauge, Keyboard, Minimize2, RefreshCw, X } from "lucide-react";
import { formatContextWindowLabel, resolveModelContextWindow } from "@shared/domain/modelSpecs";
import type { GlobalUsageSummary, UsagePeriod } from "@shared/domain/usageStats";
import { useWorkstationStore } from "@/store/useWorkstationStore";

const SHORTCUT_GROUPS: Array<{ title: string; items: Array<{ keys: string; desc: string }> }> = [
  {
    title: "Сессии и навигация",
    items: [
      { keys: "Ctrl + N", desc: "Новая параллельная сессия" },
      { keys: "Ctrl + K", desc: "Палитра команд, сессий и избранных моделей" },
      { keys: "Ctrl + F", desc: "Поиск по текущему чату" },
      { keys: "Ctrl + ;", desc: "Открыть Side Chat в контексте сессии" },
      { keys: "Ctrl + B", desc: "Свернуть / раскрыть левый сайдбар" },
      { keys: "Ctrl + \\", desc: "Открыть / закрыть правую панель (Diff / PTY / Web)" },
      { keys: "Alt + ← / →", desc: "Назад / вперёд по истории экранов" },
    ],
  },
  {
    title: "Управление действиями и интерфейсом",
    items: [
      { keys: "Esc", desc: "Отменить генерацию / остановить инструмент / закрыть окно" },
      { keys: "Ctrl + Z", desc: "Отменить последнюю правку файла или удаление чата" },
      { keys: "Ctrl + /", desc: "Показать эту справку горячих клавиш" },
      { keys: "Ctrl + = / - / 0", desc: "Масштаб интерфейса (+10% / -10% / сброс 100%)" },
      { keys: "Ctrl + ,", desc: "Открыть настройки" },
      { keys: "Alt + Space", desc: "Глобальный Quick Summon поверх всех окон" },
    ],
  },
];

export const ShortcutsModal: React.FC = () => {
  const open = useWorkstationStore((s) => s.shortcutsModalOpen);
  const setOpen = useWorkstationStore((s) => s.setShortcutsModalOpen);
  if (!open) return null;

  return (
    <div className="kx-modal-enter fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs" onClick={() => setOpen(false)}>
      <div
        className="kx-glass-surface w-full max-w-[600px] rounded-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--kx-text)]">
            <Keyboard size={16} className="text-[var(--kx-primary)]" />
            <span>Горячие клавиши InvokerKX3</span>
          </div>
          <button onClick={() => setOpen(false)} className="kx-glass-icon h-7 w-7">
            <X size={15} />
          </button>
        </div>
        <div className="space-y-4">
          {SHORTCUT_GROUPS.map((g) => (
            <div key={g.title}>
              <div className="mb-2 text-xs font-semibold text-[var(--kx-text-muted)]">{g.title}</div>
              <div className="divide-y divide-[var(--kx-hairline)] rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)]">
                {g.items.map((it) => (
                  <div key={it.keys} className="flex items-center justify-between px-3.5 py-2 text-xs">
                    <span className="text-[var(--kx-text)]">{it.desc}</span>
                    <kbd className="rounded-md border border-[var(--kx-hairline)] bg-black/30 px-2 py-0.5 font-mono text-[11px] text-[var(--kx-primary)]">
                      {it.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const UsageModal: React.FC = () => {
  const open = useWorkstationStore((s) => s.usageModalOpen);
  const setOpen = useWorkstationStore((s) => s.setUsageModalOpen);
  const messages = useWorkstationStore((s) => s.messages);
  const activeChatId = useWorkstationStore((s) => s.activeChatId);
  const chats = useWorkstationStore((s) => s.chats);
  const modelsByProvider = useWorkstationStore((s) => s.modelsByProvider);
  const chatFilter = useWorkstationStore((s) => s.chatFilter);
  const settings = useWorkstationStore((s) => s.settings);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [period, setPeriod] = useState<UsagePeriod>("month");
  const [globalUsage, setGlobalUsage] = useState<GlobalUsageSummary | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<{
    status: string;
    currentVersion: string;
    latestVersion?: string;
    pageUrl?: string;
    downloadUrl?: string | null;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    void window.kx3.chats.getUsageSummary(period).then(setGlobalUsage).catch(() => undefined);
  }, [open, period]);

  const activeChat = chats.find((c) => c.id === activeChatId);
  const activeModelId = activeChat?.modelId ?? settings?.activeSelection?.modelId ?? null;
  const activeProviderId = activeChat?.providerId ?? settings?.activeSelection?.providerId ?? "";
  const apiWindow = modelsByProvider[activeProviderId]?.find((m) => m.id === activeModelId)?.contextWindow;

  const stats = useMemo(() => {
    let prompt = 0;
    let completion = 0;
    let cached = 0;
    let cost = 0;
    let latestContext = 0;
    for (const m of messages) {
      if (m.promptTokens) {
        prompt += m.promptTokens;
        latestContext = m.promptTokens + (m.completionTokens ?? 0);
      }
      if (m.completionTokens) completion += m.completionTokens;
      if (m.cachedTokens) cached += m.cachedTokens;
      if (m.costUsd) cost += m.costUsd;
    }
    const maxWindow = resolveModelContextWindow({
      modelId: activeModelId,
      apiContextWindow: apiWindow,
      userOverrides: settings?.chat.contextWindows,
    });
    const pct = Math.min(100, Math.round((latestContext / maxWindow) * 100));
    return { prompt, completion, cached, cost, latestContext, maxWindow, pct };
  }, [messages, activeModelId, apiWindow, settings?.chat.contextWindows]);

  if (!open) return null;

  const compactNow = async () => {
    if (!activeChatId) return;
    const res = await window.kx3.chats.compactChat(activeChatId, chatFilter === "incognito");
    setOpen(false);
    showToast(res.ok ? "Контекст сжат в handoff-резюме" : res.error ?? "Не удалось сжать контекст");
  };

  const checkUpdates = async () => {
    setCheckingUpdate(true);
    try {
      const res = await window.kx3.window.checkForUpdates();
      setUpdateInfo(res);
      if (res.status === "up_to_date") showToast(`Актуальная версия v${res.currentVersion}`);
      else if (res.status === "available") showToast(`Доступна версия v${res.latestVersion}!`);
      else showToast(res.error || "Релиз ещё не опубликован");
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <div className="kx-modal-enter fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs" onClick={() => setOpen(false)}>
      <div
        className="kx-glass-surface w-full max-w-[500px] rounded-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--kx-text)]">
            <Gauge size={16} className="text-[var(--kx-primary)]" />
            <span>Контекст, статистика моделей и обновления</span>
          </div>
          <button onClick={() => setOpen(false)} className="kx-glass-icon h-7 w-7">
            <X size={15} />
          </button>
        </div>

        {/* Active Session Context Window (Exact Model Spec) */}
        <div className="mb-3 rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] p-3.5 text-xs">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="truncate text-[var(--kx-text-muted)]">
              {activeModelId ? `Модель: ${activeModelId}` : "Заполнение окна контекста"}
            </span>
            <span className="font-mono font-semibold text-[var(--kx-primary)]">{stats.pct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full transition-all" style={{ width: `${stats.pct}%`, background: "var(--kx-primary)" }} />
          </div>
          <div className="mt-2 flex justify-between font-mono text-[11px] text-[var(--kx-text-muted)]">
            <span>{stats.latestContext.toLocaleString()} токенов</span>
            <span>
              окно {stats.maxWindow.toLocaleString()} ({formatContextWindowLabel(stats.maxWindow)})
            </span>
          </div>
        </div>

        <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg border border-[var(--kx-hairline)] bg-black/20 p-2.5">
            <div className="text-[11px] text-[var(--kx-text-muted)]">Текущий чат (Вход / Выход)</div>
            <div className="mt-0.5 font-mono text-[12px] font-semibold">
              {stats.prompt.toLocaleString()} / {stats.completion.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--kx-hairline)] bg-black/20 p-2.5">
            <div className="text-[11px] text-[var(--kx-text-muted)]">Кэш префикса / Оценка</div>
            <div className="mt-0.5 font-mono text-[12px] font-semibold">
              {stats.cached.toLocaleString()} · ${stats.cost.toFixed(4)}
            </div>
          </div>
        </div>

        {/* APK-Ported Global Multi-Period Usage Analytics */}
        <div className="mb-3 rounded-xl border border-[var(--kx-hairline)] bg-black/25 p-3 text-xs">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-semibold text-zinc-200">Общая статистика по моделям</span>
            <div className="flex gap-1">
              {(
                [
                  { id: "day", label: "День" },
                  { id: "week", label: "Неделя" },
                  { id: "month", label: "Месяц" },
                  { id: "all", label: "Всё" },
                ] as Array<{ id: UsagePeriod; label: string }>
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriod(p.id)}
                  className={`rounded-md px-2 py-0.5 text-[10.5px] ${
                    period === p.id ? "kx-btn-active" : "kx-btn"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          {globalUsage && globalUsage.replies > 0 ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[11px] text-zinc-300">
                <span>
                  {globalUsage.replies} ответов · {globalUsage.totalTokens.toLocaleString()} tok
                </span>
                <span className="text-emerald-300">
                  {globalUsage.cacheHitPct !== null ? `Cache ${globalUsage.cacheHitPct}% · ` : ""}${globalUsage.costUsd.toFixed(4)}
                </span>
              </div>
              <div className="max-h-28 space-y-1 overflow-y-auto pr-1">
                {globalUsage.models.slice(0, 6).map((m) => {
                  const share = Math.max(4, Math.round((m.totalTokens / Math.max(1, globalUsage.totalTokens)) * 100));
                  return (
                    <div key={m.modelId} className="space-y-0.5">
                      <div className="flex justify-between font-mono text-[10.5px]">
                        <span className="truncate text-zinc-200">{m.modelId}</span>
                        <span className="shrink-0 text-zinc-400">
                          {m.totalTokens.toLocaleString()} tok · ${m.costUsd.toFixed(4)}
                        </span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full bg-pink-400/80" style={{ width: `${share}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-[var(--kx-text-muted)]">За выбранный период статистика пока пуста.</div>
          )}
        </div>

        {/* Actions: Compact + GitHub Release Update Checker (Ported from APK) */}
        <div className="flex flex-wrap items-center gap-2">
          {activeChatId && (
            <button
              onClick={() => void compactNow()}
              className="kx-btn-primary flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold"
            >
              <Minimize2 size={13} />
              <span>Сжать контекст (/compact)</span>
            </button>
          )}
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={() => void checkUpdates()}
            className="kx-btn flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-zinc-200 disabled:opacity-45"
          >
            <RefreshCw size={12} className={checkingUpdate ? "animate-spin" : ""} />
            <span>Обновления</span>
          </button>
          {updateInfo?.status === "available" && (updateInfo.downloadUrl || updateInfo.pageUrl) && (
            <button
              type="button"
              onClick={() => void window.kx3.window.openExternal(updateInfo.downloadUrl || updateInfo.pageUrl!)}
              className="kx-btn-active flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold"
            >
              <Download size={12} />
              <span>v{updateInfo.latestVersion}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
