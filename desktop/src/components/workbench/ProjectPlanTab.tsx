import React, { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, File, Folder, GitBranch, Plus, RefreshCw, Trash2, Users } from "lucide-react";
import type { FileTreeNode, GitWorktreeInfo } from "@shared/types/harness";
import { useWorkstationStore } from "@/store/useWorkstationStore";

const TreeNodeRow: React.FC<{ node: FileTreeNode; depth: number; onOpen: (p: string) => void }> = ({ node, depth, onOpen }) => {
  const [expanded, setExpanded] = useState(depth < 1);
  if (node.isDir) {
    return (
      <div>
        <button
          onClick={() => setExpanded(!expanded)}
          className="flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-[12px] text-[var(--kx-text-muted)] hover:bg-white/[0.05] hover:text-[var(--kx-text)]"
          style={{ paddingLeft: depth * 12 + 6 }}
        >
          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <Folder size={12} className="text-[var(--kx-primary)]/80" />
          <span className="truncate">{node.name}</span>
        </button>
        {expanded && node.children?.map((ch) => <TreeNodeRow key={ch.path} node={ch} depth={depth + 1} onOpen={onOpen} />)}
      </div>
    );
  }
  return (
    <button
      onClick={() => onOpen(node.path)}
      className="flex w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-left font-mono text-[11.5px] text-[var(--kx-text-muted)] hover:bg-white/[0.05] hover:text-[var(--kx-text)]"
      style={{ paddingLeft: depth * 12 + 20 }}
    >
      <File size={11} className="shrink-0 opacity-60" />
      <span className="truncate">{node.name}</span>
    </button>
  );
};

export const ProjectPlanTab: React.FC = () => {
  const folders = useWorkstationStore((s) => s.folders);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const openFileInWorkbench = useWorkstationStore((s) => s.openFileInWorkbench);
  const openProjectDirectory = useWorkstationStore((s) => s.openProjectDirectory);
  const subagents = useWorkstationStore((s) => s.subagents);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [tree, setTree] = useState<FileTreeNode[]>([]);
  const [progressMd, setProgressMd] = useState<string | null>(null);
  const [gitBranch, setGitBranch] = useState<string | null>(null);
  const [worktrees, setWorktrees] = useState<GitWorktreeInfo[]>([]);
  const [newBranch, setNewBranch] = useState("");

  const activeFolder = folders.find((f) => f.id === activeFolderId);
  const wsPath = activeFolder?.worktreePath || activeFolder?.workspacePath || null;

  const reload = async () => {
    if (!wsPath) return;
    const [nodes, prog, git] = await Promise.all([
      window.kx3.workspace.listTree(wsPath, 3),
      window.kx3.workspace.getProgressMd(wsPath),
      window.kx3.workspace.gitStatus(wsPath),
    ]);
    setTree(nodes);
    setProgressMd(prog);
    setGitBranch(git.branch);
    setWorktrees(git.worktrees);
  };

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsPath]);

  const handleCreateWorktree = async () => {
    if (!wsPath || !newBranch.trim()) return;
    const res = await window.kx3.workspace.gitCreateWorktree(wsPath, newBranch.trim());
    if (res.ok) {
      setNewBranch("");
      showToast(`Worktree created: ${res.path}`);
      await reload();
    } else {
      showToast(res.error ?? "Failed to create worktree");
    }
  };

  if (!wsPath) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-[var(--kx-text-muted)]">
        <Folder size={28} className="mb-2 opacity-40" />
        <p className="font-medium text-[var(--kx-text)]">No Project Directory Bound</p>
        <button
          onClick={() => void openProjectDirectory()}
          className="mt-3 rounded-lg px-3.5 py-1.5 text-xs font-medium"
          style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
        >
          Open OS Project Folder
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto p-3 text-xs">
      <div className="mb-2 flex items-center justify-between">
        <div className="min-w-0">
          <div className="truncate font-semibold text-[var(--kx-text)]">{activeFolder?.name}</div>
          <div className="truncate font-mono text-[10.5px] text-[var(--kx-text-muted)]">{wsPath}</div>
        </div>
        <button onClick={() => void reload()} className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10" title="Refresh">
          <RefreshCw size={13} />
        </button>
      </div>

      {/* PROGRESS.md live checklist */}
      {progressMd && (
        <div className="mb-3 rounded-lg border border-[var(--kx-primary)]/30 bg-[var(--kx-primary)]/[0.04] p-2.5">
          <div className="mb-1 font-mono text-[10.5px] font-semibold uppercase text-[var(--kx-primary)]">PROGRESS.md</div>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-[var(--kx-text-muted)]">{progressMd}</pre>
        </div>
      )}

      {/* Git Worktrees Isolation */}
      <div className="mb-3 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.02] p-2.5">
        <div className="mb-1.5 flex items-center justify-between font-mono text-[10.5px] uppercase text-[var(--kx-text-muted)]">
          <span className="flex items-center gap-1">
            <GitBranch size={12} className="text-[var(--kx-tertiary)]" />
            Git Worktrees ({gitBranch ?? "none"})
          </span>
        </div>
        <div className="space-y-1">
          {worktrees.map((wt) => (
            <div key={wt.path} className="flex items-center justify-between gap-2 rounded bg-black/30 px-2 py-1 font-mono text-[11px]">
              <span className="truncate">
                <strong className="text-[var(--kx-primary)]">{wt.branch}</strong>{" "}
                <span className="opacity-60">{wt.path.split(/[\\/]/).pop()}</span>
              </span>
              {!wt.isMain && (
                <button
                  onClick={() => void window.kx3.workspace.gitRemoveWorktree(wsPath, wt.path).then(reload)}
                  className="text-red-400/75 hover:text-red-400"
                  title="Remove worktree"
                >
                  <Trash2 size={11} />
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="mt-2 flex gap-1.5">
          <input
            value={newBranch}
            onChange={(e) => setNewBranch(e.target.value)}
            placeholder="new-worktree-branch"
            className="flex-1 rounded border border-[var(--kx-hairline)] bg-black/40 px-2 py-1 font-mono text-[11px] outline-none"
          />
          <button
            onClick={() => void handleCreateWorktree()}
            className="flex items-center gap-1 rounded bg-white/[0.08] px-2 py-1 text-[11px] hover:bg-white/[0.14]"
          >
            <Plus size={11} />
            <span>Add</span>
          </button>
        </div>
      </div>

      {/* Parallel Subagents */}
      {subagents.length > 0 && (
        <div className="mb-3 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.02] p-2.5">
          <div className="mb-1.5 flex items-center gap-1 font-mono text-[10.5px] uppercase text-[var(--kx-secondary)]">
            <Users size={12} />
            <span>Hero Subagents</span>
          </div>
          <div className="space-y-1.5">
            {subagents.map((r) => (
              <div key={r.id} className="rounded bg-black/35 p-2 text-[11px]">
                <div className="flex items-center justify-between font-semibold">
                  <span>{r.agentName}</span>
                  <span className={r.status === "running" ? "text-amber-300" : r.status === "done" ? "text-emerald-400" : "text-red-400"}>
                    {r.status}
                  </span>
                </div>
                <div className="mt-0.5 line-clamp-2 opacity-75">{r.task}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* File Tree */}
      <div className="mb-1 font-mono text-[10.5px] uppercase text-[var(--kx-text-muted)]">Workspace Files</div>
      <div className="space-y-0.5">
        {tree.map((n) => (
          <TreeNodeRow key={n.path} node={n} depth={0} onOpen={openFileInWorkbench} />
        ))}
      </div>
    </div>
  );
};
