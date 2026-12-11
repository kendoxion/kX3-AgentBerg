import React, { useState } from "react";
import { ArrowUp, MessageSquareDashed, Trash2, X } from "lucide-react";
import { useWorkstationStore } from "@/store/useWorkstationStore";

/**
 * Claude Code Desktop signature feature (Ctrl+;):
 * Contextual Side Chat that reads the current session without polluting the main thread!
 */
export const SideChatDrawer: React.FC = () => {
  const open = useWorkstationStore((s) => s.sideChatOpen);
  const setOpen = useWorkstationStore((s) => s.setSideChatOpen);
  const messages = useWorkstationStore((s) => s.sideChatMessages);
  const sendSideChat = useWorkstationStore((s) => s.sendSideChat);
  const clearSideChat = useWorkstationStore((s) => s.clearSideChat);

  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const submit = async () => {
    const q = input.trim();
    if (!q || busy) return;
    setInput("");
    setBusy(true);
    try {
      await sendSideChat(q);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed bottom-4 right-5 z-40 flex h-[480px] w-[410px] flex-col overflow-hidden rounded-2xl border border-[var(--kx-hairline)] shadow-2xl"
      style={{ background: "var(--kx-surface)" }}
    >
      <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs">
          <MessageSquareDashed size={14} className="text-[var(--kx-primary)]" />
          <span className="font-semibold text-[var(--kx-text)]">Side Chat</span>
          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[var(--kx-text-muted)]">Ctrl+;</span>
        </div>
        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <button onClick={clearSideChat} className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]" title="Очистить Side Chat">
              <Trash2 size={13} />
            </button>
          )}
          <button onClick={() => setOpen(false)} className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]" title="Закрыть">
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5 text-[13px]">
        {messages.length === 0 ? (
          <div className="rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] p-3.5 text-xs leading-relaxed text-[var(--kx-text-muted)]">
            Задайте быстрый уточняющий вопрос в контексте текущей сессии — ответ не засорит основной тред и не изменит файлы проекта.
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`whitespace-pre-wrap rounded-xl px-3 py-2 leading-relaxed ${
                m.role === "user"
                  ? "ml-6 border border-[var(--kx-hairline)] bg-white/[0.04] text-[var(--kx-text)]"
                  : "mr-3 bg-[var(--kx-surface-low)] text-[var(--kx-text)]"
              }`}
            >
              {m.content}
            </div>
          ))
        )}
        {busy && <div className="text-xs text-[var(--kx-text-muted)]">Думаю в контексте сессии…</div>}
      </div>

      <div className="flex items-center gap-2 border-t border-[var(--kx-hairline)] p-2.5">
        <input
          autoFocus
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); }
            if (e.key === "Escape") setOpen(false);
          }}
          placeholder="Быстрый вопрос без сбоя основной задачи…"
          className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/25 px-3 py-2 text-xs text-[var(--kx-text)] outline-none"
        />
        <button
          onClick={() => void submit()}
          disabled={!input.trim() || busy}
          className="flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-35"
          style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
        >
          <ArrowUp size={15} />
        </button>
      </div>
    </div>
  );
};
