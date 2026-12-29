import { useId } from 'react';
import {
  ChevronRight,
  Droplets,
  Eye,
  Gauge,
  Sun,
  Sunrise,
  Sunset,
  Thermometer,
  Wind,
} from 'lucide-react';
import type { ForecastResponse, UnitSystem } from '../../../shared/types';
import { compassDirection } from '../../../shared/weatherCodes';
import {
  formatClockTime,
  formatHourLabel,
  formatPressure,
  formatTemp,
  formatUvCategory,
  formatVisibility,
  formatWind,
} from '../../lib/format';
import {
  computeDaylightProgress,
  findTodayPeakUv,
  getDewPointComfort,
  getHumidityLabel,
  getPressureInfo,
  getVisibilityInfo,
  getWindDescriptor,
  resolvePressureTrend,
  selectSpotlightMetric,
  type ConditionMetricId,
} from './skyTheme';

interface ConditionsGridProps {
  forecast: ForecastResponse;
  units: UnitSystem;
  tileBackground: string;
  onOpenDetail: (metric: ConditionMetricId) => void;
}

/**
 * Compact Dark Sky / Apple Weather hybrid conditions block:
 * - Live Daylight Sun Arc
 * - 1 clean row of 2 tappable visual micro-gauges (Wind + smart context-aware spotlight metric; never UV at night)
 * - 1 whisper-thin tappable summary strip ("Humidity 50% · 30.33 inHg → · All 6 ›") opening the full Conditions Sheet
 */
