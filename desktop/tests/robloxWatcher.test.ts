import { describe, expect, it } from "vitest";
import { chooseAutoKind, RobloxStudioWatcher } from "../electron/mcp/robloxWatcher";

const env = (o: Partial<{ officialLauncherFound: boolean; communityPluginInstalled: boolean }>) => ({
  studioInstalled: true,
  officialLauncherPath: "",
  officialLauncherFound: false,
  pluginsDir: "",
  communityPluginInstalled: false,
  ...o,
});

describe("chooseAutoKind", () => {
  it("prefers the official launcher", () => {
    expect(chooseAutoKind(env({ officialLauncherFound: true, communityPluginInstalled: true }))).toBe("official");
  });
  it("falls back to community when only the plugin exists", () => {
    expect(chooseAutoKind(env({ communityPluginInstalled: true }))).toBe("community");
  });
  it("returns null when nothing is set up", () => {
    expect(chooseAutoKind(env({}))).toBeNull();
  });
});

describe("RobloxStudioWatcher", () => {
  it("emits running=true on start and running=false on exit", async () => {
    const events: Array<{ running: boolean }> = [];
    let up = false;
    const w = new RobloxStudioWatcher({
      settings: { get: () => ({}) as never, save: (s) => s },
      mcp: {} as never,
      emit: (e) => events.push({ running: e.running }),
      isRunning: async () => up,
      intervalMs: 5,
    });
    w.start();
    await new Promise((r) => setTimeout(r, 30));
    up = true;
    await new Promise((r) => setTimeout(r, 40));
    up = false;
    await new Promise((r) => setTimeout(r, 40));
    w.stop();
    expect(events.map((e) => e.running)).toContain(true);
    expect(events.at(-1)?.running).toBe(false);
  });
});
