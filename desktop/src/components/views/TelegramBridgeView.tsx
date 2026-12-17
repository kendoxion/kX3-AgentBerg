import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Play,
  Save,
  Send,
  ShieldAlert,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import type { TelegramBridgeConfig, TelegramBridgeStatus } from "@shared/types/settings";
import { t } from "@/i18n/dict";
import { useWorkstationStore } from "@/store/useWorkstationStore";
import { AetherProgressBar } from "../ui/AetherProgressBar";

export const TelegramBridgeView: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const showToast = useWorkstationStore((s) => s.showToast);
  const locale = settings?.ui.locale ?? "ru";

  const [config, setConfig] = useState<TelegramBridgeConfig>({
    enabled: false,
    botToken: "",
    allowedChatIds: "",
    botUsername: "",
    systemPrefix: "You are InvokerKX3 responding via Telegram remote bridge. Be crisp and helpful.",
  });
  const [status, setStatus] = useState<TelegramBridgeStatus>({
    running: false,
    botUsername: "",
    lastError: "",
    messagesHandled: 0,
    recentLog: [],
  });
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    void window.kx3.telegram.getState().then(({ config: c, status: st }) => {
      setConfig(c);
      setStatus(st);
    });
    return window.kx3.telegram.onStatusChanged((nextStatus) => {
      setStatus(nextStatus);
    });
  }, []);

  const handleSave = async () => {
    setBusy(true);
    try {
      const res = await window.kx3.telegram.saveConfig({
        botToken: config.botToken,
        allowedChatIds: config.allowedChatIds,
        systemPrefix: config.systemPrefix,
      });
      setConfig(res.config);
      setStatus(res.status);
      showToast(t(locale, "tgSavedToast"));
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await window.kx3.telegram.testConnection(config.botToken);
      if (res.ok && res.username) {
        setConfig((c) => ({ ...c, botUsername: res.username! }));
        showToast(`${t(locale, "tgBotVerified")}: @${res.username}`);
      } else {
        showToast(res.error || "Telegram connection test failed");
      }
    } finally {
      setTesting(false);
    }
  };

  const handleToggleRun = async () => {
    setBusy(true);
    try {
      if (status.running) {
        const res = await window.kx3.telegram.stop();
        setStatus(res.status);
      } else {
        await window.kx3.telegram.saveConfig({
          botToken: config.botToken,
          allowedChatIds: config.allowedChatIds,
          systemPrefix: config.systemPrefix,
        });
        const res = await window.kx3.telegram.start();
        setStatus(res.status);
        if (!res.ok && res.error) showToast(res.error);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClearLog = async () => {
    const next = await window.kx3.telegram.clearLog();
    setStatus(next);
  };

  return (
    <section className="flex h-full flex-1 flex-col overflow-y-auto p-6" style={{ background: "var(--kx-canvas)" }}>
      <div className="mx-auto w-full max-w-[960px] space-y-5">
        {/* Header Card */}
        <div className="kx-surface-card rounded-2xl p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15"
                style={{ background: "color-mix(in srgb, var(--kx-primary) 18%, transparent)" }}
              >
                <Send size={20} className="text-[var(--kx-primary)]" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-bold text-[var(--kx-text)]">{t(locale, "tgTitle")}</h1>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-semibold ${
                      status.running
                        ? "border border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                        : "border border-white/15 bg-white/[0.05] text-[var(--kx-text-muted)]"
                    }`}
                  >
                    {status.running ? t(locale, "tgOnline") : t(locale, "tgOffline")}
                    {status.botUsername ? ` · @${status.botUsername}` : ""}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--kx-text-muted)]">{t(locale, "tgSubtitle")}</p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <div className="rounded-xl border border-[var(--kx-hairline)] bg-black/35 px-3 py-1.5 text-right">
                <div className="text-[10px] text-[var(--kx-text-muted)]">{t(locale, "tgMsgsHandled")}</div>
                <div className="font-mono text-sm font-bold text-[var(--kx-text)]">{status.messagesHandled}</div>
              </div>
              <button
                disabled={busy}
                onClick={() => void handleToggleRun()}
                className={`flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold transition ${
                  status.running
                    ? "border border-rose-500/45 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
                    : "hover:brightness-110"
                }`}
                style={
                  status.running
                    ? undefined
                    : { background: "var(--kx-primary)", color: "var(--kx-on-primary)" }
                }
              >
                {busy ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : status.running ? (
                  <Square size={13} />
                ) : (
                  <Play size={13} />
                )}
                <span>{status.running ? t(locale, "tgStopBtn") : t(locale, "tgStartBtn")}</span>
              </button>
            </div>
          </div>

          {status.running && (
            <div className="mt-4">
              <AetherProgressBar progress={null} height={10} label="Telegram bridge polling" />
            </div>
          )}

          {status.lastError && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <ShieldAlert size={14} className="shrink-0" />
              <span className="break-all font-mono text-[11px]">{status.lastError}</span>
            </div>
          )}
        </div>

        {/* Configuration Form */}
        <div className="kx-surface-card space-y-4 rounded-2xl p-5 text-xs">
          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-1.5">
              <span className="font-medium text-[var(--kx-text)]">{t(locale, "tgTokenLabel")}</span>
              <div className="flex items-center gap-1.5">
                <input
                  type={showToken ? "text" : "password"}
                  value={config.botToken}
                  onChange={(e) => setConfig((c) => ({ ...c, botToken: e.target.value }))}
                  placeholder={t(locale, "tgTokenPlaceholder")}
                  className="w-full rounded-xl border border-[var(--kx-hairline)] bg-black/45 px-3 py-2 font-mono text-xs text-[var(--kx-text)] outline-none focus:border-[var(--kx-primary)]"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.04] p-2 text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                >
                  {showToken ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </label>

            <label className="space-y-1.5">
              <span className="font-medium text-[var(--kx-text)]">{t(locale, "tgAllowedIdsLabel")}</span>
              <input
                type="text"
                value={config.allowedChatIds}
                onChange={(e) => setConfig((c) => ({ ...c, allowedChatIds: e.target.value }))}
                placeholder={t(locale, "tgAllowedIdsPlaceholder")}
                className="w-full rounded-xl border border-[var(--kx-hairline)] bg-black/45 px-3 py-2 font-mono text-xs text-[var(--kx-text)] outline-none focus:border-[var(--kx-primary)]"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="font-medium text-[var(--kx-text)]">{t(locale, "tgPrefixLabel")}</span>
            <textarea
              rows={2}
              value={config.systemPrefix}
              onChange={(e) => setConfig((c) => ({ ...c, systemPrefix: e.target.value }))}
              className="w-full resize-y rounded-xl border border-[var(--kx-hairline)] bg-black/45 px-3 py-2 text-xs text-[var(--kx-text)] outline-none focus:border-[var(--kx-primary)]"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--kx-hairline)] pt-3">
            <div className="flex items-center gap-2 text-[11px] text-[var(--kx-text-muted)]">
              <ShieldAlert size={13} className="shrink-0 text-amber-300" />
              <span>{t(locale, "tgSecurityNote")}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                disabled={testing}
                onClick={() => void handleTest()}
                className="flex items-center gap-1.5 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.05] px-3 py-2 text-xs font-medium text-[var(--kx-text)] hover:bg-white/[0.1]"
              >
                {testing ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} className="text-emerald-400" />}
                <span>{t(locale, "tgTestBtn")}</span>
              </button>
              <button
                disabled={busy}
                onClick={() => void handleSave()}
                className="flex items-center gap-1.5 rounded-xl border border-[var(--kx-primary)]/45 bg-[var(--kx-primary-container)]/45 px-3.5 py-2 text-xs font-semibold text-[var(--kx-primary)] hover:bg-[var(--kx-primary-container)]/75"
              >
                <Save size={13} />
                <span>{t(locale, "tgSaveBtn")}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Live Bridge Log */}
        <div className="kx-surface-card rounded-2xl p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--kx-text)]">
              <Terminal size={14} className="text-[var(--kx-tertiary)]" />
              <span>{t(locale, "tgLogTitle")}</span>
            </div>
            <button
              onClick={() => void handleClearLog()}
              className="flex items-center gap-1 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1 text-[11px] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
            >
              <Trash2 size={11} />
              <span>{t(locale, "tgClearLogBtn")}</span>
            </button>
          </div>
          <div className="max-h-72 overflow-y-auto rounded-xl border border-[var(--kx-hairline)] bg-black/55 p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
            {status.recentLog.length === 0 ? (
              <div className="text-[var(--kx-text-muted)]">{t(locale, "tgEmptyLog")}</div>
            ) : (
              status.recentLog.map((line, i) => (
                <div key={`${i}-${line.slice(0, 16)}`} className="whitespace-pre-wrap break-words">
                  {line}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
