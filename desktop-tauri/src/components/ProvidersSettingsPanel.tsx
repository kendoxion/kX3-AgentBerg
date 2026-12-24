import { useEffect, useMemo, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import {
  ArrowUpCircle,
  Download,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldOff,
  Trash2,
  X,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import type { ApiFormat, AppSettings, PermissionMode, ProviderProfile } from "@/types";

function CodexLogo({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className}>
      <path d="M12 3.2c2.2 0 4.1 1.2 5.1 3.1 1.9.4 3.4 2.1 3.4 4.2 0 1.3-.5 2.4-1.4 3.2.2 2-1 4-3 4.6-1.2.4-2.5.2-3.5-.4-1.4 1.4-3.7 1.7-5.5.6-1.6-1-2.5-2.7-2.4-4.5-1.5-1.2-2-3.3-1.2-5.1.8-1.7 2.5-2.7 4.3-2.6C8.8 4.4 10.3 3.2 12 3.2Z" />
      <circle cx="12" cy="12" r="2.7" />
    </svg>
  );
}

function ClaudeLogo({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 2.2 13.6 8.3 18.8 4.6 15.6 10.1 21.8 11.4 15.8 13.2 19.6 18.4 13.8 15.4 12.6 21.8 10.7 15.7 5.2 19.2 8.5 13.8 2.2 12.6 8.3 10.8 4.6 5.5 10.3 8.6Z" />
    </svg>
  );
}

function Switch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={`relative inline-flex h-[20px] w-[36px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 ${
        checked ? "bg-primary" : "bg-white/[0.14]"
      }`}
    >
      <span
        className={`inline-block h-[14px] w-[14px] transform rounded-full bg-white shadow transition-transform duration-150 ${
          checked ? "translate-x-[19px]" : "translate-x-[3px]"
        }`}
      />
    </button>
  );
}

function InlineAuthTerminal({
  sessionId,
  providerName,
  onDone,
}: {
  sessionId: string;
  providerName: string;
  onDone: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const term = new XTerm({
      cursorBlink: true,
      fontFamily: "JetBrains Mono, Cascadia Code, Consolas, monospace",
      fontSize: 12,
      rows: 13,
      theme: {
        background: "#0d090f",
        foreground: "#f4eef7",
        cursor: "#e879f9",
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon());
    term.open(el);
    requestAnimationFrame(() => {
      try {
        fit.fit();
        void tauriBridge.pty.resize(sessionId, term.cols, term.rows);
      } catch {
        // ignore
      }
    });
    term.onData((data) => {
      void tauriBridge.pty.write(sessionId, data);
    });

    let unData: (() => void) | undefined;
    let unExit: (() => void) | undefined;

    void tauriBridge.pty
      .onData((ev) => {
        if (ev.sessionId === sessionId) term.write(ev.data);
      })
      .then((u) => {
        unData = u;
      });
    void tauriBridge.pty
      .onExit((ev) => {
        if (ev.sessionId === sessionId) {
          term.writeln("\r\n\x1b[32m[Sign-in process finished — click Re-check status]\x1b[0m");
        }
      })
      .then((u) => {
        unExit = u;
      });

    term.focus();

    return () => {
      unData?.();
      unExit?.();
      term.dispose();
    };
  }, [sessionId]);

  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-primary/40 bg-[#0d090f]">
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11.5px]">
        <span className="font-medium text-foreground">
          {providerName} Sign-in Terminal (complete OAuth in browser or terminal below)
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onDone}
            className="rounded-md bg-primary px-2.5 py-0.5 text-[11px] font-medium text-white hover:opacity-90"
          >
            Done · Re-check status
          </button>
          <button
            type="button"
            onClick={onDone}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div ref={hostRef} className="h-[210px] w-full overflow-hidden" />
    </div>
  );
}

