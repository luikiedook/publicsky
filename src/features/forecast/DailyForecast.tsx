import { ChevronRight, Droplets, Share2, Sunrise, Sunset, Sun, Wind } from 'lucide-react';
import { getMoonPhaseForLocalIso } from '../../../shared/moon';
import type { DailyPoint, HourlyPoint, UnitSystem } from '../../../shared/types';
import { MoonPhaseGraphic } from '../../components/MoonPhaseGraphic';
import { WeatherIcon } from '../../components/WeatherIcon';
import {
  formatClockTime,
  formatDayName,
  formatHourLabel,
  formatPrecipAmount,
  formatTemp,
  formatWind,
  tempToColor,
} from '../../lib/format';

interface DailyForecastProps {
  daily: DailyPoint[];
  currentTempF?: number;
  units: UnitSystem;
  latitude?: number;
  highlightedDayDate?: string | null;
  onShareDay?: (day: DailyPoint, dayIndex: number) => void;
  onSelectHour?: (hours: HourlyPoint[], index: number) => void;
}

/**
 * Signature Dark Sky 7-day forecast with proportional color-coded temperature range bars
 * and accessible native <details>/<summary> expandable rows.
 */
export function DailyForecast({
  daily,
  currentTempF,
  units,
  latitude,
  highlightedDayDate = null,
  onShareDay,
  onSelectHour,
}: DailyForecastProps) {
  if (daily.length === 0) return null;

  const weekMin = Math.min(...daily.map((d) => d.tempLowF));
  const weekMax = Math.max(...daily.map((d) => d.tempHighF));
  const weekSpan = Math.max(1, weekMax - weekMin);

  return (
    <section id="weekly-section" aria-labelledby="weekly-heading" className="ps-card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="weekly-heading" className="text-sm font-semibold tracking-tight">
          7-Day Forecast
        </h2>
        <span className="text-2xs" style={{ color: 'var(--text-muted)' }}>
          Tap any day for hourly details
        </span>
      </div>

      <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
        {daily.map((day, idx) => {
          const leftPct = ((day.tempLowF - weekMin) / weekSpan) * 100;
          const widthPct = Math.max(8, ((day.tempHighF - day.tempLowF) / weekSpan) * 100);
          const lowColor = tempToColor(day.tempLowF);
          const highColor = tempToColor(day.tempHighF);
          const midColor = tempToColor((day.tempLowF + day.tempHighF) / 2);
          const dayMoon = getMoonPhaseForLocalIso(day.date);

          const isHighlighted = highlightedDayDate === day.date;

          return (
            <details
              key={day.date}
              id={`day-${day.date}`}
              className="ps-day-details group py-1"
              style={{
                borderColor: 'var(--border-hairline)',
                ...(isHighlighted
                  ? {
                      backgroundColor: 'var(--accent-soft)',
                      borderRadius: '0.875rem',
                      paddingInline: '0.375rem',
                    }
                  : {}),
              }}
              open={idx === 0 || isHighlighted}
            >
              <summary className="flex items-center gap-2.5 rounded-xl px-1.5 py-2.5 transition-colors hover:bg-current/5">
                <ChevronRight
                  size={15}
                  className="ps-day-chevron shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                  aria-hidden="true"
                />

                <span className="min-w-[3.4rem] shrink-0 text-sm font-medium">
                  {formatDayName(day.date, idx)}
                </span>

                <div className="flex min-w-[3.75rem] shrink-0 items-center gap-1.5">
                  <WeatherIcon icon={day.icon} size={20} className="shrink-0" />
                  {day.precipProb >= 15 && (
                    <span className="text-2xs font-semibold tabular-nums text-sky-400">
                      {day.precipProb}%
                    </span>
                  )}
                </div>

                <span
                  className="min-w-[2.5rem] shrink-0 text-right text-sm tabular-nums"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {formatTemp(day.tempLowF, units)}
                </span>

                {/* Dark Sky proportional temperature bar + live "Now" marker dot on Today */}
                <div className="relative mx-1.5 h-2 flex-1 min-w-[2.25rem]">
                  <div className="relative h-full w-full overflow-hidden rounded-full bg-current/10">
                    <div
                      className="absolute top-0 h-full rounded-full"
                      style={{
                        left: `${leftPct.toFixed(1)}%`,
                        width: `${Math.min(100 - leftPct, widthPct).toFixed(1)}%`,
                        background: `linear-gradient(90deg, ${lowColor}, ${midColor}, ${highColor})`,
                      }}
                    />
                  </div>
                  {idx === 0 && currentTempF !== undefined && Number.isFinite(currentTempF) && (
                    <span
                      aria-hidden="true"
                      title={`Now: ${formatTemp(currentTempF, units)}`}
                      className="pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow"
                      style={{
                        left: `${Math.max(
                          leftPct + 1,
                          Math.min(
                            leftPct + Math.min(100 - leftPct, widthPct) - 1,
                            ((currentTempF - weekMin) / weekSpan) * 100,
                          ),
                        ).toFixed(1)}%`,
                        boxShadow: '0 0 0 2px rgba(15, 23, 42, 0.82), 0 1px 3px rgba(0, 0, 0, 0.35)',
                      }}
                    />
                  )}
                </div>

                <span className="min-w-[2.5rem] shrink-0 text-right text-sm font-semibold tabular-nums">
                  {formatTemp(day.tempHighF, units)}
                </span>
              </summary>

              <div className="px-2 pb-3 pt-1 sm:px-4">
                <div className="flex items-start justify-between gap-3">
                  <p
                    className="text-xs leading-relaxed"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {day.summary}
                  </p>
                  {onShareDay && (
                    <button
                      type="button"
                      onClick={() => onShareDay(day, idx)}
                      aria-label={`Share ${formatDayName(day.date, idx)} forecast card`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-2xs font-semibold transition-opacity hover:opacity-85"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent)',
                      }}
                    >
                      <Share2 size={11} aria-hidden="true" />
                      <span>Share {formatDayName(day.date, idx)}</span>
                    </button>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap gap-2 text-2xs tabular-nums">
                  <span
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1"
                    style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
                  >
                    <Droplets size={12} className="text-sky-400" aria-hidden="true" />
                    Precip: {formatPrecipAmount(day.precipIn, units)}
                    {day.snowIn >= 0.1 ? ` (Snow ${formatPrecipAmount(day.snowIn, units)})` : ''}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1"
                    style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
                  >
                    <Wind size={12} className="text-teal-400" aria-hidden="true" />
                    Max {formatWind(day.windMaxMph, units)}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1"
                    style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
                  >
                    <Sun size={12} className="text-amber-400" aria-hidden="true" />
                    UV {Math.round(day.uvMax)}
                  </span>
                  {day.sunrise && (
                    <span
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1"
                      style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
                    >
                      <Sunrise size={12} className="text-amber-300" aria-hidden="true" />
                      {formatClockTime(day.sunrise)}
                    </span>
                  )}
                  {day.sunset && (
                    <span
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1"
                      style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
                    >
                      <Sunset size={12} className="text-orange-400" aria-hidden="true" />
                      {formatClockTime(day.sunset)}
                    </span>
                  )}
                  <span
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1"
                    style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
                  >
                    <MoonPhaseGraphic
                      phase={dayMoon.phase}
                      size={14}
                      southernHemisphere={latitude !== undefined && latitude < 0}
                      showGlow={false}
                    />
                    <span>
                      {dayMoon.phaseName} ({dayMoon.illuminationPct}%)
                    </span>
                  </span>
                </div>

                {day.hourly.length > 0 && (
                  <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
                    {day.hourly
                      .filter((_, hIdx) => (day.hourly.length > 14 ? hIdx % 2 === 0 : true))
                      .map((h) => {
                        const fullIdx = day.hourly.indexOf(h);
                        return (
                          <button
                            key={h.time}
                            type="button"
                            onClick={() => onSelectHour?.(day.hourly, fullIdx >= 0 ? fullIdx : 0)}
                            aria-label={`View ${formatDayName(day.date, idx)} ${formatHourLabel(h.time, 1)} forecast details`}
                            className="flex min-w-[3.5rem] shrink-0 cursor-pointer flex-col items-center rounded-lg px-1.5 py-1.5 text-center transition-all hover:brightness-110 active:scale-[0.97]"
                            style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
                          >
                            <span
                              className="text-3xs tabular-nums"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {formatHourLabel(h.time, 1)}
                            </span>
                            <WeatherIcon
                              icon={h.icon}
                              size={15}
                              moonPhase={
                                h.icon === 'clear-night' || h.icon === 'partly-cloudy-night'
                                  ? dayMoon.phase
                                  : undefined
                              }
                              latitude={latitude}
                              className="my-1"
                            />
                            <span className="text-xs font-semibold tabular-nums">
                              {formatTemp(h.tempF, units)}
                            </span>
                            {h.precipProb >= 15 && (
                              <span className="text-3xs tabular-nums text-sky-400">
                                {h.precipProb}%
                              </span>
                            )}
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
