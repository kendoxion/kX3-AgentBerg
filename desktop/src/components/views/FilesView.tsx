import React, { useEffect, useState } from "react";
import { FileCode2, FolderOpen, RefreshCw } from "lucide-react";
import { useWorkstationStore } from "@/store/useWorkstationStore";

export const FilesView: React.FC = () => {
  const openFileInWorkbench = useWorkstationStore((s) => s.openFileInWorkbench);
  const [files, setFiles] = useState<Array<{ name: string; path: string; size: number; modifiedAt: number; category: string }>>([]);

  const load = async () => {
    setFiles(await window.kx3.workspace.listAppFiles());
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <section className="flex h-full flex-1 flex-col overflow-hidden p-5" style={{ background: "var(--kx-canvas)" }}>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold">Workspace & Uploaded Files</h1>
          <p className="text-xs text-[var(--kx-text-muted)]">Attachments, screenshots, and agent-created workspace artifacts</p>
        </div>
        <button
          onClick={() => void load()}
          className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.03] px-3 py-1.5 text-xs hover:bg-white/[0.07]"
        >
          <RefreshCw size={13} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {files.length === 0 ? (
          <div className="rounded-xl border border-[var(--kx-hairline)] bg-white/[0.02] p-8 text-center text-xs text-[var(--kx-text-muted)]">
            No files recorded yet. Attach files in chat or let the agent write files to your workspace.
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {files.map((f) => (
              <div
                key={f.path}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.025] p-3"
              >
                <div className="min-w-0">
                  <div className="truncate font-mono text-xs font-medium text-[var(--kx-text)]">{f.name}</div>
                  <div className="mt-0.5 font-mono text-[10.5px] text-[var(--kx-text-muted)]">
                    {f.category} · {(f.size / 1024).toFixed(1)} KB
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    onClick={() => openFileInWorkbench(f.path)}
                    className="rounded p-1.5 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-primary)]"
                    title="Open in Monaco Editor"
                  >
                    <FileCode2 size={14} />
                  </button>
                  <button
                    onClick={() => void window.kx3.window.showInFolder(f.path)}
                    className="rounded p-1.5 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-white"
                    title="Show in Explorer"
                  >
                    <FolderOpen size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
