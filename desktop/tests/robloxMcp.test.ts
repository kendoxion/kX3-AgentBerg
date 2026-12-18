import { describe, expect, it } from "vitest";
import {
  buildRobloxMcpConfig,
  pickRobloxPluginAsset,
  robloxHint,
  robloxOfficialLauncherPath,
  ROBLOX_COMMUNITY_ID,
  ROBLOX_OFFICIAL_ID,
} from "../electron/mcp/robloxMcp";

describe("roblox MCP presets", () => {
  it("official uses the Studio mcp.bat launcher over stdio", () => {
    const cfg = buildRobloxMcpConfig("official", "C:\\Users\\u\\AppData\\Local\\Roblox\\mcp.bat");
    expect(cfg.id).toBe(ROBLOX_OFFICIAL_ID);
    expect(cfg.transport).toBe("stdio");
    expect(cfg.command).toMatch(/mcp\.bat$/);
  });
  it("community runs robloxstudio-mcp through npx", () => {
    const cfg = buildRobloxMcpConfig("community");
    expect(cfg.id).toBe(ROBLOX_COMMUNITY_ID);
    expect(cfg.command).toBe("npx");
    expect(cfg.args).toContain("robloxstudio-mcp@latest");
  });
  it("launcher path honours LOCALAPPDATA", () => {
    expect(robloxOfficialLauncherPath("win32", { LOCALAPPDATA: "D:\\L" } as NodeJS.ProcessEnv)).toBe("D:\\L\\Roblox\\mcp.bat");
  });
  it("picks the plugin asset", () => {
    expect(pickRobloxPluginAsset([{ name: "a.zip", browser_download_url: "u" }, { name: "MCPPlugin.rbxmx", browser_download_url: "p" }])?.name).toBe("MCPPlugin.rbxmx");
    expect(pickRobloxPluginAsset([])).toBeNull();
  });
  it("hints when the official launcher is missing", () => {
    const env = { studioInstalled: true, officialLauncherPath: "", officialLauncherFound: false, pluginsDir: "", communityPluginInstalled: true };
    expect(robloxHint("official", env)).toContain("Manage MCP Servers");
    expect(robloxHint("community", env)).toBeUndefined();
  });
});
