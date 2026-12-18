import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { McpServerConfig } from "../../shared/types/settings";

export type RobloxMcpKind = "official" | "community";

export const ROBLOX_OFFICIAL_ID = "mcp-roblox-studio-official";
export const ROBLOX_COMMUNITY_ID = "mcp-roblox-studio-community";
export const ROBLOX_COMMUNITY_RELEASES_API = "https://api.github.com/repos/boshyxd/robloxstudio-mcp/releases/latest";

export function robloxLocalDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "Roblox");
}

export function robloxOfficialLauncherPath(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string {
  if (platform === "darwin") return "/Applications/RobloxStudio.app/Contents/MacOS/StudioMCP";
  return path.join(robloxLocalDir(env), "mcp.bat");
}

export function robloxPluginsDir(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string {
  if (platform === "darwin") return path.join(os.homedir(), "Documents", "Roblox", "Plugins");
  return path.join(robloxLocalDir(env), "Plugins");
}

/** Builds the stdio MCP config for either the Studio built-in server or the community `robloxstudio-mcp` bridge. */
export function buildRobloxMcpConfig(kind: RobloxMcpKind, launcherPath = robloxOfficialLauncherPath()): McpServerConfig {
  if (kind === "official") {
    return {
      id: ROBLOX_OFFICIAL_ID,
      name: "Roblox Studio",
      transport: "stdio",
      url: "",
      apiKey: "",
      headers: [],
      command: launcherPath,
      args: [],
      enabled: true,
    };
  }
  return {
    id: ROBLOX_COMMUNITY_ID,
    name: "Roblox Studio Community",
    transport: "stdio",
    url: "",
    apiKey: "",
    headers: [],
    command: "npx",
    args: ["-y", "robloxstudio-mcp@latest"],
    enabled: true,
  };
}

export interface RobloxEnvironment {
  studioInstalled: boolean;
  officialLauncherPath: string;
  officialLauncherFound: boolean;
  pluginsDir: string;
  communityPluginInstalled: boolean;
}

export function detectRobloxEnvironment(): RobloxEnvironment {
  const launcher = robloxOfficialLauncherPath();
  const pluginsDir = robloxPluginsDir();
  const versionsDir = path.join(robloxLocalDir(), "Versions");
  let studioInstalled = fs.existsSync(launcher);
  try {
    if (!studioInstalled && fs.existsSync(versionsDir)) {
      studioInstalled = fs
        .readdirSync(versionsDir)
        .some((d) => fs.existsSync(path.join(versionsDir, d, "RobloxStudioBeta.exe")));
    }
  } catch {
    // ignore unreadable dir
  }
  let communityPluginInstalled = false;
  try {
    communityPluginInstalled =
      fs.existsSync(pluginsDir) && fs.readdirSync(pluginsDir).some((f) => /mcp.*\.rbxmx?$/i.test(f));
  } catch {
    // ignore
  }
  return {
    studioInstalled,
    officialLauncherPath: launcher,
    officialLauncherFound: fs.existsSync(launcher),
    pluginsDir,
    communityPluginInstalled,
  };
}

export function robloxHint(kind: RobloxMcpKind, env: RobloxEnvironment, error?: string): string | undefined {
  if (kind === "official" && !env.officialLauncherFound) {
    return "Roblox Studio → Assistant → ⋯ → Manage MCP Servers → включите «Enable Studio as MCP server», затем нажмите «Подключить» ещё раз.";
  }
  if (kind === "community" && !env.communityPluginInstalled) {
    return "Установите плагин (кнопка «Плагин») и включите Game Settings → Security → Enable HTTP Requests в Studio.";
  }
  if (error && /ENOENT|not found|spawn/i.test(error)) {
    return kind === "community"
      ? "Нужен Node.js (npx) в PATH."
      : "Не удалось запустить mcp.bat — обновите Roblox Studio до последней версии.";
  }
  return undefined;
}

export function pickRobloxPluginAsset(
  assets: Array<{ name?: string; browser_download_url?: string }>,
): { name: string; url: string } | null {
  const a = assets.find((x) => /\.rbxmx?$/i.test(x.name ?? "") && x.browser_download_url);
  return a ? { name: a.name!, url: a.browser_download_url! } : null;
}
