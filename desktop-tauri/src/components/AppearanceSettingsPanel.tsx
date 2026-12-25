import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronRight, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import type { AppSettings } from "@/types";

const UI_FONT_OPTIONS = [
  "Inter Variable",
  "Manrope",
  "Golos Text",
  "IBM Plex Sans",
  "Onest",
  "Segoe UI",
];

const PROMPT_FONT_OPTIONS = [
  "Inter Variable",
  "Manrope",
  "Golos Text",
  "IBM Plex Sans",
  "Onest",
  "Consolas",
  "JetBrains Mono",
  "Cascadia Code",
];

const MONO_FONT_OPTIONS = [
  "Consolas",
  "JetBrains Mono",
  "Cascadia Code",
  "Fira Code",
];

const UI_SIZE_OPTIONS = [12, 13, 14, 15, 16, 17, 18];
const PROMPT_SIZE_OPTIONS = [11, 12, 13, 14, 15, 16, 17, 18];
const CODE_SIZE_OPTIONS = [10, 11, 12, 13, 14, 15, 16, 18];
const TERM_SIZE_OPTIONS = [10, 11, 12, 13, 14, 15, 16];

const THREAD_DETAIL_CATALOG: Array<{ id: string; label: string }> = [
  { id: "host", label: "Host machine name" },
  { id: "open_explorer", label: "Open in File Explorer" },
  { id: "project_scripts", label: "Project scripts" },
  { id: "git_branch", label: "Git branch & status" },
  { id: "provider_model", label: "Active provider & model" },
  { id: "reasoning_effort", label: "Reasoning effort" },
  { id: "permission_mode", label: "Permission mode" },
  { id: "context_usage", label: "Context window usage" },
  { id: "mcp_servers", label: "Connected MCP servers" },
  { id: "active_skills", label: "Loaded skills" },
  { id: "worktree_path", label: "Worktree path" },
  { id: "token_cost", label: "Token usage stats" },
  { id: "session_id", label: "CLI native session ID" },
  { id: "diff_summary", label: "Diff line summary" },
  { id: "pull_requests", label: "GitHub PRs & Issues" },
  { id: "dota_rank", label: "Dota Rank XP progress" },
];

function normalizeFontChoice(raw: string | undefined, list: string[], fallback: string): string {
  const val = (raw ?? "").trim();
  const exact = list.find((f) => f.toLowerCase() === val.toLowerCase());
  if (exact) return exact;
  const prefix = list.find((f) => val.toLowerCase().includes(f.toLowerCase().split(" ")[0]));
  return prefix ?? fallback;
}

function previewStack(fontName: string, mono = false): string {
  const quoted = /\s/.test(fontName) ? `"${fontName}"` : fontName;
  return mono
    ? `${quoted}, Consolas, "JetBrains Mono", monospace`
    : `${quoted}, "Inter Variable", "Segoe UI", system-ui, sans-serif`;
}

