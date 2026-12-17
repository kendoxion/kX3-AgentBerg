import React, { useEffect, useState } from "react";
import { Activity, CheckCircle2, AlertTriangle, Loader2, Sparkles, Layers, Moon } from "lucide-react";
import { SEARCH_PRESETS } from "@shared/domain/searchPresets";
import { THEME_PRESET_LIST } from "@shared/domain/themes";
import type { AppLocale, GlassMode, ProgressBarStyle, ToolPermission, UiFontPreset } from "@shared/types/settings";
import { t } from "@/i18n/dict";
import { useWorkstationStore } from "@/store/useWorkstationStore";
import { AetherProgressBar } from "../ui/AetherProgressBar";
import { SettingsAgentsTab, SettingsChatTab } from "./SettingsAgentsChatTab";
import { SettingsModelsTab } from "./SettingsModelsTab";
import { SettingsNetworkTab } from "./SettingsNetworkTab";

type SettingsSection = "network" | "models" | "agents" | "chat" | "appearance" | "tools" | "voice" | "about";

const MANAGED_TOOL_NAMES = [
  "web_search", "read_webpage", "get_weather", "http_request",
  "list_files", "read_file", "write_file", "edit_file",
  "index_project", "grep_files", "git_diff", "auto_debug", "progress_tracker",
  "run_command", "run_python", "capture_screen", "spawn_subagent",
  "create_skill", "show_artifact", "memory_save", "export_chat",
  "pkg_install", "bg_shell", "env_status", "github_api", "net_diag",
  "workspace_checkpoint", "system_logs", "git_tool", "render_artifact", "web_browser",
];

const FONT_OPTIONS: Array<{ id: UiFontPreset; name: string; desc: string; family: string }> = [
  { id: "onest", name: "Onest", desc: "По умолчанию — чистый современный кириллический гротеск", family: '"Onest", sans-serif' },
  { id: "golos", name: "Golos Text", desc: "Плотный, выразительный интерфейс с высокой читаемостью", family: '"Golos Text", sans-serif' },
  { id: "manrope", name: "Manrope", desc: "Мягкая геометрия и точный ритм заголовков", family: '"Manrope", sans-serif' },
  { id: "plex", name: "IBM Plex Sans", desc: "Инженерная классика для кода и рабочих консолей", family: '"IBM Plex Sans", sans-serif' },
  { id: "exo2", name: "Exo 2", desc: "Оригинальный шрифт мобильного InvokerKX3", family: '"Exo 2", sans-serif' },
];

const ZOOM_PRESETS = [0.8, 0.9, 1.0, 1.1, 1.25, 1.4];

