import type {
  ForecastResponse,
  HourlyPoint,
  PressureTrend,
  WeatherIconKey,
} from '../../../shared/types';

export type ConditionMetricId =
  | 'wind'
  | 'uv'
  | 'dewpoint'
  | 'humidity'
  | 'pressure'
  | 'visibility';

export type SkyTimePhase = 'dawn' | 'day' | 'golden' | 'night';
export type SkyAmbientKind = 'stars' | 'sunbeams' | 'rain' | 'snow' | 'storm' | 'clouds';

export interface SkyBackdropStyle {
  phase: SkyTimePhase;
  ambient: SkyAmbientKind;
  cardBackground: string;
  orbBackground: string;
  borderColor: string;
  tileBackground: string;
  pageGlow: string;
}

/**
 * Parse local minute-of-day (0..1439) from an ISO local timestamp like "2026-12-23T17:12".
 */
export function parseLocalMinutes(isoLocal: string | null | undefined): number | null {
  if (!isoLocal || isoLocal.length < 16) return null;
  const hh = Number(isoLocal.slice(11, 13));
  const mm = Number(isoLocal.slice(14, 16));
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  return hh * 60 + mm;
}

/**
 * Determine solar sky phase (dawn, day, golden hour/sunset, or night) from local time + sunrise/sunset.
 */
export function getSkyTimePhase(
  currentTimeIso: string | null | undefined,
  sunriseIso: string | null | undefined,
  sunsetIso: string | null | undefined,
  isDay: boolean,
): SkyTimePhase {
  const nowMin = parseLocalMinutes(currentTimeIso);
  const riseMin = parseLocalMinutes(sunriseIso);
  const setMin = parseLocalMinutes(sunsetIso);

  if (nowMin !== null && riseMin !== null && nowMin >= riseMin - 35 && nowMin <= riseMin + 45) {
    return 'dawn';
  }
  if (nowMin !== null && setMin !== null && nowMin >= setMin - 50 && nowMin <= setMin + 30) {
    return 'golden';
  }
  return isDay ? 'day' : 'night';
}

function ambientKindFor(icon: WeatherIconKey, phase: SkyTimePhase): SkyAmbientKind {
  switch (icon) {
    case 'thunderstorm':
      return 'storm';
    case 'rain':
    case 'heavy-rain':
    case 'drizzle':
      return 'rain';
    case 'snow':
    case 'heavy-snow':
    case 'freezing-rain':
    case 'sleet':
      return 'snow';
    case 'cloudy':
    case 'fog':
      return 'clouds';
    case 'clear-night':
    case 'partly-cloudy-night':
      return phase === 'dawn' || phase === 'golden' ? 'sunbeams' : 'stars';
    default:
      return phase === 'night' ? 'stars' : 'sunbeams';
  }
}

/**
 * Build a refined, high-contrast condition- and time-aware atmospheric backdrop
 * tailored separately for Dark mode and Light mode so text contrast stays WCAG AA/AAA.
 */
