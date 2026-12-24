import { describe, expect, it } from 'vitest';
import { buildSmoothSplinePath } from '../src/features/forecast/HourlyTimeline';
import {
  computeDaylightProgress,
  findTodayPeakUv,
  getDewPointComfort,
  getPressureInfo,
  getSkyBackdrop,
  getSkyTimePhase,
  getVisibilityInfo,
} from '../src/features/forecast/skyTheme';

describe('Sky backdrop theme & micro-gauge helpers', () => {
  it('classifies dawn, day, golden hour, and night accurately from sunrise/sunset', () => {
    const rise = '2026-12-23T07:15';
    const set = '2026-12-23T17:30';

    expect(getSkyTimePhase('2026-12-23T07:05', rise, set, false)).toBe('dawn');
    expect(getSkyTimePhase('2026-12-23T12:00', rise, set, true)).toBe('day');
    expect(getSkyTimePhase('2026-12-23T17:00', rise, set, true)).toBe('golden');
    expect(getSkyTimePhase('2026-12-23T21:00', rise, set, false)).toBe('night');
  });

  it('produces distinct dark and light atmospheric backdrops for storm, golden hour, and night', () => {
    const stormDark = getSkyBackdrop('thunderstorm', 'day', true);
    const sunnyLight = getSkyBackdrop('clear-day', 'day', false);
    const nightDark = getSkyBackdrop('clear-night', 'night', true);

    expect(stormDark.ambient).toBe('storm');
    expect(sunnyLight.ambient).toBe('sunbeams');
    expect(nightDark.ambient).toBe('stars');
    expect(stormDark.cardBackground).not.toBe(sunnyLight.cardBackground);
  });

  it('computes daylight arc progress and remaining time accurately', () => {
    const midday = computeDaylightProgress(
      '2026-12-23T12:00',
      '2026-12-23T07:00',
      '2026-12-23T17:00',
    );
    expect(midday.available).toBe(true);
    expect(midday.isDaytime).toBe(true);
    expect(midday.progress).toBeCloseTo(0.5, 2);
    expect(midday.daylightDurationLabel).toBe('10h daylight');
    expect(midday.statusLabel).toBe('5h left');

    const golden = computeDaylightProgress(
      '2026-12-23T16:40',
      '2026-12-23T07:00',
      '2026-12-23T17:00',
    );
    expect(golden.statusLabel).toContain('Golden hour');

    const night = computeDaylightProgress(
      '2026-12-23T22:00',
      '2026-12-23T07:00',
      '2026-12-23T17:00',
    );
    expect(night.isDaytime).toBe(false);
    expect(night.progress).toBeNull();
    expect(night.statusLabel).toBe('Sunrise in 9h');
  });

  it('returns clear human comfort labels for dew point, pressure, visibility, and peak UV', () => {
    expect(getDewPointComfort(42).label).toBe('Crisp & dry');
    expect(getDewPointComfort(55).label).toBe('Comfortable');
    expect(getDewPointComfort(72).label).toBe('Muggy');
    expect(getDewPointComfort(78).label).toBe('Oppressive');

    expect(getPressureInfo(998).label).toBe('Low pressure');
    expect(getPressureInfo(1015).label).toBe('Steady · Normal');
    expect(getPressureInfo(1030).label).toBe('High pressure');

    expect(getVisibilityInfo(10).segments).toBe(4);
    expect(getVisibilityInfo(1.5).segments).toBe(1);

    const peak = findTodayPeakUv(
      [
        { time: '2026-12-23T10:00', uvIndex: 3 } as never,
        { time: '2026-12-23T13:00', uvIndex: 6.4 } as never,
        { time: '2026-12-24T13:00', uvIndex: 9 } as never,
      ],
      '2026-12-23',
    );
    expect(peak).toEqual({ peakUv: 6, peakHourIso: '2026-12-23T13:00' });
  });

  it('builds valid smooth cubic Bezier spline paths for the 36-hour timeline', () => {
    expect(buildSmoothSplinePath([])).toBe('');
    expect(buildSmoothSplinePath([{ x: 35, y: 40 }])).toBe('M 35.0 40.0');
    const path = buildSmoothSplinePath([
      { x: 35, y: 60 },
      { x: 105, y: 20 },
      { x: 175, y: 50 },
    ]);
    expect(path.startsWith('M 35.0 60.0 C ')).toBe(true);
    expect(path.endsWith('175.0 50.0')).toBe(true);
    expect(path).not.toContain('NaN');
  });
});
