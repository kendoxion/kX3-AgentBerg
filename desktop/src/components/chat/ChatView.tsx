import React, { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, FileDiff, Layers, Loader2, RotateCcw, Target } from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { MessageEntity } from "@shared/types/entities";
import { inferVendorKey } from "@shared/domain/taskModelRouter";
import { useWorkstationStore } from "@/store/useWorkstationStore";
import { FloatingTaskPill, LiveExecutionCard } from "./AetherLiveWidgets";
import { ChatLanding } from "./ChatLanding";
import { Composer } from "./Composer";
import { FindInChatBar } from "./FindInChatBar";
import { DoctorModal, GoalModal } from "./GoalModal";
import { MessageItem } from "./MessageItem";
import type { ToolCallMeta } from "./ToolCallCard";
import { ApprovalBanner, AskUserCard } from "./RichOutputs";
import { WorkSummaryCard } from "./WorkSummaryCard";

export const ChatView: React.FC = () => {
  const settings = useWorkstationStore((s) => s.settings);
  const activeChatId = useWorkstationStore((s) => s.activeChatId);
  const chatFilter = useWorkstationStore((s) => s.chatFilter);
  const messages = useWorkstationStore((s) => s.messages);
  const revisions = useWorkstationStore((s) => s.revisions);
  const streamingDraft = useWorkstationStore((s) => (s.activeChatId ? s.streamingDrafts[s.activeChatId] : undefined));
  const pendingChat = useWorkstationStore((s) => (s.activeChatId ? s.pendingChats[s.activeChatId] : undefined));
  const dismissCompleted = useWorkstationStore((s) => s.dismissCompleted);
  const completedInfo = useWorkstationStore((s) => (s.activeChatId ? s.completedChats[s.activeChatId] : undefined));
  const allApprovals = useWorkstationStore((s) => s.pendingApprovals);
  const allAsks = useWorkstationStore((s) => s.pendingAsks);
  const subagents = useWorkstationStore((s) => s.subagents);
  const activeGoal = useWorkstationStore((s) => (s.activeChatId ? s.goalsByChat[s.activeChatId] ?? null : null));
  const findInChatOpen = useWorkstationStore((s) => s.findInChatOpen);
  const setFindInChatOpen = useWorkstationStore((s) => s.setFindInChatOpen);
  const goalModalOpen = useWorkstationStore((s) => s.goalModalOpen);
  const setGoalModalOpen = useWorkstationStore((s) => s.setGoalModalOpen);
  const doctorReport = useWorkstationStore((s) => s.doctorReport);
  const setDoctorReport = useWorkstationStore((s) => s.setDoctorReport);
  const activeFolderId = useWorkstationStore((s) => s.activeFolderId);
  const startNewChat = useWorkstationStore((s) => s.startNewChat);
  const setWorkbenchTab = useWorkstationStore((s) => s.setWorkbenchTab);
  const markChatPending = useWorkstationStore((s) => s.markChatPending);
  const clearChatPending = useWorkstationStore((s) => s.clearChatPending);
  const cancelActiveAction = useWorkstationStore((s) => s.cancelActiveAction);
  const runUndoAction = useWorkstationStore((s) => s.runUndoAction);
  const showToast = useWorkstationStore((s) => s.showToast);

  const [findQuery, setFindQuery] = useState("");
  const [findIndex, setFindIndex] = useState(0);

  const matchedMessageIds = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return [] as string[];
    return messages
      .filter((m) => `${m.content} ${m.reasoning ?? ""}`.toLowerCase().includes(q))
      .map((m) => m.id);
  }, [messages, findQuery]);

  const activeMatchMessageId =
    matchedMessageIds.length > 0 ? matchedMessageIds[findIndex % matchedMessageIds.length] : null;

  useEffect(() => {
    setFindIndex(0);
  }, [findQuery, activeChatId]);

  useEffect(() => {
    if (!activeMatchMessageId) return;
    const el = scrollContainerRef.current?.querySelector<HTMLElement>(`[data-msg-id="${activeMatchMessageId}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [activeMatchMessageId, findIndex]);

  const activeSubagents = useMemo(
    () => subagents.filter((r) => !activeChatId || r.parentChatId === activeChatId),
    [subagents, activeChatId],
  );
  const runningSubagents = useMemo(() => activeSubagents.filter((r) => r.status === "running"), [activeSubagents]);
  const [swarmTick, setSwarmTick] = useState(Date.now());
  useEffect(() => {
    if (runningSubagents.length === 0) return;
    const id = setInterval(() => setSwarmTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [runningSubagents.length]);

  const pendingApprovals = useMemo(
    () => allApprovals.filter((r) => !activeChatId || r.chatId === activeChatId),
    [allApprovals, activeChatId],
  );
  const pendingAsks = useMemo(
    () => allAsks.filter((r) => !activeChatId || r.chatId === activeChatId),
    [allAsks, activeChatId],
  );

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const rafScrollRef = useRef<number | null>(null);
  const locale = settings?.ui.locale ?? "ru";
  const hasUnrolledRevisions = useMemo(() => revisions.some((r) => !r.rolledBack), [revisions]);

  // Index tool call metadata (name + arguments) by toolCallId so TOOL messages render structured ToolCallCards
  const toolCallMetaById = useMemo(() => {
    const map = new Map<string, ToolCallMeta>();
    for (const m of messages) {
      if (m.role !== "ASSISTANT" || !m.toolCallsJson) continue;
      try {
        const calls = JSON.parse(m.toolCallsJson) as Array<{ id: string; name: string; arguments: string }>;
        for (const c of calls) {
          if (c?.id) map.set(c.id, { name: c.name, arguments: c.arguments ?? "" });
        }
      } catch {
        // ignore malformed json
      }
    }
    return map;
  }, [messages]);

  // Smooth zero-jank rAF auto-scroll (only pins bottom when user is already near bottom)
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom > 180 && streamingDraft) return;
    if (rafScrollRef.current !== null) return;
    rafScrollRef.current = requestAnimationFrame(() => {
      rafScrollRef.current = null;
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
      }
    });
  }, [messages.length, streamingDraft?.content.length, streamingDraft?.reasoning.length, streamingDraft]);

  useEffect(() => () => {
    if (rafScrollRef.current !== null) cancelAnimationFrame(rafScrollRef.current);
  }, []);

  const sendQuick = async (text: string) => {
    let target = activeChatId;
    if (!target) {
      const c = await startNewChat();
      target = c.id;
    }
    markChatPending(target, locale === "en" ? "Starting request…" : "Запуск задачи…");
    try {
      await window.kx3.chats.sendMessage({
        chatId: target,
        text,
        attachments: [],
        incognito: chatFilter === "incognito",
      });
    } catch {
      clearChatPending(target);
    }
  };

  // Fix Bug #2: if streamingDraft arrived before messages list refreshed, synthesize live message immediately
  const syntheticLiveMessage: MessageEntity | null = useMemo(() => {
    if (!streamingDraft) return null;
    if (messages.some((m) => m.id === streamingDraft.messageId)) return null;
    return {
      id: streamingDraft.messageId,
      chatId: streamingDraft.chatId,
      role: "ASSISTANT",
      content: streamingDraft.content,
      reasoning: streamingDraft.reasoning || null,
      status: "STREAMING",
      errorText: null,
      createdAt: Date.now(),
      modelId: settings?.activeSelection?.modelId ?? null,
      toolCallsJson: null,
      toolCallId: null,
      attachmentsJson: null,
      finishedAt: null,
      promptTokens: null,
      completionTokens: null,
      cachedTokens: null,
      contextNote: null,
      reasoningTraceJson: null,
      parentId: null,
      costUsd: null,
    };
  }, [streamingDraft, messages, settings?.activeSelection?.modelId]);

  const isEmpty = messages.length === 0 && !streamingDraft && !pendingChat;
  const isBusy =
    Boolean(streamingDraft || pendingChat) ||
    runningSubagents.length > 0 ||
    pendingApprovals.length > 0 ||
    pendingAsks.length > 0;

  const [busyStartedAt, setBusyStartedAt] = useState<number | null>(null);

  useEffect(() => {
    if (!isBusy) {
      setBusyStartedAt(null);
      return;
    }
    setBusyStartedAt(pendingChat?.startedAt ?? Date.now());
  }, [isBusy, pendingChat?.startedAt]);

  // Global Esc shortcut for instant preemptive cancellation
  useEffect(() => {
    if (!isBusy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const st = useWorkstationStore.getState();
      if (st.commandPaletteOpen || st.quickSummonOpen || st.shortcutsModalOpen || st.usageModalOpen || st.dotaProfileOpen) return;
      e.preventDefault();
      void cancelActiveAction();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isBusy, cancelActiveAction]);
  const shouldVirtualize = messages.length > 35;
  const rowVirtualizer = useVirtualizer({
    count: shouldVirtualize ? messages.length : 0,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 180,
    overscan: 6,
  });

  return (
    <section
      className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
      style={{ background: "var(--kx-canvas)" }}
    >
      {/* Floating Ctrl+F In-Chat Search (Aether-inspired Liquid Glass) */}
      {findInChatOpen && (
        <FindInChatBar
          query={findQuery}
          matchCount={matchedMessageIds.length}
          activeMatchIndex={matchedMessageIds.length > 0 ? findIndex % matchedMessageIds.length : 0}
          locale={locale}
          onChangeQuery={setFindQuery}
          onNext={() => setFindIndex((i) => (i + 1) % Math.max(1, matchedMessageIds.length))}
          onPrev={() =>
            setFindIndex((i) => (i - 1 + Math.max(1, matchedMessageIds.length)) % Math.max(1, matchedMessageIds.length))
          }
          onClose={() => {
            setFindInChatOpen(false);
            setFindQuery("");
          }}
        />
      )}

      {/* Aether-Inspired Expressive Wavy Live Execution Card */}
      {isBusy && (
        <LiveExecutionCard
          streamingDraft={streamingDraft}
          pendingLabel={pendingChat?.label}
          startedAt={busyStartedAt ?? pendingChat?.startedAt ?? Date.now()}
          goal={activeGoal}
          locale={locale}
          onOpenGoal={() => setGoalModalOpen(true)}
          onCancel={() => void cancelActiveAction()}
        />
      )}

      {/* Goal Status Ribbon when Goal exists and turn is paused/met/blocked */}
      {!isBusy && activeGoal && (
        <div className="mx-5 mt-2 flex items-center justify-between rounded-xl border border-emerald-400/25 bg-emerald-500/[0.07] px-3.5 py-1.5 text-xs">
          <button
            type="button"
            onClick={() => setGoalModalOpen(true)}
            className="flex min-w-0 items-center gap-2 text-left"
          >
            <Target size={13} className="shrink-0 text-emerald-300" />
            <span className="font-mono text-[11px] font-semibold uppercase text-emerald-300">
              Goal {activeGoal.status} ({activeGoal.turns}/{activeGoal.turnLimit})
            </span>
            <span className="truncate text-[11.5px] text-zinc-200">{activeGoal.lastReason || activeGoal.text}</span>
          </button>
          <button
            type="button"
            onClick={() => setGoalModalOpen(true)}
            className="kx-glass-btn shrink-0 rounded-lg px-2 py-0.5 text-[10.5px] text-zinc-100"
          >
            {locale === "en" ? "Details" : "Открыть"}
          </button>
        </div>
      )}


      {/* Revisions & 1-Click Undo Ribbon */}
      {revisions.length > 0 && (
        <div className="flex items-center justify-between border-b border-[var(--kx-hairline)] bg-white/[0.015] px-5 py-1.5 text-xs">
          <span className="text-[var(--kx-text-muted)]">
            <strong className="font-mono text-[var(--kx-primary)]">{revisions.length}</strong>{" "}
            {locale === "en" ? "file revision(s) in this session" : "правок файлов в этой сессии"}
          </span>
          <div className="flex items-center gap-1.5">
            {hasUnrolledRevisions && (
              <button
                onClick={() => void runUndoAction()}
                className="flex items-center gap-1.5 rounded-md border border-[var(--kx-primary)]/40 bg-[var(--kx-primary-container)]/40 px-2.5 py-1 text-[11.5px] font-medium text-[var(--kx-primary)] transition hover:bg-[var(--kx-primary-container)]/70"
                title="Откатить последнюю правку файла (Ctrl+Z)"
              >
                <RotateCcw size={12} />
                <span>{locale === "en" ? "Undo last edit" : "Отменить правку"}</span>
              </button>
            )}
            <button
              onClick={() => setWorkbenchTab("editor_diff")}
              className="flex items-center gap-1.5 rounded-md border border-[var(--kx-hairline)] bg-white/[0.04] px-2.5 py-1 text-[11.5px] text-[var(--kx-text)] transition hover:bg-white/[0.08]"
            >
              <FileDiff size={12} className="text-[var(--kx-primary)]" />
              <span>{locale === "en" ? "Review Diff" : "Смотреть Diff"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Fluid Content Area */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-6 py-4">
        {isEmpty ? (
          <ChatLanding onSendQuick={(prompt) => void sendQuick(prompt)} />
        ) : (
          <div className="mx-auto w-full max-w-[980px]">
            {/* T3 Code Multi-Agent Swarm Summary Card */}
            {activeSubagents.length > 0 && (
              <div className="mb-4 rounded-xl border border-[var(--kx-hairline)] bg-[var(--kx-surface)] p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <button
                    onClick={() => setWorkbenchTab("lineage_overview")}
                    className="flex items-center gap-2 text-left transition hover:opacity-90"
                  >
                    <div className="flex -space-x-1.5">
                      {activeSubagents.slice(0, 4).map((r) => (
                        <span
                          key={r.id}
                          className="flex h-5 w-5 items-center justify-center rounded-full border border-[var(--kx-bg)] bg-[var(--kx-surface-high)]"
                        >
                          <img
                            src={`./assets/vendors/ic_vendor_${inferVendorKey(r.modelId ?? "", r.agentName)}.svg`}
                            alt=""
                            className="h-3 w-3 object-contain"
                          />
                        </span>
                      ))}
                    </div>
                    <div>
                      <div className="font-semibold text-[var(--kx-text)]">
                        {activeSubagents.length} subagent{activeSubagents.length > 1 ? "s" : ""}
                      </div>
                      <div className="text-[10.5px] text-[var(--kx-secondary)]">
                        {runningSubagents.length > 0 ? `${runningSubagents.length} working` : "settled"}
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-[var(--kx-text-muted)]">
                      {Math.max(
                        1,
                        Math.floor(
                          ((runningSubagents.length > 0 ? swarmTick : activeSubagents[0].finishedAt ?? swarmTick) -
                            Math.min(...activeSubagents.map((a) => a.startedAt))) /
                            1000,
                        ),
                      )}
                      s
                    </span>
                    <button
                      onClick={() => setWorkbenchTab("lineage_overview")}
                      className="flex items-center gap-1 rounded-md border border-[var(--kx-hairline)] bg-white/[0.03] px-2 py-0.5 text-[10.5px] text-[var(--kx-text-muted)] hover:text-[var(--kx-text)]"
                    >
                      <Layers size={10} />
                      <span>Lineage</span>
                    </button>
                  </div>
                </div>
                {runningSubagents.length > 0 && (
                  <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--kx-hairline)] pt-2 text-[11px] text-[var(--kx-text-muted)]">
                    <span className="flex min-w-0 items-center gap-1.5 truncate">
                      <Loader2 size={11} className="shrink-0 animate-spin text-[var(--kx-primary)]" />
                      <span className="truncate">
                        Waiting on {runningSubagents.length}: {runningSubagents.map((r) => r.task.slice(0, 28)).join(", ")}
                      </span>
                    </span>
                    <button
                      onClick={() => runningSubagents.forEach((r) => void window.kx3.chats.stopSubagent(r.id))}
                      className="shrink-0 font-semibold text-red-300 hover:text-red-200"
                    >
                      Stop
                    </button>
                  </div>
                )}
              </div>
            )}

            {shouldVirtualize ? (
              <div style={{ height: rowVirtualizer.getTotalSize(), position: "relative", width: "100%" }}>
                {rowVirtualizer.getVirtualItems().map((vRow) => {
                  const m = messages[vRow.index];
                  const isLive = streamingDraft?.messageId === m.id;
                  return (
                    <div
                      key={m.id}
                      data-index={vRow.index}
                      ref={rowVirtualizer.measureElement}
                      style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${vRow.start}px)` }}
                    >
                      <MessageItem
                        message={m}
                        toolMeta={m.toolCallId ? toolCallMetaById.get(m.toolCallId) : undefined}
                        isStreaming={isLive}
                        streamContent={isLive ? streamingDraft.content : undefined}
                        streamReasoning={isLive ? streamingDraft.reasoning : undefined}
                        streamReasoningDurationMs={isLive ? streamingDraft.reasoningDurationMs : undefined}
                        streamToolCalls={isLive ? streamingDraft.toolCalls : undefined}
                        activeToolName={isLive ? streamingDraft.activeToolName : undefined}
                        onQuickSend={(txt) => void sendQuick(txt)}
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              messages.map((m) => {
                const isLive = streamingDraft?.messageId === m.id;
                const isFound = activeMatchMessageId === m.id;
                return (
                  <div
                    key={m.id}
                    data-msg-id={m.id}
                    className={isFound ? "rounded-2xl ring-1 ring-pink-400/70 bg-pink-500/[0.05] px-1.5 transition" : ""}
                  >
                    <MessageItem
                      message={m}
                      toolMeta={m.toolCallId ? toolCallMetaById.get(m.toolCallId) : undefined}
                      isStreaming={isLive}
                      streamContent={isLive ? streamingDraft.content : undefined}
                      streamReasoning={isLive ? streamingDraft.reasoning : undefined}
                      streamReasoningDurationMs={isLive ? streamingDraft.reasoningDurationMs : undefined}
                      streamToolCalls={isLive ? streamingDraft.toolCalls : undefined}
                      activeToolName={isLive ? streamingDraft.activeToolName : undefined}
                      onQuickSend={(txt) => void sendQuick(txt)}
                    />
                  </div>
                );
              })
            )}

            {syntheticLiveMessage && streamingDraft && (
              <MessageItem
                key={syntheticLiveMessage.id}
                message={syntheticLiveMessage}
                isStreaming
                streamContent={streamingDraft.content}
                streamReasoning={streamingDraft.reasoning}
                streamReasoningDurationMs={streamingDraft.reasoningDurationMs}
                streamToolCalls={streamingDraft.toolCalls}
                activeToolName={streamingDraft.activeToolName}
                onQuickSend={(txt) => void sendQuick(txt)}
              />
            )}

            {pendingApprovals.map((req) => (
              <ApprovalBanner key={req.id} req={req} />
            ))}
            {pendingAsks.map((req) => (
              <AskUserCard key={req.id} req={req} />
            ))}

            {!isBusy && messages.length > 0 && (
              <WorkSummaryCard
                messages={messages}
                revisions={revisions}
                subagents={activeSubagents}
                locale={locale}
              />
            )}
          </div>
        )}
      </div>

      {/* Floating Collapsible Task Pill (todo_write / Goal parts) */}
      <FloatingTaskPill
        messages={messages}
        goal={activeGoal}
        locale={locale}
        onOpenGoal={() => setGoalModalOpen(true)}
      />

      {/* Bottom orange completion indicator */}
      {!isBusy && completedInfo && messages.length > 0 && (
        <div className="mx-auto mb-1.5 w-full max-w-[980px] px-3">
          <div role="status" className="kx-done-bar flex items-center justify-between rounded-xl px-3 py-1.5 text-xs text-orange-100">
            <div className="flex items-center gap-2">
              <span className="kx-done-dot h-2 w-2 rounded-full" />
              <CheckCircle2 size={13} className="text-orange-400" />
              <span className="font-semibold text-orange-300">{locale === "en" ? "Done" : "Готово"}</span>
              {completedInfo.durationMs ? (
                <span className="font-mono text-[10.5px] text-orange-200/70">
                  {completedInfo.durationMs >= 60_000
                    ? `${Math.floor(completedInfo.durationMs / 60_000)}m ${Math.round((completedInfo.durationMs % 60_000) / 1000)}s`
                    : `${Math.max(1, Math.round(completedInfo.durationMs / 1000))}s`}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => activeChatId && dismissCompleted(activeChatId)}
              className="flex h-5 w-5 items-center justify-center rounded-md text-orange-200/70 transition hover:bg-orange-500/20 hover:text-orange-100"
              aria-label={locale === "en" ? "Dismiss" : "Закрыть"}
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Bottom Floating Composer */}
      <Composer />

      {/* Autonomous Goal Loop Modal (/goal) */}
      <GoalModal
        open={goalModalOpen}
        goal={activeGoal}
        locale={locale}
        onStart={async (inp) => {
          let target = activeChatId;
          if (!target) {
            const c = await startNewChat();
            target = c.id;
          }
          await window.kx3.chats.startGoal({
            chatId: target,
            text: inp.text,
            turnLimit: inp.turnLimit,
            checkCommand: inp.checkCommand || null,
            keepImproving: inp.keepImproving,
            incognito: chatFilter === "incognito",
            folderId: activeFolderId,
          });
          showToast(locale === "en" ? "Goal Loop started" : "Автономная цель запущена");
        }}
        onStop={(clear) => {
          if (activeChatId) void window.kx3.chats.stopGoal(activeChatId, clear);
        }}
        onClose={() => setGoalModalOpen(false)}
      />

      {/* InvokerKX3 Doctor Diagnostics Modal (/doctor) */}
      <DoctorModal report={doctorReport} locale={locale} onClose={() => setDoctorReport(null)} />
    </section>
  );
};