export function getSkyBackdrop(
  icon: WeatherIconKey,
  phase: SkyTimePhase,
  resolvedDark: boolean,
): SkyBackdropStyle {
  const ambient = ambientKindFor(icon, phase);

  if (resolvedDark) {
    if (ambient === 'storm') {
      return {
        phase,
        ambient,
        cardBackground:
          'linear-gradient(145deg, rgba(24, 24, 52, 0.98) 0%, rgba(17, 26, 48, 0.96) 55%, rgba(14, 22, 38, 0.98) 100%)',
        orbBackground:
          'radial-gradient(circle at 86% 18%, rgba(250, 204, 21, 0.16) 0%, rgba(129, 140, 248, 0.10) 38%, transparent 72%)',
        borderColor: 'rgba(165, 180, 252, 0.24)',
        tileBackground: 'rgba(9, 15, 29, 0.46)',
        pageGlow:
          'radial-gradient(ellipse 75% 320px at 50% 0%, rgba(99, 102, 241, 0.14), transparent 72%)',
      };
    }
    if (ambient === 'rain') {
      return {
        phase,
        ambient,
        cardBackground:
          'linear-gradient(145deg, rgba(14, 34, 62, 0.98) 0%, rgba(15, 29, 52, 0.97) 55%, rgba(13, 23, 41, 0.98) 100%)',
        orbBackground:
          'radial-gradient(circle at 84% 16%, rgba(56, 189, 248, 0.18) 0%, rgba(14, 165, 233, 0.08) 42%, transparent 72%)',
        borderColor: 'rgba(56, 189, 248, 0.24)',
        tileBackground: 'rgba(9, 18, 34, 0.46)',
        pageGlow:
          'radial-gradient(ellipse 75% 320px at 50% 0%, rgba(14, 165, 233, 0.13), transparent 72%)',
      };
    }
    if (ambient === 'snow') {
      return {
        phase,
        ambient,
        cardBackground:
          'linear-gradient(145deg, rgba(19, 41, 68, 0.98) 0%, rgba(17, 32, 56, 0.97) 55%, rgba(14, 24, 44, 0.98) 100%)',
        orbBackground:
          'radial-gradient(circle at 84% 18%, rgba(165, 243, 252, 0.18) 0%, rgba(103, 232, 249, 0.07) 42%, transparent 72%)',
        borderColor: 'rgba(165, 243, 252, 0.24)',
        tileBackground: 'rgba(9, 19, 36, 0.44)',
        pageGlow:
          'radial-gradient(ellipse 75% 320px at 50% 0%, rgba(103, 232, 249, 0.12), transparent 72%)',
      };
    }
    if (phase === 'golden' || phase === 'dawn') {
      return {
        phase,
        ambient,
        cardBackground:
          phase === 'golden'
            ? 'linear-gradient(145deg, rgba(56, 31, 46, 0.96) 0%, rgba(28, 32, 58, 0.96) 52%, rgba(16, 25, 45, 0.98) 100%)'
            : 'linear-gradient(145deg, rgba(46, 34, 58, 0.96) 0%, rgba(24, 34, 58, 0.96) 52%, rgba(15, 25, 46, 0.98) 100%)',
        orbBackground:
          phase === 'golden'
            ? 'radial-gradient(circle at 86% 20%, rgba(251, 146, 60, 0.26) 0%, rgba(244, 114, 182, 0.12) 40%, transparent 72%)'
            : 'radial-gradient(circle at 86% 20%, rgba(251, 191, 36, 0.22) 0%, rgba(244, 114, 182, 0.10) 40%, transparent 72%)',
        borderColor: 'rgba(251, 146, 60, 0.26)',
        tileBackground: 'rgba(11, 16, 30, 0.44)',
        pageGlow:
          'radial-gradient(ellipse 75% 320px at 50% 0%, rgba(251, 146, 60, 0.13), transparent 72%)',
      };
    }
    if (phase === 'night') {
      return {
        phase,
        ambient,
        cardBackground:
          'linear-gradient(145deg, rgba(13, 23, 48, 0.98) 0%, rgba(14, 24, 46, 0.97) 55%, rgba(10, 18, 34, 0.98) 100%)',
        orbBackground:
          'radial-gradient(circle at 85% 18%, rgba(129, 140, 248, 0.18) 0%, rgba(56, 189, 248, 0.06) 44%, transparent 74%)',
        borderColor: 'rgba(148, 163, 184, 0.20)',
        tileBackground: 'rgba(8, 14, 28, 0.48)',
        pageGlow:
          'radial-gradient(ellipse 75% 320px at 50% 0%, rgba(99, 102, 241, 0.11), transparent 72%)',
      };
    }
    if (ambient === 'clouds') {
      return {
        phase,
        ambient,
        cardBackground:
          'linear-gradient(145deg, rgba(24, 36, 56, 0.98) 0%, rgba(18, 29, 48, 0.97) 55%, rgba(15, 24, 40, 0.98) 100%)',
        orbBackground:
          'radial-gradient(circle at 85% 18%, rgba(148, 163, 184, 0.15) 0%, transparent 68%)',
        borderColor: 'rgba(148, 163, 184, 0.20)',
        tileBackground: 'rgba(10, 17, 31, 0.44)',
        pageGlow:
          'radial-gradient(ellipse 75% 320px at 50% 0%, rgba(148, 163, 184, 0.09), transparent 72%)',
      };
    }
    // Sunny / clear / partly cloudy daytime (Dark mode)
    return {
      phase,
      ambient,
      cardBackground:
        'linear-gradient(145deg, rgba(15, 44, 82, 0.98) 0%, rgba(16, 34, 64, 0.97) 54%, rgba(14, 25, 46, 0.98) 100%)',
      orbBackground:
        'radial-gradient(circle at 86% 16%, rgba(251, 191, 36, 0.22) 0%, rgba(56, 189, 248, 0.14) 40%, transparent 74%)',
      borderColor: 'rgba(56, 189, 248, 0.24)',
      tileBackground: 'rgba(9, 19, 36, 0.42)',
      pageGlow:
        'radial-gradient(ellipse 75% 320px at 50% 0%, rgba(56, 189, 248, 0.14), transparent 72%)',
    };
  }

  // Light mode — airy, luminous atmospheric sky washes that keep dark slate typography razor-sharp
  if (ambient === 'storm') {
    return {
      phase,
      ambient,
      cardBackground: 'linear-gradient(145deg, #e5e9f6 0%, #eef2fa 55%, #f7f9fc 100%)',
      orbBackground:
        'radial-gradient(circle at 86% 18%, rgba(99, 102, 241, 0.16) 0%, rgba(245, 158, 11, 0.08) 42%, transparent 72%)',
      borderColor: 'rgba(99, 102, 241, 0.22)',
      tileBackground: 'rgba(255, 255, 255, 0.74)',
      pageGlow:
        'radial-gradient(ellipse 75% 280px at 50% 0%, rgba(99, 102, 241, 0.10), transparent 72%)',
    };
  }
  if (ambient === 'rain') {
    return {
      phase,
      ambient,
      cardBackground: 'linear-gradient(145deg, #e2effb 0%, #edf5fc 55%, #f8fbff 100%)',
      orbBackground:
        'radial-gradient(circle at 86% 18%, rgba(2, 132, 199, 0.16) 0%, transparent 70%)',
      borderColor: 'rgba(2, 132, 199, 0.20)',
      tileBackground: 'rgba(255, 255, 255, 0.76)',
      pageGlow:
        'radial-gradient(ellipse 75% 280px at 50% 0%, rgba(2, 132, 199, 0.10), transparent 72%)',
    };
  }
  if (ambient === 'snow') {
    return {
      phase,
      ambient,
      cardBackground: 'linear-gradient(145deg, #e5f5fa 0%, #f0f9fc 55%, #ffffff 100%)',
      orbBackground:
        'radial-gradient(circle at 86% 18%, rgba(6, 182, 212, 0.15) 0%, transparent 70%)',
      borderColor: 'rgba(6, 182, 212, 0.22)',
      tileBackground: 'rgba(255, 255, 255, 0.80)',
      pageGlow:
        'radial-gradient(ellipse 75% 280px at 50% 0%, rgba(6, 182, 212, 0.10), transparent 72%)',
    };
  }
  if (phase === 'golden' || phase === 'dawn') {
    return {
      phase,
      ambient,
      cardBackground: 'linear-gradient(145deg, #fff1e4 0%, #fdf5f2 52%, #f6f8fd 100%)',
      orbBackground:
        'radial-gradient(circle at 86% 18%, rgba(251, 146, 60, 0.26) 0%, rgba(244, 114, 182, 0.12) 42%, transparent 74%)',
      borderColor: 'rgba(249, 115, 22, 0.22)',
      tileBackground: 'rgba(255, 255, 255, 0.76)',
      pageGlow:
        'radial-gradient(ellipse 75% 280px at 50% 0%, rgba(251, 146, 60, 0.12), transparent 72%)',
    };
  }
  if (phase === 'night') {
    return {
      phase,
      ambient,
      cardBackground: 'linear-gradient(145deg, #e6ebf8 0%, #eff3fb 55%, #f9fbff 100%)',
      orbBackground:
        'radial-gradient(circle at 86% 18%, rgba(99, 102, 241, 0.16) 0%, transparent 72%)',
      borderColor: 'rgba(99, 102, 241, 0.20)',
      tileBackground: 'rgba(255, 255, 255, 0.76)',
      pageGlow:
        'radial-gradient(ellipse 75% 280px at 50% 0%, rgba(99, 102, 241, 0.09), transparent 72%)',
    };
  }
  if (ambient === 'clouds') {
    return {
      phase,
      ambient,
      cardBackground: 'linear-gradient(145deg, #eaeff6 0%, #f3f6fa 55%, #ffffff 100%)',
      orbBackground:
        'radial-gradient(circle at 86% 18%, rgba(100, 116, 139, 0.12) 0%, transparent 68%)',
      borderColor: 'rgba(100, 116, 139, 0.18)',
      tileBackground: 'rgba(255, 255, 255, 0.78)',
      pageGlow:
        'radial-gradient(ellipse 75% 280px at 50% 0%, rgba(100, 116, 139, 0.08), transparent 72%)',
    };
  }
  // Clear / sunny daytime (Light mode)
  return {
    phase,
    ambient,
    cardBackground: 'linear-gradient(145deg, #e2f1ff 0%, #f0f7ff 55%, #ffffff 100%)',
    orbBackground:
      'radial-gradient(circle at 86% 16%, rgba(251, 191, 36, 0.28) 0%, rgba(56, 189, 248, 0.16) 44%, transparent 74%)',
    borderColor: 'rgba(2, 132, 199, 0.20)',
    tileBackground: 'rgba(255, 255, 255, 0.78)',
    pageGlow:
      'radial-gradient(ellipse 75% 280px at 50% 0%, rgba(56, 189, 248, 0.12), transparent 72%)',
  };
}

