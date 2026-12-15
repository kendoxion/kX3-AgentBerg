import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DOTA_TIERS, evaluateProfile } from "../shared/domain/profileProgress";
import { resolvePalette, THEME_PRESETS } from "../shared/domain/themes";
import { resolveUiFontStack } from "../src/App";

function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe("Part 3 — Obsidian Theme Contrast, Heroes Placement, Dota Tiers & Custom Fonts", () => {
  it("provides T3_OBSIDIAN dark & light palettes meeting WCAG AA contrast (>= 4.5:1)", () => {
    const dark = resolvePalette("T3_OBSIDIAN", true);
    const light = resolvePalette("T3_OBSIDIAN", false);
    expect(THEME_PRESETS.T3_OBSIDIAN.dark.bg).toBe("#09090B");
    expect(contrastRatio(dark.text, dark.canvas)).toBeGreaterThanOrEqual(14);
    expect(contrastRatio(dark.textMuted, dark.sidebar)).toBeGreaterThanOrEqual(5.5);
    expect(contrastRatio(light.text, light.canvas)).toBeGreaterThanOrEqual(14);
    expect(contrastRatio(light.textMuted, light.sidebar)).toBeGreaterThanOrEqual(5.0);
  });

  it("removes Heroes from TopBar modeTabs while keeping Heroes in Sidebar and preserving Dota Tiers", () => {
    const topBarSrc = fs.readFileSync(path.resolve(__dirname, "../src/components/layout/TopBar.tsx"), "utf8");
    const sidebarSrc = fs.readFileSync(path.resolve(__dirname, "../src/components/layout/Sidebar.tsx"), "utf8");

    expect(topBarSrc).not.toContain('id: "heroes"');
    expect(sidebarSrc).toContain('id: "heroes"');
    expect(sidebarSrc).toContain('id: "servers"');

    expect(DOTA_TIERS.length).toBe(6);
    const grandmaster = evaluateProfile(250, 999_999);
    expect(grandmaster.level).toBe(30);
    expect(grandmaster.tier.id).toBe("GRANDMASTER");
  });

  it("resolves custom user fonts safely with clean fallback stack", () => {
    expect(resolveUiFontStack("custom", "Geist")).toContain('"Geist"');
    expect(resolveUiFontStack("custom", 'Bad"Quote\\Font')).not.toContain('\\"');
    expect(resolveUiFontStack("custom", "")).toContain('"Onest"');
    expect(resolveUiFontStack("manrope")).toContain('"Manrope"');
  });
});
