import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";
import {
  AlertCircle,
  ArrowUp,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Copy,
  FileCode2,
  Mic,
  MicOff,
  Package,
  Paperclip,
  Plug,
  PlugZap,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { tauriBridge } from "@/transport/tauriBridge";
import { ProviderFormatIcon, shortModelLabel } from "@/components/ProviderIcons";
import {
  ModelPickerPopover,
  PERMISSION_OPTIONS,
  REASONING_LEVELS,
} from "@/components/ModelPickerPopover";
import { ProjectExtensionsEditor } from "@/components/ProjectExtensionsEditor";
import { LiveStepsAndAskUserBar } from "@/components/AntigravityAndRemotePanels";
import type {
  AttachmentItem,
  MessageEntity,
  PermissionMode,
  ReasoningEffort,
  SpeedMode,
  ToolCallItem,
  WorkspaceFileMatch,
} from "@/types";

marked.setOptions({
  gfm: true,
  breaks: true,
});

/** Lightweight LaTeX math formatter when Appearance -> Render math is enabled */
function formatLatexMath(md: string): string {
  // Replace display math \[...\] and $$...$$ outside fenced code blocks
  const segments = md.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((seg, i) => {
      if (i % 2 === 1) return seg;
      let out = seg
        .replace(/\\\[([\s\S]+?)\\\]/g, (_m, expr: string) => `<div class="kx3-math-block">${prettyTex(expr)}</div>`)
        .replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => `<div class="kx3-math-block">${prettyTex(expr)}</div>`)
        .replace(/(^|[^\w\\])\$([^\n$]{1,160}?)\$(?!\w)/g, (_m, pre: string, expr: string) => `${pre}<span class="kx3-math-inline">${prettyTex(expr)}</span>`);
      return out;
    })
    .join("");
}

function prettyTex(raw: string): string {
  return raw
    .trim()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "($1)/($2)")
    .replace(/\\sqrt\{([^}]+)\}/g, "√($1)")
    .replace(/\\sum/g, "∑")
    .replace(/\\prod/g, "∏")
    .replace(/\\int/g, "∫")
    .replace(/\\infty/g, "∞")
    .replace(/\\pi/g, "π")
    .replace(/\\alpha/g, "α")
    .replace(/\\beta/g, "β")
    .replace(/\\gamma/g, "γ")
    .replace(/\\delta/g, "δ")
    .replace(/\\theta/g, "θ")
    .replace(/\\lambda/g, "λ")
    .replace(/\\sigma/g, "σ")
    .replace(/\\omega/g, "ω")
    .replace(/\\pm/g, "±")
    .replace(/\\times/g, "×")
    .replace(/\\cdot/g, "·")
    .replace(/\\leq/g, "≤")
    .replace(/\\geq/g, "≥")
    .replace(/\\neq/g, "≠")
    .replace(/\\approx/g, "≈")
    .replace(/\\to|\\rightarrow/g, "→")
    .replace(/\^\{([^}]+)\}/g, "<sup>$1</sup>")
    .replace(/\^([0-9a-zA-Z])/g, "<sup>$1</sup>")
    .replace(/_\{([^}]+)\}/g, "<sub>$1</sub>")
    .replace(/_([0-9a-zA-Z])/g, "<sub>$1</sub>");
}

