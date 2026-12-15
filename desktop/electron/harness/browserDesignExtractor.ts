import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { AgentTool } from "./toolRegistry";
import type { HttpPool } from "../llm/httpPool";
export {
  buildDesignExtractScript,
  buildElementPickerScript,
  injectOfflineThreeImportMap,
} from "../../shared/domain/browserScripts";

export interface DesignTokenSnapshot {
  url: string;
  title: string;
  viewport: { width: number; height: number };
  cssVariables: Record<string, string>;
  colors: {
    surfaces: string[];
    text: string[];
    borders: string[];
    accents: string[];
  };
  typography: {
    fontFamilies: string[];
    fontSizes: string[];
    fontWeights: string[];
    lineHeights: string[];
  };
  radii: string[];
  shadows: string[];
  keyframes: string[];
}

export interface LayoutBlueprintNode {
  tag: string;
  id?: string;
  role?: string;
  classes?: string[];
  text?: string;
  rect: { x: number; y: number; w: number; h: number };
  layout: {
    display: string;
    flexDirection?: string;
    gridTemplateColumns?: string;
    gap?: string;
    padding?: string;
    background?: string;
    color?: string;
    borderRadius?: string;
  };
  children?: LayoutBlueprintNode[];
}

export interface CapturedAssetEntry {
  id: string;
  kind: "svg" | "image";
  fileName: string;
  localPath: string;
  sourceUrl?: string;
  width?: number;
  height?: number;
  sizeBytes: number;
  previewSvg?: string;
}

export interface DesignCaptureBundle {
  slug: string;
  capturedAt: number;
  url: string;
  title: string;
  dir: string;
  screenshotPath: string | null;
  tokensPath: string;
  blueprintPath: string;
  manifestPath: string;
  tokens: DesignTokenSnapshot;
  blueprint: LayoutBlueprintNode[];
  assets: CapturedAssetEntry[];
}

export interface BrowserConsoleEntry {
  id: string;
  timestamp: number;
  level: "error" | "warn" | "info" | "network";
  message: string;
  source?: string;
  line?: number;
  url?: string;
}

export interface RawWebviewDesignPayload {
  url: string;
  title: string;
  viewport: { width: number; height: number };
  cssVariables: Record<string, string>;
  surfaces: string[];
  textColors: string[];
  borderColors: string[];
  accentColors: string[];
  fontFamilies: string[];
  fontSizes: string[];
  fontWeights: string[];
  lineHeights: string[];
  radii: string[];
  shadows: string[];
  keyframes: string[];
  blueprint: LayoutBlueprintNode[];
  inlineSvgs: Array<{ html: string; width: number; height: number }>;
  imageUrls: Array<{ url: string; width: number; height: number }>;
}

export class BrowserBridgeState {
  private consoleEntries: BrowserConsoleEntry[] = [];
  private latestCapture: DesignCaptureBundle | null = null;
  private activeUrl = "";

  setActiveUrl(url: string): void {
    this.activeUrl = url;
  }

  getActiveUrl(): string {
    return this.activeUrl;
  }

