import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  Ban,
  Brain,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  MessageSquareDashed,
  RefreshCw,
  Volume2,
  Wrench,
} from "lucide-react";
import type { Attachment, MessageEntity, ToolCall } from "@shared/types/entities";
import { t } from "@/i18n/dict";
import { parseFileLinkTarget, renderMarkdownWithKatex, splitStableMarkdownBlocks } from "@/utils/markdownRenderer";
import { useWorkstationStore } from "@/store/useWorkstationStore";
import { ChartCard, DiagramCard, QuickReplyBar } from "./RichOutputs";

interface Props {
  message: MessageEntity;
  isStreaming?: boolean;
  streamContent?: string;
  streamReasoning?: string;
  streamReasoningDurationMs?: number | null;
  streamToolCalls?: ToolCall[];
  activeToolName?: string | null;
  onQuickSend: (text: string) => void;
}

const MemoMarkdownBlock = React.memo<{ block: string }>(({ block }) => {
  const html = useMemo(() => (block ? renderMarkdownWithKatex(block) : ""), [block]);
  if (!html) return null;
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
});

export const MessageItem: React.FC<Props> = React.memo(
  ({
    message,
    isStreaming,
    streamContent,
    streamReasoning,
    streamReasoningDurationMs,
    streamToolCalls,
    activeToolName,
    onQuickSend,
  }) => {
    const settings = useWorkstationStore((s) => s.settings);
    const chatFilter = useWorkstationStore((s) => s.chatFilter);
    const openFileInWorkbench = useWorkstationStore((s) => s.openFileInWorkbench);
    const setSideChatOpen = useWorkstationStore((s) => s.setSideChatOpen);
    const navigate = useWorkstationStore((s) => s.navigate);
    const showToast = useWorkstationStore((s) => s.showToast);

    const viewMode = settings?.chat.viewMode ?? "normal";
    const content = isStreaming ? (streamContent ?? "") : message.content;
    const reasoning = isStreaming ? (streamReasoning ?? "") : (message.reasoning ?? "");
    const isActivelyThinking = Boolean(isStreaming && reasoning && !content);

    const [userToggledThinking, setUserToggledThinking] = useState<boolean | null>(null);
    const [userToggledTool, setUserToggledTool] = useState<boolean | null>(null);
    const [editing, setEditing] = useState(false);
    const [editText, setEditText] = useState(message.content);
    const [liveSeconds, setLiveSeconds] = useState(0);

    const autoExpand = settings?.chat.autoExpandReasoning !== false;
    const thinkingOpen = userToggledThinking ?? (viewMode === "verbose" || (isActivelyThinking && autoExpand));
    const toolExpanded = userToggledTool ?? (viewMode === "verbose");

    useEffect(() => {
      if (!isActivelyThinking) return;
      const started = Date.now() - (streamReasoningDurationMs ?? 0);
      const timer = setInterval(() => {
        setLiveSeconds((Date.now() - started) / 1000);
      }, 200);
      return () => clearInterval(timer);
    }, [isActivelyThinking, streamReasoningDurationMs]);

    const locale = settings?.ui.locale ?? "ru";
    const showReasoningUi = settings?.chat.showReasoning !== false;

    const toolCalls: ToolCall[] = useMemo(() => {
      if (isStreaming && streamToolCalls) return streamToolCalls;
      if (!message.toolCallsJson) return [];
      try {
        return JSON.parse(message.toolCallsJson) as ToolCall[];
      } catch {
        return [];
      }
    }, [isStreaming, streamToolCalls, message.toolCallsJson]);

    const attachments: Attachment[] = useMemo(() => {
      if (!message.attachmentsJson) return [];
      try {
        return JSON.parse(message.attachmentsJson) as Attachment[];
      } catch {
        return [];
      }
    }, [message.attachmentsJson]);

    const deferredContent = useDeferredValue(content);
    const renderSource = isStreaming ? deferredContent : content;
    const streamingParts = useMemo(
      () => (isStreaming && renderSource ? splitStableMarkdownBlocks(renderSource) : null),
      [isStreaming, renderSource],
    );
    const tailHtml = useMemo(
      () => (streamingParts?.tailBlock ? renderMarkdownWithKatex(streamingParts.tailBlock) : ""),
      [streamingParts?.tailBlock],
    );
    const staticHtml = useMemo(
      () => (!isStreaming && renderSource ? renderMarkdownWithKatex(renderSource) : ""),
      [isStreaming, renderSource],
    );

    const handleContentClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const copyButton = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-kx-copy-code]");
      if (copyButton) {
        const code = copyButton.closest(".kx-code-block")?.querySelector("pre code")?.textContent ?? "";
        void navigator.clipboard.writeText(code).then(
          () => showToast("Код скопирован"),
          () => showToast("Не удалось скопировать код"),
        );
        return;
      }
      const target = (e.target as HTMLElement).closest("a");
      if (!target) return;
      const href = target.getAttribute("href") ?? "";
      if (!href) return;
      e.preventDefault();
      if (href.startsWith("chat://")) {
        void navigate("chat", href.slice("chat://".length));
      } else if (href.startsWith("file:///")) {
        const fileTarget = parseFileLinkTarget(href);
        if (fileTarget) openFileInWorkbench(fileTarget.localPath, fileTarget.line ?? undefined);
      } else if (href.startsWith("http://") || href.startsWith("https://")) {
        void window.kx3.window.openExternal(href);
      }
    };

    const handleSpeak = async () => {
      const res = await window.kx3.voice.speak(content.slice(0, 3000));
      if (res.audioBase64 && res.mimeType) {
        const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
        void audio.play();
      } else if (res.useSystemTts && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(content.slice(0, 2000)));
      }
    };

    if (message.role === "TOOL") {
      if (viewMode === "summary") return null;
      return (
        <div className="my-1.5 ml-1">
          <button
            onClick={() => setUserToggledTool(!toolExpanded)}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--kx-hairline)] bg-white/[0.02] px-2.5 py-1 text-[12px] text-[var(--kx-text-muted)] transition hover:bg-white/[0.05]"
          >
            {toolExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <Wrench size={12} className={message.status === "ERROR" ? "text-red-400" : "text-[var(--kx-tertiary)]"} />
            <span>{locale === "en" ? "Tool output" : "Результат инструмента"}</span>
            <span className="font-mono text-[11px] opacity-60">({content.length})</span>
          </button>
          {toolExpanded && (
            <pre className="mt-1.5 max-h-64 overflow-auto rounded-xl border border-[var(--kx-hairline)] bg-black/45 p-3 font-mono text-[11.5px] text-[var(--kx-text-muted)]">
              {content}
            </pre>
          )}
        </div>
      );
    }

    if (message.role === "COMPACTION") {
      return (
        <div className="my-3 rounded-xl border border-[var(--kx-secondary)]/30 bg-[var(--kx-secondary)]/[0.06] px-4 py-3 text-xs">
          <div className="mb-1 font-medium text-[var(--kx-secondary)]">
            {locale === "en" ? "Context compacted" : "Контекст сжат"}
          </div>
          <div className="line-clamp-4 text-[var(--kx-text-muted)]">{content}</div>
        </div>
      );
    }

    if (message.role === "USER") {
      return (
        <div className="group my-3 rounded-xl border border-[var(--kx-hairline)] bg-white/[0.03] px-4 py-3">
          {editing ? (
            <div className="space-y-2">
              <textarea
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                rows={3}
                className="w-full rounded-lg border border-[var(--kx-hairline)] bg-black/40 p-2.5 text-sm text-[var(--kx-text)] outline-none"
              />
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setEditing(false);
                    void window.kx3.chats.editMessage(message.chatId, message.id, editText, chatFilter === "incognito");
                  }}
                  className="rounded-lg px-3 py-1 text-xs font-medium"
                  style={{ background: "var(--kx-primary)", color: "var(--kx-on-primary)" }}
                >
                  {locale === "en" ? "Save & branch" : "Сохранить ветку"}
                </button>
                <button onClick={() => setEditing(false)} className="rounded-lg px-3 py-1 text-xs text-[var(--kx-text-muted)] hover:bg-white/5">
                  {locale === "en" ? "Cancel" : "Отмена"}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="whitespace-pre-wrap text-[14.5px] leading-relaxed text-[var(--kx-text)]">{content}</div>
              {attachments.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {attachments.map((att) =>
                    att.previewDataUrl ? (
                      <img key={att.id} src={att.previewDataUrl} alt={att.name} className="h-20 rounded-lg border border-[var(--kx-hairline)] object-cover" />
                    ) : (
                      <span key={att.id} className="rounded-md border border-[var(--kx-hairline)] bg-black/30 px-2 py-0.5 font-mono text-[11px] text-[var(--kx-text-muted)]">
                        {att.name}
                      </span>
                    ),
                  )}
                </div>
              )}
              <div className="mt-1.5 flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
                <button
                  onClick={() => { setEditText(content); setEditing(true); }}
                  className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]"
                  title="Редактировать"
                >
                  <Edit3 size={12} />
                </button>
                <button
                  onClick={() => { void navigator.clipboard.writeText(content); showToast("Скопировано"); }}
                  className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]"
                  title="Копировать"
                >
                  <Copy size={12} />
                </button>
              </div>
            </>
          )}
        </div>
      );
    }

    const durationSec = isActivelyThinking
      ? liveSeconds
      : streamReasoningDurationMs
        ? streamReasoningDurationMs / 1000
        : null;

    // ASSISTANT
    return (
      <div className="group my-3.5 px-1">
        {/* Live & Completed Model Thinking / Reasoning Trace */}
        {reasoning && showReasoningUi && (
          <div className="mb-3 max-w-[76ch] overflow-hidden rounded-xl border border-[var(--kx-secondary)]/25 bg-[var(--kx-secondary)]/[0.04]">
            <div className="flex items-center justify-between px-3 py-2">
              <button
                onClick={() => setUserToggledThinking(!thinkingOpen)}
                className="flex flex-1 items-center gap-2 text-left text-[12.5px] font-medium text-[var(--kx-text)]"
              >
                {thinkingOpen ? <ChevronDown size={14} className="text-[var(--kx-secondary)]" /> : <ChevronRight size={14} className="text-[var(--kx-secondary)]" />}
                <Brain size={14} className={`text-[var(--kx-secondary)] ${isActivelyThinking ? "animate-pulse" : ""}`} />
                <span>
                  {isActivelyThinking
                    ? locale === "en"
                      ? "Thinking…"
                      : "Модель размышляет…"
                    : t(locale, "thinking")}
                </span>
                {durationSec !== null && durationSec > 0.1 && (
                  <span className="font-mono text-[11px] text-[var(--kx-secondary)]">
                    {durationSec.toFixed(1)}s
                  </span>
                )}
                <span className="font-mono text-[11px] text-[var(--kx-text-muted)]">
                  {reasoning.length.toLocaleString()} {locale === "en" ? "chars" : "симв."}
                </span>
              </button>
              <button
                onClick={() => { void navigator.clipboard.writeText(reasoning); showToast("Мысли скопированы"); }}
                className="rounded p-1 text-[var(--kx-text-muted)] hover:bg-white/10 hover:text-[var(--kx-text)]"
                title="Копировать размышления"
              >
                <Copy size={12} />
              </button>
            </div>
            {thinkingOpen && (
              <div className="max-h-80 overflow-y-auto border-t border-[var(--kx-secondary)]/15 bg-black/25 px-3.5 py-2.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--kx-text-muted)]">
                {reasoning}
              </div>
            )}
          </div>
        )}

        {/* Active tool badge */}
        {activeToolName && (
          <div className="mb-2 inline-flex items-center gap-2 rounded-lg border border-[var(--kx-tertiary)]/30 bg-[var(--kx-tertiary)]/10 px-2.5 py-1 text-xs text-[var(--kx-tertiary)]">
            <Wrench size={12} className="animate-spin" />
            <span className="font-mono">{activeToolName}</span>
          </div>
        )}

        {/* Rendered Markdown + KaTeX (block-memoized during streaming for O(tail) cost) */}
        {isStreaming && streamingParts ? (
          (streamingParts.stableBlocks.length > 0 || tailHtml) && (
            <div className="kx-prose" onClick={handleContentClick}>
              {streamingParts.stableBlocks.map((block, idx) => (
                <MemoMarkdownBlock key={idx} block={block} />
              ))}
              {tailHtml && <div dangerouslySetInnerHTML={{ __html: tailHtml }} />}
            </div>
          )
        ) : (
          staticHtml && <div className="kx-prose" onClick={handleContentClick} dangerouslySetInnerHTML={{ __html: staticHtml }} />
        )}

        {/* Rich inline tool outputs */}
        {toolCalls.map((call) => {
          if (call.name === "show_chart") return <ChartCard key={call.id} rawArgs={call.arguments} />;
          if (call.name === "show_diagram") return <DiagramCard key={call.id} rawArgs={call.arguments} />;
          if (call.name === "show_ui") return <QuickReplyBar key={call.id} rawArgs={call.arguments} onSendText={onQuickSend} />;
          return null;
        })}

        {message.status === "CANCELLED" && (
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-200">
            <Ban size={12} />
            <span>{locale === "en" ? "Action cancelled" : "Действие отменено пользователем"}</span>
          </div>
        )}

        {message.status === "ERROR" && message.errorText && (
          <div className="mt-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {message.errorText}
          </div>
        )}

        {/* Footer actions + Token telemetry */}
        {!isStreaming && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--kx-text-muted)] opacity-75 transition group-hover:opacity-100">
            <button
              onClick={() => { void navigator.clipboard.writeText(content); showToast("Скопировано"); }}
              className="rounded p-1 hover:bg-white/10 hover:text-[var(--kx-text)]"
              title="Копировать"
            >
              <Copy size={12} />
            </button>
            <button
              onClick={() => void window.kx3.chats.regenerateMessage(message.chatId, message.id, chatFilter === "incognito")}
              className="rounded p-1 hover:bg-white/10 hover:text-[var(--kx-text)]"
              title="Повторить генерацию"
            >
              <RefreshCw size={12} />
            </button>
            <button onClick={() => void handleSpeak()} className="rounded p-1 hover:bg-white/10 hover:text-[var(--kx-text)]" title="Озвучить">
              <Volume2 size={12} />
            </button>
            <button onClick={() => setSideChatOpen(true)} className="rounded p-1 hover:bg-white/10 hover:text-[var(--kx-primary)]" title="Уточнить в Side Chat (Ctrl+;)">
              <MessageSquareDashed size={12} />
            </button>
            {message.modelId && <span className="font-mono text-[11px] opacity-80">{message.modelId}</span>}
            {settings?.chat.showTokenUsage && message.promptTokens != null && (
              <span className="font-mono text-[11px] opacity-65">
                {message.promptTokens.toLocaleString()} in / {(message.completionTokens ?? 0).toLocaleString()} out
                {message.cachedTokens ? ` / ${message.cachedTokens.toLocaleString()} cached` : ""}
              </span>
            )}
          </div>
        )}
      </div>
    );
  },
);
