import { useEffect, useId, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Droplets,
  History,
  Loader2,
  Minus,
  Sunrise,
  Sunset,
  Wind,
} from 'lucide-react';
import { getMoonPhaseForLocalIso } from '../../../shared/moon';
import type {
  ForecastResponse,
  HistoryResponse,
  SavedLocation,
  UnitSystem,
} from '../../../shared/types';
import { MoonPhaseGraphic } from '../../components/MoonPhaseGraphic';
import { WeatherIcon } from '../../components/WeatherIcon';
import { fetchHistory } from '../../lib/api';
import {
  formatClockTime,
  formatElapsedSinceDate,
  formatFullDate,
  formatHourLabel,
  formatPrecipAmount,
  formatPrecipDelta,
  formatTemp,
  formatTempDelta,
  formatWind,
  formatWindDelta,
  tempToColor,
} from '../../lib/format';

interface TimeMachineViewProps {
  location: SavedLocation;
  locationLabel: string;
  forecast: ForecastResponse;
  units: UnitSystem;
}

function daysAgoIso(days: number): string {
  const dt = new Date(Date.now() - days * 86_400_000);
  return dt.toISOString().slice(0, 10);
}

function yearsAgoIso(years: number): string {
  const dt = new Date();
  dt.setFullYear(dt.getFullYear() - years);
  return dt.toISOString().slice(0, 10);
}

