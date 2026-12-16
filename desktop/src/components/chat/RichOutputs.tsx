import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, ShieldAlert, X } from "lucide-react";
import type { ApprovalDecision, ApprovalRequest, AskUserRequest, AskUserResponse } from "@shared/types/harness";
import { buildScopedRulePattern } from "@shared/domain/permissionRules";
import { t } from "@/i18n/dict";
import { useWorkstationStore } from "@/store/useWorkstationStore";

let mermaidInitialized = false;

export const ChartCard: React.FC<{ rawArgs: string }> = ({ rawArgs }) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    let spec: {
      type?: "line" | "bar" | "pie";
      title?: string;
      unit?: string;
      labels?: string[];
      series?: Array<{ name?: string; values: number[] }>;
    };
    try {
      spec = JSON.parse(rawArgs);
    } catch {
      return;
    }

    let cancelled = false;
    let chart: { setOption: (opt: unknown) => void; resize: () => void; dispose: () => void } | null = null;
    const onResize = () => chart?.resize();

    void import("echarts").then((echarts) => {
      if (cancelled || !ref.current) return;
      chart = echarts.init(ref.current, undefined, { renderer: "canvas" });
      const labels = spec.labels ?? [];
      const series = spec.series ?? [];
      const option =
        spec.type === "pie"
          ? {
              backgroundColor: "transparent",
              title: spec.title ? { text: spec.title, textStyle: { color: "#F4EFE6", fontSize: 13 } } : undefined,
              tooltip: { trigger: "item" },
              series: [
                {
                  type: "pie",
                  radius: ["35%", "70%"],
                  data: labels.map((name, i) => ({ name, value: series[0]?.values[i] ?? 0 })),
                  label: { color: "#C8C2D6" },
                },
              ],
            }
          : {
              backgroundColor: "transparent",
              title: spec.title ? { text: spec.title, textStyle: { color: "#F4EFE6", fontSize: 13 } } : undefined,
              tooltip: { trigger: "axis" },
              legend: { bottom: 0, textStyle: { color: "#B8B1C7", fontSize: 11 } },
              grid: { left: 44, right: 18, top: spec.title ? 40 : 18, bottom: 34 },
              xAxis: { type: "category", data: labels, axisLabel: { color: "#B8B1C7" } },
              yAxis: {
                type: "value",
                axisLabel: { color: "#B8B1C7", formatter: spec.unit ? `{value}${spec.unit}` : "{value}" },
                splitLine: { lineStyle: { color: "rgba(255,255,255,0.06)" } },
              },
              series: series.map((s) => ({
                name: s.name || "Value",
                type: spec.type === "bar" ? "bar" : "line",
                smooth: true,
                data: s.values,
              })),
            };
      chart.setOption(option);
      window.addEventListener("resize", onResize);
    });

    return () => {
      cancelled = true;
      window.removeEventListener("resize", onResize);
      chart?.dispose();
    };
  }, [rawArgs]);

  return (
    <div className="my-2 rounded-xl border border-[var(--kx-hairline)] bg-black/30 p-3">
      <div ref={ref} className="h-[260px] w-full" />
    </div>
  );
};

export const DiagramCard: React.FC<{ rawArgs: string }> = ({ rawArgs }) => {
  const [svg, setSvg] = useState<string>("");
  const [title, setTitle] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    try {
      const spec = JSON.parse(rawArgs) as {
        title?: string;
        direction?: "down" | "right";
        nodes?: Array<{ id: string; label: string }>;
        edges?: Array<{ from: string; to: string; label?: string }>;
      };
      setTitle(spec.title ?? "");
      const dir = spec.direction === "right" ? "LR" : "TD";
      const code = [
        `flowchart ${dir}`,
        ...(spec.nodes ?? []).map((n) => `  ${n.id}["${String(n.label).replace(/"/g, "'")}"]`),
        ...(spec.edges ?? []).map((e) => (e.label ? `  ${e.from} -->|${e.label}| ${e.to}` : `  ${e.from} --> ${e.to}`)),
      ].join("\n");
      const id = `kx3_diag_${Math.random().toString(36).slice(2, 9)}`;
      void import("mermaid")
        .then(({ default: mermaid }) => {
          if (!mermaidInitialized) {
            mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "loose" });
            mermaidInitialized = true;
          }
          return mermaid.render(id, code);
        })
        .then((r) => {
          if (!cancelled) setSvg(r.svg);
        })
        .catch(() => {
          if (!cancelled) setSvg("");
        });
    } catch {
      setSvg("");
    }
    return () => {
      cancelled = true;
    };
  }, [rawArgs]);

  if (!svg) return null;
  return (
    <div className="my-2 overflow-x-auto rounded-xl border border-[var(--kx-hairline)] bg-black/30 p-3">
      {title && <div className="mb-2 text-xs font-semibold text-[var(--kx-primary)]">{title}</div>}
      <div dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );
};

