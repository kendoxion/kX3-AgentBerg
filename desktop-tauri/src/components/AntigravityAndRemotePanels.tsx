import { useEffect, useMemo, useState } from "react";
import { marked } from "marked";
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  Copy,
  FileText,
  HelpCircle,
  Loader2,
  Play,
  QrCode,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  Smartphone,
  Square,
  Terminal,
  Trash2,
  XCircle,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import type { ArtifactDetail, AskUserPrompt } from "@/types";

function renderArtifactMarkdown(raw: string): string {
  // Render GitHub-style alerts [!NOTE], [!TIP], [!IMPORTANT], [!WARNING], [!CAUTION]
  const withAlerts = raw.replace(
    /^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*\n((?:>.*\n?)*)/gim,
    (_m, kind: string, body: string) => {
      const clean = body.replace(/^>\s?/gm, "").trim();
      const tone =
        kind.toUpperCase() === "WARNING" || kind.toUpperCase() === "CAUTION"
          ? "border-amber-500/40 bg-amber-500/10 text-amber-100"
          : kind.toUpperCase() === "IMPORTANT"
            ? "border-sky-500/40 bg-sky-500/10 text-sky-100"
            : "border-white/15 bg-white/[0.04] text-foreground/90";
      return `<div class="my-2 rounded-lg border px-3 py-2 text-[12px] ${tone}"><div class="mb-1 font-mono text-[10px] font-semibold uppercase tracking-wider opacity-85">${kind.toUpperCase()}</div>${clean}</div>\n`;
    },
  );
  return marked.parse(withAlerts, { async: false }) as string;
}

/**
 * RightWorkbench -> Artifacts Tab (Antigravity Artifacts viewer + Proceed confirmation)
 */
