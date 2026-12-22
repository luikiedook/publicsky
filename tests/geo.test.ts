import { describe, expect, it } from 'vitest';
import {
  classifyUSRegion,
  getRadarConfigForRegion,
  hasMovedSignificantly,
  haversineDistanceMiles,
  latLonToTilePixel,
  snapCoordinates,
} from '../shared/geo';

describe('shared/geo', () => {
  it('snaps nearby coordinates to the same ~3 km cache grid cell', () => {
    const a = snapCoordinates(41.8781, -87.6298);
    const b = snapCoordinates(41.8812, -87.6345);
    expect(a).toEqual(b);
    expect(a.lat).toBeCloseTo(41.88, 2);
    expect(a.lon).toBeCloseTo(-87.63, 2);
  });

  it('classifies CONUS, Alaska, Hawaii, Puerto Rico, and non-US locations accurately', () => {
    expect(classifyUSRegion(41.8781, -87.6298)).toBe('conus'); // Chicago
    expect(classifyUSRegion(47.6062, -122.3321)).toBe('conus'); // Seattle
    expect(classifyUSRegion(25.7617, -80.1918)).toBe('conus'); // Miami
    expect(classifyUSRegion(61.2181, -149.9003)).toBe('alaska'); // Anchorage
    expect(classifyUSRegion(21.3069, -157.8583)).toBe('hawaii'); // Honolulu
    expect(classifyUSRegion(18.4655, -66.1057)).toBe('puerto_rico'); // San Juan
    expect(classifyUSRegion(13.4443, 144.7937)).toBe('territories'); // Guam
    expect(classifyUSRegion(51.5074, -0.1278)).toBe('outside_us'); // London
    expect(classifyUSRegion(35.6762, 139.6503)).toBe('outside_us'); // Tokyo
  });

  it('routes CONUS to NEXRAD+HRRR and AK/HI/PR to NOAA MRMS', () => {
    expect(getRadarConfigForRegion('conus')).toEqual({
      mode: 'conus',
      mrmsRegion: null,
      hrrrAvailable: true,
    });
    expect(getRadarConfigForRegion('alaska')).toEqual({
      mode: 'mrms',
      mrmsRegion: 'alaska',
      hrrrAvailable: false,
    });
    expect(getRadarConfigForRegion('hawaii')).toEqual({
      mode: 'mrms',
      mrmsRegion: 'hawaii',
      hrrrAvailable: false,
    });
    expect(getRadarConfigForRegion('puerto_rico')).toEqual({
      mode: 'mrms',
      mrmsRegion: 'carib',
      hrrrAvailable: false,
    });
  });

  it('converts lat/lon to valid Web Mercator tile and pixel coordinates', () => {
    const res = latLonToTilePixel(41.8781, -87.6298, 8);
    expect(res.x).toBe(65);
    expect(res.y).toBe(95);
    expect(res.px).toBeGreaterThanOrEqual(0);
    expect(res.px).toBeLessThan(256);
    expect(res.py).toBeGreaterThanOrEqual(0);
    expect(res.py).toBeLessThan(256);
  });

  it('measures distance accurately and filters indoor GPS jitter below 0.5 miles', () => {
    // ~150 meters drift inside Chicago Loop -> should NOT trigger move
    expect(haversineDistanceMiles(41.8781, -87.6298, 41.8792, -87.6305)).toBeLessThan(0.2);
    expect(hasMovedSignificantly(41.8781, -87.6298, 41.8792, -87.6305)).toBe(false);

    // ~1.5 miles movement (Loop -> Lincoln Park) -> SHOULD trigger move
    expect(haversineDistanceMiles(41.8781, -87.6298, 41.9001, -87.6345)).toBeGreaterThan(1.0);
    expect(hasMovedSignificantly(41.8781, -87.6298, 41.9001, -87.6345)).toBe(true);
  });
});
