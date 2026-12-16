import type { CustomAsciiArt, CustomAsciiCharset, CustomAsciiPaletteMode } from "@shared/types/ascii";

const CHARSETS: Record<CustomAsciiCharset, string> = {
  detailed: " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  blocks: " ░▒▓█",
  minimal: " .:-=+*#%@",
  edges: " .,;:clodxkO0KXNWM#",
};

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function toHex4(byte: number): string {
  return Math.max(0, Math.min(15, Math.round(byte / 17))).toString(16);
}

function applyPalette(r: number, g: number, b: number, luma: number, mode: CustomAsciiPaletteMode): [number, number, number] {
  const n = luma / 255;
  switch (mode) {
    case "mono": {
      const v = clampByte(45 + n * 210);
      return [v, v, clampByte(v + 4)];
    }
    case "crimson":
      return [clampByte(75 + n * 180), clampByte(18 + n * 78), clampByte(38 + n * 96)];
    case "mentalist":
      return [clampByte(68 + n * 187), clampByte(48 + n * 142), clampByte(32 + n * 92)];
    case "matrix":
      return [clampByte(12 + n * 58), clampByte(75 + n * 180), clampByte(34 + n * 105)];
    case "truecolor":
    default: {
      // Gently boost vibrance & lift midtones so portraits glow crisply on deep obsidian backgrounds
      const lift = 1.08;
      return [clampByte(r * lift + 6), clampByte(g * lift + 6), clampByte(b * lift + 8)];
    }
  }
}

/**
 * Pure, deterministic RGBA-buffer -> truecolor compact ASCII grid converter (testable in Node/Vitest).
 */
export function pixelsToAsciiGrid(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts: {
    charset?: CustomAsciiCharset;
    paletteMode?: CustomAsciiPaletteMode;
    contrast?: number;
  } = {},
): { asciiRows: string[]; colorRows: string[] } {
  const charset = CHARSETS[opts.charset ?? "detailed"] ?? CHARSETS.detailed;
  const paletteMode = opts.paletteMode ?? "truecolor";
  const contrast = Math.max(0.5, Math.min(2.2, opts.contrast ?? 1.2));

  const lumas = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    const a = rgba[o + 3] / 255;
    const raw = (0.2126 * rgba[o] + 0.7152 * rgba[o + 1] + 0.0722 * rgba[o + 2]) * a;
    lumas[i] = clampByte((raw - 128) * contrast + 128);
  }

  const asciiRows: string[] = [];
  const colorRows: string[] = [];
  const lastIdx = charset.length - 1;

  for (let y = 0; y < height; y++) {
    let rowChars = "";
    let rowColors = "";
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const o = idx * 4;
      const alpha = rgba[o + 3];
      let lum = lumas[idx];

      // Optional subtle Sobel edge boost for sharper faces/silhouettes
      if ((opts.charset === "edges" || opts.charset === "detailed") && x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        const gx = Math.abs(lumas[idx + 1] - lumas[idx - 1]);
        const gy = Math.abs(lumas[idx + width] - lumas[idx - width]);
        const edge = Math.min(90, (gx + gy) * (opts.charset === "edges" ? 0.55 : 0.22));
        lum = clampByte(lum + edge * 0.45);
      }

      if (alpha < 20 || lum < 14) {
        rowChars += " ";
        rowColors += "000";
        continue;
      }

      const charIdx = Math.max(1, Math.min(lastIdx, Math.round((lum / 255) * lastIdx)));
      rowChars += charset[charIdx];

      const [pr, pg, pb] = applyPalette(rgba[o], rgba[o + 1], rgba[o + 2], lum, paletteMode);
      rowColors += `${toHex4(pr)}${toHex4(pg)}${toHex4(pb)}`;
    }
    asciiRows.push(rowChars);
    colorRows.push(rowColors);
  }

  return { asciiRows, colorRows };
}

function sampleImageToGrid(
  img: HTMLImageElement,
  targetCols: number,
  targetRows: number,
  opts: { charset: CustomAsciiCharset; paletteMode: CustomAsciiPaletteMode; contrast: number },
): { asciiRows: string[]; colorRows: string[]; cols: number; rows: number } {
  const charAspect = 0.54; // Monospace cell width/height ratio so images keep true proportions
  const imgAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxAspect = (targetCols * charAspect) / targetRows;

  let drawCols = targetCols;
  let drawRows = targetRows;
  if (imgAspect > boxAspect) {
    drawRows = Math.max(12, Math.min(targetRows, Math.round((targetCols * charAspect) / imgAspect)));
  } else {
    drawCols = Math.max(24, Math.min(targetCols, Math.round((targetRows * imgAspect) / charAspect)));
  }

  const canvas = document.createElement("canvas");
  canvas.width = drawCols;
  canvas.height = drawRows;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas unavailable");
  ctx.clearRect(0, 0, drawCols, drawRows);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, drawCols, drawRows);
  const data = ctx.getImageData(0, 0, drawCols, drawRows).data;
  const grid = pixelsToAsciiGrid(data, drawCols, drawRows, opts);
  return { ...grid, cols: drawCols, rows: drawRows };
}

export async function convertImageDataUrlToCustomAscii(
  dataUrl: string,
  name: string,
  opts: {
    paletteMode?: CustomAsciiPaletteMode;
    charset?: CustomAsciiCharset;
    contrast?: number;
  } = {},
): Promise<CustomAsciiArt> {
  const paletteMode = opts.paletteMode ?? "truecolor";
  const charset = opts.charset ?? "detailed";
  const contrast = opts.contrast ?? 1.2;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Failed to decode image"));
    el.src = dataUrl;
  });

  const desktopGrid = sampleImageToGrid(img, 116, 46, { charset, paletteMode, contrast });
  const cliGrid = sampleImageToGrid(img, 54, 21, { charset, paletteMode, contrast });

  return {
    id: `ascii_${Date.now().toString(36)}`,
    name: name.slice(0, 48) || "Custom ASCII",
    updatedAt: Date.now(),
    cols: desktopGrid.cols,
    rows: desktopGrid.rows,
    asciiRows: desktopGrid.asciiRows,
    colorRows: desktopGrid.colorRows,
    cliCols: cliGrid.cols,
    cliRows: cliGrid.rows,
    cliAsciiRows: cliGrid.asciiRows,
    cliColorRows: cliGrid.colorRows,
    paletteMode,
    charset,
    contrast,
  };
}
