import React, { useMemo } from "react";
import { Gauge, Keyboard, Minimize2, X } from "lucide-react";
import { useWorkstationStore } from "@/store/useWorkstationStore";

const SHORTCUT_GROUPS: Array<{ title: string; items: Array<{ keys: string; desc: string }> }> = [
  {
    title: "Сессии и навигация",
    items: [
      { keys: "Ctrl + N", desc: "Новая параллельная сессия" },
      { keys: "Ctrl + K", desc: "Палитра команд, сессий и избранных моделей" },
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs" onClick={() => setOpen(false)}>
      <div
        className="w-full max-w-[600px] rounded-2xl border border-[var(--kx-hairline)] p-5 shadow-2xl"
        style={{ background: "var(--kx-surface)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--kx-text)]">
            <Keyboard size={16} className="text-[var(--kx-primary)]" />
            <span>Горячие клавиши InvokerKX3 / Claude Code</span>
          </div>
          <button onClick={() => setOpen(false)} className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10">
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
  const chatFilter = useWorkstationStore((s) => s.chatFilter);
  const settings = useWorkstationStore((s) => s.settings);
  const showToast = useWorkstationStore((s) => s.showToast);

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
    const maxWindow = settings?.chat.compactSuggestAt ? settings.chat.compactSuggestAt * 2 : 200_000;
    const pct = Math.min(100, Math.round((latestContext / maxWindow) * 100));
    return { prompt, completion, cached, cost, latestContext, maxWindow, pct };
  }, [messages, settings?.chat.compactSuggestAt]);

  if (!open) return null;

  const compactNow = async () => {
    if (!activeChatId) return;
    const res = await window.kx3.chats.compactChat(activeChatId, chatFilter === "incognito");
    setOpen(false);
    showToast(res.ok ? "Контекст сжат в handoff-резюме" : res.error ?? "Не удалось сжать контекст");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs" onClick={() => setOpen(false)}>
      <div
        className="w-full max-w-[440px] rounded-2xl border border-[var(--kx-hairline)] p-5 shadow-2xl"
        style={{ background: "var(--kx-surface)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--kx-text)]">
            <Gauge size={16} className="text-[var(--kx-primary)]" />
            <span>Контекстное окно и расход сессии</span>
          </div>
          <button onClick={() => setOpen(false)} className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10">
            <X size={15} />
          </button>
        </div>

        <div className="mb-4 rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] p-3.5 text-xs">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[var(--kx-text-muted)]">Заполнение окна контекста</span>
            <span className="font-mono font-semibold text-[var(--kx-primary)]">{stats.pct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full transition-all" style={{ width: `${stats.pct}%`, background: "var(--kx-primary)" }} />
          </div>
          <div className="mt-2 flex justify-between font-mono text-[11px] text-[var(--kx-text-muted)]">
            <span>{stats.latestContext.toLocaleString()} токенов</span>
            <span>лимит ~{Math.round(stats.maxWindow / 1000)}k</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg border border-[var(--kx-hairline)] bg-black/20 p-2.5">
            <div className="text-[11px] text-[var(--kx-text-muted)]">Вход / Выход</div>
            <div className="mt-0.5 font-mono text-[12.5px] font-semibold">
              {stats.prompt.toLocaleString()} / {stats.completion.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--kx-hairline)] bg-black/20 p-2.5">
            <div className="text-[11px] text-[var(--kx-text-muted)]">Кэш префикса / Оценка</div>
            <div className="mt-0.5 font-mono text-[12.5px] font-semibold">
              {stats.cached.toLocaleString()} · ${stats.cost.toFixed(4)}
            </div>
          </div>
        </div>

        {activeChatId && (
          <button
            onClick={() => void compactNow()}
            className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold"
            style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
          >
            <Minimize2 size={13} />
            <span>Сжать контекст (/compact)</span>
          </button>
        )}
      </div>
    </div>
  );
};
