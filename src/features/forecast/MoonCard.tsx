import { useMemo, useState } from 'react';
import { ChevronRight, Compass, Moon, Sparkles } from 'lucide-react';
import {
  getMoonPhase,
  getMoonRiseSet,
  getUpcomingMoonPhases,
  SYNODIC_MONTH_DAYS,
} from '../../../shared/moon';
import type { ForecastResponse, UnitSystem } from '../../../shared/types';
import { ModalDialog } from '../../components/ModalDialog';
import { MoonPhaseGraphic } from '../../components/MoonPhaseGraphic';

interface MoonCardProps {
  forecast: ForecastResponse;
  units: UnitSystem;
}

function formatTimeInZone(date: Date | null, timezone: string): string {
  if (!date) return '—';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
}

function formatShortDateInZone(date: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      month: 'short',
      day: 'numeric',
    }).format(date);
  } catch {
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
}

function formatFullDayInZone(date: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(date);
  } catch {
    return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }
}

function formatIsoDateInZone(date: Date, timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback
  }
  return date.toISOString().slice(0, 10);
}

function formatMoonDistance(distanceKm: number, units: UnitSystem): string {
  if (units === 'metric') {
    return `${distanceKm.toLocaleString('en-US')} km`;
  }
  const miles = Math.round(distanceKm * 0.621371);
  return `${miles.toLocaleString('en-US')} mi`;
}

/**
 * Compact, realistic Moon Phase & Lunar Ephemeris card with local moonrise/moonset
 * and a click-to-open interactive 45-day Lunar Cycle Explorer.
 */
