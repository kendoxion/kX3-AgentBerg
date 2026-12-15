import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  injectOfflineThreeImportMap,
  listCapturedDesigns,
  readCapturedDesignBundle,
  sanitizeDesignTokens,
  sanitizeInlineSvg,
  saveDesignCaptureBundle,
} from "../electron/harness/browserDesignExtractor";
import {
  buildA1111ImageRequest,
  buildComfyUiPromptWorkflow,
  buildOpenAiImageRequest,
  pollVideoJobStateMachine,
} from "../electron/llm/mediaGenClient";
import { HttpPool } from "../electron/llm/httpPool";
import { SkillManager } from "../electron/mcp/skillManager";

const tmpDirs: string[] = [];
function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kx3-part5-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop()!;
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

describe("Part 5 — Pro Browser Design Cloner, Media Studio & Offline 3D Sandbox", () => {
  it("sanitizes inline SVGs, deduplicates Design DNA tokens, and writes a complete capture bundle", async () => {
    const dir = makeTmpDir();
    const dirtySvg = `<svg viewBox="0 0 24 24" onclick="alert(1)"><script>evil()</script><path d="M0 0h24v24H0z" fill="#fff"/></svg>`;
    const clean = sanitizeInlineSvg(dirtySvg);
    expect(clean).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(clean).not.toContain("<script>");
    expect(clean).not.toContain("onclick");

    const tokens = sanitizeDesignTokens({
      url: "https://example.dev",
      title: "Obsidian App",
      viewport: { width: 1440, height: 900 },
      cssVariables: { "--bg": "#09090B", "not-a-var": "skip" },
      surfaces: ["#09090B", "#09090b", "rgba(0, 0, 0, 0)", "#131317"],
      textColors: ["#F4F4F6", "#8E8E9A"],
      fontFamilies: ["Inter, sans-serif"],
    });
    expect(tokens.cssVariables["--bg"]).toBe("#09090B");
    expect(tokens.cssVariables["not-a-var"]).toBeUndefined();
    expect(tokens.colors.surfaces).toEqual(["#09090B", "#131317"]);

    const bundle = await saveDesignCaptureBundle({
      workspaceDir: dir,
      screenshotPng: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      raw: {
        url: "https://example.dev/dashboard",
        title: "Obsidian Dashboard",
        viewport: { width: 1440, height: 900 },
        cssVariables: { "--bg": "#09090B" },
        surfaces: ["#09090B"],
        textColors: ["#F4F4F6"],
        borderColors: ["rgba(255,255,255,0.08)"],
        accentColors: ["#A78BFA"],
        fontFamilies: ["Onest"],
        fontSizes: ["14px"],
        fontWeights: ["500"],
        lineHeights: ["20px"],
        radii: ["12px"],
        shadows: [],
        keyframes: ["fadeIn"],
        blueprint: [{ tag: "main", rect: { x: 0, y: 0, w: 1440, h: 900 }, layout: { display: "flex" } }],
        inlineSvgs: [{ html: dirtySvg, width: 24, height: 24 }],
        imageUrls: [],
      },
    });

    expect(fs.existsSync(bundle.tokensPath)).toBe(true);
    expect(fs.existsSync(bundle.blueprintPath)).toBe(true);
    expect(fs.existsSync(bundle.manifestPath)).toBe(true);
    expect(bundle.screenshotPath && fs.existsSync(bundle.screenshotPath)).toBe(true);
    expect(bundle.assets).toHaveLength(1);
    expect(bundle.assets[0].kind).toBe("svg");

    const listed = listCapturedDesigns(dir);
    expect(listed).toHaveLength(1);
    const reloaded = readCapturedDesignBundle(dir, listed[0].slug);
    expect(reloaded?.assets[0].previewSvg).toContain("<path");
  });

  it("auto-seeds flagship design-clone-architect skill via SkillManager", () => {
    const skillsDir = makeTmpDir();
    const mgr = new SkillManager(skillsDir, new HttpPool(), []);
    mgr.seedBuiltinSkills();
    const skill = mgr.find("design-clone-architect");
    expect(skill).not.toBeNull();
    expect(skill?.enabled).toBe(true);
    expect(skill?.body).toContain("browser_extract_design");
    expect(skill?.body).toContain("design-tokens.json");
  });

  it("builds OpenAI, A1111, ComfyUI image requests and drives async video polling state machine", async () => {
    const oa = buildOpenAiImageRequest(
      { prompt: "obsidian hardware console", aspectRatio: "16:9", model: "gpt-image-1" },
      "https://api.openai.com/v1",
      "sk-test",
    );
    expect(oa.url).toBe("https://api.openai.com/v1/images/generations");
    expect(oa.body.size).toBe("1536x1024");
    expect(oa.headers.Authorization).toBe("Bearer sk-test");

    const a1111 = buildA1111ImageRequest({ prompt: "cybernetic atelier", aspectRatio: "9:16", seed: 42 });
    expect(a1111.url).toBe("http://127.0.0.1:7860/sdapi/v1/txt2img");
    expect(a1111.body.width).toBe(768);
    expect(a1111.body.height).toBe(1344);
    expect(a1111.body.seed).toBe(42);

    const comfy = buildComfyUiPromptWorkflow({ prompt: "dark architecture", aspectRatio: "1:1", seed: 7 });
    expect(comfy.url).toBe("http://127.0.0.1:8188/prompt");
    expect(comfy.clientId).toMatch(/^kx3_/);

    const states: string[] = [];
    const polled = await pollVideoJobStateMachine({
      maxAttempts: 5,
      intervalMs: 1,
      pollFn: async (attempt) => {
        if (attempt < 3) return { status: "rendering", progressPct: attempt * 30 };
        return { status: "done", progressPct: 100, videoUrl: "https://cdn.local/out.mp4" };
      },
      onProgress: (s) => states.push(`${s.status}:${s.progressPct}`),
    });
    expect(polled.status).toBe("done");
    expect(polled.videoUrl).toBe("https://cdn.local/out.mp4");
    expect(states).toEqual(["rendering:30", "rendering:60", "done:100"]);
  });

  it("injects offline Three.js importmap and rewrites CDN imports in Artifact HTML", () => {
    const rawHtml = `<!doctype html><html><head><title>3D</title></head><body><script type="module">import * as THREE from "https://unpkg.com/three@0.170.0/build/three.module.js"; console.log(THREE);</script></body></html>`;
    const injected = injectOfflineThreeImportMap(rawHtml, "/vendor/three.module.js", true);
    expect(injected).toContain('from "three"');
    expect(injected).not.toContain("https://unpkg.com/three");
    expect(injected).toContain('<script type="importmap">{"imports":{"three":"/vendor/three.module.js"}}</script>');
    expect(injected).toContain("__kx3Sandbox");
  });
});
