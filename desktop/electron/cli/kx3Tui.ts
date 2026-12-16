import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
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
  refresh?: boolean;
}

export function parseKx3CliArgs(argv: string[]): Kx3CliArgs {
  const args = [...argv];
  let model: string | undefined;
  let mode: string | undefined;
  let policy: Kx3CliArgs["policy"] = "all";
  let refresh = false;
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
    } else if (a === "--refresh" || a === "-r") {
      refresh = true;
    } else {
      positional.push(a);
    }
  }

  if (positional[0] === "run") {
    return { command: "run", prompt: positional.slice(1).join(" ").trim(), model, mode, policy, ...(refresh ? { refresh: true } : {}) };
  }
  if (positional[0] === "models") {
    return { command: "models", model, mode, policy, ...(refresh ? { refresh: true } : {}) };
  }
  return { command: "interactive", model, mode, policy, ...(refresh ? { refresh: true } : {}) };
}

export function buildRpcAuthHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

/**
 * Incremental ANSI line-diff renderer: emits cursor-positioned writes ONLY for rows that changed
 * between frames (~150-350 bytes per streaming token instead of 20-40 KB full-screen redraws).
 */
export function computeDiffFrame(prevLines: string[], nextLines: string[], forceFull = false): string {
  const out: string[] = ["\x1b[?25l"];
  const full = forceFull || prevLines.length !== nextLines.length;
  for (let r = 0; r < nextLines.length; r++) {
    if (full || prevLines[r] !== nextLines[r]) {
      out.push(`\x1b[${r + 1};1H${nextLines[r]}`);
    }
  }
  return out.join("");
}

export interface CustomCliAsciiPayload {
  name?: string;
  cliCols: number;
  cliRows: number;
  cliAsciiRows: string[];
  cliColorRows: string[];
}

export function renderCustomAsciiAnsiLines(art: CustomCliAsciiPayload): string[] {
  const out: string[] = [];
  for (let y = 0; y < art.cliRows; y++) {
    const chars = art.cliAsciiRows[y] ?? "";
    const colors = art.cliColorRows[y] ?? "";
    let line = "";
    let prevCol = "";
    for (let x = 0; x < art.cliCols; x++) {
      const ch = chars[x] ?? " ";
      if (ch === " ") {
        line += " ";
        continue;
      }
      const hex = colors.slice(x * 3, x * 3 + 3);
      if (hex.length === 3 && hex !== prevCol) {
        const r = parseInt(hex[0], 16) * 17;
        const g = parseInt(hex[1], 16) * 17;
        const b = parseInt(hex[2], 16) * 17;
        line += `\x1b[38;2;${r};${g};${b}m`;
        prevCol = hex;
      }
      line += ch;
    }
    out.push(line + "\x1b[0m");
  }
  return out;
}

export function detectInlineTrigger(input: string, cursor: number): { kind: "slash" | "file"; query: string; start: number } | null {
  const before = input.slice(0, cursor);
  if (/^\/[a-zA-Z0-9_-]*$/.test(before)) {
    return { kind: "slash", query: before.slice(1).toLowerCase(), start: 0 };
  }
  const atMatch = /(?:^|\s)@([^\s@]*)$/.exec(before);
  if (atMatch) {
    const query = atMatch[1] ?? "";
    const start = before.length - query.length - 1;
    return { kind: "file", query, start };
  }
  return null;
}

function detectElevatedPrivilege(): boolean {
  try {
    if (process.platform === "win32") {
      execFileSync("net", ["session"], { stdio: "ignore", windowsHide: true, timeout: 1_200 });
      return true;
    }
    return typeof process.getuid === "function" && process.getuid() === 0;
  } catch {
    return false;
  }
}

function candidateUserDataDirs(): string[] {
  return [
    process.env.KX3_USER_DATA,
    path.join(os.homedir(), "AppData", "Roaming", "invokerkx3-desktop"),
    path.join(os.homedir(), "AppData", "Roaming", "InvokerKX3"),
    path.join(os.homedir(), ".config", "InvokerKX3"),
  ].filter((x): x is string => Boolean(x));
}

function readEndpointCandidate(): { baseUrl: string; token: string; dir: string } | null {
  for (const dir of candidateUserDataDirs()) {
    const epFile = path.join(dir, "rpc-endpoint.json");
    const tokFile = path.join(dir, "rpc-token");
    if (fs.existsSync(epFile) && fs.existsSync(tokFile)) {
      try {
        const ep = JSON.parse(fs.readFileSync(epFile, "utf8")) as { host?: string; port: number };
        const token = fs.readFileSync(tokFile, "utf8").trim();
        if (ep.port && token) {
          return { baseUrl: `http://${ep.host || "127.0.0.1"}:${ep.port}`, token, dir };
        }
      } catch {
        // try next candidate
      }
    }
  }
  return null;
}

async function isRpcAlive(baseUrl: string, token: string): Promise<boolean> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 550);
  try {
    const r = await fetch(`${baseUrl}/v1/health`, {
      headers: buildRpcAuthHeaders(token),
      signal: ac.signal,
    });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function resolveHeadlessLauncher(): { execPath: string; args: string[] } | null {
  for (const dir of candidateUserDataDirs()) {
    const launcherFile = path.join(dir, "rpc-launcher.json");
    if (!fs.existsSync(launcherFile)) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(launcherFile, "utf8")) as {
        execPath?: string;
        appPath?: string;
        isPackaged?: boolean;
      };
      if (meta.execPath && fs.existsSync(meta.execPath)) {
        const args = meta.isPackaged ? ["--headless"] : [...(meta.appPath ? [meta.appPath] : []), "--headless"];
        return { execPath: meta.execPath, args };
      }
    } catch {
      // ignore malformed file
    }
  }

  // Fallback relative to script location
  const localPackaged = path.resolve(__dirname, "..", "..", "..", "release", "win-unpacked", "InvokerKX3.exe");
  if (fs.existsSync(localPackaged)) {
    return { execPath: localPackaged, args: ["--headless"] };
  }
  return null;
}

export interface TuiPrefs {
  themeIdx: number;
  showSidebar: boolean;
  policyFilter: "all" | "uncensored" | "censored" | "local";
}

export function loadTuiPrefs(userDataDir: string): TuiPrefs {
  const defaults: TuiPrefs = { themeIdx: 0, showSidebar: true, policyFilter: "all" };
  if (!userDataDir) return defaults;
  try {
    const file = path.join(userDataDir, "tui-prefs.json");
    if (!fs.existsSync(file)) return defaults;
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<TuiPrefs>;
    const themeIdx =
      typeof raw.themeIdx === "number" && raw.themeIdx >= 0 && raw.themeIdx < CRUSH_THEMES.length
        ? Math.floor(raw.themeIdx)
        : 0;
    const showSidebar = typeof raw.showSidebar === "boolean" ? raw.showSidebar : true;
    const policyFilter =
      raw.policyFilter === "all" || raw.policyFilter === "uncensored" || raw.policyFilter === "censored" || raw.policyFilter === "local"
        ? raw.policyFilter
        : "all";
    return { themeIdx, showSidebar, policyFilter };
  } catch {
    return defaults;
  }
}

export function saveTuiPrefs(userDataDir: string, prefs: TuiPrefs): void {
  if (!userDataDir) return;
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(path.join(userDataDir, "tui-prefs.json"), JSON.stringify(prefs, null, 2), "utf8");
  } catch {
    // non-fatal prefs save failure
  }
}

/**
 * Fully autonomous RPC discovery: attaches immediately if InvokerKX3 Desktop is running,
 * OR automatically spawns `InvokerKX3.exe --headless` in the background (zero GUI window, full DPAPI vault!).
 */
async function ensureLiveEndpoint(): Promise<{ baseUrl: string; token: string; userDataDir: string; autoStarted: boolean }> {
  const existing = readEndpointCandidate();
  if (existing && (await isRpcAlive(existing.baseUrl, existing.token))) {
    return { baseUrl: existing.baseUrl, token: existing.token, userDataDir: existing.dir, autoStarted: false };
  }

  const launcher = resolveHeadlessLauncher();
  if (launcher) {
    process.stderr.write("\x1b[38;2;107;80;255m◆\x1b[0m Booting autonomous KX3 headless engine...\r");
    try {
      const child = spawn(launcher.execPath, launcher.args, {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      });
      child.unref();
    } catch {
      // fall through to polling/error
    }

    const deadline = Date.now() + 12_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 180));
      const cand = readEndpointCandidate();
      if (cand && (await isRpcAlive(cand.baseUrl, cand.token))) {
        process.stderr.write("                                              \r");
        return { baseUrl: cand.baseUrl, token: cand.token, userDataDir: cand.dir, autoStarted: true };
      }
    }
  }

  throw new Error(
    "InvokerKX3 RPC engine could not be reached or auto-started. Launch InvokerKX3.exe once to initialize %APPDATA%\\invokerkx3-desktop.",
  );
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
  primary: string;
  secondary: string;
  accent: string;
  success: string;
  warning: string;
  danger: string;
  text: string;
  muted: string;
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

const hexCache = new Map<string, [number, number, number]>();
function parseHex(hex: string): [number, number, number] {
  let v = hexCache.get(hex);
  if (!v) {
    const h = hex.replace("#", "");
    v = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    hexCache.set(hex, v);
  }
  return v;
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

const SLASH_SUGGESTIONS: Array<{ cmd: string; desc: string }> = [
  { cmd: "/rewind", desc: "Rewind conversation & code edits (Claude Code style)" },
  { cmd: "/fork", desc: "Fork current session into a new branch chat" },
  { cmd: "/map", desc: "Print compact Rust structural repo_map outline" },
  { cmd: "/rules", desc: "List or add declarative permission rules (/rules deny read_file(.env*))" },
  { cmd: "/diff", desc: "Inspect edited files & 1-click Undo / Redo" },
  { cmd: "/undo", desc: "Undo last file edit" },
  { cmd: "/redo", desc: "Redo last undone file edit" },
  { cmd: "/sys", desc: "Windows OS & hardware overview" },
  { cmd: "/drivers", desc: "Inspect loaded Windows kernel .sys drivers" },
  { cmd: "/procs", desc: "Inspect running processes & memory" },
  { cmd: "/kernel", desc: "Kernel boot config, WinDbg, minidumps & privileges" },
  { cmd: "/services", desc: "Active Windows services" },
  { cmd: "/net", desc: "Listening & active sockets (netstat -ano)" },
  { cmd: "/doctor", desc: "Full KX3 CLI, RPC, LSP, MCP & Admin diagnostics" },
  { cmd: "/init", desc: "Generate AGENTS.md project rules for this workspace" },
  { cmd: "/copy", desc: "Copy last AI reply to clipboard" },
  { cmd: "/export", desc: "Export session transcript to Markdown" },
  { cmd: "/model", desc: "Switch model (All / Uncensored / Local)" },
  { cmd: "/orch", desc: "Multi-Model Orchestrator (2–5 models)" },
  { cmd: "/effort", desc: "Reasoning effort depth" },
  { cmd: "/mode", desc: "Switch harness execution mode" },
  { cmd: "/perm", desc: "Switch tool permission mode" },
  { cmd: "/sessions", desc: "Browse & resume Desktop SQLite sessions" },
  { cmd: "/files", desc: "Fuzzy @file workspace picker" },
  { cmd: "/skills", desc: "Browse installed skills" },
  { cmd: "/mcp", desc: "Inspect connected MCP servers & tools" },
  { cmd: "/git", desc: "Show git branch & dirty status" },
  { cmd: "/commit", desc: "Stage & commit changes (/commit <msg>)" },
  { cmd: "/compact", desc: "Compact conversation context" },
  { cmd: "/ascii", desc: "Custom ASCII status (/ascii reset)" },
  { cmd: "/theme", desc: "Switch Crush color theme" },
  { cmd: "/refresh", desc: "Refresh live models from provider APIs" },
  { cmd: "/new", desc: "Start fresh session" },
  { cmd: "/clear", desc: "Clear screen viewport" },
  { cmd: "/quit", desc: "Exit KX3 Codex CLI" },
];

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

interface CheckpointMsg {
  id: string;
  role: string;
  content: string;
  createdAt: number;
}

interface RevisionItem {
  id: string;
  path: string;
  operation: string;
  added: number;
  removed: number;
  rolledBack: boolean;
  createdAt: number;
}

interface RevisionDiffData {
  revisionId: string;
  path: string;
  operation: string;
  beforeText: string;
  afterText: string;
  added: number;
  removed: number;
  rolledBack: boolean;
}

interface SkillItem {
  name: string;
  description: string;
  enabled: boolean;
  source: string;
}

interface PendingApprovalEvent {
  id: string;
  chatId: string;
  toolCallId?: string;
  toolName: string;
  argumentsJson: string;
  riskLevel: "low" | "sensitive" | "mcp";
}

interface PendingAskEvent {
  id: string;
  chatId: string;
  question: string;
  header?: string;
  options: Array<{ label: string; description?: string }>;
}

interface ChatStats {
  messagesCount: number;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  costUsd: number;
  revisionsCount: number;
}

interface TranscriptEntry {
  id: number;
  role: "user" | "assistant" | "system" | "shell";
  text: string;
  reasoning?: string;
  meta?: string;
  tools?: string[];
  summary?: string;
  error?: boolean;
  _cacheKey?: string;
  _cachedLines?: string[];
}

type ModalKind =
  | "none"
  | "palette"
  | "models"
  | "orch"
  | "effort"
  | "mode"
  | "theme"
  | "sessions"
  | "perm"
  | "diff"
  | "files"
  | "skills"
  | "rewind";

function buildQuickUnifiedDiff(beforeText: string, afterText: string, maxLines = 14): string[] {
  const a = beforeText ? beforeText.split(/\r?\n/) : [];
  const b = afterText ? afterText.split(/\r?\n/) : [];
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length && a[i] === b[j]) {
    i++;
    j++;
  }
  const startCtx = Math.max(0, i - 1);
  for (let c = startCtx; c < i && out.length < maxLines; c++) {
    out.push(`  ${a[c]}`);
  }
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= i && endB >= j && a[endA] === b[endB]) {
    endA--;
    endB--;
  }
  for (let r = i; r <= endA && out.length < maxLines; r++) {
    out.push(`- ${a[r]}`);
  }
  for (let n = j; n <= endB && out.length < maxLines; n++) {
    out.push(`+ ${b[n]}`);
  }
  if (out.length === 0) out.push("  (no textual line differences)");
  return out;
}

