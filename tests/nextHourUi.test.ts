import { describe, expect, it } from 'vitest';
import type { NextHourPoint } from '../shared/types';
import {
  buildClampedPrecipSpline,
  describePrecipIntensity,
  findNextHourMarker,
  formatOffsetClockTime,
} from '../src/features/forecast/NextHourPrecip';

function makePoint(min: number, rate: number, intensity: NextHourPoint['intensity']): NextHourPoint {
  return {
    time: '2026-12-23T21:00',
    minutesFromNow: min,
    precipRateMmHr: rate,
    precipProb: intensity === 'none' ? 10 : 80,
    intensity,
    precipType: intensity === 'none' ? 'none' : 'rain',
    source: 'hrrr',
  };
}

describe('NextHourPrecip Dark Sky curve helpers', () => {
  it('keeps flat zero-precip baselines flat and ramps smoothly without NaN or overshoot', () => {
    const path = buildClampedPrecipSpline(
      [
        { x: 42, y: 126 },
        { x: 84, y: 126 },
        { x: 126, y: 92 },
        { x: 168, y: 40 },
        { x: 210, y: 126 },
      ],
      22,
      126,
    );
    expect(path).toContain('M 42.0 126.0 L 84.0 126.0');
    expect(path).toContain(' C ');
    expect(path).not.toContain('NaN');
  });

  it('picks Starts, Stops, and Peak callout markers accurately', () => {
    const starting = [
      makePoint(0, 0, 'none'),
      makePoint(5, 0, 'none'),
      makePoint(10, 0, 'none'),
      makePoint(15, 1.2, 'light'),
      makePoint(20, 3.0, 'moderate'),
    ];
    expect(findNextHourMarker(starting)).toEqual({ index: 3, label: 'Starts ~15m' });

    const stopping = [
      makePoint(0, 2.0, 'light'),
      makePoint(5, 1.0, 'light'),
      makePoint(10, 0, 'none'),
    ];
    expect(findNextHourMarker(stopping)).toEqual({ index: 2, label: 'Stops ~10m' });

    const continuing = [
      makePoint(0, 1.2, 'light'),
      makePoint(5, 4.5, 'moderate'),
      makePoint(10, 2.0, 'light'),
    ];
    expect(findNextHourMarker(continuing)).toEqual({ index: 1, label: 'Peak ~5m' });

    expect(findNextHourMarker([makePoint(0, 0, 'none')])).toBeNull();
  });

  it('formats intensity labels and offset clock times cleanly', () => {
    expect(describePrecipIntensity('moderate', 'rain')).toBe('Moderate rain');
    expect(describePrecipIntensity('drizzle', 'snow')).toBe('Flurries');
    expect(describePrecipIntensity('none', 'none')).toBe('Dry');

    expect(formatOffsetClockTime('2026-12-24T03:00:00Z', 0, 'America/Chicago')).toBe('Now');
    expect(formatOffsetClockTime('2026-12-24T03:00:00Z', 15, 'America/Chicago')).toBe('9:15 PM');
  });
});