export function ArtifactsWorkbenchPanel() {
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const artifactsByThread = useAppStore((s) => s.artifactsByThread);
  const refreshAntigravityThread = useAppStore((s) => s.refreshAntigravityThread);
  const approveArtifact = useAppStore((s) => s.approveArtifact);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const pushToast = useAppStore((s) => s.pushToast);

  const artifacts = useMemo(
    () => (activeThreadId ? artifactsByThread[activeThreadId] ?? [] : []),
    [activeThreadId, artifactsByThread],
  );
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [detail, setDetail] = useState<ArtifactDetail | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (activeThreadId) {
      void refreshAntigravityThread(activeThreadId);
    }
  }, [activeThreadId, refreshAntigravityThread]);

  useEffect(() => {
    if (!selectedName && artifacts.length > 0) {
      setSelectedName(artifacts[0].name);
    }
  }, [artifacts, selectedName]);

  useEffect(() => {
    if (!activeThreadId || !selectedName) {
      setDetail(null);
      return;
    }
    setLoading(true);
    void tauriBridge.antigravity
      .readArtifact(activeThreadId, selectedName)
      .then(setDetail)
      .catch(() => setDetail(null))
      .finally(() => setLoading(false));
  }, [activeThreadId, selectedName, artifacts]);

  const handleProceed = async (name: string) => {
    if (!activeThreadId) return;
    await approveArtifact(activeThreadId, name);
    await sendMessage(`Proceed with approved plan artifact \`${name}\`.`);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
          <FileText className="h-3.5 w-3.5 text-primary" />
          <span>Artifacts ({artifacts.length})</span>
        </div>
        <button
          type="button"
          onClick={() => activeThreadId && void refreshAntigravityThread(activeThreadId)}
          className="rounded p-1 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
          title="Refresh artifacts"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>

      {artifacts.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-[12px] text-muted-foreground">
          <FileText className="mb-2 h-6 w-6 opacity-40" />
          <p>No artifacts in this thread yet.</p>
          <p className="mt-1 text-[11px] opacity-75">
            Run <code className="rounded bg-white/[0.06] px-1">/plan</code> or ask the agent to write an{" "}
            <code className="rounded bg-white/[0.06] px-1">implementation_plan.md</code> artifact.
          </p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex gap-1 overflow-x-auto border-b border-border/60 bg-black/20 px-2 py-1.5">
            {artifacts.map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => setSelectedName(art.name)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-[11.5px] transition-colors ${
                  selectedName === art.name
                    ? "border-primary/45 bg-primary/15 text-foreground font-medium"
                    : "border-white/[0.07] bg-white/[0.02] text-muted-foreground hover:text-foreground"
                }`}
              >
                <span className="font-mono">{art.name}</span>
                {art.requestFeedback && !art.approved && (
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
                )}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="flex flex-1 items-center justify-center text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          ) : detail ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-card/60 px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate font-mono text-[12px] font-semibold text-foreground">
                    {detail.summary.name}
                  </div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {detail.summary.summary} · {(detail.summary.sizeBytes / 1024).toFixed(1)} KB
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(detail.content);
                      pushToast("Copied", detail.summary.name, "success");
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 text-[11px] text-foreground hover:bg-white/[0.08]"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Copy</span>
                  </button>
                  {detail.summary.requestFeedback && !detail.summary.approved ? (
                    <button
                      type="button"
                      onClick={() => void handleProceed(detail.summary.name)}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-[11.5px] font-semibold text-white shadow hover:opacity-90"
                    >
                      <Play className="h-3 w-3" />
                      <span>Proceed</span>
                    </button>
                  ) : detail.summary.approved ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" />
                      Approved
                    </span>
                  ) : null}
                </div>
              </div>

              <div
                className="kx3-prose min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[12.5px]"
                dangerouslySetInnerHTML={{ __html: renderArtifactMarkdown(detail.content) }}
              />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

/**
 * RightWorkbench -> Background Tasks & Schedules Tab (Antigravity `manage_task` + `schedule`)
 */
export function BackgroundTasksPanel({ rootPath }: { rootPath: string | null }) {
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const backgroundTasks = useAppStore((s) => s.backgroundTasks);
  const refreshBackgroundTasks = useAppStore((s) => s.refreshBackgroundTasks);
  const pushToast = useAppStore((s) => s.pushToast);

  const [cmdText, setCmdText] = useState("");
  const [labelText, setLabelText] = useState("");
  const [stdinMap, setStdinMap] = useState<Record<string, string>>({});

  useEffect(() => {
    void refreshBackgroundTasks();
  }, [refreshBackgroundTasks]);

  const handleSpawn = async () => {
    if (!cmdText.trim()) return;
    try {
      await tauriBridge.antigravity.spawnTask({
        threadId: activeThreadId,
        label: labelText.trim() || cmdText.trim().slice(0, 32),
        command: cmdText.trim(),
        cwd: rootPath || ".",
      });
      setCmdText("");
      setLabelText("");
      await refreshBackgroundTasks();
      pushToast("Background task started", "Reactive notifications active", "success");
    } catch (e) {
      pushToast("Task failed", String(e), "error");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
          <Activity className="h-3.5 w-3.5 text-primary" />
          <span>Background Tasks ({backgroundTasks.length})</span>
        </div>
        <button
          type="button"
          onClick={() => void refreshBackgroundTasks()}
          className="rounded p-1 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-1.5 border-b border-border/60 bg-black/20 p-2.5">
        <div className="flex gap-1.5">
          <input
            value={labelText}
            onChange={(e) => setLabelText(e.target.value)}
            placeholder="Label (optional)"
            className="h-7 w-32 rounded-md border border-white/[0.1] bg-[#0b0e16] px-2 text-[11.5px] text-foreground outline-none focus:border-primary"
          />
          <input
            value={cmdText}
            onChange={(e) => setCmdText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void handleSpawn()}
            placeholder="Run background command (e.g. cargo test, npm run dev)…"
            className="h-7 flex-1 rounded-md border border-white/[0.1] bg-[#0b0e16] px-2 font-mono text-[11.5px] text-foreground outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={() => void handleSpawn()}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-[11.5px] font-medium text-white hover:opacity-90"
          >
            <Play className="h-3 w-3" />
            <span>Run</span>
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
        {backgroundTasks.length === 0 ? (
          <div className="py-10 text-center text-[12px] text-muted-foreground">
            No background tasks running. Agents can launch tasks via <code>bg_run</code> and manage them with{" "}
            <code>manage_task</code>.
          </div>
        ) : (
          backgroundTasks.map((t) => (
            <div key={t.id} className="rounded-xl border border-white/[0.08] bg-card/80 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      t.status === "running"
                        ? "bg-sky-400 animate-pulse"
                        : t.status === "finished"
                          ? "bg-emerald-400"
                          : "bg-red-400"
                    }`}
                  />
                  <span className="truncate text-[12px] font-medium text-foreground">{t.label}</span>
                  <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    {t.status}
                    {t.exitCode !== null ? ` (${t.exitCode})` : ""}
                  </span>
                </div>
                {t.status === "running" && (
                  <button
                    type="button"
                    onClick={() =>
                      void tauriBridge.antigravity
                        .killTask(t.id)
                        .then(() => refreshBackgroundTasks())
                    }
                    className="inline-flex h-6 items-center gap-1 rounded border border-red-500/35 bg-red-500/15 px-2 text-[10.5px] text-red-300 hover:bg-red-500/25"
                  >
                    <Square className="h-2.5 w-2.5" />
                    <span>Kill</span>
                  </button>
                )}
              </div>
              <div className="mt-1 truncate font-mono text-[10.5px] text-muted-foreground">
                $ {t.command}
              </div>
              {t.recentOutput && (
                <pre className="mt-2 max-h-36 overflow-auto rounded-lg bg-black/50 p-2 font-mono text-[10.5px] text-foreground/85 whitespace-pre-wrap">
                  {t.recentOutput.slice(-2400)}
                </pre>
              )}
              {t.status === "running" && (
                <div className="mt-2 flex gap-1.5">
                  <input
                    value={stdinMap[t.id] ?? ""}
                    onChange={(e) => setStdinMap((m) => ({ ...m, [t.id]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && stdinMap[t.id]) {
                        void tauriBridge.antigravity.sendTaskInput(t.id, stdinMap[t.id]);
                        setStdinMap((m) => ({ ...m, [t.id]: "" }));
                      }
                    }}
                    placeholder="Send stdin…"
                    className="h-6 flex-1 rounded border border-white/[0.1] bg-black/40 px-2 font-mono text-[11px] text-foreground outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!stdinMap[t.id]) return;
                      void tauriBridge.antigravity.sendTaskInput(t.id, stdinMap[t.id]);
                      setStdinMap((m) => ({ ...m, [t.id]: "" }));
                    }}
                    className="rounded border border-white/[0.1] bg-white/[0.05] px-2 text-[10.5px] text-foreground hover:bg-white/[0.1]"
                  >
                    Send
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * Floating Antigravity Live Steps Checklist + Live Focus + Interactive `ask_user` + Pending `Proceed` Artifact Bar
 * Rendered cleanly right above the Composer in ThreadView.tsx.
 */
export function LiveStepsAndAskUserBar({ threadId }: { threadId: string }) {
  const stepsByThread = useAppStore((s) => s.stepsByThread);
  const focusByThread = useAppStore((s) => s.focusByThread);
  const artifactsByThread = useAppStore((s) => s.artifactsByThread);
  const pendingQuestions = useAppStore((s) => s.pendingQuestions);
  const answerAskUser = useAppStore((s) => s.answerAskUser);
  const approveArtifact = useAppStore((s) => s.approveArtifact);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const setRightPanel = useAppStore((s) => s.setRightPanel);

  const [stepsCollapsed, setStepsCollapsed] = useState(false);
  const [selectedOpts, setSelectedOpts] = useState<Record<string, Record<number, string[]>>>({});
  const [customNotes, setCustomNotes] = useState<Record<string, string>>({});

  const steps = stepsByThread[threadId] ?? [];
  const focus = focusByThread[threadId] ?? null;
  const threadQuestions = pendingQuestions.filter((q) => q.threadId === threadId);
  const pendingArtifacts = (artifactsByThread[threadId] ?? []).filter(
    (a) => a.requestFeedback && !a.approved,
  );

  if (steps.length === 0 && !focus && threadQuestions.length === 0 && pendingArtifacts.length === 0) {
    return null;
  }

  const toggleOption = (reqId: string, qIdx: number, opt: string, multi: boolean) => {
    setSelectedOpts((prev) => {
      const forReq = { ...(prev[reqId] ?? {}) };
      const cur = forReq[qIdx] ?? [];
      if (multi) {
        forReq[qIdx] = cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt];
      } else {
        forReq[qIdx] = [opt];
      }
      return { ...prev, [reqId]: forReq };
    });
  };

  const submitQuestion = async (prompt: AskUserPrompt) => {
    const reqSel = selectedOpts[prompt.requestId] ?? {};
    const answers = prompt.questions.map((q, i) => {
      const picked = reqSel[i] ?? [];
      return picked.length > 0 ? picked : [q.options[0] ?? "Proceed"];
    });
    await answerAskUser(prompt.requestId, {
      answers,
      customNote: customNotes[prompt.requestId]?.trim() || null,
    });
  };

  const doneCount = steps.filter((s) => s.status === "done").length;

  return (
    <div className="mb-2 space-y-2">
      {/* Pending Plan Artifact Proceed Banner */}
      {pendingArtifacts.map((art) => (
        <div
          key={art.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/35 bg-primary/10 px-3.5 py-2.5 text-[12px]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="h-4 w-4 shrink-0 text-primary" />
            <div className="min-w-0">
              <div className="font-medium text-foreground">
                Plan ready: <span className="font-mono">{art.name}</span>
              </div>
              <div className="truncate text-[11px] text-muted-foreground">{art.summary}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRightPanel("artifacts")}
              className="rounded-lg border border-white/[0.12] bg-white/[0.05] px-2.5 py-1 text-[11.5px] text-foreground hover:bg-white/[0.1]"
            >
              Inspect
            </button>
            <button
              type="button"
              onClick={async () => {
                await approveArtifact(threadId, art.name);
                await sendMessage(`Proceed with approved plan artifact \`${art.name}\`.`);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1 text-[11.5px] font-semibold text-white hover:opacity-90"
            >
              <Play className="h-3 w-3" />
              <span>Proceed</span>
            </button>
          </div>
        </div>
      ))}

      {/* Interactive Ask User Questions Banner */}
      {threadQuestions.map((prompt) => (
        <div
          key={prompt.requestId}
          className="space-y-2.5 rounded-xl border border-sky-400/35 bg-[#081629]/95 p-3.5 shadow-xl"
        >
          <div className="flex items-center gap-2 text-[12px] font-semibold text-sky-300">
            <HelpCircle className="h-4 w-4" />
            <span>Agent needs your input</span>
          </div>
          {prompt.questions.map((q, qi) => {
            const picked = selectedOpts[prompt.requestId]?.[qi] ?? [];
            return (
              <div key={qi} className="space-y-1.5">
                <div className="text-[12.5px] font-medium text-foreground">{q.question}</div>
                <div className="flex flex-wrap gap-1.5">
                  {q.options.map((opt) => {
                    const active = picked.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => toggleOption(prompt.requestId, qi, opt, Boolean(q.isMultiSelect))}
                        className={`rounded-lg border px-2.5 py-1 text-[11.5px] transition-colors ${
                          active
                            ? "border-primary bg-primary/25 font-medium text-white"
                            : "border-white/[0.12] bg-white/[0.04] text-foreground/85 hover:bg-white/[0.08]"
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <div className="flex items-center gap-2 pt-1">
            <input
              value={customNotes[prompt.requestId] ?? ""}
              onChange={(e) =>
                setCustomNotes((prev) => ({ ...prev, [prompt.requestId]: e.target.value }))
              }
              placeholder="Other / custom note (optional)…"
              className="h-8 flex-1 rounded-lg border border-white/[0.12] bg-black/40 px-2.5 text-[12px] text-foreground outline-none focus:border-primary"
            />
            <button
              type="button"
              onClick={() => void submitQuestion(prompt)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-semibold text-white hover:opacity-90"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Submit</span>
            </button>
          </div>
        </div>
      ))}

      {/* Live Steps & Focus Checklist */}
      {(steps.length > 0 || focus) && (
        <div className="rounded-xl border border-white/[0.09] bg-card/85 px-3 py-2 text-[12px]">
          <button
            type="button"
            onClick={() => setStepsCollapsed((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <div className="flex min-w-0 items-center gap-2">
              {stepsCollapsed ? (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className="h-2 w-2 shrink-0 rounded-full bg-primary animate-pulse" />
              <span className="truncate font-medium text-foreground">
                {focus || "Active Execution Steps"}
              </span>
            </div>
            {steps.length > 0 && (
              <span className="shrink-0 rounded-full bg-white/[0.07] px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                {doneCount}/{steps.length}
              </span>
            )}
          </button>

          {!stepsCollapsed && steps.length > 0 && (
            <div className="mt-2 space-y-1 border-t border-white/[0.06] pt-2">
              {steps.map((st, idx) => (
                <div key={`${st.title}-${idx}`} className="flex items-center gap-2 text-[11.5px]">
                  {st.status === "done" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : st.status === "in_progress" ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                  ) : st.status === "failed" ? (
                    <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50" />
                  )}
                  <span
                    className={
                      st.status === "done"
                        ? "text-muted-foreground line-through"
                        : st.status === "in_progress"
                          ? "font-medium text-foreground"
                          : "text-foreground/80"
                    }
                  >
                    {st.title}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Settings -> Devices & Mobile Remote Panel (Rust Axum + WebSocket Server + QR/PIN Pairing + Revoke)
 */
export function MobileRemoteSettingsPanel() {
  const settings = useAppStore((s) => s.settings);
  const saveSettings = useAppStore((s) => s.saveSettings);
  const remoteStatus = useAppStore((s) => s.remoteStatus);
  const refreshRemoteStatus = useAppStore((s) => s.refreshRemoteStatus);
  const startRemote = useAppStore((s) => s.startRemote);
  const stopRemote = useAppStore((s) => s.stopRemote);
  const rotateRemotePin = useAppStore((s) => s.rotateRemotePin);
  const revokeRemoteDevice = useAppStore((s) => s.revokeRemoteDevice);
  const pushToast = useAppStore((s) => s.pushToast);

  const [bindMode, setBindMode] = useState<"off" | "localhost" | "lan">(
    (settings?.devices.remoteBindMode as "off" | "localhost" | "lan") ?? "lan",
  );
  const [port, setPort] = useState<number>(settings?.devices.remotePort ?? 47831);
  const [relayUrl, setRelayUrl] = useState<string>(settings?.devices.remoteRelayUrl ?? "");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    void refreshRemoteStatus();
  }, [refreshRemoteStatus]);

  useEffect(() => {
    if (remoteStatus) {
      setPort(remoteStatus.port);
      if (remoteStatus.bindMode === "lan" || remoteStatus.bindMode === "localhost") {
        setBindMode(remoteStatus.bindMode);
      }
    }
  }, [remoteStatus]);

  const copyText = (key: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
    pushToast("Copied", key, "success");
  };

  const lanIp = remoteStatus?.lanAddresses?.[0] ?? "127.0.0.1";
  const webRemoteUrl = `http://${lanIp}:${port}/remote`;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/[0.08] bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-primary/35 bg-primary/15 text-primary">
              <Smartphone className="h-4.5 w-4.5" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
                <span>Rust Mobile Remote Server</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                    remoteStatus?.running
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-white/[0.08] text-muted-foreground"
                  }`}
                >
                  <Radio className="h-3 w-3" />
                  {remoteStatus?.running
                    ? `LIVE :${remoteStatus.port} (${remoteStatus.connectedClients} connected)`
                    : "Stopped"}
                </span>
              </div>
              <div className="text-[12px] text-muted-foreground">
                Built-in Axum REST + WebSocket daemon powered by shared crate{" "}
                <code className="rounded bg-white/[0.06] px-1">kx3-remote-protocol</code>.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {remoteStatus?.running ? (
              <button
                type="button"
                onClick={() => void stopRemote()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-500/35 bg-red-500/15 px-3 text-[12px] font-medium text-red-200 hover:bg-red-500/25"
              >
                <Square className="h-3 w-3" />
                <span>Stop Server</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startRemote(bindMode === "off" ? "lan" : bindMode, port)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-semibold text-white hover:opacity-90"
              >
                <Play className="h-3 w-3" />
                <span>Start Remote Server</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-white/[0.07] pt-3.5 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
              Bind Interface
            </label>
            <select
              value={bindMode}
              onChange={(e) => {
                const next = e.target.value as "off" | "localhost" | "lan";
                setBindMode(next);
                if (remoteStatus?.running && next !== "off") {
                  void startRemote(next, port);
                }
              }}
              className="h-8 w-full rounded-lg border border-white/[0.11] bg-[#0b1220] px-2.5 text-[12px] text-foreground outline-none"
            >
              <option value="lan">Local LAN (0.0.0.0 — Phone Wi-Fi)</option>
              <option value="localhost">Localhost only (127.0.0.1)</option>
              <option value="off">Disabled</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
              TCP Port
            </label>
            <input
              type="number"
              value={port}
              onChange={(e) => setPort(Number(e.target.value) || 47831)}
              className="h-8 w-full rounded-lg border border-white/[0.11] bg-[#0b1220] px-2.5 font-mono text-[12px] text-foreground outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
              Cloudflare Relay / Tunnel URL (optional)
            </label>
            <div className="flex gap-1.5">
              <input
                value={relayUrl}
                onChange={(e) => setRelayUrl(e.target.value)}
                placeholder="https://kx3-relay.workers.dev"
                className="h-8 flex-1 rounded-lg border border-white/[0.11] bg-[#0b1220] px-2.5 font-mono text-[11.5px] text-foreground outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (!settings) return;
                  const next = structuredClone(settings);
                  next.devices.remoteRelayUrl = relayUrl.trim();
                  next.devices.remoteBindMode = bindMode;
                  next.devices.remotePort = port;
                  void saveSettings(next);
                  pushToast("Saved", "Remote network config updated", "success");
                }}
                className="h-8 rounded-lg border border-white/[0.12] bg-white/[0.06] px-2.5 text-[11.5px] text-foreground hover:bg-white/[0.12]"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Live QR Code & 6-Digit PIN Pairing Card */}
      {remoteStatus && (
        <div className="grid grid-cols-1 gap-4 rounded-xl border border-white/[0.08] bg-card p-4 md:grid-cols-[204px_1fr]">
          <div className="flex flex-col items-center justify-center rounded-xl border border-primary/25 bg-[#06101f] p-3">
            {remoteStatus.qrSvg ? (
              <div
                className="h-[176px] w-[176px] [&>svg]:h-full [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: remoteStatus.qrSvg }}
              />
            ) : (
              <QrCode className="h-24 w-24 text-primary/60" />
            )}
            <div className="mt-2 font-mono text-[10.5px] text-sky-300/80">
              Scan with KX3 Rust Mobile
            </div>
          </div>

          <div className="flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-muted-foreground">
                  One-time Pairing PIN
                </span>
                <button
                  type="button"
                  onClick={() => void rotateRemotePin()}
                  className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-[11px] text-foreground hover:bg-white/[0.1]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Rotate PIN</span>
                </button>
              </div>
              <div className="mt-1 flex items-center gap-3">
                <span className="font-mono text-[28px] font-bold tracking-[0.22em] text-sky-300">
                  {remoteStatus.pairingPin}
                </span>
                <button
                  type="button"
                  onClick={() => copyText("PIN", remoteStatus.pairingPin)}
                  className="rounded-lg border border-white/[0.1] bg-white/[0.04] p-1.5 text-muted-foreground hover:text-foreground"
                >
                  {copiedKey === "PIN" ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5 text-[11.5px]">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-1.5">
                <span className="truncate font-mono text-sky-200">{remoteStatus.pairingUri}</span>
                <button
                  type="button"
                  onClick={() => copyText("Pairing URI", remoteStatus.pairingUri)}
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-1.5">
                <span className="truncate font-mono text-muted-foreground">
                  Web Preview: <strong className="text-foreground">{webRemoteUrl}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => copyText("Mobile URL", webRemoteUrl)}
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              <Terminal className="h-3.5 w-3.5 text-primary" />
              <span>
                Rust SDK crate: <code className="text-foreground">crates/kx3-remote-client</code> ·
                Fingerprint <code className="text-foreground">{remoteStatus.hostFingerprint}</code>
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Paired Mobile Devices List with Instant Revoke */}
      <div className="rounded-xl border border-white/[0.08] bg-card">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-2.5">
          <span className="text-[13px] font-semibold text-foreground">
            Paired Mobile Devices ({remoteStatus?.pairedDevices.length ?? 0})
          </span>
          <span className="text-[11px] text-muted-foreground">
            Only SHA-256 token hashes are stored in SQLite
          </span>
        </div>
        {!remoteStatus || remoteStatus.pairedDevices.length === 0 ? (
          <div className="px-4 py-5 text-[12px] text-muted-foreground">
            No mobile devices paired yet. Scan the QR code above or run{" "}
            <code className="rounded bg-white/[0.06] px-1">kx3-remote-cli pair &lt;uri&gt;</code>.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {remoteStatus.pairedDevices.map((dev) => (
              <div key={dev.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[12.5px] font-medium text-foreground">
                    <span>{dev.name}</span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {dev.platform}
                    </span>
                    {dev.revoked && (
                      <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] text-red-300">
                        Revoked
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    <span>Last seen {new Date(dev.lastSeenAt).toLocaleString()}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {!dev.revoked && (
                    <button
                      type="button"
                      onClick={() => void revokeRemoteDevice(dev.id)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/15 px-2.5 text-[11px] text-amber-200 hover:bg-amber-500/25"
                    >
                      <ShieldAlert className="h-3 w-3" />
                      <span>Revoke</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void tauriBridge.remote
                        .deleteDevice(dev.id)
                        .then(() => refreshRemoteStatus())
                    }
                    className="rounded-lg border border-white/[0.1] p-1.5 text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                    title="Delete record"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
