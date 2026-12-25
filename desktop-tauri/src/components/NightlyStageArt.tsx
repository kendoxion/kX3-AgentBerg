import { useId } from "react";

interface StarDot {
  cx: number;
  cy: number;
  r: number;
  opacity: number;
}

interface SparkleCross {
  x: number;
  y: number;
}

/* Reverse-engineered pixel-exact starfield & sparkle coordinates from T3 Code Nightly */
const NIGHTLY_STARS: StarDot[] = [
  { cx: 14, cy: 10, r: 0.6, opacity: 0.85 },
  { cx: 38, cy: 22, r: 0.4, opacity: 0.55 },
  { cx: 58, cy: 8, r: 0.5, opacity: 0.7 },
  { cx: 84, cy: 16, r: 0.4, opacity: 0.5 },
  { cx: 104, cy: 7, r: 0.6, opacity: 0.8 },
  { cx: 126, cy: 20, r: 0.4, opacity: 0.55 },
  { cx: 148, cy: 11, r: 0.5, opacity: 0.7 },
  { cx: 170, cy: 24, r: 0.4, opacity: 0.5 },
  { cx: 192, cy: 9, r: 0.6, opacity: 0.8 },
  { cx: 214, cy: 18, r: 0.4, opacity: 0.55 },
  { cx: 236, cy: 8, r: 0.5, opacity: 0.7 },
  { cx: 258, cy: 20, r: 0.45, opacity: 0.6 },
  { cx: 278, cy: 11, r: 0.55, opacity: 0.75 },
  { cx: 26, cy: 34, r: 0.4, opacity: 0.45 },
  { cx: 118, cy: 34, r: 0.4, opacity: 0.45 },
  { cx: 202, cy: 32, r: 0.4, opacity: 0.5 },
  { cx: 268, cy: 34, r: 0.4, opacity: 0.45 },
];

const NIGHTLY_SPARKLES: SparkleCross[] = [
  { x: 70, y: 28 },
  { x: 160, y: 36 },
  { x: 246, y: 26 },
];

/**
 * Sidebar header backdrop supporting:
 * - "morphling" (default in v21): Luminous Dota 2 Morphling hydro-wave banner smoothly dissolved into the dark sidebar
 * - "nightly": Original T3 Code Nightly starfield + nebula SVG
 * - "off": Disabled
 */