export function ConditionsGrid({
  forecast,
  units,
  tileBackground,
  onOpenDetail,
}: ConditionsGridProps) {
  const { current, daily, hourly } = forecast;
  const today = daily[0];

  const daylight = computeDaylightProgress(current.time, today?.sunrise, today?.sunset);
  const spotlight = selectSpotlightMetric(forecast);
  const pressureTrendInfo = resolvePressureTrend(forecast);
  const peakUv = findTodayPeakUv(hourly, today?.date);
  const dewComfort = getDewPointComfort(current.dewPointF);
  const humidityLabel = getHumidityLabel(current.humidity);
  const pressureInfo = getPressureInfo(
    current.pressureMb,
    pressureTrendInfo.trend,
    pressureTrendInfo.deltaMb3h,
  );
  const visibilityInfo = getVisibilityInfo(current.visibilityMi);

  const windDir = compassDirection(current.windDirDeg);
  const showGusts =
    current.windGustMph !== null && current.windGustMph > current.windSpeedMph + 2;
  const windSub = showGusts
    ? `Gusts ${formatWind(current.windGustMph, units)}`
    : getWindDescriptor(current.windSpeedMph);

  const uvVal = current.uvIndex !== null ? Math.round(current.uvIndex) : null;
  const uvFraction = uvVal !== null ? Math.max(0.03, Math.min(0.97, uvVal / 11)) : 0.03;
  const uvSub =
    peakUv && peakUv.peakUv > 0
      ? `Peak ${peakUv.peakUv} at ${formatHourLabel(peakUv.peakHourIso, 1)}`
      : 'Low rest of day';

  const tileStyle: React.CSSProperties = {
    backgroundColor: tileBackground,
    border: '1px solid var(--border-hairline)',
  };

  // Build concise inline summary pills for metrics not currently in the 2 spotlight tiles
  const stripItems: Array<{ id: ConditionMetricId; text: string }> = [];
  if (spotlight !== 'uv' && current.isDay && uvVal !== null && uvVal >= 1) {
    stripItems.push({ id: 'uv', text: `UV ${uvVal}` });
  }
  if (spotlight !== 'humidity') {
    stripItems.push({ id: 'humidity', text: `Humidity ${current.humidity}%` });
  }
  if (spotlight !== 'dewpoint') {
    stripItems.push({ id: 'dewpoint', text: `Dew ${formatTemp(current.dewPointF, units)}` });
  }
  if (spotlight !== 'pressure' && current.pressureMb !== null) {
    stripItems.push({
      id: 'pressure',
      text: `${formatPressure(current.pressureMb, units)}${pressureTrendInfo.arrow ? ` ${pressureTrendInfo.arrow}` : ''}`,
    });
  }
  if (
    spotlight !== 'visibility' &&
    current.visibilityMi !== null &&
    (current.visibilityMi < 9.5 || stripItems.length < 3)
  ) {
    stripItems.push({
      id: 'visibility',
      text: `Vis ${formatVisibility(current.visibilityMi, units)}`,
    });
  }

  const visibleStripItems = stripItems.slice(0, 3);
  const stripTargetMetric: ConditionMetricId = visibleStripItems[0]?.id ?? 'pressure';

  const renderSpotlightTile = () => {
    if (spotlight === 'uv') {
      return (
        <button
          type="button"
          onClick={() => onOpenDetail('uv')}
          aria-label={`UV Index ${uvVal ?? 0}, ${uvVal !== null ? formatUvCategory(uvVal) : ''}. Tap for 24-hour UV curve`}
          className="flex cursor-pointer flex-col justify-between rounded-xl px-3 py-2.5 text-left transition-all hover:brightness-110 active:scale-[0.985]"
          style={tileStyle}
        >
          <div className="flex w-full items-center justify-between gap-1">
            <span
              className="flex items-center gap-1 text-2xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Sun size={13} className="text-amber-400 shrink-0" aria-hidden="true" />
              <span>UV Index</span>
            </span>
            {uvVal !== null && (
              <span className="text-3xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {formatUvCategory(uvVal)}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-sm font-semibold tabular-nums">
            {uvVal !== null ? uvVal : '—'}
          </div>
          <div className="mt-1.5 w-full">
            <div
              className="relative h-1.5 w-full rounded-full"
              style={{
                background:
                  'linear-gradient(90deg, #22c55e 0%, #eab308 28%, #f97316 54%, #f43f5e 78%, #a855f7 100%)',
              }}
              aria-hidden="true"
            >
              {uvVal !== null && (
                <span
                  className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-2 ring-slate-900/70 shadow"
                  style={{ left: `${(uvFraction * 100).toFixed(1)}%` }}
                />
              )}
            </div>
            <p className="mt-1 text-3xs tabular-nums truncate" style={{ color: 'var(--text-muted)' }}>
              {uvSub}
            </p>
          </div>
        </button>
      );
    }

    if (spotlight === 'pressure') {
      return (
        <button
          type="button"
          onClick={() => onOpenDetail('pressure')}
          aria-label={`Barometric pressure ${formatPressure(current.pressureMb, units)}, ${pressureInfo.label}. Tap for 24-hour pressure curve`}
          className="flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition-all hover:brightness-110 active:scale-[0.985]"
          style={tileStyle}
        >
          <div className="min-w-0">
            <span
              className="flex items-center gap-1 text-2xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Gauge size={13} className="text-indigo-400 shrink-0" aria-hidden="true" />
              <span>Pressure</span>
            </span>
            <div className="mt-0.5 text-sm font-semibold tabular-nums truncate">
              {formatPressure(current.pressureMb, units)}
              {pressureTrendInfo.arrow ? ` ${pressureTrendInfo.arrow}` : ''}
            </div>
            <p className="mt-0.5 text-3xs truncate" style={{ color: pressureInfo.color }}>
              {pressureInfo.label}
            </p>
          </div>
          <PressureArcGauge
            fraction={pressureInfo.fraction}
            color={pressureInfo.color}
            available={current.pressureMb !== null}
          />
        </button>
      );
    }

    if (spotlight === 'visibility') {
      return (
        <button
          type="button"
          onClick={() => onOpenDetail('visibility')}
          aria-label={`Visibility ${formatVisibility(current.visibilityMi, units)}, ${visibilityInfo.label}. Tap for 24-hour visibility curve`}
          className="flex cursor-pointer flex-col justify-between rounded-xl px-3 py-2.5 text-left transition-all hover:brightness-110 active:scale-[0.985]"
          style={tileStyle}
        >
          <span
            className="flex items-center gap-1 text-2xs font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Eye size={13} className="text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Visibility</span>
          </span>
          <div className="mt-0.5 text-sm font-semibold tabular-nums">
            {formatVisibility(current.visibilityMi, units)}
          </div>
          <div className="mt-1.5 w-full">
            <div className="grid grid-cols-4 gap-1" aria-hidden="true">
              {[1, 2, 3, 4].map((seg) => (
                <span
                  key={seg}
                  className="h-1.5 rounded-full"
                  style={{
                    backgroundColor:
                      seg <= visibilityInfo.segments
                        ? visibilityInfo.segments >= 3
                          ? '#34d399'
                          : '#f59e0b'
                        : 'rgba(148, 163, 184, 0.22)',
                  }}
                />
              ))}
            </div>
            <p className="mt-1 text-3xs truncate" style={{ color: 'var(--text-muted)' }}>
              {visibilityInfo.label}
            </p>
          </div>
        </button>
      );
    }

    if (spotlight === 'humidity') {
      return (
        <button
          type="button"
          onClick={() => onOpenDetail('humidity')}
          aria-label={`Humidity ${current.humidity}%, ${humidityLabel}. Tap for 24-hour humidity curve`}
          className="flex cursor-pointer flex-col justify-between rounded-xl px-3 py-2.5 text-left transition-all hover:brightness-110 active:scale-[0.985]"
          style={tileStyle}
        >
          <span
            className="flex items-center gap-1 text-2xs font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Droplets size={13} className="text-sky-400 shrink-0" aria-hidden="true" />
            <span>Humidity</span>
          </span>
          <div className="mt-0.5 text-sm font-semibold tabular-nums">{current.humidity}%</div>
          <div className="mt-1.5 w-full">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-current/12" aria-hidden="true">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${Math.max(4, Math.min(100, current.humidity))}%`,
                  background: 'linear-gradient(90deg, #38bdf8, #0ea5e9)',
                }}
              />
            </div>
            <p className="mt-1 text-3xs truncate" style={{ color: 'var(--text-muted)' }}>
              {humidityLabel}
            </p>
          </div>
        </button>
      );
    }

    // Default secondary spotlight: Dew Point Comfort Scale
    return (
      <button
        type="button"
        onClick={() => onOpenDetail('dewpoint')}
        aria-label={`Dew point ${formatTemp(current.dewPointF, units)}, ${dewComfort.label}. Tap for 24-hour dew point curve`}
        className="flex cursor-pointer flex-col justify-between rounded-xl px-3 py-2.5 text-left transition-all hover:brightness-110 active:scale-[0.985]"
        style={tileStyle}
      >
        <div className="flex w-full items-center justify-between gap-1">
          <span
            className="flex items-center gap-1 text-2xs font-medium"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Thermometer size={13} className="text-cyan-400 shrink-0" aria-hidden="true" />
            <span>Dew Point</span>
          </span>
          <span className="text-3xs font-semibold truncate" style={{ color: dewComfort.color }}>
            {dewComfort.label}
          </span>
        </div>
        <div className="mt-0.5 text-sm font-semibold tabular-nums">
          {formatTemp(current.dewPointF, units)}
        </div>
        <div className="mt-1.5 w-full">
          <div
            className="relative h-1.5 w-full rounded-full"
            style={{
              background:
                'linear-gradient(90deg, #38bdf8 0%, #22d3ee 28%, #34d399 54%, #fbbf24 76%, #f43f5e 100%)',
            }}
            aria-hidden="true"
          >
            <span
              className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-2 ring-slate-900/70 shadow"
              style={{ left: `${(dewComfort.fraction * 100).toFixed(1)}%` }}
            />
          </div>
          <p className="mt-1 text-3xs truncate" style={{ color: 'var(--text-muted)' }}>
            Dry · Comfort · Muggy
          </p>
        </div>
      </button>
    );
  };

  return (
    <div
      className="mt-4 space-y-2 pt-3.5"
      style={{ borderTop: '1px solid var(--border-hairline)' }}
    >
      {/* Live Daylight Sun Arc strip */}
      {daylight.available && today?.sunrise && today?.sunset && (
        <DaylightSunArc
          sunrise={today.sunrise}
          sunset={today.sunset}
          isDaytime={daylight.isDaytime}
          progress={daylight.progress}
          daylightDurationLabel={daylight.daylightDurationLabel}
          statusLabel={daylight.statusLabel}
          tileStyle={tileStyle}
        />
      )}

      {/* Smart 1-Row Spotlight Pair: Wind + Most Notable Metric Right Now */}
      <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
        <button
          type="button"
          onClick={() => onOpenDetail('wind')}
          aria-label={`Wind ${formatWind(current.windSpeedMph, units)}${windDir ? ` ${windDir}` : ''}, ${windSub}. Tap for 24-hour wind and gusts curve`}
          className="flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition-all hover:brightness-110 active:scale-[0.985]"
          style={tileStyle}
        >
          <div className="min-w-0">
            <span
              className="flex items-center gap-1 text-2xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Wind size={13} className="text-teal-400 shrink-0" aria-hidden="true" />
              <span>Wind</span>
            </span>
            <div className="mt-0.5 text-sm font-semibold tabular-nums truncate">
              {formatWind(current.windSpeedMph, units)}
              {windDir ? ` ${windDir}` : ''}
            </div>
            <p className="mt-0.5 text-3xs tabular-nums truncate" style={{ color: 'var(--text-muted)' }}>
              {windSub}
            </p>
          </div>
          <WindCompassDial dirDeg={current.windDirDeg} calm={current.windSpeedMph < 1.5} />
        </button>

        {renderSpotlightTile()}
      </div>

      {/* Compact 1-line tappable summary strip for remaining conditions */}
      <button
        type="button"
        onClick={() => onOpenDetail(stripTargetMetric)}
        aria-label="View all 6 current weather conditions and 24-hour trends"
        className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-left text-2xs transition-all hover:brightness-110 active:scale-[0.99]"
        style={tileStyle}
      >
        <span
          className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums min-w-0"
          style={{ color: 'var(--text-secondary)' }}
        >
          {visibleStripItems.map((item, idx) => (
            <span key={item.id} className="inline-flex items-center gap-2">
              {idx > 0 && (
                <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>
                  ·
                </span>
              )}
              <span>{item.text}</span>
            </span>
          ))}
        </span>
        <span
          className="inline-flex shrink-0 items-center gap-0.5 font-semibold"
          style={{ color: 'var(--accent)' }}
        >
          <span>All 6</span>
          <ChevronRight size={13} aria-hidden="true" />
        </span>
      </button>
    </div>
  );
}

