import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";

export interface Kx3CliArgs {
  command: "interactive" | "run" | "models";
  prompt?: string;
  model?: string;
  mode?: string;
  policy?: "all" | "uncensored" | "censored" | "local";
}

export function parseKx3CliArgs(argv: string[]): Kx3CliArgs {
  const args = [...argv];
  let model: string | undefined;
  let mode: string | undefined;
  let policy: Kx3CliArgs["policy"] = "all";
  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--model" || a === "-m") {
      model = args[++i];
    } else if (a === "--mode") {
      mode = args[++i];
    } else if (a === "--policy") {
      const p = args[++i] as Kx3CliArgs["policy"];
      if (p) policy = p;
    } else {
      positional.push(a);
    }
  }

  if (positional[0] === "run") {
    return { command: "run", prompt: positional.slice(1).join(" ").trim(), model, mode, policy };
  }
  if (positional[0] === "models") {
    return { command: "models", model, mode, policy };
  }
  return { command: "interactive", model, mode, policy };
}

export function buildRpcAuthHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

function discoverEndpoint(): { baseUrl: string; token: string } {
  const candidates = [
    process.env.KX3_USER_DATA,
    path.join(os.homedir(), "AppData", "Roaming", "InvokerKX3"),
    path.join(os.homedir(), "AppData", "Roaming", "invokerkx3-desktop"),
    path.join(os.homedir(), ".config", "InvokerKX3"),
  ].filter((x): x is string => Boolean(x));

  for (const dir of candidates) {
    const epFile = path.join(dir, "rpc-endpoint.json");
    const tokFile = path.join(dir, "rpc-token");
    if (fs.existsSync(epFile) && fs.existsSync(tokFile)) {
      const ep = JSON.parse(fs.readFileSync(epFile, "utf8")) as { host?: string; port: number };
      const token = fs.readFileSync(tokFile, "utf8").trim();
      return { baseUrl: `http://${ep.host || "127.0.0.1"}:${ep.port}`, token };
    }
  }
  throw new Error("InvokerKX3 Desktop RPC server not found. Launch InvokerKX3 Desktop first.");
}

// ============================================================================
// Charmbracelet Crush Truecolor Palette & Switchable TUI Themes
// ============================================================================
interface CrushTheme {
  id: string;
  name: string;
  bg: string;
  surface: string;
  border: string;
  primary: string; // Charple
  secondary: string; // Dolly
  accent: string; // Malibu
  success: string; // Julep
  warning: string; // Zest
  danger: string; // Coral
  text: string; // Ash
  muted: string; // Squid
  subtle: string;
}

export const CRUSH_THEMES: readonly CrushTheme[] = [
  {
    id: "charmtone",
    name: "Charmtone Crush",
    bg: "#17161E",
    surface: "#201F2B",
    border: "#3B384C",
    primary: "#6B50FF",
    secondary: "#FF60FF",
    accent: "#00A4FF",
    success: "#00FFB2",
    warning: "#E8FE96",
    danger: "#FF577D",
    text: "#DFDBDD",
    muted: "#858392",
    subtle: "#565368",
  },
  {
    id: "hypercrush",
    name: "Hypercrush Neon",
    bg: "#0D0B14",
    surface: "#171324",
    border: "#392A56",
    primary: "#FF2E97",
    secondary: "#00F0FF",
    accent: "#B8FF00",
    success: "#00FFA3",
    warning: "#FFBE0B",
    danger: "#FF4D6D",
    text: "#F5F2FA",
    muted: "#968BB0",
    subtle: "#594F73",
  },
  {
    id: "mentalist",
    name: "Mentalist Noir",
    bg: "#100F13",
    surface: "#19171E",
    border: "#3A3442",
    primary: "#F5B971",
    secondary: "#E07A5F",
    accent: "#A78BFA",
    success: "#5EEAD4",
    warning: "#FCD34D",
    danger: "#FB7185",
    text: "#ECE8E1",
    muted: "#958E9B",
    subtle: "#5D5666",
  },
  {
    id: "tokyonight",
    name: "Tokyo Night",
    bg: "#1A1B26",
    surface: "#24283B",
    border: "#414868",
    primary: "#7AA2F7",
    secondary: "#BB9AF7",
    accent: "#7DCFFF",
    success: "#9ECE6A",
    warning: "#E0AF68",
    danger: "#F7768E",
    text: "#C0CAF5",
    muted: "#787C99",
    subtle: "#565F89",
  },
  {
    id: "monoglow",
    name: "Monochrome Glow",
    bg: "#08080A",
    surface: "#121216",
    border: "#3A3A44",
    primary: "#FFFFFF",
    secondary: "#D4D4DC",
    accent: "#E4E4EA",
    success: "#F4F4F6",
    warning: "#D4D4D8",
    danger: "#A1A1AA",
    text: "#F4F4F6",
    muted: "#8B8B96",
    subtle: "#52525B",
  },
];

const RST = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function fg(hex: string): string {
  const [r, g, b] = parseHex(hex);
  return `\x1b[38;2;${r};${g};${b}m`;
}
function bg(hex: string): string {
  const [r, g, b] = parseHex(hex);
  return `\x1b[48;2;${r};${g};${b}m`;
}
function lerpHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = parseHex(a);
  const [r2, g2, b2] = parseHex(b);
  const r = Math.round(r1 + (r2 - r1) * t);
  const g = Math.round(g1 + (g2 - g1) * t);
  const bl = Math.round(b1 + (b2 - b1) * t);
  return `\x1b[38;2;${r};${g};${bl}m`;
}
function gradientText(text: string, c1: string, c2: string): string {
  const chars = Array.from(text);
  const n = Math.max(1, chars.length - 1);
  return chars.map((ch, i) => `${lerpHex(c1, c2, i / n)}${ch}`).join("");
}

