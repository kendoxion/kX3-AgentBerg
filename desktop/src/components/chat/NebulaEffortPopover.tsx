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
  { value: "none", shortLabel: "Off", tierWord: "Direct", descEn: "Instant", descRu: "Без задержки" },
  { value: "", shortLabel: "Auto", tierWord: "Auto", descEn: "Adaptive", descRu: "Авто" },
  { value: "low", shortLabel: "Low", tierWord: "Swift", descEn: "Fast", descRu: "Быстро" },
  { value: "medium", shortLabel: "Med", tierWord: "Balanced", descEn: "Balanced", descRu: "Баланс" },
  { value: "high", shortLabel: "High", tierWord: "High", descEn: "Deep", descRu: "Глубоко" },
  { value: "xhigh", shortLabel: "XHigh", tierWord: "XHigh", descEn: "Heavy", descRu: "Максимум" },
  { value: "max", shortLabel: "Ultra", tierWord: "Ultra", descEn: "Unleashed", descRu: "Предел" },
];

function playSoftClick(enabled: boolean): void {
  if (!enabled) return;
  try {
    const audio = new Audio("./assets/sounds/tap_soft_a.mp3");
    audio.volume = 0.22;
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
}> = ({ effort, modelName, soundEffects, onChangeEffort, onOpenModelPicker, onClose }) => {
  const propIdx = Math.max(
    0,
    NEBULA_EFFORT_STOPS.findIndex((s) => s.value === (effort ?? "")),
  );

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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = 276;
    const h = 42;
    canvas.width = w;
    canvas.height = h;

    const stars = Array.from({ length: 26 }, (_, i) => ({
      x: (i * 53.7) % w,
      y: 6 + ((i * 19.3) % (h - 12)),
      r: i % 5 === 0 ? 1.7 : i % 2 === 0 ? 1.15 : 0.8,
      phase: i * 0.8,
      speed: 0.02 + (i % 4) * 0.008,
    }));

    let raf = 0;
    let frame = 0;
    const draw = () => {
      frame++;
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        const alpha = 0.42 + 0.55 * Math.sin(frame * s.speed + s.phase);
        const driftX = (s.x + frame * 0.085) % w;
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

  const displayModel = modelName.split("/").pop()?.slice(0, 20) || "Astra";

  return (
    <div
      className="kx-glass-surface w-[296px] select-none rounded-2xl p-3"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if (e.key === "ArrowRight") commitIndex(activeIdx + 1);
        if (e.key === "ArrowLeft") commitIndex(activeIdx - 1);
      }}
      tabIndex={0}
    >
      {/* Compact Header */}
      <div className="mb-3 flex items-center justify-between px-0.5">
        <Zap size={14} className="text-pink-400" />
        <button
          type="button"
          onClick={() => {
            if (onOpenModelPicker) {
              onClose();
              onOpenModelPicker();
            }
          }}
          className="flex items-center gap-1.5 text-[13px] font-medium tracking-[-0.015em] text-[#F4F4F6] transition hover:opacity-85"
        >
          <span className="max-w-[140px] truncate">{displayModel}</span>
          <span className="bg-gradient-to-r from-pink-300 via-fuchsia-200 to-sky-300 bg-clip-text font-semibold text-transparent">
            {activeStop.tierWord}
          </span>
          <ChevronRight size={13} className="text-white/50" />
        </button>
        <div className="w-4" />
      </div>

      {/* Liquid Glass Nebula Effort Slider Track */}
      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => setDragFraction(null)}
        className="relative h-9 w-full touch-none cursor-grab overflow-hidden rounded-full border border-white/[0.2] bg-[#0B0A10] shadow-[inset_0_2px_6px_rgba(0,0,0,0.65),inset_0_-1px_0.8px_rgba(255,255,255,0.14)] active:cursor-grabbing"
        role="slider"
        aria-label="Reasoning effort"
        aria-valuemin={0}
        aria-valuemax={NEBULA_EFFORT_STOPS.length - 1}
        aria-valuenow={activeIdx}
      >
        <div
          className={`absolute inset-y-0 left-0 rounded-full ${dragFraction === null ? "transition-[width] duration-150 ease-out" : ""}`}
          style={{
            width: `calc(${Math.max(15, displayFraction * 100)}%)`,
            background: "linear-gradient(90deg, rgba(236,72,153,0.68) 0%, rgba(168,85,247,0.74) 55%, rgba(94,196,255,0.78) 100%)",
            boxShadow: "inset 0 1px 0.8px rgba(255,255,255,0.48), 0 0 14px rgba(236,72,153,0.3)",
          }}
        />
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-65"
        />
        {/* Sculpted Crystal Liquid Glass Thumb */}
        <div
          className={`pointer-events-none absolute top-1/2 h-8 w-8 -translate-y-1/2 rounded-full border border-white/85 ${dragFraction === null ? "transition-[left] duration-150 ease-out" : ""}`}
          style={{
            left: `calc(${displayFraction * 100}% - ${displayFraction * 32}px)`,
            background: "linear-gradient(145deg, #ffffff 0%, #f3e8ff 58%, #ffffff 100%)",
            boxShadow: "inset 0 1px 1.5px #ffffff, 0 2px 10px rgba(0,0,0,0.52), 0 0 10px rgba(255,196,232,0.35)",
          }}
        />
      </div>

      {/* Crisp Liquid Glass Stop Pills */}
      <div className="mt-2.5 flex items-center justify-between gap-0.5 text-[10px] font-medium">
        {NEBULA_EFFORT_STOPS.map((stop, idx) => (
          <button
            key={stop.shortLabel}
            type="button"
            onClick={() => {
              setDragFraction(null);
              commitIndex(idx);
            }}
            className={`rounded-md px-1.5 py-0.5 transition ${
              idx === activeIdx
                ? "kx-glass-btn-active text-white"
                : "text-white/50 hover:bg-white/[0.08] hover:text-white/95"
            }`}
          >
            {stop.shortLabel}
          </button>
        ))}
      </div>
    </div>
  );
};
