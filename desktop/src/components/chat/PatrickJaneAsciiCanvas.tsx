import React, { useEffect, useMemo, useRef } from "react";
import type { CustomAsciiArt } from "@shared/types/ascii";
import { PATRICK_ASCII_ROWS, PATRICK_COLOR_ROWS, PATRICK_COLS, PATRICK_ROWS } from "./patrickJaneAsciiData";

interface Props {
  reducedMotion?: boolean;
  customArt?: CustomAsciiArt | null;
  className?: string;
}

interface ParsedCell {
  ch: string;
  r: number;
  g: number;
  b: number;
  baseHex: string;
}

function parseAsciiGrid(asciiRows: readonly string[], colorRows: readonly string[], cols: number, rows: number): ParsedCell[][] {
  const grid: ParsedCell[][] = [];
  for (let y = 0; y < rows; y++) {
    const row = asciiRows[y] ?? "";
    const cRow = colorRows[y] ?? "";
    const cells: ParsedCell[] = [];
    for (let x = 0; x < cols; x++) {
      const ch = row[x] ?? " ";
      const h = cRow.slice(x * 3, x * 3 + 3);
      const r = h.length === 3 ? parseInt(h[0], 16) * 17 : 0;
      const g = h.length === 3 ? parseInt(h[1], 16) * 17 : 0;
      const b = h.length === 3 ? parseInt(h[2], 16) * 17 : 0;
      cells.push({ ch, r, g, b, baseHex: `rgb(${r},${g},${b})` });
    }
    grid.push(cells);
  }
  return grid;
}

const DEFAULT_PATRICK_GRID = parseAsciiGrid(PATRICK_ASCII_ROWS, PATRICK_COLOR_ROWS, PATRICK_COLS, PATRICK_ROWS);
const STEAM_GLYPHS = ["~", "(", ")", "`", "."];

/**
 * High-resolution 60fps truecolor ASCII canvas renderer:
 * Renders Patrick Jane (The Mentalist) by default OR any user-uploaded/pasted custom image
 * converted to compact truecolor ASCII, with cursor-reactive specular lighting.
 */
export const PatrickJaneAsciiCanvas: React.FC<Props> = ({ reducedMotion = false, customArt = null, className }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const activeData = useMemo(() => {
    if (customArt && customArt.asciiRows.length > 0 && customArt.cols > 0 && customArt.rows > 0) {
      return {
        isCustom: true,
        cols: customArt.cols,
        rows: customArt.rows,
        grid: parseAsciiGrid(customArt.asciiRows, customArt.colorRows, customArt.cols, customArt.rows),
      };
    }
    return {
      isCustom: false,
      cols: PATRICK_COLS,
      rows: PATRICK_ROWS,
      grid: DEFAULT_PATRICK_GRID,
    };
  }, [customArt]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { cols, rows, grid, isCustom } = activeData;
    const cellW = 6.4;
    const cellH = 9.4;
    const padX = 12;
    const padY = 8;
    const cssW = Math.ceil(cols * cellW + padX * 2);
    const cssH = Math.ceil(rows * cellH + padY * 2);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let targetX = 0.56;
    let targetY = 0.36;
    let curX = targetX;
    let curY = targetY;
    let clickFlash = 0;

    const onPointerMove = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      targetX = Math.max(-0.2, Math.min(1.2, (ev.clientX - rect.left) / rect.width));
      targetY = Math.max(-0.2, Math.min(1.2, (ev.clientY - rect.top) / rect.height));
    };

    const onPointerDown = () => {
      clickFlash = 1;
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });

    const startTime = performance.now();
    let raf = 0;

    const renderFrame = (now: number) => {
      if (document.hidden) {
        raf = requestAnimationFrame(renderFrame);
        return;
      }

      const t = (now - startTime) * 0.001;
      curX += (targetX - curX) * 0.085;
      curY += (targetY - curY) * 0.085;
      clickFlash *= 0.9;

      ctx.clearRect(0, 0, cssW, cssH);

      const gx = padX + curX * (cols * cellW);
      const gy = padY + curY * (rows * cellH);
      const halo = ctx.createRadialGradient(gx, gy, 10, gx, gy, cssW * 0.42);
      halo.addColorStop(0, "rgba(236, 72, 153, 0.10)");
      halo.addColorStop(0.45, "rgba(168, 85, 247, 0.055)");
      halo.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, cssW, cssH);

      ctx.font = `600 9.6px "JetBrains Mono", Consolas, monospace`;
      ctx.textBaseline = "top";

      const lightCol = curX * cols;
      const lightRow = curY * rows;
      const breath = reducedMotion ? 1 : 0.97 + 0.04 * Math.sin(t * 1.4);

      for (let y = 0; y < rows; y++) {
        const rowCells = grid[y];
        const py = padY + y * cellH;
        for (let x = 0; x < cols; x++) {
          const cell = rowCells[x];
          if (cell.ch === " ") continue;

          const dx = (x - lightCol) / 22;
          const dy = (y - lightRow) / 14;
          const dist2 = dx * dx + dy * dy;

          if (dist2 < 1.35 && !reducedMotion) {
            const spot = (1 - dist2 / 1.35) * (0.42 + clickFlash * 0.35);
            const rr = Math.min(255, Math.round(cell.r * breath + spot * 92));
            const gg = Math.min(255, Math.round(cell.g * breath + spot * 56));
            const bb = Math.min(255, Math.round(cell.b * breath + spot * 88));
            ctx.fillStyle = `rgb(${rr},${gg},${bb})`;
          } else {
            ctx.fillStyle = cell.baseHex;
          }
          ctx.fillText(cell.ch, padX + x * cellW, py);
        }
      }

      // Delicate living ASCII steam wisps above Patrick Jane's teacup (default portrait only)
      if (!isCustom && !reducedMotion) {
        const cupBaseCol = 21;
        const cupTopRow = 28;
        for (let i = 0; i < 6; i++) {
          const phase = (t * 0.55 + i * 0.37) % 1;
          const sy = cupTopRow - phase * 7.5;
          const sx = cupBaseCol + (i - 2.5) * 1.85 + Math.sin(t * 2.1 + i * 1.4 + phase * 4.5) * 1.1;
          const alpha = Math.sin(phase * Math.PI) * 0.38;
          if (alpha > 0.04) {
            ctx.fillStyle = `rgba(232, 224, 245, ${alpha.toFixed(2)})`;
            const glyph = STEAM_GLYPHS[(i + Math.floor(t * 2.2)) % STEAM_GLYPHS.length];
            ctx.fillText(glyph, padX + sx * cellW, padY + sy * cellH);
          }
        }
      }

      if (!reducedMotion) {
        raf = requestAnimationFrame(renderFrame);
      }
    };

    raf = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [reducedMotion, activeData]);

  return (
    <canvas
      ref={canvasRef}
      aria-label={activeData.isCustom ? customArt?.name || "Custom ASCII" : "Patrick Jane ASCII"}
      className={`block max-w-full select-none ${className ?? ""}`}
    />
  );
};