export function NightlyStageArt({
  compact = false,
  mode = "morphling",
}: {
  compact?: boolean;
  mode?: "morphling" | "nightly" | "off";
}) {
  const uid = useId().replaceAll(":", "");
  const skyId = `${uid}-stage-night-sky`;
  const glowId = `${uid}-stage-night-glow`;
  const cloudId = `${uid}-stage-night-cloud`;
  const softId = `${uid}-stage-night-soft`;
  const starsId = `${uid}-stage-night-stars`;
  const glowsId = `${uid}-stage-night-glows`;

  if (mode === "off") return null;

  if (mode === "morphling") {
    return (
      <div
        aria-hidden="true"
        data-stage-art="morphling"
        className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[126px] overflow-hidden select-none"
        style={{
          maskImage:
            "linear-gradient(180deg, rgba(0,0,0,0.96) 0%, rgba(0,0,0,0.82) 52%, rgba(0,0,0,0.34) 80%, rgba(0,0,0,0) 100%)",
          WebkitMaskImage:
            "linear-gradient(180deg, rgba(0,0,0,0.96) 0%, rgba(0,0,0,0.82) 52%, rgba(0,0,0,0.34) 80%, rgba(0,0,0,0) 100%)",
        }}
      >
        <img
          src="/assets/morphling-header.png"
          alt=""
          className="h-full w-full scale-[1.06] object-cover object-[58%_26%] opacity-85 saturate-[1.18] contrast-[1.06]"
        />
        {/* Crisp top scrim so KX3 Code title & Search remain 100% legible over bright water foam */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(115deg, rgba(4,12,26,0.78) 0%, rgba(6,24,48,0.36) 48%, rgba(8,47,73,0.22) 100%)",
          }}
        />
        {/* Subtle luminous cyan ocean mist accent along the top rim */}
        <div
          className="absolute inset-x-0 top-0 h-[2px]"
          style={{
            background:
              "linear-gradient(90deg, rgba(34,211,238,0.15) 0%, rgba(56,189,248,0.75) 55%, rgba(14,165,233,0.2) 100%)",
          }}
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[96px] overflow-hidden select-none"
      style={{
        maskImage: "linear-gradient(180deg, rgba(0,0,0,0.96) 0%, rgba(0,0,0,0.72) 55%, rgba(0,0,0,0) 100%)",
        WebkitMaskImage:
          "linear-gradient(180deg, rgba(0,0,0,0.96) 0%, rgba(0,0,0,0.72) 55%, rgba(0,0,0,0) 100%)",
      }}
    >
      <svg
        data-stage-art="nightly"
        className="h-full w-full"
        fill="none"
        preserveAspectRatio="xMinYMin slice"
        viewBox={compact ? "96 0 420 96" : "0 0 288 96"}
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient
            id={skyId}
            x1="24"
            y1="0"
            x2="264"
            y2="96"
            gradientUnits="userSpaceOnUse"
            spreadMethod="reflect"
          >
            <stop style={{ stopColor: "var(--stage-night-bottom)" }} />
            <stop offset="0.5" style={{ stopColor: "var(--stage-night-mid)" }} />
            <stop offset="1" style={{ stopColor: "var(--stage-night-top)" }} />
          </linearGradient>

          <radialGradient
            id={glowId}
            cx="0"
            cy="0"
            r="1"
            gradientTransform="translate(216 18) rotate(137) scale(120 84)"
            gradientUnits="userSpaceOnUse"
          >
            <stop style={{ stopColor: "var(--stage-night-glow-highlight)" }} stopOpacity="0.48" />
            <stop offset="0.5" style={{ stopColor: "var(--stage-night-glow-secondary)" }} stopOpacity="0.22" />
            <stop offset="1" style={{ stopColor: "var(--stage-night-bottom)" }} stopOpacity="0" />
          </radialGradient>

          <linearGradient id={cloudId} x1="0" y1="60" x2="288" y2="96" gradientUnits="userSpaceOnUse">
            <stop style={{ stopColor: "var(--stage-night-highlight)" }} stopOpacity="0.52" />
            <stop offset="0.52" style={{ stopColor: "var(--stage-night-secondary)" }} stopOpacity="0.64" />
            <stop offset="1" style={{ stopColor: "var(--stage-night-tertiary)" }} stopOpacity="0.54" />
          </linearGradient>

          <filter id={softId} x="-24" y="-24" width="336" height="144" filterUnits="userSpaceOnUse">
            <feGaussianBlur stdDeviation="4" />
          </filter>

          <pattern id={starsId} width="288" height="96" patternUnits="userSpaceOnUse">
            <g style={{ fill: "var(--stage-night-line)" }}>
              {NIGHTLY_STARS.map((s) => (
                <circle key={`${s.cx}-${s.cy}`} cx={s.cx} cy={s.cy} r={s.r} fillOpacity={s.opacity} />
              ))}
            </g>
            <g
              style={{ stroke: "var(--stage-night-sparkle)" }}
              strokeLinecap="round"
              strokeOpacity="0.72"
              strokeWidth="0.7"
            >
              {NIGHTLY_SPARKLES.map((sp) => (
                <g key={`${sp.x}-${sp.y}`}>
                  <line x1={sp.x - 2.6} y1={sp.y} x2={sp.x + 2.6} y2={sp.y} />
                  <line x1={sp.x} y1={sp.y - 2.6} x2={sp.x} y2={sp.y + 2.6} />
                </g>
              ))}
            </g>
          </pattern>

          <pattern id={glowsId} width="288" height="96" patternUnits="userSpaceOnUse">
            <rect width="288" height="96" fill={`url(#${glowId})`} />
            <g filter={`url(#${softId})`} fill={`url(#${cloudId})`}>
              <ellipse cx="42" cy="86" rx="56" ry="22" />
              <ellipse cx="146" cy="92" rx="76" ry="24" />
              <ellipse cx="250" cy="84" rx="64" ry="22" />
            </g>
          </pattern>
        </defs>

        <rect width="516" height="96" fill={`url(#${skyId})`} />
        <rect width="516" height="96" fill={`url(#${glowsId})`} />
        <rect width="516" height="96" fill={`url(#${starsId})`} />
      </svg>
    </div>
  );
}
