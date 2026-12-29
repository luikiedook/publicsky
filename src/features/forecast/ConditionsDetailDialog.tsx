import { useEffect, useId, useState, type ReactNode } from 'react';
import { Droplets, Eye, Gauge, Sun, Thermometer, Wind } from 'lucide-react';
import type { ForecastResponse, UnitSystem } from '../../../shared/types';
import { compassDirection } from '../../../shared/weatherCodes';
import { ModalDialog } from '../../components/ModalDialog';
import {
  formatHourLabel,
  formatPressure,
  formatTemp,
  formatUvCategory,
  formatVisibility,
  formatWind,
} from '../../lib/format';
import { buildSmoothSplinePath, type CurvePoint } from './HourlyTimeline';
import {
  findTodayPeakUv,
  getDewPointComfort,
  getHumidityLabel,
  getPressureInfo,
  getVisibilityInfo,
  getWindDescriptor,
  resolvePressureTrend,
  type ConditionMetricId,
} from './skyTheme';

interface ConditionsDetailDialogProps {
  open: boolean;
  onClose: () => void;
  forecast: ForecastResponse;
  locationName: string;
  units: UnitSystem;
  initialMetric: ConditionMetricId;
}

const METRIC_ORDER: ConditionMetricId[] = [
  'wind',
  'uv',
  'dewpoint',
  'humidity',
  'pressure',
  'visibility',
];

function formatPressureDelta(deltaMb: number | null, units: UnitSystem): string | null {
  if (deltaMb === null || !Number.isFinite(deltaMb)) return null;
  const sign = deltaMb > 0 ? '+' : '';
  if (units === 'metric') {
    return `${sign}${deltaMb.toFixed(1)} hPa / 3h`;
  }
  const inHg = deltaMb * 0.02953;
  return `${sign}${inHg.toFixed(2)} inHg / 3h`;
}

/**
 * Progressive-disclosure Conditions Sheet:
 * - Shows all 6 live weather metrics at a glance in an interactive 2x3 selector grid
 * - Displays a responsive 24-hour smooth spline curve and plain-English takeaway for the selected metric
 */
