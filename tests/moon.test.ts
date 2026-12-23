import { describe, expect, it } from 'vitest';
import {
  findNextMoonPhaseDate,
  getMoonPhase,
  getMoonRiseSet,
  getUpcomingMoonPhases,
} from '../shared/moon';
import { buildMoonLitPath } from '../src/components/MoonPhaseGraphic';

describe('Astronomical Moon ephemeris (Meeus)', () => {
  it('accurately identifies the April 8, 2024 total solar eclipse New Moon', () => {
    // Exact New Moon / Total Solar Eclipse peak: 2024-04-08T18:21Z
    const info = getMoonPhase(new Date('2024-04-08T18:21:00Z'));
    expect(info.phaseId).toBe('new-moon');
    expect(info.phaseName).toBe('New Moon');
    expect(info.illumination).toBeLessThan(0.01);
    expect(info.illuminationPct).toBe(0);
  });

  it('accurately identifies the Dec 24, 2026 Full Cold Moon', () => {
    // Exact Full Moon: 2026-12-24T01:28Z (evening of Dec 23 in US Central!)
    const info = getMoonPhase(new Date('2026-12-24T01:28:00Z'));
    expect(info.phaseId).toBe('full-moon');
    expect(info.phaseName).toBe('Full Moon');
    expect(info.illumination).toBeGreaterThan(0.99);
    expect(info.illuminationPct).toBe(100);
    expect(info.phase).toBeGreaterThan(0.49);
    expect(info.phase).toBeLessThan(0.51);
  });

  it('accurately identifies First Quarter and Last Quarter phases', () => {
    // First Quarter: 2026-12-17T05:42Z
    const fq = getMoonPhase(new Date('2026-12-17T05:42:00Z'));
    expect(fq.phaseId).toBe('first-quarter');
    expect(fq.illuminationPct).toBeGreaterThanOrEqual(48);
    expect(fq.illuminationPct).toBeLessThanOrEqual(52);
    expect(fq.isWaxing).toBe(true);

    // Last Quarter: 2026-12-30T18:59Z
    const lq = getMoonPhase(new Date('2026-12-30T18:59:00Z'));
    expect(lq.phaseId).toBe('last-quarter');
    expect(lq.illuminationPct).toBeGreaterThanOrEqual(48);
    expect(lq.illuminationPct).toBeLessThanOrEqual(52);
    expect(lq.isWaxing).toBe(false);
  });

  it('computes realistic Earth-Moon distance within perigee..apogee bounds', () => {
    const info = getMoonPhase(new Date('2026-12-23T23:50:00Z'));
    expect(info.distanceKm).toBeGreaterThan(355_000);
    expect(info.distanceKm).toBeLessThan(408_000);
  });

  it('finds next exact Full Moon within 15 minutes of published USNO time', () => {
    // Search from 10 days before Dec 24, 2026 01:28 UTC
    const nextFull = findNextMoonPhaseDate(new Date('2026-12-14T00:00:00Z'), 180);
    const actualMs = Date.parse('2026-12-24T01:28:00Z');
    const diffMinutes = Math.abs(nextFull.getTime() - actualMs) / 60_000;
    expect(diffMinutes).toBeLessThan(15);

    const milestones = getUpcomingMoonPhases(new Date('2026-12-14T00:00:00Z'));
    expect(milestones).toHaveLength(4);
    expect(milestones[0].date.getTime()).toBeLessThan(milestones[1].date.getTime());
    expect(milestones[1].date.getTime()).toBeLessThan(milestones[2].date.getTime());
    expect(milestones[2].date.getTime()).toBeLessThan(milestones[3].date.getTime());
  });

  it('computes reasonable moonrise and moonset for Austin, TX near Full Moon', () => {
    // Near Full Moon (Dec 23, 2026), Moon rises near sunset (~5 PM CST) and sets near sunrise (~7 AM CST)
    const rs = getMoonRiseSet(
      '2026-12-23',
      30.2672,
      -97.7431,
      'America/Chicago',
      new Date('2026-12-24T00:00:00Z'),
    );
    expect(rs.moonrise).not.toBeNull();
    expect(rs.moonset).not.toBeNull();
    // Moonrise in Austin on Dec 23, 2026 should be between 4 PM and 6:30 PM CST
    const riseHourCst = Number(
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Chicago',
        hour: 'numeric',
        hour12: false,
      }).format(rs.moonrise!),
    );
    expect(riseHourCst).toBeGreaterThanOrEqual(16);
    expect(riseHourCst).toBeLessThanOrEqual(18);
  });

  it('generates valid SVG terminator paths across the full lunar cycle', () => {
    expect(buildMoonLitPath(50, 50, 41, 0)).toBe('');
    expect(buildMoonLitPath(50, 50, 41, 0.5)).toContain('A 41 41 0 1 1');
    // Waxing crescent curves right (outer sweep 1, terminator sweep 0)
    expect(buildMoonLitPath(50, 50, 41, 0.12)).toMatch(/A 41 41 0 0 1 .* A [\d.]+ 41 0 0 0/);
    // Waxing gibbous bulges left (outer sweep 1, terminator sweep 1)
    expect(buildMoonLitPath(50, 50, 41, 0.38)).toMatch(/A 41 41 0 0 1 .* A [\d.]+ 41 0 0 1/);
    // Waning gibbous bulges right (outer sweep 0, terminator sweep 0)
    expect(buildMoonLitPath(50, 50, 41, 0.62)).toMatch(/A 41 41 0 0 0 .* A [\d.]+ 41 0 0 0/);
    // Waning crescent curves left (outer sweep 0, terminator sweep 1)
    expect(buildMoonLitPath(50, 50, 41, 0.88)).toMatch(/A 41 41 0 0 0 .* A [\d.]+ 41 0 0 1/);
  });
});