export const QuickReplyBar: React.FC<{ rawArgs: string; onSendText: (txt: string) => void }> = ({ rawArgs, onSendText }) => {
  let parsed: { suggestions?: string[]; buttons?: Array<{ label: string; action: string; value: string }> } = {};
  try {
    parsed = JSON.parse(rawArgs);
  } catch {
    return null;
  }
  const suggestions = parsed.suggestions ?? [];
  const buttons = parsed.buttons ?? [];
  if (suggestions.length === 0 && buttons.length === 0) return null;

  return (
    <div className="mt-2.5 flex flex-wrap gap-1.5">
      {suggestions.map((s) => (
        <button
          key={s}
          onClick={() => onSendText(s)}
          className="rounded-full border border-[var(--kx-hairline)] bg-white/[0.04] px-3 py-1 text-xs text-[var(--kx-text)] transition hover:border-[var(--kx-primary)]/50 hover:bg-white/[0.08]"
        >
          {s}
        </button>
      ))}
      {buttons.map((b, i) => (
        <button
          key={`${b.label}_${i}`}
          onClick={() => {
            if (b.action === "send") onSendText(b.value);
            else if (b.action === "copy") void navigator.clipboard.writeText(b.value);
            else if (b.action === "open_url") void window.kx3.window.openExternal(b.value);
          }}
          className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-primary)]/35 bg-[var(--kx-primary-container)]/40 px-3 py-1 text-xs font-medium text-[var(--kx-primary)] transition hover:bg-[var(--kx-primary-container)]/70"
        >
          <span>{b.label}</span>
          {b.action === "open_url" && <ExternalLink size={11} />}
          {b.action === "copy" && <Copy size={11} />}
        </button>
      ))}
    </div>
  );
};

export const ApprovalBanner: React.FC<{ req: ApprovalRequest }> = ({ req }) => {
  const settings = useWorkstationStore((s) => s.settings);
  const saveSettings = useWorkstationStore((s) => s.saveSettings);
  const showToast = useWorkstationStore((s) => s.showToast);
  const locale = settings?.ui.locale ?? "ru";
  const removeApproval = useWorkstationStore((s) => s._removeApproval);
  const scopedRule = buildScopedRulePattern(req.toolName, req.argumentsJson);

  const decide = async (d: ApprovalDecision) => {
    removeApproval(req.id);
    await window.kx3.chats.resolveApproval(req.id, d);
  };

  const allowAndSaveRule = async () => {
    if (settings) {
      const existing = settings.tools.permissionRules ?? [];
      if (!existing.some((r) => r.action === "allow" && r.pattern === scopedRule)) {
        await saveSettings({
          ...settings,
          tools: {
            ...settings.tools,
            permissionRules: [
              ...existing,
              { id: `rule_${Date.now().toString(36)}`, action: "allow", pattern: scopedRule },
            ],
          },
        });
      }
      showToast(`Rule saved: allow ${scopedRule}`);
    }
    await decide("allow");
  };

  return (
    <div className="my-2 rounded-xl border border-amber-400/35 bg-amber-500/[0.07] p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
          <ShieldAlert size={15} />
          <span>Tool Approval Required:</span>
          <code className="rounded bg-black/40 px-1.5 py-0.5 text-[11px] text-amber-200">{req.toolName}</code>
          <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] uppercase">{req.riskLevel}</span>
        </div>
      </div>
      <pre className="mt-2 max-h-36 overflow-auto rounded-lg bg-black/45 p-2 font-mono text-[11px] text-[var(--kx-text-muted)]">
        {req.argumentsJson}
      </pre>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button
          onClick={() => void decide("allow")}
          className="flex items-center gap-1 rounded-lg bg-emerald-500/20 px-3 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/30"
        >
          <Check size={13} />
          <span>{t(locale, "allow")}</span>
        </button>
        <button
          onClick={() => void decide("always_session")}
          className="rounded-lg bg-[var(--kx-primary-container)] px-3 py-1 text-xs font-medium text-[var(--kx-primary)] hover:opacity-90"
        >
          {t(locale, "alwaysSession")}
        </button>
        <button
          onClick={() => void allowAndSaveRule()}
          className="kx-btn rounded-lg px-2.5 py-1 font-mono text-[11px] text-zinc-200"
          title={`Save permanent allow rule: ${scopedRule}`}
        >
          + Rule ({scopedRule.length > 26 ? `${scopedRule.slice(0, 25)}…` : scopedRule})
        </button>
        <button
          onClick={() => void decide("deny")}
          className="flex items-center gap-1 rounded-lg bg-red-500/15 px-3 py-1 text-xs font-medium text-red-300 hover:bg-red-500/25"
        >
          <X size={13} />
          <span>{t(locale, "deny")}</span>
        </button>
      </div>
    </div>
  );
};

