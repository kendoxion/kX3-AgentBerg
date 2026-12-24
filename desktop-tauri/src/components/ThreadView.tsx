import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";
import {
  AlertCircle,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Copy,
  FileCode2,
  FolderOpen,
  Mic,
  MicOff,
  Paperclip,
  Play,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Square,
  Terminal as TerminalIcon,
  Wrench,
  X,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import { ProviderFormatIcon, shortModelLabel } from "@/components/ProviderIcons";
import type {
  AttachmentItem,
  MessageEntity,
  PermissionMode,
  ReasoningEffort,
  ToolCallItem,
} from "@/types";

marked.setOptions({
  gfm: true,
  breaks: true,
});

const PERMISSION_MODES: Array<{
  id: PermissionMode;
  label: string;
  desc: string;
  icon: typeof ShieldOff;
}> = [
  { id: "full_access", label: "Full access", desc: "Auto-approve all workspace tools & commands", icon: ShieldOff },
  { id: "accept_edits", label: "Accept edits", desc: "Auto-approve file edits, ask before shell", icon: ShieldCheck },
  { id: "ask", label: "Ask first", desc: "Require confirmation before edits & shell", icon: ShieldAlert },
  { id: "plan", label: "Plan (read-only)", desc: "Inspect & plan without modifying files", icon: Shield },
];

const EFFORT_OPTIONS: Array<{ id: ReasoningEffort; label: string }> = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
  { id: "xhigh", label: "XHigh" },
  { id: "max", label: "Max" },
];

