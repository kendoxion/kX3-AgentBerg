import React, { useEffect, useRef, useState } from "react";
import Editor, { DiffEditor, type OnMount } from "@monaco-editor/react";
import { Columns2, FileCode2, MessageSquarePlus, Redo2, Rows2, Save, Undo2 } from "lucide-react";
import type { RevisionDiffPayload } from "@shared/types/harness";
import { ensureLocalMonaco } from "@/lib/monacoSetup";
import { useWorkstationStore } from "@/store/useWorkstationStore";

ensureLocalMonaco();

function guessLanguage(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript",
    kt: "kotlin", kts: "kotlin", java: "java", py: "python", rs: "rust",
    json: "json", jsonc: "json", md: "markdown", css: "css", html: "html",
    sql: "sql", sh: "shell", ps1: "powershell", xml: "xml", yml: "yaml", yaml: "yaml",
  };
  return map[ext] ?? "plaintext";
}

export const EditorDiffTab: React.FC = () => {
  const revisions = useWorkstationStore((s) => s.revisions);
  const openEditorFilePath = useWorkstationStore((s) => s.openEditorFilePath);
  const openEditorLine = useWorkstationStore((s) => s.openEditorLine);
  const openRevisionId = useWorkstationStore((s) => s.openRevisionId);
  const openRevisionInWorkbench = useWorkstationStore((s) => s.openRevisionInWorkbench);
  const activeChatId = useWorkstationStore((s) => s.activeChatId);
  const selectChat = useWorkstationStore((s) => s.selectChat);
  const setComposerPrefill = useWorkstationStore((s) => s.setComposerPrefill);
  const navigate = useWorkstationStore((s) => s.navigate);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [diffPayload, setDiffPayload] = useState<RevisionDiffPayload | null>(null);
  const [fileContent, setFileContent] = useState<string>("");
  const [dirty, setDirty] = useState(false);
  const [splitDiff, setSplitDiff] = useState(true);
  const [reviewComment, setReviewComment] = useState("");
  const [loadedFilePath, setLoadedFilePath] = useState<string | null>(null);
  const [editorReadyVersion, setEditorReadyVersion] = useState(0);
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const anchorDecorationIds = useRef<string[]>([]);
  const appliedAnchor = useRef<string | null>(null);

  const effectiveRevId = openRevisionId ?? (!openEditorFilePath ? revisions[revisions.length - 1]?.id ?? null : null);

  useEffect(() => {
    if (!effectiveRevId) {
      setDiffPayload(null);
      return;
    }
    void window.kx3.workspace.getRevisionDiff(effectiveRevId).then(setDiffPayload);
  }, [effectiveRevId, revisions]);

  useEffect(() => {
    if (!openEditorFilePath || effectiveRevId) return;
    let active = true;
    setLoadedFilePath(null);
    void window.kx3.workspace.readFile(openEditorFilePath).then((res) => {
      if (!active) return;
      setFileContent(res.content);
      setDirty(false);
      setLoadedFilePath(openEditorFilePath);
    });
    return () => { active = false; };
  }, [openEditorFilePath, effectiveRevId]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !openEditorFilePath || loadedFilePath !== openEditorFilePath || effectiveRevId) return;
    if (!openEditorLine || openEditorLine < 1) {
      anchorDecorationIds.current = editor.deltaDecorations(anchorDecorationIds.current, []);
      appliedAnchor.current = null;
      return;
    }
    const key = `${openEditorFilePath}:${openEditorLine}`;
    if (appliedAnchor.current === key) return;
    const frame = requestAnimationFrame(() => {
      const activeEditor = editorRef.current;
      if (!activeEditor || appliedAnchor.current === key) return;
      const lineCount = activeEditor.getModel()?.getLineCount() ?? 0;
      if (openEditorLine > lineCount) return;
      activeEditor.revealLineInCenter(openEditorLine);
      anchorDecorationIds.current = activeEditor.deltaDecorations(anchorDecorationIds.current, [{
        range: {
          startLineNumber: openEditorLine,
          startColumn: 1,
          endLineNumber: openEditorLine,
          endColumn: 1,
        },
        options: { isWholeLine: true, className: "kx-editor-line-anchor", linesDecorationsClassName: "kx-editor-line-anchor-gutter" },
      }]);
      appliedAnchor.current = key;
    });
    return () => cancelAnimationFrame(frame);
  }, [editorReadyVersion, effectiveRevId, loadedFilePath, openEditorFilePath, openEditorLine]);

  const handleSave = async () => {
    if (!openEditorFilePath) return;
    await window.kx3.workspace.writeFile(openEditorFilePath, fileContent);
    setDirty(false);
    showToast(`Saved ${openEditorFilePath.split(/[\\/]/).pop()}`);
  };

  const handleRollback = async (ids: string[], direction: "undo" | "redo") => {
    const outcomes = await window.kx3.workspace.rollbackRevisions(ids, direction, false);
    const done = outcomes.filter((o) => o.status === "done").length;
    const skipped = outcomes.filter((o) => o.status === "skipped_changed_since").length;
    showToast(
      skipped > 0
        ? `${direction.toUpperCase()}: ${done} done, ${skipped} changed externally`
        : `${direction.toUpperCase()}: ${done} file(s) restored`,
    );
    if (activeChatId) await selectChat(activeChatId);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Revisions Selector Strip */}
      {revisions.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-b border-[var(--kx-hairline)] bg-black/25 px-3 py-1.5 text-[11px]">
          <div className="flex flex-1 items-center gap-1 overflow-x-auto">
            {revisions.map((r) => {
              const name = r.path.split(/[\\/]/).pop() ?? r.path;
              const active = r.id === effectiveRevId;
              return (
                <button
                  key={r.id}
                  onClick={() => openRevisionInWorkbench(r.id)}
                  className={`flex shrink-0 items-center gap-1.5 rounded px-2 py-0.5 font-mono transition ${
                    active ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "bg-white/[0.03] text-[var(--kx-text-muted)] hover:bg-white/[0.07]"
                  }`}
                >
                  <span className={r.rolledBack ? "line-through opacity-60" : ""}>{name}</span>
                  <span className="text-emerald-400">+{r.added}</span>
                  <span className="text-red-400">-{r.removed}</span>
                </button>
              );
            })}
          </div>
          {diffPayload && (
            <div className="flex shrink-0 items-center gap-1">
              <div className="mr-1 flex items-center rounded bg-white/[0.04] p-0.5">
                <button
                  onClick={() => setSplitDiff(true)}
                  className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] ${splitDiff ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)]"}`}
                  title="Split Diff (рядом)"
                >
                  <Columns2 size={11} />
                  <span>Split</span>
                </button>
                <button
                  onClick={() => setSplitDiff(false)}
                  className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] ${!splitDiff ? "bg-[var(--kx-primary-container)] text-[var(--kx-primary)]" : "text-[var(--kx-text-muted)]"}`}
                  title="Unified Diff (единый)"
                >
                  <Rows2 size={11} />
                  <span>Unified</span>
                </button>
              </div>
              <button
                onClick={() => void handleRollback([diffPayload.revisionId], "undo")}
                disabled={diffPayload.rolledBack}
                className="flex items-center gap-1 rounded bg-white/[0.06] px-2 py-0.5 text-[11px] hover:bg-white/[0.12] disabled:opacity-35"
              >
                <Undo2 size={11} />
                <span>Undo</span>
              </button>
              <button
                onClick={() => void handleRollback([diffPayload.revisionId], "redo")}
                disabled={!diffPayload.rolledBack}
                className="flex items-center gap-1 rounded bg-white/[0.06] px-2 py-0.5 text-[11px] hover:bg-white/[0.12] disabled:opacity-35"
              >
                <Redo2 size={11} />
                <span>Redo</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Editor or Side-by-Side / Unified Diff View + Inline Review Comment Box */}
      {diffPayload ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-hidden">
            <DiffEditor
              original={diffPayload.beforeText}
              modified={diffPayload.afterText}
              language={guessLanguage(diffPayload.path)}
              theme="vs-dark"
              options={{
                readOnly: true,
                minimap: { enabled: false },
                fontSize: 12.5,
                fontFamily: "JetBrains Mono, monospace",
                renderSideBySide: splitDiff,
                scrollBeyondLastLine: false,
              }}
            />
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const note = reviewComment.trim();
              if (!note) return;
              const shortName = diffPayload.path.split(/[\\/]/).pop() ?? diffPayload.path;
              setComposerPrefill(`[Diff review: ${shortName}]\n${note}`);
              setReviewComment("");
              void navigate("chat");
              showToast("Комментарий к diff добавлен в поле ввода");
            }}
            className="flex items-center gap-2 border-t border-[var(--kx-hairline)] bg-[var(--kx-surface-low)] px-3 py-2 text-xs"
          >
            <MessageSquarePlus size={14} className="shrink-0 text-[var(--kx-primary)]" />
            <input
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder={`Комментарий к правкам в ${diffPayload.path.split(/[\\/]/).pop() ?? "файле"} → отправить агенту…`}
              className="flex-1 rounded-md border border-[var(--kx-hairline)] bg-black/25 px-2.5 py-1 text-xs text-[var(--kx-text)] outline-none focus:border-[var(--kx-primary)]/50"
            />
            <button
              type="submit"
              disabled={!reviewComment.trim()}
              className="rounded-md px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40"
              style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
            >
              В чат
            </button>
          </form>
        </div>
      ) : openEditorFilePath ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] px-3 py-1.5 text-xs">
            <span className="flex items-center gap-1.5 truncate font-mono text-[11px] text-[var(--kx-text-muted)]">
              <FileCode2 size={13} className="text-[var(--kx-primary)]" />
              {openEditorFilePath}
            </span>
            <button
              onClick={() => void handleSave()}
              disabled={!dirty}
              className="flex items-center gap-1 rounded px-2.5 py-0.5 text-[11px] font-medium disabled:opacity-35"
              style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
            >
              <Save size={11} />
              <span>Save</span>
            </button>
          </div>
          <div className="flex-1 overflow-hidden">
            <Editor
              value={fileContent}
              onChange={(v) => {
                setFileContent(v ?? "");
                setDirty(true);
              }}
              language={guessLanguage(openEditorFilePath)}
              theme="vs-dark"
              onMount={(editor) => {
                editorRef.current = editor;
                appliedAnchor.current = null;
                anchorDecorationIds.current = [];
                setEditorReadyVersion((version) => version + 1);
              }}
              options={{
                minimap: { enabled: false },
                fontSize: 12.5,
                fontFamily: "JetBrains Mono, monospace",
                scrollBeyondLastLine: false,
              }}
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-[var(--kx-text-muted)]">
          <FileCode2 size={28} className="mb-2 opacity-40" />
          <p className="font-medium text-[var(--kx-text)]">Monaco Code & Diff Workbench</p>
          <p className="mt-1 max-w-xs opacity-75">
            Click any file in Project Tree or let the agent edit code with write_file / edit_file to inspect side-by-side diffs with 1-click Undo/Redo.
          </p>
        </div>
      )}
    </div>
  );
};
