import { Check, Radio, Sparkles } from 'lucide-react';
import { buildSkyStory } from '../../../shared/skyStory';
import type {
  ForecastResponse,
  NearbyStationObservation,
  UnitSystem,
} from '../../../shared/types';
import { compassDirection, nwsTextToIcon } from '../../../shared/weatherCodes';
import { ModalDialog } from '../../components/ModalDialog';
import {
  formatPressure,
  formatRelativeAge,
  formatTemp,
  formatTempDelta,
  formatWind,
} from '../../lib/format';

interface NearbyStationsDialogProps {
  open: boolean;
  onClose: () => void;
  forecast: ForecastResponse;
  autoStationId: string | null;
  preferredStationId: string | null;
  onSelectPreferredStation: (stationId: string | null) => void;
  locationName: string;
  units: UnitSystem;
}

function formatDistance(distanceMi: number | null, units: UnitSystem): string | null {
  if (distanceMi === null || !Number.isFinite(distanceMi)) return null;
  if (units === 'metric') {
    const km = distanceMi * 1.60934;
    return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
  }
  return `${distanceMi < 10 ? distanceMi.toFixed(1) : Math.round(distanceMi)} mi`;
}

/**
 * Apply an optional user-pinned nearby NOAA station to `ForecastResponse` when that station
 * is in the current area (`nearbyStations`) and fresh (<= 120 minutes old).
 * Automatically falls back to nearest-fresh when traveling to another area or if a pinned sensor goes offline.
 */
export function applyPreferredStation(
  forecast: ForecastResponse,
  preferredStationId: string | null,
  nowMs = Date.now(),
): ForecastResponse {
  if (!preferredStationId || !forecast.nearbyStations?.length) {
    return forecast;
  }
  const st = forecast.nearbyStations.find((s) => s.stationId === preferredStationId);
  if (!st) return forecast;

  const obsMs = Date.parse(st.observedAt);
  if (!Number.isFinite(obsMs) || nowMs - obsMs > 120 * 60_000) {
    return forecast;
  }

  if (st.stationId === forecast.current.stationId && forecast.current.source === 'nws-station') {
    return forecast;
  }

  const radarActive =
    forecast.nextHour.radarGroundTruth.available &&
    forecast.nextHour.radarGroundTruth.intensity !== 'none' &&
    (forecast.nextHour.radarGroundTruth.dbz ?? 0) >= 25;

  const nextCondition =
    !radarActive && st.condition ? st.condition : forecast.current.condition;
  const nextIcon =
    !radarActive && st.condition
      ? nwsTextToIcon(st.condition, forecast.current.isDay)
      : forecast.current.icon;

  const nextCurrent = {
    ...forecast.current,
    tempF: st.tempF,
    feelsLikeF: st.feelsLikeF ?? st.tempF,
    dewPointF: st.dewPointF ?? forecast.current.dewPointF,
    humidity: st.humidity ?? forecast.current.humidity,
    windSpeedMph: st.windSpeedMph ?? forecast.current.windSpeedMph,
    windGustMph: st.windGustMph ?? forecast.current.windGustMph,
    windDirDeg: st.windDirDeg ?? forecast.current.windDirDeg,
    visibilityMi: st.visibilityMi ?? forecast.current.visibilityMi,
    pressureMb: st.pressureMb ?? forecast.current.pressureMb,
    condition: nextCondition,
    icon: nextIcon,
    stationName: st.stationName,
    stationId: st.stationId,
    observedAt: st.observedAt,
    source: 'nws-station' as const,
  };

  const nextDaily = forecast.daily.map((d, idx) =>
    idx === 0
      ? {
          ...d,
          tempHighF: Math.max(d.tempHighF, st.tempF),
          tempLowF: Math.min(d.tempLowF, st.tempF),
        }
      : d,
  );

  return {
    ...forecast,
    current: nextCurrent,
    daily: nextDaily,
    headline: buildSkyStory(
      {
        current: nextCurrent,
        nextHour: forecast.nextHour,
        hourly: forecast.hourly,
        daily: nextDaily,
      },
      'imperial',
    ),
  };
}

/**
 * Nearby Live NOAA/NWS ASOS/AWOS Stations Sheet:
 * Shows all nearby live observing stations (temperature, distance, freshness, wind, pressure)
 * so microclimate splits (e.g. urban/hillside vs. airport valley) are completely transparent,
 * and allows pinning a preferred local station with automatic travel fallback.
 */
