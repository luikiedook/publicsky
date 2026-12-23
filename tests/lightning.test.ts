import { describe, expect, it } from 'vitest';
import type { LightningFlash } from '../shared/types';
import {
  buildGlmS3Prefixes,
  capAndPrioritizeFlashes,
  decodeGlmGranuleBuffer,
  parseGlmFilenameEpochSec,
  selectGlmSatellite,
  selectRecentGlmKeys,
} from '../worker/services/lightning';
import {
  bearingDegrees,
  buildLightningGeoJson,
  findNearestLightning,
  formatLightningAge,
  formatLightningDistance,
} from '../src/features/radar/lightningHelpers';

describe('NOAA GOES GLM lightning service helpers', () => {
  it('selects GOES-19 for CONUS/Caribbean and GOES-18 for Alaska/Hawaii', () => {
    expect(selectGlmSatellite('conus').satellite).toBe('GOES-19');
    expect(selectGlmSatellite('carib').satellite).toBe('GOES-19');
    expect(selectGlmSatellite('alaska').satellite).toBe('GOES-18');
    expect(selectGlmSatellite('hawaii').satellite).toBe('GOES-18');
  });

  it('parses exact UTC epoch seconds from official NOAA GLM filenames', () => {
    const key = 'GLM-L2-LCFA/2026/357/06/OR_GLM-L2-LCFA_G19_s20263570628400_e20263570629000_c20263570629020.nc';
    const sec = parseGlmFilenameEpochSec(key);
    expect(sec).toBe(Math.floor(Date.UTC(2026, 11, 23, 6, 29, 0) / 1000));
    expect(parseGlmFilenameEpochSec('invalid.nc')).toBeNull();
  });

  it('includes previous UTC hour prefix during the first 12 minutes of an hour', () => {
    const earlyMs = Date.UTC(2026, 11, 23, 6, 5, 0);
    expect(buildGlmS3Prefixes(earlyMs)).toEqual([
      'GLM-L2-LCFA/2026/357/05/',
      'GLM-L2-LCFA/2026/357/06/',
    ]);

    const midMs = Date.UTC(2026, 11, 23, 6, 30, 0);
    expect(buildGlmS3Prefixes(midMs)).toEqual(['GLM-L2-LCFA/2026/357/06/']);
  });

  it('keeps the 2 freshest 20s granules plus evenly spaced snapshots across 10 minutes', () => {
    const nowEpoch = Math.floor(Date.UTC(2026, 11, 23, 6, 30, 0) / 1000);
    // Generate 30 consecutive 20s keys from 06:20:20 to 06:30:00
    const keys: string[] = [];
    for (let i = 1; i <= 30; i++) {
      const t = new Date((nowEpoch - (30 - i) * 20) * 1000);
      const hh = String(t.getUTCHours()).padStart(2, '0');
      const mm = String(t.getUTCMinutes()).padStart(2, '0');
      const ss = String(t.getUTCSeconds()).padStart(2, '0');
      keys.push(`GLM-L2-LCFA/2026/357/${hh}/OR_GLM-L2-LCFA_G19_s2026357${hh}${mm}${ss}0_e2026357${hh}${mm}${ss}0_c2026357${hh}${mm}${ss}0.nc`);
    }

    const picked = selectRecentGlmKeys(keys, nowEpoch, 600, 8);
    expect(picked.length).toBe(8);
    // First two must be the two newest consecutive 20s granules
    expect(picked[0].epochSec).toBe(nowEpoch);
    expect(picked[1].epochSec).toBe(nowEpoch - 20);
    // Strictly descending order
    for (let i = 1; i < picked.length; i++) {
      expect(picked[i].epochSec).toBeLessThan(picked[i - 1].epochSec);
    }
  });

  it('prioritizes nearby strikes when capping huge flash counts', () => {
    const flashes: LightningFlash[] = [
      { lat: 41.9, lon: -87.7, timeEpochSec: 1000 }, // Right near Chicago
      ...Array.from({ length: 30 }, (_, i) => ({
        lat: 29.0 + i * 0.15,
        lon: -98.0,
        timeEpochSec: 1500 + i, // Newer, but far away in Texas
      })),
    ];

    const capped = capAndPrioritizeFlashes(flashes, 10, 41.88, -87.63);
    expect(capped.length).toBe(10);
    expect(capped.some((f) => f.lat === 41.9 && f.lon === -87.7)).toBe(true);
  });

  it('gracefully returns empty array for non-HDF5 or truncated buffers', async () => {
    expect(await decodeGlmGranuleBuffer(new ArrayBuffer(8), 1000)).toEqual([]);
    const bogus = new TextEncoder().encode('not-an-hdf5-file-at-all-padding-bytes-for-size-check-1234567890');
    expect(await decodeGlmGranuleBuffer(bogus.buffer, 1000)).toEqual([]);
  });
});

describe('client lightning proximity and GeoJSON helpers', () => {
  it('computes compass bearings accurately', () => {
    expect(Math.round(bearingDegrees(40, -90, 41, -90))).toBe(0); // North
    expect(Math.round(bearingDegrees(40, -90, 40, -89))).toBe(90); // East
    expect(Math.round(bearingDegrees(40, -90, 39, -90))).toBe(180); // South
    expect(Math.round(bearingDegrees(40, -90, 40, -91))).toBe(270); // West
  });

  it('finds nearest lightning within 35 miles and hides when quiet', () => {
    const nowSec = 2000;
    const flashes: LightningFlash[] = [
      { lat: 41.8781, lon: -87.82, timeEpochSec: 1920 }, // ~9.8 mi West of Chicago
      { lat: 41.8781, lon: -88.1, timeEpochSec: 1980 }, // ~24 mi West
    ];

    const nearest = findNearestLightning(flashes, 41.8781, -87.6298, nowSec, 35);
    expect(nearest).not.toBeNull();
    expect(nearest?.compass).toBe('W');
    expect(nearest?.distanceMiles).toBeGreaterThan(8);
    expect(nearest?.distanceMiles).toBeLessThan(12);
    expect(nearest?.countWithinRadius).toBe(2);
    expect(formatLightningAge(nearest?.ageSec ?? 0)).toBe('Just now');
    expect(formatLightningDistance(nearest?.distanceMiles ?? 0, 'imperial')).toMatch(/mi$/);
    expect(formatLightningDistance(nearest?.distanceMiles ?? 0, 'metric')).toMatch(/km$/);

    // Distant storm (> 100 mi away) returns null so UI stays uncluttered
    expect(findNearestLightning([{ lat: 29.7, lon: -98.1, timeEpochSec: 1990 }], 41.8781, -87.6298, nowSec, 35)).toBeNull();
  });

  it('orders GeoJSON features oldest-first so fresh flashes paint on top', () => {
    const fc = buildLightningGeoJson(
      [
        { lat: 30, lon: -98, timeEpochSec: 1990 },
        { lat: 31, lon: -98, timeEpochSec: 1500 },
      ],
      2000,
    );
    expect(fc.features[0].geometry.coordinates).toEqual([-98, 31]);
    expect(fc.features[0].properties.ageMin).toBeGreaterThan(fc.features[1].properties.ageMin);
    expect(fc.features[1].geometry.coordinates).toEqual([-98, 30]);
  });
});