  pushConsole(entry: Omit<BrowserConsoleEntry, "id" | "timestamp">): BrowserConsoleEntry {
    const full: BrowserConsoleEntry = {
      id: `bc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      ...entry,
    };
    this.consoleEntries.push(full);
    if (this.consoleEntries.length > 200) {
      this.consoleEntries = this.consoleEntries.slice(-200);
    }
    return full;
  }

  listConsole(errorsOnly = false): BrowserConsoleEntry[] {
    if (!errorsOnly) return [...this.consoleEntries];
    return this.consoleEntries.filter((e) => e.level === "error" || e.level === "warn" || e.level === "network");
  }

  clearConsole(): void {
    this.consoleEntries = [];
  }

  setLatestCapture(bundle: DesignCaptureBundle): void {
    this.latestCapture = bundle;
  }

  getLatestCapture(): DesignCaptureBundle | null {
    return this.latestCapture;
  }
}

export function sanitizeInlineSvg(rawSvg: string): string {
  let clean = rawSvg.trim();
  // Remove script/foreignObject tags and inline event handlers
  clean = clean.replace(/<script[\s\S]*?<\/script>/gi, "");
  clean = clean.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "");
  clean = clean.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  clean = clean.replace(/(href|xlink:href)\s*=\s*["']\s*javascript:[^"']*["']/gi, "");
  if (!/^<svg\b/i.test(clean)) return "";
  if (!/\bxmlns=/.test(clean.slice(0, 220))) {
    clean = clean.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return clean;
}

function dedupeCap(values: string[], cap: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const v = String(raw || "").trim();
    if (!v || v === "none" || v === "normal" || v === "0px" || v === "rgba(0, 0, 0, 0)" || v === "transparent") continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
    if (out.length >= cap) break;
  }
  return out;
}

export function sanitizeDesignTokens(raw: Partial<RawWebviewDesignPayload>): DesignTokenSnapshot {
  const cssVariables: Record<string, string> = {};
  if (raw.cssVariables && typeof raw.cssVariables === "object") {
    let count = 0;
    for (const [k, v] of Object.entries(raw.cssVariables)) {
      if (!k.startsWith("--") || !v) continue;
      cssVariables[k.slice(0, 80)] = String(v).trim().slice(0, 160);
      count++;
      if (count >= 120) break;
    }
  }
  return {
    url: String(raw.url ?? ""),
    title: String(raw.title ?? "Untitled Page").slice(0, 160),
    viewport: {
      width: Number(raw.viewport?.width ?? 1280) || 1280,
      height: Number(raw.viewport?.height ?? 800) || 800,
    },
    cssVariables,
    colors: {
      surfaces: dedupeCap(raw.surfaces ?? [], 20),
      text: dedupeCap(raw.textColors ?? [], 16),
      borders: dedupeCap(raw.borderColors ?? [], 14),
      accents: dedupeCap(raw.accentColors ?? [], 14),
    },
    typography: {
      fontFamilies: dedupeCap(raw.fontFamilies ?? [], 12),
      fontSizes: dedupeCap(raw.fontSizes ?? [], 16),
      fontWeights: dedupeCap(raw.fontWeights ?? [], 10),
      lineHeights: dedupeCap(raw.lineHeights ?? [], 12),
    },
    radii: dedupeCap(raw.radii ?? [], 12),
    shadows: dedupeCap(raw.shadows ?? [], 10),
    keyframes: dedupeCap(raw.keyframes ?? [], 24),
  };
}

function slugifyUrl(url: string, title: string): string {
  let host = "page";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    host = title || "page";
  }
  const clean = `${host}-${title}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  const stamp = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
  return `${clean || "capture"}-${stamp}`;
}

export async function saveDesignCaptureBundle(opts: {
  workspaceDir: string;
  raw: RawWebviewDesignPayload;
  screenshotPng?: Buffer | null;
  http?: HttpPool;
}): Promise<DesignCaptureBundle> {
  const captureRoot = path.join(opts.workspaceDir, ".kx3-design-capture");
  const slug = slugifyUrl(opts.raw.url, opts.raw.title);
  const dir = path.join(captureRoot, slug);
  const assetsDir = path.join(dir, "assets");
  fs.mkdirSync(assetsDir, { recursive: true });

  const tokens = sanitizeDesignTokens(opts.raw);
  const blueprint = Array.isArray(opts.raw.blueprint) ? opts.raw.blueprint.slice(0, 40) : [];

  let screenshotPath: string | null = null;
  if (opts.screenshotPng && opts.screenshotPng.byteLength > 0) {
    screenshotPath = path.join(dir, "screenshot.png");
    fs.writeFileSync(screenshotPath, opts.screenshotPng);
  }

  const assets: CapturedAssetEntry[] = [];

  // 1. Save sanitized inline SVGs
  const inlineSvgs = Array.isArray(opts.raw.inlineSvgs) ? opts.raw.inlineSvgs.slice(0, 24) : [];
  for (let i = 0; i < inlineSvgs.length; i++) {
    const clean = sanitizeInlineSvg(inlineSvgs[i].html);
    if (!clean) continue;
    const hash = crypto.createHash("sha1").update(clean).digest("hex").slice(0, 8);
    const fileName = `icon_${String(i + 1).padStart(2, "0")}_${hash}.svg`;
    const localPath = path.join(assetsDir, fileName);
    fs.writeFileSync(localPath, clean, "utf8");
    assets.push({
      id: `svg_${hash}`,
      kind: "svg",
      fileName,
      localPath,
      width: inlineSvgs[i].width,
      height: inlineSvgs[i].height,
      sizeBytes: Buffer.byteLength(clean, "utf8"),
      previewSvg: clean.length <= 8000 ? clean : undefined,
    });
  }

  // 2. Optionally download external images locally (capped at 10 images / 5 MB total)
  if (opts.http && Array.isArray(opts.raw.imageUrls)) {
    let totalBytes = 0;
    const imgCandidates = opts.raw.imageUrls.slice(0, 10);
    for (let i = 0; i < imgCandidates.length; i++) {
      if (totalBytes >= 5 * 1024 * 1024) break;
      const item = imgCandidates[i];
      if (!/^https?:\/\//i.test(item.url)) continue;
      try {
        const res = await opts.http.fetch(item.url, { method: "GET" }, 8_000);
        if (!res.ok) continue;
        const ct = (res.headers.get("content-type") ?? "").toLowerCase();
        if (!ct.startsWith("image/")) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.byteLength === 0 || buf.byteLength > 2 * 1024 * 1024) continue;
        totalBytes += buf.byteLength;
        const ext = ct.includes("svg")
          ? "svg"
          : ct.includes("webp")
            ? "webp"
            : ct.includes("jpeg") || ct.includes("jpg")
              ? "jpg"
              : ct.includes("gif")
                ? "gif"
                : "png";
        const hash = crypto.createHash("sha1").update(item.url).digest("hex").slice(0, 8);
        const fileName = `img_${String(i + 1).padStart(2, "0")}_${hash}.${ext}`;
        const localPath = path.join(assetsDir, fileName);
        fs.writeFileSync(localPath, buf);
        assets.push({
          id: `img_${hash}`,
          kind: ext === "svg" ? "svg" : "image",
          fileName,
          localPath,
          sourceUrl: item.url,
          width: item.width,
          height: item.height,
          sizeBytes: buf.byteLength,
        });
      } catch {
        // skip unreachable image asset
      }
    }
  }

  const tokensPath = path.join(dir, "design-tokens.json");
  const blueprintPath = path.join(dir, "layout-blueprint.json");
  const manifestPath = path.join(dir, "assets-manifest.json");

  fs.writeFileSync(tokensPath, JSON.stringify(tokens, null, 2), "utf8");
  fs.writeFileSync(blueprintPath, JSON.stringify(blueprint, null, 2), "utf8");
  fs.writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        slug,
        capturedAt: Date.now(),
        url: tokens.url,
        title: tokens.title,
        screenshotPath,
        assets: assets.map(({ previewSvg: _p, ...rest }) => rest),
      },
      null,
      2,
    ),
    "utf8",
  );

  return {
    slug,
    capturedAt: Date.now(),
    url: tokens.url,
    title: tokens.title,
    dir,
    screenshotPath,
    tokensPath,
    blueprintPath,
    manifestPath,
    tokens,
    blueprint,
    assets,
  };
}

