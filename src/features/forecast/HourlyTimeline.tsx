import { useId, useMemo, useState } from 'react';
import { Sunrise, Sunset } from 'lucide-react';
import { getMoonPhaseForLocalIso } from '../../../shared/moon';
import type { DailyPoint, HourlyPoint, UnitSystem } from '../../../shared/types';
import { compassDirection } from '../../../shared/weatherCodes';
import { WeatherIcon } from '../../components/WeatherIcon';
import {
  formatClockTime,
  formatHourLabel,
  formatPrecipAmount,
  formatTemp,
  formatWind,
  tempToColor,
} from '../../lib/format';

type HourlyMetric = 'temp' | 'precip' | 'wind' | 'uv' | 'dew';

interface HourlyTimelineProps {
  hourly: HourlyPoint[];
  daily?: DailyPoint[];
  units: UnitSystem;
  latitude?: number;
  onSelectHour?: (hours: HourlyPoint[], index: number) => void;
}

const METRICS: Array<{ id: HourlyMetric; label: string }> = [
  { id: 'temp', label: 'Temp' },
  { id: 'precip', label: 'Precip' },
  { id: 'wind', label: 'Wind' },
  { id: 'uv', label: 'UV' },
  { id: 'dew', label: 'Dew Pt' },
];

const COL_WIDTH = 70;
const CURVE_HEIGHT = 76;
const CURVE_PAD_TOP = 14;
const CURVE_PAD_BOTTOM = 12;

export interface CurvePoint {
  x: number;
  y: number;
}

/**
 * Convert an ordered array of 2D points into a smooth, overshoot-clamped Catmull-Rom cubic Bezier SVG path.
 */
