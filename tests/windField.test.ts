import { describe, expect, it } from 'vitest';
import type { WindFieldResponse } from '../shared/types';
import {
  buildWindFieldResponse,
  buildWindGridCoords,
  snapWindBounds,
  uvToSpeedAndDir,
  windToUv,
} from '../worker/services/windField';
import {
  computeCrossfadeOpacities,
  computeParityLayerState,
  doesFieldCoverViewport,
  latToMercatorY,
  mercatorYToLat,
  sampleWindAt,
  sampleWindAtTime,
  windSpeedToRgba,
} from '../src/features/radar/windFieldMath';

describe('meteorological wind vector math', () => {
  it('converts cardinal meteorological bearings (blowing FROM) to Cartesian flow (u, v)', () => {
    // North wind (0°): blows South -> u=0, v=-15
    expect(windToUv(15, 0)).toEqual({ u: -0, v: -15 });
    // East wind (90°): blows West -> u=-15, v=0
    expect(windToUv(15, 90)).toEqual({ u: -15, v: -0 });
    // South wind (180°): blows North -> u=0, v=+15
    expect(windToUv(15, 180)).toEqual({ u: -0, v: 15 });
    // West wind (270°): blows East -> u=+15, v=0
    expect(windToUv(15, 270)).toEqual({ u: 15, v: 0 });
  });

  it('recovers exact speed and compass bearing via uvToSpeedAndDir round-trip', () => {
    for (const deg of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const { u, v } = windToUv(20, deg);
      const out = uvToSpeedAndDir(u, v);
      expect(out.speedMph).toBeCloseTo(20, 0);
      expect(Math.round(out.fromDeg) % 360).toBe(deg);
    }
  });
});

describe('snapWindBounds and wind grid builder', () => {
  it('pads and quantizes nearby viewports to identical edge-cacheable tiles', () => {
    const a = snapWindBounds({ south: 39.2, west: -90.4, north: 44.5, east: -84.1 });
    const b = snapWindBounds({ south: 39.4, west: -90.1, north: 44.7, east: -83.8 });
    expect(a).toEqual(b);
    // Must fully cover both input viewports with room to spare
    expect(a.south).toBeLessThanOrEqual(39.2);
    expect(a.north).toBeGreaterThanOrEqual(44.7);
    expect(a.west).toBeLessThanOrEqual(-90.4);
    expect(a.east).toBeGreaterThanOrEqual(-83.8);
  });

  it('clamps extreme bounds cleanly within valid Mercator latitudes', () => {
    const snapped = snapWindBounds({ south: -89, west: -210, north: 89, east: 210 });
    expect(snapped.south).toBeGreaterThanOrEqual(-78);
    expect(snapped.north).toBeLessThanOrEqual(78);
    expect(snapped.west).toBeGreaterThanOrEqual(-179);
    expect(snapped.east).toBeLessThanOrEqual(179);
  });

  it('builds a valid multi-frame WindFieldResponse from Open-Meteo batch output', () => {
    const bounds = { south: 36, west: -94, north: 46, east: -82 };
    const { lats, lons } = buildWindGridCoords(bounds, 2, 2);
    expect(lats).toEqual([36, 36, 46, 46]);
    expect(lons).toEqual([-94, -82, -94, -82]);

    const hourlyTimes = Array.from({ length: 25 }, (_, i) => {
      const hh = String(i % 24).padStart(2, '0');
      const day = i >= 24 ? '24' : '23';
      return `2026-12-${day}T${hh}:00`;
    });

    const points = lats.map((lat, i) => ({
      latitude: lat,
      longitude: lons[i],
      current: {
        time: '2026-12-23T00:15',
        wind_speed_10m: 10 + i * 2,
        wind_direction_10m: 270,
        wind_gusts_10m: 18 + i * 2,
      },
      hourly: {
        time: hourlyTimes,
        wind_speed_10m: Array(25).fill(14),
        wind_direction_10m: Array(25).fill(180),
        wind_gusts_10m: Array(25).fill(22),
      },
    }));

    const field = buildWindFieldResponse(points, bounds, 2, 2, '2026-12-23T00:15:00Z');
    expect(field).not.toBeNull();
    expect(field?.frames.length).toBe(25);
    expect(field?.frames.map((f) => f.offsetHours)).toEqual(
      Array.from({ length: 25 }, (_, i) => i),
    );
    // Frame 0 is West wind (270°) -> blowing East (+u, v=0)
    expect(field?.frames[0].u[0]).toBe(10);
    expect(field?.frames[0].v[0]).toBeCloseTo(0, 1);
    // Frame 1 (+1h) is South wind (180°) -> blowing North (u=0, +v)
    expect(field?.frames[1].u[0]).toBeCloseTo(0, 1);
    expect(field?.frames[1].v[0]).toBe(14);
  });
});

