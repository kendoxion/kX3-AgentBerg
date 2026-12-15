import React, { useEffect, useRef } from "react";
import { ChevronRight, Zap } from "lucide-react";
import type { ReasoningEffort } from "@shared/types/entities";

export interface EffortStop {
  value: ReasoningEffort | "";
  shortLabel: string;
  tierWord: string;
  descEn: string;
  descRu: string;
}

export const NEBULA_EFFORT_STOPS: EffortStop[] = [
  { value: "none", shortLabel: "Off", tierWord: "Direct", descEn: "Instant reply, no thinking overhead", descRu: "Мгновенный ответ без цепочки мыслей" },
  { value: "", shortLabel: "Auto", tierWord: "Auto", descEn: "Model default adaptive effort", descRu: "Адаптивная глубина по умолчанию" },
  { value: "low", shortLabel: "Low", tierWord: "Swift", descEn: "Fast lightweight reasoning", descRu: "Быстрые короткие рассуждения" },
  { value: "medium", shortLabel: "Med", tierWord: "Balanced", descEn: "Balanced coding & analysis", descRu: "Сбалансированная глубина" },
  { value: "high", shortLabel: "High", tierWord: "High", descEn: "Deep multi-file engineering", descRu: "Глубокий анализ и архитектура" },
  { value: "xhigh", shortLabel: "XHigh", tierWord: "XHigh", descEn: "Heavy debugging & RE depth", descRu: "Максимальный бюджет на сложный код" },
  { value: "max", shortLabel: "Ultra", tierWord: "Ultra", descEn: "Unleashed maximum reasoning budget", descRu: "Предельный reasoning + Ultra Codex" },
];

function playSoftClick(enabled: boolean): void {
  if (!enabled) return;
  try {
    const audio = new Audio("./assets/sounds/tap_soft_a.mp3");
    audio.volume = 0.25;
    void audio.play().catch(() => undefined);
  } catch {
    // ignore audio playback restriction
  }
}

