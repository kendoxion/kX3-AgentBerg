import React, { useEffect, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { useWorkstationStore } from "@/store/useWorkstationStore";

type Info = Awaited<ReturnType<typeof window.kx3.window.checkForUpdates>>;

/** Blue pill shown in the top bar when a newer GitHub release exists; 1-click download + install. */
export function UpdateButton(): React.ReactElement | null {
  const showToast = useWorkstationStore((s) => s.showToast);
  const locale = useWorkstationStore((s) => s.settings?.ui.locale ?? "ru");
  const [info, setInfo] = useState<Info | null>(null);
  const [pct, setPct] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    const run = () => void window.kx3.window.checkForUpdates().then((r) => alive && setInfo(r)).catch(() => undefined);
    const first = setTimeout(run, 4000);
    const timer = setInterval(run, 30 * 60_000);
    const off = window.kx3.window.onUpdateProgress((p) => setPct(p.total > 0 ? Math.round((p.received / p.total) * 100) : 0));
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(timer);
      off();
    };
  }, []);

  if (info?.status !== "available") return null;

  const install = async () => {
    if (pct !== null) return;
    if (!info.downloadUrl) {
      if (info.pageUrl) void window.kx3.window.openExternal(info.pageUrl);
      return;
    }
    setPct(0);
    const res = await window.kx3.window.downloadAndInstallUpdate(info.downloadUrl);
    if (!res.ok) {
      setPct(null);
      showToast(`${locale === "en" ? "Update failed" : "Не удалось обновить"}: ${res.error ?? ""}`);
      if (info.pageUrl) void window.kx3.window.openExternal(info.pageUrl);
    }
  };

  const label =
    pct !== null
      ? `${locale === "en" ? "Downloading" : "Загрузка"} ${pct}%`
      : `${locale === "en" ? "Update to" : "Обновить до"} v${info.latestVersion}`;

  return (
    <button
      type="button"
      onClick={() => void install()}
      disabled={pct !== null}
      title={locale === "en" ? "Download and install the latest version from GitHub" : "Скачать и установить новую версию с GitHub"}
      className="no-drag relative flex h-[24px] shrink-0 items-center gap-1.5 overflow-hidden rounded-full bg-[#3d6fe8] px-3 text-[11px] font-medium text-white transition hover:bg-[#4d7cf0] disabled:cursor-wait"
    >
      {pct !== null && <span className="absolute inset-y-0 left-0 bg-white/25" style={{ width: `${pct}%` }} />}
      <span className="relative flex items-center gap-1.5">
        {pct !== null ? <Loader2 size={11} className="animate-spin" /> : null}
        {label}
        {pct === null && <ArrowRight size={11} />}
      </span>
    </button>
  );
}
