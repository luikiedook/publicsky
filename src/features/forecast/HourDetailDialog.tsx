import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, Droplets, Share2 } from 'lucide-react';
import { getMoonPhaseForLocalIso } from '../../../shared/moon';
import type { HourlyPoint, UnitSystem } from '../../../shared/types';
import { compassDirection } from '../../../shared/weatherCodes';
import { ModalDialog } from '../../components/ModalDialog';
import { WeatherIcon } from '../../components/WeatherIcon';
import {
  formatHourLabel,
  formatHourWithWeekday,
  formatMonthDay,
  formatPrecipAmount,
  formatTemp,
  formatTempDelta,
  formatUvCategory,
  formatWind,
} from '../../lib/format';

interface HourDetailDialogProps {
  open: boolean;
  onClose: () => void;
  locationName: string;
  latitude?: number;
  currentTempF: number;
  hours: HourlyPoint[];
  selectedIndex: number;
  onSelectIndex: (nextIndex: number) => void;
  units: UnitSystem;
  onShareHour: (hour: HourlyPoint, surroundingHours: HourlyPoint[]) => void;
}

/**
 * Focused hour-by-hour forecast breakdown sheet triggered by tapping any hour
 * in the 36-hour timeline or an expanded 7-day row.
 */
export function HourDetailDialog({
  open,
  onClose,
  locationName,
  latitude,
  currentTempF,
  hours,
  selectedIndex,
  onSelectIndex,
  units,
  onShareHour,
}: HourDetailDialogProps) {
  const safeIndex = Math.max(0, Math.min(selectedIndex, Math.max(0, hours.length - 1)));
  const hour = hours[safeIndex] ?? null;
  const hasPrev = safeIndex > 0;
  const hasNext = safeIndex < hours.length - 1;

  useEffect(() => {
    if (!open || !hour) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && safeIndex > 0) {
        e.preventDefault();
        onSelectIndex(safeIndex - 1);
      } else if (e.key === 'ArrowRight' && safeIndex < hours.length - 1) {
        e.preventDefault();
        onSelectIndex(safeIndex + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, hour, safeIndex, hours.length, onSelectIndex]);

  if (!hour) {
    return (
      <ModalDialog open={open} onClose={onClose} title="Hourly Forecast">
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          No hourly data selected.
        </p>
      </ModalDialog>
    );
  }

  const title = formatHourWithWeekday(hour.time);
  const subtitle = `${locationName} · ${formatMonthDay(hour.time.slice(0, 10))}`;
  const diffF = hour.tempF - currentTempF;
  const windDir = compassDirection(hour.windDirDeg);
  const windValue = `${windDir ? `${windDir} ` : ''}${formatWind(hour.windSpeedMph, units)}`;
  const showGusts =
    hour.windGustMph !== null && hour.windGustMph > hour.windSpeedMph + 1;

  const precipAmountText =
    hour.snowIn >= 0.1
      ? `${formatPrecipAmount(hour.snowIn, units)} snow`
      : hour.precipIn >= 0.01
        ? formatPrecipAmount(hour.precipIn, units)
        : null;

  const isNightMoon = hour.icon === 'clear-night' || hour.icon === 'partly-cloudy-night';
  const hourMoon = isNightMoon ? getMoonPhaseForLocalIso(hour.time) : null;

  const detailRows: Array<{ label: string; value: string; tone?: string }> = [
    { label: 'Feels Like', value: formatTemp(hour.feelsLikeF, units) },
    {
      label: 'Precipitation',
      value: precipAmountText ? `${hour.precipProb}% · ${precipAmountText}` : `${hour.precipProb}%`,
      tone: hour.precipProb >= 30 ? '#38bdf8' : undefined,
    },
    { label: 'Humidity', value: `${Math.round(hour.humidity)}%` },
    { label: 'Wind', value: windValue },
    ...(showGusts
      ? [{ label: 'Wind Gusts', value: formatWind(hour.windGustMph, units) }]
      : []),
    { label: 'Dew Point', value: formatTemp(hour.dewPointF, units) },
    { label: 'Cloud Cover', value: `${Math.round(hour.cloudCover)}%` },
    {
      label: 'UV Index',
      value: `${Math.round(hour.uvIndex)} (${formatUvCategory(hour.uvIndex)})`,
    },
    ...(hourMoon
      ? [
          {
            label: 'Moon Phase',
            value: `${hourMoon.phaseName} (${hourMoon.illuminationPct}%)`,
          },
        ]
      : []),
  ];

  const handleShareClick = () => {
    const start = Math.max(0, Math.min(safeIndex - 2, Math.max(0, hours.length - 5)));
    const surrounding = hours.slice(start, start + 5);
    onShareHour(hour, surrounding);
  };

  return (
    <ModalDialog open={open} onClose={onClose} title={title} subtitle={subtitle}>
      <div className="space-y-4">
        {/* Centered hero block */}
        <div
          className="flex flex-col items-center rounded-2xl px-4 py-5 text-center"
          style={{
            backgroundColor: 'var(--bg-surface-subtle)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex items-center justify-center gap-4">
            <WeatherIcon
              icon={hour.icon}
              size={52}
              moonPhase={hourMoon?.phase}
              latitude={latitude}
              className="shrink-0"
            />
            <span className="text-5xl font-light tracking-tight tabular-nums leading-none">
              {formatTemp(hour.tempF, units)}
            </span>
          </div>

          <p className="mt-2.5 text-base font-semibold">{hour.condition}</p>

          <div
            className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs tabular-nums"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="inline-flex items-center gap-1">
              <Droplets
                size={13}
                className={hour.precipProb >= 20 ? 'text-sky-400' : ''}
                aria-hidden="true"
              />
              Precipitation: {hour.precipProb}%
              {precipAmountText ? ` (${precipAmountText})` : ''}
            </span>
            {Math.abs(diffF) >= 2 && (
              <span style={{ color: 'var(--text-muted)' }}>
                · {formatTempDelta(diffF, units)} {diffF > 0 ? 'warmer' : 'cooler'} than now
              </span>
            )}
          </div>
        </div>

        {/* Clean scannable atmospheric detail rows */}
        <dl
          className="divide-y rounded-2xl px-4 py-1"
          style={{
            backgroundColor: 'var(--bg-surface-subtle)',
            border: '1px solid var(--border-hairline)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          {detailRows.map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-4 py-2.5 text-sm"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <dt style={{ color: 'var(--text-secondary)' }}>{row.label}</dt>
              <dd
                className="font-semibold tabular-nums text-right"
                style={{ color: row.tone ?? 'var(--text-primary)' }}
              >
                {row.value}
              </dd>
            </div>
          ))}
        </dl>

        {/* Bottom hour-stepping + primary Share button */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={!hasPrev}
            onClick={() => onSelectIndex(safeIndex - 1)}
            aria-label={
              hasPrev
                ? `Previous hour: ${formatHourLabel(hours[safeIndex - 1].time, 1)}`
                : 'No earlier hour'
            }
            className="inline-flex items-center gap-1 rounded-xl px-3 py-2.5 text-xs font-semibold tabular-nums transition-opacity hover:opacity-85 disabled:opacity-35"
            style={{
              backgroundColor: 'var(--bg-surface-subtle)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <ChevronLeft size={15} aria-hidden="true" />
            <span>{hasPrev ? formatHourLabel(hours[safeIndex - 1].time, 1) : 'Prev'}</span>
          </button>

          <button
            type="button"
            onClick={handleShareClick}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-950 transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Share2 size={15} aria-hidden="true" />
            <span>Share This Hour</span>
          </button>

          <button
            type="button"
            disabled={!hasNext}
            onClick={() => onSelectIndex(safeIndex + 1)}
            aria-label={
              hasNext
                ? `Next hour: ${formatHourLabel(hours[safeIndex + 1].time, 1)}`
                : 'No later hour'
            }
            className="inline-flex items-center gap-1 rounded-xl px-3 py-2.5 text-xs font-semibold tabular-nums transition-opacity hover:opacity-85 disabled:opacity-35"
            style={{
              backgroundColor: 'var(--bg-surface-subtle)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <span>{hasNext ? formatHourLabel(hours[safeIndex + 1].time, 1) : 'Next'}</span>
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
