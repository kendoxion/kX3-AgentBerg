import React, { useState } from "react";
import { CheckCircle2, Cpu, Download, KeyRound, Plus, Sliders, Sparkles, Star, Trash2, Upload, Wrench } from "lucide-react";
import { API_FORMAT_DEFAULTS, type ApiFormat, LOCAL_PROVIDER_ID, type PromptProfileMode, type ProviderProfile } from "@shared/types/settings";
import { t } from "@/i18n/dict";
import { useWorkstationStore } from "@/store/useWorkstationStore";

const CHAT_FORMATS: ApiFormat[] = ["OPENAI", "OPENAI_RESPONSES", "ANTHROPIC", "GEMINI", "DEEPSEEK", "PERPLEXITY", "LOCAL_GGUF"];

const QUICK_PROVIDER_PRESETS: Array<{ name: string; baseUrl: string; format: ApiFormat; tag: string }> = [
  { name: "Venice AI (Uncensored)", baseUrl: "https://api.venice.ai/api/v1", format: "OPENAI", tag: "Uncensored" },
  { name: "Featherless (Open-Weight)", baseUrl: "https://api.featherless.ai/v1", format: "OPENAI", tag: "Uncensored" },
  { name: "xAI Grok", baseUrl: "https://api.x.ai/v1", format: "OPENAI", tag: "Fast" },
  { name: "Groq", baseUrl: "https://api.groq.com/openai/v1", format: "OPENAI", tag: "Ultra-Low Latency" },
  { name: "Together AI", baseUrl: "https://api.together.xyz/v1", format: "OPENAI", tag: "Open-Weight" },
  { name: "DeepInfra", baseUrl: "https://api.deepinfra.com/v1/openai", format: "OPENAI", tag: "Open-Weight" },
  { name: "Fireworks AI", baseUrl: "https://api.fireworks.ai/inference/v1", format: "OPENAI", tag: "Fast" },
];

