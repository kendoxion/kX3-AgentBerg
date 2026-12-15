import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  ExternalLink,
  FileDiff,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Layers,
  Play,
  Square,
  X,
} from "lucide-react";
import type { GitWorktreeDiffStats, SubagentRun } from "@shared/types/harness";
import { inferVendorKey } from "@shared/domain/taskModelRouter";
import { useWorkstationStore } from "@/store/useWorkstationStore";

function formatElapsed(startedAt: number, finishedAt: number | null, now: number): string {
  const secs = Math.max(0, Math.floor(((finishedAt ?? now) - startedAt) / 1000));
  if (secs < 60) return `${secs}s`;
  return `${Math.floor(secs / 60)}m ${secs % 60}s`;
}

export const LineageOverviewTab: React.FC = () => {
  const folders = useWorkstationStore((s) => s.folders);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const activeChatId = useWorkstationStore((s) => s.activeChatId);
  const subagents = useWorkstationStore((s) => s.subagents);
  const setWorkbenchTab = useWorkstationStore((s) => s.setWorkbenchTab);
  const showToast = useWorkstationStore((s) => s.showToast);
  const refreshFoldersAndChats = useWorkstationStore((s) => s.refreshFoldersAndChats);
  const locale = useWorkstationStore((s) => s.settings?.ui.locale ?? "ru");

  const activeFolder = folders.find((f) => f.id === activeFolderId) ?? null;
  const activePath = activeFolder?.worktreePath || activeFolder?.workspacePath || "";

  const [diffStats, setDiffStats] = useState<GitWorktreeDiffStats | null>(null);
  const [now, setNow] = useState(Date.now());
  const [commitOpen, setCommitOpen] = useState(false);
  const [commitMsg, setCommitMsg] = useState("");
  const [worktreeOpen, setWorktreeOpen] = useState(false);
  const [newBranch, setNewBranch] = useState("");
  const [selectedRun, setSelectedRun] = useState<SubagentRun | null>(null);
  const [followUpText, setFollowUpText] = useState("");
  const [persistedRuns, setPersistedRuns] = useState<SubagentRun[]>([]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!activePath) {
      setDiffStats(null);
      return;
    }
    void window.kx3.workspace.gitDiffStats(activePath).then(setDiffStats).catch(() => setDiffStats(null));
  }, [activePath, subagents.length]);

  useEffect(() => {
    void window.kx3.chats.listSubagents(activeChatId).then(setPersistedRuns).catch(() => undefined);
  }, [activeChatId, subagents.length]);

  const mergedRuns = useMemo(() => {
    const map = new Map<string, SubagentRun>();
    for (const r of persistedRuns) map.set(r.id, r);
    for (const r of subagents) {
      if (!activeChatId || r.parentChatId === activeChatId) map.set(r.id, r);
    }
    return Array.from(map.values()).sort((a, b) => b.startedAt - a.startedAt);
  }, [persistedRuns, subagents, activeChatId]);

  const runningCount = mergedRuns.filter((r) => r.status === "running").length;

  const handleCommit = async () => {
    if (!activePath || !commitMsg.trim()) return;
    const res = await window.kx3.workspace.gitCommit(activePath, commitMsg.trim(), true);
    if (res.ok) {
      showToast(`Committed ${res.hash ?? ""}`);
      setCommitMsg("");
      setCommitOpen(false);
      setDiffStats(await window.kx3.workspace.gitDiffStats(activePath));
    } else {
      showToast(res.error ?? "Commit failed");
    }
  };

  const handleSetupWorktree = async () => {
    if (!activeFolder?.workspacePath || !newBranch.trim()) return;
    const res = await window.kx3.workspace.gitCreateWorktree(activeFolder.workspacePath, newBranch.trim());
    if (res.ok && res.path) {
      showToast(`Worktree ready: ${res.branch ?? newBranch}`);
      setNewBranch("");
      setWorktreeOpen(false);
      await refreshFoldersAndChats();
    } else {
      showToast(res.error ?? "Worktree creation failed");
    }
  };

  const handleFollowUp = async () => {
    if (!selectedRun || !followUpText.trim()) return;
    const instr = followUpText.trim();
    setFollowUpText("");
    showToast(`Sending follow-up to ${selectedRun.agentName}…`);
    const next = await window.kx3.chats.sendSubagentFollowUp(selectedRun.id, instr);
    if (next) setSelectedRun(next);
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3 text-xs">
      {/* Workspace Card (T3 Code Right Rail Pattern) */}
      <div className="rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface)] p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-2 font-semibold text-[var(--kx-text)]">
            <FolderGit2 size={14} className="text-[var(--kx-primary)]" />
            <span className="truncate">{activeFolder?.name ?? (locale === "en" ? "No Workspace" : "Нет проекта")}</span>
          </span>
          {activePath && (
            <button
              onClick={() => void window.kx3.window.openFolderPath(activePath)}
              className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/[0.06] hover:text-[var(--kx-text)]"
              title="Open in Explorer"
            >
              <ExternalLink size={12} />
            </button>
          )}
        </div>
        {activePath && (
          <div className="mb-2.5 truncate font-mono text-[10.5px] text-[var(--kx-text-muted)]" title={activePath}>
            {activePath}
          </div>
        )}
        <div className="space-y-1">
          <button
            onClick={() => setWorkbenchTab("editor_diff")}
            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11.5px] text-[var(--kx-text-muted)] transition hover:bg-white/[0.05] hover:text-[var(--kx-text)]"
          >
            <span className="flex items-center gap-2">
              <FileDiff size={13} />
              <span>{locale === "en" ? "Open in Editor" : "Открыть в редакторе"}</span>
            </span>
          </button>
          <button
            onClick={() => setWorktreeOpen((v) => !v)}
            disabled={!activeFolder?.workspacePath}
            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11.5px] text-[var(--kx-text-muted)] transition hover:bg-white/[0.05] hover:text-[var(--kx-text)] disabled:opacity-40"
          >
            <span className="flex items-center gap-2">
              <GitMerge size={13} />
              <span>{locale === "en" ? "Setup Worktree" : "Создать Worktree"}</span>
            </span>
          </button>
        </div>

        {worktreeOpen && (
          <div className="mt-2 flex gap-1.5 border-t border-[var(--kx-hairline)] pt-2">
            <input
              value={newBranch}
              onChange={(e) => setNewBranch(e.target.value)}
              placeholder="feat/my-branch"
              className="min-w-0 flex-1 rounded-md border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[11px] outline-none"
            />
            <button
              onClick={() => void handleSetupWorktree()}
              className="rounded-md px-2.5 py-1 text-[11px] font-semibold"
              style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
            >
              Create
            </button>
          </div>
        )}
      </div>

      {/* Git Card (Branch, Commit, Changes +A -D) */}
      <div className="rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface)] p-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between rounded-lg px-2 py-1.5 text-[11.5px]">
            <span className="flex items-center gap-2 text-[var(--kx-text)]">
              <GitBranch size={13} className="text-[var(--kx-secondary)]" />
              <span className="font-mono">{diffStats?.branch ?? activeFolder?.gitBranch ?? "no-git"}</span>
            </span>
            {diffStats?.dirty && (
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="Uncommitted changes" />
            )}
          </div>
          <button
            onClick={() => setCommitOpen((v) => !v)}
            disabled={!activePath}
            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11.5px] text-[var(--kx-text-muted)] transition hover:bg-white/[0.05] hover:text-[var(--kx-text)] disabled:opacity-40"
          >
            <span className="flex items-center gap-2">
              <GitCommitHorizontal size={13} />
              <span>Commit</span>
            </span>
          </button>
          <button
            onClick={() => setWorkbenchTab("editor_diff")}
            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11.5px] text-[var(--kx-text-muted)] transition hover:bg-white/[0.05] hover:text-[var(--kx-text)]"
          >
            <span className="flex items-center gap-2">
              <FileDiff size={13} />
              <span>{locale === "en" ? "Changes" : "Изменения"}</span>
            </span>
            <span className="font-mono text-[11px]">
              <span className="text-emerald-400">+{diffStats?.added ?? 0}</span>{" "}
              <span className="text-red-400">-{diffStats?.removed ?? 0}</span>
            </span>
          </button>
        </div>

        {commitOpen && (
          <div className="mt-2 flex gap-1.5 border-t border-[var(--kx-hairline)] pt-2">
            <input
              value={commitMsg}
              onChange={(e) => setCommitMsg(e.target.value)}
              placeholder="feat: commit message…"
              className="min-w-0 flex-1 rounded-md border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 text-[11px] outline-none"
            />
            <button
              onClick={() => void handleCommit()}
              className="flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold"
              style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
            >
              <Check size={11} />
            </button>
          </div>
        )}
      </div>

      {/* Lineage · Parallel Subagents Card (T3 Code Signature) */}
      <div className="flex flex-1 flex-col rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface)] p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--kx-text)]">
            <Layers size={13} className="text-[var(--kx-primary)]" />
            <span>
              Lineage · {runningCount > 0 ? `${runningCount} running` : `${mergedRuns.length} total`}
            </span>
          </span>
        </div>

        {mergedRuns.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center py-6 text-center text-[11px] text-[var(--kx-text-muted)]">
            <p>{locale === "en" ? "No subagents spawned yet." : "Субагенты ещё не запускались."}</p>
            <p className="mt-1 opacity-70">
              {locale === "en"
                ? "Use Ultra Codex mode to run parallel worktree subagents."
                : "В режиме Ultra Codex агент запускает параллельных субагентов."}
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {mergedRuns.map((run) => {
              const vk = inferVendorKey(run.modelId ?? "", run.agentName);
              const isRunning = run.status === "running";
              return (
                <div
                  key={run.id}
                  onClick={() => setSelectedRun(run)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition ${
                    selectedRun?.id === run.id
                      ? "bg-[var(--kx-surface-high)] text-[var(--kx-text)]"
                      : "hover:bg-white/[0.045]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <img
                      src={`./assets/vendors/ic_vendor_${vk}.svg`}
                      alt=""
                      className={`h-3.5 w-3.5 shrink-0 object-contain ${isRunning ? "animate-pulse" : ""}`}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-[11.5px] font-medium text-[var(--kx-text)]">
                        {run.task.slice(0, 48)}
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-[9.5px] text-[var(--kx-text-muted)]">
                        <span>{run.role ?? "coder"}</span>
                        {run.worktreePath && (
                          <span>
                            <span className="text-emerald-400">+{run.addedLines ?? 0}</span>/
                            <span className="text-red-400">-{run.removedLines ?? 0}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                      {formatElapsed(run.startedAt, run.finishedAt, now)}
                    </span>
                    {isRunning && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          void window.kx3.chats.stopSubagent(run.id);
                        }}
                        className="rounded p-0.5 text-red-400 hover:bg-red-500/20"
                        title="Stop subagent"
                      >
                        <Square size={10} className="fill-current" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Subagent Transcript & Follow-Up Inspector Drawer */}
      {selectedRun && (
        <div className="rounded-xl border border-[var(--kx-primary)]/35 bg-[var(--kx-surface-high)] p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="truncate font-semibold text-[var(--kx-primary)]">
              {selectedRun.agentName} ({selectedRun.role ?? "coder"}) · {selectedRun.status}
            </span>
            <button onClick={() => setSelectedRun(null)} className="rounded p-0.5 text-[var(--kx-text-muted)] hover:text-white">
              <X size={12} />
            </button>
          </div>
          <div className="max-h-36 overflow-y-auto rounded-lg bg-black/40 p-2 font-mono text-[10.5px] text-[var(--kx-text)] whitespace-pre-wrap">
            {selectedRun.summary || "(running…)"}
          </div>
          <div className="mt-2 flex gap-1.5">
            <input
              value={followUpText}
              onChange={(e) => setFollowUpText(e.target.value)}
              placeholder="Send follow-up to this subagent…"
              className="min-w-0 flex-1 rounded-md border border-[var(--kx-hairline)] bg-black/45 px-2 py-1 text-[11px] outline-none"
            />
            <button
              onClick={() => void handleFollowUp()}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold"
              style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
            >
              <Play size={10} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
