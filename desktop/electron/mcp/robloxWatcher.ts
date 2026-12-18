import { execFile } from "node:child_process";
import type { AppSettings } from "../../shared/types/settings";
import type { McpManager } from "./mcpManager";
import {
  buildRobloxMcpConfig,
  detectRobloxEnvironment,
  robloxHint,
  ROBLOX_COMMUNITY_ID,
  ROBLOX_OFFICIAL_ID,
  type RobloxEnvironment,
  type RobloxMcpKind,
} from "./robloxMcp";

export interface RobloxConnectResult {
  ok: boolean;
  status: string;
  toolCount: number;
  error?: string;
  hint?: string;
}

export interface RobloxStudioEvent {
  running: boolean;
  kind: RobloxMcpKind | null;
  result?: RobloxConnectResult;
  env: RobloxEnvironment;
}

interface SettingsLike {
  get(): AppSettings;
  save(next: AppSettings): AppSettings;
}

/** Upserts the Roblox MCP server in settings and (re)connects it. Shared by the IPC handler and the auto-watcher. */
export async function connectRobloxServer(
  kind: RobloxMcpKind,
  deps: { settings: SettingsLike; mcp: McpManager },
): Promise<RobloxConnectResult> {
  const env = detectRobloxEnvironment();
  const wanted = buildRobloxMcpConfig(kind, env.officialLauncherPath);
  const cur = deps.settings.get();
  const has = cur.tools.mcpServers.some((s) => s.id === wanted.id);
  const nextServers = has
    ? cur.tools.mcpServers.map((s) => (s.id === wanted.id ? { ...s, ...wanted } : s))
    : [...cur.tools.mcpServers, wanted];
  const saved = deps.settings.save({ ...cur, tools: { ...cur.tools, mcpServers: nextServers } });
  await deps.mcp.disconnect(wanted.id);
  const states = await deps.mcp.syncServers(saved.tools.mcpServers);
  const st = states.find((m) => m.serverId === wanted.id);
  return {
    ok: st?.status === "connected",
    status: st?.status ?? "error",
    toolCount: st?.toolCount ?? 0,
    error: st?.error,
    hint: st?.status === "connected" ? undefined : robloxHint(kind, env, st?.error),
  };
}

export function isStudioProcessRunning(): Promise<boolean> {
  return new Promise((resolve) => {
    if (process.platform !== "win32") {
      execFile("pgrep", ["-f", "RobloxStudio"], (err, out) => resolve(!err && out.trim().length > 0));
      return;
    }
    execFile("tasklist", ["/FI", "IMAGENAME eq RobloxStudioBeta.exe", "/NH", "/FO", "CSV"], { windowsHide: true }, (err, out) =>
      resolve(!err && /RobloxStudioBeta\.exe/i.test(out)),
    );
  });
}

/** Chooses which server to auto-connect: the built-in one if its launcher exists, else the community bridge if its plugin is installed. */
export function chooseAutoKind(env: RobloxEnvironment): RobloxMcpKind | null {
  if (env.officialLauncherFound) return "official";
  if (env.communityPluginInstalled) return "community";
  return null;
}

/** Polls for a running Roblox Studio; on start auto-connects MCP and notifies the UI so its menu pops up by itself. */
export class RobloxStudioWatcher {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private retries = 0;
  private busy = false;

  constructor(
    private readonly deps: {
      settings: SettingsLike;
      mcp: McpManager;
      emit: (e: RobloxStudioEvent) => void;
      isRunning?: () => Promise<boolean>;
      intervalMs?: number;
    },
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.deps.intervalMs ?? 5000);
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const nowRunning = await (this.deps.isRunning ?? isStudioProcessRunning)();
      const env = detectRobloxEnvironment();
      if (nowRunning && !this.running) {
        this.running = true;
        this.retries = 0;
        await this.connect(env);
      } else if (nowRunning && this.retries > 0 && this.retries < 4) {
        // Studio's MCP endpoint can take a few seconds to come up: retry a few times.
        await this.connect(env);
      } else if (!nowRunning && this.running) {
        this.running = false;
        this.retries = 0;
        this.deps.emit({ running: false, kind: null, env });
      }
    } catch {
      // never let the watcher crash the main process
    } finally {
      this.busy = false;
    }
  }

  private async connect(env: RobloxEnvironment): Promise<void> {
    const kind = chooseAutoKind(env);
    if (!kind) {
      this.retries = 0;
      this.deps.emit({
        running: true,
        kind: null,
        env,
        result: {
          ok: false,
          status: "not_configured",
          toolCount: 0,
          hint: "Включите в Studio: Assistant → ⋯ → Manage MCP Servers → Enable Studio as MCP server (или установите плагин для Community).",
        },
      });
      return;
    }
    let result: RobloxConnectResult;
    try {
      result = await connectRobloxServer(kind, this.deps);
    } catch (err) {
      result = { ok: false, status: "error", toolCount: 0, error: err instanceof Error ? err.message : String(err) };
    }
    this.retries = result.ok ? 0 : this.retries + 1;
    this.deps.emit({ running: true, kind, env, result });
  }
}

export { ROBLOX_COMMUNITY_ID, ROBLOX_OFFICIAL_ID };