function DaylightSunArc({
  sunrise,
  sunset,
  isDaytime,
  progress,
  daylightDurationLabel,
  statusLabel,
  tileStyle,
}: {
  sunrise: string;
  sunset: string;
  isDaytime: boolean;
  progress: number | null;
  daylightDurationLabel: string;
  statusLabel: string;
  tileStyle: React.CSSProperties;
}) {
  const uid = useId().replace(/:/g, '');
  const clipId = `sun-progress-${uid}`;
  const fillGradId = `sun-fill-${uid}`;

  // Quadratic Bezier curve from (12, 42) through control (110, -10) to (208, 42)
  const p0x = 12;
  const p0y = 42;
  const p1x = 110;
  const p1y = -10;
  const p2x = 208;
  const p2y = 42;

  const t = progress ?? 0;
  const sunX = (1 - t) * (1 - t) * p0x + 2 * (1 - t) * t * p1x + t * t * p2x;
  const sunY = (1 - t) * (1 - t) * p0y + 2 * (1 - t) * t * p1y + t * t * p2y;

  const arcPath = `M ${p0x} ${p0y} Q ${p1x} ${p1y} ${p2x} ${p2y}`;
  const fillPath = `${arcPath} L ${p2x} ${p0y} Z`;

  return (
    <div
      className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2"
      style={tileStyle}
      aria-label={`Daylight: sunrise at ${formatClockTime(sunrise)}, sunset at ${formatClockTime(sunset)}. ${daylightDurationLabel}, ${statusLabel}.`}
    >
      {/* Sunrise */}
      <div className="shrink-0">
        <div
          className="flex items-center gap-1 text-3xs font-medium"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Sunrise size={12} className="text-amber-400" aria-hidden="true" />
          <span>Sunrise</span>
        </div>
        <div className="mt-0.5 text-xs font-semibold tabular-nums">
          {formatClockTime(sunrise)}
        </div>
      </div>

      {/* Live Curved Horizon Arc */}
      <div className="flex min-w-0 flex-1 flex-col items-center">
        <svg
          viewBox="0 0 220 50"
          className="h-8 w-full max-w-[14rem] overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <clipPath id={clipId}>
              <rect x="0" y="0" width={isDaytime ? sunX : 0} height="50" />
            </clipPath>
            <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#fbbf24" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Dashed horizon baseline */}
          <line
            x1="4"
            x2="216"
            y1={p0y}
            y2={p0y}
            stroke="currentColor"
            strokeOpacity="0.18"
            strokeDasharray="3 3"
            strokeWidth="1"
          />

          {/* Full arc track */}
          <path
            d={arcPath}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.18"
            strokeWidth="2"
            strokeLinecap="round"
          />

          {/* Lit elapsed daylight arc + warm sunlight fill */}
          {isDaytime && (
            <g clipPath={`url(#${clipId})`}>
              <path d={fillPath} fill={`url(#${fillGradId})`} />
              <path
                d={arcPath}
                fill="none"
                stroke="#fbbf24"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </g>
          )}

          {/* Horizon anchor ticks */}
          <circle cx={p0x} cy={p0y} r="2.2" fill="#fbbf24" opacity="0.7" />
          <circle cx={p2x} cy={p0y} r="2.2" fill="#fb923c" opacity="0.7" />

          {/* Live Sun marker dot */}
          {isDaytime ? (
            <g>
              <circle cx={sunX} cy={sunY} r="7.5" fill="#fbbf24" opacity="0.28" />
              <circle
                cx={sunX}
                cy={sunY}
                r="4"
                fill="#fde047"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
            </g>
          ) : (
            <circle cx={p1x} cy={p0y + 4} r="3" fill="#818cf8" opacity="0.75" />
          )}
        </svg>
        <p
          className="text-center text-3xs font-medium tabular-nums truncate max-w-full"
          style={{ color: 'var(--text-secondary)' }}
        >
          {statusLabel} · <span style={{ color: 'var(--text-muted)' }}>{daylightDurationLabel}</span>
        </p>
      </div>

      {/* Sunset */}
      <div className="shrink-0 text-right">
        <div
          className="flex items-center justify-end gap-1 text-3xs font-medium"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span>Sunset</span>
          <Sunset size={12} className="text-orange-400" aria-hidden="true" />
        </div>
        <div className="mt-0.5 text-xs font-semibold tabular-nums">
          {formatClockTime(sunset)}
        </div>
      </div>
    </div>
  );
}