export function MoonCard({ forecast, units }: MoonCardProps) {
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [dayOffset, setDayOffset] = useState(0);

  const { lat, lon, timezone, name } = forecast.location;
  const southernHemisphere = lat < 0;
  const todayDateIso = forecast.daily[0]?.date ?? new Date().toISOString().slice(0, 10);

  // Evaluate live lunar state tied to forecast fetch cycle
  const now = useMemo(() => new Date(), [forecast.fetchedAt]);
  const liveMoon = useMemo(() => getMoonPhase(now), [now]);
  const liveRiseSet = useMemo(
    () => getMoonRiseSet(todayDateIso, lat, lon, timezone, now),
    [todayDateIso, lat, lon, timezone, now],
  );
  const upcoming = useMemo(() => getUpcomingMoonPhases(now), [now]);

  const nextFull = upcoming.find((u) => u.phaseId === 'full-moon') ?? upcoming[0];
  const nextNew = upcoming.find((u) => u.phaseId === 'new-moon') ?? upcoming[1];

  // Scrubbed date for the interactive Lunar Cycle Explorer modal
  const scrubbedDate = useMemo(
    () => new Date(now.getTime() + dayOffset * 86_400_000),
    [now, dayOffset],
  );
  const scrubbedMoon = useMemo(() => getMoonPhase(scrubbedDate), [scrubbedDate]);
  const scrubbedRiseSet = useMemo(() => {
    if (!explorerOpen) return liveRiseSet;
    const iso = formatIsoDateInZone(scrubbedDate, timezone);
    return getMoonRiseSet(iso, lat, lon, timezone, scrubbedDate);
  }, [explorerOpen, scrubbedDate, timezone, lat, lon, liveRiseSet]);

  const isPerigee = scrubbedMoon.distanceKm <= 363_500;
  const isApogee = scrubbedMoon.distanceKm >= 404_000;

  return (
    <>
      <section aria-labelledby="moon-heading" className="ps-card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Moon size={16} className="text-indigo-300" aria-hidden="true" />
            <h2 id="moon-heading" className="text-sm font-semibold tracking-tight">
              Moon Phase
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setDayOffset(0);
              setExplorerOpen(true);
            }}
            className="inline-flex items-center gap-0.5 rounded-full px-2.5 py-1 text-2xs font-semibold transition-opacity hover:opacity-85"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent)',
            }}
          >
            <span>Explore cycle</span>
            <ChevronRight size={12} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3.5 flex flex-col gap-4 sm:flex-row sm:items-center">
          {/* Realistic lunar disc in a subtle deep-night dome */}
          <button
            type="button"
            onClick={() => {
              setDayOffset(0);
              setExplorerOpen(true);
            }}
            aria-label={`Explore lunar cycle. Currently ${liveMoon.phaseName}, ${liveMoon.illuminationPct}% illuminated.`}
            className="group relative mx-auto flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl transition-transform hover:scale-[1.03] sm:mx-0"
            style={{
              background:
                'radial-gradient(circle at 50% 45%, #16223c 0%, #0a1020 75%, #060a14 100%)',
              border: '1px solid rgba(148, 163, 184, 0.22)',
              boxShadow: 'inset 0 0 18px rgba(15, 23, 42, 0.65)',
            }}
          >
            <MoonPhaseGraphic
              phase={liveMoon.phase}
              size={78}
              southernHemisphere={southernHemisphere}
              showGlow
            />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-base font-semibold leading-tight">{liveMoon.phaseName}</p>
                <p
                  className="mt-0.5 text-xs tabular-nums"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {liveMoon.illuminationPct}% illuminated · Day {liveMoon.ageDays} of{' '}
                  {SYNODIC_MONTH_DAYS.toFixed(1)}
                </p>
              </div>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-2xs font-medium tabular-nums"
                style={{
                  backgroundColor: liveRiseSet.isUp
                    ? 'rgba(129, 140, 248, 0.16)'
                    : 'var(--bg-surface-subtle)',
                  color: liveRiseSet.isUp ? '#a5b4fc' : 'var(--text-secondary)',
                }}
              >
                <Compass size={11} aria-hidden="true" />
                {liveRiseSet.isUp
                  ? `Up now (${Math.round(liveRiseSet.altitudeDeg)}°)`
                  : 'Below horizon'}
              </span>
            </div>

            <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <MoonMetricTile
                label="Moonrise"
                value={formatTimeInZone(liveRiseSet.moonrise, timezone)}
              />
              <MoonMetricTile
                label="Moonset"
                value={formatTimeInZone(liveRiseSet.moonset, timezone)}
              />
              <MoonMetricTile
                label="Next Full"
                value={
                  liveMoon.phaseId === 'full-moon'
                    ? 'Tonight'
                    : formatShortDateInZone(nextFull.date, timezone)
                }
              />
              <MoonMetricTile
                label="Next New"
                value={
                  liveMoon.phaseId === 'new-moon'
                    ? 'Tonight'
                    : formatShortDateInZone(nextNew.date, timezone)
                }
              />
            </dl>
          </div>
        </div>
      </section>

      {/* Interactive 45-Day Lunar Cycle Explorer */}
      <ModalDialog
        open={explorerOpen}
        onClose={() => setExplorerOpen(false)}
        title="Lunar Cycle Explorer"
        subtitle={`${name} · Drag the timeline to see accurate moon phases`}
      >
        <div className="space-y-4">
          {/* Starfield showcase stage */}
          <div
            className="relative flex flex-col items-center overflow-hidden rounded-2xl px-4 py-6 text-center text-slate-100"
            style={{
              background:
                'radial-gradient(circle at 50% 42%, #182544 0%, #0b1224 68%, #060a14 100%)',
              border: '1px solid rgba(148, 163, 184, 0.2)',
            }}
          >
            <MoonPhaseGraphic
              phase={scrubbedMoon.phase}
              size={146}
              southernHemisphere={southernHemisphere}
              showGlow
              title={`${scrubbedMoon.phaseName}, ${scrubbedMoon.illuminationPct}% illuminated`}
            />

            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <span className="text-lg font-semibold text-white">{scrubbedMoon.phaseName}</span>
              {isPerigee && scrubbedMoon.phaseId === 'full-moon' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2 py-0.5 text-3xs font-semibold text-amber-200">
                  <Sparkles size={10} aria-hidden="true" /> Supermoon
                </span>
              )}
              {isPerigee && scrubbedMoon.phaseId !== 'full-moon' && (
                <span className="rounded-full bg-sky-400/20 px-2 py-0.5 text-3xs font-semibold text-sky-200">
                  Near Perigee
                </span>
              )}
              {isApogee && (
                <span className="rounded-full bg-slate-400/20 px-2 py-0.5 text-3xs font-semibold text-slate-300">
                  Near Apogee
                </span>
              )}
            </div>

            <p className="mt-1 text-xs tabular-nums text-slate-300">
              {dayOffset === 0
                ? `Today · ${formatFullDayInZone(scrubbedDate, timezone)}`
                : `${formatFullDayInZone(scrubbedDate, timezone)} (${dayOffset > 0 ? `+${dayOffset}d` : `${dayOffset}d`})`}
            </p>
            <p className="mt-0.5 text-2xs tabular-nums text-slate-400">
              {(scrubbedMoon.illumination * 100).toFixed(1)}% illuminated · Lunar day{' '}
              {scrubbedMoon.ageDays} · {formatMoonDistance(scrubbedMoon.distanceKm, units)}
            </p>
          </div>

          {/* Interactive day scrubber (-15 to +30 days) */}
          <div
            className="rounded-2xl p-3.5"
            style={{
              backgroundColor: 'var(--bg-surface-subtle)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div className="flex items-center justify-between gap-2 text-2xs font-medium">
              <span style={{ color: 'var(--text-secondary)' }}>Scrub Lunar Cycle</span>
              {dayOffset !== 0 && (
                <button
                  type="button"
                  onClick={() => setDayOffset(0)}
                  className="font-semibold hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  Reset to Today
                </button>
              )}
            </div>
            <input
              type="range"
              min={-15}
              max={30}
              step={1}
              value={dayOffset}
              onChange={(e) => setDayOffset(Number(e.target.value))}
              aria-label="Select days from today in the lunar cycle"
              className="ps-range mt-2.5 w-full"
            />
            <div
              className="mt-1 flex items-center justify-between text-3xs tabular-nums"
              style={{ color: 'var(--text-muted)' }}
            >
              <span>-15 days</span>
              <span>Today</span>
              <span>+15 days</span>
              <span>+30 days</span>
            </div>
          </div>

          {/* Selected date rise/set + distance metrics */}
          <dl className="grid grid-cols-3 gap-2">
            <MoonMetricTile
              label="Moonrise"
              value={formatTimeInZone(scrubbedRiseSet.moonrise, timezone)}
            />
            <MoonMetricTile
              label="Moonset"
              value={formatTimeInZone(scrubbedRiseSet.moonset, timezone)}
            />
            <MoonMetricTile
              label="Distance"
              value={formatMoonDistance(scrubbedMoon.distanceKm, units)}
            />
          </dl>

          {/* Upcoming 4 primary lunar phases (tappable to jump scrubber!) */}
          <div>
            <h3
              className="mb-2 text-2xs font-semibold uppercase tracking-wide"
              style={{ color: 'var(--text-secondary)' }}
            >
              Upcoming Phases
            </h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {upcoming.map((m) => {
                const phaseVal =
                  m.phaseId === 'new-moon'
                    ? 0
                    : m.phaseId === 'first-quarter'
                      ? 0.25
                      : m.phaseId === 'full-moon'
                        ? 0.5
                        : 0.75;
                return (
                  <button
                    key={m.phaseId}
                    type="button"
                    onClick={() =>
                      setDayOffset(
                        Math.max(-15, Math.min(30, Math.round((m.date.getTime() - now.getTime()) / 86_400_000))),
                      )
                    }
                    className="flex flex-col items-center rounded-xl px-2.5 py-2.5 text-center transition-opacity hover:opacity-85"
                    style={{
                      backgroundColor: 'var(--bg-surface-subtle)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <MoonPhaseGraphic
                      phase={phaseVal}
                      size={30}
                      southernHemisphere={southernHemisphere}
                      showGlow={false}
                    />
                    <span className="mt-1.5 text-2xs font-semibold leading-tight">{m.label}</span>
                    <span
                      className="mt-0.5 text-3xs tabular-nums"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {formatShortDateInZone(m.date, timezone)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </ModalDialog>
    </>
  );
}

function MoonMetricTile({ label, value }: { label: string; value: string }) {
  return (
    <div
      className="rounded-xl px-2.5 py-2"
      style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
    >
      <dt className="text-3xs font-medium" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </dt>
      <dd className="mt-0.5 truncate text-xs font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
