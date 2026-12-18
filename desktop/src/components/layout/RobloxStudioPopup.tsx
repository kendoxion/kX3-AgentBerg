import React, { useEffect, useState } from "react";
import { CheckCircle2, Gamepad2, X } from "lucide-react";
import type { RobloxStudioEventPayload } from "@shared/types/ipc";
import { useWorkstationStore } from "@/store/useWorkstationStore";

/** Pops up by itself when Roblox Studio starts; shows the auto-connect result of the Studio MCP bridge. */
export function RobloxStudioPopup(): React.ReactElement | null {
  const navigate = useWorkstationStore((s) => s.navigate);
  const [ev, setEv] = useState<RobloxStudioEventPayload | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const off = window.kx3.mcp.onRobloxStudioEvent((e) => {
      if (!e.running) {
        setEv(null);
        return;
      }
      setEv(e);
      void useWorkstationStore.getState().refreshSettings();
    });
    return off;
  }, []);

  const connected = ev?.result?.ok === true;
  useEffect(() => {
    if (!connected) return;
    const t = setTimeout(() => setEv(null), 20_000);
    return () => clearTimeout(t);
  }, [connected, ev]);

  if (!ev) return null;

  const installPlugin = async () => {
    setBusy(true);
    try {
      const res = await window.kx3.mcp.installRobloxPlugin();
      useWorkstationStore.getState().showToast(res.ok ? "Плагин установлен — перезапустите Studio" : `Плагин: ${res.error}`);
    } finally {
      setBusy(false);
    }
  };

  const retry = async (kind: "official" | "community") => {
    setBusy(true);
    try {
      const res = await window.kx3.mcp.connectRoblox(kind);
      setEv({ ...ev, kind, result: res });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      className="fixed bottom-16 right-5 z-50 w-[340px] rounded-2xl border border-sky-400/35 p-3.5 text-xs shadow-2xl"
      style={{ background: "var(--kx-surface-high)" }}
    >
      <div className="flex items-start gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
          <Gamepad2 size={16} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--kx-text)]">
            Roblox Studio обнаружена
            {connected && <CheckCircle2 size={13} className="text-emerald-400" />}
          </div>
          <div className="mt-0.5 leading-snug text-[var(--kx-text-muted)]">
            {connected
              ? `MCP подключён автоматически (${ev.kind === "official" ? "Official" : "Community"}, ${ev.result?.toolCount ?? 0} инструментов). Агент может управлять Studio напрямую.`
              : ev.result?.hint ?? ev.result?.error ?? "Подключение…"}
          </div>
        </div>
        <button onClick={() => setEv(null)} className="kx-glass-icon h-6 w-6 shrink-0" aria-label="Закрыть">
          <X size={13} />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {connected ? (
          <button
            onClick={() => {
              setEv(null);
              void navigate("chat", null);
            }}
            className="kx-btn rounded-lg px-3 py-1 text-[11.5px] font-medium text-zinc-100"
          >
            Новый чат с Studio
          </button>
        ) : (
          <>
            <button disabled={busy} onClick={() => void retry("official")} className="kx-btn rounded-lg px-3 py-1 text-[11.5px] text-zinc-100 disabled:opacity-45">
              Official
            </button>
            <button disabled={busy} onClick={() => void retry("community")} className="kx-btn rounded-lg px-3 py-1 text-[11.5px] text-zinc-100 disabled:opacity-45">
              Community
            </button>
            <button disabled={busy} onClick={() => void installPlugin()} className="kx-btn rounded-lg px-3 py-1 text-[11.5px] text-zinc-100 disabled:opacity-45">
              Плагин
            </button>
          </>
        )}
        <button
          onClick={() => {
            setEv(null);
            void navigate("skills_mcp", null);
          }}
          className="kx-btn rounded-lg px-3 py-1 text-[11.5px] text-zinc-100"
        >
          Настройки MCP
        </button>
      </div>
    </div>
  );
}
