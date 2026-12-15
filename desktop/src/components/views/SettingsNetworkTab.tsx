import React, { useEffect, useState } from "react";
import { Activity, Globe, Link2, Power, RefreshCw, Shield, Trash2, Zap } from "lucide-react";
import { DEFAULT_GATEWAY_URL, type EngineMode, type VpnRoutingMode } from "@shared/types/settings";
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
  const [vpnUriInput, setVpnUriInput] = useState("");
  const [vpnStatus, setVpnStatus] = useState<Awaited<ReturnType<typeof window.kx3.vpn.getStatus>> | null>(null);
  const [vpnPings, setVpnPings] = useState<Record<string, number | null>>({});

  useEffect(() => {
    void window.kx3.vpn.getStatus().then(setVpnStatus);
    const off = window.kx3.vpn.onStatusChanged((st) => setVpnStatus(st as typeof vpnStatus));
    return () => off();
  }, []);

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
      {/* Built-in VPN, Split-Tunnel & DNS-over-HTTPS Engine */}
      <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield size={14} className={vpnStatus?.connected ? "text-emerald-400" : "text-[var(--kx-primary)]"} />
            <span className="font-semibold text-[var(--kx-text)]">Built-in VPN, Proxy & Split-Tunnel</span>
            {vpnStatus?.connected ? (
              <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                CONNECTED · {vpnStatus.activeNodeName} ({vpnStatus.runningEngine})
              </span>
            ) : (
              <span className="rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-[var(--kx-text-muted)]">
                OFF
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={async () => {
                const nodes = settings.network.vpn?.nodes ?? [];
                if (nodes.length === 0) return showToast("Import a node first");
                const res = await window.kx3.vpn.pingAll(nodes);
                setVpnPings(res);
                showToast(`Pinged ${nodes.length} node(s)`);
              }}
              className="flex items-center gap-1 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1 text-[11px] hover:bg-white/[0.09]"
            >
              <Zap size={11} />
              <span>Ping All</span>
            </button>
            <button
              onClick={async () => {
                if (vpnStatus?.connected) {
                  await window.kx3.vpn.disconnect();
                  setVpnStatus(await window.kx3.vpn.getStatus());
                  showToast("VPN disconnected");
                } else {
                  const st = await window.kx3.vpn.connect(settings.network.vpn);
                  setVpnStatus(st);
                  showToast(st.connected ? `VPN connected: ${st.activeNodeName}` : st.lastError ?? "VPN failed");
                }
              }}
              className="flex items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-semibold"
              style={{
                background: vpnStatus?.connected ? "rgba(239,68,68,0.2)" : "var(--kx-primary)",
                color: vpnStatus?.connected ? "#fca5a5" : "var(--kx-on-primary)",
              }}
            >
              <Power size={11} />
              <span>{vpnStatus?.connected ? "Disconnect" : "Connect VPN"}</span>
            </button>
          </div>
        </div>

        <div className="mb-2.5 flex flex-wrap items-center gap-2">
          <input
            value={vpnUriInput}
            onChange={(e) => setVpnUriInput(e.target.value)}
            placeholder="Paste vless://, vmess://, trojan://, ss://, hy2://, socks5://, http://, or WireGuard conf…"
            className="min-w-[260px] flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/45 px-3 py-1.5 font-mono text-[11px] outline-none"
          />
          <button
            onClick={async () => {
              if (!vpnUriInput.trim()) return;
              const res = await window.kx3.vpn.importUris(vpnUriInput.trim());
              if (res.ok) {
                setVpnUriInput("");
                await useWorkstationStore.getState().refreshSettings();
                showToast(`Imported ${res.added} VPN/proxy node(s)`);
              } else {
                showToast("No valid VPN or proxy URI found");
              }
            }}
            className="rounded-lg bg-white/10 px-3 py-1.5 font-medium hover:bg-white/15"
          >
            Import Nodes
          </button>
          <select
            value={settings.network.vpn?.routingMode ?? "AI_AND_BROWSER"}
            onChange={(e) => {
              const routingMode = e.target.value as VpnRoutingMode;
              const curVpn = settings.network.vpn ?? {
                enabled: false,
                routingMode: "AI_AND_BROWSER" as const,
                activeNodeId: null,
                autoFastest: true,
                killSwitch: false,
                localSocksPort: 10808,
                localHttpPort: 10809,
                nodes: [],
                subscriptionUrls: [],
              };
              void saveSettings({ ...settings, network: { ...settings.network, vpn: { ...curVpn, routingMode } } });
            }}
            className="rounded-lg border border-[var(--kx-hairline)] bg-black/50 px-2.5 py-1.5 text-[11px] outline-none"
          >
            <option value="AI_AND_BROWSER" className="bg-[#111]">Split-Tunnel: AI + Browser (Bypass Localhost)</option>
            <option value="ALL_APP" className="bg-[#111]">All App Traffic (Bypass Localhost)</option>
            <option value="OFF" className="bg-[#111]">Routing Off</option>
          </select>
        </div>

        {(settings.network.vpn?.nodes ?? []).length > 0 && (
          <div className="mb-3 grid gap-1.5 sm:grid-cols-2">
            {(settings.network.vpn?.nodes ?? []).map((n) => {
              const selected = settings.network.vpn?.activeNodeId === n.id;
              const ping = vpnPings[n.id];
              return (
                <div
                  key={n.id}
                  onClick={() => {
                    const curVpn = settings.network.vpn!;
                    void saveSettings({ ...settings, network: { ...settings.network, vpn: { ...curVpn, activeNodeId: n.id } } });
                  }}
                  className={`flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-1.5 transition ${
                    selected ? "border-[var(--kx-primary)]/60 bg-[var(--kx-primary-container)]/35" : "border-[var(--kx-hairline)] bg-black/30 hover:border-white/20"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--kx-text)]">{n.name}</div>
                    <div className="truncate font-mono text-[10px] text-[var(--kx-text-muted)]">
                      {n.protocol.toUpperCase()} · {n.host}:{n.port}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {ping !== undefined && (
                      <span className={`font-mono text-[10px] ${ping != null ? "text-emerald-400" : "text-red-400"}`}>
                        {ping != null ? `${ping}ms` : "timeout"}
                      </span>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        const curVpn = settings.network.vpn!;
                        void saveSettings({
                          ...settings,
                          network: {
                            ...settings.network,
                            vpn: { ...curVpn, nodes: curVpn.nodes.filter((x) => x.id !== n.id) },
                          },
                        });
                      }}
                      className="rounded p-0.5 text-red-400/70 hover:bg-red-500/15"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Direct Proxy & DNS-over-HTTPS Controls */}
        <div className="grid gap-2 border-t border-[var(--kx-hairline)] pt-3 sm:grid-cols-2">
          <div className="flex items-center gap-2">
            <Globe size={12} className="shrink-0 text-[var(--kx-text-muted)]" />
            <input
              value={settings.network.proxyUrl}
              onChange={(e) => void saveSettings({ ...settings, network: { ...settings.network, proxyUrl: e.target.value } })}
              placeholder="Direct Proxy URL (socks5://127.0.0.1:1080 or http://...)"
              className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1 font-mono text-[11px] outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--kx-text-muted)]">
              <input
                type="checkbox"
                checked={settings.network.dohEnabled}
                onChange={(e) => void saveSettings({ ...settings, network: { ...settings.network, dohEnabled: e.target.checked } })}
              />
              <span>DoH</span>
            </label>
            <input
              value={settings.network.dohUrl}
              onChange={(e) => void saveSettings({ ...settings, network: { ...settings.network, dohUrl: e.target.value } })}
              placeholder="https://cloudflare-dns.com/dns-query"
              className="flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1 font-mono text-[11px] outline-none"
            />
          </div>
        </div>
        {vpnStatus?.lastError && (
          <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
            {vpnStatus.lastError}
          </div>
        )}
      </div>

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