export function TimeMachineView({
  location,
  locationLabel,
  forecast,
  units,
}: TimeMachineViewProps) {
  // ERA5 archive is consistently complete through ~3 days ago; allow up to yesterday
  const maxDate = useMemo(() => daysAgoIso(1), []);
  const [selectedDate, setSelectedDate] = useState<string>(() => yearsAgoIso(1));
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dateInputId = useId();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchHistory(location.lat, location.lon, selectedDate, locationLabel, controller.signal)
      .then((res) => {
        setHistory(res);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load historical weather');
        setHistory(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [location.lat, location.lon, locationLabel, selectedDate]);

  const presets = useMemo(
    () => [
      { label: '1 yr ago', date: yearsAgoIso(1) },
      { label: '5 yrs ago', date: yearsAgoIso(5) },
      { label: '10 yrs ago', date: yearsAgoIso(10) },
      { label: '25 yrs ago', date: yearsAgoIso(25) },
      { label: '1970', date: '1970-07-04' },
    ],
    [],
  );

  // Current local hour (0..23) and local YYYY-MM-DD from the active location's live forecast
  const todayForecast = forecast.daily[0] ?? null;
  const todayDateIso =
    todayForecast?.date || forecast.current.time.slice(0, 10) || new Date().toISOString().slice(0, 10);
  const currentLocalHour = Number(forecast.current.time.slice(11, 13));
  const validCurrentHour =
    Number.isFinite(currentLocalHour) && currentLocalHour >= 0 && currentLocalHour <= 23
      ? currentLocalHour
      : null;

  const matchingHistHour = useMemo(() => {
    if (!history || validCurrentHour === null) return null;
    return (
      history.hourly.find((h) => Number(h.time.slice(11, 13)) === validCurrentHour) ?? null
    );
  }, [history, validCurrentHour]);

  const elapsedLabel = history ? formatElapsedSinceDate(history.date, todayDateIso) : '';
  const historyMoon = useMemo(
    () => (history ? getMoonPhaseForLocalIso(history.date) : null),
    [history],
  );

  return (
    <section aria-label="Time Machine historical weather" className="space-y-4">
      {/* Date selector card */}
      <div className="ps-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <History size={20} style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold tracking-tight">Time Machine</h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Inspect historical hourly weather for {locationLabel} back to 1940
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor={dateInputId} className="sr-only">
              Historical date
            </label>
            <div className="relative flex items-center">
              <Calendar
                size={15}
                className="pointer-events-none absolute left-3"
                style={{ color: 'var(--text-secondary)' }}
                aria-hidden="true"
              />
              <input
                id={dateInputId}
                type="date"
                min="1940-01-01"
                max={maxDate}
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                className="rounded-xl py-2 pl-9 pr-3 text-base font-medium tabular-nums"
                style={{
                  backgroundColor: 'var(--bg-surface-subtle)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>
        </div>

        {/* Quick presets */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {presets.map((p) => {
            const active = selectedDate === p.date;
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => setSelectedDate(p.date)}
                className="rounded-full px-3 py-1 text-xs font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface-subtle)',
                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  border: active ? '1px solid var(--accent)' : '1px solid transparent',
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {loading && (
        <div
          className="ps-card flex items-center justify-center gap-2.5 p-10 text-sm"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Loader2 size={18} className="animate-spin" aria-hidden="true" />
          <span>Loading historical archive for {formatFullDate(selectedDate)}…</span>
        </div>
      )}

      {!loading && error && (
        <div className="ps-card p-6 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
          <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
            {error}
          </p>
          <p className="mt-1 text-xs">
            Note: ERA5 reanalysis takes ~2–5 days to publish the most recent days. Try an earlier
            date.
          </p>
        </div>
      )}

      {!loading && history && (
        <>
          {/* Historical day summary */}
          <div className="ps-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <WeatherIcon icon={history.summary.icon} size={48} className="shrink-0" />
                <div>
                  <p
                    className="text-xs font-medium uppercase tracking-wide"
                    style={{ color: 'var(--accent)' }}
                  >
                    {formatFullDate(history.date)}
                  </p>
                  <div className="mt-1 flex items-baseline gap-3 tabular-nums">
                    <span className="text-4xl font-light tracking-tight">
                      {formatTemp(history.summary.tempHighF, units)}
                    </span>
                    <span className="text-xl font-light" style={{ color: 'var(--text-secondary)' }}>
                      / {formatTemp(history.summary.tempLowF, units)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium">{history.summary.condition}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {elapsedLabel && (
                  <span
                    className="rounded-full px-2.5 py-1 text-2xs font-semibold"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent)',
                    }}
                  >
                    {elapsedLabel}
                  </span>
                )}
                <span
                  className="rounded-full px-2.5 py-1 text-2xs font-medium"
                  style={{
                    backgroundColor: 'var(--bg-surface-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {history.dataset}
                </span>
              </div>
            </div>

            <dl
              className="mt-4 grid grid-cols-2 gap-2.5 pt-4 sm:grid-cols-3 lg:grid-cols-6"
              style={{ borderTop: '1px solid var(--border-hairline)' }}
            >
              <SummaryChip label="Daily Mean" value={formatTemp(history.summary.tempMeanF, units)} />
              <SummaryChip
                icon={<Droplets size={13} className="text-sky-400" aria-hidden="true" />}
                label="Total Precip"
                value={formatPrecipAmount(history.summary.precipIn, units)}
              />
              <SummaryChip
                icon={<Wind size={13} className="text-teal-400" aria-hidden="true" />}
                label="Max Wind"
                value={formatWind(history.summary.windMaxMph, units)}
              />
              <SummaryChip
                icon={<Sunrise size={13} className="text-amber-300" aria-hidden="true" />}
                label="Sunrise"
                value={formatClockTime(history.summary.sunrise)}
              />
              <SummaryChip
                icon={<Sunset size={13} className="text-orange-400" aria-hidden="true" />}
                label="Sunset"
                value={formatClockTime(history.summary.sunset)}
              />
              {historyMoon && (
                <SummaryChip
                  icon={
                    <MoonPhaseGraphic
                      phase={historyMoon.phase}
                      size={15}
                      southernHemisphere={location.lat < 0}
                      showGlow={false}
                    />
                  }
                  label={`Moon (${historyMoon.illuminationPct}%)`}
                  value={historyMoon.phaseName}
                />
              )}
            </dl>
          </div>

          {/* Delta comparison: Now / Today vs. Selected Historical Date */}
          <DeltaComparisonCard
            forecast={forecast}
            history={history}
            matchingHistHour={matchingHistHour}
            units={units}
          />

          {/* 24-hour historical SVG temperature + precip curve with live "Now" reference */}
          <HistoryHourlyChart
            history={history}
            currentTempF={forecast.current.tempF}
            currentHour={validCurrentHour}
            units={units}
          />

          {/* Hour-by-hour strip */}
          <div className="ps-card p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">24-Hour Breakdown</h3>
              {validCurrentHour !== null && (
                <span className="text-2xs" style={{ color: 'var(--text-muted)' }}>
                  Highlighted = same hour as now
                </span>
              )}
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-2" tabIndex={0}>
              {history.hourly.map((h) => {
                const hr = Number(h.time.slice(11, 13));
                const isSameHour = validCurrentHour !== null && hr === validCurrentHour;
                return (
                  <div
                    key={h.time}
                    className="flex min-w-[4.5rem] shrink-0 flex-col items-center rounded-xl px-2 py-2.5 text-center"
                    style={{
                      backgroundColor: isSameHour
                        ? 'var(--accent-soft)'
                        : 'var(--bg-surface-subtle)',
                      border: isSameHour ? '1px solid var(--accent)' : '1px solid transparent',
                    }}
                  >
                    <span
                      className="text-2xs font-medium tabular-nums"
                      style={{ color: isSameHour ? 'var(--accent)' : 'var(--text-secondary)' }}
                    >
                      {formatHourLabel(h.time, 1)}
                    </span>
                    <WeatherIcon icon={h.icon} size={18} className="my-1.5" />
                    <span className="text-xs font-semibold tabular-nums">
                      {formatTemp(h.tempF, units)}
                    </span>
                    <span className="mt-0.5 text-3xs tabular-nums text-sky-400">
                      {h.precipIn >= 0.01 ? formatPrecipAmount(h.precipIn, units) : '—'}
                    </span>
                    <span
                      className="mt-0.5 text-3xs tabular-nums"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {formatWind(h.windSpeedMph, units)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function DeltaComparisonCard({
  forecast,
  history,
  matchingHistHour,
  units,
}: {
  forecast: ForecastResponse;
  history: HistoryResponse;
  matchingHistHour: HistoryResponse['hourly'][number] | null;
  units: UnitSystem;
}) {
  const today = forecast.daily[0];
  if (!today) return null;

  const nowDeltaF = matchingHistHour ? forecast.current.tempF - matchingHistHour.tempF : null;
  const highDeltaF = today.tempHighF - history.summary.tempHighF;
  const lowDeltaF = today.tempLowF - history.summary.tempLowF;
  const precipDeltaIn = today.precipIn - history.summary.precipIn;
  const windDeltaMph = today.windMaxMph - history.summary.windMaxMph;

  const hourLabel = matchingHistHour ? formatHourLabel(matchingHistHour.time, 1) : 'Now';

  return (
    <section aria-label="Comparison with today" className="ps-card p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold tracking-tight">
          Today vs. {history.date}
        </h3>
        <span className="text-2xs" style={{ color: 'var(--text-muted)' }}>
          Positive = higher today than on {history.date}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        {nowDeltaF !== null && matchingHistHour && (
          <DeltaTile
            label={`This Hour (${hourLabel})`}
            deltaText={formatTempDelta(nowDeltaF, units)}
            direction={Math.round(nowDeltaF) > 0 ? 'up' : Math.round(nowDeltaF) < 0 ? 'down' : 'flat'}
            tone={Math.round(nowDeltaF) > 0 ? 'warm' : Math.round(nowDeltaF) < 0 ? 'cool' : 'neutral'}
            qualifier={
              Math.round(nowDeltaF) > 0
                ? 'warmer now'
                : Math.round(nowDeltaF) < 0
                  ? 'cooler now'
                  : 'same temp'
            }
            comparison={`${formatTemp(forecast.current.tempF, units)} now vs ${formatTemp(matchingHistHour.tempF, units)}`}
          />
        )}

        <DeltaTile
          label="Daily High"
          deltaText={formatTempDelta(highDeltaF, units)}
          direction={Math.round(highDeltaF) > 0 ? 'up' : Math.round(highDeltaF) < 0 ? 'down' : 'flat'}
          tone={Math.round(highDeltaF) > 0 ? 'warm' : Math.round(highDeltaF) < 0 ? 'cool' : 'neutral'}
          qualifier={
            Math.round(highDeltaF) > 0
              ? 'warmer today'
              : Math.round(highDeltaF) < 0
                ? 'cooler today'
                : 'same high'
          }
          comparison={`${formatTemp(today.tempHighF, units)} vs ${formatTemp(history.summary.tempHighF, units)}`}
        />

        <DeltaTile
          label="Daily Low"
          deltaText={formatTempDelta(lowDeltaF, units)}
          direction={Math.round(lowDeltaF) > 0 ? 'up' : Math.round(lowDeltaF) < 0 ? 'down' : 'flat'}
          tone={Math.round(lowDeltaF) > 0 ? 'warm' : Math.round(lowDeltaF) < 0 ? 'cool' : 'neutral'}
          qualifier={
            Math.round(lowDeltaF) > 0
              ? 'warmer today'
              : Math.round(lowDeltaF) < 0
                ? 'cooler today'
                : 'same low'
          }
          comparison={`${formatTemp(today.tempLowF, units)} vs ${formatTemp(history.summary.tempLowF, units)}`}
        />

        <DeltaTile
          label="Precipitation"
          deltaText={formatPrecipDelta(precipDeltaIn, units)}
          direction={precipDeltaIn >= 0.01 ? 'up' : precipDeltaIn <= -0.01 ? 'down' : 'flat'}
          tone={precipDeltaIn >= 0.01 ? 'cool' : precipDeltaIn <= -0.01 ? 'warm' : 'neutral'}
          qualifier={
            precipDeltaIn >= 0.01
              ? 'wetter today'
              : precipDeltaIn <= -0.01
                ? 'drier today'
                : 'same precip'
          }
          comparison={`${formatPrecipAmount(today.precipIn, units)} vs ${formatPrecipAmount(history.summary.precipIn, units)}`}
        />

        <DeltaTile
          label="Max Wind"
          deltaText={formatWindDelta(windDeltaMph, units)}
          direction={Math.round(windDeltaMph) > 0 ? 'up' : Math.round(windDeltaMph) < 0 ? 'down' : 'flat'}
          tone={Math.round(windDeltaMph) !== 0 ? 'neutral-strong' : 'neutral'}
          qualifier={
            Math.round(windDeltaMph) > 0
              ? 'windier today'
              : Math.round(windDeltaMph) < 0
                ? 'calmer today'
                : 'same wind'
          }
          comparison={`${formatWind(today.windMaxMph, units)} vs ${formatWind(history.summary.windMaxMph, units)}`}
        />
      </div>
    </section>
  );
}

function DeltaTile({
  label,
  deltaText,
  direction,
  tone,
  qualifier,
  comparison,
}: {
  label: string;
  deltaText: string;
  direction: 'up' | 'down' | 'flat';
  tone: 'warm' | 'cool' | 'neutral' | 'neutral-strong';
  qualifier: string;
  comparison: string;
}) {
  const accentColor =
    tone === 'warm'
      ? '#fb923c'
      : tone === 'cool'
        ? '#38bdf8'
        : tone === 'neutral-strong'
          ? '#2dd4bf'
          : 'var(--text-secondary)';

  const Icon =
    direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : Minus;

  return (
    <div
      className="rounded-xl px-3 py-2.5"
      style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
    >
      <div className="text-2xs font-medium" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </div>
      <div className="mt-1 flex items-center gap-1 tabular-nums" style={{ color: accentColor }}>
        <Icon size={15} className="shrink-0" aria-hidden="true" />
        <span className="text-base font-bold leading-none">{deltaText}</span>
      </div>
      <div className="mt-1 text-2xs font-medium" style={{ color: 'var(--text-primary)' }}>
        {qualifier}
      </div>
      <div className="mt-0.5 text-3xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
        {comparison}
      </div>
    </div>
  );
}

function SummaryChip({
  icon,
  label,
  value,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div
      className="rounded-xl px-3 py-2"
      style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
    >
      <dt
        className="flex items-center gap-1 text-2xs"
        style={{ color: 'var(--text-secondary)' }}
      >
        {icon}
        <span>{label}</span>
      </dt>
      <dd className="mt-0.5 text-sm font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function HistoryHourlyChart({
  history,
  currentTempF,
  currentHour,
  units,
}: {
  history: HistoryResponse;
  currentTempF: number;
  currentHour: number | null;
  units: UnitSystem;
}) {
  const hrs = history.hourly;
  if (hrs.length < 2) return null;

  const temps = [...hrs.map((h) => h.tempF), currentTempF];
  const minT = Math.min(...temps) - 3;
  const maxT = Math.max(...temps) + 3;
  const spanT = Math.max(4, maxT - minT);
  const maxPrecip = Math.max(0.25, ...hrs.map((h) => h.precipIn));

  const w = 560;
  const h = 164;
  const padL = 38;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const cw = w - padL - padR;
  const ch = h - padT - padB;

  const xFor = (i: number) => padL + (i / (hrs.length - 1)) * cw;
  const yTemp = (tF: number) => padT + ch - ((tF - minT) / spanT) * ch;

  const linePts = hrs
    .map((pt, i) => `${xFor(i).toFixed(1)},${yTemp(pt.tempF).toFixed(1)}`)
    .join(' ');
  const midColor = tempToColor(history.summary.tempMeanF);
  const nowY = yTemp(currentTempF);
  const currentHourIdx =
    currentHour !== null
      ? hrs.findIndex((pt) => Number(pt.time.slice(11, 13)) === currentHour)
      : -1;

  return (
    <div className="ps-card p-4 sm:p-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Temperature &amp; Precipitation Timeline</h3>
        <div
          className="flex flex-wrap items-center gap-3 text-2xs"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: midColor }} />{' '}
            {history.date}
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="h-0.5 w-3 border-t border-dashed"
              style={{ borderColor: 'var(--accent)' }}
            />{' '}
            Now ({formatTemp(currentTempF, units)})
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-sky-400/60" /> Precip
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-auto w-full"
        role="img"
        aria-label={`24-hour temperature and precipitation graph for ${history.date}, compared against current temperature ${formatTemp(currentTempF, units)}`}
      >
        {[minT, (minT + maxT) / 2, maxT].map((val, i) => {
          const y = yTemp(val);
          return (
            <g key={i}>
              <line
                x1={padL}
                x2={w - padR}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity="0.11"
                strokeDasharray="3 4"
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                style={{ fontSize: 'calc(10px * var(--font-scale-display))' }}
                fill="var(--text-muted)"
                className="tabular-nums"
              >
                {formatTemp(val, units)}
              </text>
            </g>
          );
        })}

        {/* Precip bars behind temperature curve */}
        {hrs.map((pt, i) => {
          if (pt.precipIn <= 0.002) return null;
          const barH = Math.max(4, (pt.precipIn / maxPrecip) * (ch * 0.6));
          const barW = Math.max(6, cw / hrs.length - 4);
          return (
            <rect
              key={pt.time}
              x={xFor(i) - barW / 2}
              y={padT + ch - barH}
              width={barW}
              height={barH}
              rx={2}
              fill="#38bdf8"
              fillOpacity="0.38"
            />
          );
        })}

        {/* Dashed reference line for current temperature right now */}
        <line
          x1={padL}
          x2={w - padR}
          y1={nowY}
          y2={nowY}
          stroke="var(--accent)"
          strokeWidth="1.4"
          strokeDasharray="5 4"
          strokeOpacity="0.85"
        />

        <polyline
          points={linePts}
          fill="none"
          stroke={midColor}
          strokeWidth="2.6"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Marker showing exact same hour on historical curve vs current temp */}
        {currentHourIdx >= 0 && (
          <g>
            <line
              x1={xFor(currentHourIdx)}
              x2={xFor(currentHourIdx)}
              y1={nowY}
              y2={yTemp(hrs[currentHourIdx].tempF)}
              stroke="var(--accent)"
              strokeWidth="1.5"
              strokeOpacity="0.65"
            />
            <circle
              cx={xFor(currentHourIdx)}
              cy={yTemp(hrs[currentHourIdx].tempF)}
              r="4"
              fill={midColor}
              stroke="var(--bg-surface)"
              strokeWidth="1.5"
            />
            <circle
              cx={xFor(currentHourIdx)}
              cy={nowY}
              r="4"
              fill="var(--accent)"
              stroke="var(--bg-surface)"
              strokeWidth="1.5"
            />
          </g>
        )}

        {[0, 4, 8, 12, 16, 20, 23].map((idx) => {
          const pt = hrs[idx];
          if (!pt) return null;
          return (
            <text
              key={idx}
              x={xFor(idx)}
              y={h - 6}
              textAnchor={idx === 0 ? 'start' : idx === 23 ? 'end' : 'middle'}
              style={{ fontSize: 'calc(10px * var(--font-scale-display))' }}
              fill="var(--text-secondary)"
              className="tabular-nums"
            >
              {formatHourLabel(pt.time, 1)}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
