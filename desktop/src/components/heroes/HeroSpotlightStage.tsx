import React, { useEffect, useRef } from "react";
import type { HeroVisualMeta } from "@shared/domain/dotaHeroStats";

interface Props {
  meta: HeroVisualMeta;
  heroScale: number;
  signatureActive: boolean;
  morphAgility?: number;
  customBgPath?: string;
}

export const HeroSpotlightStage: React.FC<Props> = ({
  meta,
  heroScale,
  signatureActive,
  morphAgility = 62,
  customBgPath,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    const particles = Array.from({ length: 34 }, (_, i) => ({
      angle: (i / 34) * Math.PI * 2,
      radius: 75 + (i % 5) * 26,
      speed: 0.004 + (i % 4) * 0.0025,
      size: 1.5 + (i % 3) * 1.1,
    }));

    const ringPalette =
      meta.kind === "MORPHLING"
        ? morphAgility >= 70
          ? ["#00FF87", "#22C55E", "#00E5FF"]
          : morphAgility <= 30
            ? ["#FF2A54", "#EF4444", "#FF7A00"]
            : meta.ringColors
        : meta.ringColors;

    const render = (time: number) => {
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h * 0.54;
      ctx.clearRect(0, 0, w, h);

      // Radial obsidian glow
      const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.min(w, h) * 0.46);
      glow.addColorStop(0, `${ringPalette[0]}${signatureActive ? "44" : "26"}`);
      glow.addColorStop(0.55, `${ringPalette[1] ?? ringPalette[0]}12`);
      glow.addColorStop(1, "rgba(4,5,8,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      // Rotating tactical hex/ring reticle
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((time * (signatureActive ? 0.0008 : 0.0003)) % (Math.PI * 2));
      ctx.strokeStyle = `${ringPalette[0]}${signatureActive ? "75" : "35"}`;
      ctx.lineWidth = signatureActive ? 2 : 1;
      ctx.beginPath();
      const sides = meta.kind === "ANTI_MAGE" || meta.kind === "TINKER" ? 6 : 64;
      const r = Math.min(w, h) * 0.34;
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // Orbiting particles
      for (const p of particles) {
        p.angle += p.speed * (signatureActive ? 2.2 : 1);
        const px = cx + Math.cos(p.angle) * p.radius;
        const py = cy + Math.sin(p.angle) * (p.radius * 0.65);
        ctx.fillStyle = `${ringPalette[0]}99`;
        ctx.beginPath();
        ctx.arc(px, py, p.size, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [meta, signatureActive, morphAgility]);

  return (
    <div className="chamfer-panel relative flex h-full min-h-[380px] items-center justify-center overflow-hidden border border-white/[0.08] bg-[#040508]">
      {customBgPath && (
        <img
          src={`file:///${customBgPath.replace(/\\/g, "/")}`}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-25"
        />
      )}
      <canvas ref={canvasRef} width={560} height={520} className="pointer-events-none absolute inset-0 h-full w-full" />

      {/* Tactical Corner L-Brackets */}
      <span className="pointer-events-none absolute left-3 top-3 h-4 w-4 border-l-2 border-t-2" style={{ borderColor: meta.accentHex }} />
      <span className="pointer-events-none absolute right-3 top-3 h-4 w-4 border-r-2 border-t-2" style={{ borderColor: meta.accentHex }} />
      <span className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 border-b-2 border-l-2" style={{ borderColor: meta.accentHex }} />
      <span className="pointer-events-none absolute bottom-3 right-3 h-4 w-4 border-b-2 border-r-2" style={{ borderColor: meta.accentHex }} />

      {/* High-Res Cutout Showcase */}
      <img
        src={`./assets/heroes/${meta.cutoutFile}`}
        alt={meta.name}
        className="relative z-10 max-h-[82%] max-w-[82%] select-none object-contain transition-transform duration-300"
        style={{
          transform: `scale(${heroScale})`,
          filter: signatureActive
            ? `drop-shadow(0 0 36px ${meta.accentHex}aa)`
            : `drop-shadow(0 18px 30px rgba(0,0,0,0.85))`,
        }}
      />
    </div>
  );
};
