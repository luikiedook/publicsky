import type { UnitSystem } from '../../shared/types';
import { fToC, inToMm, mphToKmh } from '../../shared/weatherCodes';

export function formatTemp(tempF: number | null | undefined, units: UnitSystem): string {
  if (tempF === null || tempF === undefined || !Number.isFinite(tempF)) return '—';
  const val = units === 'metric' ? fToC(tempF) : tempF;
  return `${Math.round(val)}°`;
}

export function formatTempWithUnit(tempF: number | null | undefined, units: UnitSystem): string {
  if (tempF === null || tempF === undefined || !Number.isFinite(tempF)) return '—';
  const val = units === 'metric' ? fToC(tempF) : tempF;
  return `${Math.round(val)}°${units === 'metric' ? 'C' : 'F'}`;
}

export function formatWind(mph: number | null | undefined, units: UnitSystem): string {
  if (mph === null || mph === undefined || !Number.isFinite(mph)) return '—';
  if (units === 'metric') {
    return `${Math.round(mphToKmh(mph))} km/h`;
  }
  return `${Math.round(mph)} mph`;
}

export function formatPrecipAmount(inches: number | null | undefined, units: UnitSystem): string {
  if (inches === null || inches === undefined || !Number.isFinite(inches)) return '0';
  if (units === 'metric') {
    const mm = inToMm(inches);
    if (mm < 0.1) return '0 mm';
    return `${mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm`;
  }
  if (inches < 0.01) return '0"';
  return `${inches.toFixed(2)}"`;
}

export function formatPrecipRate(mmHr: number, units: UnitSystem): string {
  if (mmHr < 0.08) return units === 'metric' ? '0 mm/h' : '0 in/h';
  if (units === 'metric') {
    return `${mmHr < 10 ? mmHr.toFixed(1) : Math.round(mmHr)} mm/h`;
  }
  const inHr = mmHr / 25.4;
  return `${inHr < 0.1 ? inHr.toFixed(2) : inHr.toFixed(2)} in/h`;
}

export function formatVisibility(miles: number | null | undefined, units: UnitSystem): string {
  if (miles === null || miles === undefined || !Number.isFinite(miles)) return '—';
  if (units === 'metric') {
    return `${(miles * 1.60934).toFixed(1)} km`;
  }
  return `${miles.toFixed(1)} mi`;
}

export function formatPressure(mb: number | null | undefined, units: UnitSystem): string {
  if (mb === null || mb === undefined || !Number.isFinite(mb)) return '—';
  if (units === 'metric') {
    return `${Math.round(mb)} hPa`;
  }
  return `${(mb * 0.02953).toFixed(2)} inHg`;
}

export function formatHourLabel(isoLocal: string, index: number): string {
  if (index === 0) return 'Now';
  const hh = Number(isoLocal.slice(11, 13));
  if (!Number.isFinite(hh)) return isoLocal.slice(11, 16);
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 || 12;
  return `${h12}${period}`;
}

export function formatClockTime(isoLocal: string | null | undefined): string {
  if (!isoLocal || isoLocal.length < 16) return '—';
  const hh = Number(isoLocal.slice(11, 13));
  const mm = isoLocal.slice(14, 16);
  if (!Number.isFinite(hh)) return isoLocal.slice(11, 16);
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 || 12;
  return `${h12}:${mm} ${period}`;
}

export function formatDayName(dateIso: string, index: number): string {
  if (index === 0) return 'Today';
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatFullDate(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

/**
 * Format an ISO local hour string (e.g. "2026-12-23T17:00") as "5 PM, Wednesday" (or "5 PM, Dec 23").
 */
export function formatHourWithWeekday(isoLocal: string): string {
  const datePart = isoLocal.slice(0, 10);
  const hh = Number(isoLocal.slice(11, 13));
  const [y, m, d] = datePart.split('-').map(Number);
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = Number.isFinite(hh) ? hh % 12 || 12 : 12;
  const timeText = `${h12} ${period}`;

  if ([y, m, d].every(Number.isFinite)) {
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const weekday = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      timeZone: 'UTC',
    }).format(dt);
    return `${timeText}, ${weekday}`;
  }
  return timeText;
}

/**
 * Format a YYYY-MM-DD date as "Saturday, Dec 26".
 */
