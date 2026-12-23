import type { WindFieldBounds, WindFieldFrame, WindFieldResponse } from '../../shared/types';

export const WIND_GRID_ROWS = 7;
export const WIND_GRID_COLS = 7;

const LAT_SPAN_TIERS = [4, 8, 16, 32, 56] as const;
const LON_SPAN_TIERS = [6, 12, 24, 48, 84] as const;
const MAX_FORECAST_HOURS = 24;

export interface OpenMeteoWindPoint {
  latitude: number;
  longitude: number;
  current?: {
    time?: string;
    wind_speed_10m?: number | null;
    wind_direction_10m?: number | null;
    wind_gusts_10m?: number | null;
  };
  hourly?: {
    time?: string[];
    wind_speed_10m?: Array<number | null>;
    wind_direction_10m?: Array<number | null>;
    wind_gusts_10m?: Array<number | null>;
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function pickTier(span: number, tiers: readonly number[]): number {
  for (const t of tiers) {
    if (span <= t) return t;
  }
  return tiers[tiers.length - 1];
}

/**
 * Convert meteorological 10m wind (speed in mph, direction in degrees the wind blows FROM:
 * 0° = N blowing South, 90° = E blowing West, 180° = S blowing North, 270° = W blowing East)
 * into Cartesian flow vector components (u = eastward mph, v = northward mph).
 */
export function windToUv(speedMph: number, fromDeg: number): { u: number; v: number } {
  const safeSpeed = Number.isFinite(speedMph) && speedMph > 0 ? speedMph : 0;
  const safeDeg = Number.isFinite(fromDeg) ? fromDeg : 0;
  const rad = (safeDeg * Math.PI) / 180;
  return {
    u: round1(-safeSpeed * Math.sin(rad)),
    v: round1(-safeSpeed * Math.cos(rad)),
  };
}

/**
 * Recover wind speed (mph) and meteorological "blowing FROM" bearing (0..360°)
 * from Cartesian flow components (u = eastward, v = northward).
 */
export function uvToSpeedAndDir(u: number, v: number): { speedMph: number; fromDeg: number } {
  const speedMph = Math.hypot(u, v);
  if (speedMph < 0.05) {
    return { speedMph: 0, fromDeg: 0 };
  }
  const fromDeg = ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360;
  return { speedMph, fromDeg };
}

/**
 * Expand and quantize a viewport bounding box into discrete edge-cache-friendly
 * regional tiles with generous padding so small pans/zooms reuse cached wind grids.
 */
export function snapWindBounds(raw: WindFieldBounds): WindFieldBounds {
  const safeSouth = clamp(Math.min(raw.south, raw.north), -78, 78);
  const safeNorth = clamp(Math.max(raw.south, raw.north), -78, 78);

  // Normalize longitude bounds gracefully when MapLibre spans across the antimeridian
  let safeWest = raw.west;
  let safeEast = raw.east;
  if (!Number.isFinite(safeWest) || !Number.isFinite(safeEast)) {
    safeWest = -125;
    safeEast = -66;
  }
  let rawLonSpan = Math.abs(safeEast - safeWest);
  if (rawLonSpan > 160) {
    rawLonSpan = 84;
  }
  let centerLon = (safeWest + safeEast) / 2;
  while (centerLon > 180) centerLon -= 360;
  while (centerLon < -180) centerLon += 360;

  const rawLatSpan = Math.max(0.5, safeNorth - safeSouth);
  const centerLat = (safeSouth + safeNorth) / 2;

  // Pad viewport by ~1.5x so moderate panning never crosses the edge of the grid
  const latSpan = pickTier(rawLatSpan * 1.5, LAT_SPAN_TIERS);
  const lonSpan = pickTier(Math.max(0.5, rawLonSpan) * 1.5, LON_SPAN_TIERS);

  const stepLat = latSpan / 4;
  const stepLon = lonSpan / 4;

  const snappedCenterLat = Math.round(centerLat / stepLat) * stepLat;
  const snappedCenterLon = Math.round(centerLon / stepLon) * stepLon;

  let south = snappedCenterLat - latSpan / 2;
  let north = snappedCenterLat + latSpan / 2;
  if (south < -78) {
    south = -78;
    north = Math.min(78, south + latSpan);
  }
  if (north > 78) {
    north = 78;
    south = Math.max(-78, north - latSpan);
  }

  let west = snappedCenterLon - lonSpan / 2;
  let east = snappedCenterLon + lonSpan / 2;
  if (west < -179) {
    west = -179;
    east = Math.min(179, west + lonSpan);
  }
  if (east > 179) {
    east = 179;
    west = Math.max(-179, east - lonSpan);
  }

  return {
    south: Number(south.toFixed(2)),
    west: Number(west.toFixed(2)),
    north: Number(north.toFixed(2)),
    east: Number(east.toFixed(2)),
  };
}

/**
 * Generate row-major (south -> north, west -> east) coordinate arrays for a wind grid.
 */
export function buildWindGridCoords(
  bounds: WindFieldBounds,
  rows = WIND_GRID_ROWS,
  cols = WIND_GRID_COLS,
): { lats: number[]; lons: number[] } {
  const lats: number[] = [];
  const lons: number[] = [];
  for (let r = 0; r < rows; r++) {
    const lat = bounds.south + ((bounds.north - bounds.south) * r) / Math.max(1, rows - 1);
    for (let c = 0; c < cols; c++) {
      const lon = bounds.west + ((bounds.east - bounds.west) * c) / Math.max(1, cols - 1);
      lats.push(Number(lat.toFixed(3)));
      lons.push(Number(lon.toFixed(3)));
    }
  }
  return { lats, lons };
}

function normalizeUtcIso(rawTime: string | undefined, fallbackIso: string): string {
  if (!rawTime) return fallbackIso;
  if (rawTime.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(rawTime)) return rawTime;
  return `${rawTime}:00Z`.replace(/:\d{2}:\d{2}:00Z$/, (m) => `${m.slice(0, 6)}Z`);
}

/**
 * Transform an Open-Meteo multi-point batch response into PublicSky's compact WindFieldResponse.
 */
export function buildWindFieldResponse(
  points: OpenMeteoWindPoint[],
  bounds: WindFieldBounds,
  rows = WIND_GRID_ROWS,
  cols = WIND_GRID_COLS,
  nowIso: string = new Date().toISOString(),
): WindFieldResponse | null {
  const expected = rows * cols;
  if (!Array.isArray(points) || points.length !== expected) {
    return null;
  }

  const frames: WindFieldFrame[] = [];

  // Frame 0: Live current 10m wind field
  const nowU: number[] = [];
  const nowV: number[] = [];
  const nowGust: number[] = [];
  const sampleNowTime = points[0]?.current?.time;

  for (let i = 0; i < expected; i++) {
    const pt = points[i];
    const speed = pt?.current?.wind_speed_10m ?? pt?.hourly?.wind_speed_10m?.[0] ?? 0;
    const dir = pt?.current?.wind_direction_10m ?? pt?.hourly?.wind_direction_10m?.[0] ?? 0;
    const gust = pt?.current?.wind_gusts_10m ?? pt?.hourly?.wind_gusts_10m?.[0] ?? speed;
    const { u, v } = windToUv(speed, dir);
    nowU.push(u);
    nowV.push(v);
    nowGust.push(round1(Math.max(speed, Number.isFinite(gust) ? gust : speed)));
  }

  frames.push({
    time: normalizeUtcIso(sampleNowTime, nowIso),
    offsetHours: 0,
    u: nowU,
    v: nowV,
    gust: nowGust,
  });

  // Future hourly frames: +1h through +24h (all 25 snapshots from the single Open-Meteo call)
  const sampleHourlyTimes = points[0]?.hourly?.time ?? [];
  for (let offset = 1; offset <= MAX_FORECAST_HOURS; offset++) {
    if (offset >= sampleHourlyTimes.length) break;
    const uArr: number[] = [];
    const vArr: number[] = [];
    const gustArr: number[] = [];

    for (let i = 0; i < expected; i++) {
      const h = points[i]?.hourly;
      const speed = h?.wind_speed_10m?.[offset] ?? 0;
      const dir = h?.wind_direction_10m?.[offset] ?? 0;
      const gust = h?.wind_gusts_10m?.[offset] ?? speed;
      const { u, v } = windToUv(speed, dir);
      uArr.push(u);
      vArr.push(v);
      gustArr.push(round1(Math.max(speed, Number.isFinite(gust) ? gust : speed)));
    }

    frames.push({
      time: normalizeUtcIso(sampleHourlyTimes[offset], nowIso),
      offsetHours: offset,
      u: uArr,
      v: vArr,
      gust: gustArr,
    });
  }

  return {
    provider: 'open-meteo',
    generatedAt: nowIso,
    rows,
    cols,
    bounds,
    frames,
  };
}

/**
 * Fetch a 7×7 regional 10m wind vector & gust field (live + 24h forecast) in a single
 * Open-Meteo multi-point request.
 */
export async function fetchWindField(
  bounds: WindFieldBounds,
  userAgent: string,
): Promise<WindFieldResponse | null> {
  const { lats, lons } = buildWindGridCoords(bounds, WIND_GRID_ROWS, WIND_GRID_COLS);
  const params = new URLSearchParams({
    latitude: lats.join(','),
    longitude: lons.join(','),
    current: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    forecast_hours: '25',
    wind_speed_unit: 'mph',
    timezone: 'UTC',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params.toString()}`, {
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as OpenMeteoWindPoint[] | OpenMeteoWindPoint;
    const list = Array.isArray(raw) ? raw : [raw];
    return buildWindFieldResponse(list, bounds, WIND_GRID_ROWS, WIND_GRID_COLS);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