// Strip ANSI escapes to compute exact visual column width
// eslint-disable-next-line no-control-regex
const ANSI_STRIP_RE = /\x1b\[[0-9;?]*[a-zA-Z]/g;
function visLen(s: string): number {
  return s.replace(ANSI_STRIP_RE, "").length;
}
function truncVis(s: string, maxCols: number): string {
  if (maxCols <= 0) return "";
  let out = "";
  let count = 0;
  let i = 0;
  while (i < s.length && count < maxCols) {
    if (s[i] === "\x1b") {
      const m = /^\x1b\[[0-9;?]*[a-zA-Z]/.exec(s.slice(i));
      if (m) {
        out += m[0];
        i += m[0].length;
        continue;
      }
    }
    out += s[i];
    count++;
    i++;
  }
  return out + RST;
}
function padRightVis(s: string, width: number, fillBg = ""): string {
  const len = visLen(s);
  if (len >= width) return truncVis(s, width);
  return s + fillBg + " ".repeat(width - len);
}
function wrapPlain(text: string, width: number): string[] {
  const w = Math.max(12, width);
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    if (raw.length <= w) {
      out.push(raw);
      continue;
    }
    let idx = 0;
    while (idx < raw.length) {
      out.push(raw.slice(idx, idx + w));
      idx += w;
    }
  }
  return out;
}

const MENTALIST_ART: readonly string[] = [
  "                       .,::;;::::,, .              ",
  "                    :;iit1t1;11:,,:i:::            ",
  "                   :;i111fi:ii1i:,  ,,,            ",
  "                  ,;i1t1;1ftt111i;;:,,::           ",
  "                  ,;11tt;C##8000Cfti::::,          ",
  "                   ;11ttiG80888Cffti,,,            ",
  "                  ,;11111C0fL8LtCfti;,             ",
  "                  ,;1i111L8G00i1GCfti,             ",
  "                   :iiii;t8##Gi:fGL1;   ,          ",
  " ,1LfLfi;,        ,,;i;i;iG00GLt1tL1:,             ",
  ";f8GCGtGti:      :;;;iiiiit00CCftfLi:              ",
  ":GGGt:;iCLii      :i;;;iiii;f0GCLf1;::;;:.         ",
  ":Gf1;1ffLCL;.    ,::::::,:1ffLCLfiittti:   ,.,,,,  ",
  " GC1itG88GL:    :::,,,   ;fffLCCCfft:,   ,:::::,   ",
  ",CCtif000Ctt;:::,,,:. ;1fLLCCGCff1:   ,,::::,,,    ",
  "iGGfif@8CG8GLi:,,, ,  tGGLtiii1;,. ,::::::,  ,.    ",
  "f#01;i@##80Lt::;::;;,  11:::::, . ,:::::,   ,.,    ",
  " 1GCfLL#@@8GCfLCGCCLf1;;;,,.,,      .,,,,     ..   ",
  "  ,1f11ttttCG0CftCC1iii;iiii;,               ,,,   ",
];

const HARNESS_MODES = [
  { id: "ultra_codex", label: "Ultra Codex", desc: "LSP + HashPatch + Parallel Worktrees + Advisor" },
  { id: "build", label: "Build", desc: "Full autonomous file editing & commands" },
  { id: "plan", label: "Plan", desc: "Read-only architecture & step-by-step plan" },
  { id: "debug", label: "Debug", desc: "Stack traces, live LSP diagnostics & git diff" },
  { id: "design_3d", label: "3D / UI", desc: "Bespoke UI & Three.js scenes" },
  { id: "creator", label: "Creator", desc: "Media, assets & creative synthesis" },
  { id: "chat", label: "Chat", desc: "Fast direct conversation" },
] as const;

const EFFORT_LEVELS = [
  { id: "none", label: "Off", bar: 1, desc: "Instant direct reply" },
  { id: "", label: "Auto", bar: 2, desc: "Adaptive model default" },
  { id: "low", label: "Low", bar: 3, desc: "Light fast reasoning" },
  { id: "medium", label: "Medium", bar: 4, desc: "Balanced coding depth" },
  { id: "high", label: "High", bar: 5, desc: "Deep multi-file engineering" },
  { id: "xhigh", label: "XHigh", bar: 6, desc: "Heavy debugging & RE depth" },
  { id: "max", label: "Ultra", bar: 7, desc: "Maximum reasoning budget" },
] as const;

const PERMISSION_MODES = [
  { id: "default", label: "Default", desc: "Ask before edits & shell commands" },
  { id: "acceptEdits", label: "Accept Edits", desc: "Auto-approve file edits, ask on shell" },
  { id: "auto", label: "Auto Safe", desc: "Auto-approve edits, safe commands & MCP" },
  { id: "plan", label: "Plan Only", desc: "Strictly read-only exploration" },
  { id: "bypassPermissions", label: "Unleashed", desc: "Full autonomy without prompts" },
] as const;

const POLICIES: Array<"all" | "uncensored" | "censored" | "local"> = ["all", "uncensored", "censored", "local"];
const ORCH_STRATEGIES: Array<{ id: "parallel_swarm" | "council_synthesis" | "coder_critic"; label: string }> = [
  { id: "parallel_swarm", label: "Parallel Swarm" },
  { id: "council_synthesis", label: "Council Synthesis" },
  { id: "coder_critic", label: "Coder + Critic" },
];

interface ModelsResp {
  activeSelection?: { providerId: string; modelId: string; reasoningEffort?: string | null } | null;
  providers: Array<{
    providerId: string;
    providerName: string;
    configured: boolean;
    models: Array<{ id: string; policy?: string; healthStatus?: string; ttftMs?: number | null }>;
  }>;
}

interface FlatModel {
  providerId: string;
  providerName: string;
  configured: boolean;
  id: string;
  policy: string;
  healthStatus: string;
  ttftMs: number | null;
}

interface ChatItem {
  id: string;
  title: string;
  updatedAt: number;
  modelId?: string | null;
  harnessMode?: string;
}

interface TranscriptEntry {
  role: "user" | "assistant" | "system";
  text: string;
  meta?: string;
  tools?: string[];
  summary?: string;
  error?: boolean;
}

type ModalKind = "none" | "palette" | "models" | "orch" | "effort" | "mode" | "theme" | "sessions" | "perm";

async function runMain(): Promise<void> {
  const parsed = parseKx3CliArgs(process.argv.slice(2));
  const { baseUrl, token } = discoverEndpoint();
  const headers = buildRpcAuthHeaders(token);

  const apiGet = async <T>(p: string): Promise<T> => {
    const r = await fetch(`${baseUrl}${p}`, { headers });
    if (!r.ok) throw new Error(`RPC HTTP ${r.status}`);
    return (await r.json()) as T;
  };

  const apiPost = async <T>(p: string, body: unknown): Promise<T> => {
    const r = await fetch(`${baseUrl}${p}`, { method: "POST", headers, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`RPC HTTP ${r.status}: ${await r.text()}`);
    return (await r.json()) as T;
  };

  // Non-interactive subcommand: `kx3 models`
  if (parsed.command === "models") {
    const th = CRUSH_THEMES[0];
    const data = await apiGet<ModelsResp>("/v1/models");
    console.log(`${fg(th.secondary)}${BOLD}CRUSH × KX3 Models${RST} ${fg(th.muted)}(active: ${data.activeSelection?.modelId ?? "none"})${RST}\n`);
    for (const p of data.providers) {
      if (p.models.length === 0) continue;
      console.log(`${fg(th.accent)}${BOLD}${p.providerName}${RST} ${fg(th.muted)}(${p.models.length})${RST}`);
      for (const m of p.models.slice(0, 25)) {
        if (parsed.policy !== "all" && m.policy !== parsed.policy) continue;
        const polColor = m.policy === "uncensored" ? th.warning : m.policy === "local" ? th.success : th.muted;
        console.log(`  ${fg(th.primary)}◆${RST} ${m.id} ${fg(polColor)}[${m.policy ?? "censored"}${m.ttftMs ? ` · ${m.ttftMs}ms` : ""}]${RST}`);
      }
    }
    return;
  }

  const created = await apiPost<{ chat: { id: string; title: string } }>("/v1/chats", {
    title: parsed.prompt ? parsed.prompt.slice(0, 48) : "KX3 Codex TUI",
    harnessMode: parsed.mode || "ultra_codex",
  });
  let chatId = created.chat.id;
  let currentMode = parsed.mode || "ultra_codex";

  if (parsed.model) {
    const modelsData = await apiGet<ModelsResp>("/v1/models");
    for (const p of modelsData.providers) {
      const hit = p.models.find((m) => m.id === parsed.model || m.id.endsWith(`/${parsed.model}`));
      if (hit) {
        await apiPost(`/v1/chats/${encodeURIComponent(chatId)}/model`, { providerId: p.providerId, modelId: hit.id });
        break;
      }
    }
  }

  // Non-interactive one-shot subcommand: `kx3 run "..."`
  if (parsed.command === "run" || !process.stdin.isTTY || !process.stdout.isTTY) {
    const th = CRUSH_THEMES[0];
    const prompt = parsed.prompt || "";
    if (!prompt) {
      console.error('Usage: kx3 run "<prompt>" [--model <id>] [--mode ultra_codex|build|plan|debug]');
      process.exit(1);
    }
    const t0 = performance.now();
    let ttft: number | null = null;
    let totalChars = 0;
    const streamRes = await fetch(`${baseUrl}/v1/chats/${encodeURIComponent(chatId)}/stream`, { headers });
    if (!streamRes.body) throw new Error("SSE stream unavailable");
    await apiPost(`/v1/chats/${encodeURIComponent(chatId)}/send`, { text: prompt, harnessMode: currentMode });
    const reader = streamRes.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let printedLen = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf("\n\n")) !== -1) {
        const frame = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
        if (!dataLine) continue;
        let payload: { content?: string; status?: string; errorText?: string };
        try {
          payload = JSON.parse(dataLine.slice(5).trim());
        } catch {
          continue;
        }
        if (typeof payload.content === "string" && payload.content.length > printedLen) {
          if (ttft === null) ttft = Math.round(performance.now() - t0);
          const delta = payload.content.slice(printedLen);
          totalChars += delta.length;
          process.stdout.write(delta);
          printedLen = payload.content.length;
        }
        if (payload.status === "done" || payload.status === "error") {
          const sec = Math.max(0.05, (performance.now() - t0) / 1000);
          process.stdout.write(
            `\n${fg(th.muted)}── ${sec.toFixed(1)}s · TTFT ${ttft ?? 0}ms · ~${Math.round(totalChars / 4 / sec)} tok/s ──${RST}\n`,
          );
          await reader.cancel();
          return;
        }
      }
    }
    return;
  }

  // ============================================================================
  // FULL-SCREEN CHARMBRACELET CRUSH-INSPIRED INTERACTIVE CODEX TUI
  // ============================================================================
  let themeIdx = 0;
  let showSidebar = true;
  let activeProviderId = "";
  let activeModelId = "default";
  let activeEffort: string = "";
  let permissionMode = "acceptEdits";
  let policyFilter: "all" | "uncensored" | "censored" | "local" = parsed.policy ?? "all";

  let orchEnabled = false;
  let orchStrategyIdx = 1; // council_synthesis
  const orchTargets: Array<{ providerId: string; modelId: string; role: "architect" | "coder" | "reviewer" }> = [];

  let allModels: FlatModel[] = [];
  let chatList: ChatItem[] = [];
  let subagentCount = 0;
  let lastTtftMs: number | null = null;
  let lastTokPerSec: number | null = null;

  let entries: TranscriptEntry[] = [];
  let scrollOffset = 0; // lines from bottom (0 = pinned to bottom)
  let inputBuf = "";
  let inputCursor = 0;
  const promptHistory: string[] = [];
  let historyIdx = -1;

  let streamingNow = false;
  let streamStartedAt = 0;
  let activeToolName = "";
  let activeAbort: AbortController | null = null;
  let statusNotice = "";
  let statusNoticeTimer: ReturnType<typeof setTimeout> | null = null;

  // Modal State
  let modal: ModalKind = "none";
  let modalFilter = "";
  let modalIndex = 0;
  let spinnerTick = 0;
  const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

  const setNotice = (msg: string) => {
    statusNotice = msg;
    if (statusNoticeTimer) clearTimeout(statusNoticeTimer);
    statusNoticeTimer = setTimeout(() => {
      statusNotice = "";
      render();
    }, 3500);
    render();
  };

  const refreshMetadata = async () => {
    try {
      const [h, mRes, subs] = await Promise.all([
        apiGet<{
          activeSelection?: { providerId: string; modelId: string; reasoningEffort?: string | null } | null;
          permissionMode?: string;
        }>("/v1/health"),
        apiGet<ModelsResp>("/v1/models"),
        apiGet<{ subagents: Array<{ status: string }> }>(`/v1/subagents?chatId=${encodeURIComponent(chatId)}`).catch(() => ({ subagents: [] })),
      ]);
      if (h.activeSelection) {
        activeProviderId = h.activeSelection.providerId;
        activeModelId = h.activeSelection.modelId;
        activeEffort = h.activeSelection.reasoningEffort ?? "";
      }
      if (h.permissionMode) permissionMode = h.permissionMode;
      subagentCount = subs.subagents?.length ?? 0;

      const flat: FlatModel[] = [];
      for (const p of mRes.providers) {
        for (const m of p.models) {
          flat.push({
            providerId: p.providerId,
            providerName: p.providerName,
            configured: p.configured,
            id: m.id,
            policy: m.policy ?? "censored",
            healthStatus: m.healthStatus ?? "unknown",
            ttftMs: m.ttftMs ?? null,
          });
        }
      }
      allModels = flat;
    } catch {
      // keep existing metadata
    }
  };

  await refreshMetadata();

  // Style markdown lines inside viewport with vivid Charmtone accents
  const formatTranscriptLines = (width: number, th: CrushTheme): string[] => {
    const lines: string[] = [];
    const bgMain = bg(th.bg);
    const bgCard = bg(th.surface);

    if (entries.length === 0) {
      lines.push("");
      const artOffset = Math.max(2, Math.floor((width - 52) / 2));
      const padL = " ".repeat(artOffset);
      for (let i = 0; i < MENTALIST_ART.length; i++) {
        const col = i < 9 ? lerpHex(th.warning, th.secondary, i / 9) : lerpHex(th.primary, th.accent, (i - 9) / 10);
        lines.push(`${bgMain}${padL}${col}${MENTALIST_ART[i]}${RST}${bgMain}`);
      }
      lines.push("");
      const sub = `${fg(th.primary)}${BOLD}CRUSH × KX3 CODEX${RST}${bgMain}  ${fg(th.muted)}·${RST}${bgMain}  ${fg(th.secondary)}${activeModelId}${RST}${bgMain}  ${fg(th.muted)}·${RST}${bgMain}  ${fg(th.success)}${currentMode}${RST}${bgMain}`;
      const subPad = " ".repeat(Math.max(2, Math.floor((width - visLen(sub)) / 2)));
      lines.push(`${bgMain}${subPad}${sub}`);
      const hint = `${fg(th.muted)}Press ${fg(th.warning)}Ctrl+P${fg(th.muted)} Harness Options · ${fg(th.accent)}Ctrl+K${fg(th.muted)} Models · ${fg(th.secondary)}Ctrl+O${fg(th.muted)} Orchestrator · ${fg(th.success)}Ctrl+T${fg(th.muted)} Theme${RST}${bgMain}`;
      const hintPad = " ".repeat(Math.max(2, Math.floor((width - visLen(hint)) / 2)));
      lines.push(`${bgMain}${hintPad}${hint}`);
      return lines;
    }

    const contentW = Math.max(16, width - 5);
    for (const ent of entries) {
      lines.push("");
      if (ent.role === "user") {
        lines.push(`${bgMain} ${fg(th.secondary)}▎${RST}${bgMain} ${fg(th.secondary)}${BOLD}YOU${RST}${bgMain}`);
        for (const wl of wrapPlain(ent.text, contentW)) {
          lines.push(`${bgMain} ${fg(th.secondary)}▎${RST}${bgMain} ${fg(th.text)}${wl}${RST}${bgMain}`);
        }
      } else if (ent.role === "system") {
        lines.push(`${bgMain} ${fg(th.accent)}▎${RST}${bgMain} ${fg(th.accent)}${ent.text}${RST}${bgMain}`);
      } else {
        const badge = ent.meta ? ` ${fg(th.muted)}[${ent.meta}]${RST}${bgMain}` : "";
        lines.push(`${bgMain} ${fg(th.primary)}▎${RST}${bgMain} ${fg(th.primary)}${BOLD}KX3 CODEX${RST}${bgMain}${badge}`);
        if (ent.tools && ent.tools.length > 0) {
          const toolStrip = ent.tools.map((tn) => `${fg(th.warning)}⚡ ${tn}${RST}${bgMain}`).join("  ");
          lines.push(`${bgMain} ${fg(th.primary)}▎${RST}${bgMain} ${truncVis(toolStrip, contentW)}${bgMain}`);
        }
        let inCode = false;
        for (const rawLine of ent.text.split("\n")) {
          if (rawLine.trimStart().startsWith("```")) {
            inCode = !inCode;
            const lang = rawLine.trim().slice(3);
            const label = inCode ? `╭─ ${lang || "code"} ` : "╰──";
            const bar = `${label}${"─".repeat(Math.max(2, contentW - label.length - 1))}`;
            lines.push(`${bgMain} ${fg(th.primary)}▎${RST}${bgMain} ${fg(th.subtle)}${bar}${RST}${bgMain}`);
            continue;
          }
          for (const wl of wrapPlain(rawLine, contentW - (inCode ? 2 : 0))) {
            if (inCode) {
              const codeColor = wl.startsWith("+")
                ? fg(th.success)
                : wl.startsWith("-")
                  ? fg(th.danger)
                  : fg(th.accent);
              lines.push(`${bgMain} ${fg(th.primary)}▎${RST}${bgMain} ${bgCard}${codeColor} ${padRightVis(wl, contentW - 2, bgCard)} ${RST}${bgMain}`);
            } else if (/^#{1,3}\s+/.test(wl)) {
              lines.push(`${bgMain} ${fg(th.primary)}▎${RST}${bgMain} ${fg(th.secondary)}${BOLD}${wl.replace(/^#{1,3}\s+/, "")}${RST}${bgMain}`);
            } else if (ent.error) {
              lines.push(`${bgMain} ${fg(th.danger)}▎${RST}${bgMain} ${fg(th.danger)}${wl}${RST}${bgMain}`);
            } else {
              lines.push(`${bgMain} ${fg(th.primary)}▎${RST}${bgMain} ${fg(th.text)}${wl}${RST}${bgMain}`);
            }
          }
        }
        if (ent.summary) {
          lines.push(`${bgMain} ${fg(th.success)}▎${RST}${bgMain} ${fg(th.success)}${ent.summary}${RST}${bgMain}`);
        }
      }
    }
    return lines;
  };

  interface PaletteCommand {
    id: string;
    label: string;
    key: string;
    desc: string;
    run: () => void | Promise<void>;
  }

  const getPaletteCommands = (): PaletteCommand[] => [
    { id: "models", label: "Switch Model (Filter All / Uncensored / Local)", key: "^K", desc: activeModelId, run: () => openModal("models") },
    { id: "orch", label: "Multi-Model Orchestrator (2–5 Models)", key: "^O", desc: orchEnabled ? `ON · ${orchTargets.length} models` : "OFF", run: () => openModal("orch") },
    { id: "effort", label: "Reasoning Effort Depth", key: "^E", desc: activeEffort || "auto", run: () => openModal("effort") },
    { id: "mode", label: "Harness Mode (Ultra Codex / Build / Plan / Debug)", key: "^L", desc: currentMode, run: () => openModal("mode") },
    { id: "perm", label: "Permission Mode (Default / AcceptEdits / Unleashed)", key: "/perm", desc: permissionMode, run: () => openModal("perm") },
    { id: "theme", label: "Switch Crush Color Theme", key: "^T", desc: CRUSH_THEMES[themeIdx].name, run: () => openModal("theme") },
    { id: "sessions", label: "Browse & Resume Desktop Sessions", key: "^S", desc: "SQLite sync", run: () => void openSessionsModal() },
    {
      id: "compact",
      label: "Compact Conversation Context",
      key: "/compact",
      desc: "Summarize & free tokens",
      run: async () => {
        setNotice("Compacting context…");
        const res = await apiPost<{ ok: boolean; error?: string }>(`/v1/chats/${encodeURIComponent(chatId)}/compact`, {}).catch((e) => ({
          ok: false,
          error: String(e),
        }));
        setNotice(res.ok ? "Context compacted" : `Compact: ${res.error ?? "failed"}`);
      },
    },
    {
      id: "new",
      label: "Start Fresh Session",
      key: "^N",
      desc: "New chat thread",
      run: async () => {
        const next = await apiPost<{ chat: { id: string } }>("/v1/chats", { title: "KX3 Codex TUI", harnessMode: currentMode });
        chatId = next.chat.id;
        entries = [];
        scrollOffset = 0;
        setNotice(`New session ${chatId.slice(0, 8)}`);
      },
    },
    {
      id: "sidebar",
      label: "Toggle Crush Sidebar",
      key: "^B",
      desc: showSidebar ? "Visible" : "Hidden",
      run: () => {
        showSidebar = !showSidebar;
        render();
      },
    },
    {
      id: "clear",
      label: "Clear Screen Viewport",
      key: "/clear",
      desc: "Reset visible transcript",
      run: () => {
        entries = [];
        scrollOffset = 0;
        render();
      },
    },
    { id: "quit", label: "Exit KX3 Codex CLI", key: "^Q", desc: "Close terminal TUI", run: () => cleanupAndExit(0) },
  ];

  const getFilteredModels = (): FlatModel[] => {
    const q = modalFilter.trim().toLowerCase();
    return allModels.filter((m) => {
      if (policyFilter !== "all" && m.policy !== policyFilter) return false;
      if (q && !`${m.id} ${m.providerName} ${m.policy}`.toLowerCase().includes(q)) return false;
      return true;
    });
  };

  const openModal = (kind: ModalKind) => {
    modal = kind;
    modalFilter = "";
    modalIndex = 0;
    if (kind === "theme") modalIndex = themeIdx;
    if (kind === "mode") modalIndex = Math.max(0, HARNESS_MODES.findIndex((m) => m.id === currentMode));
    if (kind === "effort") modalIndex = Math.max(0, EFFORT_LEVELS.findIndex((e) => e.id === activeEffort));
    if (kind === "perm") modalIndex = Math.max(0, PERMISSION_MODES.findIndex((p) => p.id === permissionMode));
    render();
  };

  const openSessionsModal = async () => {
    try {
      const res = await apiGet<{ chats: ChatItem[] }>("/v1/chats");
      chatList = res.chats.slice(0, 40);
    } catch {
      chatList = [];
    }
    openModal("sessions");
  };

  const buildSidebarLines = (sbW: number, height: number, th: CrushTheme): string[] => {
    const bgS = bg(th.surface);
    const out: string[] = [];
    const inner = Math.max(10, sbW - 3);
    const section = (title: string, color: string) => `${bgS} ${fg(color)}${BOLD}${title}${RST}${bgS}`;
    const row = (txt: string) => `${bgS} ${padRightVis(txt, inner, bgS)} ${RST}`;

    const effObj = EFFORT_LEVELS.find((e) => e.id === activeEffort) ?? EFFORT_LEVELS[1];
    const effBar = `${fg(th.secondary)}${"■".repeat(effObj.bar)}${fg(th.subtle)}${"□".repeat(7 - effObj.bar)}${RST}${bgS}`;
    const cwdName = path.basename(process.cwd()) || process.cwd();
    const strat = ORCH_STRATEGIES[orchStrategyIdx];

    out.push(row(section("SESSION", th.secondary)));
    out.push(row(`${fg(th.success)}●${RST}${bgS} ${fg(th.text)}RPC Live ${fg(th.muted)}(${chatId.slice(0, 6)})${RST}`));
    out.push(row(`${fg(th.muted)}dir ${fg(th.accent)}${cwdName}${RST}`));
    out.push(row(`${fg(th.muted)}perm ${fg(th.warning)}${permissionMode}${RST}`));
    out.push(row(""));

    out.push(row(section("HARNESS", th.primary)));
    out.push(row(`${fg(th.primary)}◆${RST}${bgS} ${fg(th.text)}${activeModelId}${RST}`));
    out.push(row(`${fg(th.warning)}⚡${RST}${bgS} ${effBar} ${fg(th.muted)}${effObj.label}${RST}`));
    out.push(row(`${fg(th.accent)}⚙${RST}${bgS} ${fg(th.text)}${currentMode}${RST}`));
    out.push(row(`${fg(th.secondary)}◈${RST}${bgS} ${orchEnabled ? `${fg(th.success)}ON (${orchTargets.length}·${strat.label.split(" ")[0]})` : `${fg(th.muted)}Orch OFF`}${RST}`));
    out.push(row(`${fg(th.muted)}policy ${fg(th.text)}${policyFilter}${RST}`));
    out.push(row(`${fg(th.muted)}theme  ${fg(th.secondary)}${th.name.split(" ")[0]}${RST}`));
    out.push(row(""));

    out.push(row(section("TELEMETRY", th.success)));
    if (streamingNow) {
      const sec = ((performance.now() - streamStartedAt) / 1000).toFixed(1);
      const sp = SPINNER[spinnerTick % SPINNER.length];
      out.push(row(`${fg(th.secondary)}${sp} ${activeToolName || "Streaming"} ${sec}s${RST}`));
    } else {
      out.push(row(`${fg(th.success)}✓${RST}${bgS} ${fg(th.muted)}Idle · ready${RST}`));
    }
    if (lastTtftMs !== null) {
      out.push(row(`${fg(th.muted)}TTFT ${fg(th.warning)}${lastTtftMs}ms ${fg(th.muted)}· ${fg(th.success)}${lastTokPerSec ?? 0} t/s${RST}`));
    }
    out.push(row(`${fg(th.muted)}agents ${fg(th.accent)}${subagentCount} ${fg(th.muted)}· models ${fg(th.text)}${allModels.length}${RST}`));
    out.push(row(""));

    out.push(row(section("KEYBINDINGS", th.accent)));
    const keys: Array<[string, string]> = [
      ["^P", "Palette / All Options"],
      ["^K", "Models & Filters"],
      ["^O", "Orchestrator (2-5)"],
      ["^E", "Effort Depth"],
      ["^L", "Harness Mode"],
      ["^S", "Desktop Sessions"],
      ["^T", "Switch Crush Theme"],
      ["^N", "New Session"],
      ["^B", "Toggle Sidebar"],
      ["^C", "Cancel Turn"],
      ["^Q", "Quit"],
    ];
    for (const [k, label] of keys) {
      out.push(row(`${fg(th.warning)}${BOLD}${k.padEnd(3)}${RST}${bgS} ${fg(th.muted)}${label}${RST}`));
    }

    while (out.length < height) {
      out.push(row(""));
    }
    return out.slice(0, height);
  };

  const renderModalOverlay = (cols: number, rows: number, th: CrushTheme): string => {
    if (modal === "none") return "";
    const bgM = bg(th.surface);
    const boxW = Math.min(cols - 6, modal === "models" || modal === "orch" || modal === "palette" ? 74 : 56);
    const innerW = boxW - 4;

    let title = "";
    let subtitle = "";
    const itemRows: string[] = [];

    if (modal === "palette") {
      title = "HARNESS COMMAND PALETTE";
      subtitle = "↑/↓ Navigate · Enter Execute · Type to Filter · Esc Close";
      const cmds = getPaletteCommands().filter(
        (c) => !modalFilter.trim() || `${c.label} ${c.desc} ${c.key}`.toLowerCase().includes(modalFilter.toLowerCase()),
      );
      modalIndex = Math.max(0, Math.min(Math.max(0, cmds.length - 1), modalIndex));
      cmds.slice(0, 12).forEach((c, i) => {
        const sel = i === modalIndex;
        const prefix = sel ? `${fg(th.secondary)}${BOLD}▸ ` : `  `;
        const rowBg = sel ? bg(th.primary) : bgM;
        const left = `${prefix}${sel ? fg("#FFFFFF") + BOLD : fg(th.text)}${c.label}${RST}${rowBg}`;
        const right = `${fg(sel ? "#FFFFFF" : th.warning)}${c.key} ${fg(sel ? "#E2DEFF" : th.muted)}${c.desc}${RST}${rowBg}`;
        const gap = Math.max(1, innerW - visLen(left) - visLen(right));
        itemRows.push(`${rowBg}${left}${" ".repeat(gap)}${right}${RST}`);
      });
    } else if (modal === "models") {
      title = `MODELS  [${POLICIES.map((p) => (p === policyFilter ? `●${p.toUpperCase()}` : p)).join(" · ")}]`;
      subtitle = "Type to filter · Tab Policy · ↑/↓ Pick · Enter Switch Live";
      const list = getFilteredModels();
      modalIndex = Math.max(0, Math.min(Math.max(0, list.length - 1), modalIndex));
      const winStart = Math.max(0, modalIndex - 6);
      list.slice(winStart, winStart + 13).forEach((m, offset) => {
        const realIdx = winStart + offset;
        const sel = realIdx === modalIndex;
        const isAct = m.providerId === activeProviderId && m.id === activeModelId;
        const rowBg = sel ? bg(th.primary) : bgM;
        const dot = isAct ? `${fg(th.success)}●` : m.policy === "uncensored" ? `${fg(th.warning)}◆` : `${fg(th.muted)}○`;
        const left = `${rowBg} ${dot} ${sel ? fg("#FFFFFF") + BOLD : fg(th.text)}${m.id}${RST}${rowBg}`;
        const polTag = m.policy === "uncensored" ? "OPEN" : m.policy === "local" ? "LOCAL" : "";
        const right = `${fg(sel ? "#E8FE96" : th.warning)}${polTag ? `${polTag} ` : ""}${fg(sel ? "#DFDBDD" : th.muted)}${m.providerName.slice(0, 16)}${RST}${rowBg}`;
        const gap = Math.max(1, innerW - visLen(left) - visLen(right));
        itemRows.push(`${rowBg}${truncVis(left, innerW - visLen(right) - 1)}${rowBg}${" ".repeat(Math.max(1, gap))}${right}${RST}`);
      });
      if (list.length === 0) itemRows.push(`${bgM}  ${fg(th.muted)}No models match "${modalFilter}" (${policyFilter})${RST}`);
    } else if (modal === "orch") {
      const strat = ORCH_STRATEGIES[orchStrategyIdx];
      title = `MULTI-MODEL ORCHESTRATOR  [${orchEnabled ? "ON" : "OFF"} · ${strat.label}]`;
      subtitle = "Space Toggle Model (2-5) · Tab Strategy · A Toggle ON/OFF · Enter Done";
      const list = getFilteredModels();
      modalIndex = Math.max(0, Math.min(Math.max(0, list.length - 1), modalIndex));
      const winStart = Math.max(0, modalIndex - 5);
      list.slice(winStart, winStart + 12).forEach((m, offset) => {
        const realIdx = winStart + offset;
        const sel = realIdx === modalIndex;
        const picked = orchTargets.find((t) => t.providerId === m.providerId && t.modelId === m.id);
        const rowBg = sel ? bg(th.primary) : bgM;
        const box = picked ? `${fg(th.success)}[✓]` : `${fg(th.muted)}[ ]`;
        const roleTag = picked ? `${fg(th.warning)} ${picked.role.toUpperCase()}` : "";
        const left = `${rowBg} ${box} ${sel ? fg("#FFFFFF") + BOLD : fg(th.text)}${m.id}${roleTag}${RST}${rowBg}`;
        const right = `${fg(sel ? "#DFDBDD" : th.muted)}${m.providerName.slice(0, 14)}${RST}${rowBg}`;
        const gap = Math.max(1, innerW - visLen(left) - visLen(right));
        itemRows.push(`${rowBg}${truncVis(left, innerW - visLen(right) - 1)}${rowBg}${" ".repeat(Math.max(1, gap))}${right}${RST}`);
      });
    } else if (modal === "effort") {
      title = "REASONING EFFORT DEPTH";
      subtitle = "↑/↓ Choose Level · Enter Apply · Esc Cancel";
      EFFORT_LEVELS.forEach((e, i) => {
        const sel = i === modalIndex;
        const rowBg = sel ? bg(th.primary) : bgM;
        const bar = `${fg(sel ? "#FFFFFF" : th.secondary)}${"■".repeat(e.bar)}${fg(sel ? "#AAA2FF" : th.subtle)}${"□".repeat(7 - e.bar)}`;
        const line = `${rowBg} ${sel ? fg("#FFFFFF") + BOLD + "▸ " : "  "}${e.label.padEnd(8)} ${bar}  ${fg(sel ? "#F0EEFF" : th.muted)}${e.desc}${RST}${rowBg}`;
        itemRows.push(padRightVis(line, innerW, rowBg));
      });
    } else if (modal === "mode") {
      title = "HARNESS EXECUTION MODE";
      subtitle = "↑/↓ Select Mode · Enter Apply";
      HARNESS_MODES.forEach((m, i) => {
        const sel = i === modalIndex;
        const rowBg = sel ? bg(th.primary) : bgM;
        const line = `${rowBg} ${sel ? fg("#FFFFFF") + BOLD + "▸ " : "  "}${m.label.padEnd(13)} ${fg(sel ? "#F0EEFF" : th.muted)}${m.desc}${RST}${rowBg}`;
        itemRows.push(padRightVis(line, innerW, rowBg));
      });
    } else if (modal === "perm") {
      title = "TOOL PERMISSION MODE";
      subtitle = "↑/↓ Select Security Policy · Enter Apply";
      PERMISSION_MODES.forEach((p, i) => {
        const sel = i === modalIndex;
        const rowBg = sel ? bg(th.primary) : bgM;
        const line = `${rowBg} ${sel ? fg("#FFFFFF") + BOLD + "▸ " : "  "}${p.label.padEnd(14)} ${fg(sel ? "#F0EEFF" : th.muted)}${p.desc}${RST}${rowBg}`;
        itemRows.push(padRightVis(line, innerW, rowBg));
      });
    } else if (modal === "theme") {
      title = "CHARM CRUSH COLOR THEMES";
      subtitle = "↑/↓ Live Preview · Enter Confirm";
      CRUSH_THEMES.forEach((t, i) => {
        const sel = i === modalIndex;
        const rowBg = sel ? bg(t.primary) : bgM;
        const swatches = `${fg(t.primary)}●${fg(t.secondary)}●${fg(t.accent)}●${fg(t.success)}●${fg(t.warning)}●`;
        const line = `${rowBg} ${sel ? fg("#FFFFFF") + BOLD + "▸ " : "  "}${t.name.padEnd(20)} ${swatches}${RST}${rowBg}`;
        itemRows.push(padRightVis(line, innerW, rowBg));
      });
    } else if (modal === "sessions") {
      title = "DESKTOP SESSIONS (LIVE SQLITE SYNC)";
      subtitle = "↑/↓ Pick Session · Enter Load Transcript";
      modalIndex = Math.max(0, Math.min(Math.max(0, chatList.length - 1), modalIndex));
      chatList.slice(0, 12).forEach((c, i) => {
        const sel = i === modalIndex;
        const rowBg = sel ? bg(th.primary) : bgM;
        const mark = c.id === chatId ? `${fg(th.success)}● ` : "  ";
        const line = `${rowBg} ${mark}${sel ? fg("#FFFFFF") + BOLD : fg(th.text)}${c.title.slice(0, innerW - 18).padEnd(innerW - 18)} ${fg(sel ? "#E2DEFF" : th.muted)}${(c.harnessMode ?? "chat").slice(0, 11)}${RST}${rowBg}`;
        itemRows.push(padRightVis(line, innerW, rowBg));
      });
      if (chatList.length === 0) itemRows.push(`${bgM}  ${fg(th.muted)}No sessions found${RST}`);
    }

    const showFilterBar = modal === "palette" || modal === "models" || modal === "orch";
    const totalBoxH = itemRows.length + (showFilterBar ? 6 : 5);
    const startRow = Math.max(2, Math.floor((rows - totalBoxH) / 2));
    const startCol = Math.max(2, Math.floor((cols - boxW) / 2));

    let buf = "";
    const put = (r: number, line: string) => {
      buf += `\x1b[${r};${startCol}H${line}${RST}`;
    };

    let curR = startRow;
    put(curR++, `${bgM}${fg(th.secondary)}╭${"─".repeat(boxW - 2)}╮`);
    put(curR++, `${bgM}${fg(th.secondary)}│ ${fg(th.secondary)}${BOLD}${padRightVis(title, innerW, bgM)}${fg(th.secondary)} │`);
    put(curR++, `${bgM}${fg(th.secondary)}│ ${fg(th.muted)}${padRightVis(subtitle, innerW, bgM)}${fg(th.secondary)} │`);
    if (showFilterBar) {
      const fLine = `${fg(th.accent)}❯ ${fg(th.text)}${modalFilter}${fg(th.secondary)}▌`;
      put(curR++, `${bgM}${fg(th.secondary)}│ ${padRightVis(fLine, innerW, bgM)}${fg(th.secondary)} │`);
    }
    put(curR++, `${bgM}${fg(th.border)}├${"─".repeat(boxW - 2)}┤`);
    for (const rLine of itemRows) {
      put(curR++, `${bgM}${fg(th.secondary)}│ ${padRightVis(rLine, innerW, bgM)}${bgM}${fg(th.secondary)} │`);
    }
    put(curR++, `${bgM}${fg(th.secondary)}╰${"─".repeat(boxW - 2)}╯`);
    return buf;
  };

  let renderScheduled = false;
  const render = () => {
    const th = CRUSH_THEMES[modal === "theme" ? modalIndex : themeIdx] ?? CRUSH_THEMES[0];
    const cols = Math.max(60, process.stdout.columns || 120);
    const rows = Math.max(18, process.stdout.rows || 34);
    const bgMain = bg(th.bg);
    const bgSurf = bg(th.surface);

    const sidebarVisible = showSidebar && cols >= 92;
    const sbW = sidebarVisible ? Math.min(31, Math.max(25, Math.floor(cols * 0.25))) : 0;
    const mainW = sidebarVisible ? cols - sbW - 1 : cols;
    const bodyH = Math.max(6, rows - 5); // Row 1 header, bodyH rows, 3 input box rows, 1 footer

    // 1. Top Charmbracelet Crush Brand Header with Diagonal Stripes
    const brandTitle = `${BOLD}${gradientText(" CRUSH × KX3 CODEX ", th.secondary, th.primary)}${RST}${bgSurf}`;
    const rightMeta = streamingNow
      ? ` ${fg(th.secondary)}${SPINNER[spinnerTick % SPINNER.length]} ${activeToolName || "STREAMING"}${RST}${bgSurf}  ${fg(th.warning)}${currentMode}${RST}${bgSurf} `
      : ` ${fg(th.success)}●${RST}${bgSurf} ${fg(th.text)}${activeModelId.slice(0, 26)}${RST}${bgSurf}  ${fg(th.accent)}${currentMode}${RST}${bgSurf} `;
    const stripeCount = Math.max(4, cols - visLen(brandTitle) - visLen(rightMeta) - 2);
    const stripes = gradientText("╱".repeat(stripeCount), th.secondary, th.accent);
    const headerRow = `${bgSurf}${brandTitle} ${stripes}${bgSurf} ${rightMeta}${RST}`;

    // 2. Main Viewport + Sidebar Lines
    const allLines = formatTranscriptLines(mainW, th);
    const maxScroll = Math.max(0, allLines.length - bodyH);
    scrollOffset = Math.max(0, Math.min(maxScroll, scrollOffset));
    const endIdx = allLines.length - scrollOffset;
    const startIdx = Math.max(0, endIdx - bodyH);
    const visibleMain = allLines.slice(startIdx, endIdx);
    while (visibleMain.length < bodyH) visibleMain.push("");

    const sbLines = sidebarVisible ? buildSidebarLines(sbW, bodyH, th) : [];

    // 3. Input Composer Box (3 lines: top border, prompt input, bottom border)
    const borderCol = streamingNow ? fg(th.secondary) : fg(th.primary);
    const noticeBadge = statusNotice ? ` ${fg(th.warning)}● ${statusNotice} ` : orchEnabled ? ` ${fg(th.secondary)}◈ ORCH ×${orchTargets.length} ` : "";
    const topDashLen = Math.max(2, cols - 2 - visLen(noticeBadge));
    const inputTop = `${bgMain}${borderCol}╭${"─".repeat(Math.min(3, topDashLen))}${noticeBadge}${borderCol}${"─".repeat(Math.max(0, topDashLen - 3))}╮${RST}`;

    const promptPrefix = streamingNow ? `${fg(th.danger)}${BOLD} ⏸ ` : `${fg(th.secondary)}${BOLD} ❯ `;
    const inputAvail = Math.max(10, cols - 6);
    const placeholder = streamingNow
      ? `${fg(th.muted)}Streaming… press Ctrl+C or Esc to cancel immediately`
      : `${fg(th.subtle)}Ask KX3 Codex… (Ctrl+P options · /orch · /model · /effort)`;
    let shownInput = inputBuf;
    let cursorOffsetInShown = inputCursor;
    if (inputBuf.length > inputAvail) {
      const start = Math.max(0, inputCursor - inputAvail + 2);
      shownInput = inputBuf.slice(start, start + inputAvail);
      cursorOffsetInShown = inputCursor - start;
    }
    const inputBody = inputBuf.length > 0 ? `${fg(th.text)}${shownInput}` : placeholder;
    const inputMid = `${bgMain}${borderCol}│${RST}${bgMain}${promptPrefix}${padRightVis(inputBody, inputAvail, bgMain)} ${borderCol}│${RST}`;
    const inputBot = `${bgMain}${borderCol}╰${"─".repeat(cols - 2)}╯${RST}`;

    // 4. Bottom Keycap Footer Ribbon
    const keycap = (k: string, label: string, c: string) => `${fg(c)}${BOLD}${k}${RST}${bgSurf} ${fg(th.muted)}${label}${RST}${bgSurf}`;
    const footerContent =
      " " +
      [
        keycap("^P", "Palette", th.secondary),
        keycap("^K", "Models", th.accent),
        keycap("^O", "Orch", th.primary),
        keycap("^E", "Effort", th.warning),
        keycap("^L", "Mode", th.success),
        keycap("^S", "Sessions", th.accent),
        keycap("^T", "Theme", th.secondary),
        keycap("^C", "Cancel", th.danger),
        keycap("^Q", "Quit", th.muted),
      ].join(` ${fg(th.subtle)}·${RST}${bgSurf} `);
    const footerRow = `${bgSurf}${padRightVis(footerContent, cols, bgSurf)}${RST}`;

    let frame = "\x1b[?25l\x1b[H";
    frame += padRightVis(headerRow, cols, bgSurf) + "\r\n";

    for (let r = 0; r < bodyH; r++) {
      const leftPart = padRightVis(`${bgMain}${visibleMain[r] ?? ""}`, mainW, bgMain);
      if (sidebarVisible) {
        frame += `${leftPart}${bgMain}${fg(th.border)}│${sbLines[r] ?? ""}${RST}\r\n`;
      } else {
        frame += `${leftPart}${RST}\r\n`;
      }
    }

    frame += inputTop + "\r\n";
    frame += inputMid + "\r\n";
    frame += inputBot + "\r\n";
    frame += footerRow;

    if (modal !== "none") {
      frame += renderModalOverlay(cols, rows, th);
    }

    // Place terminal cursor inside input bar (hidden when modal open)
    if (modal === "none" && !streamingNow) {
      const cursorRow = rows - 2;
      const cursorCol = Math.min(cols - 2, 5 + cursorOffsetInShown);
      frame += `\x1b[${cursorRow};${cursorCol}H\x1b[?25h`;
    }

    process.stdout.write(frame);
    renderScheduled = false;
  };

  const scheduleRender = () => {
    if (renderScheduled) return;
    renderScheduled = true;
    setTimeout(render, 16);
  };

  const runStreamedTurn = async (userPrompt: string, triggerFn: () => Promise<void>, metaLabel: string) => {
    entries.push({ role: "user", text: userPrompt });
    const assistantEntry: TranscriptEntry = { role: "assistant", text: "", meta: metaLabel, tools: [] };
    entries.push(assistantEntry);
    scrollOffset = 0;

    const ac = new AbortController();
    activeAbort = ac;
    streamingNow = true;
    streamStartedAt = performance.now();
    activeToolName = "";
    let firstTokenMs: number | null = null;
    let totalChars = 0;
    render();

    const spinTimer = setInterval(() => {
      spinnerTick++;
      scheduleRender();
    }, 90);

    try {
      const streamRes = await fetch(`${baseUrl}/v1/chats/${encodeURIComponent(chatId)}/stream`, {
        headers,
        signal: ac.signal,
      });
      if (!streamRes.body) throw new Error("SSE stream unavailable");
      await triggerFn();

      const reader = streamRes.body.getReader();
      const dec = new TextDecoder();
      let buf = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx: number;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
          if (!dataLine) continue;
          let payload: {
            content?: string;
            activeToolName?: string | null;
            status?: string;
            errorText?: string;
          };
          try {
            payload = JSON.parse(dataLine.slice(5).trim());
          } catch {
            continue;
          }
          if (payload.activeToolName) {
            activeToolName = payload.activeToolName;
            if (!assistantEntry.tools!.includes(payload.activeToolName)) {
              assistantEntry.tools!.push(payload.activeToolName);
            }
            scheduleRender();
          }
          if (typeof payload.content === "string" && payload.content.length > assistantEntry.text.length) {
            if (firstTokenMs === null) firstTokenMs = Math.round(performance.now() - streamStartedAt);
            totalChars = payload.content.length;
            assistantEntry.text = payload.content;
            scheduleRender();
          }
          if (payload.status === "done" || payload.status === "error") {
            const elapsedSec = Math.max(0.05, (performance.now() - streamStartedAt) / 1000);
            const tokPerSec = Math.round(totalChars / 4 / elapsedSec);
            lastTtftMs = firstTokenMs ?? 0;
            lastTokPerSec = tokPerSec;
            if (payload.status === "error") {
              assistantEntry.error = true;
              assistantEntry.text += `\n[error] ${payload.errorText ?? "failed"}`;
            } else if (payload.errorText === "Cancelled") {
              assistantEntry.summary = `── Cancelled · ${elapsedSec.toFixed(1)}s ──`;
            } else {
              assistantEntry.summary = `── Work Summary · ${elapsedSec.toFixed(1)}s · TTFT ${lastTtftMs}ms · ~${tokPerSec} tok/s ──`;
            }
            await reader.cancel();
            return;
          }
        }
      }
    } catch (err) {
      if (ac.signal.aborted) {
        assistantEntry.summary = `── Cancelled ──`;
      } else {
        assistantEntry.error = true;
        assistantEntry.text = err instanceof Error ? err.message : String(err);
      }
    } finally {
      clearInterval(spinTimer);
      streamingNow = false;
      activeToolName = "";
      activeAbort = null;
      void refreshMetadata().then(render);
      render();
    }
  };

  const handleSubmit = async (raw: string) => {
    const line = raw.trim();
    if (!line) return;
    promptHistory.push(line);
    historyIdx = promptHistory.length;

    if (line === "/quit" || line === "/exit") return cleanupAndExit(0);
    if (line === "/clear") {
      entries = [];
      scrollOffset = 0;
      render();
      return;
    }
    if (line === "/model" || line.startsWith("/model ")) {
      openModal("models");
      modalFilter = line.slice(6).trim();
      render();
      return;
    }
    if (line === "/orch") return openModal("orch");
    if (line === "/effort") return openModal("effort");
    if (line === "/mode") return openModal("mode");
    if (line === "/theme") return openModal("theme");
    if (line === "/perm") return openModal("perm");
    if (line === "/sessions") return void openSessionsModal();
    if (line === "/new") {
      const next = await apiPost<{ chat: { id: string } }>("/v1/chats", { title: "KX3 Codex TUI", harnessMode: currentMode });
      chatId = next.chat.id;
      entries = [];
      scrollOffset = 0;
      setNotice(`Fresh session ${chatId.slice(0, 8)}`);
      return;
    }
    if (line === "/compact") {
      setNotice("Compacting…");
      const res = await apiPost<{ ok: boolean; error?: string }>(`/v1/chats/${encodeURIComponent(chatId)}/compact`, {}).catch((e) => ({
        ok: false,
        error: String(e),
      }));
      setNotice(res.ok ? "Compacted" : res.error ?? "Compact failed");
      return;
    }
    if (line.startsWith("/mode ")) {
      currentMode = line.slice(6).trim() || "ultra_codex";
      setNotice(`Mode → ${currentMode}`);
      return;
    }
    if (line.startsWith("/orch ")) {
      const prompt = line.slice(6).trim();
      const strat = ORCH_STRATEGIES[orchStrategyIdx];
      await runStreamedTurn(
        prompt,
        () =>
          apiPost(`/v1/chats/${encodeURIComponent(chatId)}/orchestrate`, {
            prompt,
            strategy: strat.id,
            targets: orchTargets,
            harnessMode: currentMode,
          }),
        `orch:${strat.label}`,
      );
      return;
    }

    if (orchEnabled && orchTargets.length >= 2) {
      const strat = ORCH_STRATEGIES[orchStrategyIdx];
      await runStreamedTurn(
        line,
        () =>
          apiPost(`/v1/chats/${encodeURIComponent(chatId)}/orchestrate`, {
            prompt: line,
            strategy: strat.id,
            targets: orchTargets,
            harnessMode: currentMode,
          }),
        `orch ×${orchTargets.length} · ${strat.label}`,
      );
      return;
    }

    await runStreamedTurn(
      line,
      () => apiPost(`/v1/chats/${encodeURIComponent(chatId)}/send`, { text: line, harnessMode: currentMode }),
      `${activeModelId} · ${currentMode}`,
    );
  };

  const applyModalEnter = async () => {
    if (modal === "palette") {
      const cmds = getPaletteCommands().filter(
        (c) => !modalFilter.trim() || `${c.label} ${c.desc} ${c.key}`.toLowerCase().includes(modalFilter.toLowerCase()),
      );
      const picked = cmds[modalIndex];
      modal = "none";
      if (picked) await picked.run();
      render();
      return;
    }
    if (modal === "models") {
      const list = getFilteredModels();
      const chosen = list[modalIndex];
      modal = "none";
      if (chosen) {
        await apiPost(`/v1/chats/${encodeURIComponent(chatId)}/model`, {
          providerId: chosen.providerId,
          modelId: chosen.id,
          reasoningEffort: activeEffort === "" ? null : activeEffort,
        });
        activeProviderId = chosen.providerId;
        activeModelId = chosen.id;
        setNotice(`Model → ${chosen.id}`);
      } else {
        render();
      }
      return;
    }
    if (modal === "orch") {
      modal = "none";
      setNotice(orchEnabled ? `Orchestrator ON (${orchTargets.length} models)` : "Orchestrator OFF");
      return;
    }
    if (modal === "effort") {
      const chosen = EFFORT_LEVELS[modalIndex];
      modal = "none";
      if (chosen) {
        activeEffort = chosen.id;
        if (activeProviderId && activeModelId) {
          await apiPost(`/v1/chats/${encodeURIComponent(chatId)}/model`, {
            providerId: activeProviderId,
            modelId: activeModelId,
            reasoningEffort: chosen.id === "" ? null : chosen.id,
          }).catch(() => undefined);
        }
        setNotice(`Effort → ${chosen.label}`);
      }
      return;
    }
    if (modal === "mode") {
      const chosen = HARNESS_MODES[modalIndex];
      modal = "none";
      if (chosen) {
        currentMode = chosen.id;
        setNotice(`Mode → ${chosen.label}`);
      }
      return;
    }
    if (modal === "perm") {
      const chosen = PERMISSION_MODES[modalIndex];
      modal = "none";
      if (chosen) {
        await apiPost("/v1/settings/permission", { permissionMode: chosen.id }).catch(() => undefined);
        permissionMode = chosen.id;
        setNotice(`Permissions → ${chosen.label}`);
      }
      return;
    }
    if (modal === "theme") {
      themeIdx = modalIndex;
      modal = "none";
      setNotice(`Theme → ${CRUSH_THEMES[themeIdx].name}`);
      return;
    }
    if (modal === "sessions") {
      const chosen = chatList[modalIndex];
      modal = "none";
      if (chosen) {
        chatId = chosen.id;
        if (chosen.harnessMode) currentMode = chosen.harnessMode;
        const mRes = await apiGet<{ messages: Array<{ role: string; content: string; modelId?: string | null }> }>(
          `/v1/chats/${encodeURIComponent(chatId)}/messages`,
        ).catch(() => ({ messages: [] }));
        entries = mRes.messages
          .filter((m) => m.role === "USER" || m.role === "ASSISTANT")
          .map((m) => ({
            role: m.role === "USER" ? "user" : "assistant",
            text: m.content,
            meta: m.modelId ?? undefined,
          }));
        scrollOffset = 0;
        setNotice(`Loaded: ${chosen.title.slice(0, 28)}`);
      }
    }
  };

  let exited = false;
  const cleanupAndExit = (code = 0) => {
    if (exited) return;
    exited = true;
    try {
      process.stdin.setRawMode(false);
    } catch {
      /* ignore */
    }
    process.stdout.write("\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l\x1b[0m");
    process.exit(code);
  };

  // Enter Alternate Screen + Mouse Scroll + Raw Keypress Mode
  process.stdout.write("\x1b[?1049h\x1b[?1000h\x1b[?1006h");
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();

  process.stdout.on("resize", render);
  process.on("SIGINT", () => cleanupAndExit(0));

  // Mouse wheel SGR sequence listener (scrolls transcript cleanly)
  process.stdin.on("data", (buf: Buffer) => {
    const s = buf.toString("utf8");
    if (s.includes("\x1b[<64;")) {
      scrollOffset += 3;
      render();
    } else if (s.includes("\x1b[<65;")) {
      scrollOffset = Math.max(0, scrollOffset - 3);
      render();
    }
  });

  process.stdin.on("keypress", (str: string | undefined, key: readline.Key) => {
    if (!key) return;
    // Ignore raw mouse escape chunks
    if (key.sequence && key.sequence.startsWith("\x1b[<")) return;

    // Global Quit: Ctrl+Q
    if (key.ctrl && key.name === "q") {
      cleanupAndExit(0);
      return;
    }

    // Instant Preemptive Cancel: Ctrl+C (cancels stream if active, closes modal if open, clears input, or quits on empty)
    if (key.ctrl && key.name === "c") {
      if (streamingNow) {
        void apiPost(`/v1/chats/${encodeURIComponent(chatId)}/cancel`, {}).catch(() => undefined);
        activeAbort?.abort();
        setNotice("Cancelled");
        return;
      }
      if (modal !== "none") {
        modal = "none";
        render();
        return;
      }
      if (inputBuf.length > 0) {
        inputBuf = "";
        inputCursor = 0;
        render();
        return;
      }
      cleanupAndExit(0);
      return;
    }

    if (key.name === "escape") {
      if (modal !== "none") {
        modal = "none";
        render();
        return;
      }
      if (streamingNow) {
        void apiPost(`/v1/chats/${encodeURIComponent(chatId)}/cancel`, {}).catch(() => undefined);
        activeAbort?.abort();
        setNotice("Cancelled");
        return;
      }
    }

    // Global Crush Hotkeys
    if (key.ctrl && key.name === "p") return openModal(modal === "palette" ? "none" : "palette");
    if (key.ctrl && (key.name === "k" || key.name === "m")) return openModal(modal === "models" ? "none" : "models");
    if (key.ctrl && key.name === "o") return openModal(modal === "orch" ? "none" : "orch");
    if (key.ctrl && key.name === "e") return openModal(modal === "effort" ? "none" : "effort");
    if (key.ctrl && key.name === "l") return openModal(modal === "mode" ? "none" : "mode");
    if (key.ctrl && key.name === "t") return openModal(modal === "theme" ? "none" : "theme");
    if (key.ctrl && key.name === "s") return void (modal === "sessions" ? openModal("none") : openSessionsModal());
    if (key.ctrl && key.name === "b") {
      showSidebar = !showSidebar;
      render();
      return;
    }
    if (key.ctrl && key.name === "n" && !streamingNow) {
      void apiPost<{ chat: { id: string } }>("/v1/chats", { title: "KX3 Codex TUI", harnessMode: currentMode }).then((n) => {
        chatId = n.chat.id;
        entries = [];
        scrollOffset = 0;
        setNotice(`New session ${chatId.slice(0, 8)}`);
      });
      return;
    }

    // Modal Navigation & Filtering
    if (modal !== "none") {
      if (key.name === "up") {
        modalIndex = Math.max(0, modalIndex - 1);
        render();
        return;
      }
      if (key.name === "down") {
        modalIndex++;
        const maxMap: Record<ModalKind, number> = {
          none: 0,
          palette: getPaletteCommands().length - 1,
          models: Math.max(0, getFilteredModels().length - 1),
          orch: Math.max(0, getFilteredModels().length - 1),
          effort: EFFORT_LEVELS.length - 1,
          mode: HARNESS_MODES.length - 1,
          perm: PERMISSION_MODES.length - 1,
          theme: CRUSH_THEMES.length - 1,
          sessions: Math.max(0, chatList.length - 1),
        };
        modalIndex = Math.min(maxMap[modal], modalIndex);
        render();
        return;
      }
      if (key.name === "return") {
        void applyModalEnter();
        return;
      }
      if (key.name === "tab") {
        if (modal === "models") {
          policyFilter = POLICIES[(POLICIES.indexOf(policyFilter) + 1) % POLICIES.length];
          modalIndex = 0;
          render();
        } else if (modal === "orch") {
          orchStrategyIdx = (orchStrategyIdx + 1) % ORCH_STRATEGIES.length;
          render();
        }
        return;
      }
      if (modal === "orch" && key.name === "space") {
        const list = getFilteredModels();
        const item = list[modalIndex];
        if (item) {
          const existsIdx = orchTargets.findIndex((t) => t.providerId === item.providerId && t.modelId === item.id);
          if (existsIdx >= 0) {
            orchTargets.splice(existsIdx, 1);
            if (orchTargets.length < 2) orchEnabled = false;
          } else if (orchTargets.length < 5) {
            const roles: Array<"architect" | "coder" | "reviewer"> = ["coder", "reviewer", "architect"];
            orchTargets.push({
              providerId: item.providerId,
              modelId: item.id,
              role: roles[orchTargets.length % roles.length],
            });
            if (orchTargets.length >= 2) orchEnabled = true;
          }
          render();
        }
        return;
      }
      if (modal === "orch" && str && str.toLowerCase() === "a" && !modalFilter) {
        if (orchTargets.length >= 2) orchEnabled = !orchEnabled;
        render();
        return;
      }
      if (modal === "palette" || modal === "models" || modal === "orch") {
        if (key.name === "backspace") {
          modalFilter = modalFilter.slice(0, -1);
          modalIndex = 0;
          render();
          return;
        }
        if (str && !key.ctrl && !key.meta && str.length === 1 && str >= " ") {
          modalFilter += str;
          modalIndex = 0;
          render();
          return;
        }
      }
      return;
    }

    // Main Transcript Scrolling
    if (key.name === "pageup") {
      scrollOffset += 8;
      render();
      return;
    }
    if (key.name === "pagedown") {
      scrollOffset = Math.max(0, scrollOffset - 8);
      render();
      return;
    }

    // Input Box Editing
    if (streamingNow) return;
    if (key.name === "return") {
      const toSend = inputBuf;
      inputBuf = "";
      inputCursor = 0;
      render();
      void handleSubmit(toSend);
      return;
    }
    if (key.name === "backspace") {
      if (inputCursor > 0) {
        inputBuf = inputBuf.slice(0, inputCursor - 1) + inputBuf.slice(inputCursor);
        inputCursor--;
        render();
      }
      return;
    }
    if (key.name === "delete") {
      if (inputCursor < inputBuf.length) {
        inputBuf = inputBuf.slice(0, inputCursor) + inputBuf.slice(inputCursor + 1);
        render();
      }
      return;
    }
    if (key.name === "left") {
      inputCursor = Math.max(0, inputCursor - 1);
      render();
      return;
    }
    if (key.name === "right") {
      inputCursor = Math.min(inputBuf.length, inputCursor + 1);
      render();
      return;
    }
    if (key.name === "home") {
      inputCursor = 0;
      render();
      return;
    }
    if (key.name === "end") {
      inputCursor = inputBuf.length;
      render();
      return;
    }
    if (key.name === "up" && promptHistory.length > 0) {
      historyIdx = Math.max(0, historyIdx - 1);
      inputBuf = promptHistory[historyIdx] ?? "";
      inputCursor = inputBuf.length;
      render();
      return;
    }
    if (key.name === "down" && promptHistory.length > 0) {
      historyIdx = Math.min(promptHistory.length, historyIdx + 1);
      inputBuf = promptHistory[historyIdx] ?? "";
      inputCursor = inputBuf.length;
      render();
      return;
    }
    if (str && !key.ctrl && !key.meta && str >= " ") {
      inputBuf = inputBuf.slice(0, inputCursor) + str + inputBuf.slice(inputCursor);
      inputCursor += str.length;
      render();
    }
  });

  render();
}

if (require.main === module) {
  void runMain().catch((err) => {
    process.stdout.write("\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l\x1b[0m");
    console.error(`\x1b[38;2;255;87;125m${err instanceof Error ? err.message : String(err)}\x1b[0m`);
    process.exit(1);
  });
}
