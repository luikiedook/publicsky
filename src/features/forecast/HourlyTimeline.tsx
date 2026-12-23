import { useState } from 'react';
import { getMoonPhaseForLocalIso } from '../../../shared/moon';
import type { HourlyPoint, UnitSystem } from '../../../shared/types';
import { compassDirection } from '../../../shared/weatherCodes';
import { WeatherIcon } from '../../components/WeatherIcon';
import {
  formatHourLabel,
  formatPrecipAmount,
  formatTemp,
  formatWind,
  tempToColor,
} from '../../lib/format';

type HourlyMetric = 'temp' | 'precip' | 'wind' | 'uv' | 'dew';

interface HourlyTimelineProps {
  hourly: HourlyPoint[];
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

export function HourlyTimeline({ hourly, units, latitude, onSelectHour }: HourlyTimelineProps) {
  const [metric, setMetric] = useState<HourlyMetric>('temp');
  const slice = hourly.slice(0, 36);

  if (slice.length === 0) return null;

  const minTemp = Math.min(...slice.map((h) => h.tempF));
  const maxTemp = Math.max(...slice.map((h) => h.tempF));
  const tempSpan = Math.max(1, maxTemp - minTemp);

  const maxWind = Math.max(15, ...slice.map((h) => h.windSpeedMph));
  const maxUv = Math.max(8, ...slice.map((h) => h.uvIndex));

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

      <div className="mt-4 flex gap-1.5 overflow-x-auto pb-2" tabIndex={0}>
        {slice.map((h, idx) => {
          let barPct = 0;
          let barColor = 'var(--accent)';
          let primaryValue = '';
          let subValue = '';

          if (metric === 'temp') {
            barPct = 20 + ((h.tempF - minTemp) / tempSpan) * 80;
            barColor = tempToColor(h.tempF);
            primaryValue = formatTemp(h.tempF, units);
            subValue = h.precipProb >= 15 ? `${h.precipProb}%` : '';
          } else if (metric === 'precip') {
            barPct = Math.max(6, h.precipProb);
            barColor = '#38bdf8';
            primaryValue = `${h.precipProb}%`;
            subValue = h.precipIn >= 0.01 ? formatPrecipAmount(h.precipIn, units) : '—';
          } else if (metric === 'wind') {
            barPct = Math.max(8, (h.windSpeedMph / maxWind) * 100);
            barColor = '#2dd4bf';
            primaryValue = formatWind(h.windSpeedMph, units).replace(/ (mph|km\/h)/, '');
            subValue = compassDirection(h.windDirDeg) || (units === 'metric' ? 'km/h' : 'mph');
          } else if (metric === 'uv') {
            barPct = Math.max(5, (h.uvIndex / maxUv) * 100);
            barColor = h.uvIndex >= 8 ? '#f43f5e' : h.uvIndex >= 6 ? '#fb923c' : '#fbbf24';
            primaryValue = `${Math.round(h.uvIndex)}`;
            subValue = h.uvIndex >= 8 ? 'V.High' : h.uvIndex >= 6 ? 'High' : h.uvIndex >= 3 ? 'Mod' : 'Low';
          } else {
            barPct = Math.max(10, Math.min(100, ((h.dewPointF - 10) / 68) * 100));
            barColor = h.dewPointF >= 68 ? '#fb923c' : h.dewPointF >= 60 ? '#34d399' : '#38bdf8';
            primaryValue = formatTemp(h.dewPointF, units);
            subValue = `${h.humidity}%`;
          }

          return (
            <button
              key={h.time}
              type="button"
              onClick={() => onSelectHour?.(slice, idx)}
              aria-label={`View ${formatHourLabel(h.time, idx)} forecast details: ${formatTemp(h.tempF, units)}, ${h.condition}`}
              className="flex min-w-[4.15rem] shrink-0 cursor-pointer flex-col items-center rounded-xl px-1.5 py-2.5 text-center transition-all hover:brightness-110 active:scale-[0.97]"
              style={{
                backgroundColor: idx === 0 ? 'var(--accent-soft)' : 'var(--bg-surface-subtle)',
                border:
                  idx === 0
                    ? '1px solid rgba(56, 189, 248, 0.25)'
                    : '1px solid transparent',
              }}
            >
              <span
                className="text-2xs font-medium tabular-nums"
                style={{ color: idx === 0 ? 'var(--accent)' : 'var(--text-secondary)' }}
              >
                {formatHourLabel(h.time, idx)}
              </span>

              <div className="my-2">
                <WeatherIcon
                  icon={h.icon}
                  size={20}
                  moonPhase={
                    h.icon === 'clear-night' || h.icon === 'partly-cloudy-night'
                      ? getMoonPhaseForLocalIso(h.time).phase
                      : undefined
                  }
                  latitude={latitude}
                />
              </div>

              <div className="flex h-12 w-2.5 items-end rounded-full bg-current/10 overflow-hidden">
                <div
                  className="w-full rounded-full transition-all"
                  style={{
                    height: `${Math.min(100, Math.max(6, barPct))}%`,
                    backgroundColor: barColor,
                  }}
                />
              </div>

              <span className="mt-2 text-xs font-semibold tabular-nums">{primaryValue}</span>
              <span
                className="mt-0.5 min-h-[1.1rem] text-3xs tabular-nums"
                style={{
                  color:
                    metric === 'temp' && subValue
                      ? '#38bdf8'
                      : 'var(--text-muted)',
                }}
              >
                {subValue}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