export interface DaylightProgressInfo {
  available: boolean;
  isDaytime: boolean;
  /** Normalized progress along daytime arc [0, 1]; null when below horizon. */
  progress: number | null;
  daylightDurationLabel: string;
  statusLabel: string;
}

function formatDurationMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/**
 * Compute live Sun Arc progress, total daylight duration, and remaining daylight / golden hour cue.
 */
export function computeDaylightProgress(
  currentTimeIso: string | null | undefined,
  sunriseIso: string | null | undefined,
  sunsetIso: string | null | undefined,
): DaylightProgressInfo {
  const nowMin = parseLocalMinutes(currentTimeIso);
  const riseMin = parseLocalMinutes(sunriseIso);
  const setMin = parseLocalMinutes(sunsetIso);

  if (nowMin === null || riseMin === null || setMin === null || setMin <= riseMin) {
    return {
      available: false,
      isDaytime: false,
      progress: null,
      daylightDurationLabel: '',
      statusLabel: '',
    };
  }

  const totalDaylight = setMin - riseMin;
  const daylightDurationLabel = `${formatDurationMinutes(totalDaylight)} daylight`;

  if (nowMin >= riseMin && nowMin <= setMin) {
    const progress = Math.max(0, Math.min(1, (nowMin - riseMin) / totalDaylight));
    const remaining = setMin - nowMin;
    let statusLabel = `${formatDurationMinutes(remaining)} left`;
    if (remaining <= 45 && remaining > 0) {
      statusLabel = `Golden hour · ${remaining}m left`;
    } else if (nowMin - riseMin <= 35) {
      statusLabel = `Just rose · ${formatDurationMinutes(remaining)} left`;
    }
    return {
      available: true,
      isDaytime: true,
      progress,
      daylightDurationLabel,
      statusLabel,
    };
  }

  // Nighttime: compute time until sunrise
  const minsUntilSunrise = nowMin < riseMin ? riseMin - nowMin : 1440 - nowMin + riseMin;
  return {
    available: true,
    isDaytime: false,
    progress: null,
    daylightDurationLabel,
    statusLabel: `Sunrise in ${formatDurationMinutes(minsUntilSunrise)}`,
  };
}