function ToolCallCard({ tc }: { tc: ToolCallItem }) {
  const [open, setOpen] = useState(tc.status === "error");
  let summary = "";
  try {
    const parsed = JSON.parse(tc.arguments) as Record<string, unknown>;
    summary = String(
      parsed.path ?? parsed.file_path ?? parsed.command ?? parsed.query ?? parsed.pattern ?? "",
    );
  } catch {
    summary = tc.arguments.slice(0, 80);
  }

  const dotClass =
    tc.status === "running"
      ? "bg-primary animate-pulse"
      : tc.status === "error"
        ? "bg-red-500"
        : tc.status === "pending_approval"
          ? "bg-amber-400 animate-pulse"
          : "bg-emerald-400";

  return (
    <div className="my-1.5 overflow-hidden rounded-lg border border-border/80 bg-card/70">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] transition-colors hover:bg-white/[0.03]"
      >
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
        {tc.name.includes("command") || tc.name.includes("shell") ? (
          <TerminalIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : tc.name.includes("file") || tc.name.includes("diff") ? (
          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <Wrench className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
        <span className="font-mono font-medium text-foreground/90">{tc.name}</span>
        {summary && (
          <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-muted-foreground">
            {summary}
          </span>
        )}
        {(tc.addedLines != null || tc.removedLines != null) && (
          <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px]">
            {tc.addedLines ? <span className="text-emerald-400">+{tc.addedLines}</span> : null}
            {tc.removedLines ? <span className="text-red-400">-{tc.removedLines}</span> : null}
          </span>
        )}
        {tc.durationMs != null && (
          <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground/70">
            {tc.durationMs}ms
          </span>
        )}
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
      </button>

      {open && (
        <div className="space-y-2 border-t border-border/60 bg-black/40 px-3 py-2 font-mono text-[11.5px]">
          <div>
            <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground/70">
              Arguments
            </div>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap text-foreground/80">
              {tc.arguments}
            </pre>
          </div>
          {tc.output && (
            <div>
              <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground/70">
                Output
              </div>
              <pre className="max-h-60 overflow-auto whitespace-pre-wrap text-foreground/85">
                {tc.output}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ElapsedWorkingRow({ startedAt }: { startedAt: number }) {
  const [sec, setSec] = useState(() => Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
  useEffect(() => {
    const id = setInterval(() => {
      setSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [startedAt]);

  return (
    <div className="space-y-2 py-1">
      <div className="border-b border-white/[0.06] pb-1.5 text-[12px] text-muted-foreground tabular-nums">
        Working for {sec}s
      </div>
      <div className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
        <Brain className="h-3.5 w-3.5 animate-pulse text-muted-foreground" />
        <span>Thinking</span>
      </div>
    </div>
  );
}

function MessageBubble({
  msg,
  showReasoning,
  autoExpandReasoning,
  showTokens,
  resumedSession,
  onPreviewImage,
}: {
  msg: MessageEntity;
  showReasoning: boolean;
  autoExpandReasoning: boolean;
  showTokens: boolean;
  resumedSession: boolean;
  onPreviewImage: (src: string, name: string) => void;
}) {
  const [reasoningOpen, setReasoningOpen] = useState(autoExpandReasoning);
  const [copied, setCopied] = useState(false);

  const renderedHtml = useMemo(() => {
    if (!msg.content) return "";
    try {
      return marked.parse(msg.content) as string;
    } catch {
      return msg.content;
    }
  }, [msg.content]);

  const copyContent = () => {
    void navigator.clipboard.writeText(msg.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // User pill bubble matching Screenshots 1, 3, 4
  if (msg.role === "user") {
    const imgAttachments = msg.attachments.filter((a) => a.mimeType.startsWith("image/") && a.previewDataUrl);
    const otherAttachments = msg.attachments.filter((a) => !(a.mimeType.startsWith("image/") && a.previewDataUrl));
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%] rounded-2xl border border-white/[0.07] bg-[#27202b] px-3.5 py-2 text-[13.5px] text-foreground">
          {imgAttachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {imgAttachments.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onPreviewImage(a.previewDataUrl!, a.name)}
                  className="overflow-hidden rounded-xl border border-white/[0.12] bg-black/40 transition-transform hover:scale-[1.02]"
                >
                  <img
                    src={a.previewDataUrl}
                    alt={a.name}
                    className="max-h-48 max-w-[240px] object-cover"
                  />
                </button>
              ))}
            </div>
          )}
          {otherAttachments.length > 0 && (
            <div className="mb-1.5 flex flex-wrap gap-1.5">
              {otherAttachments.map((a) => (
                <span
                  key={a.id}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-black/30 px-2 py-0.5 text-[11px] text-muted-foreground"
                >
                  <Paperclip className="h-3 w-3" />
                  {a.name}
                </span>
              ))}
            </div>
          )}
          {msg.content && <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>}
        </div>
      </div>
    );
  }

  // Assistant turn matching Screenshots 1, 3, 4 timeline aesthetics
  return (
    <div className="group flex flex-col gap-1.5">
      {resumedSession && (
        <div className="flex items-center gap-2 text-[12px] text-muted-foreground/85">
          <span className="font-mono text-[10.5px] font-bold tracking-tight text-muted-foreground">KX3</span>
          <span>Resumed thread</span>
        </div>
      )}

      {/* Live Working for Xs + Thinking row matching Screenshot 1 */}
      {msg.status === "streaming" && !msg.content && msg.toolCalls.length === 0 && (
        <ElapsedWorkingRow startedAt={msg.createdAt} />
      )}

      {/* Interrupted state matching Screenshots 1 & 3 */}
      {msg.status === "cancelled" && (
        <div className="flex items-center gap-2 text-[12.5px]">
          <CircleDot className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="font-medium text-foreground/90">Run interrupted</span>
          <span className="text-muted-foreground">
            {msg.content ? "Run interrupted by user" : "Run interrupted before provider start"}
          </span>
        </div>
      )}

      {/* Reasoning trace */}
      {showReasoning && msg.reasoning && (
        <div className="overflow-hidden rounded-lg border border-border/70 bg-white/[0.02]">
          <button
            type="button"
            onClick={() => setReasoningOpen((v) => !v)}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-muted-foreground hover:text-foreground"
          >
            <Brain className="h-3.5 w-3.5" />
            <span>Thinking</span>
            <span className="ml-auto">
              {reasoningOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </span>
          </button>
          {reasoningOpen && (
            <div className="max-h-56 overflow-y-auto border-t border-border/60 px-3 py-2 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
              {msg.reasoning}
            </div>
          )}
        </div>
      )}

      {/* Structured Tool Calls */}
      {msg.toolCalls.length > 0 && (
        <div>
          {msg.toolCalls.map((tc) => (
            <ToolCallCard key={tc.id} tc={tc} />
          ))}
        </div>
      )}

      {/* Markdown body */}
      {msg.content && (
        <div
          className="kx3-prose"
          dangerouslySetInnerHTML={{ __html: renderedHtml }}
        />
      )}

      {msg.status === "error" && msg.errorText && (
        <div className="mt-1 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="break-all">{msg.errorText}</span>
        </div>
      )}

      {/* Footer telemetry & copy */}
      {msg.status === "complete" && msg.content && (
        <div className="mt-0.5 flex items-center gap-3 text-[11px] text-muted-foreground/75 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            onClick={copyContent}
            className="inline-flex items-center gap-1 hover:text-foreground"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
          {msg.modelId && <span className="font-mono">{shortModelLabel(msg.modelId)}</span>}
          {showTokens && (msg.promptTokens || msg.completionTokens) && (
            <span className="font-mono tabular-nums">
              {msg.promptTokens ?? 0} in · {msg.completionTokens ?? 0} out
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function ThreadView() {
  const settings = useAppStore((s) => s.settings);
  const projects = useAppStore((s) => s.projects);
  const threads = useAppStore((s) => s.threads);
  const activeThreadId = useAppStore((s) => s.activeThreadId);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const messagesByThread = useAppStore((s) => s.messagesByThread);
  const streamingThreadIds = useAppStore((s) => s.streamingThreadIds);
  const pendingApprovals = useAppStore((s) => s.pendingApprovals);
  const modelsByProvider = useAppStore((s) => s.modelsByProvider);
  const cliStatuses = useAppStore((s) => s.cliStatuses);

  const sendMessage = useAppStore((s) => s.sendMessage);
  const cancelGeneration = useAppStore((s) => s.cancelGeneration);
  const resolveApproval = useAppStore((s) => s.resolveApproval);
  const updateThread = useAppStore((s) => s.updateThread);
  const openSettings = useAppStore((s) => s.openSettings);
  const pickAndAddProject = useAppStore((s) => s.pickAndAddProject);
  const fetchModelsForProvider = useAppStore((s) => s.fetchModelsForProvider);
  const saveSettings = useAppStore((s) => s.saveSettings);
  const pushToast = useAppStore((s) => s.pushToast);

  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [permMenuOpen, setPermMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerProviderId, setPickerProviderId] = useState<string | null>(null);
  const [listeningVoice, setListeningVoice] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; name: string } | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? null;
  const activeProject = projects.find((p) => p.id === (activeThread?.projectId ?? activeProjectId)) ?? null;
  const messages = activeThreadId ? messagesByThread[activeThreadId] ?? [] : [];
  const isStreaming = Boolean(activeThreadId && streamingThreadIds[activeThreadId]);

  const allProviders = settings?.providers ?? [];

  const isProviderReady = useCallback(
    (p: (typeof allProviders)[number]) => {
      if (!p.enabled) return false;
      if (p.format === "CLAUDE_CLI" || p.format === "CODEX_CLI") {
        return cliStatuses[p.id]?.status === "ready";
      }
      return (
        p.apiKey.trim().length > 0 ||
        p.format === "LOCAL_OPENAI" ||
        /localhost|127\.0\.0\.1/.test(p.baseUrl)
      );
    },
    [cliStatuses],
  );

  const readyProviders = useMemo(
    () => allProviders.filter(isProviderReady),
    [allProviders, isProviderReady],
  );

  const activeProvider = useMemo(() => {
    if (!settings) return null;
    const pid = activeThread?.providerId ?? settings.activeProviderId;
    return (
      allProviders.find((p) => p.id === pid) ??
      readyProviders[0] ??
      allProviders[0] ??
      null
    );
  }, [settings, activeThread, allProviders, readyProviders]);

  const activeModelId =
    activeThread?.modelId ?? settings?.activeModelId ?? activeProvider?.defaultModel ?? null;

  const currentEffort: ReasoningEffort =
    activeThread?.reasoningEffort ?? settings?.chat.defaultReasoningEffort ?? "low";
  const effortLabel = EFFORT_OPTIONS.find((e) => e.id === currentEffort)?.label ?? "Low";

  const hasProviderReady = readyProviders.length > 0;
  const currentPerm = activeThread?.permissionMode ?? settings?.chat.defaultPermissionMode ?? "full_access";
  const permMeta = PERMISSION_MODES.find((m) => m.id === currentPerm) ?? PERMISSION_MODES[0];
  const PermIcon = permMeta.icon;

  const threadApprovals = Object.values(pendingApprovals).filter(
    (a) => a.threadId === activeThreadId,
  );

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, messages[messages.length - 1]?.content]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(200, Math.max(48, el.scrollHeight))}px`;
  }, [input]);

  const ingestImageFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) return;
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("Failed to read image"));
        reader.readAsDataURL(file);
      });
      if (!dataUrl) return;
      try {
        const saved = await tauriBridge.chat.saveClipboardImage(
          dataUrl,
          file.type || "image/png",
          file.name || undefined,
        );
        setAttachments((prev) => [...prev, saved]);
      } catch (err) {
        pushToast("Image attach error", String(err), "error");
      }
    },
    [pushToast],
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void ingestImageFile(blob);
          }
        }
      }
    },
    [ingestImageFile],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      for (const f of Array.from(e.dataTransfer.files ?? [])) {
        if (f.type.startsWith("image/")) void ingestImageFile(f);
      }
    },
    [ingestImageFile],
  );

  const handlePickAttachments = async () => {
    try {
      const picked = await tauriBridge.chat.pickAttachments();
      if (picked.length > 0) setAttachments((prev) => [...prev, ...picked]);
    } catch (err) {
      pushToast("Attachment error", String(err), "error");
    }
  };

  const handleSubmit = async () => {
    if (isStreaming) {
      await cancelGeneration();
      return;
    }
    if (!hasProviderReady) {
      openSettings("providers");
      return;
    }
    if (!input.trim() && attachments.length === 0) return;
    const text = input;
    const files = attachments;
    setInput("");
    setAttachments([]);
    await sendMessage(text, files);
  };

  const toggleVoice = () => {
    if (listeningVoice) {
      recognitionRef.current?.stop();
      setListeningVoice(false);
      return;
    }
    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ??
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    if (!SpeechRec) {
      pushToast("Voice input", "Web Speech API is unavailable in this WebView.", "info");
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rec = new (SpeechRec as any)();
    rec.lang = settings?.voice.language || "ru-RU";
    rec.interimResults = false;
    rec.onresult = (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
      const text = e.results[0]?.[0]?.transcript ?? "";
      if (text) setInput((prev) => (prev ? `${prev} ${text}` : text));
    };
    rec.onerror = () => setListeningVoice(false);
    rec.onend = () => setListeningVoice(false);
    recognitionRef.current = rec;
    setListeningVoice(true);
    rec.start();
  };

  const openUnifiedPicker = () => {
    const next = !pickerOpen;
    setPickerOpen(next);
    if (next) {
      const targetPid = activeProvider?.id ?? allProviders[0]?.id ?? null;
      setPickerProviderId(targetPid);
      if (targetPid) void fetchModelsForProvider(targetPid);
    }
  };

  const switchPickerProvider = (pid: string) => {
    setPickerProviderId(pid);
    void fetchModelsForProvider(pid);
  };

  const selectProviderAndModel = async (providerId: string, modelId: string) => {
    setPickerOpen(false);
    if (activeThread) {
      await updateThread(activeThread.id, { providerId, modelId });
    }
    if (settings) {
      const next = structuredClone(settings);
      next.activeProviderId = providerId;
      next.activeModelId = modelId;
      next.newThreads.model = `${providerId}::${modelId}`;
      const p = next.providers.find((x) => x.id === providerId);
      if (p && !p.enabled) p.enabled = true;
      await saveSettings(next);
    }
  };

  const selectEffort = async (effort: ReasoningEffort) => {
    if (activeThread) {
      await updateThread(activeThread.id, { reasoningEffort: effort });
    }
    if (settings) {
      await saveSettings({
        ...settings,
        chat: { ...settings.chat, defaultReasoningEffort: effort },
      });
    }
  };

  const inspectedProvider =
    allProviders.find((p) => p.id === (pickerProviderId ?? activeProvider?.id)) ?? allProviders[0] ?? null;
  const inspectedModels = inspectedProvider
    ? modelsByProvider[inspectedProvider.id] ?? [
        { id: inspectedProvider.defaultModel, name: inspectedProvider.defaultModel, providerId: inspectedProvider.id },
      ]
    : [];

  const composerElement = (
    <div
      className="w-full max-w-[690px]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <div
        data-slot="composer-host"
        className={`relative rounded-2xl border bg-composer transition-colors ${
          dragOver
            ? "border-primary ring-2 ring-primary/30"
            : "border-white/[0.09] focus-within:border-white/[0.18]"
        }`}
      >
        {/* Attached image thumbnails & files */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-3.5 pt-3 pb-2.5">
            {attachments.map((a) =>
              a.mimeType.startsWith("image/") && a.previewDataUrl ? (
                <div
                  key={a.id}
                  className="group relative h-14 w-14 overflow-hidden rounded-xl border border-white/[0.14] bg-black/40"
                >
                  <img
                    src={a.previewDataUrl}
                    alt={a.name}
                    onClick={() => setLightbox({ src: a.previewDataUrl!, name: a.name })}
                    className="h-full w-full cursor-pointer object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setAttachments((list) => list.filter((x) => x.id !== a.id))}
                    className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/80 text-white opacity-0 transition-opacity group-hover:opacity-100"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              ) : (
                <span
                  key={a.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white/[0.04] px-2.5 py-1 text-[11.5px] text-foreground/90"
                >
                  <Paperclip className="h-3 w-3 text-muted-foreground" />
                  <span className="max-w-[160px] truncate">{a.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((list) => list.filter((x) => x.id !== a.id))}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ),
            )}
          </div>
        )}

        <textarea
          ref={textareaRef}
          value={input}
          onPaste={handlePaste}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            const enterToSend = settings?.chat.enterToSend ?? true;
            if (e.key === "Enter" && !e.shiftKey && enterToSend) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder="Ask anything. @ files, $ skills, / commands"
          rows={2}
          className="w-full resize-none bg-transparent px-4 pt-3.5 pb-1.5 text-[13.5px] text-foreground placeholder:text-muted-foreground/70 outline-none"
        />

        {/* Exact T3 Code Composer bottom bar matching Screenshot 4 */}
        <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handlePickAttachments()}
              title="Attach files or images (Ctrl+V / Drag & Drop also works)"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-foreground"
            >
              <Paperclip className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Unified Provider + Model + Effort switcher right where the model sits (Screenshot 4) */}
            <div className="relative">
              <button
                type="button"
                onClick={openUnifiedPicker}
                title="Switch provider, model, and reasoning effort"
                className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] text-foreground/90 transition-colors hover:bg-white/[0.07]"
              >
                <ProviderFormatIcon format={activeProvider?.format} className="h-3.5 w-3.5 shrink-0" />
                <span className="font-medium">
                  {activeModelId ? shortModelLabel(activeModelId) : activeProvider?.name ?? "Select provider"}
                </span>
                <span className="text-muted-foreground">{effortLabel}</span>
              </button>

              {pickerOpen && (
                <div className="absolute bottom-9 right-0 z-50 w-[360px] overflow-hidden rounded-xl border border-white/[0.12] bg-popover shadow-[0_18px_50px_rgba(0,0,0,0.75)]">
                  {/* Provider switcher row */}
                  <div className="border-b border-white/[0.07] bg-black/20 p-2">
                    <div className="mb-1.5 px-1 text-[10.5px] font-medium text-muted-foreground">
                      Provider
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {allProviders.map((prov) => {
                        const ready = isProviderReady(prov);
                        const selected = prov.id === inspectedProvider?.id;
                        return (
                          <button
                            key={prov.id}
                            type="button"
                            onClick={() => switchPickerProvider(prov.id)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11.5px] transition-colors ${
                              selected
                                ? "border-primary/70 bg-primary/15 text-foreground font-medium"
                                : "border-white/[0.08] bg-white/[0.03] text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                ready ? "bg-emerald-400" : "bg-white/25"
                              }`}
                            />
                            <ProviderFormatIcon format={prov.format} className="h-3 w-3" />
                            <span>{prov.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Models for selected provider */}
                  <div className="max-h-56 overflow-y-auto p-1.5">
                    {inspectedProvider && !isProviderReady(inspectedProvider) && (
                      <div className="mb-1.5 flex items-center justify-between rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-2.5 py-1.5 text-[11.5px] text-amber-200">
                        <span>
                          {inspectedProvider.format === "CLAUDE_CLI" || inspectedProvider.format === "CODEX_CLI"
                            ? `${inspectedProvider.name} needs Sign in or Install`
                            : `${inspectedProvider.name} needs an API key`}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setPickerOpen(false);
                            openSettings("providers");
                          }}
                          className="font-medium text-primary hover:underline"
                        >
                          Configure
                        </button>
                      </div>
                    )}

                    {inspectedModels.map((m) => {
                      const isCur =
                        activeProvider?.id === inspectedProvider?.id && activeModelId === m.id;
                      return (
                        <button
                          key={`${inspectedProvider?.id}:${m.id}`}
                          type="button"
                          onClick={() =>
                            inspectedProvider && void selectProviderAndModel(inspectedProvider.id, m.id)
                          }
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                            isCur
                              ? "bg-white/[0.09] text-foreground"
                              : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-foreground/90">
                              {shortModelLabel(m.id)}
                            </div>
                            <div className="truncate font-mono text-[10.5px] text-muted-foreground/75">
                              {m.id}
                            </div>
                          </div>
                          {isCur && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                        </button>
                      );
                    })}
                  </div>

                  {/* Reasoning Effort selector row */}
                  <div className="border-t border-white/[0.07] bg-black/20 p-2">
                    <div className="mb-1.5 flex items-center justify-between px-1">
                      <span className="text-[10.5px] font-medium text-muted-foreground">
                        Reasoning effort
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPickerOpen(false);
                          openSettings("providers");
                        }}
                        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        <Settings className="h-3 w-3" />
                        <span>Providers</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {EFFORT_OPTIONS.map((ef) => (
                        <button
                          key={ef.id}
                          type="button"
                          onClick={() => void selectEffort(ef.id)}
                          className={`rounded-md py-1 text-[11px] transition-colors ${
                            currentEffort === ef.id
                              ? "bg-primary font-medium text-white"
                              : "bg-white/[0.04] text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
                          }`}
                        >
                          {ef.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Mic button */}
            <button
              type="button"
              onClick={toggleVoice}
              title={listeningVoice ? "Stop voice input" : "Voice input"}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                listeningVoice
                  ? "bg-red-500/20 text-red-400"
                  : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
              }`}
            >
              {listeningVoice ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            </button>

            {/* Circular violet-plum Play / Stop orb matching Screenshot 4 */}
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={!isStreaming && hasProviderReady && !input.trim() && attachments.length === 0}
              title={isStreaming ? "Stop generating" : "Send message"}
              className="kx3-send-orb flex h-8 w-8 items-center justify-center rounded-full text-white transition-all"
            >
              {isStreaming ? (
                <Square className="h-3 w-3 fill-current" />
              ) : (
                <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Below-composer right-aligned permission selector */}
      {messages.length === 0 && (
        <div className="relative mt-2 flex items-center justify-end px-1">
          <button
            type="button"
            onClick={() => setPermMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11.5px] text-muted-foreground transition-colors hover:bg-white/[0.05] hover:text-foreground"
          >
            <PermIcon className="h-3.5 w-3.5" />
            <span>{permMeta.label}</span>
          </button>

          {permMenuOpen && (
            <div className="absolute bottom-8 right-0 z-40 w-64 rounded-xl border border-border bg-popover p-1.5 shadow-2xl">
              {PERMISSION_MODES.map((pm) => {
                const Icon = pm.icon;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => {
                      setPermMenuOpen(false);
                      if (activeThread) void updateThread(activeThread.id, { permissionMode: pm.id });
                    }}
                    className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      currentPerm === pm.id
                        ? "bg-white/[0.08] text-foreground"
                        : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
                    }`}
                  >
                    <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-medium text-foreground">{pm.label}</div>
                      <div className="text-[11px] text-muted-foreground">{pm.desc}</div>
                    </div>
                    {currentPerm === pm.id && <Check className="mt-0.5 h-3.5 w-3.5 text-primary" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );

  const lightboxModal = lightbox && (
    <div
      onClick={() => setLightbox(null)}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-6 backdrop-blur-sm"
    >
      <div className="relative max-h-[90vh] max-w-[90vw]" onClick={(e) => e.stopPropagation()}>
        <img
          src={lightbox.src}
          alt={lightbox.name}
          className="max-h-[85vh] max-w-[88vw] rounded-2xl border border-white/15 shadow-2xl"
        />
        <button
          type="button"
          onClick={() => setLightbox(null)}
          className="absolute -right-3 -top-3 flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/90 text-white hover:bg-white/20"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );

  // Clean, pure T3 Code Nightly empty state — ZERO 3D background clutter
  if (messages.length === 0) {
    return (
      <div
        onPaste={handlePaste}
        className="flex min-h-0 flex-1 flex-col items-center justify-center bg-background px-6 pb-16"
      >
        <h1 className="mb-1.5 text-center text-[28px] font-medium tracking-tight text-foreground">
          What should we build?
        </h1>
        <button
          type="button"
          onClick={() => void pickAndAddProject()}
          title="Click to select or switch workspace folder"
          className="mb-7 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13px] font-medium text-foreground/80 transition-colors hover:bg-white/[0.06] hover:text-foreground"
        >
          <span>{activeProject?.name ?? "agentkx3-workspace"}</span>
          <FolderOpen className="h-3.5 w-3.5 text-muted-foreground" />
        </button>

        {composerElement}
        {lightboxModal}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {/* Scrollable Message Timeline matching Screenshots 1, 3, 4 */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto flex max-w-[740px] flex-col gap-4">
          {messages.map((m, idx) => (
            <MessageBubble
              key={m.id}
              msg={m}
              showReasoning={settings?.chat.showReasoning ?? true}
              autoExpandReasoning={settings?.chat.autoExpandReasoning ?? false}
              showTokens={settings?.chat.showTokenUsage ?? true}
              resumedSession={Boolean(activeThread?.nativeSessionId && m.role === "assistant" && idx > 1)}
              onPreviewImage={(src, name) => setLightbox({ src, name })}
            />
          ))}

          {/* Interactive Tool Approval Banner */}
          {threadApprovals.map((req) => (
            <div
              key={req.approvalId}
              className="rounded-xl border border-amber-500/35 bg-amber-500/[0.07] p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[12.5px] font-medium text-amber-200">
                  <ShieldAlert className="h-4 w-4 text-amber-400" />
                  <span>Approval required: {req.toolName}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void resolveApproval(req.approvalId, false)}
                    className="rounded-lg border border-border bg-card px-3 py-1 text-[12px] text-foreground hover:bg-white/10"
                  >
                    Deny
                  </button>
                  <button
                    type="button"
                    onClick={() => void resolveApproval(req.approvalId, true)}
                    className="rounded-lg bg-primary px-3 py-1 text-[12px] font-medium text-white hover:opacity-90"
                  >
                    Approve
                  </button>
                </div>
              </div>
              <pre className="mt-2 max-h-32 overflow-auto rounded-lg bg-black/50 p-2 font-mono text-[11px] text-muted-foreground">
                {req.summary || req.arguments}
              </pre>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Docked Composer matching Screenshot 4 */}
      <div className="flex shrink-0 justify-center px-6 pb-4 pt-2">
        {composerElement}
      </div>
      {lightboxModal}
    </div>
  );
}