export function NearbyStationsDialog({
  open,
  onClose,
  forecast,
  autoStationId,
  preferredStationId,
  onSelectPreferredStation,
  locationName,
  units,
}: NearbyStationsDialogProps) {
  const stations: NearbyStationObservation[] =
    forecast.nearbyStations && forecast.nearbyStations.length > 0
      ? forecast.nearbyStations
      : forecast.current.stationId
        ? [
            {
              stationId: forecast.current.stationId,
              stationName: forecast.current.stationName ?? forecast.current.stationId,
              distanceMi: null,
              observedAt: forecast.current.observedAt,
              tempF: forecast.current.tempF,
              feelsLikeF: forecast.current.feelsLikeF,
              dewPointF: forecast.current.dewPointF,
              humidity: forecast.current.humidity,
              windSpeedMph: forecast.current.windSpeedMph,
              windGustMph: forecast.current.windGustMph,
              windDirDeg: forecast.current.windDirDeg,
              visibilityMi: forecast.current.visibilityMi,
              pressureMb: forecast.current.pressureMb,
              condition: forecast.current.condition,
            },
          ]
        : [];

  const isPinnedInArea =
    preferredStationId !== null &&
    stations.some((s) => s.stationId === preferredStationId);
  const isAutoMode = !isPinnedInArea;
  const activeId = forecast.current.stationId;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Nearby Live Stations"
      subtitle={`${locationName} · Official NOAA / NWS ASOS & AWOS sensors`}
    >
      <div className="space-y-3.5">
        {/* Automatic nearest-fresh mode selector */}
        <button
          type="button"
          onClick={() => onSelectPreferredStation(null)}
          className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left transition-all hover:brightness-105 active:scale-[0.99]"
          style={{
            backgroundColor: isAutoMode ? 'var(--accent-soft)' : 'var(--bg-surface-subtle)',
            border: isAutoMode
              ? '1px solid var(--accent)'
              : '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles
              size={16}
              style={{ color: 'var(--accent)' }}
              className="shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="text-sm font-semibold">
                Automatic (Nearest Fresh Station)
              </div>
              <p className="text-2xs" style={{ color: 'var(--text-secondary)' }}>
                {autoStationId
                  ? `Currently selects ${autoStationId} · auto-switches if a sensor lags > 75m`
                  : 'Automatically picks the closest live NOAA station'}
              </p>
            </div>
          </div>
          {isAutoMode && (
            <span
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
              style={{ backgroundColor: 'var(--accent)', color: '#020617' }}
              aria-label="Selected"
            >
              <Check size={14} strokeWidth={2.5} aria-hidden="true" />
            </span>
          )}
        </button>

        {/* Nearby live stations list */}
        {stations.length > 0 ? (
          <div className="space-y-2">
            {stations.map((st) => {
              const isActive = st.stationId === activeId;
              const isPinned = isPinnedInArea && st.stationId === preferredStationId;
              const isAutoChoice = st.stationId === autoStationId;
              const distText = formatDistance(st.distanceMi, units);
              const deltaF = st.tempF - forecast.current.tempF;
              const windDir = compassDirection(st.windDirDeg);

              const metaParts: string[] = [];
              if (st.condition) metaParts.push(st.condition);
              if (st.windSpeedMph !== null) {
                metaParts.push(
                  `Wind ${formatWind(st.windSpeedMph, units)}${windDir ? ` ${windDir}` : ''}`,
                );
              }
              if (st.humidity !== null) {
                metaParts.push(`Humidity ${st.humidity}%`);
              }
              if (st.pressureMb !== null) {
                metaParts.push(formatPressure(st.pressureMb, units));
              }

              return (
                <button
                  key={st.stationId}
                  type="button"
                  onClick={() =>
                    onSelectPreferredStation(
                      isPinned ? null : st.stationId === autoStationId ? null : st.stationId,
                    )
                  }
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left transition-all hover:brightness-105 active:scale-[0.99]"
                  style={{
                    backgroundColor: isActive
                      ? 'var(--accent-soft)'
                      : 'var(--bg-surface-subtle)',
                    border: isActive
                      ? '1px solid var(--accent)'
                      : '1px solid var(--border-hairline)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Radio
                        size={13}
                        style={{
                          color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                        }}
                        className="shrink-0"
                        aria-hidden="true"
                      />
                      <span className="text-sm font-semibold tabular-nums">
                        {st.stationId}
                      </span>
                      {distText && (
                        <span
                          className="text-2xs tabular-nums"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          · {distText}
                        </span>
                      )}
                      <span
                        className="text-2xs tabular-nums"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        · {formatRelativeAge(st.observedAt)}
                      </span>
                      {isPinned ? (
                        <span
                          className="rounded-full px-2 py-0.5 text-3xs font-semibold"
                          style={{
                            backgroundColor: 'var(--accent)',
                            color: '#020617',
                          }}
                        >
                          Pinned
                        </span>
                      ) : isAutoChoice ? (
                        <span
                          className="rounded-full px-2 py-0.5 text-3xs font-semibold"
                          style={{
                            backgroundColor: 'rgba(16, 185, 129, 0.16)',
                            color: '#34d399',
                          }}
                        >
                          Nearest fresh
                        </span>
                      ) : null}
                    </div>

                    <p
                      className="mt-0.5 truncate text-xs font-medium"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {st.stationName}
                    </p>

                    {metaParts.length > 0 && (
                      <p
                        className="mt-1 text-2xs tabular-nums"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {metaParts.join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="text-2xl font-light tracking-tight tabular-nums leading-none">
                      {formatTemp(st.tempF, units)}
                    </div>
                    {!isActive && Math.abs(deltaF) >= 1.5 && (
                      <div
                        className="mt-1 text-2xs font-medium tabular-nums"
                        style={{
                          color: deltaF < 0 ? '#38bdf8' : '#fbbf24',
                        }}
                      >
                        {formatTempDelta(deltaF, units)}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <p
            className="rounded-2xl px-4 py-5 text-center text-xs"
            style={{
              backgroundColor: 'var(--bg-surface-subtle)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            Live NOAA station observations are temporarily unavailable for this grid cell; showing high-resolution 3 km HRRR model guidance.
          </p>
        )}

        {/* Concise microclimate explainer */}
        <p
          className="rounded-xl px-3.5 py-2.5 text-2xs leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-surface-subtle)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          Why apps can differ: airport valley stations often cool 5°–10° faster on calm, clear nights than nearby city or hillside stations. Tap any station above to pin it while you’re in this area.
        </p>
      </div>
    </ModalDialog>
  );
}