export const SettingsView: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const setUiScale = useWorkstationStore((s) => s.setUiScale);
  const setSetupWizardOpen = useWorkstationStore((s) => s.setSetupWizardOpen);
  const navigate = useWorkstationStore((s) => s.navigate);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [section, setSection] = useState<SettingsSection>("network");
  const [runtime, setRuntime] = useState<{ node: string; python: string; git: string; rgPath: string; userDataDir: string; osLabel: string } | null>(null);
  const [doctorBusy, setDoctorBusy] = useState(false);
  const [doctorResult, setDoctorResult] = useState<{
    ok: boolean;
    summary: string;
    checks: Array<{ status: "ok" | "warn" | "fail"; area: string; detail: string }>;
  } | null>(null);

  useEffect(() => {
    void window.kx3.settings.getRuntimeInfo().then(setRuntime);
  }, []);

  if (!settings) return null;
  const locale = settings.ui.locale;

  const glassMode: GlassMode = settings.ui.glassMode ?? "LIQUID";
  const progressStyle: ProgressBarStyle = settings.ui.progressBarStyle ?? "WAVY";
  const trueAmoled = Boolean(settings.ui.trueAmoledOverride);

  const cycleGlassMode = () => {
    const order: GlassMode[] = ["LIQUID", "FROSTED", "OFF"];
    const next = order[(order.indexOf(glassMode) + 1) % order.length];
    void saveSettings({ ...settings, ui: { ...settings.ui, glassMode: next } });
  };

  const cycleProgressStyle = () => {
    const order: ProgressBarStyle[] = ["WAVY", "PILL", "LINE"];
    const next = order[(order.indexOf(progressStyle) + 1) % order.length];
    void saveSettings({ ...settings, ui: { ...settings.ui, progressBarStyle: next } });
  };

  const runQuickDoctor = async () => {
    setDoctorBusy(true);
    try {
      const res = await window.kx3.chats.runDoctor();
      setDoctorResult({ ok: res.ok, summary: res.summary, checks: res.checks });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Doctor check failed");
    } finally {
      setDoctorBusy(false);
    }
  };

  const sections: Array<{ id: SettingsSection; label: string }> = [
    { id: "network", label: t(locale, "network") },
    { id: "models", label: t(locale, "models") },
    { id: "agents", label: locale === "en" ? "Agents & Prompts" : "Агенты и промпты" },
    { id: "chat", label: locale === "en" ? "Chat & Context" : "Чат и контекст" },
    { id: "appearance", label: t(locale, "appearance") },
    { id: "tools", label: t(locale, "tools") },
    { id: "voice", label: t(locale, "voice") },
    { id: "about", label: t(locale, "about") },
  ];

  const setToolPerm = (name: string, perm: ToolPermission) => {
    void saveSettings({
      ...settings,
      tools: { ...settings.tools, permissions: { ...settings.tools.permissions, [name]: perm } },
    });
  };

  return (
    <section className="flex h-full flex-1 overflow-hidden" style={{ background: "var(--kx-canvas)" }}>
      {/* Left Settings Sub-Nav */}
      <nav className="w-52 shrink-0 space-y-0.5 border-r border-[var(--kx-hairline)] p-3 text-[13px]">
        <div className="mb-2 px-2.5 text-[13px] font-semibold text-[var(--kx-text)]">
          {t(locale, "settings")}
        </div>
        {sections.map((s) => (
          <button
            key={s.id}
            onClick={() => setSection(s.id)}
            className={`block w-full rounded-lg px-2.5 py-2 text-left transition ${
              section === s.id
                ? "bg-[var(--kx-primary-container)]/60 font-semibold text-[var(--kx-primary)]"
                : "text-[var(--kx-text-muted)] hover:bg-white/[0.04] hover:text-[var(--kx-text)]"
            }`}
          >
            {s.label}
          </button>
        ))}
        <div className="pt-3">
          <button
            onClick={() => setSetupWizardOpen(true)}
            className="w-full rounded-lg border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/35 px-2.5 py-2 text-left text-[12px] font-semibold text-[var(--kx-primary)] transition hover:bg-[var(--kx-primary-container)]/60"
          >
            {t(locale, "wizardReopenBtn")}
          </button>
        </div>
      </nav>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6">
        {/* Settings Quick Controls Bento Grid + 1-Click Quick Doctor */}
        <div className="mb-6 max-w-[920px] space-y-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--kx-text-muted)]">
            {t(locale, "settingsBentoTitle")}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <button
              onClick={() =>
                void saveSettings({
                  ...settings,
                  ui: { ...settings.ui, darkTheme: true, trueAmoledOverride: !trueAmoled },
                })
              }
              className={`kx-surface-card flex flex-col items-start gap-1 rounded-xl p-3 text-left text-xs ${
                trueAmoled ? "border-[var(--kx-primary)]/60 ring-1 ring-[var(--kx-primary)]/40" : ""
              }`}
            >
              <div className="flex w-full items-center justify-between text-[var(--kx-text-muted)]">
                <Moon size={13} className={trueAmoled ? "text-[var(--kx-primary)]" : ""} />
                <span className="font-mono text-[10px]">{trueAmoled ? "ON" : "OFF"}</span>
              </div>
              <div className="font-semibold text-[var(--kx-text)]">True AMOLED</div>
            </button>

            <button
              onClick={cycleGlassMode}
              className="kx-surface-card flex flex-col items-start gap-1 rounded-xl p-3 text-left text-xs"
            >
              <div className="flex w-full items-center justify-between text-[var(--kx-text-muted)]">
                <Layers size={13} className="text-[var(--kx-secondary)]" />
                <span className="font-mono text-[10px]">{glassMode}</span>
              </div>
              <div className="font-semibold text-[var(--kx-text)]">{t(locale, "aetherGlassMode")}</div>
            </button>

            <button
              onClick={cycleProgressStyle}
              className="kx-surface-card flex flex-col items-start gap-1 rounded-xl p-3 text-left text-xs"
            >
              <div className="flex w-full items-center justify-between text-[var(--kx-text-muted)]">
                <Sparkles size={13} className="text-[var(--kx-tertiary)]" />
                <span className="font-mono text-[10px]">{progressStyle}</span>
              </div>
              <div className="font-semibold text-[var(--kx-text)]">{t(locale, "aetherProgressStyle")}</div>
            </button>

            <div className="kx-surface-card flex flex-col justify-between gap-1 rounded-xl p-3 text-xs">
              <div className="text-[10px] text-[var(--kx-text-muted)]">RU / UK / EN</div>
              <div className="flex gap-1">
                {(["ru", "uk", "en"] as const).map((loc) => (
                  <button
                    key={loc}
                    onClick={() => void saveSettings({ ...settings, ui: { ...settings.ui, locale: loc } })}
                    className={`flex-1 rounded-md py-0.5 font-mono text-[10.5px] font-semibold uppercase transition ${
                      locale === loc
                        ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                        : "bg-white/[0.04] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                    }`}
                  >
                    {loc}
                  </button>
                ))}
              </div>
            </div>

            <button
              disabled={doctorBusy}
              onClick={() => void runQuickDoctor()}
              className="kx-surface-card flex flex-col items-start justify-between gap-1 rounded-xl border-[var(--kx-primary)]/35 p-3 text-left text-xs"
            >
              <div className="flex w-full items-center justify-between">
                {doctorBusy ? (
                  <Loader2 size={13} className="animate-spin text-[var(--kx-primary)]" />
                ) : (
                  <Activity size={13} className="text-emerald-400" />
                )}
                <span className="font-mono text-[10px] text-[var(--kx-primary)]">
                  {doctorBusy ? "…" : "RUN"}
                </span>
              </div>
              <div className="font-semibold text-[var(--kx-text)]">
                {doctorBusy ? t(locale, "settingsQuickDoctorRunning") : t(locale, "settingsQuickDoctor")}
              </div>
            </button>
          </div>

          {doctorResult && (
            <div className="kx-surface-card rounded-xl p-3 text-xs">
              <div className="mb-2 flex items-center justify-between">
                <div className="flex items-center gap-2 font-semibold">
                  {doctorResult.ok ? (
                    <CheckCircle2 size={14} className="text-emerald-400" />
                  ) : (
                    <AlertTriangle size={14} className="text-amber-300" />
                  )}
                  <span>
                    {doctorResult.ok ? t(locale, "settingsDoctorHealthy") : t(locale, "settingsDoctorIssues")}
                    {" — "}
                    {doctorResult.summary}
                  </span>
                </div>
                <button
                  onClick={() => setDoctorResult(null)}
                  className="text-[11px] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                >
                  ✕
                </button>
              </div>
              <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {doctorResult.checks.slice(0, 9).map((chk, i) => (
                  <div
                    key={`${chk.area}-${i}`}
                    className="flex items-start gap-2 rounded-lg border border-[var(--kx-hairline)] bg-black/35 px-2.5 py-1.5 text-[11px]"
                  >
                    <span
                      className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${
                        chk.status === "ok" ? "bg-emerald-400" : chk.status === "warn" ? "bg-amber-300" : "bg-rose-400"
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-[var(--kx-text)]">{chk.area}</div>
                      <div className="truncate text-[10.5px] text-[var(--kx-text-muted)]" title={chk.detail}>
                        {chk.detail}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {section === "network" && <SettingsNetworkTab />}
        {section === "models" && <SettingsModelsTab />}
        {section === "agents" && <SettingsAgentsTab />}
        {section === "chat" && <SettingsChatTab />}

        {section === "appearance" && (
          <div className="max-w-[860px] space-y-6 text-xs">
            {/* Aether-Fused Obsidian Glass & Progress Indicators */}
            <div className="kx-surface-card space-y-4 rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--kx-text)]">{t(locale, "aetherSectionTitle")}</h2>
                <label className="flex cursor-pointer items-center gap-2 text-xs">
                  <span className="text-[var(--kx-text-muted)]">{t(locale, "aetherTrueAmoled")}</span>
                  <input
                    type="checkbox"
                    checked={trueAmoled}
                    onChange={(e) =>
                      void saveSettings({
                        ...settings,
                        ui: {
                          ...settings.ui,
                          darkTheme: e.target.checked ? true : settings.ui.darkTheme,
                          trueAmoledOverride: e.target.checked,
                        },
                      })
                    }
                  />
                </label>
              </div>
              <p className="text-[11.5px] text-[var(--kx-text-muted)]">{t(locale, "aetherTrueAmoledDesc")}</p>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="font-medium text-[var(--kx-text)]">{t(locale, "aetherGlassMode")}</div>
                  <div className="flex gap-1.5">
                    {(
                      [
                        { id: "LIQUID", label: t(locale, "aetherGlassLiquid") },
                        { id: "FROSTED", label: t(locale, "aetherGlassFrosted") },
                        { id: "OFF", label: t(locale, "aetherGlassOff") },
                      ] as const
                    ).map((g) => (
                      <button
                        key={g.id}
                        onClick={() => void saveSettings({ ...settings, ui: { ...settings.ui, glassMode: g.id } })}
                        className={`flex-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                          glassMode === g.id
                            ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                            : "border-[var(--kx-hairline)] bg-white/[0.03] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-medium text-[var(--kx-text)]">{t(locale, "aetherProgressStyle")}</div>
                  <div className="flex gap-1.5">
                    {(
                      [
                        { id: "WAVY", label: t(locale, "aetherProgressWavy") },
                        { id: "PILL", label: t(locale, "aetherProgressPill") },
                        { id: "LINE", label: t(locale, "aetherProgressLine") },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        onClick={() => void saveSettings({ ...settings, ui: { ...settings.ui, progressBarStyle: p.id } })}
                        className={`flex-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                          progressStyle === p.id
                            ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                            : "border-[var(--kx-hairline)] bg-white/[0.03] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 rounded-xl border border-[var(--kx-hairline)] bg-black/35 p-3">
                <div className="text-[11px] text-[var(--kx-text-muted)]">{t(locale, "aetherProgressPreview")}</div>
                <AetherProgressBar progress={null} styleMode={progressStyle} height={11} label="Preview" />
              </div>
            </div>

            {/* Interface Scaling / Zoom */}
            <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4">
              <div className="mb-1 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--kx-text)]">
                  {locale === "en" ? "Interface Scaling (Zoom)" : "Масштабирование интерфейса"}
                </h2>
                <span className="font-mono text-sm font-semibold text-[var(--kx-primary)]">
                  {Math.round((settings.ui.uiScale ?? 1) * 100)}%
                </span>
              </div>
              <p className="mb-3 text-[12px] text-[var(--kx-text-muted)]">
                {locale === "en"
                  ? "Native Chromium GPU zoom — sharp text, Monaco editor, and terminal. Shortcuts: Ctrl+ / Ctrl- / Ctrl+0."
                  : "Нативное GPU-масштабирование Chromium (чёткие шрифты, Monaco и терминал). Горячие клавиши: Ctrl+ / Ctrl- / Ctrl+0."}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {ZOOM_PRESETS.map((z) => {
                  const active = Math.abs((settings.ui.uiScale ?? 1) - z) < 0.02;
                  return (
                    <button
                      key={z}
                      onClick={() => void setUiScale(z)}
                      className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-medium transition ${
                        active
                          ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)] text-[var(--kx-primary)]"
                          : "border-[var(--kx-hairline)] bg-white/[0.03] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                      }`}
                    >
                      {Math.round(z * 100)}%
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 flex items-center gap-3">
                <span className="font-mono text-[11px] text-[var(--kx-text-muted)]">75%</span>
                <input
                  type="range"
                  min={75}
                  max={150}
                  step={5}
                  value={Math.round((settings.ui.uiScale ?? 1) * 100)}
                  onChange={(e) => void setUiScale(Number(e.target.value) / 100)}
                  className="flex-1 accent-[var(--kx-primary)]"
                />
                <span className="font-mono text-[11px] text-[var(--kx-text-muted)]">150%</span>
              </div>
            </div>

            {/* Self-Hosted Cyrillic & Custom Font Importer */}
            <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--kx-text)]">
                  {locale === "en" ? "Interface & Custom Typography" : "Шрифт интерфейса и кастомные шрифты"}
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() =>
                      void window.kx3.settings.importCustomFont("ui").then((r) => {
                        if (r.ok && r.settings) {
                          useWorkstationStore.setState({ settings: r.settings });
                          showToast(`Loaded UI font: ${r.font?.name}`);
                        } else if (r.error) showToast(r.error);
                      })
                    }
                    className="rounded-lg border border-[var(--kx-primary)]/45 bg-[var(--kx-primary-container)]/40 px-2.5 py-1 text-[11px] font-medium text-[var(--kx-primary)] hover:bg-[var(--kx-primary-container)]/70"
                  >
                    + Import UI Font (.ttf/.otf/.woff2)
                  </button>
                  <button
                    onClick={() =>
                      void window.kx3.settings.importCustomFont("mono").then((r) => {
                        if (r.ok && r.settings) {
                          useWorkstationStore.setState({ settings: r.settings });
                          showToast(`Loaded Code font: ${r.font?.name}`);
                        } else if (r.error) showToast(r.error);
                      })
                    }
                    className="rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1 text-[11px] text-[var(--kx-text)] hover:bg-white/[0.08]"
                  >
                    + Import Code/Terminal Font
                  </button>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {FONT_OPTIONS.map((f) => {
                  const active = (settings.ui.fontFamily ?? "onest") === f.id;
                  return (
                    <button
                      key={f.id}
                      onClick={() => void saveSettings({ ...settings, ui: { ...settings.ui, fontFamily: f.id } })}
                      className={`rounded-xl border p-3 text-left transition ${
                        active
                          ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)]/35"
                          : "border-[var(--kx-hairline)] bg-black/20 hover:border-white/25"
                      }`}
                      style={{ fontFamily: f.family }}
                    >
                      <div className="text-[15px] font-semibold text-[var(--kx-text)]">{f.name}</div>
                      <div className="mt-1 text-[11.5px] leading-snug text-[var(--kx-text-muted)]">{f.desc}</div>
                    </button>
                  );
                })}
              </div>

              {/* System Font / Imported Custom Font + Reading Comfort Sliders */}
              <div className="mt-3 grid gap-3 border-t border-[var(--kx-hairline)] pt-3 sm:grid-cols-2">
                <label className="space-y-1 text-[11px] text-[var(--kx-text-muted)]">
                  <span>{locale === "en" ? "Custom / Installed Windows UI Font" : "Кастомный / системный шрифт UI"}</span>
                  <input
                    value={settings.ui.customUiFontName ?? ""}
                    onChange={(e) =>
                      void saveSettings({
                        ...settings,
                        ui: {
                          ...settings.ui,
                          fontFamily: e.target.value.trim() ? "custom" : "onest",
                          customUiFontName: e.target.value,
                        },
                      })
                    }
                    placeholder="e.g. Geist, Inter, SF Pro Display, Segoe UI Variable"
                    className="w-full rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1.5 text-xs text-[var(--kx-text)] outline-none"
                  />
                </label>
                <label className="space-y-1 text-[11px] text-[var(--kx-text-muted)]">
                  <span>{locale === "en" ? "Code & Terminal Monospace Font" : "Шрифт кода и терминала"}</span>
                  <input
                    value={settings.ui.codeFontFamily ?? "JetBrains Mono"}
                    onChange={(e) =>
                      void saveSettings({ ...settings, ui: { ...settings.ui, codeFontFamily: e.target.value } })
                    }
                    placeholder="JetBrains Mono, Fira Code, Cascadia Code, Maple Mono"
                    className="w-full rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-2.5 py-1.5 font-mono text-xs text-[var(--kx-text)] outline-none"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 text-[11px] text-[var(--kx-text-muted)]">
                  <span>Chat font size: <strong className="font-mono text-[var(--kx-text)]">{settings.ui.uiFontSizePx ?? 14}px</strong></span>
                  <input
                    type="range"
                    min={12}
                    max={18}
                    step={0.5}
                    value={settings.ui.uiFontSizePx ?? 14}
                    onChange={(e) => void saveSettings({ ...settings, ui: { ...settings.ui, uiFontSizePx: Number(e.target.value) } })}
                    className="w-40 accent-[var(--kx-primary)]"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 text-[11px] text-[var(--kx-text-muted)]">
                  <span>Line height: <strong className="font-mono text-[var(--kx-text)]">{(settings.ui.lineHeight ?? 1.62).toFixed(2)}</strong></span>
                  <input
                    type="range"
                    min={1.4}
                    max={1.85}
                    step={0.04}
                    value={settings.ui.lineHeight ?? 1.62}
                    onChange={(e) => void saveSettings({ ...settings, ui: { ...settings.ui, lineHeight: Number(e.target.value) } })}
                    className="w-40 accent-[var(--kx-primary)]"
                  />
                </label>
              </div>
            </div>

            <div>
              <h2 className="mb-2.5 text-sm font-semibold">
                {locale === "en" ? "9 Handcrafted Themes (Claude Code + 8 InvokerKX3)" : "9 цветовых тем (Claude Code + 8 InvokerKX3)"}
              </h2>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {THEME_PRESET_LIST.map((preset) => {
                  const active = settings.ui.themePreset === preset.id;
                  const pal = settings.ui.darkTheme ? preset.dark : preset.light;
                  return (
                    <button
                      key={preset.id}
                      onClick={() => void saveSettings({ ...settings, ui: { ...settings.ui, themePreset: preset.id } })}
                      className={`rounded-xl border p-3 text-left transition ${
                        active ? "border-[var(--kx-primary)] ring-1 ring-[var(--kx-primary)]" : "border-[var(--kx-hairline)] hover:border-white/25"
                      }`}
                      style={{ background: pal.sidebar }}
                    >
                      <div className="mb-2 flex items-center gap-1.5">
                        <span className="h-3.5 w-3.5 rounded-full" style={{ background: pal.primary }} />
                        <span className="h-3.5 w-3.5 rounded-full" style={{ background: pal.secondary }} />
                        <span className="h-3.5 w-3.5 rounded-full" style={{ background: pal.tertiary }} />
                      </div>
                      <div className="font-semibold" style={{ color: pal.text }}>
                        {locale === "en" ? preset.nameEn : preset.nameRu}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4 sm:grid-cols-2">
              <label className="flex items-center justify-between">
                <span>Тёмная тема</span>
                <input
                  type="checkbox"
                  checked={settings.ui.darkTheme}
                  onChange={(e) => void saveSettings({ ...settings, ui: { ...settings.ui, darkTheme: e.target.checked } })}
                />
              </label>
              <label className="flex items-center justify-between">
                <span>Язык (RU / UK / EN)</span>
                <select
                  value={settings.ui.locale}
                  onChange={(e) => void saveSettings({ ...settings, ui: { ...settings.ui, locale: e.target.value as AppLocale } })}
                  className="rounded border border-[var(--kx-hairline)] bg-black/50 px-2 py-1"
                >
                  <option value="ru" className="bg-[#111]">Русский</option>
                  <option value="uk" className="bg-[#111]">Українська</option>
                  <option value="en" className="bg-[#111]">English</option>
                </select>
              </label>
              <label className="flex items-center justify-between">
                <span>Показывать героя на стартовом экране</span>
                <input
                  type="checkbox"
                  checked={settings.ui.showLobbyHero}
                  onChange={(e) => void saveSettings({ ...settings, ui: { ...settings.ui, showLobbyHero: e.target.checked } })}
                />
              </label>
              <label className="flex items-center justify-between">
                <span>Показывать статус облачного шлюза</span>
                <input
                  type="checkbox"
                  checked={settings.ui.showBackendStatus}
                  onChange={(e) => void saveSettings({ ...settings, ui: { ...settings.ui, showBackendStatus: e.target.checked } })}
                />
              </label>
            </div>
          </div>
        )}

        {section === "tools" && (
          <div className="max-w-[880px] space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--kx-primary)]/30 bg-[var(--kx-primary-container)]/25 p-3.5">
              <div>
                <div className="font-semibold text-[var(--kx-text)]">Режимы разрешений и хуки Claude Code</div>
                <div className="mt-0.5 text-[11.5px] text-[var(--kx-text-muted)]">
                  Настройте 5 уровней автономности (Manual / Accept edits / Plan / Auto / Bypass) и shell/HTTP хуки жизненного цикла.
                </div>
              </div>
              <button
                onClick={() => void navigate("hooks")}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold"
                style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
              >
                Открыть Хуки и права
              </button>
            </div>
            <div className="grid gap-3 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-2">
                <span>File Access Scope</span>
                <select
                  value={settings.tools.access.fileScope}
                  onChange={(e) =>
                    void saveSettings({
                      ...settings,
                      tools: { ...settings.tools, access: { ...settings.tools.access, fileScope: e.target.value as "WORKSPACE" | "ALL_FILES" } },
                    })
                  }
                  className="rounded border border-[var(--kx-hairline)] bg-black/50 px-2 py-1"
                >
                  <option value="WORKSPACE" className="bg-[#111]">Bound Project Folder</option>
                  <option value="ALL_FILES" className="bg-[#111]">All PC Files</option>
                </select>
              </label>
              <label className="flex items-center justify-between gap-2">
                <span>Default Shell (PTY & run_command)</span>
                <select
                  value={settings.tools.access.defaultShell}
                  onChange={(e) =>
                    void saveSettings({
                      ...settings,
                      tools: {
                        ...settings.tools,
                        access: {
                          ...settings.tools.access,
                          defaultShell: e.target.value as "linux" | "pwsh" | "powershell" | "cmd" | "bash" | "wsl",
                        },
                      },
                    })
                  }
                  className="rounded border border-[var(--kx-hairline)] bg-black/50 px-2 py-1"
                >
                  <option value="linux" className="bg-[#111]">Linux (Alpine WSL2)</option>
                  <option value="pwsh" className="bg-[#111]">PowerShell 7 / pwsh</option>
                  <option value="powershell" className="bg-[#111]">Windows PowerShell</option>
                  <option value="cmd" className="bg-[#111]">CMD</option>
                  <option value="bash" className="bg-[#111]">Git Bash</option>
                  <option value="wsl" className="bg-[#111]">WSL</option>
                </select>
              </label>
            </div>

            {/* Web Search Presets */}
            <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4">
              <div className="mb-2 font-semibold">Web Search Presets (Perplexity, Tavily, Brave, Serper, Firecrawl, Exa)</div>
              <div className="flex flex-wrap gap-1.5">
                {SEARCH_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      void saveSettings({
                        ...settings,
                        tools: { ...settings.tools, search: { ...settings.tools.search, backend: "CUSTOM", custom: { ...p.template, apiKey: settings.tools.search.custom.apiKey } } },
                      });
                      showToast(`Applied ${p.name} preset`);
                    }}
                    className="rounded-lg border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1 hover:border-[var(--kx-primary)]/50"
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <input
                type="password"
                value={settings.tools.search.custom.apiKey}
                onChange={(e) =>
                  void saveSettings({
                    ...settings,
                    tools: { ...settings.tools, search: { ...settings.tools.search, custom: { ...settings.tools.search.custom, apiKey: e.target.value } } },
                  })
                }
                placeholder="Search API Key (encrypted via Windows DPAPI)"
                className="mt-2.5 w-full rounded-lg border border-[var(--kx-hairline)] bg-black/40 px-3 py-1.5 font-mono outline-none"
              />
            </div>

            {/* Per-Tool Permissions */}
            <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4">
              <div className="mb-2.5 font-semibold">Per-Tool Permissions (OFF / ASK / AUTO)</div>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {MANAGED_TOOL_NAMES.map((name) => {
                  const cur = settings.tools.permissions[name] ?? "DEFAULT";
                  return (
                    <div key={name} className="flex items-center justify-between rounded-lg bg-black/35 px-3 py-1.5 font-mono text-[11px]">
                      <span>{name}</span>
                      <div className="flex gap-0.5">
                        {(["OFF", "ASK", "AUTO"] as const).map((perm) => (
                          <button
                            key={perm}
                            onClick={() => setToolPerm(name, perm)}
                            className={`rounded px-1.5 py-0.5 text-[10px] ${
                              cur === perm ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)] hover:bg-white/10"
                            }`}
                          >
                            {perm}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {section === "voice" && (
          <div className="max-w-[780px] space-y-4 text-xs">
            <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-4">
              <div className="mb-2 font-semibold">Voice STT & TTS Configuration</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex items-center justify-between">
                  <span>Speech Output</span>
                  <select
                    value={settings.voice.speechOutput}
                    onChange={(e) => void saveSettings({ ...settings, voice: { ...settings.voice, speechOutput: e.target.value as "SYSTEM" | "PROVIDER" } })}
                    className="rounded border border-[var(--kx-hairline)] bg-black/50 px-2 py-1"
                  >
                    <option value="SYSTEM" className="bg-[#111]">System OS Voice</option>
                    <option value="PROVIDER" className="bg-[#111]">Cloud Provider / God Mode</option>
                  </select>
                </label>
                <label className="flex items-center justify-between">
                  <span>Dictation Language</span>
                  <input
                    value={settings.voice.language}
                    onChange={(e) => void saveSettings({ ...settings, voice: { ...settings.voice, language: e.target.value } })}
                    placeholder="ru / uk / en"
                    className="w-24 rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono outline-none"
                  />
                </label>
              </div>
            </div>
          </div>
        )}

        {section === "about" && (
          <div className="max-w-[760px] space-y-3 text-xs">
            <div className="flex items-center gap-3">
              <img src="./assets/invoker-icon.png" alt="KX3" className="h-12 w-12" />
              <div>
                <h2 className="text-base font-bold">InvokerKX3 Desktop Workstation v10.0.0</h2>
                <p className="text-[var(--kx-text-muted)]">Open-source GPL v3 · Electron + Chromium + Monaco + ConPTY + SQLite WAL + Dota 2 HUD</p>
              </div>
            </div>
            {runtime && (
              <div className="rounded-xl border border-[var(--kx-hairline)] bg-black/35 p-4 font-mono text-[11px] leading-relaxed text-[var(--kx-text-muted)]">
                <div>OS: {runtime.osLabel}</div>
                <div>Node: {runtime.node}</div>
                <div>Python: {runtime.python}</div>
                <div>Git: {runtime.git}</div>
                <div>Ripgrep: {runtime.rgPath}</div>
                <div>User Data: {runtime.userDataDir}</div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