describe('client wind interpolation, Mercator projection, and palette', () => {
  const sampleField: WindFieldResponse = {
    provider: 'open-meteo',
    generatedAt: '2026-12-23T00:00:00Z',
    rows: 2,
    cols: 2,
    bounds: { south: 40, west: -90, north: 44, east: -84 },
    frames: [
      {
        time: '2026-12-23T00:00:00Z',
        offsetHours: 0,
        // Row 0 (lat 40): u=[10, 20], Row 1 (lat 44): u=[10, 20]; v=0 everywhere (West wind)
        u: [10, 20, 10, 20],
        v: [0, 0, 0, 0],
        gust: [15, 30, 15, 30],
      },
    ],
  };

  it('interpolates wind vector and gusts accurately at midpoint', () => {
    const mid = sampleWindAt(sampleField, 0, 42, -87, 'bilinear');
    expect(mid).not.toBeNull();
    expect(mid?.u).toBeCloseTo(15, 2);
    expect(mid?.v).toBeCloseTo(0, 2);
    expect(mid?.speedMph).toBeCloseTo(15, 2);
    expect(mid?.gustMph).toBeCloseTo(22.5, 2);
    expect(Math.round(mid?.fromDeg ?? -1)).toBe(270);
  });

  it('returns null outside field bounds', () => {
    expect(sampleWindAt(sampleField, 0, 50, -87)).toBeNull();
  });

  it('inverts Web Mercator Y back to geographic latitude cleanly across all US latitudes', () => {
    for (const lat of [18.5, 21.3, 35.0, 41.88, 61.2]) {
      expect(mercatorYToLat(latToMercatorY(lat))).toBeCloseTo(lat, 5);
    }
  });

  it('scales heatmap opacity smoothly from calm to gale speeds', () => {
    const calm = windSpeedToRgba(0, true);
    const breezy = windSpeedToRgba(15, true);
    const gale = windSpeedToRgba(50, true);
    expect(calm[3]).toBeLessThan(breezy[3]);
    expect(breezy[3]).toBeLessThan(gale[3]);
  });

  it('detects when viewport stays inside grid vs pans outside or zooms deeply', () => {
    expect(
      doesFieldCoverViewport(sampleField, { south: 41, west: -89, north: 43, east: -85 }),
    ).toBe(true);
    expect(
      doesFieldCoverViewport(sampleField, { south: 39, west: -89, north: 43, east: -85 }),
    ).toBe(false);
  });

  it('interpolates wind smoothly across fractional hours without 359°->0° wrap glitches', () => {
    const rotatingField: WindFieldResponse = {
      ...sampleField,
      frames: [
        {
          time: '2026-12-23T00:00:00Z',
          offsetHours: 0,
          // 350° wind (~NNW) vs 10° wind (~NNE): Cartesian midpoint is pure 0° North wind
          u: [1.74, 1.74, 1.74, 1.74],
          v: [-9.85, -9.85, -9.85, -9.85],
          gust: [14, 14, 14, 14],
        },
        {
          time: '2026-12-23T01:00:00Z',
          offsetHours: 1,
          u: [-1.74, -1.74, -1.74, -1.74],
          v: [-9.85, -9.85, -9.85, -9.85],
          gust: [20, 20, 20, 20],
        },
      ],
    };

    const half = sampleWindAtTime(rotatingField, 0.5, 42, -87);
    expect(half).not.toBeNull();
    expect(half?.u).toBeCloseTo(0, 2);
    expect(half?.v).toBeCloseTo(-9.85, 2);
    expect(Math.round(half?.fromDeg ?? -1) % 360).toBe(0);
    expect(half?.gustMph).toBeCloseTo(17, 1);
  });

  it('preserves constant Porter-Duff total opacity across dual-layer parity crossfades', () => {
    const base = 0.66;
    for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
      const { opacityA, opacityB } = computeCrossfadeOpacities(base, frac);
      const total = opacityB + opacityA * (1 - opacityB);
      expect(total).toBeCloseTo(base, 5);
    }

    // Crossing from hour 0->1->2 keeps Layer B stable across 1.0 while Layer A swaps at opacity 0
    const before1 = computeParityLayerState(0.99, 25, base);
    const at1 = computeParityLayerState(1.0, 25, base);
    const after1 = computeParityLayerState(1.01, 25, base);
    expect(before1.oddIdx).toBe(1);
    expect(at1.oddIdx).toBe(1);
    expect(at1.opacityA).toBeCloseTo(0, 5);
    expect(at1.opacityB).toBeCloseTo(base, 5);
    expect(after1.oddIdx).toBe(1);
    expect(after1.evenIdx).toBe(2);
  });
});
