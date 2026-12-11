import React, { useState } from "react";
import { Activity, Link2, RefreshCw } from "lucide-react";
import { DEFAULT_GATEWAY_URL, type EngineMode } from "@shared/types/settings";
import type { GatewayProbeReport } from "@shared/types/harness";
import { effectiveEngineMode } from "@shared/domain/engineModeSwitcher";
import { useWorkstationStore } from "@/store/useWorkstationStore";

export const SettingsNetworkTab: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const switchEngineMode = useWorkstationStore((s) => s.switchEngineMode);
  const gatewayStatus = useWorkstationStore((s) => s.gatewayStatus);
  const refreshGatewayStatus = useWorkstationStore((s) => s.refreshGatewayStatus);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [accessKey, setAccessKey] = useState("");
  const [deepLinkInput, setDeepLinkInput] = useState("");
  const [probe, setProbe] = useState<GatewayProbeReport | null>(null);
  const [probing, setProbing] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "working" | "failed">("all");

  if (!settings) return null;
  const activeMode = effectiveEngineMode(settings.cloud);

  const connectKey = async () => {
    if (!accessKey.trim()) return;
    const baseUrl = settings.cloud.autoBaseUrl ? DEFAULT_GATEWAY_URL : settings.cloud.baseUrl;
    const res = await window.kx3.gateway.exchangeAccessKey(baseUrl, accessKey.trim());
    if (res.ok && res.settings) {
      useWorkstationStore.setState({ settings: res.settings });
      setAccessKey("");
      await refreshGatewayStatus();
      showToast("Connected to InvokerKX3 Cloudflare God Mode!");
    } else {
      showToast(res.error ?? "Connection failed");
    }
  };

  const applyDeepLink = async () => {
    if (!deepLinkInput.trim()) return;
    const res = await window.kx3.settings.applySetupDeepLink(deepLinkInput.trim());
    if (res.ok && res.settings) {
      useWorkstationStore.setState({ settings: res.settings });
      setDeepLinkInput("");
      await refreshGatewayStatus();
      showToast(`Setup applied (${res.mode})${res.latencyMs != null ? ` · ${res.latencyMs}ms` : ""}`);
    } else {
      showToast(`Invalid setup link: ${res.error}`);
    }
  };

  const runProbe = async () => {
    setProbing(true);
    try {
      const report = await window.kx3.gateway.probeModels();
      setProbe(report);
      if (report) showToast(`Probe done: ${report.workingCount} working, ${report.failedCount} failed`);
    } finally {
      setProbing(false);
    }
  };

  const modelsToShow = (probe?.models ?? gatewayStatus?.models ?? []).filter((m) =>
    statusFilter === "all" ? true : m.status === statusFilter,
  );

  return (
    <div className="max-w-[880px] space-y-5 text-xs">
      {/* 3-Mode Engine Switcher */}
      <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4">
        <div className="mb-2 font-semibold text-[var(--kx-text)]">3-Mode Engine: GrandMaster ⇄ Hybrid ⇄ God Mode</div>
        <div className="grid gap-2 sm:grid-cols-3">
          {(
            [
              { id: "GRANDMASTER", title: "GrandMaster (BYOK)", desc: "Your own encrypted API keys locally" },
              { id: "HYBRID", title: "Hybrid (Auto-Fallback)", desc: "Cloud Gateway + local BYOK failover" },
              { id: "GOD_MODE", title: "God Mode (Cloudflare)", desc: "24/7 zero-secrets Cloudflare Workers" },
            ] as Array<{ id: EngineMode; title: string; desc: string }>
          ).map((m) => (
            <button
              key={m.id}
              onClick={() => void switchEngineMode(m.id)}
              className={`rounded-xl border p-3 text-left transition ${
                activeMode === m.id
                  ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)]/40"
                  : "border-[var(--kx-hairline)] bg-black/30 hover:border-white/25"
              }`}
            >
              <div className="font-semibold text-[var(--kx-text)]">{m.title}</div>
              <div className="mt-0.5 text-[11px] text-[var(--kx-text-muted)]">{m.desc}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Signed kx3://setup Deep Link Importer */}
      <div className="rounded-xl border border-[var(--kx-primary)]/30 bg-[var(--kx-primary)]/[0.03] p-4">
        <div className="mb-2 flex items-center gap-1.5 font-semibold text-[var(--kx-primary)]">
          <Link2 size={14} />
          <span>1-Click Signed Setup Deep Link (kx3://setup?…)</span>
        </div>
        <div className="flex gap-2">
          <input
            value={deepLinkInput}
            onChange={(e) => setDeepLinkInput(e.target.value)}
            placeholder="Paste kx3://setup?url=...&key=...&ts=...&sig=..."
            className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/45 px-3 py-1.5 font-mono outline-none"
          />
          <button
            onClick={() => void applyDeepLink()}
            className="rounded-lg px-3.5 py-1.5 font-semibold"
            style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
          >
            Verify HMAC & Apply
          </button>
        </div>
      </div>

      {/* Cloudflare Workers Gateway Configuration */}
      <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="font-semibold text-[var(--kx-text)]">Cloudflare Workers Gateway</span>
          <label className="flex items-center gap-1.5 text-[11px] text-[var(--kx-text-muted)]">
            <input
              type="checkbox"
              checked={settings.cloud.autoBaseUrl}
              onChange={(e) =>
                void saveSettings({ ...settings, cloud: { ...settings.cloud, autoBaseUrl: e.target.checked } })
              }
            />
            <span>Automatic Official Base URL</span>
          </label>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            disabled={settings.cloud.autoBaseUrl}
            value={settings.cloud.autoBaseUrl ? DEFAULT_GATEWAY_URL : settings.cloud.baseUrl}
            onChange={(e) => void saveSettings({ ...settings, cloud: { ...settings.cloud, baseUrl: e.target.value } })}
            placeholder="https://your-gateway.workers.dev"
            className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 font-mono outline-none disabled:opacity-55"
          />
          <div className="flex gap-2">
            <input
              type="password"
              value={accessKey}
              onChange={(e) => setAccessKey(e.target.value)}
              placeholder="Access Key (kx3_... or ADMIN_TOKEN)"
              className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 font-mono outline-none"
            />
            <button
              onClick={() => void connectKey()}
              className="rounded-lg bg-white/10 px-3 py-1.5 font-medium hover:bg-white/15"
            >
              Connect
            </button>
          </div>
        </div>
      </div>

      {/* Backend Control Center & Live Upstream Probe */}
      <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity size={14} className="text-[var(--kx-primary)]" />
            <span className="font-semibold">Backend Control Center & Live Model Probe</span>
            {gatewayStatus && (
              <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                ONLINE · {gatewayStatus.latencyMs}ms · {gatewayStatus.user.dailyTokensUsed.toLocaleString()}/{gatewayStatus.user.dailyTokenQuota.toLocaleString()} tok
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => void refreshGatewayStatus()}
              className="rounded border border-[var(--kx-hairline)] p-1.5 hover:bg-white/10"
              title="Refresh status"
            >
              <RefreshCw size={12} />
            </button>
            <button
              onClick={() => void runProbe()}
              disabled={probing}
              className="rounded-lg px-3 py-1 font-medium disabled:opacity-40"
              style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
            >
              {probing ? "Probing…" : "Live Probe All Models"}
            </button>
          </div>
        </div>

        {modelsToShow.length > 0 && (
          <>
            <div className="mb-2 flex gap-1">
              {(["all", "working", "failed"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setStatusFilter(f)}
                  className={`rounded px-2 py-0.5 text-[10.5px] uppercase ${statusFilter === f ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "bg-white/5 text-[var(--kx-text-muted)]"}`}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {modelsToShow.map((m) => (
                <div key={m.id} className="flex items-center justify-between rounded-lg border border-[var(--kx-hairline)] bg-black/35 px-2.5 py-1.5 font-mono text-[11px]">
                  <span className="truncate">{m.id}</span>
                  <span
                    className={
                      m.status === "working"
                        ? "text-emerald-400"
                        : m.status === "failed"
                          ? "text-red-400"
                          : m.status === "ready"
                            ? "text-sky-300"
                            : "text-[var(--kx-text-muted)]"
                    }
                  >
                    {m.status}
                    {m.latencyMs != null ? ` ${m.latencyMs}ms` : ""}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
