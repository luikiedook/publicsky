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
    // Crescent (p < 0.25, cosT > 0): terminator curves right (sweep 0 from bottom->top)
    // Gibbous (p > 0.25, cosT < 0): terminator bulges left (sweep 1 from bottom->top)
    const termSweep = cosT >= 0 ? 0 : 1;
    return `M ${cx} ${cy - r} A ${r} ${r} 0 0 1 ${cx} ${cy + r} A ${rx.toFixed(2)} ${r} 0 0 ${termSweep} ${cx} ${cy - r} Z`;
  }

  // Waning: left outer limb is sunlit
  // Gibbous (p < 0.75, cosT < 0): terminator bulges right (sweep 0 from bottom->top)
  // Crescent (p > 0.75, cosT > 0): terminator curves left (sweep 1 from bottom->top)
  const termSweep = cosT < 0 ? 0 : 1;
  return `M ${cx} ${cy - r} A ${r} ${r} 0 0 0 ${cx} ${cy + r} A ${rx.toFixed(2)} ${r} 0 0 ${termSweep} ${cx} ${cy - r} Z`;
}

/**
 * High-realism SVG Moon renderer featuring accurate lunar maria (Imbrium, Tranquillitatis,
 * Serenitatis, Crisium, Procellarum, Nubium), Tycho & Copernicus ray craters, spherical
 * limb darkening, subtle earthshine on the night hemisphere, and exact elliptical terminator shading.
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
  const regolithGradId = `moon-regolith-${uid}`;
  const earthshineGradId = `moon-earthshine-${uid}`;
  const limbShadeId = `moon-limb-${uid}`;
  const glowGradId = `moon-glow-${uid}`;
  const mareBlurId = `moon-mare-blur-${uid}`;
  const termBlurId = `moon-term-blur-${uid}`;

  // Slightly scale lunar maria relative to disk radius `r` (authored on reference r = 41)
  const s = r / 41;
  const tx = (dx: number) => cx + dx * s;
  const ty = (dy: number) => cy + dy * s;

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

        <filter id={mareBlurId} x="-15%" y="-15%" width="130%" height="130%">
          <feGaussianBlur stdDeviation={detailed ? 1.15 : 0.6} />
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

        {/* Sunlit highland regolith gradient with realistic spherical shading */}
        <radialGradient id={regolithGradId} cx="46%" cy="44%" r="58%">
          <stop offset="0%" stopColor="#fdfcf7" />
          <stop offset="48%" stopColor="#eceae1" />
          <stop offset="80%" stopColor="#d2d3cb" />
          <stop offset="100%" stopColor="#adb0b6" />
        </radialGradient>

        {/* Realistic cool slate-blue earthshine on the dark hemisphere */}
        <radialGradient id={earthshineGradId} cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="#26344f" />
          <stop offset="70%" stopColor="#172238" />
          <stop offset="100%" stopColor="#0f172a" />
        </radialGradient>

        {/* 3D spherical limb-darkening rim */}
        <radialGradient id={limbShadeId} cx="50%" cy="50%" r="50%">
          <stop offset="68%" stopColor="rgba(15, 23, 42, 0)" />
          <stop offset="92%" stopColor="rgba(15, 23, 42, 0.22)" />
          <stop offset="100%" stopColor="rgba(2, 6, 23, 0.42)" />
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
        {/* Unlit earthshine hemisphere + faint dark maria */}
        <g clipPath={`url(#${clipId})`}>
          <circle cx={cx} cy={cy} r={r} fill={`url(#${earthshineGradId})`} />
          {detailed && (
            <g opacity="0.22" filter={`url(#${mareBlurId})`}>
              <ellipse cx={tx(-11)} cy={ty(-11)} rx={12.5 * s} ry={11 * s} fill="#0b1220" />
              <ellipse cx={tx(-19)} cy={ty(4)} rx={11 * s} ry={16 * s} transform={`rotate(-14 ${tx(-19)} ${ty(4)})`} fill="#0b1220" />
              <ellipse cx={tx(7)} cy={ty(-12)} rx={9.5 * s} ry={8.5 * s} fill="#0b1220" />
              <ellipse cx={tx(15)} cy={ty(-1)} rx={10 * s} ry={8 * s} transform={`rotate(15 ${tx(15)} ${ty(-1)})`} fill="#0b1220" />
              <ellipse cx={tx(26)} cy={ty(-7)} rx={4.5 * s} ry={6.2 * s} transform={`rotate(12 ${tx(26)} ${ty(-7)})`} fill="#0b1220" />
            </g>
          )}

          {/* Sunlit hemisphere masked by exact spherical terminator */}
          {litPath && (
            <g mask={`url(#${litMaskId})`}>
              <circle cx={cx} cy={cy} r={r} fill={`url(#${regolithGradId})`} />

              {/* Real nearside Lunar Maria (basalt plains) */}
              <g filter={`url(#${mareBlurId})`}>
                {/* Mare Frigoris (northern band) */}
                <ellipse
                  cx={tx(-2)}
                  cy={ty(-27)}
                  rx={16 * s}
                  ry={3.8 * s}
                  transform={`rotate(-6 ${tx(-2)} ${ty(-27)})`}
                  fill="#9ca2ad"
                  opacity="0.58"
                />
                {/* Mare Imbrium (dominant NW circular basin) */}
                <ellipse
                  cx={tx(-11)}
                  cy={ty(-12)}
                  rx={12.8 * s}
                  ry={11.2 * s}
                  transform={`rotate(-12 ${tx(-11)} ${ty(-12)})`}
                  fill="#8b919d"
                  opacity="0.62"
                />
                {/* Oceanus Procellarum (vast western basalt expanse) */}
                <ellipse
                  cx={tx(-20)}
                  cy={ty(3)}
                  rx={11.2 * s}
                  ry={16.5 * s}
                  transform={`rotate(-14 ${tx(-20)} ${ty(3)})`}
                  fill="#9197a3"
                  opacity="0.56"
                />
                {/* Mare Serenitatis (NE circular sea) */}
                <ellipse
                  cx={tx(7)}
                  cy={ty(-12)}
                  rx={9.2 * s}
                  ry={8.6 * s}
                  fill="#878e9b"
                  opacity="0.64"
                />
                {/* Mare Tranquillitatis (E-central dark sea) */}
                <ellipse
                  cx={tx(15)}
                  cy={ty(-1)}
                  rx={10.2 * s}
                  ry={8.2 * s}
                  transform={`rotate(18 ${tx(15)} ${ty(-1)})`}
                  fill="#7b8290"
                  opacity="0.66"
                />
                {/* Mare Vaporum & Sinus Medii */}
                <ellipse
                  cx={tx(1)}
                  cy={ty(-2)}
                  rx={5.5 * s}
                  ry={4.2 * s}
                  fill="#9aa0ab"
                  opacity="0.45"
                />
                {/* Mare Fecunditatis & Mare Nectaris */}
                <ellipse
                  cx={tx(23)}
                  cy={ty(7)}
                  rx={6.8 * s}
                  ry={8.2 * s}
                  transform={`rotate(10 ${tx(23)} ${ty(7)})`}
                  fill="#888f9b"
                  opacity="0.58"
                />
                <ellipse
                  cx={tx(16)}
                  cy={ty(11)}
                  rx={4.8 * s}
                  ry={4.5 * s}
                  fill="#8f96a2"
                  opacity="0.52"
                />
                {/* Mare Crisium (iconic distinct oval near NE limb) */}
                <ellipse
                  cx={tx(28)}
                  cy={ty(-7)}
                  rx={4.4 * s}
                  ry={6.0 * s}
                  transform={`rotate(10 ${tx(28)} ${ty(-7)})`}
                  fill="#787f8d"
                  opacity="0.72"
                />
                {/* Mare Nubium & Mare Humorum (southern basins) */}
                <ellipse
                  cx={tx(-8)}
                  cy={ty(12)}
                  rx={9.2 * s}
                  ry={6.4 * s}
                  transform={`rotate(8 ${tx(-8)} ${ty(12)})`}
                  fill="#969ca7"
                  opacity="0.54"
                />
                <ellipse
                  cx={tx(-19)}
                  cy={ty(14)}
                  rx={5.2 * s}
                  ry={4.6 * s}
                  fill="#8b919d"
                  opacity="0.56"
                />
              </g>

              {/* Detailed highland craters & ray systems (Tycho, Copernicus, Kepler, Aristarchus) */}
              {detailed && (
                <g>
                  {/* Tycho bright ray crater in southern highlands */}
                  <g opacity="0.55">
                    <line x1={tx(-5)} y1={ty(25)} x2={tx(-22)} y2={ty(16)} stroke="#ffffff" strokeWidth={0.7 * s} strokeLinecap="round" opacity="0.45" />
                    <line x1={tx(-5)} y1={ty(25)} x2={tx(12)} y2={ty(10)} stroke="#ffffff" strokeWidth={0.75 * s} strokeLinecap="round" opacity="0.4" />
                    <line x1={tx(-5)} y1={ty(25)} x2={tx(-14)} y2={ty(34)} stroke="#ffffff" strokeWidth={0.65 * s} strokeLinecap="round" opacity="0.38" />
                    <line x1={tx(-5)} y1={ty(25)} x2={tx(6)} y2={ty(35)} stroke="#ffffff" strokeWidth={0.65 * s} strokeLinecap="round" opacity="0.35" />
                    <circle cx={tx(-5)} cy={ty(25)} r={2.3 * s} fill="#f8fafc" />
                    <circle cx={tx(-5)} cy={ty(25)} r={1.2 * s} fill="#b8bcc4" />
                  </g>

                  {/* Copernicus bright ejecta crater */}
                  <g opacity="0.52">
                    <circle cx={tx(-13)} cy={ty(-3)} r={3.6 * s} fill="#ffffff" opacity="0.32" />
                    <circle cx={tx(-13)} cy={ty(-3)} r={1.8 * s} fill="#f8fafc" />
                    <circle cx={tx(-13)} cy={ty(-3)} r={0.9 * s} fill="#aeb3bc" />
                  </g>

                  {/* Kepler & Aristarchus bright impact points */}
                  <circle cx={tx(-23)} cy={ty(-2)} r={1.25 * s} fill="#f8fafc" opacity="0.48" />
                  <circle cx={tx(-25)} cy={ty(-12)} r={1.35 * s} fill="#ffffff" opacity="0.58" />

                  {/* Subtle southern highland micro-crater relief */}
                  <circle cx={tx(4)} cy={ty(23)} r={2.4 * s} fill="none" stroke="#9ea4b0" strokeWidth={0.65 * s} opacity="0.45" />
                  <circle cx={tx(12)} cy={ty(26)} r={1.9 * s} fill="none" stroke="#9ea4b0" strokeWidth={0.6 * s} opacity="0.42" />
                  <circle cx={tx(-15)} cy={ty(27)} r={2.2 * s} fill="none" stroke="#9ea4b0" strokeWidth={0.65 * s} opacity="0.42" />
                  <circle cx={tx(1)} cy={ty(32)} r={2.8 * s} fill="none" stroke="#949aa6" strokeWidth={0.65 * s} opacity="0.38" />
                  <circle cx={tx(17)} cy={ty(-22)} r={2.1 * s} fill="none" stroke="#9ea4b0" strokeWidth={0.6 * s} opacity="0.38" />
                </g>
              )}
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
              : 'rgba(226, 232, 240, 0.16)'
          }
          strokeWidth={detailed ? 0.9 : 1.5}
        />
      </g>
    </svg>
  );
}