export interface ComfortDescriptor {
  label: string;
  color: string;
  /** 0..1 position along comfort bar */
  fraction: number;
}

/**
 * Dew point comfort classification (universally trusted meteorological comfort scale).
 */
export function getDewPointComfort(dewPointF: number): ComfortDescriptor {
  const fraction = Math.max(0.05, Math.min(0.98, (dewPointF - 15) / 65));
  if (dewPointF < 35) return { label: 'Very dry', color: '#38bdf8', fraction };
  if (dewPointF < 50) return { label: 'Crisp & dry', color: '#22d3ee', fraction };
  if (dewPointF < 60) return { label: 'Comfortable', color: '#34d399', fraction };
  if (dewPointF < 65) return { label: 'Slightly humid', color: '#a3e635', fraction };
  if (dewPointF < 70) return { label: 'Humid', color: '#fbbf24', fraction };
  if (dewPointF < 75) return { label: 'Muggy', color: '#fb923c', fraction };
  return { label: 'Oppressive', color: '#f43f5e', fraction };
}

export function getHumidityLabel(humidity: number): string {
  if (humidity < 25) return 'Very dry air';
  if (humidity < 40) return 'Dry air';
  if (humidity <= 65) return 'Comfortable';
  if (humidity <= 80) return 'Damp';
  return 'Very humid';
}

