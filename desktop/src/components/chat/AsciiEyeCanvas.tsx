import React, { useEffect, useRef } from "react";

interface Props {
  reducedMotion?: boolean;
  className?: string;
}

const ASCII_RAMP = " .,:;i1tfLCG08@#";

/**
 * Interactive 60fps Crimson ASCII Eye centerpiece for the main landing stage.
 * Tracks the mouse cursor smoothly across the entire window with organic blinking,
 * radial iris texture, pupil dilation on click/proximity, and ruby-iridescent glow.
 */
export const AsciiEyeCanvas: React.FC<Props> = ({ reducedMotion = false, className = "" }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const cols = 64;
    const rows = 23;
    const cellW = 10.5;
    const cellH = 15;
    const logicalW = Math.ceil(cols * cellW);
    const logicalH = Math.ceil(rows * cellH);

    const setupSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(logicalW * dpr);
      canvas.height = Math.round(logicalH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    setupSize();

    // Normalized gaze target (-1..1) + smoothed current gaze
    let targetX = 0;
    let targetY = 0;
    let gazeX = 0;
    let gazeY = 0;
    let pulseBoost = 0;

    // Blink animation state
    let blinkProgress = 0; // 0 = open, 1 = fully closed
    let blinkDir = 0; // 0 idle, 1 closing, -1 opening
    let nextBlinkAt = performance.now() + 2600 + Math.random() * 2800;

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const normX = (e.clientX - cx) / Math.max(220, window.innerWidth * 0.42);
      const normY = (e.clientY - cy) / Math.max(180, window.innerHeight * 0.42);
      const mag = Math.hypot(normX, normY);
      const clampedMag = Math.min(1, mag);
      if (mag > 0.0001) {
        targetX = (normX / mag) * clampedMag;
        targetY = (normY / mag) * clampedMag;
      } else {
        targetX = 0;
        targetY = 0;
      }
    };

    const onPointerDown = () => {
      pulseBoost = 1;
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });

    let raf = 0;
    let lastTs = performance.now();

    const render = (now: number) => {
      raf = requestAnimationFrame(render);
      if (document.hidden) {
        lastTs = now;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      // Smooth damped eye tracking
      const lerpRate = reducedMotion ? 4.5 : 10.5;
      gazeX += (targetX - gazeX) * Math.min(1, dt * lerpRate);
      gazeY += (targetY - gazeY) * Math.min(1, dt * lerpRate);
      pulseBoost = Math.max(0, pulseBoost - dt * 2.8);

      // Organic blink timer
      if (!reducedMotion) {
        if (blinkDir === 0 && now >= nextBlinkAt) {
          blinkDir = 1;
        }
        if (blinkDir === 1) {
          blinkProgress += dt * 11.5;
          if (blinkProgress >= 1) {
            blinkProgress = 1;
            blinkDir = -1;
          }
        } else if (blinkDir === -1) {
          blinkProgress -= dt * 7.8;
          if (blinkProgress <= 0) {
            blinkProgress = 0;
            blinkDir = 0;
            nextBlinkAt = now + 3200 + Math.random() * 4200;
          }
        }
      }

      ctx.clearRect(0, 0, logicalW, logicalH);

      // Subtle crimson-ruby ambient bloom behind the iris
      const irisScreenX = logicalW * 0.5 + gazeX * 92;
      const irisScreenY = logicalH * 0.5 + gazeY * 38;
      const grad = ctx.createRadialGradient(irisScreenX, irisScreenY, 8, irisScreenX, irisScreenY, 175);
      grad.addColorStop(0, `rgba(255, 24, 58, ${(0.22 + pulseBoost * 0.14).toFixed(3)})`);
      grad.addColorStop(0.45, "rgba(180, 14, 48, 0.09)");
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, logicalW, logicalH);

      ctx.font = '600 13px "JetBrains Mono", Consolas, monospace';
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";

      const t = now * 0.001;
      const openScale = Math.max(0.06, 1 - blinkProgress * 0.94);

      // Iris center in normalized eye coordinates (-1..1)
      const ix = gazeX * 0.42;
      const iy = gazeY * 0.34;
      const irisRadius = 0.44;
      const pupilRadius = 0.175 + 0.022 * Math.sin(t * 2.4) + pulseBoost * 0.045;

      for (let r = 0; r < rows; r++) {
        const ny = ((r + 0.5) / rows) * 2 - 1; // -1..1
        const py = (r + 0.5) * cellH;

        for (let c = 0; c < cols; c++) {
          const nx = ((c + 0.5) / cols) * 2 - 1; // -1..1
          const px = (c + 0.5) * cellW;

          // Almond eye aperture curve: y_max(x) = cos(x * pi/2)^1.35 * openScale
          const absX = Math.abs(nx);
          if (absX >= 0.98) continue;
          const lidHeight = Math.pow(Math.cos(absX * Math.PI * 0.5), 1.28) * 0.86 * openScale;
          const absY = Math.abs(ny);

          // Upper & lower eyelid rim + subtle outer lash aura
          const lidDist = Math.abs(absY - lidHeight);
          if (absY > lidHeight + 0.09) {
            // Very faint outer ASCII scanfield dust
            const scan = Math.sin(nx * 14 + t * 1.1) * Math.cos(ny * 9 - t * 0.7);
            if (scan > 0.92 && absX < 0.88 && absY < 0.92) {
              ctx.fillStyle = "rgba(180, 32, 58, 0.20)";
              ctx.fillText("·", px, py);
            }
            continue;
          }

          if (lidDist < 0.085) {
            // Crisp crimson-silver eyelid contour
            const rimChar = lidDist < 0.032 ? (absX > 0.72 ? "<" : "=") : "-";
            const alpha = Math.max(0.28, 0.92 - absX * 0.45);
            ctx.fillStyle = `rgba(255, 62, 92, ${alpha.toFixed(2)})`;
            ctx.fillText(absX > 0.72 && nx > 0 ? ">" : rimChar, px, py);
            continue;
          }

          // Inside the eye aperture!
          // Aspect-corrected distance to moving iris center
          const dx = (nx - ix) * 1.48;
          const dy = ny - iy;
          const dist = Math.hypot(dx, dy);
          const angle = Math.atan2(dy, dx);

          let ch = " ";
          let color = "";

          if (dist < pupilRadius) {
            // Specular catchlight inside top-left of pupil
            const glintDist = Math.hypot(dx + 0.075, dy + 0.065);
            if (glintDist < 0.065) {
              ch = "@";
              color = "rgba(255, 224, 232, 0.96)";
            } else {
              // Deep obsidian-crimson core pupil with subtle inner ring
              ch = dist < pupilRadius * 0.45 ? "·" : ":";
              color = `rgba(255, 42, 74, ${(0.22 + pulseBoost * 0.35).toFixed(2)})`;
            }
          } else if (dist < irisRadius) {
            // Glowing radial fiber iris (brightest crimson-ruby)
            const normIris = (dist - pupilRadius) / (irisRadius - pupilRadius);
            const fibers = 0.5 + 0.5 * Math.sin(angle * 16 + t * 1.8 + normIris * 4.0);
            const ringGlow = 1 - Math.abs(normIris - 0.38) * 1.4;
            const lum = Math.max(0.25, Math.min(1, 0.45 + fibers * 0.38 + ringGlow * 0.25 + pulseBoost * 0.2));
            const rampIdx = Math.min(ASCII_RAMP.length - 1, Math.max(3, Math.floor(lum * (ASCII_RAMP.length - 1))));
            ch = ASCII_RAMP[rampIdx];
            // Hot neon crimson core fading to deep ruby outer iris ring
            const red = 255;
            const green = Math.round(28 + lum * 55 + pulseBoost * 40);
            const blue = Math.round(52 + (1 - normIris) * 44);
            const alpha = normIris > 0.86 ? 0.96 : 0.72 + lum * 0.28;
            color = `rgba(${red}, ${green}, ${blue}, ${alpha.toFixed(2)})`;
          } else {
            // Sclera: subtle curved crimson-tinted ASCII shading with micro-vein texture
            const edgeShade = Math.max(0, 1 - absX * 0.85) * (1 - absY / Math.max(0.15, lidHeight));
            const wave = Math.sin(nx * 18 - ny * 10 + t * 0.8) * 0.5 + 0.5;
            const lum = edgeShade * 0.38 + wave * 0.14;
            ch = lum > 0.34 ? ":" : lum > 0.2 ? "." : " ";
            if (ch !== " ") {
              color = `rgba(175, 28, 52, ${(0.22 + lum * 0.45).toFixed(2)})`;
            }
          }

          if (ch !== " " && color) {
            ctx.fillStyle = color;
            ctx.fillText(ch, px, py);
          }
        }
      }
    };

    raf = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Interactive Red ASCII Eye"
      className={`block h-auto max-w-full select-none ${className}`}
      style={{ width: 672, height: 345 }}
    />
  );
};
