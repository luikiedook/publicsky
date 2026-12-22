import type { USRegion } from './types';

export const GRID_STEP_DEG = 0.03; // ~3.3 km latitude step

/**
 * Snap coordinates to an ~3 km grid cell for high edge-cache hit rates
 * while remaining within HRRR (3 km) and NWS (2.5 km) spatial resolution.
 */
export function snapCoordinates(
  lat: number,
  lon: number,
  step = GRID_STEP_DEG,
): { lat: number; lon: number } {
  const snappedLat = Number((Math.round(lat / step) * step).toFixed(4));
  const snappedLon = Number((Math.round(lon / step) * step).toFixed(4));
  return { lat: snappedLat, lon: snappedLon };
}

/**
 * Classify US coordinates into CONUS vs Alaska, Hawaii, Puerto Rico/USVI,
 * Pacific/Atlantic territories, or outside the United States.
 */
export function classifyUSRegion(lat: number, lon: number): USRegion {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 'outside_us';

  // Contiguous 48 states (broad bounding box, excluding far-north Canada & south Mexico)
  if (lat >= 24.3 && lat <= 49.5 && lon >= -125.0 && lon <= -66.8) {
    return 'conus';
  }

  // Alaska (including Aleutians crossing the antimeridian)
  if (
    lat >= 51.0 &&
    lat <= 71.6 &&
    ((lon >= -179.9 && lon <= -129.9) || (lon >= 172.0 && lon <= 180.0))
  ) {
    return 'alaska';
  }

  // Hawaii
  if (lat >= 18.8 && lat <= 22.5 && lon >= -160.5 && lon <= -154.6) {
    return 'hawaii';
  }

  // Puerto Rico & US Virgin Islands
  if (lat >= 17.5 && lat <= 18.6 && lon >= -67.5 && lon <= -64.4) {
    return 'puerto_rico';
  }

  // Guam & Northern Mariana Islands
  if (lat >= 13.1 && lat <= 20.6 && lon >= 144.5 && lon <= 146.2) {
    return 'territories';
  }

  // American Samoa
  if (lat >= -14.6 && lat <= -11.0 && lon >= -171.2 && lon <= -168.0) {
    return 'territories';
  }

  return 'outside_us';
}

export function getRadarConfigForRegion(region: USRegion): {
  mode: 'conus' | 'mrms';
  mrmsRegion: 'alaska' | 'hawaii' | 'carib' | null;
  hrrrAvailable: boolean;
} {
  if (region === 'conus') {
    return { mode: 'conus', mrmsRegion: null, hrrrAvailable: true };
  }
  if (region === 'alaska') {
    return { mode: 'mrms', mrmsRegion: 'alaska', hrrrAvailable: false };
  }
  if (region === 'hawaii') {
    return { mode: 'mrms', mrmsRegion: 'hawaii', hrrrAvailable: false };
  }
  if (region === 'puerto_rico') {
    return { mode: 'mrms', mrmsRegion: 'carib', hrrrAvailable: false };
  }
  return { mode: 'mrms', mrmsRegion: 'hawaii', hrrrAvailable: false };
}

/**
 * Convert geographic coordinates to Web Mercator slippy-map tile and pixel coordinates.
 */
export function latLonToTilePixel(
  lat: number,
  lon: number,
  zoom: number,
  tileSize = 256,
): { x: number; y: number; px: number; py: number } {
  const n = 2 ** zoom;
  const xFloat = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yFloat =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const x = Math.floor(xFloat);
  const y = Math.floor(yFloat);
  const px = Math.min(tileSize - 1, Math.max(0, Math.floor((xFloat - x) * tileSize)));
  const py = Math.min(tileSize - 1, Math.max(0, Math.floor((yFloat - y) * tileSize)));

  return { x, y, px, py };
}

/**
 * Great-circle distance in statute miles between two latitude/longitude points.
 */
export function haversineDistanceMiles(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const earthRadiusMiles = 3958.7613;
  return 2 * earthRadiusMiles * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Return true when coordinates moved far enough to warrant updating live weather & radar
 * (defaults to 0.5 miles / ~800 m to ignore indoor GPS drift while following travel).
 */
export function hasMovedSignificantly(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
  thresholdMiles = 0.5,
): boolean {
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return true;
  return haversineDistanceMiles(lat1, lon1, lat2, lon2) >= thresholdMiles;
}