export function getWindDescriptor(speedMph: number): string {
  if (speedMph < 3) return 'Calm';
  if (speedMph < 8) return 'Light breeze';
  if (speedMph < 15) return 'Breezy';
  if (speedMph < 25) return 'Windy';
  if (speedMph < 39) return 'Very windy';
  return 'Gale force';
}

export function getPressureTrendArrow(trend: PressureTrend | null | undefined): string {
  if (trend === 'rising') return '↑';
  if (trend === 'falling') return '↓';
  if (trend === 'steady') return '→';
  return '';
}

/**
 * Resolve 3-hour pressure trend from CurrentConditions, with a seamless client-side fallback
 * for older cached forecasts that predate `current.pressureTrend`.
 */
export function resolvePressureTrend(forecast: ForecastResponse): {
  trend: PressureTrend | null;
  deltaMb3h: number | null;
  arrow: string;
} {
  if (forecast.current.pressureTrend) {
    return {
      trend: forecast.current.pressureTrend,
      deltaMb3h: forecast.current.pressureDeltaMb3h ?? null,
      arrow: getPressureTrendArrow(forecast.current.pressureTrend),
    };
  }
  const p0 = forecast.current.pressureMb ?? forecast.hourly[0]?.pressureMb ?? null;
  const p3 = forecast.hourly[3]?.pressureMb ?? null;
  if (p0 != null && p3 != null) {
    const delta = Number((p3 - p0).toFixed(1));
    const trend: PressureTrend =
      delta >= 1.5 ? 'rising' : delta <= -1.5 ? 'falling' : 'steady';
    return { trend, deltaMb3h: delta, arrow: getPressureTrendArrow(trend) };
  }
  return { trend: null, deltaMb3h: null, arrow: '' };
}

export function getPressureInfo(
  pressureMb: number | null,
  trend?: PressureTrend | null,
  deltaMb3h?: number | null,
): {
  label: string;
  /** Normalized needle position [0, 1] from 980 mb (Low) to 1040 mb (High) */
  fraction: number;
  color: string;
} {
  if (pressureMb === null || !Number.isFinite(pressureMb)) {
    return { label: 'Unavailable', fraction: 0.5, color: '#94a3b8' };
  }
  const fraction = Math.max(0.04, Math.min(0.96, (pressureMb - 980) / 60));

  if (trend === 'falling') {
    const fast = deltaMb3h != null && deltaMb3h <= -3;
    return {
      label: fast ? 'Falling fast' : 'Falling',
      color: '#f59e0b',
      fraction,
    };
  }
  if (trend === 'rising') {
    const fast = deltaMb3h != null && deltaMb3h >= 3;
    return {
      label: fast ? 'Rising fast' : 'Rising',
      color: '#34d399',
      fraction,
    };
  }

  if (pressureMb < 1005) return { label: 'Low pressure', color: '#f59e0b', fraction };
  if (pressureMb <= 1022) return { label: 'Steady · Normal', color: '#38bdf8', fraction };
  return { label: 'High pressure', color: '#34d399', fraction };
}