export const SettingsModelsTab: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const loadModelsForProvider = useWorkstationStore((s) => s.loadModelsForProvider);
  const toggleFavoriteModel = useWorkstationStore((s) => s.toggleFavoriteModel);
  const navigate = useWorkstationStore((s) => s.navigate);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [localServers, setLocalServers] = useState<Array<{ name: string; baseUrl: string; models: string[] }>>([]);
  const [backupPass, setBackupPass] = useState("");
  const [favProviderId, setFavProviderId] = useState("deepseek-default");
  const [favModelId, setFavModelId] = useState("");
  const [oauthCode, setOauthCode] = useState<{ userCode: string; verificationUrl: string } | null>(null);

  if (!settings) return null;
  const locale = settings.ui.locale;

  const updateProvider = (id: string, patch: Partial<ProviderProfile>) => {
    void saveSettings({
      ...settings,
      providers: settings.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    });
  };

  const addCustomProvider = () => {
    const id = `custom_${Date.now().toString(36)}`;
    void saveSettings({
      ...settings,
      providers: [
        ...settings.providers,
        {
          id,
          name: "Custom OpenAI Provider",
          baseUrl: "https://api.openai.com/v1",
          apiKey: "",
          extraHeaders: [],
          format: "OPENAI",
          autoBaseUrl: false,
        },
      ],
    });
  };

  const scanLocalLlms = async () => {
    const found = await window.kx3.gateway.detectLocalServers();
    setLocalServers(found);
    showToast(found.length > 0 ? `Detected ${found.length} local LLM server(s)` : "No Ollama / LM Studio / llama.cpp running on localhost");
  };

  const addDetectedLocal = (srv: { name: string; baseUrl: string; models: string[] }) => {
    const exists = settings.providers.some((p) => p.baseUrl === srv.baseUrl);
    if (exists) return showToast(`${srv.name} already added`);
    const id = `local_${Date.now().toString(36)}`;
    void saveSettings({
      ...settings,
      providers: [
        ...settings.providers,
        { id, name: srv.name, baseUrl: srv.baseUrl, apiKey: "local", extraHeaders: [], format: "OPENAI", autoBaseUrl: false },
      ],
    }).then(() => loadModelsForProvider(id));
    showToast(`Added ${srv.name}`);
  };

  const testProvider = async (p: ProviderProfile) => {
    const res = await window.kx3.providers.testConnection(p);
    if (res.ok) {
      await loadModelsForProvider(p.id);
      showToast(`${p.name}: OK (${res.latencyMs}ms · ${res.modelsCount ?? 0} models)`);
    } else {
      showToast(`${p.name}: ${res.error}`);
    }
  };

  const startChatGptOAuth = async (providerId: string) => {
    try {
      const code = await window.kx3.gateway.startChatGptOAuth();
      setOauthCode({ userCode: code.userCode, verificationUrl: code.verificationUrl });
      void window.kx3.window.openExternal(code.verificationUrl);
      const res = await window.kx3.gateway.pollChatGptOAuth(providerId, code.deviceAuthId, code.userCode, code.intervalSeconds);
      setOauthCode(null);
      if (res.ok) {
        await useWorkstationStore.getState().refreshSettings();
        showToast("ChatGPT OAuth connected!");
      } else {
        showToast(res.error ?? "ChatGPT OAuth failed");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const addPresetProvider = (preset: (typeof QUICK_PROVIDER_PRESETS)[number]) => {
    if (settings.providers.some((p) => p.baseUrl.toLowerCase() === preset.baseUrl.toLowerCase())) {
      showToast(`${preset.name} already exists`);
      return;
    }
    const id = `preset_${Date.now().toString(36)}`;
    void saveSettings({
      ...settings,
      providers: [
        ...settings.providers,
        { id, name: preset.name, baseUrl: preset.baseUrl, apiKey: "", extraHeaders: [], format: preset.format, autoBaseUrl: true },
      ],
    });
    showToast(`Added ${preset.name}`);
  };

  const diagnoseActiveModel = async () => {
    const sel = settings.activeSelection;
    if (!sel) return showToast("Select a model first");
    showToast(`Diagnosing ${sel.modelId}…`);
    const rep = await window.kx3.providers.diagnoseAndRepairModel(sel.providerId, sel.modelId);
    if (rep.ok) {
      await loadModelsForProvider(sel.providerId);
      const notes = rep.repairsApplied.length > 0 ? ` · ${rep.repairsApplied.join(", ")}` : "";
      showToast(`${sel.modelId} healthy (${rep.ttftMs ?? "?"}ms${notes})`);
    } else {
      showToast(`Repair failed: ${rep.error}`);
    }
  };

  return (
    <div className="max-w-[920px] space-y-5 text-xs">
      {/* Native Local Offline AI Hub Banner (llama.cpp + Hugging Face GGUF) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--kx-primary)]/35 bg-[var(--kx-primary-container)]/25 p-3.5">
        <div className="flex items-center gap-2.5">
          <Cpu size={16} className="shrink-0 text-[var(--kx-primary)]" />
          <div>
            <div className="font-semibold text-[var(--kx-text)]">{t(locale, "localAiTitle")}</div>
            <div className="mt-0.5 text-[11px] text-[var(--kx-text-muted)]">{t(locale, "localAiSubtitle")}</div>
          </div>
        </div>
        <button
          onClick={() => void navigate("local_ai")}
          className="rounded-lg px-3 py-1.5 text-xs font-semibold transition hover:brightness-110"
          style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
        >
          {t(locale, "localAi")} →
        </button>
      </div>

      {/* Quick Provider Presets (Open-Weight / Uncensored / Ultra-Fast) */}
      <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-3.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-[var(--kx-text)]">
            <Sparkles size={13} className="text-[var(--kx-secondary)]" />
            <span>1-Click Provider Presets (Uncensored / Open-Weight / Low-Latency)</span>
          </span>
          <button
            onClick={() => void diagnoseActiveModel()}
            className="flex items-center gap-1 rounded-lg border border-[var(--kx-tertiary)]/40 bg-[var(--kx-tertiary)]/10 px-2.5 py-1 text-[11px] font-medium text-[var(--kx-tertiary)] hover:bg-[var(--kx-tertiary)]/20"
          >
            <Wrench size={11} />
            <span>Auto-Fix Active Model</span>
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROVIDER_PRESETS.map((pr) => (
            <button
              key={pr.name}
              onClick={() => addPresetProvider(pr)}
              className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-black/30 px-2.5 py-1 text-[11px] text-[var(--kx-text)] transition hover:border-[var(--kx-primary)]/45 hover:bg-white/[0.06]"
            >
              <span>+ {pr.name}</span>
              <span className="rounded bg-white/[0.06] px-1 text-[9.5px] text-[var(--kx-text-muted)]">{pr.tag}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Uncensored / Direct Prompt Profile, Sampling Controls & Trajectory Training Export */}
      <div className="grid gap-3 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-3.5 sm:grid-cols-2">
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 font-semibold text-[var(--kx-text)]">
            <Sliders size={13} className="text-[var(--kx-primary)]" />
            <span>Prompt Profile & Open-Weight Sampling</span>
          </div>
          <div className="flex gap-1">
            {(
              [
                { id: "standard", label: "Standard" },
                { id: "direct_unrestricted", label: "Direct / Uncensored" },
                { id: "raw", label: "Raw System" },
              ] as Array<{ id: PromptProfileMode; label: string }>
            ).map((pf) => (
              <button
                key={pf.id}
                onClick={() =>
                  void saveSettings({ ...settings, chat: { ...settings.chat, promptProfile: pf.id } })
                }
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  (settings.chat.promptProfile ?? "standard") === pf.id
                    ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                    : "bg-white/[0.04] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                }`}
              >
                {pf.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1">
            <label className="space-y-0.5 text-[10.5px] text-[var(--kx-text-muted)]">
              <span>Temperature</span>
              <input
                type="number"
                step="0.05"
                min="0"
                max="2"
                placeholder="auto"
                value={settings.chat.sampling?.temperature ?? ""}
                onChange={(e) =>
                  void saveSettings({
                    ...settings,
                    chat: {
                      ...settings.chat,
                      sampling: { ...settings.chat.sampling, temperature: e.target.value === "" ? null : Number(e.target.value) },
                    },
                  })
                }
                className="w-full rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[11px] text-[var(--kx-text)] outline-none"
              />
            </label>
            <label className="space-y-0.5 text-[10.5px] text-[var(--kx-text-muted)]">
              <span>Min-P</span>
              <input
                type="number"
                step="0.01"
                min="0"
                max="1"
                placeholder="auto"
                value={settings.chat.sampling?.minP ?? ""}
                onChange={(e) =>
                  void saveSettings({
                    ...settings,
                    chat: {
                      ...settings.chat,
                      sampling: { ...settings.chat.sampling, minP: e.target.value === "" ? null : Number(e.target.value) },
                    },
                  })
                }
                className="w-full rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[11px] text-[var(--kx-text)] outline-none"
              />
            </label>
            <label className="space-y-0.5 text-[10.5px] text-[var(--kx-text-muted)]">
              <span>Rep. Penalty</span>
              <input
                type="number"
                step="0.02"
                min="0.8"
                max="2"
                placeholder="auto"
                value={settings.chat.sampling?.repetitionPenalty ?? ""}
                onChange={(e) =>
                  void saveSettings({
                    ...settings,
                    chat: {
                      ...settings.chat,
                      sampling: { ...settings.chat.sampling, repetitionPenalty: e.target.value === "" ? null : Number(e.target.value) },
                    },
                  })
                }
                className="w-full rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[11px] text-[var(--kx-text)] outline-none"
              />
            </label>
          </div>
        </div>

        <div className="space-y-2">
          <div className="font-semibold text-[var(--kx-text)]">Continuous Learning & Fine-Tune Export</div>
          <p className="text-[11px] text-[var(--kx-text-muted)]">
            Verified runs auto-distill lessons into semantic memory. Export training datasets or local recipes anytime:
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => void window.kx3.learning.exportDataset("openai_jsonl").then((r) => r.ok && showToast(`Exported ${r.count} rows -> ${r.path}`))}
              className="rounded-md border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1 text-[11px] hover:bg-white/[0.09]"
            >
              OpenAI JSONL
            </button>
            <button
              onClick={() => void window.kx3.learning.exportDataset("sharegpt_json").then((r) => r.ok && showToast(`Exported ${r.count} rows -> ${r.path}`))}
              className="rounded-md border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1 text-[11px] hover:bg-white/[0.09]"
            >
              ShareGPT JSON
            </button>
            <button
              onClick={() => void window.kx3.learning.exportOllamaModelfile(settings.activeSelection?.modelId ?? "qwen2.5-coder:14b").then((r) => r.ok && showToast(`Saved ${r.path}`))}
              className="rounded-md border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1 text-[11px] hover:bg-white/[0.09]"
            >
              Ollama Modelfile
            </button>
            <button
              onClick={() => void window.kx3.learning.exportUnslothScript("unsloth/Qwen2.5-Coder-7B-Instruct-bnb-4bit").then((r) => r.ok && showToast(`Saved ${r.path}`))}
              className="rounded-md border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1 text-[11px] hover:bg-white/[0.09]"
            >
              Unsloth LoRA .py
            </button>
          </div>
        </div>
      </div>

      {/* Top Toolbar: Local LLM Auto-Discovery + Add Custom + Encrypted Backup */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void scanLocalLlms()}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-tertiary)]/40 bg-[var(--kx-tertiary)]/10 px-3 py-1.5 font-medium text-[var(--kx-tertiary)]"
          >
            <Cpu size={13} />
            <span>Auto-Detect Ollama / LM Studio / llama.cpp</span>
          </button>
          <button
            onClick={addCustomProvider}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.05] px-3 py-1.5 hover:bg-white/[0.1]"
          >
            <Plus size={13} />
            <span>Add Custom Provider</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="password"
            value={backupPass}
            onChange={(e) => setBackupPass(e.target.value)}
            placeholder="Backup passphrase…"
            className="w-36 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1 outline-none"
          />
          <button
            disabled={!backupPass}
            onClick={() => void window.kx3.settings.exportEncryptedKeys(backupPass).then((r) => r.ok && showToast(`Saved ${r.path}`))}
            className="rounded border border-[var(--kx-hairline)] p-1.5 hover:bg-white/10 disabled:opacity-35"
            title="Export encrypted .kx3backup"
          >
            <Download size={13} />
          </button>
          <button
            disabled={!backupPass}
            onClick={() =>
              void window.kx3.settings.importEncryptedKeys(backupPass).then((r) => {
                if (r.ok && r.settings) {
                  useWorkstationStore.setState({ settings: r.settings });
                  showToast("Keys imported!");
                } else if (r.error) showToast(r.error);
              })
            }
            className="rounded border border-[var(--kx-hairline)] p-1.5 hover:bg-white/10 disabled:opacity-35"
            title="Import encrypted .kx3backup"
          >
            <Upload size={13} />
          </button>
        </div>
      </div>

      {localServers.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {localServers.map((s) => (
            <button
              key={s.baseUrl}
              onClick={() => addDetectedLocal(s)}
              className="flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-emerald-300"
            >
              <CheckCircle2 size={13} />
              <span>
                {s.name} ({s.models.length} models) — Click to add
              </span>
            </button>
          ))}
        </div>
      )}

      {oauthCode && (
        <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3 font-mono text-amber-200">
          Enter code <strong className="text-base text-white">{oauthCode.userCode}</strong> at {oauthCode.verificationUrl}
        </div>
      )}

      {/* Pinned Favorite Models Manager */}
      <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-3.5">
        <div className="mb-2 flex items-center gap-1.5 font-semibold text-[var(--kx-text)]">
          <Star size={13} className="fill-[var(--kx-primary)] text-[var(--kx-primary)]" />
          <span>Избранные модели (отображаются на старте и вверху списка)</span>
        </div>
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {(settings.favoriteModels ?? []).map((fav) => {
            const prov = settings.providers.find((x) => x.id === fav.providerId);
            return (
              <span
                key={`${fav.providerId}:${fav.modelId}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--kx-primary)]/30 bg-[var(--kx-primary-container)]/35 px-2.5 py-1 text-[11.5px]"
              >
                <span className="font-mono text-[var(--kx-primary)]">{fav.modelId}</span>
                {prov && <span className="text-[10.5px] text-[var(--kx-text-muted)]">{prov.name}</span>}
                <button
                  onClick={() => void toggleFavoriteModel(fav.providerId, fav.modelId)}
                  className="text-[var(--kx-text-muted)] hover:text-red-400"
                  title="Убрать из избранного"
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={favProviderId}
            onChange={(e) => setFavProviderId(e.target.value)}
            className="rounded-lg border border-[var(--kx-hairline)] bg-black/50 px-2.5 py-1 text-xs outline-none"
          >
            {settings.providers.map((p) => (
              <option key={p.id} value={p.id} className="bg-[#111]">{p.name}</option>
            ))}
          </select>
          <input
            value={favModelId}
            onChange={(e) => setFavModelId(e.target.value)}
            placeholder="ID модели (например, deepseek-reasoner, claude-opus-4-5)"
            className="min-w-[240px] flex-1 rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1 font-mono text-xs outline-none"
          />
          <button
            disabled={!favModelId.trim()}
            onClick={() => {
              void toggleFavoriteModel(favProviderId, favModelId.trim());
              setFavModelId("");
              showToast("Модель добавлена в избранное");
            }}
            className="rounded-lg px-3 py-1 text-xs font-semibold disabled:opacity-35"
            style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
          >
            + Закрепить
          </button>
        </div>
      </div>

      {/* Provider Cards */}
      <div className="space-y-2.5">
        {settings.providers.map((p) => (
          <div key={p.id} className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound size={14} className="text-[var(--kx-primary)]" />
                <input
                  value={p.name}
                  onChange={(e) => updateProvider(p.id, { name: e.target.value })}
                  className="bg-transparent text-sm font-semibold text-[var(--kx-text)] outline-none"
                />
                <select
                  value={p.format}
                  onChange={(e) => {
                    const fmt = e.target.value as ApiFormat;
                    updateProvider(p.id, { format: fmt, baseUrl: API_FORMAT_DEFAULTS[fmt].defaultBaseUrl });
                  }}
                  className="rounded border border-[var(--kx-hairline)] bg-black/50 px-2 py-0.5 font-mono text-[10.5px] outline-none"
                >
                  {CHAT_FORMATS.map((fmt) => (
                    <option key={fmt} value={fmt} className="bg-[#111]">
                      {fmt}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                {p.format === "OPENAI" && (
                  <button
                    onClick={() => void startChatGptOAuth(p.id)}
                    className="rounded border border-[var(--kx-hairline)] px-2 py-1 text-[11px] hover:bg-white/10"
                  >
                    ChatGPT OAuth
                  </button>
                )}
                <button
                  onClick={() => void testProvider(p)}
                  className="rounded border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/35 px-2.5 py-1 text-[11px] font-medium text-[var(--kx-primary)]"
                >
                  Test & Load Models
                </button>
                <button
                  onClick={() =>
                    void saveSettings({ ...settings, providers: settings.providers.filter((x) => x.id !== p.id) })
                  }
                  className="rounded p-1 text-red-400/70 hover:bg-red-500/15"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>

            {p.format === "LOCAL_GGUF" || p.id === LOCAL_PROVIDER_ID ? (
              <div className="flex items-center justify-between rounded-lg border border-[var(--kx-hairline)] bg-black/30 px-3 py-2 text-[11px] text-[var(--kx-text-muted)]">
                <span>Managed local llama.cpp GGUF runtime (no API key required)</span>
                <button
                  onClick={() => void navigate("local_ai")}
                  className="font-medium text-[var(--kx-primary)] hover:underline"
                >
                  {t(locale, "localAi")} →
                </button>
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  value={p.baseUrl}
                  onChange={(e) => updateProvider(p.id, { baseUrl: e.target.value })}
                  placeholder="Base URL"
                  className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 font-mono outline-none"
                />
                <input
                  type="password"
                  value={p.apiKey}
                  onChange={(e) => updateProvider(p.id, { apiKey: e.target.value })}
                  placeholder="API Key (encrypted via Windows DPAPI)"
                  className="rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 font-mono outline-none"
                />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
