import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { AppSettings } from "../../shared/types/settings";
import { effectiveEngineMode } from "../../shared/domain/engineModeSwitcher";
import type { McpManager } from "../mcp/mcpManager";
import type { NativeCoreBridge } from "./nativeCoreBridge";
import type { AgentTool } from "./toolRegistry";

const execFileAsync = promisify(execFile);

export interface DoctorCheckLine {
  status: "ok" | "warn" | "fail";
  area: string;
  detail: string;
}

export interface DoctorReport {
  ok: boolean;
  summary: string;
  checks: DoctorCheckLine[];
  markdown: string;
}

async function probeBinary(cmd: string, args: string[]): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { timeout: 3000, windowsHide: true });
    const line = (stdout || stderr || "").trim().split(/\r?\n/)[0]?.trim();
    return line || "available";
  } catch {
    return null;
  }
}

export async function runEnvironmentDiagnostics(deps: {
  settings: AppSettings;
  workspaceRoot: string;
  mcp: McpManager;
  nativeCore: NativeCoreBridge | null;
  rgBinary: string | null;
  vpnStatus?: { connected: boolean; activeNodeName: string | null } | null;
}): Promise<DoctorReport> {
  const checks: DoctorCheckLine[] = [];
  const { settings, workspaceRoot, mcp, nativeCore, rgBinary, vpnStatus } = deps;

  // 1. LLM & Engine Mode
  const mode = effectiveEngineMode(settings.cloud);
  const configuredProviders = settings.providers.filter(
    (p) => Boolean(p.apiKey?.trim() || p.chatGptAuth?.accessToken || /localhost|127\.0\.0\.1/i.test(p.baseUrl)),
  );
  if (mode === "GOD_MODE" || configuredProviders.length > 0) {
    checks.push({
      status: "ok",
      area: "LLM Engine",
      detail: `Mode=${mode}, active=${settings.activeSelection?.modelId ?? "(unset)"}, configured providers=${configuredProviders.length}`,
    });
  } else {
    checks.push({
      status: "fail",
      area: "LLM Engine",
      detail: "No API keys or God Mode gateway configured (Settings -> Providers).",
    });
  }

  // 2. Workspace & Git
  const wsExists = Boolean(workspaceRoot && fs.existsSync(workspaceRoot));
  const gitVer = await probeBinary("git", ["--version"]);
  if (wsExists && gitVer) {
    const branch = await probeBinary("git", ["-C", workspaceRoot, "rev-parse", "--abbrev-ref", "HEAD"]);
    checks.push({
      status: "ok",
      area: "Workspace & Git",
      detail: `${workspaceRoot} (${gitVer}${branch ? `, branch: ${branch}` : ", not a git repo"})`,
    });
  } else {
    checks.push({
      status: wsExists ? "warn" : "fail",
      area: "Workspace & Git",
      detail: wsExists ? `${workspaceRoot} (git not found in PATH)` : `Workspace missing: ${workspaceRoot}`,
    });
  }

  // 3. Toolchains: Node, Python, Ripgrep, Rust kx3-core
  const rgCmd = rgBinary || "rg";
  const [nodeVer, pyVer, rgVer] = await Promise.all([
    probeBinary("node", ["-v"]),
    probeBinary("python", ["--version"]),
    probeBinary(rgCmd, ["--version"]),
  ]);
  checks.push({
    status: nodeVer ? "ok" : "warn",
    area: "Node.js",
    detail: nodeVer ? `${nodeVer} (Electron runtime ${process.version})` : `Host node not in PATH (Electron runtime ${process.version})`,
  });
  checks.push({
    status: pyVer ? "ok" : "warn",
    area: "Python",
    detail: pyVer ?? "Not in PATH (embedded Python used if bundled)",
  });
  checks.push({
    status: rgVer ? "ok" : "warn",
    area: "Ripgrep (rg)",
    detail: rgVer ?? `Fallback scanner (${path.basename(rgCmd)} unavailable)`,
  });

  const nativeAvailable = Boolean(nativeCore?.isNativeAvailable());
  const nativePath = nativeCore?.getBinaryPath() ?? null;
  checks.push({
    status: nativeAvailable ? "ok" : "warn",
    area: "Rust Native Core",
    detail: nativeAvailable ? `kx3-core ready (${nativePath})` : "TypeScript fallback active (kx3-core.exe not built)",
  });

  // 4. MCP Servers + Higgsfield AI
  const mcpStates = mcp.listStates();
  const connectedMcp = mcpStates.filter((s) => s.status === "connected");
  const erroredMcp = mcpStates.filter((s) => s.status === "error");
  const totalTools = connectedMcp.reduce((a, s) => a + s.toolCount, 0);
  checks.push({
    status: erroredMcp.length > 0 ? "warn" : "ok",
    area: "MCP Servers",
    detail: `${connectedMcp.length} connected (${totalTools} tools), ${erroredMcp.length} error(s)`,
  });

  const hfServer = settings.tools.mcpServers.find((s) => /higgsfield/i.test(s.url) || s.id === "mcp_higgsfield");
  const hfAuth = mcp.detectHiggsfieldAuth(hfServer);
  checks.push({
    status: hfAuth.authenticated ? "ok" : "warn",
    area: "Higgsfield MCP",
    detail: hfAuth.authenticated
      ? `Authenticated via ${hfAuth.method} (${hfAuth.source ?? "configured"})`
      : "Not signed in yet — click 'Войти в аккаунт Higgsfield (OAuth)' in Model Picker or Media Studio",
  });

  // 5. Security & Network
  checks.push({
    status: "ok",
    area: "Secret Redactor",
    detail: settings.chat.redactSecrets === false ? "Disabled in settings" : "Active on all tool outputs",
  });
  if (vpnStatus) {
    checks.push({
      status: "ok",
      area: "Built-in VPN",
      detail: vpnStatus.connected ? `Connected (${vpnStatus.activeNodeName ?? "node"})` : "Disconnected (direct)",
    });
  }

  const fails = checks.filter((c) => c.status === "fail").length;
  const warns = checks.filter((c) => c.status === "warn").length;
  const summary =
    fails > 0
      ? `${fails} fail, ${warns} warn`
      : warns > 0
        ? `healthy with ${warns} warning(s)`
        : "all checks passed";

  const markdown = [
    `### InvokerKX3 Doctor — ${summary}`,
    "",
    ...checks.map((c) => `- **[${c.status.toUpperCase()}] ${c.area}**: ${c.detail}`),
  ].join("\n");

  return { ok: fails === 0, summary, checks, markdown };
}

export function createDoctorTools(deps: {
  mcp: McpManager;
  nativeCore: NativeCoreBridge | null;
  rgBinary: string | null;
  getVpnStatus: () => { connected: boolean; activeNodeName: string | null } | null;
}): AgentTool[] {
  return [
    {
      spec: {
        name: "doctor",
        description:
          "Run full InvokerKX3 environment self-diagnostics: verify active LLM provider/mode, Git workspace, Node/Python/Ripgrep/Rust core, connected MCP servers, Higgsfield OAuth status, Secret Redactor, and VPN.",
        parameters: { type: "object", properties: {} },
      },
      defaultPermission: "AUTO",
      readOnly: true,
      async execute(_args, ctx) {
        const rep = await runEnvironmentDiagnostics({
          settings: ctx.settings,
          workspaceRoot: ctx.workspaceRoot,
          mcp: deps.mcp,
          nativeCore: deps.nativeCore,
          rgBinary: deps.rgBinary,
          vpnStatus: deps.getVpnStatus(),
        });
        return { output: rep.markdown, isError: !rep.ok };
      },
    },
  ];
}
