import { useId, useRef, useState } from 'react';
import { CheckCircle2, ChevronRight, CloudRain, Radio, Radar } from 'lucide-react';
import type {
  NextHourForecast,
  NextHourPoint,
  PrecipIntensity,
  PrecipType,
  UnitSystem,
} from '../../../shared/types';
import { formatPrecipRate } from '../../lib/format';

interface NextHourPrecipProps {
  nextHour: NextHourForecast;
  units: UnitSystem;
  timezone?: string;
  fetchedAt?: string;
  onOpenRadar?: () => void;
}

export interface SplineCoord {
  x: number;
  y: number;
}

/**
 * Overshoot-safe smooth Catmull-Rom cubic Bezier curve strictly clamped to [minY, maxY]
 * so zero-precipitation stretches stay razor-flat on the baseline while rain ramps smoothly.
 */
export function buildClampedPrecipSpline(
  coords: SplineCoord[],
  minY: number,
  maxY: number,
): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;

  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];

    // Keep completely flat zero stretches flat
    if (Math.abs(p1.y - maxY) < 0.2 && Math.abs(p2.y - maxY) < 0.2) {
      d += ` L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
      continue;
    }

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    const segMin = Math.max(minY, Math.min(p1.y, p2.y) - 3);
    const segMax = Math.min(maxY, Math.max(p1.y, p2.y));
    const safeCp1y = Math.max(segMin, Math.min(segMax, cp1y));
    const safeCp2y = Math.max(segMin, Math.min(segMax, cp2y));

    d += ` C ${cp1x.toFixed(1)} ${safeCp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${safeCp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function formatOffsetClockTime(
  baseIso: string | undefined,
  offsetMinutes: number,
  timezone?: string,
): string {
  if (offsetMinutes === 0) return 'Now';
  const baseMs = baseIso ? Date.parse(baseIso) : Date.now();
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now();
  const target = new Date(safeBase + offsetMinutes * 60_000);
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
    }).format(target);
  } catch {
    return `+${offsetMinutes}m`;
  }
}

export function describePrecipIntensity(
  intensity: PrecipIntensity,
  precipType: PrecipType,
): string {
  const noun = precipType === 'snow' ? 'snow' : precipType === 'mix' ? 'wintry mix' : 'rain';
  switch (intensity) {
    case 'heavy':
      return `Heavy ${noun}`;
    case 'moderate':
      return `Moderate ${noun}`;
    case 'light':
      return `Light ${noun}`;
    case 'drizzle':
      return precipType === 'snow' ? 'Flurries' : 'Drizzle';
    default:
      return 'Dry';
  }
}

export interface PrecipCalloutMarker {
  index: number;
  label: string;
}

/**
 * Pick a single clean Dark Sky-style inflection marker directly on the curve (Starts, Stops, or Peak).
 */
export function findNextHourMarker(points: NextHourPoint[]): PrecipCalloutMarker | null {
  if (points.length === 0) return null;
  const firstWetIdx = points.findIndex((p) => p.intensity !== 'none');
  if (firstWetIdx === -1) return null;

  if (firstWetIdx > 0) {
    return {
      index: firstWetIdx,
      label: `Starts ~${points[firstWetIdx].minutesFromNow}m`,
    };
  }

  const stopIdx = points.findIndex((p, idx) => idx > 0 && p.intensity === 'none');
  if (stopIdx !== -1) {
    return {
      index: stopIdx,
      label: `Stops ~${points[stopIdx].minutesFromNow}m`,
    };
  }

  let peakIdx = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i].precipRateMmHr > points[peakIdx].precipRateMmHr) {
      peakIdx = i;
    }
  }
  return {
    index: peakIdx,
    label:
      points[peakIdx].minutesFromNow === 0
        ? 'Peak now'
        : `Peak ~${points[peakIdx].minutesFromNow}m`,
  };
}

/**
 * Dark Sky-inspired Next-Hour Precipitation component:
 * - Collapses to a sleek, calm single-row strip when skies are dry (zero wasted screen space).
 * - Expands into an interactive, intensity-graded smooth spline graph with touch scrubbing
 *   whenever rain, snow, or wintry mix is active or approaching within the next hour.
 */