export const NebulaEffortPopover: React.FC<{
  effort: ReasoningEffort | null;
  modelName: string;
  locale: string;
  soundEffects: boolean;
  onChangeEffort: (val: string) => void;
  onOpenModelPicker?: () => void;
  onClose: () => void;
}> = ({ effort, modelName, locale, soundEffects, onChangeEffort, onOpenModelPicker, onClose }) => {
  const curVal = effort ?? "";
  const activeIdx = Math.max(
    0,
    NEBULA_EFFORT_STOPS.findIndex((s) => s.value === curVal),
  );
  const activeStop = NEBULA_EFFORT_STOPS[activeIdx] ?? NEBULA_EFFORT_STOPS[1];
  const fraction = activeIdx / (NEBULA_EFFORT_STOPS.length - 1);

  const trackRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  // Subtle GPU-composited drifting starfield inside the cosmic gradient pill (Screenshot 1 craft)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = 280;
    const h = 44;
    canvas.width = w;
    canvas.height = h;

    const stars = Array.from({ length: 28 }, (_, i) => ({
      x: ((i * 53.7) % w),
      y: 6 + ((i * 19.3) % (h - 12)),
      r: i % 5 === 0 ? 1.8 : i % 2 === 0 ? 1.2 : 0.85,
      phase: i * 0.8,
      speed: 0.018 + (i % 4) * 0.007,
    }));

    let raf = 0;
    let frame = 0;
    const draw = () => {
      frame++;
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        const alpha = 0.45 + 0.55 * Math.sin(frame * s.speed + s.phase);
        const driftX = (s.x + frame * 0.08) % w;
        ctx.beginPath();
        ctx.arc(driftX, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const pickFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const rel = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx = Math.round(rel * (NEBULA_EFFORT_STOPS.length - 1));
    const next = NEBULA_EFFORT_STOPS[idx];
    if (next && next.value !== curVal) {
      playSoftClick(soundEffects);
      onChangeEffort(next.value);
    }
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (draggingRef.current) pickFromClientX(e.clientX);
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  });

  const displayModel = modelName.split("/").pop()?.slice(0, 22) || "Astra";

  return (
    <div
      className="absolute bottom-full left-6 z-40 mb-2.5 w-[316px] select-none rounded-[22px] border border-white/[0.11] p-4 shadow-[0_24px_60px_rgba(0,0,0,0.75)] backdrop-blur-md"
      style={{ background: "rgba(22, 22, 26, 0.96)" }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if (e.key === "ArrowRight") {
          const next = NEBULA_EFFORT_STOPS[Math.min(NEBULA_EFFORT_STOPS.length - 1, activeIdx + 1)];
          if (next) {
            playSoftClick(soundEffects);
            onChangeEffort(next.value);
          }
        }
        if (e.key === "ArrowLeft") {
          const prev = NEBULA_EFFORT_STOPS[Math.max(0, activeIdx - 1)];
          if (prev) {
            playSoftClick(soundEffects);
            onChangeEffort(prev.value);
          }
        }
      }}
      tabIndex={0}
    >
      {/* Header Row: Lightning Glyph + Model Name + Highlighted Tier + Chevron */}
      <div className="mb-3.5 flex items-center justify-between px-0.5">
        <Zap size={17} className="fill-[#A78BFA] text-[#A78BFA]" />
        <button
          onClick={() => {
            if (onOpenModelPicker) {
              onClose();
              onOpenModelPicker();
            }
          }}
          className="flex items-center gap-1.5 text-[15px] font-medium tracking-[-0.015em] text-[#F4F4F6] transition hover:opacity-90"
        >
          <span className="max-w-[140px] truncate">{displayModel}</span>
          <span className="font-semibold text-[#A78BFA]">{activeStop.tierWord}</span>
          <ChevronRight size={15} className="text-white/55" />
        </button>
        <div className="w-4" />
      </div>

      {/* Cosmic Nebula Starfield Pill Track */}
      <div
        ref={trackRef}
        onMouseDown={(e) => {
          draggingRef.current = true;
          pickFromClientX(e.clientX);
        }}
        className="relative h-11 w-full cursor-pointer overflow-hidden rounded-full border border-white/[0.12] bg-[#1E1D28]"
        role="slider"
        aria-label="Reasoning effort"
        aria-valuemin={0}
        aria-valuemax={NEBULA_EFFORT_STOPS.length - 1}
        aria-valuenow={activeIdx}
      >
        {/* Active Filled Cosmic Gradient Track */}
        <div
          className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-150 ease-out"
          style={{
            width: `calc(${Math.max(14, fraction * 100)}%)`,
            background: "linear-gradient(90deg, #7BA7FF 0%, #8678FA 48%, #6B44C4 100%)",
            boxShadow: "0 0 24px rgba(134, 120, 250, 0.45)",
          }}
        />
        {/* Animated Starfield Overlay */}
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-90"
        />
        {/* Tactile Pure-White Circular Thumb */}
        <div
          className="pointer-events-none absolute top-1/2 h-10 w-10 -translate-y-1/2 rounded-full bg-white shadow-[0_2px_16px_rgba(255,255,255,0.55)] transition-[left] duration-150 ease-out"
          style={{
            left: `calc(${fraction * 100}% - ${fraction * 40}px)`,
          }}
        />
      </div>

      {/* Stop Ticks + Concise Caption */}
      <div className="mt-2.5 flex items-center justify-between px-1 text-[10px] font-medium">
        {NEBULA_EFFORT_STOPS.map((stop, idx) => (
          <button
            key={stop.shortLabel}
            onClick={() => {
              playSoftClick(soundEffects);
              onChangeEffort(stop.value);
            }}
            className={`transition ${
              idx === activeIdx ? "text-[#C4B5FD]" : "text-white/35 hover:text-white/75"
            }`}
          >
            {stop.shortLabel}
          </button>
        ))}
      </div>
      <div className="mt-1.5 text-center text-[11px] text-[#8E8E9A]">
        {locale === "en" ? activeStop.descEn : activeStop.descRu}
      </div>
    </div>
  );
};
