import { describe, expect, it } from "vitest";
import { compareVersions, pickWindowsAsset } from "../electron/updater/updateUtils";

const u = (name: string) => ({ name, browser_download_url: `https://x/${name}` });

describe("compareVersions", () => {
  it("compares numerically", () => {
    expect(compareVersions("10.0.1", "10.0.0")).toBeGreaterThan(0);
    expect(compareVersions("9.9.9", "10.0.0")).toBeLessThan(0);
    expect(compareVersions("v1.2", "1.2.0")).toBe(0);
  });
  it("prerelease is lower than release", () => {
    expect(compareVersions("1.0.0-beta", "1.0.0")).toBeLessThan(0);
  });
});

describe("pickWindowsAsset", () => {
  const assets = [u("InvokerKX3 Setup 10.1.0.exe"), u("InvokerKX3 10.1.0.exe"), u("app-full.apk")];
  it("installed build gets NSIS Setup", () => {
    expect(pickWindowsAsset(assets, false)?.asset.name).toContain("Setup");
  });
  it("portable build gets the portable exe", () => {
    const r = pickWindowsAsset(assets, true);
    expect(r?.kind).toBe("portable");
    expect(r?.asset.name).not.toContain("Setup");
  });
  it("returns null with no exe", () => {
    expect(pickWindowsAsset([u("a.apk")], false)).toBeNull();
  });
});
