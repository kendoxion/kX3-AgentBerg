import React, { useId } from "react";
import type { ProgressBarStyle } from "@shared/types/settings";
import { useWorkstationStore } from "@/store/useWorkstationStore";

export interface AetherProgressBarProps {
  /** 0..1 for determinate progress, or null/undefined for indeterminate live motion */
  progress?: number | null;
  /** Override style; defaults to user's `settings.ui.progressBarStyle` */
  styleMode?: ProgressBarStyle;
  height?: number;
  className?: string;
  label?: string;
}

/**
 * Aether-Fused Obsidian Glass Progress Indicator (WAVY / PILL / LINE).
 * Desktop parity port of Android `AetherWavyProgress.kt`.
 */
export const AetherProgressBar: React.FC<AetherProgressBarProps> = ({
  progress = null,
  styleMode,
  height = 10,
  className = "",
  label,
}) => {
  const storeStyle = useWorkstationStore((s) => s.settings?.ui.progressBarStyle ?? "WAVY");
  const motionLevel = useWorkstationStore((s) => s.settings?.ui.motionLevel ?? "full");
  const gradId = useId().replace(/:/g, "");

  const mode = styleMode ?? storeStyle;
  const clamped = progress === null || progress === undefined ? null : Math.max(0, Math.min(1, progress));
  const animate = motionLevel !== "none";

  if (mode === "LINE") {
    return (
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={clamped !== null ? Math.round(clamped * 100) : undefined}
        aria-valuemin={0}
        aria-valuemax={100}
        className={`relative w-full overflow-hidden rounded-full bg-white/10 ${className}`}
        style={{ height: Math.max(3, Math.min(5, height)) }}
      >
        {clamped !== null ? (
          <div
            className="h-full rounded-full transition-[width] duration-200"
            style={{
              width: `${Math.round(clamped * 100)}%`,
              background: "linear-gradient(90deg, var(--kx-primary), var(--kx-secondary))",
            }}
          />
        ) : (
          <div
            className={`h-full w-2/5 rounded-full ${animate ? "kx-aether-pill-sweep" : ""}`}
            style={{
              background: "linear-gradient(90deg, transparent, var(--kx-primary), var(--kx-secondary), transparent)",
            }}
          />
        )}
      </div>
    );
  }

  if (mode === "PILL") {
    return (
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={clamped !== null ? Math.round(clamped * 100) : undefined}
        aria-valuemin={0}
        aria-valuemax={100}
        className={`relative w-full overflow-hidden rounded-full border border-white/10 bg-black/45 p-[2px] ${className}`}
        style={{ height: Math.max(10, height + 2) }}
      >
        {clamped !== null ? (
          <div
            className="h-full rounded-full transition-[width] duration-200"
            style={{
              width: `${Math.max(4, Math.round(clamped * 100))}%`,
              background: "linear-gradient(90deg, var(--kx-primary), var(--kx-secondary), var(--kx-tertiary))",
              boxShadow: "0 0 12px color-mix(in srgb, var(--kx-primary) 55%, transparent)",
            }}
          />
        ) : (
          <div
            className={`h-full w-1/3 rounded-full ${animate ? "kx-aether-pill-sweep" : ""}`}
            style={{
              background: "linear-gradient(90deg, var(--kx-primary), var(--kx-secondary))",
              boxShadow: "0 0 12px color-mix(in srgb, var(--kx-primary) 55%, transparent)",
            }}
          />
        )}
      </div>
    );
  }

  // WAVY (Aether default)
  const h = Math.max(10, height + 2);
  const mid = h / 2;
  const amp = Math.max(2.2, h * 0.28);
  // Build a continuous sinusoidal wave path over 20 periods (width = 960px, period = 48px)
  const segments: string[] = [];
  const period = 48;
  for (let i = 0; i < 20; i++) {
    const x0 = i * period;
    const x1 = x0 + period / 4;
    const x2 = x0 + period / 2;
    const x3 = x0 + (3 * period) / 4;
    const x4 = x0 + period;
    if (i === 0) segments.push(`M ${x0} ${mid}`);
    segments.push(`Q ${x1} ${mid - amp}, ${x2} ${mid} Q ${x3} ${mid + amp}, ${x4} ${mid}`);
  }
  const wavePath = segments.join(" ");
  const fillPct = clamped !== null ? Math.round(clamped * 100) : 100;

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={clamped !== null ? fillPct : undefined}
      aria-valuemin={0}
      aria-valuemax={100}
      className={`relative w-full overflow-hidden rounded-full ${className}`}
      style={{ height: h }}
    >
      {/* Subtle track baseline */}
      <div
        className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 rounded-full opacity-20"
        style={{ background: "var(--kx-text-muted)" }}
      />
      <div
        className="relative h-full overflow-hidden transition-[width] duration-200"
        style={{ width: `${fillPct}%` }}
      >
        <svg
          width="960"
          height={h}
          viewBox={`0 0 960 ${h}`}
          preserveAspectRatio="none"
          className={`block h-full ${animate ? "kx-aether-wave-track" : ""}`}
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--kx-primary)" />
              <stop offset="50%" stopColor="var(--kx-secondary)" />
              <stop offset="100%" stopColor="var(--kx-tertiary)" />
            </linearGradient>
          </defs>
          <path
            d={wavePath}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="2.4"
            strokeLinecap="round"
            style={{ filter: "drop-shadow(0 0 4px color-mix(in srgb, var(--kx-primary) 50%, transparent))" }}
          />
        </svg>
      </div>
    </div>
  );
};