const ADDABLE_TEMPLATES: Array<{ label: string; format: ApiFormat; baseUrl: string; defaultModel: string }> = [
  { label: "OpenAI API", format: "OPENAI", baseUrl: "https://api.openai.com/v1", defaultModel: "gpt-6.3-astra" },
  { label: "Anthropic API", format: "ANTHROPIC", baseUrl: "https://api.anthropic.com/v1", defaultModel: "claude-opus-5-5" },
  { label: "DeepSeek", format: "DEEPSEEK", baseUrl: "https://api.deepseek.com/v1", defaultModel: "deepseek-v4-pro" },
  { label: "Google Gemini", format: "GEMINI", baseUrl: "https://generativelanguage.googleapis.com/v1beta", defaultModel: "gemini-4-carbon" },
  { label: "OpenRouter", format: "OPENAI", baseUrl: "https://openrouter.ai/api/v1", defaultModel: "anthropic/claude-opus-5-5" },
  { label: "KX3 Cloud Gateway", format: "KX3_GATEWAY", baseUrl: "https://kx3ag-gateway.kendoxion.workers.dev/v1", defaultModel: "gpt-6.3-astra" },
  { label: "Local Ollama / llama.cpp", format: "LOCAL_OPENAI", baseUrl: "http://127.0.0.1:11434/v1", defaultModel: "DeepSeek-V4.1-Flash-1214" },
];

