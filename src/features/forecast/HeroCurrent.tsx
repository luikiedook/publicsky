import { CheckCircle2, Compass, Droplets, Eye, Gauge, Layers, Share2, Sun, Wind } from 'lucide-react';
import { getMoonPhase } from '../../../shared/moon';
import type { ForecastResponse, UnitSystem } from '../../../shared/types';
import { compassDirection } from '../../../shared/weatherCodes';
import { WeatherIcon } from '../../components/WeatherIcon';
import {
  formatPressure,
  formatRelativeAge,
  formatTemp,
  formatVisibility,
  formatWind,
} from '../../lib/format';

interface HeroCurrentProps {
  forecast: ForecastResponse;
  units: UnitSystem;
  onOpenModelCompare: () => void;
  onShareForecast: () => void;
}

export function HeroCurrent({
  forecast,
  units,
  onOpenModelCompare,
  onShareForecast,
}: HeroCurrentProps) {
  const { current, daily, confidence, degradedNws, location } = forecast;
  const today = daily[0];
  const currentMoonPhase = getMoonPhase(new Date(forecast.fetchedAt)).phase;

  const badgeTone =
    confidence.level === 'high'
      ? {
          dot: '#10b981',
          bg: 'rgba(16, 185, 129, 0.12)',
          border: 'rgba(16, 185, 129, 0.28)',
        }
      : confidence.level === 'moderate'
        ? {
            dot: '#f59e0b',
            bg: 'rgba(245, 158, 11, 0.12)',
            border: 'rgba(245, 158, 11, 0.28)',
          }
        : {
            dot: '#f43f5e',
            bg: 'rgba(244, 63, 94, 0.12)',
            border: 'rgba(244, 63, 94, 0.28)',
          };

  return (
    <section aria-label="Current conditions" className="ps-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <WeatherIcon
            icon={current.icon}
            size={56}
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
              <p
                className="mt-2 text-xs font-medium tabular-nums"
                style={{ color: 'var(--text-secondary)' }}
              >
                H {formatTemp(today.tempHighF, units)} · L {formatTemp(today.tempLowF, units)}
                {current.stationId && (
                  <span style={{ color: 'var(--text-muted)' }}>
                    {' '}
                    · Station {current.stationId} ({formatRelativeAge(current.observedAt)})
                  </span>
                )}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenModelCompare}
            className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85"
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
            className="inline-flex h-8 w-8 items-center justify-center rounded-full transition-opacity hover:opacity-80"
            style={{
              backgroundColor: 'var(--bg-surface-subtle)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <Share2 size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      <p className="mt-4 text-base font-medium leading-snug">{forecast.headline}</p>

      {degradedNws && (
        <p
          className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs"
          style={{
            backgroundColor: 'rgba(245, 158, 11, 0.12)',
            color: 'var(--text-secondary)',
          }}
        >
          <CheckCircle2 size={13} className="text-amber-400 shrink-0" aria-hidden="true" />
          NWS briefly unavailable — seamlessly showing NOAA NBM/HRRR + ECMWF guidance.
        </p>
      )}

      {/* Key atmospheric metrics grid */}
      <dl
        className="mt-5 grid grid-cols-2 gap-2.5 pt-4 min-[400px]:grid-cols-3 sm:grid-cols-6"
        style={{ borderTop: '1px solid var(--border-hairline)' }}
      >
        <MetricTile
          icon={<Wind size={14} aria-hidden="true" />}
          label="Wind"
          value={`${formatWind(current.windSpeedMph, units)} ${compassDirection(current.windDirDeg)}`.trim()}
        />
        <MetricTile
          icon={<Droplets size={14} aria-hidden="true" />}
          label="Dew Point"
          value={formatTemp(current.dewPointF, units)}
        />
        <MetricTile
          icon={<Compass size={14} aria-hidden="true" />}
          label="Humidity"
          value={`${current.humidity}%`}
        />
        <MetricTile
          icon={<Sun size={14} aria-hidden="true" />}
          label="UV Index"
          value={current.uvIndex !== null ? `${Math.round(current.uvIndex)}` : '—'}
        />
        <MetricTile
          icon={<Eye size={14} aria-hidden="true" />}
          label="Visibility"
          value={formatVisibility(current.visibilityMi, units)}
        />
        <MetricTile
          icon={<Gauge size={14} aria-hidden="true" />}
          label="Pressure"
          value={formatPressure(current.pressureMb, units)}
        />
      </dl>
    </section>
  );
}

function MetricTile({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div
      className="rounded-xl px-2.5 py-2"
      style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
    >
      <dt
        className="flex items-center gap-1 text-2xs font-medium"
        style={{ color: 'var(--text-secondary)' }}
      >
        {icon}
        <span>{label}</span>
      </dt>
      <dd className="mt-0.5 text-sm font-semibold tabular-nums truncate">{value}</dd>
    </div>
  );
}