function EffortBars({ effort }: { effort: ReasoningEffort }) {
  const rankMap: Record<ReasoningEffort, number> = {
    none: 0,
    low: 1,
    medium: 2,
    high: 3,
    xhigh: 4,
    max: 4,
    ultra: 4,
    persistent: 4,
  };
  const filled = rankMap[effort] ?? 1;
  return (
    <span className="inline-flex items-end gap-[2px] h-3" aria-label={`Reasoning effort: ${effort}`}>
      {[1, 2, 3, 4].map((lvl) => (
        <span
          key={lvl}
          style={{ height: `${4 + lvl * 2}px` }}
          className={`w-[2.5px] rounded-[1px] transition-colors ${
            lvl <= filled
              ? effort === "ultra" || effort === "persistent"
                ? "bg-primary"
                : "bg-foreground/85"
              : "bg-white/20"
          }`}
        />
      ))}
    </span>
  );
}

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
    <div
      className={`my-1.5 overflow-hidden rounded-lg border border-border/80 bg-card/70 ${
        tc.status === "running" ? "kx3-tool-shine" : ""
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] transition-colors hover:bg-white/[0.03]"
      >
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
        {tc.name.startsWith("mcp") ? (
          <Plug className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
        ) : tc.name.startsWith("skill") ? (
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
        ) : tc.name.startsWith("plugin") ? (
          <Package className="h-3.5 w-3.5 shrink-0 text-sky-400" />
        ) : tc.name.includes("command") || tc.name.includes("shell") ? (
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
  renderMath,
  resumedSession,
  onPreviewImage,
  onOpenLink,
}: {
  msg: MessageEntity;
  showReasoning: boolean;
  autoExpandReasoning: boolean;
  showTokens: boolean;
  renderMath: boolean;
  resumedSession: boolean;
  onPreviewImage: (src: string, name: string) => void;
  onOpenLink: (href: string) => void;
}) {
  const [reasoningOpen, setReasoningOpen] = useState(autoExpandReasoning);
  const [copied, setCopied] = useState(false);

  const renderedHtml = useMemo(() => {
    if (!msg.content) return "";
    try {
      const source = renderMath ? formatLatexMath(msg.content) : msg.content;
      return marked.parse(source) as string;
    } catch {
      return msg.content;
    }
  }, [msg.content, renderMath]);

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

      {/* Markdown body — intercepts http(s) AND file:///...#L10-L20 links cleanly */}
      {msg.content && (
        <div
          className="kx3-prose"
          onClick={(e) => {
            const anchor = (e.target as HTMLElement | null)?.closest("a");
            if (!anchor) return;
            const href = anchor.getAttribute("href");
            if (href && (href.startsWith("http://") || href.startsWith("https://") || href.startsWith("file:///"))) {
              e.preventDefault();
              onOpenLink(href);
            }
          }}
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
  const skills = useAppStore((s) => s.skills);
  const mcpServers = useAppStore((s) => s.mcpServers);

  const sendMessage = useAppStore((s) => s.sendMessage);
  const cancelGeneration = useAppStore((s) => s.cancelGeneration);
  const resolveApproval = useAppStore((s) => s.resolveApproval);
  const updateThread = useAppStore((s) => s.updateThread);
  const openSettings = useAppStore((s) => s.openSettings);
  const pickAndAddProject = useAppStore((s) => s.pickAndAddProject);
  const fetchModelsForProvider = useAppStore((s) => s.fetchModelsForProvider);
  const saveSettings = useAppStore((s) => s.saveSettings);
  const refreshExtensions = useAppStore((s) => s.refreshExtensions);
  const draftsByThread = useAppStore((s) => s.draftsByThread);
  const setThreadDraft = useAppStore((s) => s.setThreadDraft);
  const openInAppBrowser = useAppStore((s) => s.openInAppBrowser);
  const projectExtensions = useAppStore((s) => s.projectExtensions);
  const compactActiveThread = useAppStore((s) => s.compactActiveThread);
  const setRightPanel = useAppStore((s) => s.setRightPanel);
  const pushToast = useAppStore((s) => s.pushToast);

  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [permMenuOpen, setPermMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mcpPopoverOpen, setMcpPopoverOpen] = useState(false);
  const [projectSkillsOpen, setProjectSkillsOpen] = useState(false);
  const [mcpQuickBusy, setMcpQuickBusy] = useState<string | null>(null);
  const [listeningVoice, setListeningVoice] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; name: string } | null>(null);
  const [fileSuggestions, setFileSuggestions] = useState<WorkspaceFileMatch[]>([]);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");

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
  const effortLabel = REASONING_LEVELS.find((e) => e.id === currentEffort)?.shortLabel ?? "Low";
  const effortDisplay = settings?.appearance.effortDisplay ?? "word";
  const speedMode: SpeedMode = settings?.chat.speedMode ?? "standard";

  // Sync per-thread draft text when switching threads (drives Sidebar amber draft pen icon)
  useEffect(() => {
    if (!activeThreadId) return;
    setInput(draftsByThread[activeThreadId] ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThreadId]);

  const hasProviderReady = readyProviders.length > 0;
  const currentPerm = activeThread?.permissionMode ?? settings?.chat.defaultPermissionMode ?? "full_access";
  const permMeta = PERMISSION_OPTIONS.find((m) => m.id === currentPerm) ?? PERMISSION_OPTIONS[0];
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

  const isLocalExtensionIntent = (raw: string) => {
    const low = raw.trim().toLowerCase();
    return low.startsWith("/mcp ") || low === "/mcp" || low.startsWith("/skill") || low.startsWith("/plugin");
  };

  const handleSubmit = async () => {
    if (isStreaming) {
      await cancelGeneration();
      return;
    }
    const isDirectExt = isLocalExtensionIntent(input);
    if (!hasProviderReady && !isDirectExt) {
      openSettings("providers");
      return;
    }
    if (!input.trim() && attachments.length === 0) return;
    const text = input;
    const files = attachments;
    setInput("");
    if (activeThreadId) setThreadDraft(activeThreadId, "");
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
    if (next && activeProvider) {
      void fetchModelsForProvider(activeProvider.id);
    }
  };

  const selectProviderAndModel = useCallback(
    async (providerId: string, modelId: string) => {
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
    },
    [activeThread, settings, updateThread, saveSettings],
  );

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

  const selectSpeedMode = async (mode: SpeedMode) => {
    if (!settings) return;
    await saveSettings({
      ...settings,
      chat: { ...settings.chat, speedMode: mode },
    });
  };

  const selectPermissionMode = async (mode: PermissionMode) => {
    if (activeThread) {
      await updateThread(activeThread.id, { permissionMode: mode });
    }
    if (settings) {
      await saveSettings({
        ...settings,
        chat: { ...settings.chat, defaultPermissionMode: mode },
        newThreads: { ...settings.newThreads, permissions: mode },
      });
    }
  };

  // Live Ctrl+1 .. Ctrl+4 quick model switching matching the menu shortcut badges
  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (!["1", "2", "3", "4"].includes(e.key)) return;
      if (!activeProvider) return;
      const list = modelsByProvider[activeProvider.id];
      const idx = Number(e.key) - 1;
      const target = list?.[idx];
      if (!target) return;
      e.preventDefault();
      void selectProviderAndModel(activeProvider.id, target.id);
      pushToast("Model switched", `${target.name || target.id} (Ctrl+${e.key})`, "info");
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [activeProvider, modelsByProvider, selectProviderAndModel, pushToast]);

  // Interactive `@` workspace files, `$` Skills & `/` Slash Commands autocomplete
  const atFileMatch = /(?:^|\s)@([^\s]*)$/.exec(input);
  const atQuery = atFileMatch?.[1] ?? null;

  useEffect(() => {
    if (atQuery === null || !activeProject?.path) {
      setFileSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void tauriBridge.files
        .searchFiles(activeProject.path, atQuery, 8)
        .then((hits) => {
          if (!cancelled) setFileSuggestions(hits);
        })
        .catch(() => {
          if (!cancelled) setFileSuggestions([]);
        });
    }, 90);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [atQuery, activeProject?.path]);

  // Ctrl+F Find in Chat shortcut
  useEffect(() => {
    const onFindKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && messages.length > 0) {
        e.preventDefault();
        setFindOpen(true);
      } else if (e.key === "Escape" && findOpen) {
        setFindOpen(false);
        setFindQuery("");
      }
    };
    window.addEventListener("keydown", onFindKey);
    return () => window.removeEventListener("keydown", onFindKey);
  }, [messages.length, findOpen]);

  const applyFileSuggestion = (hit: WorkspaceFileMatch) => {
    setInput((prev) => prev.replace(/@([^\s]*)$/, `@${hit.relPath} `));
    setFileSuggestions([]);
    textareaRef.current?.focus();
  };

function inferModelContextWindow(
  modelId: string | null | undefined,
  catalogWindow?: number,
  overrides?: Record<string, number>,
): number {
  const id = (modelId ?? "").trim();
  const low = id.toLowerCase();
  if (overrides) {
    const custom = overrides[id] ?? overrides[low];
    if (custom && custom >= 16_000) return custom;
  }
  if (catalogWindow && catalogWindow >= 16_000) return catalogWindow;
  if (
    low.includes("gpt-6.3") ||
    low.includes("gpt-6.2") ||
    low.includes("gpt-6.1") ||
    low.includes("gpt-5.4") ||
    low.includes("gpt-4.1")
  ) {
    return 1_050_000;
  }
  if (
    low.includes("claude-opus-5") ||
    low.includes("claude-sonnet-5") ||
    low.includes("claude-fable-5") ||
    low.includes("claude-haiku-5") ||
    low.includes("claude-opus-4-6") ||
    low.includes("claude-sonnet-4-6") ||
    low.includes("claude-sonnet-4-5") ||
    low.includes("claude-sonnet-4") ||
    low.includes("gemini-4") ||
    low.includes("gemini-3") ||
    low.includes("gemini-2.5") ||
    low.includes("gemini-2.0") ||
    low.includes("gemini-1.5") ||
    low.includes("deepseek-v4") ||
    low.includes("deepseek-flash")
  ) {
    return 1_000_000;
  }
  if (low.includes("gpt-5.3") || low.includes("gpt-5.6") || low.includes("codex")) return 400_000;
  if (low.includes("gpt-6-luna") || low.includes("o3") || low.includes("o4")) return 256_000;
  return 200_000;
}

function formatTokenShort(tokens: number): string {
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return Number.isInteger(m) ? `${m}M` : `${m.toFixed(2).replace(/\.?0+$/, "")}M`;
  }
  if (tokens >= 1000) {
    const k = tokens / 1000;
    return k >= 100 ? `${Math.round(k)}k` : `${k.toFixed(1)}k`;
  }
  return String(tokens);
}

  const threadTotalTokens = useMemo(
    () =>
      messages.reduce(
        (acc, m) => acc + (m.promptTokens ?? 0) + (m.completionTokens ?? 0),
        0,
      ),
    [messages],
  );
  const activeModelCatalogWindow = useMemo(() => {
    if (!activeProvider || !activeModelId) return undefined;
    return modelsByProvider[activeProvider.id]?.find((m) => m.id === activeModelId)?.contextWindow;
  }, [activeProvider, activeModelId, modelsByProvider]);

  const contextLimit = useMemo(
    () =>
      inferModelContextWindow(
        activeModelId,
        activeModelCatalogWindow,
        settings?.chat.modelContextWindows,
      ),
    [activeModelId, activeModelCatalogWindow, settings?.chat.modelContextWindows],
  );
  const contextPct = Math.min(100, Math.round((threadTotalTokens / contextLimit) * 100));
  const chatWidthMode = settings?.chat.chatWidth ?? "wide";
  const composerMaxWidthClass =
    chatWidthMode === "full"
      ? "max-w-full"
      : chatWidthMode === "standard"
        ? "max-w-[760px]"
        : "max-w-[1040px]";
  const timelineMaxWidthClass =
    chatWidthMode === "full"
      ? "max-w-full"
      : chatWidthMode === "standard"
        ? "max-w-[780px]"
        : "max-w-[1120px]";
  const activeProjectExt = activeProject ? projectExtensions[activeProject.id] : undefined;
  const orchestratorMode = settings?.chat.orchestratorMode ?? "standard";

  const dollarMatch = /(?:^|\s)\$([a-zA-Z0-9_-]*)$/.exec(input);
  const skillSuggestions = useMemo(() => {
    if (!dollarMatch) return [];
    const q = dollarMatch[1].toLowerCase();
    return skills
      .filter((s) => s.enabled && (!q || s.id.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)))
      .slice(0, 7);
  }, [dollarMatch?.[1], skills]);

  const SLASH_COMMANDS = useMemo(
    () => [
      { cmd: "/plan ", desc: "Create an Antigravity implementation_plan.md artifact with Proceed approval" },
      { cmd: "/goal ", desc: "Autonomous long-running goal loop with live step checklist" },
      { cmd: "/compact", desc: "Compact older messages to free context window" },
      { cmd: "/teamwork ", desc: "Coordinate parallel subagent swarm across modules" },
      { cmd: "/review ", desc: "Audit diffs for regressions, edge cases, and tests" },
      { cmd: "/schedule ", desc: "Create a timed or recurring cron task" },
      { cmd: "/remote", desc: "Show Rust Mobile Remote server & pairing info" },
      { cmd: "/mcp list", desc: "Show configured & live MCP servers and tools" },
      { cmd: "/mcp connect context7", desc: "Connect Context7 live documentation MCP" },
      { cmd: "/skills", desc: "List all active Antigravity & KX3 skills" },
      { cmd: "/plugins", desc: "List installed plugins and bundles" },
    ],
    [],
  );

  const slashSuggestions = useMemo(() => {
    if (!input.startsWith("/") || input.includes("\n")) return [];
    const q = input.toLowerCase();
    return SLASH_COMMANDS.filter((c) => c.cmd.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q)).slice(0, 6);
  }, [input, SLASH_COMMANDS]);

  const connectedMcpServers = mcpServers.filter((s) => s.status === "connected");
  const connectedMcpTools = connectedMcpServers.reduce((acc, s) => acc + s.tools.length, 0);

  const applySkillSuggestion = (skillId: string) => {
    setInput((prev) => prev.replace(/\$([a-zA-Z0-9_-]*)$/, `$${skillId} `));
    textareaRef.current?.focus();
  };

  const composerElement = (
    <div
      className={`w-full ${composerMaxWidthClass}`}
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
        {/* Interactive `@` Workspace File Autocomplete Popover */}
        {fileSuggestions.length > 0 && (
          <div className="absolute bottom-full left-0 right-0 z-50 mb-2 overflow-hidden rounded-xl border border-white/[0.12] bg-popover p-1.5 shadow-[0_18px_50px_rgba(0,0,0,0.75)]">
            <div className="mb-1 flex items-center justify-between px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <FileCode2 className="h-3 w-3 text-emerald-400" />
                <span>Workspace Files (@ mention)</span>
              </span>
              <span>Click to insert</span>
            </div>
            {fileSuggestions.map((f) => (
              <button
                key={f.fullPath}
                type="button"
                onClick={() => applyFileSuggestion(f)}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.06]"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">
                  @{f.relPath}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                  {f.size < 1024 ? `${f.size}B` : `${(f.size / 1024).toFixed(1)}KB`}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Interactive `$` Skills Autocomplete Popover */}
        {fileSuggestions.length === 0 && skillSuggestions.length > 0 && (
          <div className="absolute bottom-full left-0 right-0 z-50 mb-2 overflow-hidden rounded-xl border border-white/[0.12] bg-popover p-1.5 shadow-[0_18px_50px_rgba(0,0,0,0.75)]">
            <div className="mb-1 flex items-center justify-between px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3 w-3 text-primary" />
                <span>Skills ($ trigger)</span>
              </span>
              <span>Click to insert</span>
            </div>
            {skillSuggestions.map((sk) => (
              <button
                key={`${sk.source}:${sk.id}`}
                type="button"
                onClick={() => applySkillSuggestion(sk.id)}
                className="flex w-full items-start justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.06]"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[12px] font-medium text-foreground">${sk.id}</div>
                  <div className="truncate text-[11px] text-muted-foreground">{sk.description}</div>
                </div>
                <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  {sk.source}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Interactive `/` Commands Autocomplete Popover */}
        {fileSuggestions.length === 0 && skillSuggestions.length === 0 && slashSuggestions.length > 0 && (
          <div className="absolute bottom-full left-0 right-0 z-50 mb-2 overflow-hidden rounded-xl border border-white/[0.12] bg-popover p-1.5 shadow-[0_18px_50px_rgba(0,0,0,0.75)]">
            <div className="mb-1 px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground">
              Commands (/mcp, /skills, /plugins)
            </div>
            {slashSuggestions.map((sc) => (
              <button
                key={sc.cmd}
                type="button"
                onClick={() => {
                  setInput(sc.cmd);
                  textareaRef.current?.focus();
                }}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.06]"
              >
                <span className="font-mono text-[12px] font-medium text-primary">{sc.cmd}</span>
                <span className="truncate text-[11px] text-muted-foreground">{sc.desc}</span>
              </button>
            ))}
          </div>
        )}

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
          onChange={(e) => {
            const nextVal = e.target.value;
            setInput(nextVal);
            if (activeThreadId) setThreadDraft(activeThreadId, nextVal);
          }}
          onKeyDown={(e) => {
            const enterToSend = settings?.chat.enterToSend ?? true;
            if (e.key === "Enter" && !e.shiftKey && enterToSend) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder="Ask anything. @ files, $ skills, / commands"
          rows={2}
          className="kx3-prompt-font w-full resize-none bg-transparent px-4 pt-3.5 pb-1.5 text-foreground placeholder:text-muted-foreground/70 outline-none"
        />

        {/* Exact T3 Code Composer bottom bar matching Screenshot 1 */}
        <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
          <div className="relative flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handlePickAttachments()}
              title="Attach files or images (Ctrl+V / Drag & Drop also works)"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-foreground"
            >
              <Paperclip className="h-4 w-4" />
            </button>

            {/* Discreet Antigravity-style MCP / Skills / Plugins Quick Trigger */}
            <button
              type="button"
              onClick={() => setMcpPopoverOpen((v) => !v)}
              title="MCP Servers, Plugins & Skills"
              className={`inline-flex h-7 items-center gap-1 rounded-lg px-1.5 text-[11px] transition-colors ${
                connectedMcpServers.length > 0
                  ? "bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20"
                  : "text-muted-foreground/55 opacity-70 hover:bg-white/[0.07] hover:text-foreground hover:opacity-100"
              }`}
            >
              <PlugZap className="h-3.5 w-3.5" />
              {connectedMcpServers.length > 0 && (
                <span className="font-mono">
                  {connectedMcpServers.length}·{connectedMcpTools}
                </span>
              )}
            </button>

            {/* Project-Specific Skills & MCP Quick Picker */}
            {activeProject && (
              <button
                type="button"
                onClick={() => {
                  setMcpPopoverOpen(false);
                  setProjectSkillsOpen((v) => !v);
                }}
                title="Select Skills & MCP servers specifically for this project"
                className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] transition-colors ${
                  activeProjectExt?.skillMode === "custom"
                    ? "bg-primary/18 text-foreground hover:bg-primary/25"
                    : "text-muted-foreground/75 hover:bg-white/[0.07] hover:text-foreground"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                <span className="font-mono">
                  {activeProjectExt?.skillMode === "custom"
                    ? `Skills ${activeProjectExt.enabledSkills.length}`
                    : "Skills"}
                </span>
              </button>
            )}

            {/* Orchestrator Mode Quick Toggle (Invoker KX3 parity) */}
            <button
              type="button"
              onClick={() => {
                if (!settings) return;
                const order = ["standard", "parallel_swarm", "council_synthesis", "coder_critic"] as const;
                const idx = order.indexOf(orchestratorMode as (typeof order)[number]);
                const nextMode = order[(idx + 1) % order.length];
                const next = structuredClone(settings);
                next.chat.orchestratorMode = nextMode;
                void saveSettings(next);
                pushToast("Orchestrator mode", nextMode.replace("_", " "), "info");
              }}
              title={`Orchestrator mode: ${orchestratorMode} (click to cycle Standard / Swarm / Council / Critic)`}
              className={`hidden h-7 items-center gap-1 rounded-lg px-2 text-[11px] transition-colors sm:inline-flex ${
                orchestratorMode !== "standard"
                  ? "bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                  : "text-muted-foreground/65 hover:bg-white/[0.07] hover:text-foreground"
              }`}
            >
              <Brain className="h-3.5 w-3.5" />
              <span className="capitalize">{orchestratorMode === "standard" ? "Single" : orchestratorMode.split("_")[0]}</span>
            </button>

            {threadTotalTokens > 0 && (
              <button
                type="button"
                onClick={() => void compactActiveThread()}
                title={`Context window (${activeModelId ?? "model"}): ${threadTotalTokens.toLocaleString()} / ${contextLimit.toLocaleString()} tokens (${contextPct}%) — click to compact older turns`}
                className="inline-flex h-7 items-center gap-1 rounded-lg px-1.5 font-mono text-[10.5px] text-muted-foreground transition-colors hover:bg-white/[0.07] hover:text-foreground"
              >
                <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 -rotate-90">
                  <circle cx="10" cy="10" r="7.5" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="2.2" />
                  <circle
                    cx="10"
                    cy="10"
                    r="7.5"
                    fill="none"
                    stroke={contextPct > 85 ? "#f59e0b" : "var(--primary)"}
                    strokeWidth="2.2"
                    strokeDasharray={`${(contextPct / 100) * 47.1} 47.1`}
                    strokeLinecap="round"
                  />
                </svg>
                <span className="tabular-nums">
                  {formatTokenShort(threadTotalTokens)} / {formatTokenShort(contextLimit)}
                </span>
              </button>
            )}

            {projectSkillsOpen && activeProject && (
              <div className="absolute bottom-9 left-0 z-50 w-[400px] rounded-xl border border-white/[0.12] bg-popover p-3 shadow-[0_18px_50px_rgba(0,0,0,0.78)]">
                <div className="mb-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setProjectSkillsOpen(false)}
                    className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <ProjectExtensionsEditor
                  projectId={activeProject.id}
                  projectName={activeProject.name}
                  compact
                />
              </div>
            )}

            {mcpPopoverOpen && (
              <div className="absolute bottom-9 left-0 z-50 w-[330px] overflow-hidden rounded-xl border border-white/[0.12] bg-popover shadow-[0_18px_50px_rgba(0,0,0,0.75)]">
                <div className="flex items-center justify-between border-b border-white/[0.07] bg-black/25 px-3 py-2">
                  <span className="text-[11.5px] font-semibold text-foreground">
                    MCP & Extensions
                  </span>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setMcpPopoverOpen(false);
                        openSettings("skills");
                      }}
                      className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"
                    >
                      Skills ({skills.filter((s) => s.enabled).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMcpPopoverOpen(false);
                        openSettings("plugins");
                      }}
                      className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-white/[0.07] hover:text-foreground"
                    >
                      Plugins
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMcpPopoverOpen(false);
                        openSettings("mcp");
                      }}
                      className="rounded bg-primary/20 px-1.5 py-0.5 text-primary hover:bg-primary/30"
                    >
                      Manage
                    </button>
                  </div>
                </div>

                <div className="max-h-48 overflow-y-auto p-1.5">
                  {mcpServers.length === 0 ? (
                    <div className="px-2.5 py-3 text-[11.5px] text-muted-foreground">
                      No MCP servers connected yet. Pick one below or type{" "}
                      <code className="font-mono text-foreground">подключи mcp context7</code> in chat.
                    </div>
                  ) : (
                    mcpServers.slice(0, 10).map((srv) => {
                      const busy = mcpQuickBusy === srv.name;
                      return (
                        <div
                          key={`${srv.source}:${srv.name}`}
                          className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[12px] hover:bg-white/[0.04]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                srv.status === "connected"
                                  ? "bg-emerald-400"
                                  : srv.status === "error"
                                    ? "bg-red-500"
                                    : "bg-white/25"
                              }`}
                            />
                            <span className="truncate font-mono text-foreground/90">{srv.name}</span>
                            {srv.tools.length > 0 && (
                              <span className="font-mono text-[10px] text-emerald-400">
                                {srv.tools.length}t
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setMcpQuickBusy(srv.name);
                              try {
                                if (srv.status === "connected") {
                                  await tauriBridge.mcp.disconnectServer(srv.name);
                                } else {
                                  await tauriBridge.mcp.connectServer(srv.name, activeProject?.path ?? null);
                                }
                                await refreshExtensions();
                              } catch (err) {
                                pushToast("MCP error", String(err), "error");
                              } finally {
                                setMcpQuickBusy(null);
                              }
                            }}
                            className="shrink-0 rounded border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-muted-foreground hover:text-foreground"
                          >
                            {busy ? "…" : srv.status === "connected" ? "Stop" : "Connect"}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="border-t border-white/[0.07] bg-black/20 p-2">
                  <div className="mb-1 px-0.5 text-[10px] text-muted-foreground">
                    One-click connect MCP:
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {["context7", "filesystem", "memory", "playwright", "github"].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={mcpQuickBusy !== null}
                        onClick={async () => {
                          setMcpQuickBusy(preset);
                          try {
                            const rep = await tauriBridge.mcp.autoConnect(
                              preset,
                              preset,
                              null,
                              activeProject?.path ?? null,
                            );
                            await refreshExtensions();
                            pushToast(
                              rep.ok ? `Connected ${rep.serverName}` : `Saved ${rep.serverName}`,
                              rep.message,
                              rep.ok ? "success" : "info",
                            );
                          } catch (err) {
                            pushToast("MCP connect failed", String(err), "error");
                          } finally {
                            setMcpQuickBusy(null);
                          }
                        }}
                        className="rounded-md border border-white/[0.09] bg-white/[0.04] px-2 py-0.5 font-mono text-[10.5px] text-foreground/85 hover:border-primary/60 hover:bg-primary/15"
                      >
                        {mcpQuickBusy === preset ? "…" : `+ ${preset}`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Unified Provider + Model + Reasoning + Speed + Permission switcher (T3 Code 1:1) */}
            <div className="relative">
              <button
                type="button"
                onClick={openUnifiedPicker}
                title="Switch provider, model, reasoning effort, speed, and access mode"
                className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] text-foreground/90 transition-colors hover:bg-white/[0.07]"
              >
                <ProviderFormatIcon
                  format={activeProvider?.format}
                  modelId={activeModelId}
                  baseUrl={activeProvider?.baseUrl}
                  className="h-4 w-4 shrink-0"
                />
                {activeProvider?.name && (
                  <span className="hidden rounded bg-white/[0.06] px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground sm:inline">
                    {activeProvider.name}
                  </span>
                )}
                <span className="font-medium">
                  {activeModelId ? shortModelLabel(activeModelId) : activeProvider?.name ?? "Select provider"}
                </span>
                {effortDisplay === "bars" ? (
                  <EffortBars effort={currentEffort} />
                ) : (
                  <span className="text-muted-foreground">{effortLabel}</span>
                )}
                {speedMode === "fast" && (
                  <Zap className="h-3 w-3 shrink-0 fill-amber-300 text-amber-300" />
                )}
              </button>

              <ModelPickerPopover
                open={pickerOpen}
                onClose={() => setPickerOpen(false)}
                providers={allProviders}
                modelsByProvider={modelsByProvider}
                isProviderReady={isProviderReady}
                activeProvider={activeProvider}
                activeModelId={activeModelId}
                currentEffort={currentEffort}
                speedMode={speedMode}
                permissionMode={currentPerm}
                onFetchModels={(pid) => void fetchModelsForProvider(pid)}
                onSelectModel={(pid, mid) => void selectProviderAndModel(pid, mid)}
                onSelectEffort={(ef) => void selectEffort(ef)}
                onSelectSpeedMode={(sm) => void selectSpeedMode(sm)}
                onSelectPermission={(pm) => void selectPermissionMode(pm)}
                onOpenProvidersSettings={() => openSettings("providers")}
              />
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

            {/* Circular violet-plum ArrowUp / Stop orb matching T3 Code Screenshot 1 */}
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
                <ArrowUp className="h-4 w-4 stroke-[2.2]" />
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
              {PERMISSION_OPTIONS.map((pm) => {
                const Icon = pm.icon;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => {
                      setPermMenuOpen(false);
                      void selectPermissionMode(pm.id);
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

  const findMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!q) return new Set<string>();
    return new Set(
      messages
        .filter((m) => m.content.toLowerCase().includes(q))
        .map((m) => m.id),
    );
  }, [messages, findQuery]);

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
        </button>

        {composerElement}
        {lightboxModal}
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-background">
      {/* Floating Find in Chat Bar (Ctrl+F) */}
      {findOpen && (
        <div className="absolute right-6 top-3 z-30 flex items-center gap-2 rounded-xl border border-white/[0.12] bg-popover/95 px-3 py-1.5 shadow-2xl backdrop-blur-md">
          <Search className="h-3.5 w-3.5 text-muted-foreground" />
          <input
            autoFocus
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            placeholder="Find in thread…"
            className="h-6 w-48 bg-transparent text-[12px] text-foreground outline-none"
          />
          {findQuery.trim() && (
            <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
              {findMatches.size} match{findMatches.size === 1 ? "" : "es"}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setFindOpen(false);
              setFindQuery("");
            }}
            className="rounded p-0.5 text-muted-foreground hover:bg-white/10 hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Scrollable Message Timeline matching Screenshots 1, 3, 4 */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className={`mx-auto flex ${timelineMaxWidthClass} flex-col gap-4`}>
          {messages.map((m, idx) => (
            <div
              key={m.id}
              className={
                findMatches.has(m.id)
                  ? "rounded-xl ring-1 ring-primary/60 bg-primary/[0.06] p-2 -mx-2 transition-colors"
                  : undefined
              }
            >
              <MessageBubble
                msg={m}
                showReasoning={settings?.chat.showReasoning ?? true}
                autoExpandReasoning={settings?.chat.autoExpandReasoning ?? false}
                showTokens={settings?.chat.showTokenUsage ?? true}
                renderMath={settings?.appearance.renderMath ?? false}
                resumedSession={Boolean(activeThread?.nativeSessionId && m.role === "assistant" && idx > 1)}
                onPreviewImage={(src, name) => setLightbox({ src, name })}
                onOpenLink={(href) => {
                  if (href.startsWith("file:///")) {
                    // Fix HARNESS_MAP bug #3: strip #L10-L20 anchor before opening local file
                    const cleanPath = decodeURIComponent(href.slice("file:///".length).split("#")[0]);
                    setRightPanel("files");
                    void tauriBridge.extras.openInExplorer(cleanPath).catch(() => {});
                  } else if (settings?.browser.openLinksIn === "app") {
                    openInAppBrowser(href);
                  } else {
                    void tauriBridge.extras.openUrl(href);
                  }
                }}
              />
            </div>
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

      {/* Bottom Docked Composer matching Screenshot 4 + Antigravity Live Steps / AskUser / Proceed */}
      <div className="flex shrink-0 flex-col items-center px-6 pb-4 pt-2">
        {activeThread && (
          <div className={`w-full ${composerMaxWidthClass}`}>
            <LiveStepsAndAskUserBar threadId={activeThread.id} />
          </div>
        )}
        {composerElement}
      </div>
      {lightboxModal}
    </div>
  );
}