export function listCapturedDesigns(workspaceDir: string): Array<{
  slug: string;
  dir: string;
  url: string;
  title: string;
  capturedAt: number;
  screenshotPath: string | null;
  assetCount: number;
}> {
  const root = path.join(workspaceDir, ".kx3-design-capture");
  if (!fs.existsSync(root)) return [];
  const entries: Array<{
    slug: string;
    dir: string;
    url: string;
    title: string;
    capturedAt: number;
    screenshotPath: string | null;
    assetCount: number;
  }> = [];
  for (const name of fs.readdirSync(root)) {
    const dir = path.join(root, name);
    const manifestPath = path.join(dir, "assets-manifest.json");
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
        slug?: string;
        url?: string;
        title?: string;
        capturedAt?: number;
        screenshotPath?: string | null;
        assets?: unknown[];
      };
      entries.push({
        slug: m.slug ?? name,
        dir,
        url: m.url ?? "",
        title: m.title ?? name,
        capturedAt: m.capturedAt ?? 0,
        screenshotPath: m.screenshotPath && fs.existsSync(m.screenshotPath) ? m.screenshotPath : null,
        assetCount: Array.isArray(m.assets) ? m.assets.length : 0,
      });
    } catch {
      // skip corrupt manifest
    }
  }
  return entries.sort((a, b) => b.capturedAt - a.capturedAt);
}