export const AskUserCard: React.FC<{ req: AskUserRequest }> = ({ req }) => {
  const removeAsk = useWorkstationStore((s) => s._removeAskUser);
  const [selected, setSelected] = useState<string[]>([]);
  const [custom, setCustom] = useState("");

  const submit = async (skipped = false) => {
    const resp: AskUserResponse = skipped ? { chosen: [], skipped: true } : { chosen: selected, custom: custom.trim() || undefined };
    removeAsk(req.id);
    await window.kx3.chats.resolveAskUser(req.id, resp);
  };

  const toggle = (label: string) => {
    if (req.multiSelect) {
      setSelected((cur) => (cur.includes(label) ? cur.filter((x) => x !== label) : [...cur, label]));
    } else {
      setSelected([label]);
    }
  };

  return (
    <div className="my-2 rounded-xl border border-[var(--kx-tertiary)]/35 bg-[var(--kx-surface)] p-3.5">
      {req.header && <div className="mb-1 font-mono text-[10.5px] uppercase text-[var(--kx-tertiary)]">{req.header}</div>}
      <div className="text-sm font-medium text-[var(--kx-text)]">{req.question}</div>
      <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
        {req.options.map((opt) => {
          const active = selected.includes(opt.label);
          return (
            <button
              key={opt.label}
              onClick={() => toggle(opt.label)}
              className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
                active
                  ? "border-[var(--kx-primary)] bg-[var(--kx-primary-container)]/50 text-[var(--kx-text)]"
                  : "border-[var(--kx-hairline)] bg-white/[0.02] text-[var(--kx-text-muted)] hover:bg-white/[0.05]"
              }`}
            >
              <div className="font-medium text-[var(--kx-text)]">{opt.label}</div>
              {opt.description && <div className="mt-0.5 text-[11px] opacity-75">{opt.description}</div>}
            </button>
          );
        })}
      </div>
      {req.allowCustom && (
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Or type your own answer…"
          className="mt-2.5 w-full rounded-lg border border-[var(--kx-hairline)] bg-black/30 px-3 py-1.5 text-xs outline-none"
        />
      )}
      <div className="mt-2.5 flex items-center gap-2">
        <button
          onClick={() => void submit(false)}
          disabled={selected.length === 0 && !custom.trim()}
          className="rounded-lg px-3.5 py-1 text-xs font-medium disabled:opacity-40"
          style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
        >
          Confirm
        </button>
        <button onClick={() => void submit(true)} className="rounded-lg px-3 py-1 text-xs text-[var(--kx-text-muted)] hover:bg-white/5">
          Skip
        </button>
      </div>
    </div>
  );
};
