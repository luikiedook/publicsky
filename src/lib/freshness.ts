/** Standard auto-refresh threshold (10 min, aligned with Cloudflare Worker edge TTL). */
export const FORECAST_STALE_MS = 10 * 60_000;

/** Shorter auto-refresh threshold during active precipitation so next-hour timing stays current. */
export const FORECAST_PRECIP_STALE_MS = 5 * 60_000;

/** Radar timeline auto-refresh threshold (5 min). */
export const RADAR_STALE_MS = 5 * 60_000;

/**
 * Return true when an ISO timestamp is missing, invalid, or at least `thresholdMs` old.
 */
export function isTimestampStale(
  isoTimestamp: string | null | undefined,
  thresholdMs: number,
  nowMs: number = Date.now(),
): boolean {
  if (!isoTimestamp) return true;
  const parsed = Date.parse(isoTimestamp);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed >= thresholdMs;
}

export function isForecastStale(
  fetchedAt: string | null | undefined,
  hasActivePrecip: boolean,
  nowMs: number = Date.now(),
): boolean {
  const threshold = hasActivePrecip ? FORECAST_PRECIP_STALE_MS : FORECAST_STALE_MS;
  return isTimestampStale(fetchedAt, threshold, nowMs);
}
