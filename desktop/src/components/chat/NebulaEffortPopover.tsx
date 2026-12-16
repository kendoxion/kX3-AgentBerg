import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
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
  const [clampShiftX, setClampShiftX] = useState(0);

  useEffect(() => {
    if (dragFraction === null) setLocalIdx(propIdx);
  }, [propIdx, dragFraction]);

  const activeIdx = localIdx;
  const activeStop = NEBULA_EFFORT_STOPS[activeIdx] ?? NEBULA_EFFORT_STOPS[1];
  const displayFraction =
    dragFraction !== null ? dragFraction : activeIdx / (NEBULA_EFFORT_STOPS.length - 1);

  const popoverRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastEmittedIdxRef = useRef(propIdx);
  lastEmittedIdxRef.current = activeIdx;

  // Keep popover anchored directly above the Effort button while clamping cleanly inside viewport edges
  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 12;
    if (rect.left < pad) {
      setClampShiftX(Math.round(pad - rect.left));
    } else if (rect.right > window.innerWidth - pad) {
      setClampShiftX(Math.round(window.innerWidth - pad - rect.right));
    }
  }, []);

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
      ref={popoverRef}
      className="kx-glass-surface kx-iridescent-frame absolute bottom-full left-1/2 z-50 mb-2.5 w-[312px] select-none rounded-[22px] p-3.5"
      style={{
        transform: `translateX(calc(-50% + ${clampShiftX}px))`,
      }}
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
        <Zap size={15} className="fill-[#F472B6] text-[#F472B6]" />
        <button
          type="button"
          onClick={() => {
            if (onOpenModelPicker) {
              onClose();
              onOpenModelPicker();
            }
          }}
          className="flex items-center gap-1.5 text-[14px] font-medium tracking-[-0.015em] text-[#F4F4F6] transition hover:opacity-85"
        >
          <span className="max-w-[140px] truncate">{displayModel}</span>
          <span className="kx-iridescent-text font-semibold">{activeStop.tierWord}</span>
          <ChevronRight size={14} className="text-white/55" />
        </button>
        <div className="w-4" />
      </div>

      {/* Liquid Glass Specular Nebula Pill Track */}
      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => setDragFraction(null)}
        className="relative h-10 w-full touch-none cursor-grab overflow-hidden rounded-full border border-white/[0.22] bg-[#161320]/90 shadow-[inset_0_2px_6px_rgba(0,0,0,0.55),inset_0_-1px_1px_rgba(255,255,255,0.16)] active:cursor-grabbing"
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
            background:
              "linear-gradient(90deg, rgba(236,72,153,0.92) 0%, rgba(168,85,247,0.90) 48%, rgba(126,184,255,0.90) 100%)",
            boxShadow:
              "inset 0 1.5px 1px rgba(255,255,255,0.48), 0 0 24px rgba(236, 72, 153, 0.45)",
          }}
        />
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-95"
        />
        {/* Sculpted Crystal Glass Thumb */}
        <div
          className={`pointer-events-none absolute top-1/2 h-9 w-9 -translate-y-1/2 rounded-full border border-white/85 bg-gradient-to-br from-white via-[#F9ECFA] to-[#EAD7F8] shadow-[inset_0_1.5px_2px_rgba(255,255,255,0.95),0_2px_14px_rgba(255,255,255,0.55)] ${dragFraction === null ? "transition-[left] duration-150 ease-out" : ""}`}
          style={{
            left: `calc(${displayFraction * 100}% - ${displayFraction * 36}px)`,
          }}
        />
      </div>

      {/* Crisp Stop Pills */}
      <div className="mt-2.5 flex items-center justify-between gap-0.5 text-[10px] font-medium">
        {NEBULA_EFFORT_STOPS.map((stop, idx) => (
          <button
            key={stop.shortLabel}
            type="button"
            onClick={() => {
              setDragFraction(null);
              commitIndex(idx);
            }}
            className={`rounded-lg px-1.5 py-0.5 transition ${
              idx === activeIdx
                ? "kx-glass-btn-active text-white"
                : "text-white/45 hover:bg-white/[0.07] hover:text-white/90"
            }`}
          >
            {stop.shortLabel}
          </button>
        ))}
      </div>
    </div>
  );
};