function copyTextToClipboard(text: string): boolean {
  try {
    if (process.platform === "win32") {
      const res = spawnSync("clip.exe", [], { input: text, encoding: "utf8", windowsHide: true });
      return res.status === 0;
    }
    const res = spawnSync("pbcopy", [], { input: text, encoding: "utf8" });
    return res.status === 0;
  } catch {
    return false;
  }
}

async function runMain(): Promise<void> {
  const parsed = parseKx3CliArgs(process.argv.slice(2));
  const { baseUrl, token, userDataDir, autoStarted } = await ensureLiveEndpoint();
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

  // Non-interactive subcommand: `kx3 models [--refresh]`
  if (parsed.command === "models") {
    const th = CRUSH_THEMES[0];
    const query = parsed.refresh ? "?refresh=1" : "?cached=1";
    const data = await apiGet<ModelsResp>(`/v1/models${query}`);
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
    const modelsData = await apiGet<ModelsResp>("/v1/models?cached=1");
    for (const p of modelsData.providers) {
      const hit = p.models.find((m) => m.id === parsed.model || m.id.endsWith(`/${parsed.model}`));
      if (hit) {
        await apiPost(`/v1/chats/${encodeURIComponent(chatId)}/model`, { providerId: p.providerId, modelId: hit.id });
        break;
      }
    }
  }

  // Non-interactive one-shot subcommand: `kx3 run "..."` (delta SSE -> direct stdout)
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
        let payload: { delta?: string; content?: string; status?: string; errorText?: string };
        try {
          payload = JSON.parse(dataLine.slice(5).trim());
        } catch {
          continue;
        }
        let chunk = "";
        if (typeof payload.delta === "string" && payload.delta.length > 0) {
          chunk = payload.delta;
        } else if (typeof payload.content === "string" && payload.content.length > printedLen) {
          chunk = payload.content.slice(printedLen);
          printedLen = payload.content.length;
        }
        if (chunk) {
          if (ttft === null) ttft = Math.round(performance.now() - t0);
          totalChars += chunk.length;
          process.stdout.write(chunk);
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
  // FULL-SCREEN AUTONOMOUS CRUSH × OPENCODE × CLAUDE-CODE HIGH-SPEED TUI
  // ============================================================================
  const isAdmin = detectElevatedPrivilege();
  const savedPrefs = loadTuiPrefs(userDataDir);
  let themeIdx = savedPrefs.themeIdx;
  let showSidebar = savedPrefs.showSidebar;
  let activeProviderId = "";
  let activeModelId = "default";
  let activeEffort: string = "";
  let permissionMode = "acceptEdits";
  let policyFilter: "all" | "uncensored" | "censored" | "local" =
    parsed.policy && parsed.policy !== "all" ? parsed.policy : savedPrefs.policyFilter;
  const persistPrefs = () => saveTuiPrefs(userDataDir, { themeIdx, showSidebar, policyFilter });

  let orchEnabled = false;
  let orchStrategyIdx = 1;
  const orchTargets: Array<{ providerId: string; modelId: string; role: "architect" | "coder" | "reviewer" }> = [];

  let allModels: FlatModel[] = [];
  let chatList: ChatItem[] = [];
  let checkpointList: CheckpointMsg[] = [];
  let revisionList: RevisionItem[] = [];
  let activeDiffPreview: RevisionDiffData | null = null;
  let workspaceFiles: string[] = [];
  let skillList: SkillItem[] = [];
  let customAscii: CustomCliAsciiPayload | null = null;
  let customAsciiAnsi: string[] | null = null;
  let mcpConnectedCount = 0;
  let mcpToolCount = 0;
  let gitBranch: string | null = null;
  let gitDirtyCount = 0;
  let chatStats: ChatStats = { messagesCount: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, costUsd: 0, revisionsCount: 0 };

  let subagentCount = 0;
  let lastTtftMs: number | null = null;
  let lastTokPerSec: number | null = null;
  let liveTokPerSec = 0;

  let nextEntryId = 1;
  let entries: TranscriptEntry[] = [];
  let scrollOffset = 0;
  let inputBuf = "";
  let inputCursor = 0;
  const promptHistory: string[] = [];
  let historyIdx = -1;

  // Inline autocomplete state (`/` commands/skills and `@` files)
  let inlineItems: Array<{ insert: string; label: string; desc: string }> = [];
  let inlineIndex = 0;
  let inlineFileDebounce: ReturnType<typeof setTimeout> | null = null;
  let lastEscAt = 0;

  let streamingNow = false;
  let streamStartedAt = 0;
  let activeToolName = "";
  let activeAbort: AbortController | null = null;
  let activeShellProc: ChildProcess | null = null;
  let pendingApproval: PendingApprovalEvent | null = null;
  let pendingAsk: PendingAskEvent | null = null;
  let statusNotice = autoStarted ? "Autonomous headless engine booted" : "";
  let statusNoticeTimer: ReturnType<typeof setTimeout> | null = null;

  let prevScreenLines: string[] = [];
  let forceNextFullRender = true;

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
    }, 3600);
    render();
  };

  const ingestModels = (mRes: ModelsResp) => {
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
  };

  const refreshMetadata = async (forceModelRefresh = false) => {
    try {
      const cwdQ = encodeURIComponent(process.cwd());
      const [h, mRes, subs, revs, gitInfo, skRes, mcpRes, statsRes, asciiRes] = await Promise.all([
        apiGet<{
          activeSelection?: { providerId: string; modelId: string; reasoningEffort?: string | null } | null;
          permissionMode?: string;
        }>("/v1/health"),
        apiGet<ModelsResp>(forceModelRefresh ? "/v1/models?refresh=1" : "/v1/models?cached=1"),
        apiGet<{ subagents: Array<{ status: string }> }>(`/v1/subagents?chatId=${encodeURIComponent(chatId)}`).catch(() => ({ subagents: [] })),
        apiGet<{ revisions: RevisionItem[] }>(`/v1/chats/${encodeURIComponent(chatId)}/revisions`).catch(() => ({ revisions: [] })),
        apiGet<{ branch: string | null; dirtyCount: number }>(`/v1/workspace/git?cwd=${cwdQ}`).catch(() => ({ branch: null, dirtyCount: 0 })),
        apiGet<{ skills: SkillItem[] }>("/v1/skills").catch(() => ({ skills: [] })),
        apiGet<{ connected: Array<{ serverName: string; tools: string[] }> }>("/v1/mcp").catch(() => ({ connected: [] })),
        apiGet<ChatStats>(`/v1/chats/${encodeURIComponent(chatId)}/stats`).catch(() => chatStats),
        apiGet<{ art: CustomCliAsciiPayload | null }>("/v1/ascii").catch(() => ({ art: null })),
      ]);
      if (h.activeSelection) {
        activeProviderId = h.activeSelection.providerId;
        activeModelId = h.activeSelection.modelId;
        activeEffort = h.activeSelection.reasoningEffort ?? "";
      }
      if (h.permissionMode) permissionMode = h.permissionMode;
      subagentCount = subs.subagents?.length ?? 0;
      revisionList = revs.revisions ?? [];
      gitBranch = gitInfo.branch;
      gitDirtyCount = gitInfo.dirtyCount ?? 0;
      skillList = skRes.skills ?? [];
      mcpConnectedCount = mcpRes.connected?.length ?? 0;
      mcpToolCount = (mcpRes.connected ?? []).reduce((sum, s) => sum + s.tools.length, 0);
      chatStats = statsRes;
      if (asciiRes.art && Array.isArray(asciiRes.art.cliAsciiRows) && asciiRes.art.cliAsciiRows.length > 0) {
        customAscii = asciiRes.art;
        customAsciiAnsi = renderCustomAsciiAnsiLines(asciiRes.art);
      } else {
        customAscii = null;
        customAsciiAnsi = null;
      }
      ingestModels(mRes);
    } catch {
      // preserve existing metadata
    }
  };

  await refreshMetadata(false);

  const updateInlineAutocomplete = () => {
    const trig = detectInlineTrigger(inputBuf, inputCursor);
    if (!trig) {
      if (inlineItems.length > 0) {
        inlineItems = [];
        inlineIndex = 0;
        forceNextFullRender = true;
      }
      return;
    }
    if (trig.kind === "slash") {
      const q = trig.query;
      const all: Array<{ insert: string; label: string; desc: string }> = [
        ...SLASH_SUGGESTIONS.map((s) => ({ insert: s.cmd + " ", label: s.cmd, desc: s.desc })),
        ...skillList
          .filter((sk) => sk.enabled)
          .map((sk) => ({ insert: `/${sk.name} `, label: `/${sk.name}`, desc: `[skill] ${sk.description}` })),
      ];
      inlineItems = all.filter((x) => x.label.slice(1).toLowerCase().includes(q)).slice(0, 6);
      inlineIndex = Math.max(0, Math.min(inlineIndex, Math.max(0, inlineItems.length - 1)));
      forceNextFullRender = true;
      return;
    }
    // `@` fuzzy file trigger
    if (inlineFileDebounce) clearTimeout(inlineFileDebounce);
    inlineFileDebounce = setTimeout(() => {
      void apiGet<{ files: string[] }>(
        `/v1/workspace/files?cwd=${encodeURIComponent(process.cwd())}&q=${encodeURIComponent(trig.query)}`,
      )
        .then((res) => {
          inlineItems = (res.files ?? []).slice(0, 6).map((f) => ({
            insert: `@${f} `,
            label: `@${f}`,
            desc: "workspace file",
          }));
          inlineIndex = 0;
          forceNextFullRender = true;
          render();
        })
        .catch(() => {
          inlineItems = [];
        });
    }, 45);
  };

  const applyInlineCompletion = (): boolean => {
    const trig = detectInlineTrigger(inputBuf, inputCursor);
    const chosen = inlineItems[inlineIndex];
    if (!trig || !chosen) return false;
    inputBuf = inputBuf.slice(0, trig.start) + chosen.insert + inputBuf.slice(inputCursor);
    inputCursor = trig.start + chosen.insert.length;
    inlineItems = [];
    inlineIndex = 0;
    forceNextFullRender = true;
    render();
    return true;
  };

  const openExternalEditor = () => {
    const tmpFile = path.join(os.tmpdir(), `kx3-prompt-${Date.now().toString(36)}.md`);
    fs.writeFileSync(tmpFile, inputBuf, "utf8");
    try {
      process.stdin.setRawMode(false);
    } catch {
      /* ignore */
    }
    process.stdout.write("\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l");

    const editorEnv = process.env.VISUAL || process.env.EDITOR;
    if (editorEnv) {
      const parts = editorEnv.split(/\s+/);
      spawnSync(parts[0], [...parts.slice(1), tmpFile], { stdio: "inherit", shell: process.platform === "win32" });
    } else if (process.platform === "win32") {
      spawnSync("notepad.exe", [tmpFile], { stdio: "inherit" });
    } else {
      spawnSync("nano", [tmpFile], { stdio: "inherit" });
    }

    try {
      if (fs.existsSync(tmpFile)) {
        inputBuf = fs.readFileSync(tmpFile, "utf8").replace(/\r\n/g, "\n").trimEnd();
        inputCursor = inputBuf.length;
        fs.unlinkSync(tmpFile);
      }
    } catch {
      /* ignore */
    }
    process.stdout.write("\x1b[?1049h\x1b[?1000h\x1b[?1006h");
    try {
      process.stdin.setRawMode(true);
    } catch {
      /* ignore */
    }
    forceNextFullRender = true;
    setNotice("Loaded prompt from editor");
  };

  const formatEntryLines = (ent: TranscriptEntry, width: number, th: CrushTheme): string[] => {
    const cacheKey = `${width}|${th.id}|${ent.text.length}|${ent.reasoning?.length ?? 0}|${ent.tools?.length ?? 0}|${ent.summary ?? ""}|${ent.error ? 1 : 0}`;
    if (ent._cacheKey === cacheKey && ent._cachedLines) {
      return ent._cachedLines;
    }

    const lines: string[] = [];
    const bgMain = bg(th.bg);
    const bgCard = bg(th.surface);
    const contentW = Math.max(16, width - 5);

    lines.push("");
    if (ent.role === "user") {
      lines.push(`${bgMain} ${fg(th.secondary)}▎${RST}${bgMain} ${fg(th.secondary)}${BOLD}YOU${RST}${bgMain}`);
      for (const wl of wrapPlain(ent.text, contentW)) {
        lines.push(`${bgMain} ${fg(th.secondary)}▎${RST}${bgMain} ${fg(th.text)}${wl}${RST}${bgMain}`);
      }
    } else if (ent.role === "shell") {
      const badge = ent.meta ? ` ${fg(th.muted)}[${ent.meta}]${RST}${bgMain}` : "";
      lines.push(`${bgMain} ${fg(th.warning)}▎${RST}${bgMain} ${fg(th.warning)}${BOLD}SHELL${RST}${bgMain}${badge}`);
      for (const wl of wrapPlain(ent.text, contentW - 2)) {
        const col = ent.error ? fg(th.danger) : fg(th.text);
        lines.push(`${bgMain} ${fg(th.warning)}▎${RST}${bgMain} ${bgCard}${col} ${padRightVis(wl, contentW - 2, bgCard)} ${RST}${bgMain}`);
      }
      if (ent.summary) {
        const sc = ent.error ? fg(th.danger) : fg(th.success);
        lines.push(`${bgMain} ${sc}▎${RST}${bgMain} ${sc}${ent.summary}${RST}${bgMain}`);
      }
    } else if (ent.role === "system") {
      for (const wl of wrapPlain(ent.text, contentW)) {
        lines.push(`${bgMain} ${fg(th.accent)}▎${RST}${bgMain} ${fg(th.accent)}${wl}${RST}${bgMain}`);
      }
    } else {
      const badge = ent.meta ? ` ${fg(th.muted)}[${ent.meta}]${RST}${bgMain}` : "";
      lines.push(`${bgMain} ${fg(th.primary)}▎${RST}${bgMain} ${fg(th.primary)}${BOLD}KX3 CODEX${RST}${bgMain}${badge}`);
      if (ent.tools && ent.tools.length > 0) {
        const toolStrip = ent.tools.map((tn) => `${fg(th.warning)}⚡ ${tn}${RST}${bgMain}`).join("  ");
        lines.push(`${bgMain} ${fg(th.primary)}▎${RST}${bgMain} ${truncVis(toolStrip, contentW)}${bgMain}`);
      }
      if (ent.reasoning && !ent.text) {
        const tail = wrapPlain(ent.reasoning.slice(-420), contentW - 4).slice(-3);
        lines.push(`${bgMain} ${fg(th.subtle)}▎${RST}${bgMain} ${fg(th.muted)}${DIM}💭 thinking…${RST}${bgMain}`);
        for (const rl of tail) {
          lines.push(`${bgMain} ${fg(th.subtle)}▎${RST}${bgMain} ${fg(th.muted)}${DIM}  ${rl}${RST}${bgMain}`);
        }
      }
      let inCode = false;
      if (ent.text) {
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
      }
      if (ent.summary) {
        lines.push(`${bgMain} ${fg(th.success)}▎${RST}${bgMain} ${fg(th.success)}${ent.summary}${RST}${bgMain}`);
      }
    }

    ent._cacheKey = cacheKey;
    ent._cachedLines = lines;
    return lines;
  };

  const formatTranscriptLines = (width: number, th: CrushTheme): string[] => {
    const lines: string[] = [];
    const bgMain = bg(th.bg);

    if (entries.length === 0) {
      lines.push("");
      if (customAsciiAnsi && customAscii) {
        const artOffset = Math.max(2, Math.floor((width - customAscii.cliCols) / 2));
        const padL = " ".repeat(artOffset);
        for (const al of customAsciiAnsi) {
          lines.push(`${bgMain}${padL}${al}${bgMain}`);
        }
      } else {
        const artOffset = Math.max(2, Math.floor((width - 52) / 2));
        const padL = " ".repeat(artOffset);
        for (let i = 0; i < MENTALIST_ART.length; i++) {
          const col = i < 9 ? lerpHex(th.warning, th.secondary, i / 9) : lerpHex(th.primary, th.accent, (i - 9) / 10);
          lines.push(`${bgMain}${padL}${col}${MENTALIST_ART[i]}${RST}${bgMain}`);
        }
      }
      lines.push("");
      const privTag = isAdmin ? `${fg(th.danger)}${BOLD}[ADMIN]${RST}${bgMain}  ` : "";
      const sub = `${privTag}${fg(th.primary)}${BOLD}CRUSH × KX3 CODEX${RST}${bgMain}  ${fg(th.muted)}·${RST}${bgMain}  ${fg(th.secondary)}${activeModelId}${RST}${bgMain}  ${fg(th.muted)}·${RST}${bgMain}  ${fg(th.success)}${currentMode}${RST}${bgMain}`;
      const subPad = " ".repeat(Math.max(2, Math.floor((width - visLen(sub)) / 2)));
      lines.push(`${bgMain}${subPad}${sub}`);
      const hint = `${fg(th.muted)}Type ${fg(th.accent)}@${fg(th.muted)} files · ${fg(th.warning)}/${fg(th.muted)} cmds · ${fg(th.secondary)}Shift+Tab${fg(th.muted)} mode · ${fg(th.success)}Esc×2${fg(th.muted)} rewind · ${fg(th.warning)}!<cmd>${fg(th.muted)} shell${RST}${bgMain}`;
      const hintPad = " ".repeat(Math.max(2, Math.floor((width - visLen(hint)) / 2)));
      lines.push(`${bgMain}${hintPad}${hint}`);
      return lines;
    }

    for (const ent of entries) {
      const part = formatEntryLines(ent, width, th);
      for (let i = 0; i < part.length; i++) lines.push(part[i]);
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
    { id: "models", label: "Switch Model (All / Uncensored / Local + Live Refresh)", key: "^K", desc: activeModelId, run: () => openModal("models") },
    { id: "orch", label: "Multi-Model Orchestrator (2–5 Models)", key: "^O", desc: orchEnabled ? `ON · ${orchTargets.length} models` : "OFF", run: () => openModal("orch") },
    { id: "rewind", label: "Rewind Checkpoints (Code + Conversation Rollback)", key: "^R", desc: "Esc×2", run: () => void openRewindModal() },
    { id: "diff", label: "Edited Files Diff Viewer & 1-Click Undo/Redo", key: "^D", desc: `${revisionList.length} edits`, run: () => void openDiffModal() },
    { id: "files", label: "Insert @File from Workspace (Fuzzy Picker)", key: "^F", desc: path.basename(process.cwd()), run: () => void openFilesModal() },
    { id: "skills", label: "Invoke Installed Skill (/skill)", key: "^G", desc: `${skillList.filter((s) => s.enabled).length} skills`, run: () => openModal("skills") },
    { id: "editor", label: "Edit Multiline Prompt in External Editor", key: "^X", desc: process.env.EDITOR || "notepad", run: () => openExternalEditor() },
    { id: "effort", label: "Reasoning Effort Depth", key: "^E", desc: activeEffort || "auto", run: () => openModal("effort") },
    { id: "mode", label: "Harness Mode (Ultra Codex / Build / Plan / Debug)", key: "^L", desc: currentMode, run: () => openModal("mode") },
    { id: "perm", label: "Permission Mode (Default / AcceptEdits / Unleashed)", key: "/perm", desc: permissionMode, run: () => openModal("perm") },
    { id: "kernel", label: "Windows Kernel & Drivers Inspector", key: "/kernel", desc: isAdmin ? "ADMIN" : "USER", run: () => void runSystemInspect("kernel") },
    { id: "doctor", label: "Run KX3 System & Harness Doctor", key: "/doctor", desc: "Health check", run: () => void runDoctorReport() },
    { id: "theme", label: "Switch Crush Color Theme", key: "^T", desc: CRUSH_THEMES[themeIdx].name, run: () => openModal("theme") },
    { id: "sessions", label: "Browse & Resume Desktop Sessions", key: "^S", desc: "SQLite sync", run: () => void openSessionsModal() },
    { id: "compact", label: "Compact Conversation Context", key: "/compact", desc: "Free tokens", run: () => void runCompact() },
    {
      id: "new",
      label: "Start Fresh Session",
      key: "^N",
      desc: "New thread",
      run: async () => {
        const next = await apiPost<{ chat: { id: string } }>("/v1/chats", { title: "KX3 Codex TUI", harnessMode: currentMode });
        chatId = next.chat.id;
        entries = [];
        revisionList = [];
        scrollOffset = 0;
        forceNextFullRender = true;
        setNotice(`New session ${chatId.slice(0, 8)}`);
      },
    },
    { id: "quit", label: "Exit KX3 Codex CLI", key: "^Q", desc: "Close TUI", run: () => cleanupAndExit(0) },
  ];

  const getFilteredModels = (): FlatModel[] => {
    const q = modalFilter.trim().toLowerCase();
    return allModels.filter((m) => {
      if (policyFilter !== "all" && m.policy !== policyFilter) return false;
      if (q && !`${m.id} ${m.providerName} ${m.policy}`.toLowerCase().includes(q)) return false;
      return true;
    });
  };

  const getFilteredSkills = (): SkillItem[] => {
    const q = modalFilter.trim().toLowerCase();
    return skillList.filter((s) => s.enabled && (!q || `${s.name} ${s.description}`.toLowerCase().includes(q)));
  };

  const openModal = (kind: ModalKind) => {
    modal = kind;
    modalFilter = "";
    modalIndex = 0;
    inlineItems = [];
    forceNextFullRender = true;
    if (kind === "theme") modalIndex = themeIdx;
    if (kind === "mode") modalIndex = Math.max(0, HARNESS_MODES.findIndex((m) => m.id === currentMode));
    if (kind === "effort") modalIndex = Math.max(0, EFFORT_LEVELS.findIndex((e) => e.id === activeEffort));
    if (kind === "perm") modalIndex = Math.max(0, PERMISSION_MODES.findIndex((p) => p.id === permissionMode));
    render();
  };

  const closeModal = () => {
    modal = "none";
    forceNextFullRender = true;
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

  const openRewindModal = async () => {
    try {
      const res = await apiGet<{ messages: CheckpointMsg[] }>(`/v1/chats/${encodeURIComponent(chatId)}/messages`);
      checkpointList = (res.messages ?? []).filter((m) => m.role === "USER" || m.role === "ASSISTANT").reverse();
    } catch {
      checkpointList = [];
    }
    openModal("rewind");
  };

  const loadSelectedRevisionDiff = async () => {
    const rev = revisionList[modalIndex];
    if (!rev) {
      activeDiffPreview = null;
      return;
    }
    try {
      const res = await apiGet<{ diff: RevisionDiffData }>(`/v1/revisions/${encodeURIComponent(rev.id)}/diff`);
      activeDiffPreview = res.diff;
    } catch {
      activeDiffPreview = null;
    }
    forceNextFullRender = true;
    render();
  };

  const openDiffModal = async () => {
    try {
      const res = await apiGet<{ revisions: RevisionItem[] }>(`/v1/chats/${encodeURIComponent(chatId)}/revisions`);
      revisionList = [...(res.revisions ?? [])].reverse();
    } catch {
      revisionList = [];
    }
    openModal("diff");
    await loadSelectedRevisionDiff();
  };

  const refreshWorkspaceFiles = async (q: string) => {
    try {
      const res = await apiGet<{ files: string[] }>(
        `/v1/workspace/files?cwd=${encodeURIComponent(process.cwd())}&q=${encodeURIComponent(q)}`,
      );
      workspaceFiles = res.files ?? [];
    } catch {
      workspaceFiles = [];
    }
    forceNextFullRender = true;
    render();
  };

  const openFilesModal = async () => {
    openModal("files");
    await refreshWorkspaceFiles("");
  };

  const runCompact = async () => {
    setNotice("Compacting context…");
    const res = await apiPost<{ ok: boolean; error?: string }>(`/v1/chats/${encodeURIComponent(chatId)}/compact`, {}).catch((e) => ({
      ok: false,
      error: String(e),
    }));
    await refreshMetadata(false);
    setNotice(res.ok ? "Context compacted" : `Compact: ${res.error ?? "failed"}`);
  };

  const runSystemInspect = async (topic: string, filter = "") => {
    setNotice(`Inspecting Windows ${topic}…`);
    try {
      const res = await apiGet<{ topic: string; elevated: boolean; output: string }>(
        `/v1/system/inspect?topic=${encodeURIComponent(topic)}&filter=${encodeURIComponent(filter)}`,
      );
      entries.push({
        id: nextEntryId++,
        role: "shell",
        meta: `SYS:${res.topic.toUpperCase()} · ${res.elevated ? "ADMIN" : "USER"}`,
        text: res.output,
        summary: `✓ inspected ${res.topic}`,
      });
      scrollOffset = 0;
      setNotice(`Windows ${topic} ready`);
    } catch (e) {
      setNotice(`System inspect error: ${String(e)}`);
    }
  };

  const runDoctorReport = async () => {
    const t0 = performance.now();
    await refreshMetadata(false);
    const ms = Math.round(performance.now() - t0);
    const lines = [
      `KX3 CODEX DOCTOR (${ms}ms)`,
      `  RPC Server   : ${baseUrl} (live${autoStarted ? ", auto-started headless" : ""})`,
      `  Privilege    : ${isAdmin ? "ADMINISTRATOR (Elevated)" : "STANDARD USER"}`,
      `  Workspace    : ${process.cwd()}${gitBranch ? ` (git: ${gitBranch}, dirty: ${gitDirtyCount})` : ""}`,
      `  Active Model : ${activeModelId} · effort=${activeEffort || "auto"} · mode=${currentMode} · perm=${permissionMode}`,
      `  Models Ready : ${allModels.length} cached · Skills: ${skillList.filter((s) => s.enabled).length} · MCP: ${mcpConnectedCount} (${mcpToolCount} tools)`,
      `  Custom ASCII : ${customAscii ? `${customAscii.name} (${customAscii.cliCols}x${customAscii.cliRows})` : "Patrick Jane (default)"}`,
    ];
    entries.push({ id: nextEntryId++, role: "system", text: lines.join("\n") });
    scrollOffset = 0;
    render();
  };

  const showMcpStatus = async () => {
    try {
      const res = await apiGet<{ connected: Array<{ serverName: string; tools: string[] }> }>("/v1/mcp");
      const lines =
        res.connected.length === 0
          ? "MCP: No external MCP servers connected yet (configure in Desktop Settings → Skills & MCP)."
          : `MCP Connected (${res.connected.length}):\n` +
            res.connected.map((s) => `  • ${s.serverName} (${s.tools.length} tools): ${s.tools.slice(0, 6).join(", ")}`).join("\n");
      entries.push({ id: nextEntryId++, role: "system", text: lines });
      scrollOffset = 0;
      render();
    } catch (e) {
      setNotice(`MCP check failed: ${String(e)}`);
    }
  };

  const runDirectShellCommand = (cmd: string) => {
    const clean = cmd.trim();
    if (!clean) return;
    const t0 = performance.now();
    const shellEntry: TranscriptEntry = {
      id: nextEntryId++,
      role: "shell",
      text: `$ ${clean}\n`,
      meta: isAdmin ? "ADMIN CMD" : "CMD",
    };
    entries.push(shellEntry);
    scrollOffset = 0;
    streamingNow = true;
    streamStartedAt = t0;
    activeToolName = clean.slice(0, 18);
    render();

    const spinTimer = setInterval(() => {
      spinnerTick++;
      scheduleRender();
    }, 100);

    const proc =
      process.platform === "win32"
        ? spawn("cmd.exe", ["/d", "/s", "/c", clean], { cwd: process.cwd(), env: process.env, windowsHide: true })
        : spawn("/bin/sh", ["-c", clean], { cwd: process.cwd(), env: process.env });
    activeShellProc = proc;

    const appendChunk = (chunk: Buffer) => {
      const s = chunk.toString("utf8").replace(/\r\n/g, "\n");
      shellEntry.text += s;
      if (shellEntry.text.length > 40_000) {
        shellEntry.text = shellEntry.text.slice(-36_000);
      }
      scheduleRender();
    };
    proc.stdout?.on("data", appendChunk);
    proc.stderr?.on("data", appendChunk);
    proc.on("close", (code) => {
      clearInterval(spinTimer);
      activeShellProc = null;
      streamingNow = false;
      activeToolName = "";
      const ms = Math.round(performance.now() - t0);
      if (code && code !== 0) {
        shellEntry.error = true;
        shellEntry.summary = `✗ exit ${code} · ${ms}ms`;
      } else {
        shellEntry.summary = `✓ exit 0 · ${ms}ms`;
      }
      void refreshMetadata(false).then(render);
      render();
    });
    proc.on("error", (err) => {
      clearInterval(spinTimer);
      activeShellProc = null;
      streamingNow = false;
      activeToolName = "";
      shellEntry.error = true;
      shellEntry.text += `\n${err.message}`;
      shellEntry.summary = "✗ spawn error";
      render();
    });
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
    const totalAdd = revisionList.reduce((s, r) => s + (r.rolledBack ? 0 : r.added), 0);
    const totalDel = revisionList.reduce((s, r) => s + (r.rolledBack ? 0 : r.removed), 0);

    out.push(row(section("SESSION", th.secondary)));
    out.push(row(`${fg(th.success)}●${RST}${bgS} ${fg(th.text)}${autoStarted ? "Autonomous" : "RPC Live"} ${fg(th.muted)}(${chatId.slice(0, 6)})${RST}`));
    out.push(row(`${fg(th.muted)}priv ${isAdmin ? `${fg(th.danger)}${BOLD}ADMIN / ROOT` : `${fg(th.muted)}STANDARD`}${RST}`));
    out.push(row(`${fg(th.muted)}dir  ${fg(th.accent)}${cwdName}${RST}`));
    if (gitBranch) {
      const dirty = gitDirtyCount > 0 ? ` ${fg(th.warning)}*${gitDirtyCount}` : ` ${fg(th.success)}clean`;
      out.push(row(`${fg(th.muted)}git  ${fg(th.text)}${gitBranch.slice(0, 14)}${dirty}${RST}`));
    }
    out.push(row(`${fg(th.muted)}perm ${fg(th.warning)}${permissionMode}${RST}`));
    out.push(row(""));

    out.push(row(section("HARNESS & CONTEXT", th.primary)));
    out.push(row(`${fg(th.primary)}◆${RST}${bgS} ${fg(th.text)}${activeModelId}${RST}`));
    out.push(row(`${fg(th.warning)}⚡${RST}${bgS} ${effBar} ${fg(th.muted)}${effObj.label}${RST}`));
    out.push(row(`${fg(th.accent)}⚙${RST}${bgS} ${fg(th.text)}${currentMode} ${fg(th.subtle)}(S+Tab)${RST}`));
    out.push(row(`${fg(th.secondary)}◈${RST}${bgS} ${orchEnabled ? `${fg(th.success)}ON (${orchTargets.length}·${strat.label.split(" ")[0]})` : `${fg(th.muted)}Orch OFF`}${RST}`));

    // Context usage meter + cache hit % (Claude Code / OpenCode style)
    const ctxPct = Math.min(100, Math.round((chatStats.promptTokens / 200_000) * 100));
    const cachePct =
      chatStats.promptTokens > 0 && chatStats.cachedTokens > 0
        ? Math.min(100, Math.round((chatStats.cachedTokens / chatStats.promptTokens) * 100))
        : 0;
    const fillCells = Math.round((ctxPct / 100) * 8);
    const ctxBarCol = ctxPct >= 75 ? th.danger : ctxPct >= 45 ? th.warning : th.success;
    const ctxBar = `${fg(ctxBarCol)}${"█".repeat(fillCells)}${fg(th.subtle)}${"░".repeat(8 - fillCells)}`;
    out.push(
      row(
        `${fg(th.muted)}ctx  ${ctxBar} ${fg(th.text)}${Math.round(chatStats.promptTokens / 1000)}k` +
          (cachePct > 0 ? ` ${fg(th.success)}${cachePct}%` : "") +
          RST,
      ),
    );
    out.push(row(`${fg(th.muted)}edits ${fg(th.success)}+${totalAdd} ${fg(th.danger)}-${totalDel} ${fg(th.muted)}(${revisionList.length})${RST}`));
    out.push(row(`${fg(th.muted)}mcp ${fg(th.accent)}${mcpConnectedCount} ${fg(th.muted)}· skills ${fg(th.text)}${skillList.filter((s) => s.enabled).length}${RST}`));
    out.push(row(""));

    out.push(row(section("SPEEDOMETER", th.success)));
    if (streamingNow) {
      const sec = ((performance.now() - streamStartedAt) / 1000).toFixed(1);
      const sp = SPINNER[spinnerTick % SPINNER.length];
      out.push(row(`${fg(th.secondary)}${sp} ${activeToolName || "Streaming"} ${sec}s${RST}`));
      if (liveTokPerSec > 0) {
        out.push(row(`${fg(th.success)}${BOLD}${liveTokPerSec} tok/s${RST}${bgS} ${fg(th.muted)}delta-SSE${RST}`));
      }
    } else {
      out.push(row(`${fg(th.success)}✓${RST}${bgS} ${fg(th.muted)}Idle · diff-UI${RST}`));
    }
    if (lastTtftMs !== null) {
      out.push(row(`${fg(th.muted)}TTFT ${fg(th.warning)}${lastTtftMs}ms ${fg(th.muted)}· ${fg(th.success)}${lastTokPerSec ?? 0} t/s${RST}`));
    }
    out.push(row(""));

    out.push(row(section("HOTKEYS", th.accent)));
    const keys: Array<[string, string]> = [
      ["^P", "Palette / All"],
      ["^K", "Models (Tab/^R)"],
      ["^O", "Orch (2-5)"],
      ["^R", "Rewind (Esc×2)"],
      ["^D", "Diff & Undo"],
      ["^F", "@File · ^G Skill"],
      ["^X", "External Editor"],
      ["S+Tb", "Cycle Mode"],
      ["^E", "Effort · ^T Theme"],
      ["!", "Run Admin Shell"],
      ["^C", "Cancel · ^Q Quit"],
    ];
    for (const [k, label] of keys) {
      out.push(row(`${fg(th.warning)}${BOLD}${k.padEnd(4)}${RST}${bgS} ${fg(th.muted)}${label}${RST}`));
    }

    while (out.length < height) {
      out.push(row(""));
    }
    return out.slice(0, height);
  };

  const renderModalOverlay = (cols: number, rows: number, th: CrushTheme): string => {
    if (modal === "none") return "";
    const bgM = bg(th.surface);
    const wide =
      modal === "models" ||
      modal === "orch" ||
      modal === "palette" ||
      modal === "diff" ||
      modal === "files" ||
      modal === "skills" ||
      modal === "rewind";
    const boxW = Math.min(cols - 4, wide ? 82 : 58);
    const innerW = boxW - 4;

    let title = "";
    let subtitle = "";
    const itemRows: string[] = [];

    if (modal === "palette") {
      title = "CRUSH × KX3 COMMAND PALETTE";
      subtitle = "↑/↓ Navigate · Enter Execute · Type Filter · Esc Close";
      const cmds = getPaletteCommands().filter(
        (c) => !modalFilter.trim() || `${c.label} ${c.desc} ${c.key}`.toLowerCase().includes(modalFilter.toLowerCase()),
      );
      modalIndex = Math.max(0, Math.min(Math.max(0, cmds.length - 1), modalIndex));
      const winStart = Math.max(0, modalIndex - 6);
      cmds.slice(winStart, winStart + 13).forEach((c, off) => {
        const realIdx = winStart + off;
        const sel = realIdx === modalIndex;
        const prefix = sel ? `${fg(th.secondary)}${BOLD}▸ ` : `  `;
        const rowBg = sel ? bg(th.primary) : bgM;
        const left = `${prefix}${sel ? fg("#FFFFFF") + BOLD : fg(th.text)}${c.label}${RST}${rowBg}`;
        const right = `${fg(sel ? "#FFFFFF" : th.warning)}${c.key} ${fg(sel ? "#E2DEFF" : th.muted)}${c.desc}${RST}${rowBg}`;
        const gap = Math.max(1, innerW - visLen(left) - visLen(right));
        itemRows.push(`${rowBg}${truncVis(left, innerW - visLen(right) - 1)}${rowBg}${" ".repeat(Math.max(1, gap))}${right}${RST}`);
      });
    } else if (modal === "rewind") {
      title = `CHECKPOINT REWIND (${checkpointList.length} turns)`;
      subtitle = "Enter Rewind BOTH · C Code Only · M Conversation Only · Esc Cancel";
      modalIndex = Math.max(0, Math.min(Math.max(0, checkpointList.length - 1), modalIndex));
      if (checkpointList.length === 0) {
        itemRows.push(`${bgM}  ${fg(th.muted)}No checkpoints in this session yet.${RST}`);
      } else {
        const winStart = Math.max(0, modalIndex - 5);
        checkpointList.slice(winStart, winStart + 11).forEach((m, off) => {
          const realIdx = winStart + off;
          const sel = realIdx === modalIndex;
          const rowBg = sel ? bg(th.primary) : bgM;
          const roleTag = m.role === "USER" ? `${fg(th.secondary)}YOU` : `${fg(th.accent)}AI `;
          const snippet = m.content.replace(/\s+/g, " ").slice(0, Math.max(12, innerW - 24));
          const revCount = revisionList.filter((r) => !r.rolledBack && r.createdAt >= m.createdAt).length;
          const left = `${rowBg} ${sel ? "▸ " : "  "}${roleTag} ${sel ? fg("#FFFFFF") + BOLD : fg(th.text)}${snippet}${RST}${rowBg}`;
          const right = `${fg(sel ? "#E8FE96" : th.warning)}${revCount > 0 ? `${revCount} edit(s)` : "clean"}${RST}${rowBg}`;
          const gap = Math.max(1, innerW - visLen(left) - visLen(right));
          itemRows.push(`${rowBg}${truncVis(left, innerW - visLen(right) - 1)}${rowBg}${" ".repeat(Math.max(1, gap))}${right}${RST}`);
        });
      }
    } else if (modal === "models") {
      title = `MODELS  [${POLICIES.map((p) => (p === policyFilter ? `●${p.toUpperCase()}` : p)).join(" · ")}]`;
      subtitle = "Type filter · Tab Policy · ^R Refresh Live API · Enter Switch";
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
        const latTag = m.ttftMs ? `${m.ttftMs}ms ` : "";
        const right = `${fg(sel ? "#E8FE96" : th.warning)}${polTag ? `${polTag} ` : ""}${fg(sel ? "#C8FACC" : th.success)}${latTag}${fg(sel ? "#DFDBDD" : th.muted)}${m.providerName.slice(0, 16)}${RST}${rowBg}`;
        const gap = Math.max(1, innerW - visLen(left) - visLen(right));
        itemRows.push(`${rowBg}${truncVis(left, innerW - visLen(right) - 1)}${rowBg}${" ".repeat(Math.max(1, gap))}${right}${RST}`);
      });
      if (list.length === 0) itemRows.push(`${bgM}  ${fg(th.muted)}No models match "${modalFilter}" (${policyFilter}) — press ^R to fetch live${RST}`);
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
    } else if (modal === "diff") {
      title = `DIFF & 1-CLICK UNDO (${revisionList.length} revisions)`;
      subtitle = "↑/↓ Select File · U Undo · R Redo · A Undo All · Esc Close";
      modalIndex = Math.max(0, Math.min(Math.max(0, revisionList.length - 1), modalIndex));
      if (revisionList.length === 0) {
        itemRows.push(`${bgM}  ${fg(th.muted)}No edited files in this session yet.${RST}`);
      } else {
        revisionList.slice(0, 6).forEach((rev, i) => {
          const sel = i === modalIndex;
          const rowBg = sel ? bg(th.primary) : bgM;
          const rel = path.relative(process.cwd(), rev.path) || rev.path;
          const state = rev.rolledBack ? `${fg(th.warning)}[UNDONE] ` : "";
          const left = `${rowBg} ${sel ? "▸ " : "  "}${state}${sel ? fg("#FFFFFF") + BOLD : fg(th.text)}${rel.slice(0, innerW - 22)}${RST}${rowBg}`;
          const right = `${fg(th.success)}+${rev.added} ${fg(th.danger)}-${rev.removed}${RST}${rowBg}`;
          const gap = Math.max(1, innerW - visLen(left) - visLen(right));
          itemRows.push(`${rowBg}${truncVis(left, innerW - visLen(right) - 1)}${rowBg}${" ".repeat(Math.max(1, gap))}${right}${RST}`);
        });
        itemRows.push(`${bgM}${fg(th.border)}${"─".repeat(innerW)}${RST}`);
        if (activeDiffPreview) {
          const diffLines = buildQuickUnifiedDiff(activeDiffPreview.beforeText, activeDiffPreview.afterText, 10);
          for (const dl of diffLines) {
            const c = dl.startsWith("+") ? fg(th.success) : dl.startsWith("-") ? fg(th.danger) : fg(th.muted);
            itemRows.push(`${bgM}${c}${truncVis(dl, innerW)}${RST}`);
          }
        }
      }
    } else if (modal === "files") {
      title = `WORKSPACE @FILE PICKER (${workspaceFiles.length})`;
      subtitle = "Type fuzzy path · ↑/↓ Pick · Enter Insert @file · Esc Close";
      modalIndex = Math.max(0, Math.min(Math.max(0, workspaceFiles.length - 1), modalIndex));
      const winStart = Math.max(0, modalIndex - 6);
      workspaceFiles.slice(winStart, winStart + 13).forEach((f, off) => {
        const realIdx = winStart + off;
        const sel = realIdx === modalIndex;
        const rowBg = sel ? bg(th.primary) : bgM;
        const line = `${rowBg} ${sel ? fg("#FFFFFF") + BOLD + "▸ @" : fg(th.accent) + "  @"}${sel ? fg("#FFFFFF") : fg(th.text)}${f}${RST}${rowBg}`;
        itemRows.push(padRightVis(line, innerW, rowBg));
      });
      if (workspaceFiles.length === 0) itemRows.push(`${bgM}  ${fg(th.muted)}No files match "${modalFilter}"${RST}`);
    } else if (modal === "skills") {
      const filtered = getFilteredSkills();
      title = `INSTALLED SKILLS (${filtered.length})`;
      subtitle = "Type filter · ↑/↓ Select · Enter Insert /skill · Esc Close";
      modalIndex = Math.max(0, Math.min(Math.max(0, filtered.length - 1), modalIndex));
      const winStart = Math.max(0, modalIndex - 5);
      filtered.slice(winStart, winStart + 12).forEach((s, off) => {
        const realIdx = winStart + off;
        const sel = realIdx === modalIndex;
        const rowBg = sel ? bg(th.primary) : bgM;
        const left = `${rowBg} ${sel ? "▸ " : "  "}${fg(sel ? "#FFFFFF" : th.warning)}/${s.name}${RST}${rowBg} ${fg(sel ? "#E2DEFF" : th.muted)}${s.description.slice(0, Math.max(10, innerW - s.name.length - 18))}${RST}${rowBg}`;
        const right = `${fg(sel ? "#E8FE96" : th.accent)}${s.source}${RST}${rowBg}`;
        const gap = Math.max(1, innerW - visLen(left) - visLen(right));
        itemRows.push(`${rowBg}${truncVis(left, innerW - visLen(right) - 1)}${rowBg}${" ".repeat(Math.max(1, gap))}${right}${RST}`);
      });
      if (filtered.length === 0) itemRows.push(`${bgM}  ${fg(th.muted)}No matching skills${RST}`);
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
      subtitle = "↑/↓ Select Mode · Enter Apply · Tip: Shift+Tab cycles live";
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

    const showFilterBar = modal === "palette" || modal === "models" || modal === "orch" || modal === "files" || modal === "skills";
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
    const cols = Math.max(60, process.stdout.columns || 128);
    const rows = Math.max(18, process.stdout.rows || 36);
    const bgMain = bg(th.bg);
    const bgSurf = bg(th.surface);

    const sidebarVisible = showSidebar && cols >= 92;
    const sbW = sidebarVisible ? Math.min(31, Math.max(26, Math.floor(cols * 0.24))) : 0;
    const mainW = sidebarVisible ? cols - sbW - 1 : cols;

    // Multiline input height (1..5 visible rows)
    const inputLinesRaw = inputBuf.length > 0 ? inputBuf.split("\n") : [""];
    const inputVisibleLines = Math.min(5, Math.max(1, inputLinesRaw.length));
    const showInlineTray = modal === "none" && !streamingNow && !pendingApproval && !pendingAsk && inlineItems.length > 0;
    const inlineTrayH = showInlineTray ? inlineItems.length : 0;
    const bannerH = pendingApproval || pendingAsk ? 1 : 0;
    const bodyH = Math.max(4, rows - 1 - bannerH - inlineTrayH - (inputVisibleLines + 2) - 1);

    // 1. Top Charmbracelet Crush Brand Header with ADMIN badge & Live tok/s Speedometer
    const adminBadge = isAdmin ? `${bg(th.danger)}${fg("#FFFFFF")}${BOLD} ADMIN ${RST}${bgSurf} ` : "";
    const brandTitle = `${adminBadge}${BOLD}${gradientText("CRUSH × KX3 CODEX", th.secondary, th.primary)}${RST}${bgSurf}`;
    const speedTag = streamingNow && liveTokPerSec > 0 ? ` ${fg(th.success)}${BOLD}${liveTokPerSec} t/s${RST}${bgSurf}` : "";
    const rightMeta = streamingNow
      ? ` ${fg(th.secondary)}${SPINNER[spinnerTick % SPINNER.length]} ${activeToolName || "STREAM"}${speedTag}  ${fg(th.warning)}${currentMode}${RST}${bgSurf} `
      : ` ${fg(th.success)}●${RST}${bgSurf} ${fg(th.text)}${activeModelId.slice(0, 24)}${RST}${bgSurf}  ${fg(th.accent)}${currentMode}${RST}${bgSurf} `;
    const stripeCount = Math.max(3, cols - visLen(brandTitle) - visLen(rightMeta) - 3);
    const stripes = gradientText("╱".repeat(stripeCount), th.secondary, th.accent);
    const headerRow = padRightVis(`${bgSurf} ${brandTitle} ${stripes}${bgSurf} ${rightMeta}${RST}`, cols, bgSurf);

    // 2. Main Viewport + Sidebar Lines
    const allLines = formatTranscriptLines(mainW, th);
    const maxScroll = Math.max(0, allLines.length - bodyH);
    scrollOffset = Math.max(0, Math.min(maxScroll, scrollOffset));
    const endIdx = allLines.length - scrollOffset;
    const startIdx = Math.max(0, endIdx - bodyH);
    const visibleMain = allLines.slice(startIdx, endIdx);
    while (visibleMain.length < bodyH) visibleMain.push("");

    const sbLines = sidebarVisible ? buildSidebarLines(sbW, bodyH, th) : [];

    const nextScreenLines: string[] = [headerRow];
    for (let r = 0; r < bodyH; r++) {
      const leftPart = padRightVis(`${bgMain}${visibleMain[r] ?? ""}`, mainW, bgMain);
      if (sidebarVisible) {
        nextScreenLines.push(`${leftPart}${bgMain}${fg(th.border)}│${sbLines[r] ?? ""}${RST}`);
      } else {
        nextScreenLines.push(`${leftPart}${RST}`);
      }
    }

    // 3. Optional Inline Approval or Ask-User Banner
    if (pendingApproval) {
      const riskBg = pendingApproval.riskLevel === "sensitive" ? bg(th.danger) : bg(th.warning);
      const riskFg = pendingApproval.riskLevel === "sensitive" ? fg("#FFFFFF") : fg("#101014");
      const compactArgs = (pendingApproval.argumentsJson || "{}").replace(/\s+/g, " ");
      const apLine =
        `${bgSurf} ${riskBg}${riskFg}${BOLD} APPROVE ${pendingApproval.toolName} ${RST}${bgSurf} ` +
        `${fg(th.text)}${compactArgs.slice(0, Math.max(12, cols - 54))}${RST}${bgSurf}  ` +
        `${fg(th.success)}${BOLD}[Y]${fg(th.muted)} Allow ${fg(th.accent)}${BOLD}[A]${fg(th.muted)} Always ${fg(th.danger)}${BOLD}[N]${fg(th.muted)} Deny${RST}`;
      nextScreenLines.push(padRightVis(apLine, cols, bgSurf));
    } else if (pendingAsk) {
      const optsStrip = pendingAsk.options
        .slice(0, 4)
        .map((o, i) => `${fg(th.warning)}${BOLD}[${i + 1}]${fg(th.text)} ${o.label.slice(0, 18)}`)
        .join("  ");
      const askLine =
        `${bgSurf} ${bg(th.accent)}${fg("#101014")}${BOLD} QUESTION ${RST}${bgSurf} ` +
        `${fg(th.text)}${pendingAsk.question.slice(0, Math.max(12, cols - 62))}  ${optsStrip}  ${fg(th.muted)}[S] Skip${RST}`;
      nextScreenLines.push(padRightVis(askLine, cols, bgSurf));
    }

    // 4. Optional Live Inline Autocomplete Tray (`/` and `@`)
    if (showInlineTray) {
      for (let i = 0; i < inlineItems.length; i++) {
        const it = inlineItems[i];
        const sel = i === inlineIndex;
        const rBg = sel ? bg(th.primary) : bgSurf;
        const left = `${rBg} ${sel ? fg("#FFFFFF") + BOLD + "▸ " : "  "}${sel ? fg("#FFFFFF") : fg(th.accent)}${it.label}${RST}${rBg}`;
        const right = `${fg(sel ? "#E2DEFF" : th.muted)}${it.desc.slice(0, Math.max(10, cols - visLen(left) - 4))}${RST}${rBg}`;
        const gap = Math.max(1, cols - visLen(left) - visLen(right) - 1);
        nextScreenLines.push(`${rBg}${left}${" ".repeat(gap)}${right} ${RST}`);
      }
    }

    // 5. Multiline Input Composer Box
    const borderCol = pendingApproval || pendingAsk ? fg(th.warning) : streamingNow ? fg(th.secondary) : fg(th.primary);
    const noticeBadge = statusNotice
      ? ` ${fg(th.warning)}● ${statusNotice} `
      : orchEnabled
        ? ` ${fg(th.secondary)}◈ ORCH ×${orchTargets.length} `
        : "";
    const topDashLen = Math.max(2, cols - 2 - visLen(noticeBadge));
    const inputTop = `${bgMain}${borderCol}╭${"─".repeat(Math.min(3, topDashLen))}${noticeBadge}${borderCol}${"─".repeat(Math.max(0, topDashLen - 3))}╮${RST}`;
    nextScreenLines.push(inputTop);

    const inputAvail = Math.max(10, cols - 6);
    const placeholder = streamingNow
      ? `${fg(th.muted)}Streaming… press Ctrl+C or Esc to cancel immediately`
      : `${fg(th.subtle)}Ask KX3 Codex… (@file · /cmd · !<shell> · Alt+Enter newline · ^X editor)`;

    // Compute cursor line & column inside multiline inputBuf
    const beforeCur = inputBuf.slice(0, inputCursor);
    const curLineIdx = beforeCur.split("\n").length - 1;
    const curColInLine = beforeCur.length - (beforeCur.lastIndexOf("\n") + 1);
    const winStartLine = Math.max(0, Math.min(curLineIdx, inputLinesRaw.length - inputVisibleLines));
    const shownLines = inputLinesRaw.slice(winStartLine, winStartLine + inputVisibleLines);

    let cursorTermRow = rows - 2;
    let cursorTermCol = 5;
    for (let li = 0; li < inputVisibleLines; li++) {
      const actualLineIdx = winStartLine + li;
      const rawLine = shownLines[li] ?? "";
      const prefix =
        li === 0
          ? streamingNow
            ? `${fg(th.danger)}${BOLD} ⏸ `
            : `${fg(th.secondary)}${BOLD} ❯ `
          : `${fg(th.subtle)} · `;
      let displayText = rawLine;
      let colOffset = actualLineIdx === curLineIdx ? curColInLine : 0;
      if (rawLine.length > inputAvail) {
        const start = actualLineIdx === curLineIdx ? Math.max(0, curColInLine - inputAvail + 2) : 0;
        displayText = rawLine.slice(start, start + inputAvail);
        colOffset = curColInLine - start;
      }
      const bodyStr = inputBuf.length === 0 && li === 0 ? placeholder : `${fg(th.text)}${displayText}`;
      nextScreenLines.push(`${bgMain}${borderCol}│${RST}${bgMain}${prefix}${padRightVis(bodyStr, inputAvail, bgMain)} ${borderCol}│${RST}`);
      if (actualLineIdx === curLineIdx) {
        cursorTermRow = nextScreenLines.length; // 1-based terminal row
        cursorTermCol = Math.min(cols - 2, 5 + colOffset);
      }
    }

    const inputBot = `${bgMain}${borderCol}╰${"─".repeat(cols - 2)}╯${RST}`;
    nextScreenLines.push(inputBot);

    // 6. Bottom Keycap Footer Ribbon
    const keycap = (k: string, label: string, c: string) => `${fg(c)}${BOLD}${k}${RST}${bgSurf} ${fg(th.muted)}${label}${RST}${bgSurf}`;
    const footerContent =
      " " +
      [
        keycap("^P", "Palette", th.secondary),
        keycap("^K", "Models", th.accent),
        keycap("^O", "Orch", th.primary),
        keycap("^R", "Rewind", th.warning),
        keycap("^D", "Diff", th.success),
        keycap("S+Tab", "Mode", th.accent),
        keycap("^X", "Editor", th.warning),
        keycap("^T", "Theme", th.secondary),
        keycap("^Q", "Quit", th.muted),
      ].join(` ${fg(th.subtle)}·${RST}${bgSurf} `);
    nextScreenLines.push(`${bgSurf}${padRightVis(footerContent, cols, bgSurf)}${RST}`);

    let frame = computeDiffFrame(prevScreenLines, nextScreenLines, forceNextFullRender || modal !== "none");
    prevScreenLines = nextScreenLines;
    forceNextFullRender = false;

    if (modal !== "none") {
      frame += renderModalOverlay(cols, rows, th);
      prevScreenLines = [];
    }

    if (modal === "none" && !streamingNow && !pendingApproval && !pendingAsk) {
      frame += `\x1b[${cursorTermRow};${cursorTermCol}H\x1b[?25h`;
    }

    process.stdout.write(frame);
    renderScheduled = false;
  };

  const scheduleRender = () => {
    if (renderScheduled) return;
    renderScheduled = true;
    setTimeout(render, 20);
  };

  const runStreamedTurn = async (userPrompt: string, triggerFn: () => Promise<void>, metaLabel: string) => {
    entries.push({ id: nextEntryId++, role: "user", text: userPrompt });
    const assistantEntry: TranscriptEntry = { id: nextEntryId++, role: "assistant", text: "", reasoning: "", meta: metaLabel, tools: [] };
    entries.push(assistantEntry);
    scrollOffset = 0;

    const ac = new AbortController();
    activeAbort = ac;
    streamingNow = true;
    streamStartedAt = performance.now();
    activeToolName = "";
    liveTokPerSec = 0;
    let firstTokenMs: number | null = null;
    let totalChars = 0;
    render();

    const spinTimer = setInterval(() => {
      spinnerTick++;
      scheduleRender();
    }, 95);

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
          const lines = frame.split("\n");
          const evLine = lines.find((l) => l.startsWith("event:"));
          const evType = evLine ? evLine.slice(6).trim() : "stream";
          const dataLine = lines.find((l) => l.startsWith("data:"));
          if (!dataLine) continue;

          if (evType === "approval") {
            try {
              pendingApproval = JSON.parse(dataLine.slice(5).trim()) as PendingApprovalEvent;
              forceNextFullRender = true;
              render();
            } catch {
              /* ignore */
            }
            continue;
          }
          if (evType === "ask_user") {
            try {
              pendingAsk = JSON.parse(dataLine.slice(5).trim()) as PendingAskEvent;
              forceNextFullRender = true;
              render();
            } catch {
              /* ignore */
            }
            continue;
          }

          let payload: {
            delta?: string;
            reasoningDelta?: string;
            reset?: boolean;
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

          let dirty = false;
          if (payload.reset) {
            assistantEntry.text = "";
            assistantEntry.reasoning = "";
          }
          if (typeof payload.reasoningDelta === "string" && payload.reasoningDelta.length > 0) {
            assistantEntry.reasoning = (assistantEntry.reasoning ?? "") + payload.reasoningDelta;
            totalChars += payload.reasoningDelta.length;
            dirty = true;
          }
          if (typeof payload.delta === "string" && payload.delta.length > 0) {
            if (firstTokenMs === null) firstTokenMs = Math.round(performance.now() - streamStartedAt);
            assistantEntry.text += payload.delta;
            totalChars += payload.delta.length;
            dirty = true;
          } else if (typeof payload.content === "string" && payload.content.length > assistantEntry.text.length) {
            if (firstTokenMs === null) firstTokenMs = Math.round(performance.now() - streamStartedAt);
            totalChars += payload.content.length - assistantEntry.text.length;
            assistantEntry.text = payload.content;
            dirty = true;
          }

          if (dirty) {
            const sec = Math.max(0.05, (performance.now() - streamStartedAt) / 1000);
            liveTokPerSec = Math.round(totalChars / 4 / sec);
            scheduleRender();
          }

          if (payload.status === "done" || payload.status === "error") {
            const elapsedSec = Math.max(0.05, (performance.now() - streamStartedAt) / 1000);
            const tokPerSec = Math.round(totalChars / 4 / elapsedSec);
            lastTtftMs = firstTokenMs ?? 0;
            lastTokPerSec = tokPerSec;
            liveTokPerSec = 0;
            pendingApproval = null;
            pendingAsk = null;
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
      pendingApproval = null;
      pendingAsk = null;
      liveTokPerSec = 0;
      void refreshMetadata(false).then(render);
      render();
    }
  };

  const handleSubmit = async (raw: string) => {
    const line = raw.trim();
    if (!line) return;
    promptHistory.push(line);
    historyIdx = promptHistory.length;

    if (line.startsWith("!") && line.length > 1) {
      runDirectShellCommand(line.slice(1));
      return;
    }

    if (line === "/quit" || line === "/exit") return cleanupAndExit(0);
    if (line === "/clear") {
      entries = [];
      scrollOffset = 0;
      forceNextFullRender = true;
      render();
      return;
    }
    if (line === "/doctor") return void runDoctorReport();
    if (line === "/rewind") return void openRewindModal();
    if (line === "/fork") {
      try {
        const res = await apiPost<{ ok: boolean; chat: { id: string; title: string } }>(
          `/v1/chats/${encodeURIComponent(chatId)}/fork`,
          {},
        );
        if (res.ok && res.chat) {
          chatId = res.chat.id;
          setNotice(`Forked → ${res.chat.title} (${chatId.slice(0, 8)})`);
        }
      } catch (err) {
        setNotice(`Fork failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }
    if (line === "/map" || line.startsWith("/map ")) {
      const budget = Math.max(512, Math.min(12000, Number(line.slice(4).trim()) || 4096));
      try {
        const res = await apiGet<{ engine: string; included_files: number; total_files: number; text: string }>(
          `/v1/workspace/repo-map?cwd=${encodeURIComponent(process.cwd())}&maxBytes=${budget}`,
        );
        entries.push({
          id: Date.now(),
          role: "system",
          text: `[repo_map · ${res.engine} · ${res.included_files}/${res.total_files} files]\n${res.text}`,
          meta: "/map",
        });
        scrollOffset = 0;
        render();
      } catch (err) {
        setNotice(`/map failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }
    if (line === "/rules" || line.startsWith("/rules ")) {
      const rest = line.slice(6).trim();
      try {
        if (!rest) {
          const data = await apiGet<{ rules: Array<{ id: string; action: string; pattern: string }> }>("/v1/settings/rules");
          const lines =
            data.rules.length === 0
              ? "(no custom permission rules — add with `/rules allow run_command(npm test*)` or `/rules deny read_file(.env*)`)"
              : data.rules.map((r) => `  [${r.action.toUpperCase()}] ${r.pattern}  (id: ${r.id})`).join("\n");
          entries.push({ id: Date.now(), role: "system", text: `Permission Rules (deny > allow > ask):\n${lines}`, meta: "/rules" });
          scrollOffset = 0;
          render();
          return;
        }
        const parts = rest.split(/\s+/);
        const op = parts[0].toLowerCase();
        if ((op === "del" || op === "rm" || op === "remove") && parts[1]) {
          await apiPost("/v1/settings/rules", { op: "remove", id: parts[1] });
          setNotice(`Removed rule ${parts[1]}`);
          return;
        }
        if (op === "allow" || op === "ask" || op === "deny") {
          const pattern = parts.slice(1).join(" ").trim();
          if (!pattern) return setNotice("Usage: /rules allow|ask|deny <tool(pattern)>");
          await apiPost("/v1/settings/rules", { op: "add", action: op, pattern });
          setNotice(`Rule added: ${op.toUpperCase()} ${pattern}`);
          return;
        }
        setNotice("Usage: /rules | /rules allow|ask|deny <pattern> | /rules del <id>");
      } catch (err) {
        setNotice(`/rules error: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    }
    if (line === "/sys" || line.startsWith("/sys ")) {
      const rest = line.slice(4).trim().split(/\s+/);
      const topic = rest[0] || "overview";
      return void runSystemInspect(topic, rest.slice(1).join(" "));
    }
    if (line === "/drivers" || line.startsWith("/drivers ")) return void runSystemInspect("drivers", line.slice(8).trim());
    if (line === "/procs" || line.startsWith("/procs ")) return void runSystemInspect("processes", line.slice(6).trim());
    if (line === "/services" || line.startsWith("/services ")) return void runSystemInspect("services", line.slice(9).trim());
    if (line === "/net" || line.startsWith("/net ")) return void runSystemInspect("network", line.slice(4).trim());
    if (line === "/kernel" || line.startsWith("/kernel ")) return void runSystemInspect("kernel", line.slice(7).trim());
    if (line === "/copy") {
      const last = [...entries].reverse().find((e) => e.role === "assistant" && e.text.trim());
      if (!last) return setNotice("No assistant reply to copy");
      const ok = copyTextToClipboard(last.text);
      setNotice(ok ? `Copied ${last.text.length} chars to clipboard` : "Clipboard unavailable");
      return;
    }
    if (line === "/export") {
      const outPath = path.join(process.cwd(), `kx3-session-${chatId.slice(0, 8)}.md`);
      const md = entries.map((e) => `## ${e.role.toUpperCase()}\n\n${e.text}\n`).join("\n---\n\n");
      fs.writeFileSync(outPath, md, "utf8");
      setNotice(`Exported → ${path.basename(outPath)}`);
      return;
    }
    if (line === "/init") {
      await runStreamedTurn(
        "/init Analyze this repository and create a concise, accurate AGENTS.md with architecture, build/test commands, and key conventions.",
        () =>
          apiPost(`/v1/chats/${encodeURIComponent(chatId)}/send`, {
            text: "Analyze this repository (package.json, git tree, main modules, tests) and create a concise, practical AGENTS.md in the project root.",
            harnessMode: "build",
          }),
        `${activeModelId} · /init`,
      );
      return;
    }
    if (line === "/ascii" || line === "/ascii reset") {
      if (line === "/ascii reset") {
        await apiPost("/v1/ascii", { clear: true }).catch(() => undefined);
        customAscii = null;
        customAsciiAnsi = null;
        forceNextFullRender = true;
        setNotice("ASCII reset to Patrick Jane");
      } else {
        setNotice(
          customAscii
            ? `Custom ASCII: ${customAscii.name} (${customAscii.cliCols}×${customAscii.cliRows}) · /ascii reset`
            : "ASCII: Patrick Jane · Drop image in Desktop +ASCII to customize",
        );
      }
      return;
    }
    if (line === "/model" || line.startsWith("/model ")) {
      openModal("models");
      modalFilter = line.slice(6).trim();
      render();
      return;
    }
    if (line === "/refresh") {
      setNotice("Refreshing live provider models…");
      await refreshMetadata(true);
      setNotice(`Loaded ${allModels.length} live models`);
      return;
    }
    if (line === "/diff") return void openDiffModal();
    if (line === "/files") return void openFilesModal();
    if (line === "/skills") return openModal("skills");
    if (line === "/mcp") return void showMcpStatus();
    if (line === "/git") {
      try {
        const g = await apiGet<{ branch: string | null; dirtyCount: number; files: string[] }>(
          `/v1/workspace/git?cwd=${encodeURIComponent(process.cwd())}`,
        );
        const body =
          `Git branch: ${g.branch ?? "(not a git repo)"} · dirty: ${g.dirtyCount}` +
          (g.files.length > 0 ? "\n" + g.files.slice(0, 20).join("\n") : "\nWorking tree clean.");
        entries.push({ id: nextEntryId++, role: "system", text: body });
        scrollOffset = 0;
        render();
      } catch (e) {
        setNotice(`git error: ${String(e)}`);
      }
      return;
    }
    if (line.startsWith("/commit ")) {
      const msg = line.slice(8).trim();
      if (!msg) return setNotice("Usage: /commit <message>");
      setNotice("Committing changes…");
      const res = await apiPost<{ ok: boolean; stdout?: string; stderr?: string; error?: string }>("/v1/workspace/commit", {
        cwd: process.cwd(),
        message: msg,
      }).catch((e) => ({ ok: false, error: String(e), stdout: "", stderr: "" }));
      entries.push({
        id: nextEntryId++,
        role: "system",
        text: res.ok ? `✓ Committed: ${res.stdout || msg}` : `✗ Commit failed: ${res.error || res.stderr || "unknown"}`,
      });
      scrollOffset = 0;
      await refreshMetadata(false);
      setNotice(res.ok ? "Committed" : "Commit failed");
      return;
    }
    if (line === "/undo" || line === "/redo") {
      const dir = line === "/redo" ? "redo" : "undo";
      const revs = await apiGet<{ revisions: RevisionItem[] }>(`/v1/chats/${encodeURIComponent(chatId)}/revisions`).catch(() => ({ revisions: [] }));
      const target =
        dir === "undo"
          ? [...revs.revisions].reverse().find((r) => !r.rolledBack)
          : revs.revisions.find((r) => r.rolledBack);
      if (!target) {
        setNotice(dir === "undo" ? "Nothing to undo" : "Nothing to redo");
        return;
      }
      const res = await apiPost<{ outcomes: Array<{ path: string; status: string }> }>("/v1/revisions/rollback", {
        ids: [target.id],
        direction: dir,
      }).catch(() => ({ outcomes: [] }));
      await refreshMetadata(false);
      setNotice(`${dir.toUpperCase()} ${path.basename(target.path)}: ${res.outcomes[0]?.status ?? "done"}`);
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
      revisionList = [];
      scrollOffset = 0;
      forceNextFullRender = true;
      setNotice(`Fresh session ${chatId.slice(0, 8)}`);
      return;
    }
    if (line === "/compact") return void runCompact();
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

  const executeRewind = async (scope: "both" | "conversation" | "code") => {
    const target = checkpointList[modalIndex];
    closeModal();
    if (!target) return;
    const res = await apiPost<{ ok: boolean; rolledBackFiles: number }>(`/v1/chats/${encodeURIComponent(chatId)}/rewind`, {
      messageId: target.id,
      scope,
    }).catch(() => ({ ok: false, rolledBackFiles: 0 }));
    if (res.ok && (scope === "both" || scope === "conversation")) {
      const mRes = await apiGet<{ messages: Array<{ role: string; content: string; modelId?: string | null }> }>(
        `/v1/chats/${encodeURIComponent(chatId)}/messages`,
      ).catch(() => ({ messages: [] }));
      entries = mRes.messages
        .filter((m) => m.role === "USER" || m.role === "ASSISTANT")
        .map((m) => ({
          id: nextEntryId++,
          role: m.role === "USER" ? "user" : "assistant",
          text: m.content,
          meta: m.modelId ?? undefined,
        }));
      scrollOffset = 0;
    }
    await refreshMetadata(false);
    setNotice(res.ok ? `Rewound (${scope}, ${res.rolledBackFiles} file(s) restored)` : "Rewind failed");
  };

  const applyModalEnter = async () => {
    if (modal === "palette") {
      const cmds = getPaletteCommands().filter(
        (c) => !modalFilter.trim() || `${c.label} ${c.desc} ${c.key}`.toLowerCase().includes(modalFilter.toLowerCase()),
      );
      const picked = cmds[modalIndex];
      closeModal();
      if (picked) await picked.run();
      render();
      return;
    }
    if (modal === "rewind") {
      await executeRewind("both");
      return;
    }
    if (modal === "models") {
      const list = getFilteredModels();
      const chosen = list[modalIndex];
      closeModal();
      if (chosen) {
        await apiPost(`/v1/chats/${encodeURIComponent(chatId)}/model`, {
          providerId: chosen.providerId,
          modelId: chosen.id,
          reasoningEffort: activeEffort === "" ? null : activeEffort,
        });
        activeProviderId = chosen.providerId;
        activeModelId = chosen.id;
        setNotice(`Model → ${chosen.id}`);
      }
      return;
    }
    if (modal === "orch") {
      closeModal();
      setNotice(orchEnabled ? `Orchestrator ON (${orchTargets.length} models)` : "Orchestrator OFF");
      return;
    }
    if (modal === "files") {
      const chosen = workspaceFiles[modalIndex];
      closeModal();
      if (chosen) {
        const insert = `@${chosen} `;
        inputBuf = inputBuf.slice(0, inputCursor) + insert + inputBuf.slice(inputCursor);
        inputCursor += insert.length;
        setNotice(`Attached @${path.basename(chosen)}`);
      }
      return;
    }
    if (modal === "skills") {
      const chosen = getFilteredSkills()[modalIndex];
      closeModal();
      if (chosen) {
        const insert = `/${chosen.name} `;
        inputBuf = insert + inputBuf;
        inputCursor = insert.length;
        setNotice(`Skill /${chosen.name}`);
      }
      return;
    }
    if (modal === "diff") {
      closeModal();
      return;
    }
    if (modal === "effort") {
      const chosen = EFFORT_LEVELS[modalIndex];
      closeModal();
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
      closeModal();
      if (chosen) {
        currentMode = chosen.id;
        setNotice(`Mode → ${chosen.label}`);
      }
      return;
    }
    if (modal === "perm") {
      const chosen = PERMISSION_MODES[modalIndex];
      closeModal();
      if (chosen) {
        await apiPost("/v1/settings/permission", { permissionMode: chosen.id }).catch(() => undefined);
        permissionMode = chosen.id;
        setNotice(`Permissions → ${chosen.label}`);
      }
      return;
    }
    if (modal === "theme") {
      themeIdx = modalIndex;
      persistPrefs();
      closeModal();
      setNotice(`Theme → ${CRUSH_THEMES[themeIdx].name}`);
      return;
    }
    if (modal === "sessions") {
      const chosen = chatList[modalIndex];
      closeModal();
      if (chosen) {
        chatId = chosen.id;
        if (chosen.harnessMode) currentMode = chosen.harnessMode;
        const mRes = await apiGet<{ messages: Array<{ role: string; content: string; modelId?: string | null }> }>(
          `/v1/chats/${encodeURIComponent(chatId)}/messages`,
        ).catch(() => ({ messages: [] }));
        entries = mRes.messages
          .filter((m) => m.role === "USER" || m.role === "ASSISTANT")
          .map((m) => ({
            id: nextEntryId++,
            role: m.role === "USER" ? "user" : "assistant",
            text: m.content,
            meta: m.modelId ?? undefined,
          }));
        scrollOffset = 0;
        await refreshMetadata(false);
        setNotice(`Loaded: ${chosen.title.slice(0, 28)}`);
      }
    }
  };

  let exited = false;
  const cleanupAndExit = (code = 0) => {
    if (exited) return;
    exited = true;
    try {
      activeShellProc?.kill();
    } catch {
      /* ignore */
    }
    try {
      process.stdin.setRawMode(false);
    } catch {
      /* ignore */
    }
    process.stdout.write("\x1b[?1006l\x1b[?1000l\x1b[?25h\x1b[?1049l\x1b[0m");
    process.exit(code);
  };

  process.stdout.write(`\x1b]0;KX3 Codex ${isAdmin ? "[ADMIN] " : ""}· Crush TUI\x07\x1b[?1049h\x1b[?1000h\x1b[?1006h`);
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();

  process.stdout.on("resize", () => {
    forceNextFullRender = true;
    render();
  });
  process.on("SIGINT", () => cleanupAndExit(0));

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
    if (key.sequence && key.sequence.startsWith("\x1b[<")) return;

    if (key.ctrl && key.name === "q") {
      cleanupAndExit(0);
      return;
    }

    // Inline Tool Approval Decision (Y / A / N)
    if (pendingApproval && modal === "none" && str && !key.ctrl && !key.meta) {
      const ch = str.toLowerCase();
      if (ch === "y" || ch === "a" || ch === "n") {
        const req = pendingApproval;
        pendingApproval = null;
        forceNextFullRender = true;
        const decision = ch === "y" ? "allow" : ch === "a" ? "always_session" : "deny";
        void apiPost(`/v1/approvals/${encodeURIComponent(req.id)}`, { decision }).catch(() => undefined);
        setNotice(`${req.toolName} → ${decision}`);
        return;
      }
    }

    // Inline Ask-User Question Decision (1..9 / S)
    if (pendingAsk && modal === "none" && str && !key.ctrl && !key.meta) {
      const ch = str.toLowerCase();
      if (ch === "s") {
        const req = pendingAsk;
        pendingAsk = null;
        forceNextFullRender = true;
        void apiPost(`/v1/ask-user/${encodeURIComponent(req.id)}`, { chosen: [], skipped: true }).catch(() => undefined);
        setNotice("Skipped question");
        return;
      }
      const num = parseInt(ch, 10);
      if (num >= 1 && num <= pendingAsk.options.length) {
        const req = pendingAsk;
        const picked = req.options[num - 1].label;
        pendingAsk = null;
        forceNextFullRender = true;
        void apiPost(`/v1/ask-user/${encodeURIComponent(req.id)}`, { chosen: [picked] }).catch(() => undefined);
        setNotice(`Answered: ${picked}`);
        return;
      }
    }

    // Instant Preemptive Cancel: Ctrl+C
    if (key.ctrl && key.name === "c") {
      if (activeShellProc) {
        try { activeShellProc.kill(); } catch { /* ignore */ }
        setNotice("Shell cancelled");
        return;
      }
      if (streamingNow) {
        void apiPost(`/v1/chats/${encodeURIComponent(chatId)}/cancel`, {}).catch(() => undefined);
        activeAbort?.abort();
        setNotice("Cancelled");
        return;
      }
      if (modal !== "none") {
        closeModal();
        return;
      }
      if (inlineItems.length > 0) {
        inlineItems = [];
        forceNextFullRender = true;
        render();
        return;
      }
      if (inputBuf.length > 0) {
        inputBuf = "";
        inputCursor = 0;
        forceNextFullRender = true;
        render();
        return;
      }
      cleanupAndExit(0);
      return;
    }

    // Escape: close modal/tray -> cancel stream -> Double-Esc opens Rewind!
    if (key.name === "escape") {
      if (modal !== "none") {
        closeModal();
        return;
      }
      if (inlineItems.length > 0) {
        inlineItems = [];
        forceNextFullRender = true;
        render();
        return;
      }
      if (activeShellProc) {
        try { activeShellProc.kill(); } catch { /* ignore */ }
        setNotice("Shell cancelled");
        return;
      }
      if (streamingNow) {
        void apiPost(`/v1/chats/${encodeURIComponent(chatId)}/cancel`, {}).catch(() => undefined);
        activeAbort?.abort();
        setNotice("Cancelled");
        return;
      }
      const now = Date.now();
      if (now - lastEscAt < 450) {
        lastEscAt = 0;
        void openRewindModal();
        return;
      }
      lastEscAt = now;
      return;
    }

    // Shift+Tab: Cycle Harness Mode instantly (Claude Code / OpenCode muscle memory!)
    if (key.shift && key.name === "tab" && modal === "none" && !streamingNow) {
      const idx = HARNESS_MODES.findIndex((m) => m.id === currentMode);
      const next = HARNESS_MODES[(idx + 1) % HARNESS_MODES.length];
      currentMode = next.id;
      setNotice(`Mode → ${next.label}`);
      return;
    }

    // Global Non-Colliding Codex Hotkeys
    if (key.ctrl && key.name === "p") return modal === "palette" ? closeModal() : openModal("palette");
    if (key.ctrl && key.name === "k") return modal === "models" ? closeModal() : openModal("models");
    if (key.ctrl && key.name === "o") return modal === "orch" ? closeModal() : openModal("orch");
    if (key.ctrl && key.name === "d") return modal === "diff" ? closeModal() : void openDiffModal();
    if (key.ctrl && key.name === "f") return modal === "files" ? closeModal() : void openFilesModal();
    if (key.ctrl && key.name === "g") return modal === "skills" ? closeModal() : openModal("skills");
    if (key.ctrl && key.name === "e") return modal === "effort" ? closeModal() : openModal("effort");
    if (key.ctrl && key.name === "l") return modal === "mode" ? closeModal() : openModal("mode");
    if (key.ctrl && key.name === "t") return modal === "theme" ? closeModal() : openModal("theme");
    if (key.ctrl && key.name === "s") return void (modal === "sessions" ? closeModal() : openSessionsModal());
    if (key.ctrl && key.name === "r" && modal === "none" && !streamingNow) return void openRewindModal();
    if (key.ctrl && key.name === "x" && modal === "none" && !streamingNow) return openExternalEditor();
    if (key.ctrl && key.name === "b") {
      showSidebar = !showSidebar;
      persistPrefs();
      forceNextFullRender = true;
      render();
      return;
    }
    if (key.ctrl && key.name === "n" && !streamingNow) {
      void apiPost<{ chat: { id: string } }>("/v1/chats", { title: "KX3 Codex TUI", harnessMode: currentMode }).then((n) => {
        chatId = n.chat.id;
        entries = [];
        revisionList = [];
        scrollOffset = 0;
        forceNextFullRender = true;
        setNotice(`New session ${chatId.slice(0, 8)}`);
      });
      return;
    }

    // Modal Navigation & Actions
    if (modal !== "none") {
      if (modal === "models" && key.ctrl && key.name === "r") {
        setNotice("Fetching live API models…");
        void refreshMetadata(true).then(() => {
          forceNextFullRender = true;
          setNotice(`Live models: ${allModels.length}`);
        });
        return;
      }
      if (modal === "rewind" && str && !key.ctrl && !key.meta) {
        const ch = str.toLowerCase();
        if (ch === "c") {
          void executeRewind("code");
          return;
        }
        if (ch === "m") {
          void executeRewind("conversation");
          return;
        }
      }
      if (modal === "diff" && str && !key.ctrl && !key.meta) {
        const ch = str.toLowerCase();
        if (ch === "u" || ch === "r" || ch === "a") {
          const ids =
            ch === "a"
              ? revisionList.filter((r) => !r.rolledBack).map((r) => r.id)
              : revisionList[modalIndex]
                ? [revisionList[modalIndex].id]
                : [];
          if (ids.length > 0) {
            const dir = ch === "r" ? "redo" : "undo";
            void apiPost("/v1/revisions/rollback", { ids, direction: dir }).then(async () => {
              await openDiffModal();
              setNotice(`${dir.toUpperCase()} (${ids.length})`);
            });
          }
          return;
        }
      }
      if (key.name === "up") {
        modalIndex = Math.max(0, modalIndex - 1);
        if (modal === "diff") void loadSelectedRevisionDiff();
        else render();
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
          diff: Math.max(0, revisionList.length - 1),
          files: Math.max(0, workspaceFiles.length - 1),
          skills: Math.max(0, getFilteredSkills().length - 1),
          rewind: Math.max(0, checkpointList.length - 1),
        };
        modalIndex = Math.min(maxMap[modal], modalIndex);
        if (modal === "diff") void loadSelectedRevisionDiff();
        else render();
        return;
      }
      if (key.name === "return") {
        void applyModalEnter();
        return;
      }
      if (key.name === "tab") {
        if (modal === "models") {
          policyFilter = POLICIES[(POLICIES.indexOf(policyFilter) + 1) % POLICIES.length];
          persistPrefs();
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
      if (modal === "palette" || modal === "models" || modal === "orch" || modal === "files" || modal === "skills") {
        if (key.name === "backspace") {
          modalFilter = modalFilter.slice(0, -1);
          modalIndex = 0;
          if (modal === "files") void refreshWorkspaceFiles(modalFilter);
          else render();
          return;
        }
        if (str && !key.ctrl && !key.meta && str.length === 1 && str >= " ") {
          modalFilter += str;
          modalIndex = 0;
          if (modal === "files") void refreshWorkspaceFiles(modalFilter);
          else render();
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

    // Input Box Editing & Inline Autocomplete
    if (streamingNow) return;

    if (inlineItems.length > 0) {
      if (key.name === "tab") {
        applyInlineCompletion();
        return;
      }
      if (key.name === "up") {
        inlineIndex = Math.max(0, inlineIndex - 1);
        render();
        return;
      }
      if (key.name === "down") {
        inlineIndex = Math.min(inlineItems.length - 1, inlineIndex + 1);
        render();
        return;
      }
    }

    // Multiline newline via Alt+Enter OR trailing `\` + Enter
    if (key.name === "return" && key.meta) {
      inputBuf = inputBuf.slice(0, inputCursor) + "\n" + inputBuf.slice(inputCursor);
      inputCursor++;
      forceNextFullRender = true;
      render();
      return;
    }
    if (key.name === "return") {
      if (inputCursor > 0 && inputBuf[inputCursor - 1] === "\\") {
        inputBuf = inputBuf.slice(0, inputCursor - 1) + "\n" + inputBuf.slice(inputCursor);
        forceNextFullRender = true;
        render();
        return;
      }
      if (inlineItems.length > 0 && detectInlineTrigger(inputBuf, inputCursor)?.kind === "file") {
        applyInlineCompletion();
        return;
      }
      const toSend = inputBuf;
      inputBuf = "";
      inputCursor = 0;
      inlineItems = [];
      forceNextFullRender = true;
      render();
      void handleSubmit(toSend);
      return;
    }
    if (key.name === "backspace") {
      if (inputCursor > 0) {
        inputBuf = inputBuf.slice(0, inputCursor - 1) + inputBuf.slice(inputCursor);
        inputCursor--;
        updateInlineAutocomplete();
        render();
      }
      return;
    }
    if (key.name === "delete") {
      if (inputCursor < inputBuf.length) {
        inputBuf = inputBuf.slice(0, inputCursor) + inputBuf.slice(inputCursor + 1);
        updateInlineAutocomplete();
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
      inlineItems = [];
      forceNextFullRender = true;
      render();
      return;
    }
    if (key.name === "down" && promptHistory.length > 0) {
      historyIdx = Math.min(promptHistory.length, historyIdx + 1);
      inputBuf = promptHistory[historyIdx] ?? "";
      inputCursor = inputBuf.length;
      inlineItems = [];
      forceNextFullRender = true;
      render();
      return;
    }
    if (str && !key.ctrl && !key.meta && str >= " ") {
      inputBuf = inputBuf.slice(0, inputCursor) + str + inputBuf.slice(inputCursor);
      inputCursor += str.length;
      updateInlineAutocomplete();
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
