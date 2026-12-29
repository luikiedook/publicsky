import { CheckCircle2, ChevronRight, Layers, Radio, Share2 } from 'lucide-react';
import { getMoonPhase } from '../../../shared/moon';
import { buildSkyStory } from '../../../shared/skyStory';
import type { ForecastResponse, UnitSystem } from '../../../shared/types';
import { WeatherIcon } from '../../components/WeatherIcon';
import { formatRelativeAge, formatTemp } from '../../lib/format';
import { ConditionsGrid } from './ConditionsGrid';
import {
  getSkyBackdrop,
  getSkyTimePhase,
  type ConditionMetricId,
  type SkyAmbientKind,
} from './skyTheme';

interface HeroCurrentProps {
  forecast: ForecastResponse;
  units: UnitSystem;
  resolvedDark: boolean;
  isStationPinned?: boolean;
  onOpenModelCompare: () => void;
  onShareForecast: () => void;
  onOpenConditionDetail: (metric: ConditionMetricId) => void;
  onOpenNearbyStations: () => void;
}

export function HeroCurrent({
  forecast,
  units,
  resolvedDark,
  isStationPinned = false,
  onOpenModelCompare,
  onShareForecast,
  onOpenConditionDetail,
  onOpenNearbyStations,
}: HeroCurrentProps) {
  const { current, daily, confidence, degradedNws, location } = forecast;
  const today = daily[0];
  const currentMoonPhase = getMoonPhase(new Date(forecast.fetchedAt)).phase;
  const storyHeadline = buildSkyStory(forecast, units);
  const nearbyCount = forecast.nearbyStations?.length ?? 0;

  const skyPhase = getSkyTimePhase(current.time, today?.sunrise, today?.sunset, current.isDay);
  const sky = getSkyBackdrop(current.icon, skyPhase, resolvedDark);

  const badgeTone =
    confidence.level === 'high'
      ? {
          dot: '#10b981',
          bg: 'rgba(16, 185, 129, 0.14)',
          border: 'rgba(16, 185, 129, 0.32)',
        }
      : confidence.level === 'moderate'
        ? {
            dot: '#f59e0b',
            bg: 'rgba(245, 158, 11, 0.14)',
            border: 'rgba(245, 158, 11, 0.32)',
          }
        : {
            dot: '#f43f5e',
            bg: 'rgba(244, 63, 94, 0.14)',
            border: 'rgba(244, 63, 94, 0.32)',
          };

  return (
    <section
      aria-label="Current conditions"
      className="ps-card relative overflow-hidden p-5 sm:p-6"
      style={{
        background: sky.cardBackground,
        borderColor: sky.borderColor,
      }}
    >
      {/* Condition- & time-aware ambient light bloom */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ background: sky.orbBackground }}
      />

      {/* Tasteful decorative sky atmosphere layer (upper-right, zero text clutter) */}
      <SkyAtmosphereAccent ambient={sky.ambient} resolvedDark={resolvedDark} />

      <div className="relative z-10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <WeatherIcon
              icon={current.icon}
              size={58}
              moonPhase={currentMoonPhase}
              latitude={location.lat}
              className="shrink-0"
            />
            <div>
              <div className="flex items-baseline gap-2.5">
                <span className="text-6xl font-light tracking-tighter tabular-nums leading-none">
                  {formatTemp(current.tempF, units)}
                </span>
                <div className="flex flex-col text-sm" style={{ color: 'var(--text-secondary)' }}>
                  <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                    {current.condition}
                  </span>
                  <span className="tabular-nums">
                    Feels like {formatTemp(current.feelsLikeF, units)}
                  </span>
                </div>
              </div>
              {today && (
                <div
                  className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium tabular-nums"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span>
                    H {formatTemp(today.tempHighF, units)} · L {formatTemp(today.tempLowF, units)}
                  </span>
                  {(current.stationId || nearbyCount > 0) && (
                    <button
                      type="button"
                      onClick={onOpenNearbyStations}
                      aria-label={
                        current.stationId
                          ? `Live station ${current.stationId}, observed ${formatRelativeAge(current.observedAt)}. Tap to compare nearby NOAA weather stations`
                          : 'View nearby NOAA weather stations'
                      }
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium transition-all hover:brightness-110 active:scale-[0.98]"
                      style={{
                        backgroundColor: sky.tileBackground,
                        border: isStationPinned
                          ? '1px solid var(--accent)'
                          : '1px solid var(--border-hairline)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <Radio
                        size={11}
                        style={{ color: isStationPinned ? 'var(--accent)' : '#34d399' }}
                        className="shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        {current.stationId
                          ? `${current.stationId} · ${formatRelativeAge(current.observedAt)}`
                          : `${nearbyCount} stations`}
                      </span>
                      <ChevronRight size={11} aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenModelCompare}
              className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium backdrop-blur-sm transition-opacity hover:opacity-85"
              style={{
                backgroundColor: badgeTone.bg,
                border: `1px solid ${badgeTone.border}`,
                color: 'var(--text-primary)',
              }}
              title="Compare NWS, HRRR, NBM, and ECMWF models"
            >
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: badgeTone.dot }}
                aria-hidden="true"
              />
              <span>{confidence.label}</span>
              <Layers size={13} style={{ color: 'var(--text-secondary)' }} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onShareForecast}
              aria-label="Share forecast image card"
              title="Share forecast card"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full backdrop-blur-sm transition-opacity hover:opacity-80"
              style={{
                backgroundColor: sky.tileBackground,
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <Share2 size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        <p className="mt-4 text-base font-medium leading-snug">{storyHeadline}</p>

        {degradedNws && (
          <p
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs"
            style={{
              backgroundColor: 'rgba(245, 158, 11, 0.14)',
              color: 'var(--text-secondary)',
            }}
          >
            <CheckCircle2 size={13} className="text-amber-400 shrink-0" aria-hidden="true" />
            NWS briefly unavailable — seamlessly showing NOAA NBM/HRRR + ECMWF guidance.
          </p>
        )}

        {/* Live Daylight Sun Arc + Smart 2-Tile Spotlight + Compact Summary Strip */}
        <ConditionsGrid
          forecast={forecast}
          units={units}
          tileBackground={sky.tileBackground}
          onOpenDetail={onOpenConditionDetail}
        />
      </div>
    </section>
  );
}

/**
 * Whisper-subtle ambient SVG sky accents confined to the upper-right backdrop
 * so foreground weather typography remains effortless to read.
 */
function SkyAtmosphereAccent({
  ambient,
  resolvedDark,
}: {
  ambient: SkyAmbientKind;
  resolvedDark: boolean;
}) {
  if (ambient === 'stars' && resolvedDark) {
    const stars = [
      [72, 16, 1.3, 0.55],
      [81, 24, 1.0, 0.42],
      [91, 14, 1.5, 0.62],
      [64, 28, 0.9, 0.35],
      [87, 36, 1.1, 0.45],
      [95, 29, 0.95, 0.38],
      [76, 40, 0.85, 0.32],
      [58, 14, 1.0, 0.36],
    ];
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 100 60"
        preserveAspectRatio="xMaxYMin slice"
        className="pointer-events-none absolute right-0 top-0 h-36 w-64 opacity-80"
      >
        {stars.map(([cx, cy, r, op], i) => (
          <circle key={i} cx={cx} cy={cy} r={r * 0.55} fill="#e2e8f0" opacity={op} />
        ))}
      </svg>
    );
  }

  if (ambient === 'rain' || ambient === 'storm') {
    const stroke = resolvedDark ? '#7dd3fc' : '#0284c7';
    const opacity = resolvedDark ? 0.14 : 0.11;
    const streaks = [
      [62, 6, 56, 24],
      [71, 2, 65, 21],
      [80, 9, 74, 29],
      [88, 3, 82, 22],
      [95, 11, 89, 31],
      [74, 24, 68, 42],
      [86, 26, 80, 44],
    ];
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 100 55"
        preserveAspectRatio="xMaxYMin slice"
        className="pointer-events-none absolute right-0 top-0 h-36 w-64"
      >
        {streaks.map(([x1, y1, x2, y2], i) => (
          <line
            key={i}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={stroke}
            strokeWidth="0.9"
            strokeLinecap="round"
            opacity={opacity}
          />
        ))}
      </svg>
    );
  }

  if (ambient === 'snow') {
    const fill = resolvedDark ? '#e0f2fe' : '#0284c7';
    const flakes = [
      [64, 14, 1.4, 0.22],
      [75, 22, 1.1, 0.18],
      [84, 11, 1.6, 0.24],
      [92, 20, 1.2, 0.2],
      [69, 34, 1.0, 0.15],
      [81, 35, 1.5, 0.19],
      [94, 34, 1.1, 0.16],
    ];
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 100 55"
        preserveAspectRatio="xMaxYMin slice"
        className="pointer-events-none absolute right-0 top-0 h-36 w-64"
      >
        {flakes.map(([cx, cy, r, op], i) => (
          <circle key={i} cx={cx} cy={cy} r={r} fill={fill} opacity={op} />
        ))}
      </svg>
    );
  }

  return null;
}