export function NextHourPrecip({
  nextHour,
  units,
  timezone,
  fetchedAt,
  onOpenRadar,
}: NextHourPrecipProps) {
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);

  const { headline, hasPrecip, radarGroundTruth, points: rawPoints } = nextHour;
  const nearbyEchoes =
    !hasPrecip &&
    radarGroundTruth.available &&
    radarGroundTruth.nearbyMaxDbz !== null &&
    radarGroundTruth.nearbyMaxDbz >= 22;

  // Compact dry-sky strip (~44px tall) so clear days feel calm and airy
  if (!hasPrecip) {
    return (
      <section
        aria-label="Next-hour precipitation"
        className="ps-card flex items-center justify-between gap-3 px-4 py-2.5"
        style={
          nearbyEchoes
            ? {
                borderColor: 'rgba(56, 189, 248, 0.32)',
                background:
                  'linear-gradient(90deg, rgba(56, 189, 248, 0.08) 0%, var(--bg-surface) 75%)',
              }
            : undefined
        }
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {nearbyEchoes ? (
            <Radar size={15} className="shrink-0 text-sky-400" aria-hidden="true" />
          ) : (
            <CheckCircle2 size={15} className="shrink-0 text-emerald-400" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold leading-snug">
              {nearbyEchoes ? 'Dry here — showers nearby on radar' : 'Dry for the next hour'}
            </p>
            {nearbyEchoes && radarGroundTruth.nearbyMaxDbz !== null && (
              <p className="text-3xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                Radar echoes within ~3 mi ({Math.round(radarGroundTruth.nearbyMaxDbz)} dBZ)
              </p>
            )}
          </div>
        </div>

        {nearbyEchoes && onOpenRadar ? (
          <button
            type="button"
            onClick={onOpenRadar}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-full px-2.5 py-1 text-2xs font-semibold transition-opacity hover:opacity-85"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <span>Radar</span>
            <ChevronRight size={12} aria-hidden="true" />
          </button>
        ) : (
          <span
            className="inline-flex shrink-0 items-center gap-1.5 text-2xs font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            <span>{radarGroundTruth.available ? 'Live radar clear' : 'HRRR clear'}</span>
          </span>
        )}
      </section>
    );
  }

  // Prefer classic 60-min Dark Sky window unless precip only starts at 65–75m
  const firstWetRaw = rawPoints.findIndex((p) => p.intensity !== 'none');
  const points = firstWetRaw > 12 ? rawPoints : rawPoints.slice(0, 13);

  const width = 560;
  const height = 152;
  const padLeft = 42;
  const padRight = 14;
  const padTop = 22;
  const padBottom = 26;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const baselineY = padTop + chartH;

  // Dynamic ceiling with at least 10 mm/hr so light drizzle sits cleanly in the Light band
  const peakPoint = points.reduce(
    (best, cur) => (cur.precipRateMmHr > best.precipRateMmHr ? cur : best),
    points[0],
  );
  const maxRate = Math.max(10.5, peakPoint.precipRateMmHr * 1.2);

  const xFor = (idx: number) => padLeft + (idx / Math.max(1, points.length - 1)) * chartW;
  const yFor = (mmHr: number) => baselineY - Math.min(1, Math.max(0, mmHr / maxRate)) * chartH;

  const coords = points.map((p, idx) => ({
    x: xFor(idx),
    y: yFor(p.precipRateMmHr),
    point: p,
  }));

  const linePath = buildClampedPrecipSpline(coords, padTop, baselineY);
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`
      : '';

  const dominantSnow = points.some((p) => p.precipType === 'snow');
  const dominantMix = points.some((p) => p.precipType === 'mix');

  // Dark Sky intensity-graded palette (deeper cobalt/indigo on heavier peaks, misty sky on drizzle)
  const palette = dominantSnow
    ? {
        heavy: '#06b6d4',
        mid: '#22d3ee',
        light: '#67e8f9',
        stroke: '#67e8f9',
      }
    : dominantMix
      ? {
          heavy: '#7c3aed',
          mid: '#8b5cf6',
          light: '#38bdf8',
          stroke: '#a78bfa',
        }
      : {
          heavy: '#2563eb',
          mid: '#0ea5e9',
          light: '#7dd3fc',
          stroke: '#38bdf8',
        };

  const areaGradId = `nh-area-${uid}`;
  const strokeGradId = `nh-stroke-${uid}`;

  const yLight = yFor(0.5);
  const yMod = yFor(2.5);
  const yHeavy = yFor(7.6);

  const callout = findNextHourMarker(points);
  const activePoint = scrubIdx !== null ? points[scrubIdx] ?? null : null;
  const activeCoord = scrubIdx !== null ? coords[scrubIdx] ?? null : null;

  const updateScrubFromClientX = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || points.length <= 1) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * width;
    const frac = Math.max(0, Math.min(1, (svgX - padLeft) / chartW));
    const idx = Math.round(frac * (points.length - 1));
    setScrubIdx(idx);
  };

  return (
    <section
      aria-label="Next-hour precipitation"
      className="ps-card p-4 sm:p-5"
      style={{
        borderColor: dominantSnow
          ? 'rgba(103, 232, 249, 0.28)'
          : dominantMix
            ? 'rgba(167, 139, 250, 0.28)'
            : 'rgba(56, 189, 248, 0.28)',
      }}
    >
      {/* Top header: Dark Sky plain-English headline OR live scrubbed inspection readout */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <CloudRain
            size={18}
            className="mt-0.5 shrink-0"
            style={{ color: palette.stroke }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold leading-snug">{headline}</h2>
            {activePoint ? (
              <p className="mt-0.5 text-xs font-semibold tabular-nums" style={{ color: palette.stroke }}>
                {formatOffsetClockTime(fetchedAt, activePoint.minutesFromNow, timezone)}
                {activePoint.minutesFromNow > 0 ? ` (+${activePoint.minutesFromNow}m)` : ''} ·{' '}
                {describePrecipIntensity(activePoint.intensity, activePoint.precipType)}
                {activePoint.precipRateMmHr >= 0.08
                  ? ` · ${formatPrecipRate(activePoint.precipRateMmHr, units)}`
                  : ''}
              </p>
            ) : (
              <p className="mt-0.5 text-2xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                Peak {describePrecipIntensity(peakPoint.intensity, peakPoint.precipType).toLowerCase()} (
                {formatPrecipRate(peakPoint.precipRateMmHr, units)}) · Drag curve to inspect
              </p>
            )}
          </div>
        </div>

        <div
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-3xs font-medium tabular-nums"
          style={{
            backgroundColor: 'var(--bg-surface-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <Radio size={11} className="text-sky-400" aria-hidden="true" />
          {radarGroundTruth.available && radarGroundTruth.dbz !== null ? (
            <span>NEXRAD {Math.round(radarGroundTruth.dbz)} dBZ</span>
          ) : (
            <span>Live Radar · HRRR</span>
          )}
        </div>
      </div>

      {/* Interactive Dark Sky smooth precipitation spline */}
      <div className="mt-3 select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full cursor-crosshair overflow-visible"
          style={{ touchAction: 'pan-y' }}
          role="img"
          aria-label={`Next-hour precipitation chart. ${headline}. Peak rate ${formatPrecipRate(peakPoint.precipRateMmHr, units)}.`}
          onPointerDown={(e) => {
            updateScrubFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (e.buttons > 0 || e.pointerType === 'mouse') {
              updateScrubFromClientX(e.clientX);
            }
          }}
          onPointerUp={() => setScrubIdx(null)}
          onPointerLeave={() => setScrubIdx(null)}
          onPointerCancel={() => setScrubIdx(null)}
        >
          <defs>
            {/* Vertical intensity-graded fill: heavier peaks glow deeper cobalt/indigo */}
            <linearGradient id={areaGradId} x1="0" y1={padTop} x2="0" y2={baselineY} gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={palette.heavy} stopOpacity="0.82" />
              <stop offset="48%" stopColor={palette.mid} stopOpacity="0.52" />
              <stop offset="86%" stopColor={palette.light} stopOpacity="0.22" />
              <stop offset="100%" stopColor={palette.light} stopOpacity="0.04" />
            </linearGradient>

            <linearGradient id={strokeGradId} x1="0" y1={padTop} x2="0" y2={baselineY} gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={palette.heavy} />
              <stop offset="50%" stopColor={palette.mid} />
              <stop offset="100%" stopColor={palette.light} />
            </linearGradient>
          </defs>

          {/* Subtle Dark Sky intensity bands (Heavy / Mod / Light) */}
          <rect
            x={padLeft}
            y={padTop}
            width={chartW}
            height={Math.max(0, yHeavy - padTop)}
            fill={palette.heavy}
            opacity="0.07"
            rx="4"
          />
          <rect
            x={padLeft}
            y={yHeavy}
            width={chartW}
            height={Math.max(0, yMod - yHeavy)}
            fill={palette.mid}
            opacity="0.05"
          />
          <rect
            x={padLeft}
            y={yMod}
            width={chartW}
            height={Math.max(0, yLight - yMod)}
            fill={palette.light}
            opacity="0.03"
          />

          {/* Subtle band divider labels */}
          {[
            { label: 'Heavy', y: yHeavy },
            { label: 'Mod', y: yMod },
            { label: 'Light', y: yLight },
          ].map((g) => (
            <g key={g.label}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={g.y}
                y2={g.y}
                stroke="currentColor"
                strokeOpacity="0.10"
                strokeDasharray="3 4"
              />
              <text
                x={padLeft - 6}
                y={g.y + 3}
                textAnchor="end"
                style={{ fontSize: 'calc(10px * var(--font-scale-display))' }}
                fill="var(--text-muted)"
              >
                {g.label}
              </text>
            </g>
          ))}

          {/* Baseline */}
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={baselineY}
            y2={baselineY}
            stroke="currentColor"
            strokeOpacity="0.18"
          />

          {/* Smooth intensity-graded precipitation wave */}
          <path d={areaPath} fill={`url(#${areaGradId})`} />
          <path
            d={linePath}
            fill="none"
            stroke={`url(#${strokeGradId})`}
            strokeWidth="2.8"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Quiet callout marker on the curve when not scrubbing */}
          {!activeCoord && callout && coords[callout.index] && (() => {
            const c = coords[callout.index];
            const anchor =
              c.x < padLeft + 75 ? 'start' : c.x > width - padRight - 75 ? 'end' : 'middle';
            const labelX = anchor === 'start' ? c.x + 4 : anchor === 'end' ? c.x - 4 : c.x;
            return (
              <g>
                <line
                  x1={c.x}
                  x2={c.x}
                  y1={padTop - 2}
                  y2={baselineY}
                  stroke={palette.stroke}
                  strokeOpacity="0.32"
                  strokeDasharray="2 3"
                />
                <circle
                  cx={c.x}
                  cy={c.y}
                  r="4.2"
                  fill={palette.stroke}
                  stroke="#ffffff"
                  strokeWidth="1.6"
                />
                <text
                  x={labelX}
                  y={padTop - 7}
                  textAnchor={anchor}
                  fill={palette.stroke}
                  fontWeight={700}
                  style={{ fontSize: 'calc(10.5px * var(--font-scale-display))' }}
                >
                  {callout.label}
                </text>
              </g>
            );
          })()}

          {/* Live interactive touch/pointer scrubber */}
          {activeCoord && (
            <g>
              <line
                x1={activeCoord.x}
                x2={activeCoord.x}
                y1={padTop}
                y2={baselineY}
                stroke={palette.stroke}
                strokeWidth="1.5"
                strokeOpacity="0.7"
              />
              <circle cx={activeCoord.x} cy={activeCoord.y} r="7" fill={palette.stroke} opacity="0.25" />
              <circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r="4.5"
                fill={palette.stroke}
                stroke="#ffffff"
                strokeWidth="1.8"
              />
            </g>
          )}

          {/* Bottom time axis */}
          {coords.map(({ x, point }, idx) => {
            if (point.minutesFromNow % 15 !== 0) return null;
            return (
              <text
                key={idx}
                x={x}
                y={height - 6}
                textAnchor={idx === 0 ? 'start' : idx === coords.length - 1 ? 'end' : 'middle'}
                style={{ fontSize: 'calc(10.5px * var(--font-scale-display))' }}
                fill="var(--text-secondary)"
                className="tabular-nums"
              >
                {point.minutesFromNow === 0 ? 'Now' : `+${point.minutesFromNow}m`}
              </text>
            );
          })}
        </svg>

        {/* Bottom subtle footer + quick jump to live Doppler radar */}
        <div
          className="mt-1 flex items-center justify-between gap-2 text-3xs"
          style={{ color: 'var(--text-muted)' }}
        >
          <span>
            {radarGroundTruth.available
              ? 'Anchored to live NEXRAD Doppler + 3 km HRRR'
              : '3 km HRRR 15-min precipitation curve'}
          </span>
          {onOpenRadar && (
            <button
              type="button"
              onClick={onOpenRadar}
              className="inline-flex shrink-0 items-center gap-0.5 font-semibold hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              <span>Watch on Radar</span>
              <ChevronRight size={11} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