function Toggle({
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
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[20px] w-[36px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 ${
        checked ? "bg-primary" : "bg-white/[0.16]"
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

function SelectControl({
  value,
  onChange,
  options,
  widthClass = "w-[144px]",
}: {
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  widthClass?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`h-8 rounded-lg border border-white/[0.11] bg-[#1a141d] px-2.5 text-[12.5px] text-foreground outline-none transition-colors hover:border-white/[0.18] focus:border-primary ${widthClass}`}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value} className="bg-[#1a141d] text-foreground">
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function AppearanceSettingsPanel({
  settings,
  patch,
  highlightId,
  highlightNonce,
}: {
  settings: AppSettings;
  patch: (updater: (cur: AppSettings) => AppSettings) => void;
  highlightId: string | null;
  highlightNonce: number;
}) {
  const [threadDetailsOpen, setThreadDetailsOpen] = useState(false);
  const [sidebarCustomizeOpen, setSidebarCustomizeOpen] = useState(false);
  const [displayAdvancedOpen, setDisplayAdvancedOpen] = useState(false);
  const [typoAdvancedOpen, setTypoAdvancedOpen] = useState(true);
  const appZoom = useAppStore((s) => s.appZoom);
  const setAppZoom = useAppStore((s) => s.setAppZoom);

  const ap = settings.appearance;
  const uiScalePct = Math.round((ap.uiScale ?? appZoom ?? 1) * 100);
  const buttonDensity = ap.buttonDensity ?? "comfortable";
  const separateFonts = ap.separateFonts ?? true;
  const wordWrap = ap.wordWrap ?? true;
  const effortDisplay = ap.effortDisplay ?? "word";
  const renderMath = ap.renderMath ?? false;
  const panelAnimations = ap.panelAnimations ?? true;
  const enabledDetailIds = ap.threadDetailsItems ?? THREAD_DETAIL_CATALOG.slice(0, 11).map((i) => i.id);

  const interfaceFont = normalizeFontChoice(ap.interfaceFont, UI_FONT_OPTIONS, "Inter Variable");
  const promptFont = normalizeFontChoice(ap.promptFont ?? ap.interfaceFont, PROMPT_FONT_OPTIONS, "Inter Variable");
  const codeFont = normalizeFontChoice(ap.codeFont, MONO_FONT_OPTIONS, "Consolas");
  const terminalFont = normalizeFontChoice(ap.terminalFont, MONO_FONT_OPTIONS, "Consolas");

  const uiPx = Math.round(ap.fontSizePx || 16);
  const promptPx = Math.round(ap.promptFontSizePx ?? 14);
  const codePx = Math.round(ap.codeFontSizePx ?? 13);
  const termPx = Math.round(ap.terminalFontSizePx ?? 12);

  // Auto-open collapsible disclosures if user jumped to a setting inside them
  useEffect(() => {
    if (highlightId === "separate-fonts") setTypoAdvancedOpen(true);
    if (highlightId === "panel-animations" || highlightId === "font-smoothing" || highlightId === "nightly-glow") {
      setDisplayAdvancedOpen(true);
    }
  }, [highlightId, highlightNonce]);

  const pulseClass = (id: string) =>
    highlightId === id ? "settings-search-target-pulse" : "";

  const toggleDetailItem = (id: string) => {
    patch((s) => {
      const cur = new Set(s.appearance.threadDetailsItems ?? enabledDetailIds);
      if (cur.has(id)) cur.delete(id);
      else cur.add(id);
      s.appearance.threadDetailsItems = Array.from(cur);
      return s;
    });
  };

  return (
    <div className="space-y-6">
      {/* Live Interface & Button Scale Slider Card */}
      <section>
        <h3 className="mb-2.5 text-[14px] font-semibold text-foreground">Scale & Zoom</h3>
        <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-card">
          <div
            id="setting-ui-scale"
            key={`ui-scale-${highlightId === "ui-scale" ? highlightNonce : 0}`}
            className={`px-4 py-3.5 ${pulseClass("ui-scale")}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-foreground">
                  Interface & buttons scale
                </div>
                <div className="mt-0.5 text-[12px] text-muted-foreground">
                  Smoothly enlarge or shrink all buttons, icons, panels, and typography (75%–150%, also Ctrl+ / Ctrl- / Ctrl+0).
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => void setAppZoom((ap.uiScale ?? 1) - 0.05)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-[#1a141d] text-muted-foreground hover:text-foreground"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <input
                  type="range"
                  aria-label="Interface scale slider"
                  min={75}
                  max={150}
                  step={5}
                  value={uiScalePct}
                  onChange={(e) => {
                    const nextScale = Number(e.target.value) / 100;
                    void setAppZoom(nextScale);
                  }}
                  className="kx3-range-slider w-44"
                />
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => void setAppZoom((ap.uiScale ?? 1) + 0.05)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-[#1a141d] text-muted-foreground hover:text-foreground"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-[46px] text-right font-mono text-[12.5px] font-semibold tabular-nums text-foreground">
                  {uiScalePct}%
                </span>
                {uiScalePct !== 100 && (
                  <button
                    type="button"
                    onClick={() => void setAppZoom(1)}
                    title="Reset to 100%"
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div
            id="setting-button-density"
            key={`button-density-${highlightId === "button-density" ? highlightNonce : 0}`}
            className={`flex items-center justify-between gap-6 px-4 py-3.5 ${pulseClass("button-density")}`}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-foreground">Button size & density</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                Increase click target height and padding across toolbar and composer buttons.
              </div>
            </div>
            <div className="inline-flex rounded-lg border border-white/[0.1] bg-[#1a141d] p-0.5 text-[12px]">
              {(
                [
                  { id: "compact", label: "Compact" },
                  { id: "comfortable", label: "Standard" },
                  { id: "large", label: "Large" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    patch((s) => {
                      s.appearance.buttonDensity = opt.id;
                      return s;
                    })
                  }
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    buttonDensity === opt.id
                      ? "bg-primary/25 font-medium text-white"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Theme & Surface Card */}
      <section>
        <h3 className="mb-2.5 text-[14px] font-semibold text-foreground">Theme</h3>
        <div className="divide-y divide-white/[0.06] overflow-visible rounded-xl border border-white/[0.08] bg-card">
          <div
            id="setting-appearance-mode"
            key={`appearance-mode-${highlightId === "appearance-mode" ? highlightNonce : 0}`}
            className={`flex items-center justify-between gap-6 px-4 py-3.5 ${pulseClass("appearance-mode")}`}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-foreground">Appearance mode</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                Choose dark, light, or follow Windows system appearance.
              </div>
            </div>
            <SelectControl
              value={ap.appearanceMode}
              onChange={(v) =>
                patch((s) => {
                  s.appearance.appearanceMode = v as AppSettings["appearance"]["appearanceMode"];
                  return s;
                })
              }
              options={[
                { value: "dark", label: "Dark" },
                { value: "light", label: "Light" },
                { value: "system", label: "System" },
              ]}
            />
          </div>

          <div
            id="setting-color-palette"
            key={`color-palette-${highlightId === "color-palette" ? highlightNonce : 0}`}
            className={`flex items-center justify-between gap-6 px-4 py-3.5 ${pulseClass("color-palette")}`}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-foreground">Color palette</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                Authentic OKLCH themes reverse-engineered from T3 Code Nightly.
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-1.5">
              {(
                [
                  { id: "morphling-abyss", label: "Morphling Abyss", swatch: "#0ea5e9" },
                  { id: "t3-chat", label: "Plum", swatch: "#6b2152" },
                  { id: "dark", label: "Obsidian", swatch: "#050507" },
                  { id: "grove", label: "Grove", swatch: "#1f6b4b" },
                  { id: "ocean", label: "Ocean", swatch: "#25578a" },
                  { id: "ember", label: "Ember", swatch: "#8a4b25" },
                  { id: "iris", label: "Iris", swatch: "#5e35b1" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() =>
                    patch((s) => {
                      s.appearance.themeId = t.id;
                      return s;
                    })
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] transition-colors ${
                    ap.themeId === t.id
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-white/[0.1] bg-[#1a141d] text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full border border-white/25"
                    style={{ background: t.swatch }}
                  />
                  <span>{t.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-6 px-4 py-3.5">
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-foreground">Sidebar header backdrop</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                Display Morphling Ocean art, classic Nightly Galaxy starfield, or pure dark header.
              </div>
            </div>
            <div className="inline-flex rounded-lg border border-white/[0.1] bg-[#111827] p-0.5 text-[12px]">
              {(
                [
                  { id: "morphling", label: "Morphling" },
                  { id: "nightly", label: "Nightly Galaxy" },
                  { id: "off", label: "Off" },
                ] as const
              ).map((opt) => {
                const cur = ap.sidebarBackdrop ?? "morphling";
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      patch((s) => {
                        s.appearance.sidebarBackdrop = opt.id;
                        s.appearance.showNightlyGlow = opt.id !== "off";
                        return s;
                      })
                    }
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      cur === opt.id
                        ? "bg-primary/25 font-medium text-white"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Interface & Display Controls (1:1 with Screenshot 6) */}
      <section>
        <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-card">
          {/* Thread details */}
          <div
            id="setting-thread-details"
            key={`thread-details-${highlightId === "thread-details" ? highlightNonce : 0}`}
            className={`relative px-4 py-3.5 ${pulseClass("thread-details")}`}
          >
            <div className="flex items-center justify-between gap-6">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-foreground">Thread details</div>
                <div className="mt-0.5 text-[12px] text-muted-foreground">
                  Choose what the thread details card shows. On the card, right-click for this list or drag an item to move it.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setThreadDetailsOpen((v) => !v)}
                className="inline-flex h-8 w-[144px] shrink-0 items-center justify-between rounded-lg border border-white/[0.11] bg-[#1a141d] px-3 text-[12.5px] text-foreground transition-colors hover:border-white/[0.2]"
              >
                <span className="tabular-nums">{enabledDetailIds.length} of 16 on</span>
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
              </button>
            </div>

            {threadDetailsOpen && (
              <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl border border-white/[0.08] bg-[#161119] p-2.5">
                {THREAD_DETAIL_CATALOG.map((item) => {
                  const on = enabledDetailIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleDetailItem(item.id)}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                        on
                          ? "bg-primary/15 text-foreground"
                          : "text-muted-foreground hover:bg-white/[0.04]"
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      {on && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sidebar thread rows */}
          <div
            id="setting-sidebar-row-layout"
            key={`sidebar-row-layout-${highlightId === "sidebar-row-layout" ? highlightNonce : 0}`}
            className={`px-4 py-3.5 ${pulseClass("sidebar-row-layout")}`}
          >
            <div className="flex items-center justify-between gap-6">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-foreground">Sidebar thread rows</div>
                <div className="mt-0.5 text-[12px] text-muted-foreground">
                  Choose what sidebar thread cards show, and where.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSidebarCustomizeOpen((v) => !v)}
                className="inline-flex h-8 w-[144px] shrink-0 items-center justify-center rounded-lg border border-white/[0.11] bg-[#1a141d] px-3 text-[12.5px] font-medium text-foreground transition-colors hover:border-white/[0.2] hover:bg-white/[0.06]"
              >
                Customize
              </button>
            </div>

            {sidebarCustomizeOpen && (
              <div className="mt-3 space-y-2 rounded-xl border border-white/[0.08] bg-[#161119] p-3">
                {(
                  [
                    {
                      key: "sidebarShowProject" as const,
                      label: "Project badge & workspace name",
                      val: ap.sidebarShowProject ?? true,
                    },
                    {
                      key: "sidebarShowHostname" as const,
                      label: "Machine hostname row",
                      val: ap.sidebarShowHostname ?? true,
                    },
                    {
                      key: "sidebarShowProvider" as const,
                      label: "Provider icon (OpenAI / Claude)",
                      val: ap.sidebarShowProvider ?? true,
                    },
                    {
                      key: "sidebarShowDrafts" as const,
                      label: "Amber draft indicator when composer has unsent text",
                      val: ap.sidebarShowDrafts ?? true,
                    },
                    {
                      key: "showDotaSidebarBadge" as const,
                      label: "Dota Rank XP bar in sidebar footer",
                      val: ap.showDotaSidebarBadge ?? false,
                    },
                  ] as const
                ).map((row) => (
                  <div key={row.key} className="flex items-center justify-between gap-4 text-[12px]">
                    <span className="text-foreground/90">{row.label}</span>
                    <Toggle
                      checked={row.val}
                      onChange={(next) =>
                        patch((s) => {
                          s.appearance[row.key] = next;
                          return s;
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Effort display */}
          <div
            id="setting-effort-display"
            key={`effort-display-${highlightId === "effort-display" ? highlightNonce : 0}`}
            className={`flex items-center justify-between gap-6 px-4 py-3.5 ${pulseClass("effort-display")}`}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-foreground">Effort display</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                Show reasoning effort in the composer as its name, such as High, or as bars.
              </div>
            </div>
            <SelectControl
              value={effortDisplay}
              onChange={(v) =>
                patch((s) => {
                  s.appearance.effortDisplay = v as "word" | "bars";
                  return s;
                })
              }
              options={[
                { value: "word", label: "Word" },
                { value: "bars", label: "Bars" },
              ]}
            />
          </div>

          {/* Render math */}
          <div
            id="setting-math-rendering"
            key={`math-rendering-${highlightId === "math-rendering" ? highlightNonce : 0}`}
            className={`flex items-center justify-between gap-6 px-4 py-3.5 ${pulseClass("math-rendering")}`}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-foreground">Render math</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                Typeset LaTeX math, such as $x^2$ or \[x^2\], in messages and Markdown previews. The composer keeps TeX source editable.
              </div>
            </div>
            <Toggle
              checked={renderMath}
              onChange={(v) =>
                patch((s) => {
                  s.appearance.renderMath = v;
                  return s;
                })
              }
            />
          </div>

          {/* > Advanced disclosure */}
          <div className="px-4 py-2.5">
            <button
              type="button"
              onClick={() => setDisplayAdvancedOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {displayAdvancedOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <span>Advanced</span>
            </button>

            {displayAdvancedOpen && (
              <div className="mt-3 space-y-3 border-t border-white/[0.06] pt-3">
                <div
                  id="setting-nightly-glow"
                  key={`nightly-glow-${highlightId === "nightly-glow" ? highlightNonce : 0}`}
                  className={`flex items-center justify-between gap-6 py-1 ${pulseClass("nightly-glow")}`}
                >
                  <div>
                    <div className="text-[12.5px] font-medium text-foreground">
                      Nightly starfield sidebar art
                    </div>
                    <div className="text-[11.5px] text-muted-foreground">
                      Show the starry plum-violet nebula header in the top-left of the sidebar.
                    </div>
                  </div>
                  <Toggle
                    checked={ap.showNightlyGlow}
                    onChange={(v) =>
                      patch((s) => {
                        s.appearance.showNightlyGlow = v;
                        return s;
                      })
                    }
                  />
                </div>

                <div
                  id="setting-panel-animations"
                  key={`panel-animations-${highlightId === "panel-animations" ? highlightNonce : 0}`}
                  className={`flex items-center justify-between gap-6 py-1 ${pulseClass("panel-animations")}`}
                >
                  <div>
                    <div className="text-[12.5px] font-medium text-foreground">Panel animations</div>
                    <div className="text-[11.5px] text-muted-foreground">
                      Smoothly transition workbench panels and popovers.
                    </div>
                  </div>
                  <Toggle
                    checked={panelAnimations}
                    onChange={(v) =>
                      patch((s) => {
                        s.appearance.panelAnimations = v;
                        return s;
                      })
                    }
                  />
                </div>

                <div
                  id="setting-font-smoothing"
                  key={`font-smoothing-${highlightId === "font-smoothing" ? highlightNonce : 0}`}
                  className={`flex items-center justify-between gap-6 py-1 ${pulseClass("font-smoothing")}`}
                >
                  <div>
                    <div className="text-[12.5px] font-medium text-foreground">Font smoothing</div>
                    <div className="text-[11.5px] text-muted-foreground">
                      Antialiased grayscale rendering for crisp high-DPI text.
                    </div>
                  </div>
                  <Toggle
                    checked={ap.fontSmoothing}
                    onChange={(v) =>
                      patch((s) => {
                        s.appearance.fontSmoothing = v;
                        return s;
                      })
                    }
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Typography Section (1:1 with Screenshots 2, 3, 4, 5, 6 including Live Previews!) */}
      <section>
        <h3 className="mb-2.5 text-[14px] font-semibold text-foreground">Typography</h3>
        <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-card">
          {/* Interface font */}
          <div
            id="setting-interface-font"
            key={`interface-font-${highlightId === "interface-font" ? highlightNonce : 0}`}
            className={`flex items-center justify-between gap-4 px-4 py-3.5 ${pulseClass("interface-font")}`}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-foreground">Interface font</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                Everything outside code blocks and the terminal.
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <SelectControl
                value={interfaceFont}
                onChange={(v) =>
                  patch((s) => {
                    s.appearance.interfaceFont = v;
                    return s;
                  })
                }
                options={UI_FONT_OPTIONS.map((f) => ({ value: f, label: f }))}
              />
              <SelectControl
                value={String(uiPx)}
                widthClass="w-[92px]"
                onChange={(v) =>
                  patch((s) => {
                    s.appearance.fontSizePx = Number(v) || 16;
                    return s;
                  })
                }
                options={UI_SIZE_OPTIONS.map((n) => ({ value: String(n), label: `${n} px` }))}
              />
            </div>
          </div>

          {/* Prompt font + Live Preview Box */}
          {separateFonts && (
            <div
              id="setting-prompt-font"
              key={`prompt-font-${highlightId === "prompt-font" ? highlightNonce : 0}`}
              className={`px-4 py-3.5 ${pulseClass("prompt-font")}`}
            >
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-foreground">Prompt font</div>
                  <div className="mt-0.5 text-[12px] text-muted-foreground">
                    Only the box you write prompts in. Mono works well here.
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <SelectControl
                    value={promptFont}
                    onChange={(v) =>
                      patch((s) => {
                        s.appearance.promptFont = v;
                        return s;
                      })
                    }
                    options={PROMPT_FONT_OPTIONS.map((f) => ({ value: f, label: f }))}
                  />
                  <SelectControl
                    value={String(promptPx)}
                    widthClass="w-[92px]"
                    onChange={(v) =>
                      patch((s) => {
                        s.appearance.promptFontSizePx = Number(v) || 14;
                        return s;
                      })
                    }
                    options={PROMPT_SIZE_OPTIONS.map((n) => ({ value: String(n), label: `${n} px` }))}
                  />
                </div>
              </div>

              {/* Exact T3 Code Live Prompt Preview Box */}
              <div
                style={{
                  fontFamily: previewStack(promptFont, MONO_FONT_OPTIONS.includes(promptFont)),
                  fontSize: `${promptPx}px`,
                  lineHeight: 1.55,
                }}
                className="mt-3 rounded-xl border border-white/[0.07] bg-[#18121b] px-3.5 py-2.5 text-foreground/95"
              >
                Use{" "}
                <span className="inline-flex items-center gap-1 text-[#c084fc]">
                  <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded border border-[#a855f7]/50 text-[9px]">
                    ◈
                  </span>
                  <span>frontend-design</span>
                </span>{" "}
                to fix the flaky test in{" "}
                <span className="inline-flex items-center gap-1 text-[#38bdf8]">
                  <span className="inline-flex h-3.5 items-center rounded bg-[#3178c6]/30 px-1 font-mono text-[9px] font-bold text-[#60a5fa]">
                    TS
                  </span>
                  <span>surface.test.ts</span>
                </span>{" "}
                and align the header with{" "}
                <span className="inline-flex items-center gap-1 text-[#38bdf8]">
                  <span className="text-[11px] text-[#38bdf8]">⚛</span>
                  <span>SettingsPanels.tsx</span>
                </span>{" "}
                before shipping.
              </div>
            </div>
          )}

          {/* Code font (or Monospace font when Separate fonts is OFF) + Live Code Diff Preview */}
          <div
            id="setting-code-font"
            key={`code-font-${highlightId === "code-font" ? highlightNonce : 0}`}
            className={`px-4 py-3.5 ${pulseClass("code-font")}`}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-foreground">
                  {separateFonts ? "Code font" : "Monospace font"}
                </div>
                <div className="mt-0.5 text-[12px] text-muted-foreground">
                  {separateFonts
                    ? "Code blocks, diffs, and file previews."
                    : "Used across prompt box, code blocks, diffs, and terminal output."}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <SelectControl
                  value={codeFont}
                  onChange={(v) =>
                    patch((s) => {
                      s.appearance.codeFont = v;
                      return s;
                    })
                  }
                  options={MONO_FONT_OPTIONS.map((f) => ({ value: f, label: f }))}
                />
                <SelectControl
                  value={String(codePx)}
                  widthClass="w-[92px]"
                  onChange={(v) =>
                    patch((s) => {
                      s.appearance.codeFontSizePx = Number(v) || 13;
                      return s;
                    })
                  }
                  options={CODE_SIZE_OPTIONS.map((n) => ({ value: String(n), label: `${n} px` }))}
                />
              </div>
            </div>

            {/* Exact T3 Code Live Diff Preview Card (`src/formatUser.ts`, -1 +1) */}
            <div className="mt-3 overflow-hidden rounded-xl border border-white/[0.08] bg-[#16111a]">
              <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#1c1621] px-3 py-1.5 text-[12px]">
                <div className="flex items-center gap-2 text-foreground/90">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded border border-[#38bdf8]/50 bg-[#0ea5e9]/15 text-[9px] text-[#38bdf8]">
                    ●
                  </span>
                  <span className="font-medium">src/formatUser.ts</span>
                </div>
                <div className="flex items-center gap-2 font-mono text-[11.5px] tabular-nums">
                  <span className="text-[#f87171]">-1</span>
                  <span className="text-[#34d399]">+1</span>
                </div>
              </div>

              <div
                style={{
                  fontFamily: previewStack(codeFont, true),
                  fontSize: `${codePx}px`,
                  lineHeight: 1.65,
                }}
                className={`py-2 ${wordWrap ? "whitespace-pre-wrap break-words" : "overflow-x-auto whitespace-pre"}`}
              >
                <div className="flex px-3">
                  <span className="w-6 shrink-0 select-none text-muted-foreground/55 tabular-nums">1</span>
                  <span>
                    <span className="text-[#f472b6]">export</span>{" "}
                    <span className="text-[#f472b6]">function</span>{" "}
                    <span className="text-[#c084fc]">formatUser</span>
                    <span className="text-foreground/75">(</span>
                    <span className="text-foreground/90">user</span>
                    <span className="text-foreground/65">: </span>
                    <span className="text-[#c084fc]">User</span>
                    <span className="text-foreground/75">) {"{"}</span>
                  </span>
                </div>
                <div className="flex border-l-2 border-[#ef4444] bg-[#ef4444]/15 px-[10px]">
                  <span className="w-6 shrink-0 select-none text-[#f87171]/80 tabular-nums">2</span>
                  <span>
                    {"  "}
                    <span className="text-[#f472b6]">return</span>{" "}
                    <span className="text-[#fbbf24]">user</span>
                    <span className="text-foreground/70">.</span>
                    <span className="text-[#fbbf24]">name</span>
                    <span className="text-foreground/70">.</span>
                    <span className="text-[#c084fc]">toUpperCase</span>
                    <span className="text-foreground/75">();</span>
                  </span>
                </div>
                <div className="flex border-l-2 border-[#10b981] bg-[#10b981]/15 px-[10px]">
                  <span className="w-6 shrink-0 select-none text-[#34d399]/80 tabular-nums">2</span>
                  <span>
                    {"  "}
                    <span className="text-[#f472b6]">return</span>{" "}
                    <span className="text-[#34d399]">`</span>
                    <span className="text-[#fbbf24]">{"${user.name}"}</span>
                    <span className="text-[#34d399]"> &lt;</span>
                    <span className="text-[#fbbf24]">{"${user.email}"}</span>
                    <span className="text-[#34d399]">&gt;`</span>
                    <span className="text-foreground/75">; </span>
                    <span className="text-[#6ee7b7]/65">// 0O 1lI</span>
                  </span>
                </div>
                <div className="flex px-3">
                  <span className="w-6 shrink-0 select-none text-muted-foreground/55 tabular-nums">3</span>
                  <span className="text-foreground/75">{"}"}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Terminal font + Live Terminal Preview Box */}
          {separateFonts && (
            <div
              id="setting-terminal-font"
              key={`terminal-font-${highlightId === "terminal-font" ? highlightNonce : 0}`}
              className={`px-4 py-3.5 ${pulseClass("terminal-font")}`}
            >
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-foreground">Terminal font</div>
                  <div className="mt-0.5 text-[12px] text-muted-foreground">
                    Terminal output, independent from code blocks and diffs.
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <SelectControl
                    value={terminalFont}
                    onChange={(v) =>
                      patch((s) => {
                        s.appearance.terminalFont = v;
                        return s;
                      })
                    }
                    options={MONO_FONT_OPTIONS.map((f) => ({ value: f, label: f }))}
                  />
                  <SelectControl
                    value={String(termPx)}
                    widthClass="w-[92px]"
                    onChange={(v) =>
                      patch((s) => {
                        s.appearance.terminalFontSizePx = Number(v) || 12;
                        return s;
                      })
                    }
                    options={TERM_SIZE_OPTIONS.map((n) => ({ value: String(n), label: `${n} px` }))}
                  />
                </div>
              </div>

              {/* Exact T3 Code Live Terminal Preview Box */}
              <div
                style={{
                  fontFamily: previewStack(terminalFont, true),
                  fontSize: `${termPx}px`,
                  lineHeight: 1.65,
                }}
                className="mt-3 space-y-1 rounded-xl border border-white/[0.08] bg-[#140f18] px-3.5 py-3 text-foreground/90"
              >
                <div>
                  <span className="text-[#34d399]">→</span>{" "}
                  <span className="text-[#38bdf8]">kx3code</span>{" "}
                  <span className="text-[#60a5fa]">git:(</span>
                  <span className="text-[#f87171]">main</span>
                  <span className="text-[#60a5fa]">)</span>{" "}
                  <span className="text-[#fbbf24]">✗</span>{" "}
                  <span>vpr dev</span>
                </div>
                <div className="pt-1">
                  <span className="font-semibold text-[#34d399]">VITE v7.1.1</span>{" "}
                  <span className="text-muted-foreground">ready in</span>{" "}
                  <span className="font-semibold text-foreground">1.24s</span>
                </div>
                <div className="pt-1 text-muted-foreground">
                  <div>
                    <span className="text-[#34d399]">→</span>{"  "}Local:{"   "}
                    <span className="text-[#38bdf8] underline decoration-[#38bdf8]/50">
                      http://127.0.0.1:5173/
                    </span>
                  </div>
                  <div>
                    <span className="text-[#34d399]">→</span>{"  "}Network:{" "}
                    <span className="text-[#38bdf8] underline decoration-[#38bdf8]/50">
                      http://192.168.1.24:5173/
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <span className="text-[#34d399]">✓ 85 passed</span>
                  <span className="text-[#fbbf24]">△ 2 warnings</span>
                  <span className="text-[#f87171]">✗ 0 failed</span>
                </div>
                <div className="flex items-center gap-2 pt-1 text-muted-foreground">
                  <span className="rounded bg-[#10b981] px-1.5 py-0.5 text-[0.85em] font-bold text-[#052e16]">
                    READY
                  </span>
                  <span>
                    watching for changes, press <strong className="text-foreground">q</strong> to quit
                  </span>
                </div>
                <div className="pt-1">
                  <span className="text-[#34d399]">→</span>{" "}
                  <span className="text-[#38bdf8]">kx3code</span>{" "}
                  <span className="text-[#60a5fa]">git:(</span>
                  <span className="text-[#f87171]">main</span>
                  <span className="text-[#60a5fa]">)</span>{" "}
                  <span className="text-[#fbbf24]">✗</span>{" "}
                  <span className="inline-block h-[1.05em] w-[0.55em] border border-primary align-middle" />
                </div>
              </div>
            </div>
          )}

          {/* Word wrap */}
          <div
            id="setting-word-wrap"
            key={`word-wrap-${highlightId === "word-wrap" ? highlightNonce : 0}`}
            className={`flex items-center justify-between gap-6 px-4 py-3.5 ${pulseClass("word-wrap")}`}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-foreground">Word wrap</div>
              <div className="mt-0.5 text-[12px] text-muted-foreground">
                Wrap long lines in code blocks, diffs, and file previews by default.
              </div>
            </div>
            <Toggle
              checked={wordWrap}
              onChange={(v) =>
                patch((s) => {
                  s.appearance.wordWrap = v;
                  s.diffs.wordWrap = v;
                  return s;
                })
              }
            />
          </div>

          {/* v Advanced -> Separate fonts (1:1 with Screenshot 3!) */}
          <div className="px-4 py-3">
            <button
              type="button"
              onClick={() => setTypoAdvancedOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {typoAdvancedOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              <span>Advanced</span>
            </button>

            {typoAdvancedOpen && (
              <div
                id="setting-separate-fonts"
                key={`separate-fonts-${highlightId === "separate-fonts" ? highlightNonce : 0}`}
                className={`mt-3 flex items-center justify-between gap-6 rounded-xl px-2 py-2.5 ${pulseClass("separate-fonts")}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-foreground">Separate fonts</div>
                  <div className="mt-0.5 text-[12px] text-muted-foreground">
                    Set the prompt, code, and terminal fonts separately instead of one monospace font.
                  </div>
                </div>
                <Toggle
                  checked={separateFonts}
                  onChange={(v) =>
                    patch((s) => {
                      s.appearance.separateFonts = v;
                      return s;
                    })
                  }
                />
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
