import { useEffect, useState } from "react";
import { Bot, CheckCircle2, ChevronDown, ChevronRight, Plus, RefreshCw, Trash2, Webhook, XCircle } from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import type { HookRule } from "@/types";

export function HooksSettingsPanel() {
  const hooks = useAppStore((s) => s.hooks);
  const refreshHooksAndSsh = useAppStore((s) => s.refreshHooksAndSsh);
  const pushToast = useAppStore((s) => s.pushToast);

  const [name, setName] = useState("");
  const [event, setEvent] = useState<HookRule["event"]>("PreToolUse");
  const [matcher, setMatcher] = useState("*");
  const [kind, setKind] = useState<"command" | "http">("command");
  const [cmdOrUrl, setCmdOrUrl] = useState("");

  useEffect(() => {
    void refreshHooksAndSsh();
  }, [refreshHooksAndSsh]);

  const handleAdd = async () => {
    if (!name.trim() || !cmdOrUrl.trim()) {
      pushToast("Hook incomplete", "Provide a hook name and command or URL.", "error");
      return;
    }
    try {
      await tauriBridge.hooks.upsert({
        id: "",
        name: name.trim(),
        event,
        matcher: matcher.trim() || "*",
        kind,
        commandOrUrl: cmdOrUrl.trim(),
        enabled: true,
        timeoutSeconds: 10,
      });
      setName("");
      setCmdOrUrl("");
      await refreshHooksAndSsh();
      pushToast("Lifecycle hook saved", event, "success");
    } catch (e) {
      pushToast("Hook save failed", String(e), "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-white/[0.08] bg-card p-4">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
          <Webhook className="h-4 w-4 text-primary" />
          <span>Lifecycle Hooks (Invoker KX3 Parity)</span>
        </div>
        <p className="mt-1 text-[12px] text-muted-foreground">
          Run shell commands or HTTP webhooks on <code className="font-mono">UserPromptSubmit</code>,{" "}
          <code className="font-mono">PreToolUse</code>, <code className="font-mono">PostToolUse</code>, or{" "}
          <code className="font-mono">Stop</code>. Exit code <code className="font-mono">2</code> blocks execution.
        </p>

        <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Hook name (e.g. Block destructive rm)"
            className="h-8 rounded-lg border border-white/[0.11] bg-[#140f18] px-2.5 text-[12px] text-foreground outline-none focus:border-primary"
          />
          <div className="flex gap-2">
            <select
              value={event}
              onChange={(e) => setEvent(e.target.value as HookRule["event"])}
              className="h-8 flex-1 rounded-lg border border-white/[0.11] bg-[#140f18] px-2 text-[12px] text-foreground outline-none"
            >
              <option value="UserPromptSubmit">UserPromptSubmit</option>
              <option value="PreToolUse">PreToolUse</option>
              <option value="PostToolUse">PostToolUse</option>
              <option value="Stop">Stop</option>
            </select>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as "command" | "http")}
              className="h-8 w-28 rounded-lg border border-white/[0.11] bg-[#140f18] px-2 text-[12px] text-foreground outline-none"
            >
              <option value="command">Shell</option>
              <option value="http">HTTP POST</option>
            </select>
          </div>
          <input
            value={matcher}
            onChange={(e) => setMatcher(e.target.value)}
            placeholder="Tool/event regex matcher (* for all)"
            className="h-8 rounded-lg border border-white/[0.11] bg-[#140f18] px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary"
          />
          <div className="flex gap-2">
            <input
              value={cmdOrUrl}
              onChange={(e) => setCmdOrUrl(e.target.value)}
              placeholder={kind === "http" ? "https://localhost:8787/hook" : "pwsh -c ..."}
              className="h-8 flex-1 rounded-lg border border-white/[0.11] bg-[#140f18] px-2.5 font-mono text-[12px] text-foreground outline-none focus:border-primary"
            />
            <button
              type="button"
              onClick={() => void handleAdd()}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-[12px] font-medium text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        {hooks.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-card px-4 py-6 text-center text-[12px] text-muted-foreground">
            No lifecycle hooks configured.
          </div>
        ) : (
          hooks.map((h) => (
            <div
              key={h.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-card px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-foreground">{h.name}</span>
                  <span className="rounded bg-primary/20 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                    {h.event}
                  </span>
                  <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                    /{h.matcher}/
                  </span>
                </div>
                <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                  [{h.kind}] {h.commandOrUrl}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await tauriBridge.hooks.upsert({ ...h, enabled: !h.enabled });
                    await refreshHooksAndSsh();
                  }}
                  className={`rounded-md border px-2 py-1 text-[11px] ${
                    h.enabled
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : "border-white/10 text-muted-foreground"
                  }`}
                >
                  {h.enabled ? "Enabled" : "Paused"}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await tauriBridge.hooks.delete(h.id);
                    await refreshHooksAndSsh();
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function SubagentsLineagePanel() {
  const subagentRuns = useAppStore((s) => s.subagentRuns);
  const refreshSubagents = useAppStore((s) => s.refreshSubagents);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    void refreshSubagents();
  }, [refreshSubagents]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2 text-[12px]">
        <span className="text-muted-foreground">
          Tracked Subagents ({subagentRuns.length})
        </span>
        <button
          type="button"
          onClick={() => void refreshSubagents()}
          className="rounded p-1 text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {subagentRuns.length === 0 ? (
          <div className="py-10 text-center text-[12px] text-muted-foreground">
            <Bot className="mx-auto mb-2 h-7 w-7 opacity-45" />
            <div>No subagent runs in this thread yet.</div>
            <div className="mt-1 text-[11px]">
              Switch Orchestrator mode to Parallel Swarm or let the agent call <code className="font-mono">spawn_subagent</code>.
            </div>
          </div>
        ) : (
          subagentRuns.map((run) => {
            const isOpen = expanded === run.id;
            return (
              <div key={run.id} className="overflow-hidden rounded-xl border border-white/[0.08] bg-card">
                <button
                  type="button"
                  onClick={() => setExpanded(isOpen ? null : run.id)}
                  className="flex w-full items-start gap-2 px-3 py-2.5 text-left hover:bg-white/[0.03]"
                >
                  {run.status === "done" ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : run.status === "error" ? (
                    <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                  ) : (
                    <Bot className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-pulse text-primary" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[12.5px] font-medium text-foreground">
                        {run.role}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                        {run.modelId}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {run.prompt}
                    </div>
                  </div>
                  {isOpen ? (
                    <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  )}
                </button>
                {isOpen && run.output && (
                  <pre className="max-h-56 overflow-auto border-t border-white/[0.06] bg-black/40 p-3 font-mono text-[11px] whitespace-pre-wrap text-foreground/85">
                    {run.output}
                  </pre>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
