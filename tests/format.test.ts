import { describe, expect, it } from 'vitest';
import {
  formatElapsedSinceDate,
  formatGeolocationError,
  formatHourWithWeekday,
  formatMonthDay,
  formatPrecipDelta,
  formatTempDelta,
  formatUvCategory,
  formatWeekdayMonthDay,
  formatWindDelta,
} from '../src/lib/format';

describe('src/lib/format Time Machine delta helpers', () => {
  it('formats temperature deltas accurately in Imperial and Metric without +32 offset bugs', () => {
    expect(formatTempDelta(10, 'imperial')).toBe('+10°');
    expect(formatTempDelta(-15, 'imperial')).toBe('-15°');
    expect(formatTempDelta(0.2, 'imperial')).toBe('0°');

    // +18°F delta === +10°C delta, NOT -7.8°C!
    expect(formatTempDelta(18, 'metric')).toBe('+10°');
    expect(formatTempDelta(-9, 'metric')).toBe('-5°');
    expect(formatTempDelta(0, 'metric')).toBe('0°');
  });

  it('formats wind and precipitation deltas in Imperial and Metric', () => {
    expect(formatWindDelta(5, 'imperial')).toBe('+5 mph');
    expect(formatWindDelta(-5, 'metric')).toBe('-8 km/h');
    expect(formatWindDelta(0, 'imperial')).toBe('0 mph');

    expect(formatPrecipDelta(0.25, 'imperial')).toBe('+0.25"');
    expect(formatPrecipDelta(-0.5, 'imperial')).toBe('-0.50"');
    expect(formatPrecipDelta(0.002, 'imperial')).toBe('0"');
    expect(formatPrecipDelta(1, 'metric')).toBe('+25 mm');
    expect(formatPrecipDelta(-0.1, 'metric')).toBe('-2.5 mm');
  });

  it('computes human-readable elapsed calendar spans', () => {
    expect(formatElapsedSinceDate('2026-12-20', '2026-12-21')).toBe('Yesterday');
    expect(formatElapsedSinceDate('2026-12-07', '2026-12-21')).toBe('14 days ago');
    expect(formatElapsedSinceDate('2025-12-21', '2026-12-21')).toBe('1 year ago');
    expect(formatElapsedSinceDate('1995-07-13', '2026-12-21')).toBe('31 years, 5 months ago');
    expect(formatElapsedSinceDate('2026-09-10', '2026-12-21')).toBe('3 months, 11 days ago');
  });

  it('returns iPhone-specific and generic guidance on geolocation errors', () => {
    expect(formatGeolocationError(1, true)).toContain('Safari Websites');
    expect(formatGeolocationError(1, false)).toContain('browser settings');
    expect(formatGeolocationError(3, true)).toContain('timed out');
    expect(formatGeolocationError(2, false)).toContain('city or ZIP');
  });

  it('formats future hour and weekday headers cleanly for Hour Detail & share cards', () => {
    expect(formatHourWithWeekday('2026-12-23T17:00')).toBe('5 PM, Wednesday');
    expect(formatHourWithWeekday('2026-12-23T00:00')).toBe('12 AM, Wednesday');
    expect(formatWeekdayMonthDay('2026-12-26')).toBe('Saturday, Dec 26');
    expect(formatMonthDay('2026-12-26')).toBe('Dec 26');
    expect(formatUvCategory(0)).toBe('Low');
    expect(formatUvCategory(4)).toBe('Moderate');
    expect(formatUvCategory(7)).toBe('High');
    expect(formatUvCategory(9)).toBe('Very High');
    expect(formatUvCategory(11)).toBe('Extreme');
  });
});