export function ConditionsDetailDialog({
  open,
  onClose,
  forecast,
  locationName,
  units,
  initialMetric,
}: ConditionsDetailDialogProps) {
  const [activeMetric, setActiveMetric] = useState<ConditionMetricId>(initialMetric);
  const uid = useId().replace(/:/g, '');

  useEffect(() => {
    if (open) {
      setActiveMetric(initialMetric);
    }
  }, [open, initialMetric]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const idx = METRIC_ORDER.indexOf(activeMetric);
      if (e.key === 'ArrowLeft' && idx > 0) {
        e.preventDefault();
        setActiveMetric(METRIC_ORDER[idx - 1]);
      } else if (e.key === 'ArrowRight' && idx < METRIC_ORDER.length - 1) {
        e.preventDefault();
        setActiveMetric(METRIC_ORDER[idx + 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, activeMetric]);

  const { current, hourly, daily } = forecast;
  const slice24 = hourly.slice(0, 24);
  const pressureTrendInfo = resolvePressureTrend(forecast);
  const pressureInfo = getPressureInfo(
    current.pressureMb,
    pressureTrendInfo.trend,
    pressureTrendInfo.deltaMb3h,
  );
  const dewComfort = getDewPointComfort(current.dewPointF);
  const humidityLabel = getHumidityLabel(current.humidity);
  const visibilityInfo = getVisibilityInfo(current.visibilityMi);
  const windDir = compassDirection(current.windDirDeg);
  const uvVal = current.uvIndex !== null ? Math.round(current.uvIndex) : 0;
  const todayPeakUv = findTodayPeakUv(hourly, daily[0]?.date);
  const tomorrowPeakUv = findTodayPeakUv(hourly, daily[1]?.date);

  const cards: Array<{
    id: ConditionMetricId;
    label: string;
    value: string;
    sub: string;
    color: string;
    icon: ReactNode;
  }> = [
    {
      id: 'wind',
      label: 'Wind',
      value: `${formatWind(current.windSpeedMph, units)}${windDir ? ` ${windDir}` : ''}`,
      sub:
        current.windGustMph !== null && current.windGustMph > current.windSpeedMph + 2
          ? `Gusts ${formatWind(current.windGustMph, units)}`
          : getWindDescriptor(current.windSpeedMph),
      color: '#2dd4bf',
      icon: <Wind size={13} className="text-teal-400 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'uv',
      label: 'UV Index',
      value: current.uvIndex !== null ? `${uvVal}` : '0',
      sub: current.isDay ? formatUvCategory(uvVal) : 'Nighttime (0)',
      color: '#fbbf24',
      icon: <Sun size={13} className="text-amber-400 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'dewpoint',
      label: 'Dew Point',
      value: formatTemp(current.dewPointF, units),
      sub: dewComfort.label,
      color: dewComfort.color,
      icon: <Thermometer size={13} className="text-cyan-400 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'humidity',
      label: 'Humidity',
      value: `${current.humidity}%`,
      sub: humidityLabel,
      color: '#38bdf8',
      icon: <Droplets size={13} className="text-sky-400 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'pressure',
      label: 'Pressure',
      value: `${formatPressure(current.pressureMb, units)}${pressureTrendInfo.arrow ? ` ${pressureTrendInfo.arrow}` : ''}`,
      sub: pressureInfo.label,
      color: pressureInfo.color,
      icon: <Gauge size={13} className="text-indigo-400 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'visibility',
      label: 'Visibility',
      value: formatVisibility(current.visibilityMi, units),
      sub: visibilityInfo.label,
      color: visibilityInfo.segments >= 3 ? '#34d399' : '#f59e0b',
      icon: <Eye size={13} className="text-emerald-400 shrink-0" aria-hidden="true" />,
    },
  ];

  // Extract 24-hour series for activeMetric (anchoring index 0 to live current reading)
  const series: Array<{ time: string; value: number; secondary?: number | null }> = slice24.map(
    (h, idx) => {
      if (activeMetric === 'wind') {
        return {
          time: h.time,
          value: idx === 0 ? current.windSpeedMph : h.windSpeedMph,
          secondary:
            idx === 0
              ? current.windGustMph ?? h.windGustMph
              : h.windGustMph,
        };
      }
      if (activeMetric === 'uv') {
        return {
          time: h.time,
          value: idx === 0 && current.uvIndex !== null ? current.uvIndex : h.uvIndex,
        };
      }
      if (activeMetric === 'dewpoint') {
        return {
          time: h.time,
          value: idx === 0 ? current.dewPointF : h.dewPointF,
        };
      }
      if (activeMetric === 'humidity') {
        return {
          time: h.time,
          value: idx === 0 ? current.humidity : h.humidity,
        };
      }
      if (activeMetric === 'pressure') {
        const fallbackP = current.pressureMb ?? 1015;
        return {
          time: h.time,
          value: idx === 0 ? fallbackP : (h.pressureMb ?? fallbackP),
        };
      }
      const fallbackVis = current.visibilityMi ?? 10;
      return {
        time: h.time,
        value: idx === 0 ? fallbackVis : (h.visibilityMi ?? fallbackVis),
      };
    },
  );

  const hasChartData =
    series.length >= 2 &&
    !(
      (activeMetric === 'pressure' &&
        current.pressureMb === null &&
        slice24.every((h) => h.pressureMb == null)) ||
      (activeMetric === 'visibility' &&
        current.visibilityMi === null &&
        slice24.every((h) => h.visibilityMi == null))
    );

  // Chart geometry (responsive SVG viewBox)
  const W = 360;
  const H = 112;
  const padX = 14;
  const padTop = 14;
  const padBottom = 14;
  const usableW = W - padX * 2;
  const usableH = H - padTop - padBottom;

  const allVals = series.flatMap((s) =>
    s.secondary != null ? [s.value, s.secondary] : [s.value],
  );
  const rawMin = allVals.length ? Math.min(...allVals) : 0;
  const rawMax = allVals.length ? Math.max(...allVals) : 10;

  let domainMin = rawMin;
  let domainMax = rawMax;
  if (activeMetric === 'humidity') {
    domainMin = 0;
    domainMax = 100;
  } else if (activeMetric === 'uv') {
    domainMin = 0;
    domainMax = Math.max(6, rawMax + 1);
  } else if (activeMetric === 'visibility') {
    domainMin = 0;
    domainMax = 10.5;
  } else if (activeMetric === 'wind') {
    domainMin = 0;
    domainMax = Math.max(15, rawMax * 1.12);
  } else if (activeMetric === 'pressure') {
    const center = (rawMin + rawMax) / 2;
    const halfSpan = Math.max(4, (rawMax - rawMin) / 2 + 1.5);
    domainMin = center - halfSpan;
    domainMax = center + halfSpan;
  } else {
    const span = Math.max(8, rawMax - rawMin);
    domainMin = rawMin - span * 0.12;
    domainMax = rawMax + span * 0.12;
  }

  const domainSpan = Math.max(1, domainMax - domainMin);
  const xFor = (idx: number) =>
    padX + (idx / Math.max(1, series.length - 1)) * usableW;
  const yFor = (val: number) =>
    padTop + (1 - Math.max(0, Math.min(1, (val - domainMin) / domainSpan))) * usableH;

  const primaryPts: CurvePoint[] = series.map((s, i) => ({ x: xFor(i), y: yFor(s.value) }));
  const linePath = buildSmoothSplinePath(primaryPts);
  const areaPath =
    primaryPts.length > 1
      ? `${linePath} L ${primaryPts[primaryPts.length - 1].x.toFixed(1)} ${(H - padBottom).toFixed(1)} L ${primaryPts[0].x.toFixed(1)} ${(H - padBottom).toFixed(1)} Z`
      : '';

  const showGustCurve =
    activeMetric === 'wind' &&
    series.some((s) => s.secondary != null && s.secondary > s.value + 2);
  const gustPts: CurvePoint[] = showGustCurve
    ? series.map((s, i) => ({
        x: xFor(i),
        y: yFor(Math.max(s.value, s.secondary ?? s.value)),
      }))
    : [];
  const gustPath = showGustCurve ? buildSmoothSplinePath(gustPts) : '';

  const activeCard = cards.find((c) => c.id === activeMetric) ?? cards[0];
  const areaGradId = `cond-area-${uid}`;

  // Format 24-hour range summary & plain-English meteorological context
  let rangeSummary = '';
  let explanation = '';

  if (activeMetric === 'wind') {
    const peakSustained = Math.max(...series.map((s) => s.value));
    const peakGust = Math.max(...series.map((s) => s.secondary ?? s.value));
    rangeSummary =
      peakGust > peakSustained + 2
        ? `24h peak ${formatWind(peakSustained, units)} · Gusts to ${formatWind(peakGust, units)}`
        : `24h range ${formatWind(rawMin, units)} – ${formatWind(peakSustained, units)}`;
    explanation =
      peakGust >= 25
        ? `Expect noticeable gusts up to ${formatWind(peakGust, units)} over the next 24 hours. Dashed curve shows peak gust potential.`
        : `Sustained winds stay ${getWindDescriptor(peakSustained).toLowerCase()} over the next 24 hours${windDir ? `, currently flowing from the ${windDir}` : ''}.`;
  } else if (activeMetric === 'uv') {
    const max24Uv = Math.round(Math.max(...series.map((s) => s.value)));
    rangeSummary =
      todayPeakUv && todayPeakUv.peakUv > 0
        ? `Today's peak: ${todayPeakUv.peakUv} at ${formatHourLabel(todayPeakUv.peakHourIso, 1)}`
        : tomorrowPeakUv
          ? `Tomorrow's peak: ${tomorrowPeakUv.peakUv} (${formatUvCategory(tomorrowPeakUv.peakUv)})`
          : `24h peak UV: ${max24Uv}`;
    explanation = !current.isDay
      ? `UV radiation is 0 after sunset${tomorrowPeakUv ? `. Tomorrow's UV peaks around ${tomorrowPeakUv.peakUv} (${formatUvCategory(tomorrowPeakUv.peakUv)}) near ${formatHourLabel(tomorrowPeakUv.peakHourIso, 1)}.` : '.'}`
      : uvVal >= 6
        ? 'Sun protection (SPF 30+, hat, shade) is recommended during midday hours when UV is 6 or higher.'
        : uvVal >= 3
          ? 'Moderate UV levels — sun protection is helpful if outdoors in direct sun for more than 45 minutes.'
          : 'UV levels are currently low, requiring minimal sun protection.';
  } else if (activeMetric === 'dewpoint') {
    const minDew = Math.min(...series.map((s) => s.value));
    const maxDew = Math.max(...series.map((s) => s.value));
    rangeSummary = `24h range ${formatTemp(minDew, units)} – ${formatTemp(maxDew, units)}`;
    explanation =
      current.dewPointF >= 65
        ? 'Dew point measures absolute moisture in the air. Above 65°F (18°C), sweat evaporates more slowly and the air feels noticeably humid or muggy.'
        : current.dewPointF < 35
          ? 'Low dew point indicates crisp, dry air. Unlike relative humidity, dew point directly reflects how dry or muggy it actually feels outside.'
          : 'Dew points between 40°F and 60°F (4°C–16°C) feel crisp and comfortable for most outdoor activities.';
  } else if (activeMetric === 'humidity') {
    const minHum = Math.round(Math.min(...series.map((s) => s.value)));
    const maxHum = Math.round(Math.max(...series.map((s) => s.value)));
    rangeSummary = `24h range ${minHum}% – ${maxHum}%`;
    explanation =
      'Relative humidity compares moisture in the air to the maximum it can hold at the current temperature—so it naturally rises overnight as air cools and drops each afternoon.';
  } else if (activeMetric === 'pressure') {
    const deltaText = formatPressureDelta(pressureTrendInfo.deltaMb3h, units);
    const minP = Math.min(...series.map((s) => s.value));
    const maxP = Math.max(...series.map((s) => s.value));
    rangeSummary = deltaText
      ? `3h change: ${deltaText}`
      : `24h range ${formatPressure(minP, units)} – ${formatPressure(maxP, units)}`;
    explanation =
      pressureTrendInfo.trend === 'falling'
        ? 'Falling sea-level barometric pressure often signals an approaching trough, cold front, increasing wind, or developing precipitation.'
        : pressureTrendInfo.trend === 'rising'
          ? 'Rising barometric pressure typically follows a passing front and favors sinking air, clearing skies, and calmer weather.'
          : 'Steady sea-level pressure indicates a stable air mass with no abrupt frontal boundary immediately overhead.';
  } else {
    const minVis = Math.min(...series.map((s) => s.value));
    rangeSummary =
      minVis < 9.5
        ? `24h minimum: ${formatVisibility(minVis, units)}`
        : '10+ mi (unrestricted) next 24h';
    explanation =
      (current.visibilityMi ?? 10) < 6
        ? 'Visibility is reduced due to fog, mist, precipitation, or haze. Allow extra stopping distance on roadways.'
        : 'Automated NWS airport sensors cap reported clear-air visibility at 10.0 miles (16.1 km), indicating unrestricted horizontal visibility.';
  }

  const tickIndices = [0, 6, 12, 18, Math.max(0, series.length - 1)].filter(
    (v, i, arr) => v < series.length && arr.indexOf(v) === i,
  );

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Current Conditions"
      subtitle={`${locationName} · Tap any metric for its 24-hour trend`}
    >
      <div className="space-y-4">
        {/* All 6 metrics visible at once in an interactive 2x3 selector grid */}
        <div
          role="tablist"
          aria-label="Weather condition metrics"
          className="grid grid-cols-2 gap-2 sm:grid-cols-3"
        >
          {cards.map((card) => {
            const selected = card.id === activeMetric;
            return (
              <button
                key={card.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveMetric(card.id)}
                className="flex cursor-pointer flex-col justify-between rounded-xl px-3 py-2 text-left transition-all hover:brightness-105 active:scale-[0.985]"
                style={{
                  backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-surface-subtle)',
                  border: selected
                    ? '1px solid var(--accent)'
                    : '1px solid var(--border-hairline)',
                }}
              >
                <span
                  className="flex items-center gap-1 text-2xs font-medium"
                  style={{ color: selected ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                >
                  {card.icon}
                  <span className="truncate">{card.label}</span>
                </span>
                <span className="mt-0.5 text-sm font-semibold tabular-nums truncate">
                  {card.value}
                </span>
                <span
                  className="text-3xs truncate"
                  style={{ color: selected ? 'var(--text-secondary)' : 'var(--text-muted)' }}
                >
                  {card.sub}
                </span>
              </button>
            );
          })}
        </div>

        {/* Focused 24-hour curve card */}
        <div
          className="rounded-2xl p-4"
          style={{
            backgroundColor: 'var(--bg-surface-subtle)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div
                className="flex items-center gap-1.5 text-xs font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                {activeCard.icon}
                <span>{activeCard.label}</span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="text-2xl font-semibold tabular-nums tracking-tight">
                  {activeCard.value}
                </span>
                <span className="text-xs font-medium" style={{ color: activeCard.color }}>
                  {activeCard.sub}
                </span>
              </div>
            </div>
            <span
              className="text-2xs font-medium tabular-nums"
              style={{ color: 'var(--text-muted)' }}
            >
              {rangeSummary}
            </span>
          </div>

          {hasChartData ? (
            <div className="mt-3">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="h-28 w-full overflow-visible"
                aria-label={`24-hour ${activeCard.label} forecast trend`}
              >
                <defs>
                  <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={activeCard.color} stopOpacity="0.30" />
                    <stop offset="100%" stopColor={activeCard.color} stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {/* Subtle horizontal reference lines */}
                {[0.15, 0.5, 0.85].map((f) => {
                  const y = padTop + f * usableH;
                  return (
                    <line
                      key={f}
                      x1={padX}
                      x2={W - padX}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity="0.10"
                      strokeDasharray="3 3"
                      strokeWidth="1"
                    />
                  );
                })}

                {/* Shaded fill */}
                {areaPath && <path d={areaPath} fill={`url(#${areaGradId})`} />}

                {/* Wind gust envelope when active */}
                {gustPath && (
                  <path
                    d={gustPath}
                    fill="none"
                    stroke="#5eead4"
                    strokeOpacity="0.55"
                    strokeWidth="1.6"
                    strokeDasharray="4 4"
                    strokeLinecap="round"
                  />
                )}

                {/* Smooth primary spline */}
                <path
                  d={linePath}
                  fill="none"
                  stroke={activeCard.color}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Live "Now" anchor point */}
                {primaryPts[0] && (
                  <circle
                    cx={primaryPts[0].x}
                    cy={primaryPts[0].y}
                    r="4.2"
                    fill={activeCard.color}
                    stroke="#ffffff"
                    strokeWidth="1.75"
                  />
                )}
              </svg>

              {/* Time axis labels */}
              <div
                className="mt-1 flex items-center justify-between px-1 text-3xs tabular-nums"
                style={{ color: 'var(--text-muted)' }}
              >
                {tickIndices.map((idx) => (
                  <span key={idx}>{formatHourLabel(series[idx].time, idx)}</span>
                ))}
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
              24-hour hourly curve is unavailable for this parameter.
            </p>
          )}
        </div>

        {/* Plain-English meteorological takeaway */}
        <p
          className="rounded-xl px-3.5 py-2.5 text-xs leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-surface-subtle)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          {explanation}
        </p>
      </div>
    </ModalDialog>
  );
}