export function WindCompassDial({ dirDeg, calm }: { dirDeg: number | null; calm: boolean }) {
  // Meteorological windDirDeg is direction wind blows FROM; arrow points where air flows (+180°)
  const flowAngle = dirDeg !== null ? (dirDeg + 180) % 360 : 0;

  return (
    <svg
      width={38}
      height={38}
      viewBox="0 0 40 40"
      className="shrink-0"
      aria-hidden="true"
    >
      <circle
        cx="20"
        cy="20"
        r="17"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.16"
        strokeWidth="1.5"
      />
      {/* Cardinal tick marks */}
      <line x1="20" y1="3.5" x2="20" y2="6.5" stroke="#38bdf8" strokeWidth="1.75" strokeLinecap="round" />
      <line x1="20" y1="33.5" x2="20" y2="36.5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.25" strokeLinecap="round" />
      <line x1="3.5" y1="20" x2="6.5" y2="20" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.25" strokeLinecap="round" />
      <line x1="33.5" y1="20" x2="36.5" y2="20" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.25" strokeLinecap="round" />

      {calm || dirDeg === null ? (
        <circle cx="20" cy="20" r="3" fill="#2dd4bf" opacity="0.7" />
      ) : (
        <g transform={`rotate(${flowAngle} 20 20)`}>
          <line
            x1="20"
            y1="28"
            x2="20"
            y2="11"
            stroke="#2dd4bf"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <polygon points="20,8 16.2,14.5 23.8,14.5" fill="#2dd4bf" />
          <circle cx="20" cy="28" r="2" fill="currentColor" opacity="0.45" />
        </g>
      )}
    </svg>
  );
}

export function PressureArcGauge({
  fraction,
  color,
  available,
}: {
  fraction: number;
  color: string;
  available: boolean;
}) {
  // Semi-circle from -120° (Low) to +120° (High) centered at (24, 22), radius 17
  const needleAngle = -120 + fraction * 240;

  return (
    <svg
      width={44}
      height={34}
      viewBox="0 0 48 36"
      className="shrink-0"
      aria-hidden="true"
    >
      {/* Background semi-arc */}
      <path
        d="M 8.5 29 A 17 17 0 1 1 39.5 29"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.16"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {/* Tinted normal pressure sweet-spot highlight */}
      <path
        d="M 15 10 A 17 17 0 0 1 33 10"
        fill="none"
        stroke={color}
        strokeOpacity="0.45"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {available && (
        <g transform={`rotate(${needleAngle} 24 22)`}>
          <line
            x1="24"
            y1="22"
            x2="24"
            y2="8"
            stroke={color}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </g>
      )}
      <circle cx="24" cy="22" r="2.8" fill={available ? color : 'currentColor'} opacity={available ? 1 : 0.3} />
    </svg>
  );
}