export function buildSmoothSplinePath(pts: CurvePoint[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    // Clamp control point Y within local segment envelope so curves never overshoot awkwardly
    const minY = Math.min(p1.y, p2.y) - 4;
    const maxY = Math.max(p1.y, p2.y) + 4;
    const safeCp1y = Math.max(minY, Math.min(maxY, cp1y));
    const safeCp2y = Math.max(minY, Math.min(maxY, cp2y));

    d += ` C ${cp1x.toFixed(1)} ${safeCp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${safeCp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function getMetricColor(metric: HourlyMetric, h: HourlyPoint): string {
  if (metric === 'temp') return tempToColor(h.tempF);
  if (metric === 'precip') return '#38bdf8';
  if (metric === 'wind') return '#2dd4bf';
  if (metric === 'uv') {
    if (h.uvIndex >= 8) return '#f43f5e';
    if (h.uvIndex >= 6) return '#fb923c';
    if (h.uvIndex >= 3) return '#fbbf24';
    return '#22c55e';
  }
  // Dew point comfort color
  if (h.dewPointF >= 70) return '#fb923c';
  if (h.dewPointF >= 62) return '#fbbf24';
  if (h.dewPointF >= 50) return '#34d399';
  return '#38bdf8';
}

export function HourlyTimeline({
  hourly,
  daily = [],
  units,
  latitude,
  onSelectHour,
}: HourlyTimelineProps) {
  const [metric, setMetric] = useState<HourlyMetric>('temp');
  const uid = useId().replace(/:/g, '');
  const slice = hourly.slice(0, 36);

  // Index sunrise & sunset hours by "YYYY-MM-DDTHH" for crisp timeline badges
  const solarEventsByHour = useMemo(() => {
    const map = new Map<string, { kind: 'sunrise' | 'sunset'; timeLabel: string }>();
    for (const d of daily) {
      if (d.sunrise && d.sunrise.length >= 13) {
        map.set(d.sunrise.slice(0, 13), {
          kind: 'sunrise',
          timeLabel: formatClockTime(d.sunrise).replace(' AM', 'a').replace(' PM', 'p'),
        });
      }
      if (d.sunset && d.sunset.length >= 13) {
        map.set(d.sunset.slice(0, 13), {
          kind: 'sunset',
          timeLabel: formatClockTime(d.sunset).replace(' AM', 'a').replace(' PM', 'p'),
        });
      }
    }
    return map;
  }, [daily]);

  if (slice.length === 0) return null;

  const minTemp = Math.min(...slice.map((h) => h.tempF));
  const maxTemp = Math.max(...slice.map((h) => h.tempF));
  const tempSpan = Math.max(4, maxTemp - minTemp);

  const maxWind = Math.max(
    18,
    ...slice.map((h) => Math.max(h.windSpeedMph, h.windGustMph ?? 0)),
  );
  const maxUv = Math.max(8, ...slice.map((h) => h.uvIndex));
  const minDew = Math.min(20, ...slice.map((h) => h.dewPointF));
  const maxDew = Math.max(72, ...slice.map((h) => h.dewPointF));
  const dewSpan = Math.max(10, maxDew - minDew);

  const totalWidth = slice.length * COL_WIDTH;
  const usableH = CURVE_HEIGHT - CURVE_PAD_TOP - CURVE_PAD_BOTTOM;

  const yForFraction = (frac: number) =>
    CURVE_PAD_TOP + (1 - Math.max(0, Math.min(1, frac))) * usableH;

  const points: CurvePoint[] = [];
  const gustPoints: CurvePoint[] = [];
  const colors: string[] = [];
  const rows = slice.map((h, idx) => {
    const cx = idx * COL_WIDTH + COL_WIDTH / 2;
    let frac = 0.5;
    let primaryValue = '';
    let subValue = '';

    if (metric === 'temp') {
      frac = (h.tempF - minTemp) / tempSpan;
      primaryValue = formatTemp(h.tempF, units);
      subValue = h.precipProb >= 15 ? `${h.precipProb}%` : '';
    } else if (metric === 'precip') {
      frac = h.precipProb / 100;
      primaryValue = `${h.precipProb}%`;
      subValue = h.precipIn >= 0.01 ? formatPrecipAmount(h.precipIn, units) : '—';
    } else if (metric === 'wind') {
      frac = h.windSpeedMph / maxWind;
      primaryValue = formatWind(h.windSpeedMph, units).replace(/ (mph|km\/h)/, '');
      subValue = compassDirection(h.windDirDeg) || (units === 'metric' ? 'km/h' : 'mph');
    } else if (metric === 'uv') {
      frac = h.uvIndex / maxUv;
      primaryValue = `${Math.round(h.uvIndex)}`;
      subValue =
        h.uvIndex >= 8 ? 'V.High' : h.uvIndex >= 6 ? 'High' : h.uvIndex >= 3 ? 'Mod' : 'Low';
    } else {
      frac = (h.dewPointF - minDew) / dewSpan;
      primaryValue = formatTemp(h.dewPointF, units);
      subValue = `${h.humidity}%`;
    }

    const pt = { x: cx, y: yForFraction(frac) };
    points.push(pt);
    const gustSpeed = h.windGustMph !== null ? Math.max(h.windSpeedMph, h.windGustMph) : h.windSpeedMph;
    gustPoints.push({ x: cx, y: yForFraction(gustSpeed / maxWind) });
    const color = getMetricColor(metric, h);
    colors.push(color);

    const hourKey = h.time.slice(0, 13);
    const solar = solarEventsByHour.get(hourKey) ?? null;
    const isMidnight = idx > 0 && h.time.slice(11, 13) === '00';
    const dayTag = isMidnight
      ? new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(
          new Date(
            Date.UTC(
              Number(h.time.slice(0, 4)),
              Number(h.time.slice(5, 7)) - 1,
              Number(h.time.slice(8, 10)),
              12,
            ),
          ),
        )
      : null;

    return { h, idx, pt, color, primaryValue, subValue, solar, dayTag };
  });

  const linePath = buildSmoothSplinePath(points);
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${CURVE_HEIGHT} L ${points[0].x.toFixed(1)} ${CURVE_HEIGHT} Z`
      : '';
  const hasAnyGusts =
    metric === 'wind' && slice.some((h) => h.windGustMph !== null && h.windGustMph > h.windSpeedMph + 3);
  const gustPath = hasAnyGusts ? buildSmoothSplinePath(gustPoints) : '';

  const strokeGradId = `hourly-stroke-${uid}`;
  const areaFadeMaskId = `hourly-fade-mask-${uid}`;
  const areaFadeGradId = `hourly-fade-grad-${uid}`;

  return (
    <section aria-label="Hourly forecast" className="ps-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Next 36 Hours</h2>
          {onSelectHour && (
            <p className="text-3xs" style={{ color: 'var(--text-muted)' }}>
              Tap any hour for details &amp; sharing
            </p>
          )}
        </div>
        <div
          role="tablist"
          aria-label="Hourly metric"
          className="inline-flex flex-wrap rounded-2xl p-0.5"
          style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
        >
          {METRICS.map((m) => {
            const active = metric === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMetric(m.id)}
                className="rounded-full px-2.5 py-1 text-xs font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  boxShadow: active ? '0 1px 3px rgba(2, 6, 23, 0.16)' : 'none',
                }}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified scrollable 36-hour canvas: night bands + sunrise/sunset markers + smooth spline + tappable columns */}
      <div className="mt-3.5 overflow-x-auto pb-2" tabIndex={0}>
        <div
          className="relative rounded-2xl overflow-hidden"
          style={{
            width: `${totalWidth}px`,
            backgroundColor: 'var(--bg-surface-subtle)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          {/* Nighttime shading bands & midnight day-boundary dividers */}
          <div className="pointer-events-none absolute inset-0 flex" aria-hidden="true">
            {rows.map(({ h, idx, dayTag }) => (
              <div
                key={h.time}
                style={{
                  width: `${COL_WIDTH}px`,
                  backgroundColor:
                    idx === 0
                      ? 'var(--accent-soft)'
                      : !h.isDay
                        ? 'rgba(99, 102, 241, 0.09)'
                        : 'transparent',
                  borderLeft: dayTag
                    ? '1px dashed rgba(148, 163, 184, 0.35)'
                    : undefined,
                }}
              />
            ))}
          </div>

          {/* Continuous smooth spline SVG anchored cleanly via live font-scale tokens */}
          <svg
            width={totalWidth}
            height={CURVE_HEIGHT}
            viewBox={`0 0 ${totalWidth} ${CURVE_HEIGHT}`}
            className="pointer-events-none absolute left-0"
            style={{ top: 'calc(3.25rem + var(--text-2xs) + var(--text-xs))' }}
            aria-hidden="true"
          >
            <defs>
              {/* Per-hour horizontal gradient matching each hour's temperature/metric color */}
              <linearGradient
                id={strokeGradId}
                x1="0"
                y1="0"
                x2={totalWidth}
                y2="0"
                gradientUnits="userSpaceOnUse"
              >
                {colors.map((c, idx) => (
                  <stop
                    key={idx}
                    offset={`${((idx / Math.max(1, colors.length - 1)) * 100).toFixed(2)}%`}
                    stopColor={c}
                  />
                ))}
              </linearGradient>

              {/* Vertical alpha fade mask for soft translucent fill beneath spline */}
              <linearGradient id={areaFadeGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="white" stopOpacity="0.34" />
                <stop offset="85%" stopColor="white" stopOpacity="0.05" />
                <stop offset="100%" stopColor="white" stopOpacity="0" />
              </linearGradient>
              <mask id={areaFadeMaskId}>
                <rect x="0" y="0" width={totalWidth} height={CURVE_HEIGHT} fill={`url(#${areaFadeGradId})`} />
              </mask>
            </defs>

            {/* Subtle rain chance vertical shimmer bars in Temp view */}
            {metric === 'temp' &&
              rows.map(({ h, pt }) => {
                if (h.precipProb < 15) return null;
                const barH = Math.max(4, (h.precipProb / 100) * 24);
                return (
                  <rect
                    key={h.time}
                    x={pt.x - 10}
                    y={CURVE_HEIGHT - barH}
                    width={20}
                    height={barH}
                    rx={4}
                    fill="#38bdf8"
                    opacity={0.18}
                  />
                );
              })}

            {/* Translucent color-matched area under curve */}
            {areaPath && (
              <path
                d={areaPath}
                fill={`url(#${strokeGradId})`}
                mask={`url(#${areaFadeMaskId})`}
              />
            )}

            {/* Optional dashed Wind Gust envelope */}
            {gustPath && (
              <path
                d={gustPath}
                fill="none"
                stroke="#5eead4"
                strokeOpacity="0.45"
                strokeWidth="1.5"
                strokeDasharray="4 4"
                strokeLinecap="round"
              />
            )}

            {/* Main smooth spline curve */}
            {linePath && (
              <path
                d={linePath}
                fill="none"
                stroke={`url(#${strokeGradId})`}
                strokeWidth="2.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Crisp vertex nodes at each hour */}
            {rows.map(({ h, idx, pt, color }) => (
              <circle
                key={h.time}
                cx={pt.x}
                cy={pt.y}
                r={idx === 0 ? 4.2 : 3}
                fill={color}
                stroke={idx === 0 ? '#ffffff' : 'var(--bg-surface)'}
                strokeWidth={idx === 0 ? 1.8 : 1.3}
              />
            ))}
          </svg>

          {/* Interactive tappable hour columns aligned directly over curve vertices */}
          <div className="relative z-10 flex">
            {rows.map(({ h, idx, primaryValue, subValue, solar, dayTag }) => (
              <button
                key={h.time}
                type="button"
                onClick={() => onSelectHour?.(slice, idx)}
                aria-label={`View ${formatHourLabel(h.time, idx)} forecast details: ${formatTemp(h.tempF, units)}, ${h.condition}`}
                style={{ width: `${COL_WIDTH}px` }}
                className="group flex shrink-0 cursor-pointer flex-col items-center px-1 py-2.5 text-center transition-colors hover:bg-white/5 active:bg-white/10"
              >
                {/* Hour label or midnight day pill */}
                <span
                  className="text-2xs font-semibold tabular-nums leading-none"
                  style={{
                    color:
                      idx === 0
                        ? 'var(--accent)'
                        : dayTag
                          ? 'var(--text-primary)'
                          : 'var(--text-secondary)',
                  }}
                >
                  {dayTag ? dayTag : formatHourLabel(h.time, idx)}
                </span>

                {/* Sunrise / Sunset pill OR clean icon slot */}
                <div className="mt-2 flex h-7 items-center justify-center">
                  <WeatherIcon
                    icon={h.icon}
                    size={21}
                    moonPhase={
                      h.icon === 'clear-night' || h.icon === 'partly-cloudy-night'
                        ? getMoonPhaseForLocalIso(h.time).phase
                        : undefined
                    }
                    latitude={latitude}
                  />
                </div>

                {/* Primary metric readout right above the spline band */}
                <span className="mt-1 text-xs font-semibold tabular-nums leading-none">
                  {primaryValue}
                </span>

                {/* Spacer reserving vertical room for the smooth SVG spline */}
                <div style={{ height: `${CURVE_HEIGHT}px` }} aria-hidden="true" />

                {/* Bottom contextual row: Sunrise/Sunset marker OR precip % / wind dir / UV tier */}
                <div className="mt-0.5 flex min-h-[1.15rem] items-center justify-center">
                  {solar ? (
                    <span
                      className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-3xs font-semibold tabular-nums"
                      style={{
                        backgroundColor:
                          solar.kind === 'sunrise'
                            ? 'rgba(251, 191, 36, 0.16)'
                            : 'rgba(251, 146, 60, 0.16)',
                        color: solar.kind === 'sunrise' ? '#fbbf24' : '#fb923c',
                      }}
                      title={solar.kind === 'sunrise' ? 'Sunrise' : 'Sunset'}
                    >
                      {solar.kind === 'sunrise' ? (
                        <Sunrise size={10} aria-hidden="true" />
                      ) : (
                        <Sunset size={10} aria-hidden="true" />
                      )}
                      <span>{solar.timeLabel}</span>
                    </span>
                  ) : (
                    <span
                      className="text-3xs font-medium tabular-nums"
                      style={{
                        color:
                          metric === 'temp' && subValue
                            ? '#38bdf8'
                            : 'var(--text-muted)',
                      }}
                    >
                      {subValue}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Subtle legend row for gusts or night shading */}
      <div
        className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-3xs"
        style={{ color: 'var(--text-muted)' }}
      >
        <span>Shaded bands indicate nighttime</span>
        {hasAnyGusts ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3.5 border-t border-dashed border-teal-300" aria-hidden="true" />
            Dashed line shows wind gusts
          </span>
        ) : (
          <span>Swipe horizontally across 36 hours</span>
        )}
      </div>
    </section>
  );
}