export function readCapturedDesignBundle(workspaceDir: string, slug: string): DesignCaptureBundle | null {
  const safeSlug = path.basename(slug);
  const dir = path.join(workspaceDir, ".kx3-design-capture", safeSlug);
  const tokensPath = path.join(dir, "design-tokens.json");
  const blueprintPath = path.join(dir, "layout-blueprint.json");
  const manifestPath = path.join(dir, "assets-manifest.json");
  if (!fs.existsSync(manifestPath)) return null;
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      slug: string;
      capturedAt: number;
      url: string;
      title: string;
      screenshotPath: string | null;
      assets: CapturedAssetEntry[];
    };
    const tokens = fs.existsSync(tokensPath)
      ? (JSON.parse(fs.readFileSync(tokensPath, "utf8")) as DesignTokenSnapshot)
      : sanitizeDesignTokens({ url: manifest.url, title: manifest.title });
    const blueprint = fs.existsSync(blueprintPath)
      ? (JSON.parse(fs.readFileSync(blueprintPath, "utf8")) as LayoutBlueprintNode[])
      : [];
    const hydratedAssets = (manifest.assets ?? []).map((a) => {
      if (a.kind === "svg" && fs.existsSync(a.localPath)) {
        try {
          const svg = fs.readFileSync(a.localPath, "utf8");
          return { ...a, previewSvg: svg.length <= 8000 ? svg : undefined };
        } catch {
          return a;
        }
      }
      return a;
    });
    return {
      slug: manifest.slug,
      capturedAt: manifest.capturedAt,
      url: manifest.url,
      title: manifest.title,
      dir,
      screenshotPath: manifest.screenshotPath && fs.existsSync(manifest.screenshotPath) ? manifest.screenshotPath : null,
      tokensPath,
      blueprintPath,
      manifestPath,
      tokens,
      blueprint,
      assets: hydratedAssets,
    };
  } catch {
    return null;
  }
}