export function getVisibilityInfo(visibilityMi: number | null): {
  label: string;
  /** 1..4 filled clarity segments */
  segments: number;
} {
  if (visibilityMi === null || !Number.isFinite(visibilityMi)) {
    return { label: 'Unavailable', segments: 0 };
  }
  if (visibilityMi >= 9) return { label: 'Crystal clear', segments: 4 };
  if (visibilityMi >= 5) return { label: 'Clear view', segments: 3 };
  if (visibilityMi >= 2) return { label: 'Light haze', segments: 2 };
  return { label: 'Low visibility', segments: 1 };
}

/**
 * Find today's peak upcoming UV index and hour label from the hourly forecast.
 */
export function findTodayPeakUv(
  hourly: HourlyPoint[],
  todayDateIso: string | undefined,
): { peakUv: number; peakHourIso: string } | null {
  if (!todayDateIso || hourly.length === 0) return null;
  let best: HourlyPoint | null = null;
  for (const h of hourly) {
    if (h.time.slice(0, 10) !== todayDateIso) continue;
    if (!best || h.uvIndex > best.uvIndex) {
      best = h;
    }
  }
  if (!best) return null;
  return { peakUv: Math.round(best.uvIndex), peakHourIso: best.time };
}

/**
 * Pick the single most notable secondary metric to pair alongside Wind in the 2-tile Hero row.
 * Guarantees UV is never shown at night and promotes safety/comfort anomalies automatically.
 */
export function selectSpotlightMetric(forecast: ForecastResponse): ConditionMetricId {
  const { current, hourly, daily } = forecast;
  const nowHour = Number(current.time.slice(11, 13));
  const safeHour = Number.isFinite(nowHour) ? nowHour : current.isDay ? 12 : 22;
  const peakUv = findTodayPeakUv(hourly, daily[0]?.date);
  const { deltaMb3h } = resolvePressureTrend(forecast);

  // 1. Reduced visibility (< 6 mi: fog, heavy rain, smoke, mist)
  if (current.visibilityMi !== null && current.visibilityMi < 6) {
    return 'visibility';
  }

  // 2. Rapidly moving barometer (|Δ3h| >= 2.2 mb) or strong pressure extreme
  if (
    (deltaMb3h !== null && Math.abs(deltaMb3h) >= 2.2) ||
    (current.pressureMb !== null && (current.pressureMb < 1004 || current.pressureMb > 1033))
  ) {
    return 'pressure';
  }

  // 3. Daytime active UV or upcoming moderate+ UV peak (never at night!)
  if (
    current.isDay &&
    ((current.uvIndex !== null && current.uvIndex >= 2) ||
      (peakUv !== null && peakUv.peakUv >= 3 && safeHour < 16))
  ) {
    return 'uv';
  }

  // 4. Muggy/humid (>= 62°F) or bone-dry (<= 25°F) dew point
  if (current.dewPointF >= 62 || current.dewPointF <= 25) {
    return 'dewpoint';
  }

  // 5. Damp (>= 82%) or parched (<= 25%) relative humidity
  if (current.humidity >= 82 || current.humidity <= 25) {
    return 'humidity';
  }

  // 6. Calm daytime fallback with nonzero UV; otherwise Dew Point comfort scale
  if (
    current.isDay &&
    current.uvIndex !== null &&
    (current.uvIndex >= 1 || (peakUv !== null && peakUv.peakUv >= 2 && safeHour < 15))
  ) {
    return 'uv';
  }

  return 'dewpoint';
}
