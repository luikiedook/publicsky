import { useId } from 'react';

interface MoonPhaseGraphicProps {
  /** Normalized lunar phase in [0, 1): 0 = New, 0.25 = First Quarter, 0.5 = Full, 0.75 = Last Quarter. */
  phase: number;
  /** Render diameter in pixels. */
  size?: number;
  /** Flip orientation 180° for Southern Hemisphere observers (e.g. American Samoa). */
  southernHemisphere?: boolean;
  /** Show soft atmospheric lunar halo (recommended for showcase cards, off for tiny inline icons). */
  showGlow?: boolean;
  className?: string;
  title?: string;
}

/**
 * Exact 3D spherical projection path of the sunlit lunar hemisphere in SVG coordinates.
 * Northern Hemisphere standard orientation: right limb illuminated while waxing (0..0.5),
 * left limb illuminated while waning (0.5..1).
 */
export function buildMoonLitPath(cx: number, cy: number, r: number, rawPhase: number): string {
  const p = ((rawPhase % 1) + 1) % 1;
  // Practically New Moon -> no sunlit sliver
  if (p < 0.008 || p > 0.992) return '';
  // Practically Full Moon -> full circle
  if (Math.abs(p - 0.5) < 0.008) {
    return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx} ${cy + r} A ${r} ${r} 0 1 1 ${cx} ${cy - r} Z`;
  }

  const theta = p * Math.PI * 2;
  const cosT = Math.cos(theta);
  const rx = Math.max(0.01, Math.abs(cosT) * r);

  if (p < 0.5) {
    // Waxing: right outer limb is sunlit
    const termSweep = cosT >= 0 ? 0 : 1;
    return `M ${cx} ${cy - r} A ${r} ${r} 0 0 1 ${cx} ${cy + r} A ${rx.toFixed(2)} ${r} 0 0 ${termSweep} ${cx} ${cy - r} Z`;
  }

  // Waning: left outer limb is sunlit
  const termSweep = cosT < 0 ? 0 : 1;
  return `M ${cx} ${cy - r} A ${r} ${r} 0 0 0 ${cx} ${cy + r} A ${rx.toFixed(2)} ${r} 0 0 ${termSweep} ${cx} ${cy - r} Z`;
}

/**
 * Hybrid NASA LRO / GSFC photographic Moon renderer:
 * Combines a public-domain NASA Full Moon photograph (/moon-nasa.webp) with an exact
 * Jean Meeus 3D spherical terminator mask, subtle earthshine on the dark hemisphere,
 * spherical limb darkening, and optional atmospheric glow.
 */
export function MoonPhaseGraphic({
  phase,
  size = 64,
  southernHemisphere = false,
  showGlow = size >= 44,
  className = '',
  title,
}: MoonPhaseGraphicProps) {
  const uid = useId().replace(/:/g, '');
  const p = ((phase % 1) + 1) % 1;
  const illumination = (1 - Math.cos(p * Math.PI * 2)) / 2;
  const detailed = size >= 34;

  const cx = 50;
  const cy = 50;
  const r = showGlow ? 41 : 46;
  const litPath = buildMoonLitPath(cx, cy, r, p);

  const clipId = `moon-clip-${uid}`;
  const litMaskId = `moon-lit-${uid}`;
  const earthshineGradId = `moon-earthshine-${uid}`;
  const limbShadeId = `moon-limb-${uid}`;
  const glowGradId = `moon-glow-${uid}`;
  const termBlurId = `moon-term-blur-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx={cx} cy={cy} r={r} />
        </clipPath>

        {/* Softened lunar terminator mask so sunlight transitions naturally across the lunar horizon */}
        <filter id={termBlurId} x="-15%" y="-15%" width="130%" height="130%">
          <feGaussianBlur stdDeviation={detailed ? 1.55 : 0.7} />
        </filter>

        <mask id={litMaskId}>
          <rect x="0" y="0" width="100" height="100" fill="black" />
          {litPath && (
            <path
              d={litPath}
              fill="white"
              filter={`url(#${termBlurId})`}
            />
          )}
        </mask>

        {/* Realistic cool slate-blue earthshine base on the dark hemisphere */}
        <radialGradient id={earthshineGradId} cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="#22314d" />
          <stop offset="70%" stopColor="#141e33" />
          <stop offset="100%" stopColor="#0c1322" />
        </radialGradient>

        {/* 3D spherical limb-darkening rim */}
        <radialGradient id={limbShadeId} cx="50%" cy="50%" r="50%">
          <stop offset="70%" stopColor="rgba(15, 23, 42, 0)" />
          <stop offset="93%" stopColor="rgba(15, 23, 42, 0.22)" />
          <stop offset="100%" stopColor="rgba(2, 6, 23, 0.45)" />
        </radialGradient>

        {/* Soft silver-blue atmospheric glow scaled by lunar illumination */}
        <radialGradient id={glowGradId} cx="50%" cy="50%" r="50%">
          <stop
            offset="55%"
            stopColor={`rgba(226, 232, 240, ${(0.08 + illumination * 0.24).toFixed(3)})`}
          />
          <stop
            offset="78%"
            stopColor={`rgba(148, 163, 184, ${(0.03 + illumination * 0.09).toFixed(3)})`}
          />
          <stop offset="100%" stopColor="rgba(148, 163, 184, 0)" />
        </radialGradient>
      </defs>

      {/* Atmospheric lunar halo */}
      {showGlow && illumination > 0.06 && (
        <circle cx={cx} cy={cy} r={49.5} fill={`url(#${glowGradId})`} />
      )}

      {/* Rotate 180° in Southern Hemisphere: mirrors both terminator side & lunar nearside orientation */}
      <g transform={southernHemisphere ? `rotate(180 ${cx} ${cy})` : undefined}>
        <g clipPath={`url(#${clipId})`}>
          {/* Unlit earthshine hemisphere + faint NASA nearside terrain */}
          <circle cx={cx} cy={cy} r={r} fill={`url(#${earthshineGradId})`} />
          <image
            href="/moon-nasa.webp"
            x={cx - r}
            y={cy - r}
            width={r * 2}
            height={r * 2}
            preserveAspectRatio="xMidYMid slice"
            opacity={detailed ? 0.16 : 0.12}
          />

          {/* Sunlit NASA Full Moon masked by exact spherical terminator */}
          {litPath && (
            <g mask={`url(#${litMaskId})`}>
              <image
                href="/moon-nasa.webp"
                x={cx - r}
                y={cy - r}
                width={r * 2}
                height={r * 2}
                preserveAspectRatio="xMidYMid slice"
              />
            </g>
          )}

          {/* 3D spherical limb darkening across whole disc */}
          <circle cx={cx} cy={cy} r={r} fill={`url(#${limbShadeId})`} />
        </g>

        {/* Subtle crisp lunar rim so New Moon & slim crescents stay legible on both light and dark cards */}
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={
            illumination < 0.08
              ? 'rgba(148, 163, 184, 0.35)'
              : 'rgba(226, 232, 240, 0.18)'
          }
          strokeWidth={detailed ? 0.9 : 1.5}
        />
      </g>
    </svg>
  );
}