export function createBrowserDesignTools(bridge: BrowserBridgeState): AgentTool[] {
  return [
    {
      spec: {
        name: "browser_console_errors",
        description:
          "Inspect live console errors, warnings, and failed network requests captured from the built-in Dev Browser webview.",
        parameters: {
          type: "object",
          properties: {
            errors_only: { type: "boolean", description: "Return only errors/warnings/network failures (default true)." },
            clear: { type: "boolean", description: "Clear buffer after reading." },
          },
        },
      },
      defaultPermission: "AUTO",
      readOnly: true,
      async execute(args) {
        const errorsOnly = args.errors_only !== false;
        const rows = bridge.listConsole(errorsOnly);
        if (args.clear === true) bridge.clearConsole();
        if (rows.length === 0) {
          return {
            output: `No browser console ${errorsOnly ? "errors/warnings" : "logs"} recorded${bridge.getActiveUrl() ? ` for ${bridge.getActiveUrl()}` : ""}.`,
          };
        }
        const formatted = rows
          .slice(-40)
          .map(
            (r) =>
              `[${r.level.toUpperCase()}] ${r.message}${r.source ? ` (${r.source}${r.line ? `:${r.line}` : ""})` : ""}`,
          )
          .join("\n");
        return { output: `Active URL: ${bridge.getActiveUrl() || "(none)"}\n${formatted}` };
      },
    },
    {
      spec: {
        name: "browser_extract_design",
        description:
          "Read the latest captured Design DNA bundle (design-tokens.json, layout-blueprint.json, assets-manifest.json, screenshot path) produced by the Dev Browser 'Clone Design & Assets' button.",
        parameters: {
          type: "object",
          properties: {
            slug: { type: "string", description: "Optional capture slug under .kx3-design-capture/." },
          },
        },
      },
      defaultPermission: "AUTO",
      readOnly: true,
      async execute(args, ctx) {
        const slug = typeof args.slug === "string" && args.slug.trim() ? args.slug.trim() : null;
        let bundle: DesignCaptureBundle | null = null;
        if (slug) {
          bundle = readCapturedDesignBundle(ctx.workspaceRoot, slug);
        } else {
          bundle = bridge.getLatestCapture();
          if (!bundle) {
            const list = listCapturedDesigns(ctx.workspaceRoot);
            if (list.length > 0) {
              bundle = readCapturedDesignBundle(ctx.workspaceRoot, list[0].slug);
            }
          }
        }
        if (!bundle) {
          return {
            isError: true,
            output:
              "No Design DNA capture found yet. Ask the user to open the target URL in the built-in Live Browser and click 'Clone Design'.",
          };
        }
        return {
          output: JSON.stringify(
            {
              slug: bundle.slug,
              url: bundle.url,
              title: bundle.title,
              dir: bundle.dir,
              screenshotPath: bundle.screenshotPath,
              tokensPath: bundle.tokensPath,
              blueprintPath: bundle.blueprintPath,
              manifestPath: bundle.manifestPath,
              tokens: bundle.tokens,
              blueprintTopLevelCount: bundle.blueprint.length,
              assetsCount: bundle.assets.length,
              assets: bundle.assets.slice(0, 20).map((a) => ({
                fileName: a.fileName,
                kind: a.kind,
                localPath: a.localPath,
                width: a.width,
                height: a.height,
              })),
            },
            null,
            2,
          ),
        };
      },
    },
    {
      spec: {
        name: "list_captured_assets",
        description:
          "List all captured design bundles and local SVG/image assets saved in <workspace>/.kx3-design-capture/.",
        parameters: {
          type: "object",
          properties: {
            slug: { type: "string", description: "Optional capture slug to list individual assets for." },
          },
        },
      },
      defaultPermission: "AUTO",
      readOnly: true,
      async execute(args, ctx) {
        const slug = typeof args.slug === "string" && args.slug.trim() ? args.slug.trim() : null;
        if (slug) {
          const bundle = readCapturedDesignBundle(ctx.workspaceRoot, slug);
          if (!bundle) return { isError: true, output: `Design capture not found: ${slug}` };
          return {
            output: JSON.stringify(
              bundle.assets.map((a) => ({
                fileName: a.fileName,
                kind: a.kind,
                localPath: a.localPath,
                width: a.width,
                height: a.height,
                sizeBytes: a.sizeBytes,
              })),
              null,
              2,
            ),
          };
        }
        const designs = listCapturedDesigns(ctx.workspaceRoot);
        if (designs.length === 0) {
          return { output: "No design captures found in .kx3-design-capture/." };
        }
        return { output: JSON.stringify(designs, null, 2) };
      },
    },
  ];
}