export function formatWeekdayMonthDay(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (![y, m, d].every(Number.isFinite)) return dateIso;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

/**
 * Format a YYYY-MM-DD date as "Dec 26".
 */
export function formatMonthDay(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (![y, m, d].every(Number.isFinite)) return dateIso;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatUvCategory(uv: number): string {
  if (uv >= 11) return 'Extreme';
  if (uv >= 8) return 'Very High';
  if (uv >= 6) return 'High';
  if (uv >= 3) return 'Moderate';
  return 'Low';
}

export function formatRelativeAge(isoTimestamp: string): string {
  const diffMs = Date.now() - Date.parse(isoTimestamp);
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return 'Just now';
  const mins = Math.round(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  return `${hrs}h ago`;
}

/**
 * Format a temperature difference (delta) without applying the +32/-32 offset.
 */
export function formatTempDelta(deltaF: number, units: UnitSystem): string {
  if (!Number.isFinite(deltaF)) return '—';
  const scaled = units === 'metric' ? (deltaF * 5) / 9 : deltaF;
  const rounded = Math.round(scaled);
  if (rounded === 0) return '0°';
  return `${rounded > 0 ? '+' : ''}${rounded}°`;
}

export function formatWindDelta(deltaMph: number, units: UnitSystem): string {
  if (!Number.isFinite(deltaMph)) return '—';
  const scaled = units === 'metric' ? mphToKmh(deltaMph) : deltaMph;
  const rounded = Math.round(scaled);
  const unitLabel = units === 'metric' ? 'km/h' : 'mph';
  if (rounded === 0) return `0 ${unitLabel}`;
  return `${rounded > 0 ? '+' : ''}${rounded} ${unitLabel}`;
}

export function formatPrecipDelta(deltaIn: number, units: UnitSystem): string {
  if (!Number.isFinite(deltaIn)) return '—';
  if (units === 'metric') {
    const mm = inToMm(deltaIn);
    if (Math.abs(mm) < 0.2) return '0 mm';
    const absText = Math.abs(mm) < 10 ? Math.abs(mm).toFixed(1) : String(Math.round(Math.abs(mm)));
    return `${mm > 0 ? '+' : '-'}${absText} mm`;
  }
  if (Math.abs(deltaIn) < 0.01) return '0"';
  return `${deltaIn > 0 ? '+' : '-'}${Math.abs(deltaIn).toFixed(2)}"`;
}

/**
 * Human-readable elapsed calendar span between a historical YYYY-MM-DD and today's YYYY-MM-DD.
 */
export function formatElapsedSinceDate(pastDateIso: string, todayDateIso: string): string {
  const [py, pm, pd] = pastDateIso.split('-').map(Number);
  const [ty, tm, td] = todayDateIso.split('-').map(Number);
  if (![py, pm, pd, ty, tm, td].every(Number.isFinite)) return '';

  const pastUtc = Date.UTC(py, pm - 1, pd);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const totalDays = Math.round((todayUtc - pastUtc) / 86_400_000);
  if (totalDays <= 0) return 'Today';
  if (totalDays === 1) return 'Yesterday';
  if (totalDays < 31) return `${totalDays} days ago`;

  let years = ty - py;
  let months = tm - pm;
  let days = td - pd;

  if (days < 0) {
    months -= 1;
    const prevMonthDays = new Date(Date.UTC(ty, tm - 1, 0)).getUTCDate();
    days += prevMonthDays;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const parts: string[] = [];
  if (years > 0) parts.push(`${years} ${years === 1 ? 'year' : 'years'}`);
  if (months > 0) parts.push(`${months} ${months === 1 ? 'month' : 'months'}`);
  if (years === 0 && days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);

  return parts.length ? `${parts.join(', ')} ago` : `${totalDays} days ago`;
}

/**
 * Map a Fahrenheit temperature to a smooth perceptual color stop for Dark Sky range bars.
 */
export function tempToColor(tempF: number): string {
  if (tempF <= 15) return '#6366f1'; // deep freezing indigo
  if (tempF <= 32) return '#38bdf8'; // freezing sky blue
  if (tempF <= 48) return '#22d3ee'; // chilly cyan
  if (tempF <= 62) return '#34d399'; // mild emerald
  if (tempF <= 74) return '#a3e635'; // comfortable lime-green
  if (tempF <= 84) return '#fbbf24'; // warm amber
  if (tempF <= 94) return '#fb923c'; // hot orange
  return '#f43f5e'; // extreme heat coral-red
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * Produce an actionable, platform-aware geolocation error message.
 * On iPhone/iPad, points directly to iOS Location Services -> Safari Websites.
 */
export function formatGeolocationError(code: number | undefined, isIos: boolean): string {
  if (code === 1) {
    return isIos
      ? 'Location access is off. On iPhone, tap the Page Menu icon on the left of Safari’s address bar (or aA on older iOS) → Website Settings → Location → Allow, or go to Settings → Privacy & Security → Location Services → Safari Websites → While Using the App.'
      : 'Location access was denied. Enable location permissions in your browser settings to use GPS.';
  }
  if (code === 3) {
    return 'Location request timed out. Try again or pick any US city or ZIP.';
  }
  return 'Could not determine your current location right now. Try again or search by US city or ZIP.';
}
