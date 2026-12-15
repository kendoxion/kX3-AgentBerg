import React, { useEffect, useRef, useState } from "react";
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
    audio.volume = 0.24;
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
  const propIdx = Math.max(
    0,
    NEBULA_EFFORT_STOPS.findIndex((s) => s.value === (effort ?? "")),
  );

  // Instant optimistic state + continuous drag fraction for zero-lag 60fps scrubbing
  const [localIdx, setLocalIdx] = useState(propIdx);
  const [dragFraction, setDragFraction] = useState<number | null>(null);

  useEffect(() => {
    if (dragFraction === null) setLocalIdx(propIdx);
  }, [propIdx, dragFraction]);

  const activeIdx = localIdx;
  const activeStop = NEBULA_EFFORT_STOPS[activeIdx] ?? NEBULA_EFFORT_STOPS[1];
  const displayFraction =
    dragFraction !== null ? dragFraction : activeIdx / (NEBULA_EFFORT_STOPS.length - 1);

  const trackRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastEmittedIdxRef = useRef(propIdx);
  lastEmittedIdxRef.current = activeIdx;

  // Drifting starfield canvas inside the iridescent nebula pill track
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = 284;
    const h = 44;
    canvas.width = w;
    canvas.height = h;

    const stars = Array.from({ length: 30 }, (_, i) => ({
      x: (i * 53.7) % w,
      y: 6 + ((i * 19.3) % (h - 12)),
      r: i % 5 === 0 ? 1.85 : i % 2 === 0 ? 1.2 : 0.85,
      phase: i * 0.8,
      speed: 0.02 + (i % 4) * 0.008,
    }));

    let raf = 0;
    let frame = 0;
    const draw = () => {
      frame++;
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        const alpha = 0.45 + 0.55 * Math.sin(frame * s.speed + s.phase);
        const driftX = (s.x + frame * 0.09) % w;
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

  const commitIndex = (idx: number) => {
    const clamped = Math.max(0, Math.min(NEBULA_EFFORT_STOPS.length - 1, idx));
    setLocalIdx(clamped);
    if (clamped !== lastEmittedIdxRef.current) {
      lastEmittedIdxRef.current = clamped;
      playSoftClick(soundEffects);
      onChangeEffort(NEBULA_EFFORT_STOPS[clamped].value);
    }
  };

  const updateFromClientX = (clientX: number, liveDrag: boolean) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const rel = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    if (liveDrag) setDragFraction(rel);
    const idx = Math.round(rel * (NEBULA_EFFORT_STOPS.length - 1));
    commitIndex(idx);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragFraction === null && !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.preventDefault();
    updateFromClientX(e.clientX, true);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    updateFromClientX(e.clientX, false);
    setDragFraction(null);
  };

  const displayModel = modelName.split("/").pop()?.slice(0, 22) || "Astra";

  return (
    <div
      className="kx-iridescent-frame absolute bottom-full left-6 z-40 mb-2.5 w-[324px] select-none rounded-[22px] p-4 shadow-[0_24px_64px_rgba(0,0,0,0.82)] backdrop-blur-xl"
      style={{ background: "rgba(17, 17, 22, 0.96)" }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if (e.key === "ArrowRight") commitIndex(activeIdx + 1);
        if (e.key === "ArrowLeft") commitIndex(activeIdx - 1);
      }}
      tabIndex={0}
    >
      {/* Header Row: Lightning Glyph + Model Name + Highlighted Tier + Chevron */}
      <div className="mb-3.5 flex items-center justify-between px-0.5">
        <Zap size={17} className="fill-[#A78BFA] text-[#A78BFA] drop-shadow-[0_0_8px_rgba(167,139,250,0.65)]" />
        <button
          type="button"
          onClick={() => {
            if (onOpenModelPicker) {
              onClose();
              onOpenModelPicker();
            }
          }}
          className="flex items-center gap-1.5 text-[15px] font-medium tracking-[-0.015em] text-[#F4F4F6] transition hover:opacity-90"
        >
          <span className="max-w-[140px] truncate">{displayModel}</span>
          <span className="kx-iridescent-text font-semibold">{activeStop.tierWord}</span>
          <ChevronRight size={15} className="text-white/55" />
        </button>
        <div className="w-4" />
      </div>

      {/* Interactive Pointer-Captured Cosmic Nebula Pill Track */}
      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => setDragFraction(null)}
        className="relative h-11 w-full touch-none cursor-grab overflow-hidden rounded-full border border-white/[0.14] bg-[#181722] active:cursor-grabbing"
        role="slider"
        aria-label="Reasoning effort"
        aria-valuemin={0}
        aria-valuemax={NEBULA_EFFORT_STOPS.length - 1}
        aria-valuenow={activeIdx}
      >
        {/* Active Filled Iridescent Cosmic Gradient Track */}
        <div
          className={`absolute inset-y-0 left-0 rounded-full ${dragFraction === null ? "transition-[width] duration-150 ease-out" : ""}`}
          style={{
            width: `calc(${Math.max(15, displayFraction * 100)}%)`,
            background:
              "linear-gradient(90deg, #FF3B6B 0%, #8E6BFF 36%, #6EA8FF 72%, #B28DFF 100%)",
            boxShadow: "0 0 26px rgba(142, 107, 255, 0.55)",
          }}
        />
        {/* Animated Starfield Overlay */}
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-95"
        />
        {/* Tactile Pure-White Circular Thumb */}
        <div
          className={`pointer-events-none absolute top-1/2 h-10 w-10 -translate-y-1/2 rounded-full bg-white shadow-[0_2px_18px_rgba(255,255,255,0.68)] ${dragFraction === null ? "transition-[left] duration-150 ease-out" : ""}`}
          style={{
            left: `calc(${displayFraction * 100}% - ${displayFraction * 40}px)`,
          }}
        />
      </div>

      {/* Stop Ticks + Concise Caption */}
      <div className="mt-2.5 flex items-center justify-between px-1 text-[10px] font-medium">
        {NEBULA_EFFORT_STOPS.map((stop, idx) => (
          <button
            key={stop.shortLabel}
            type="button"
            onClick={() => {
              setDragFraction(null);
              commitIndex(idx);
            }}
            className={`rounded px-1 py-0.5 transition ${
              idx === activeIdx
                ? "bg-white/[0.08] text-[#E0C3FC]"
                : "text-white/40 hover:text-white/85"
            }`}
          >
            {stop.shortLabel}
          </button>
        ))}
      </div>
      <div className="mt-1.5 text-center text-[11px] text-[#9A9AA8]">
        {locale === "en" ? activeStop.descEn : activeStop.descRu}
      </div>
    </div>
  );
};