export function ProvidersSettingsPanel({
  settings,
  patch,
}: {
  settings: AppSettings;
  patch: (updater: (cur: AppSettings) => AppSettings) => void;
}) {
  const projects = useAppStore((s) => s.projects);
  const cliStatuses = useAppStore((s) => s.cliStatuses);
  const cliCheckedAt = useAppStore((s) => s.cliCheckedAt);
  const cliProbing = useAppStore((s) => s.cliProbing);
  const refreshCliStatuses = useAppStore((s) => s.refreshCliStatuses);
  const importLegacyKx3Settings = useAppStore((s) => s.importLegacyKx3Settings);
  const pushToast = useAppStore((s) => s.pushToast);

  const [selectedId, setSelectedId] = useState<string>(settings.providers[0]?.id ?? "codex-cli");
  const [scopeProject, setScopeProject] = useState<string>("all");
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [installLog, setInstallLog] = useState<string | null>(null);
  const [authSession, setAuthSession] = useState<{ providerId: string; sessionId: string } | null>(null);

  useEffect(() => {
    void refreshCliStatuses();
  }, [refreshCliStatuses]);

  const visibleProviders = useMemo(() => {
    // Always show Codex & Claude first (matching Screenshot 3), plus any enabled or custom API providers
    return settings.providers.filter(
      (p) =>
        p.format === "CODEX_CLI" ||
        p.format === "CLAUDE_CLI" ||
        p.enabled ||
        p.apiKey.trim().length > 0 ||
        p.id.startsWith("custom-"),
    );
  }, [settings.providers]);

  const selectedProvider =
    settings.providers.find((p) => p.id === selectedId) ?? visibleProviders[0] ?? settings.providers[0];
  const selectedIndex = settings.providers.findIndex((p) => p.id === selectedProvider?.id);
  const isCli = selectedProvider?.format === "CODEX_CLI" || selectedProvider?.format === "CLAUDE_CLI";
  const cliSt = selectedProvider ? cliStatuses[selectedProvider.id] : undefined;
  const hostName = settings.devices.deviceName || "LOCAL-HOST";

  // Build available model options for New threads card (Screenshot 4)
  const readyModels = useMemo(() => {
    const out: Array<{ key: string; label: string; providerId: string; modelId: string }> = [];
    for (const p of settings.providers) {
      if (!p.enabled) continue;
      if (p.format === "CLAUDE_CLI" || p.format === "CODEX_CLI") {
        const st = cliStatuses[p.id];
        if (st && st.status === "ready") {
          for (const m of st.models) {
            out.push({ key: `${p.id}::${m.id}`, label: `${p.name} · ${m.name}`, providerId: p.id, modelId: m.id });
          }
        }
      } else if (p.apiKey.trim().length > 0 || p.format === "LOCAL_OPENAI") {
        out.push({
          key: `${p.id}::${p.defaultModel}`,
          label: `${p.name} · ${p.defaultModel}`,
          providerId: p.id,
          modelId: p.defaultModel,
        });
      }
    }
    return out;
  }, [settings.providers, cliStatuses]);

  const checkedAgoText = useMemo(() => {
    if (cliProbing) return "Checking…";
    if (!cliCheckedAt) return "Check status";
    const sec = Math.floor((Date.now() - cliCheckedAt) / 1000);
    if (sec < 45) return "Checked just now";
    return `Checked ${Math.floor(sec / 60)}m ago`;
  }, [cliCheckedAt, cliProbing]);

  const handleInstallCli = async (prov: ProviderProfile) => {
    setInstallingId(prov.id);
    setInstallLog(null);
    try {
      const res = await tauriBridge.cli.install(prov.id);
      setInstallLog(res.output.trim() || (res.ok ? "Installed successfully." : "Installation returned an error."));
      await refreshCliStatuses();
      pushToast(
        res.ok ? `${prov.name} runtime ready` : `${prov.name} install finished with errors`,
        res.status.message,
        res.ok ? "success" : "error",
      );
    } catch (e) {
      pushToast("Install failed", String(e), "error");
    } finally {
      setInstallingId(null);
    }
  };

  const handleSignIn = async (prov: ProviderProfile) => {
    try {
      if (authSession) {
        await tauriBridge.pty.kill(authSession.sessionId).catch(() => {});
      }
      const spawned = await tauriBridge.cli.startSignin(prov.id);
      setAuthSession({ providerId: prov.id, sessionId: spawned.sessionId });
    } catch (e) {
      pushToast("Sign-in failed", String(e), "error");
    }
  };

  const handleCloseAuthTerminal = async () => {
    if (authSession) {
      await tauriBridge.pty.kill(authSession.sessionId).catch(() => {});
      setAuthSession(null);
    }
    await refreshCliStatuses();
  };

  const handleSignOut = async (prov: ProviderProfile) => {
    try {
      await tauriBridge.cli.signout(prov.id);
      await refreshCliStatuses();
      pushToast("Signed out", `Logged out from ${prov.name}.`, "info");
    } catch (e) {
      pushToast("Sign-out failed", String(e), "error");
    }
  };

  const handleTestApi = async (prov: ProviderProfile) => {
    setTestingId(prov.id);
    try {
      const res = await tauriBridge.chat.testProvider(prov.id);
      pushToast(
        res.ok ? `${prov.name} connected` : `${prov.name} error`,
        `${res.message} (${res.latencyMs}ms · ${res.modelCount} models)`,
        res.ok ? "success" : "error",
      );
    } catch (e) {
      pushToast("Test failed", String(e), "error");
    } finally {
      setTestingId(null);
    }
  };

  const handleAddTemplate = (tpl: (typeof ADDABLE_TEMPLATES)[number]) => {
    setAddMenuOpen(false);
    // If an existing built-in provider matches format & isn't visible yet, enable & select it
    const existingIdx = settings.providers.findIndex(
      (p) => p.format === tpl.format && p.baseUrl === tpl.baseUrl && !p.enabled,
    );
    if (existingIdx !== -1) {
      const id = settings.providers[existingIdx].id;
      patch((s) => {
        s.providers[existingIdx].enabled = true;
        return s;
      });
      setSelectedId(id);
      return;
    }
    const id = `custom-${Date.now()}`;
    patch((s) => {
      s.providers.push({
        id,
        name: tpl.label,
        format: tpl.format,
        baseUrl: tpl.baseUrl,
        apiKey: "",
        enabled: true,
        defaultModel: tpl.defaultModel,
        extraHeaders: [],
        binaryPath: "",
        homePath: "",
        launchArgs: [],
        usageAccess: true,
      });
      return s;
    });
    setSelectedId(id);
  };

  const handleUpdateAll = async () => {
    for (const p of settings.providers) {
      if ((p.format === "CLAUDE_CLI" || p.format === "CODEX_CLI") && cliStatuses[p.id]?.installed) {
        await handleInstallCli(p);
      }
    }
    await refreshCliStatuses();
  };

  return (
    <div className="space-y-6">
      {/* Scope bar matching Screenshot 3: Applying settings for [All projects v] on [WIN-...] */}
      <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
        <span>Applying settings for</span>
        <select
          value={scopeProject}
          onChange={(e) => setScopeProject(e.target.value)}
          className="h-7 rounded-lg border border-white/[0.11] bg-card px-2.5 text-[12px] font-medium text-foreground outline-none"
        >
          <option value="all" className="bg-[#1b151e]">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id} className="bg-[#1b151e]">{p.name}</option>
          ))}
        </select>
        <span>on</span>
        <span className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.11] bg-card px-2.5 font-mono text-[12px] text-foreground">
          <Server className="h-3.5 w-3.5 text-muted-foreground" />
          <span>{hostName}</span>
        </span>
      </div>

      {/* Providers header row matching Screenshot 3 */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h3 className="text-[14px] font-semibold text-foreground">Providers</h3>
            <button
              type="button"
              onClick={() => setAddMenuOpen((v) => !v)}
              title="Add provider"
              className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-4 text-[12px]">
            <button
              type="button"
              onClick={() => void importLegacyKx3Settings()}
              title="Import provider configs from Electron KX3"
              className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Import KX3</span>
            </button>
            <button
              type="button"
              onClick={() => void handleUpdateAll()}
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              Update all
            </button>
            <button
              type="button"
              onClick={() => void refreshCliStatuses()}
              className="inline-flex items-center gap-1.5 text-foreground/90 transition-colors hover:text-white"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${cliProbing ? "animate-spin" : ""}`} />
              <span>{checkedAgoText}</span>
            </button>
          </div>
        </div>

        {/* Master-Detail Providers Card matching Screenshot 3 1:1 */}
        <div className="flex min-h-[460px] overflow-hidden rounded-xl border border-white/[0.08] bg-card">
          {/* Left provider list column */}
          <div className="flex w-[262px] shrink-0 flex-col border-r border-white/[0.07] bg-black/15">
            <div className="flex-1 divide-y divide-white/[0.05]">
              {visibleProviders.map((prov) => {
                const pIdx = settings.providers.findIndex((x) => x.id === prov.id);
                const isSelected = prov.id === selectedProvider?.id;
                const st = cliStatuses[prov.id];
                const isProvCli = prov.format === "CODEX_CLI" || prov.format === "CLAUDE_CLI";
                const apiReady = !isProvCli && (prov.apiKey.trim().length > 0 || prov.format === "LOCAL_OPENAI");

                const dotColor = isProvCli
                  ? st?.status === "ready"
                    ? "bg-emerald-400"
                    : st?.status === "not_authenticated"
                      ? "bg-rose-500"
                      : "bg-rose-500"
                  : apiReady
                    ? "bg-emerald-400"
                    : "bg-amber-400";

                const subtitle = isProvCli
                  ? st
                    ? st.status === "ready"
                      ? `Ready · ${st.accountLabel ?? "Signed in"}`
                      : st.status === "not_authenticated"
                        ? `Not authenticated · ${st.message}`
                        : `Not found · ${st.message}`
                    : "Checking CLI…"
                  : apiReady
                    ? `Ready · ${prov.defaultModel}`
                    : "API key required";

                return (
                  <div
                    key={prov.id}
                    onClick={() => setSelectedId(prov.id)}
                    className={`flex cursor-pointer items-start gap-2.5 px-3.5 py-3 transition-colors ${
                      isSelected ? "bg-white/[0.07]" : "hover:bg-white/[0.03]"
                    }`}
                  >
                    <div className="mt-0.5 shrink-0 text-foreground/85">
                      {prov.format === "CODEX_CLI" ? (
                        <CodexLogo className="h-4 w-4 text-foreground/80" />
                      ) : prov.format === "CLAUDE_CLI" ? (
                        <ClaudeLogo className="h-4 w-4 text-[#d97757]" />
                      ) : (
                        <Server className="h-4 w-4 text-indigo-300" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-medium text-foreground">
                          {prov.name}
                        </span>
                        {st?.version && (
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {st.version}
                          </span>
                        )}
                        {st?.installed && (
                          <ArrowUpCircle className="h-3 w-3 shrink-0 text-muted-foreground/75" />
                        )}
                      </div>
                      <div className="mt-1 flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground">
                        <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
                        <span className="line-clamp-2">{subtitle}</span>
                      </div>
                    </div>

                    <div className="mt-1">
                      <Switch
                        checked={prov.enabled}
                        onChange={(v) =>
                          patch((s) => {
                            if (pIdx !== -1) s.providers[pIdx].enabled = v;
                            return s;
                          })
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* + Add provider button matching Screenshot 3 */}
            <div className="relative border-t border-white/[0.06] p-2.5">
              <button
                type="button"
                onClick={() => setAddMenuOpen((v) => !v)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] text-foreground/85 transition-colors hover:bg-white/[0.06]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add provider</span>
              </button>

              {addMenuOpen && (
                <div className="absolute bottom-11 left-2 right-2 z-30 rounded-xl border border-white/[0.12] bg-popover p-1.5 shadow-2xl">
                  <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Direct API & Local Providers
                  </div>
                  {ADDABLE_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => handleAddTemplate(tpl)}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-foreground/90 hover:bg-white/[0.07]"
                    >
                      <span>{tpl.label}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">{tpl.format}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right detail pane matching Screenshot 3 */}
          {selectedProvider && selectedIndex !== -1 && (
            <div className="min-w-0 flex-1 overflow-y-auto p-5">
              {/* Top header */}
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {selectedProvider.format === "CODEX_CLI" ? (
                    <CodexLogo className="h-4 w-4 text-foreground/85" />
                  ) : selectedProvider.format === "CLAUDE_CLI" ? (
                    <ClaudeLogo className="h-4 w-4 text-[#d97757]" />
                  ) : (
                    <Server className="h-4 w-4 text-indigo-300" />
                  )}
                  <h4 className="text-[14.5px] font-semibold text-foreground">{selectedProvider.name}</h4>
                  {cliSt?.version && (
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                      {cliSt.version}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    title="Reset provider defaults"
                    onClick={() =>
                      patch((s) => {
                        if (selectedProvider.format === "CODEX_CLI") {
                          s.providers[selectedIndex].binaryPath = "codex";
                          s.providers[selectedIndex].homePath = "";
                          s.providers[selectedIndex].launchArgs = [];
                        } else if (selectedProvider.format === "CLAUDE_CLI") {
                          s.providers[selectedIndex].binaryPath = "claude";
                          s.providers[selectedIndex].homePath = "";
                          s.providers[selectedIndex].launchArgs = [];
                        }
                        return s;
                      })
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                  {!isCli && (
                    <button
                      type="button"
                      title="Remove provider"
                      onClick={() => {
                        patch((s) => {
                          if (selectedProvider.id.startsWith("custom-")) {
                            s.providers = s.providers.filter((p) => p.id !== selectedProvider.id);
                          } else {
                            s.providers[selectedIndex].enabled = false;
                            s.providers[selectedIndex].apiKey = "";
                          }
                          return s;
                        });
                        setSelectedId("codex-cli");
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {isCli ? (
                <div className="space-y-5">
                  {/* Status block matching Screenshot 3 */}
                  <div>
                    <div className="mb-1 text-[12.5px] font-medium text-foreground">Status</div>
                    <div className="flex items-center gap-2 text-[12px]">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          cliSt?.status === "ready"
                            ? "bg-emerald-400"
                            : cliSt?.status === "not_authenticated"
                              ? "bg-amber-400"
                              : "bg-rose-500"
                        }`}
                      />
                      <span className="font-medium text-foreground/90">
                        {cliSt?.status === "ready"
                          ? `Ready${cliSt.accountLabel ? ` · ${cliSt.accountLabel}` : ""}`
                          : cliSt?.status === "not_authenticated"
                            ? "Not authenticated"
                            : "Not found"}
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
                      {cliSt?.message ?? "Probing local installation…"}
                    </p>
                    {cliSt?.resolvedBinary && (
                      <p className="mt-1 font-mono text-[11px] text-muted-foreground/80">
                        Resolved: {cliSt.resolvedBinary}
                      </p>
                    )}
                  </div>

                  {/* Display name */}
                  <div className="flex items-center justify-between gap-4 border-t border-white/[0.06] pt-4">
                    <div className="text-[12.5px] font-medium text-foreground">Display name</div>
                    <input
                      value={selectedProvider.name}
                      onChange={(e) =>
                        patch((s) => {
                          s.providers[selectedIndex].name = e.target.value;
                          return s;
                        })
                      }
                      className="h-8 w-52 rounded-lg border border-white/[0.1] bg-black/25 px-2.5 text-[12.5px] text-foreground outline-none focus:border-primary"
                    />
                  </div>

                  {/* Usage access */}
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[12.5px] font-medium text-foreground">Usage access</div>
                      <div className="text-[11.5px] text-muted-foreground">Reads its session history.</div>
                    </div>
                    <Switch
                      checked={selectedProvider.usageAccess}
                      onChange={(v) =>
                        patch((s) => {
                          s.providers[selectedIndex].usageAccess = v;
                          return s;
                        })
                      }
                    />
                  </div>

                  {/* Setup section matching Screenshot 3 */}
                  <div className="space-y-4 border-t border-white/[0.06] pt-4">
                    <div className="text-[13px] font-semibold text-foreground">Setup</div>

                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[12.5px] font-medium text-foreground">Environment</div>
                        <div className="text-[11.5px] text-muted-foreground">Device that runs this provider.</div>
                      </div>
                      <span className="font-mono text-[12px] text-foreground/85">{hostName}</span>
                    </div>

                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[12.5px] font-medium text-foreground">Runtime</div>
                        <div className="text-[11.5px] text-muted-foreground">
                          Install and manage {selectedProvider.name}.
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1.5">
                        <span className="text-[11.5px] text-muted-foreground">
                          {cliSt?.installed ? `${cliSt.version ?? "Installed"}` : "Not installed."}
                        </span>
                        <button
                          type="button"
                          disabled={installingId === selectedProvider.id}
                          onClick={() => void handleInstallCli(selectedProvider)}
                          className="h-8 min-w-[140px] rounded-lg border border-white/[0.12] bg-white/[0.04] px-3.5 text-[12px] font-medium text-foreground transition-colors hover:bg-white/[0.09] disabled:opacity-50"
                        >
                          {installingId === selectedProvider.id
                            ? "Working…"
                            : cliSt?.installed
                              ? `Update ${selectedProvider.name}`
                              : `Install ${selectedProvider.name}`}
                        </button>
                      </div>
                    </div>

                    {installLog && (
                      <pre className="max-h-28 overflow-auto rounded-lg border border-white/[0.08] bg-black/40 p-2.5 font-mono text-[11px] text-muted-foreground">
                        {installLog}
                      </pre>
                    )}

                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[12.5px] font-medium text-foreground">Account</div>
                        <div className="text-[11.5px] text-muted-foreground">
                          Sign in on {hostName}.
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="flex h-8 items-center rounded-lg border border-white/[0.1] bg-black/25 px-3 text-[12px] text-foreground/85">
                          {cliSt?.accountLabel ?? "Provider default"}
                        </span>
                        {cliSt?.authenticated ? (
                          <button
                            type="button"
                            onClick={() => void handleSignOut(selectedProvider)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-[12px] text-foreground hover:bg-white/[0.09]"
                          >
                            <LogOut className="h-3.5 w-3.5" />
                            <span>Sign out</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleSignIn(selectedProvider)}
                            className="h-8 rounded-lg border border-white/[0.14] bg-white/[0.06] px-3.5 text-[12px] font-medium text-foreground transition-colors hover:bg-white/[0.12]"
                          >
                            Sign in
                          </button>
                        )}
                      </div>
                    </div>

                    {authSession && authSession.providerId === selectedProvider.id && (
                      <InlineAuthTerminal
                        sessionId={authSession.sessionId}
                        providerName={selectedProvider.name}
                        onDone={() => void handleCloseAuthTerminal()}
                      />
                    )}
                  </div>

                  {/* Runtime section matching Screenshot 3 */}
                  <div className="space-y-4 border-t border-white/[0.06] pt-4">
                    <div className="text-[13px] font-semibold text-foreground">Runtime</div>

                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[12.5px] font-medium text-foreground">Binary path</div>
                        <div className="text-[11.5px] text-muted-foreground">
                          Path to the {selectedProvider.name} binary used by this instance.
                        </div>
                      </div>
                      <input
                        value={selectedProvider.binaryPath}
                        placeholder={selectedProvider.format === "CLAUDE_CLI" ? "claude" : "codex"}
                        onChange={(e) =>
                          patch((s) => {
                            s.providers[selectedIndex].binaryPath = e.target.value;
                            return s;
                          })
                        }
                        onBlur={() => void refreshCliStatuses()}
                        className="h-8 w-52 rounded-lg border border-white/[0.1] bg-black/25 px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[12.5px] font-medium text-foreground">
                          {selectedProvider.format === "CLAUDE_CLI" ? "CLAUDE_CONFIG_DIR path" : "CODEX_HOME path"}
                        </div>
                        <div className="text-[11.5px] text-muted-foreground">
                          Optional custom home and config directory.
                        </div>
                      </div>
                      <input
                        value={selectedProvider.homePath}
                        placeholder="Default"
                        onChange={(e) =>
                          patch((s) => {
                            s.providers[selectedIndex].homePath = e.target.value;
                            return s;
                          })
                        }
                        onBlur={() => void refreshCliStatuses()}
                        className="h-8 w-52 rounded-lg border border-white/[0.1] bg-black/25 px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary"
                      />
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <div>
                          <div className="text-[12.5px] font-medium text-foreground">Launch arguments</div>
                          <div className="text-[11.5px] text-muted-foreground">
                            One literal argument per row, in launch order.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            patch((s) => {
                              s.providers[selectedIndex].launchArgs = [
                                ...(s.providers[selectedIndex].launchArgs ?? []),
                                "",
                              ];
                              return s;
                            })
                          }
                          className="h-7 rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 text-[11.5px] text-foreground hover:bg-white/[0.09]"
                        >
                          Add argument
                        </button>
                      </div>
                      {(selectedProvider.launchArgs ?? []).length > 0 && (
                        <div className="mt-2 space-y-1.5">
                          {selectedProvider.launchArgs.map((arg, aIdx) => (
                            <div key={aIdx} className="flex items-center gap-1.5">
                              <input
                                value={arg}
                                placeholder="e.g. --chrome"
                                onChange={(e) =>
                                  patch((s) => {
                                    s.providers[selectedIndex].launchArgs[aIdx] = e.target.value;
                                    return s;
                                  })
                                }
                                className="h-7 flex-1 rounded-lg border border-white/[0.1] bg-black/25 px-2.5 font-mono text-[11.5px] text-foreground outline-none focus:border-primary"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  patch((s) => {
                                    s.providers[selectedIndex].launchArgs.splice(aIdx, 1);
                                    return s;
                                  })
                                }
                                className="rounded p-1 text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                /* Direct API / Gateway / Local Provider Inspector */
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11.5px] text-muted-foreground">Display name</label>
                      <input
                        value={selectedProvider.name}
                        onChange={(e) =>
                          patch((s) => {
                            s.providers[selectedIndex].name = e.target.value;
                            return s;
                          })
                        }
                        className="h-8 w-full rounded-lg border border-white/[0.1] bg-black/25 px-2.5 text-[12.5px] text-foreground outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11.5px] text-muted-foreground">Default model</label>
                      <input
                        value={selectedProvider.defaultModel}
                        onChange={(e) =>
                          patch((s) => {
                            s.providers[selectedIndex].defaultModel = e.target.value;
                            return s;
                          })
                        }
                        className="h-8 w-full rounded-lg border border-white/[0.1] bg-black/25 px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11.5px] text-muted-foreground">Base URL</label>
                    <input
                      value={selectedProvider.baseUrl}
                      onChange={(e) =>
                        patch((s) => {
                          s.providers[selectedIndex].baseUrl = e.target.value;
                          return s;
                        })
                      }
                      className="h-8 w-full rounded-lg border border-white/[0.1] bg-black/25 px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11.5px] text-muted-foreground">
                      API Key / Bearer Token
                    </label>
                    <input
                      type="password"
                      value={selectedProvider.apiKey}
                      placeholder={selectedProvider.format === "LOCAL_OPENAI" ? "Optional for local servers" : "sk-..."}
                      onChange={(e) =>
                        patch((s) => {
                          s.providers[selectedIndex].apiKey = e.target.value;
                          if (e.target.value.trim().length > 0) {
                            s.providers[selectedIndex].enabled = true;
                          }
                          return s;
                        })
                      }
                      className="h-8 w-full rounded-lg border border-white/[0.1] bg-black/25 px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-2">
                    <button
                      type="button"
                      disabled={testingId === selectedProvider.id}
                      onClick={() => void handleTestApi(selectedProvider)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 text-[12px] font-medium text-foreground hover:bg-white/[0.1]"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${testingId === selectedProvider.id ? "animate-spin" : ""}`} />
                      <span>Test connection</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        patch((s) => {
                          s.activeProviderId = selectedProvider.id;
                          s.activeModelId = selectedProvider.defaultModel;
                          s.newThreads.model = `${selectedProvider.id}::${selectedProvider.defaultModel}`;
                          return s;
                        })
                      }
                      className="h-8 rounded-lg bg-primary px-3 text-[12px] font-medium text-white hover:opacity-90"
                    >
                      Use as default
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* New threads section matching Screenshot 4 1:1 */}
      <section>
        <h3 className="mb-2.5 text-[14px] font-semibold text-foreground">New threads</h3>
        <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-card">
          <div className="flex items-center justify-between gap-6 px-4 py-3.5">
            <div>
              <div className="text-[13px] font-medium text-foreground">Model</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                Default model for new threads, selected automatically. Projects can override it.
              </div>
            </div>
            {readyModels.length === 0 ? (
              <span className="text-[12.5px] text-muted-foreground">No providers available</span>
            ) : (
              <select
                value={settings.newThreads.model ?? readyModels[0]?.key ?? ""}
                onChange={(e) => {
                  const chosen = readyModels.find((m) => m.key === e.target.value);
                  patch((s) => {
                    s.newThreads.model = e.target.value || null;
                    if (chosen) {
                      s.activeProviderId = chosen.providerId;
                      s.activeModelId = chosen.modelId;
                    }
                    return s;
                  });
                }}
                className="h-8 w-56 rounded-lg border border-white/[0.11] bg-black/25 px-2.5 text-[12px] text-foreground outline-none"
              >
                {readyModels.map((m) => (
                  <option key={m.key} value={m.key} className="bg-[#1b151e]">
                    {m.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center justify-between gap-6 px-4 py-3.5">
            <div>
              <div className="text-[13px] font-medium text-foreground">Fallback model</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                Used for new threads when the default model&apos;s provider is out of usage.
              </div>
            </div>
            {readyModels.length === 0 ? (
              <span className="text-[12.5px] text-muted-foreground">No providers available</span>
            ) : (
              <select
                value={settings.newThreads.fallbackModel ?? ""}
                onChange={(e) =>
                  patch((s) => {
                    s.newThreads.fallbackModel = e.target.value || null;
                    return s;
                  })
                }
                className="h-8 w-56 rounded-lg border border-white/[0.11] bg-black/25 px-2.5 text-[12px] text-foreground outline-none"
              >
                <option value="" className="bg-[#1b151e]">None</option>
                {readyModels.map((m) => (
                  <option key={m.key} value={m.modelId} className="bg-[#1b151e]">
                    {m.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center justify-between gap-6 px-4 py-3.5">
            <div>
              <div className="text-[13px] font-medium text-foreground">Permissions</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                Default permissions for new threads. Projects can override them.
              </div>
            </div>
            <div className="relative flex items-center">
              <ShieldOff className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <select
                value={settings.newThreads.permissions}
                onChange={(e) =>
                  patch((s) => {
                    s.newThreads.permissions = e.target.value as PermissionMode;
                    s.chat.defaultPermissionMode = e.target.value as PermissionMode;
                    return s;
                  })
                }
                className="h-8 w-44 rounded-lg border border-white/[0.11] bg-black/25 pl-8 pr-2.5 text-[12.5px] text-foreground outline-none"
              >
                <option value="full_access" className="bg-[#1b151e]">Full access</option>
                <option value="accept_edits" className="bg-[#1b151e]">Accept edits</option>
                <option value="ask" className="bg-[#1b151e]">Ask first</option>
                <option value="plan" className="bg-[#1b151e]">Plan (read-only)</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-6 px-4 py-3.5">
            <div>
              <div className="text-[13px] font-medium text-foreground">Workspace</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                Where new threads start. Projects and their kx3.json can override it.
              </div>
            </div>
            <select
              value={settings.newThreads.workspace}
              onChange={(e) =>
                patch((s) => {
                  const v = e.target.value as "current_checkout" | "new_worktree";
                  s.newThreads.workspace = v;
                  s.worktrees.defaultEnvMode = v === "new_worktree" ? "worktree" : "local";
                  return s;
                })
              }
              className="h-8 w-44 rounded-lg border border-white/[0.11] bg-black/25 px-2.5 text-[12.5px] text-foreground outline-none"
            >
              <option value="current_checkout" className="bg-[#1b151e]">Current checkout</option>
              <option value="new_worktree" className="bg-[#1b151e]">New worktree</option>
            </select>
          </div>
        </div>
      </section>
    </div>
  );
}
