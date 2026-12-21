import { describe, expect, it } from 'vitest';
import {
  FORECAST_PRECIP_STALE_MS,
  FORECAST_STALE_MS,
  isForecastStale,
  isTimestampStale,
} from '../src/lib/freshness';

describe('freshness auto-refresh helpers', () => {
  const now = Date.parse('2026-12-21T18:00:00.000Z');

  it('marks dry forecasts stale at 10 minutes and fresh below 10 minutes', () => {
    const freshIso = new Date(now - (FORECAST_STALE_MS - 30_000)).toISOString();
    const staleIso = new Date(now - FORECAST_STALE_MS).toISOString();
    expect(isForecastStale(freshIso, false, now)).toBe(false);
    expect(isForecastStale(staleIso, false, now)).toBe(true);
  });

  it('uses a shorter 5-minute threshold during active precipitation', () => {
    const sixMinAgo = new Date(now - (FORECAST_PRECIP_STALE_MS + 60_000)).toISOString();
    expect(isForecastStale(sixMinAgo, false, now)).toBe(false);
    expect(isForecastStale(sixMinAgo, true, now)).toBe(true);
  });

  it('treats missing or invalid timestamps as stale', () => {
    expect(isTimestampStale(null, FORECAST_STALE_MS, now)).toBe(true);
    expect(isTimestampStale('not-a-date', FORECAST_STALE_MS, now)).toBe(true);
  });
});
