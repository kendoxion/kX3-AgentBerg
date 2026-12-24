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
 * Pixel-exact T3 Code Nightly starfield + plum-violet nebula backdrop
 * rendered in the top-left header of the KX3 Code sidebar.
 */
export function NightlyStageArt({ compact = false }: { compact?: boolean }) {
  const uid = useId().replaceAll(":", "");
  const skyId = `${uid}-stage-night-sky`;
  const glowId = `${uid}-stage-night-glow`;
  const cloudId = `${uid}-stage-night-cloud`;
  const softId = `${uid}-stage-night-soft`;
  const starsId = `${uid}-stage-night-stars`;
  const glowsId = `${uid}-stage-night-glows`;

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
              strokeWidth="0.6"
            >
              {NIGHTLY_SPARKLES.map((sp) => (
                <g key={`${sp.x}-${sp.y}`}>
                  <path d={`M${sp.x - 1.5} ${sp.y}H${sp.x + 1.5}`} />
                  <path d={`M${sp.x} ${sp.y - 1.5}V${sp.y + 1.5}`} />
                </g>
              ))}
            </g>
          </pattern>

          <pattern id={glowsId} width="640" height="96" patternUnits="userSpaceOnUse">
            <rect width="640" height="96" fill={`url(#${glowId})`} />
          </pattern>
        </defs>

        <rect width="100%" height="96" fill={`url(#${skyId})`} />
        <rect width="100%" height="96" fill={`url(#${glowsId})`} />
        <rect width="100%" height="96" fill={`url(#${starsId})`} />

        <g filter={`url(#${softId})`}>
          <path
            d="M-12 88C-12 74 0 63 14 63C18 50 30 41 44 41C58 41 70 49 74 62C79 57 86 54 94 54C110 54 123 66 124 82C132 83 138 88 141 96H-12V88Z"
            fill={`url(#${cloudId})`}
          />
        </g>
        <g filter={`url(#${softId})`}>
          <path
            d="M150 96C151 84 161 75 173 75C176 64 186 57 198 57C210 57 220 64 223 75C231 75 238 80 241 87C250 87 257 91 260 96H150Z"
            fill={`url(#${cloudId})`}
            fillOpacity="0.8"
          />
        </g>
      </svg>
    </div>
  );
}
