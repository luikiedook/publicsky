import { haversineDistanceMiles } from '../../../shared/geo';
import type { LightningFlash, UnitSystem } from '../../../shared/types';
import { compassDirection } from '../../../shared/weatherCodes';

/**
 * Official NOAA nowCOAST GeoServer WMS layer for US NLDN ground-based lightning strike density.
 * Renders cleanly with transparent background and CORS enabled.
 */
export const NOWCOAST_LIGHTNING_DENSITY_TILE_URL =
  'https://nowcoast.noaa.gov/geoserver/ows?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&FORMAT=image/png&TRANSPARENT=true&LAYERS=lightning_detection:ldn_lightning_strike_density&CRS=EPSG:3857&WIDTH=512&HEIGHT=512&BBOX={bbox-epsg-3857}';

export interface NearestLightningSummary {
  distanceMiles: number;
  compass: string;
  ageSec: number;
  countWithinRadius: number;
}

export interface LightningFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: {
      type: 'Point';
      coordinates: [number, number];
    };
    properties: {
      ageMin: number;
    };
  }>;
}

/**
 * Compute initial compass bearing (0..360°, 0 = North, 90 = East) from point 1 to point 2.
 */
export function bearingDegrees(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * Convert raw GOES GLM flashes into a MapLibre GeoJSON FeatureCollection ordered oldest-first
 * so freshest incandescent flashes always render cleanly on top of older fading detections.
 */
export function buildLightningGeoJson(
  flashes: LightningFlash[],
  nowEpochSec: number = Math.floor(Date.now() / 1000),
): LightningFeatureCollection {
  const ordered = [...flashes].sort((a, b) => a.timeEpochSec - b.timeEpochSec);
  return {
    type: 'FeatureCollection',
    features: ordered.map((f) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [f.lon, f.lat],
      },
      properties: {
        ageMin: Math.max(0, Math.min(15, (nowEpochSec - f.timeEpochSec) / 60)),
      },
    })),
  };
}

/**
 * Find the closest detected lightning flash within `maxDistanceMiles` of the active location.
 * Returns null when skies are quiet so the proximity badge stays hidden with zero clutter.
 */
export function findNearestLightning(
  flashes: LightningFlash[],
  lat: number,
  lon: number,
  nowEpochSec: number = Math.floor(Date.now() / 1000),
  maxDistanceMiles = 35,
): NearestLightningSummary | null {
  let closest: LightningFlash | null = null;
  let closestDist = Infinity;
  let countWithinRadius = 0;

  for (const f of flashes) {
    const dist = haversineDistanceMiles(lat, lon, f.lat, f.lon);
    if (dist <= maxDistanceMiles) {
      countWithinRadius += 1;
      if (dist < closestDist) {
        closestDist = dist;
        closest = f;
      }
    }
  }

  if (!closest) return null;

  const bearing = bearingDegrees(lat, lon, closest.lat, closest.lon);
  return {
    distanceMiles: closestDist,
    compass: compassDirection(bearing),
    ageSec: Math.max(0, nowEpochSec - closest.timeEpochSec),
    countWithinRadius,
  };
}

export function formatLightningDistance(distanceMiles: number, units: UnitSystem): string {
  if (units === 'metric') {
    const km = distanceMiles * 1.60934;
    return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
  }
  return distanceMiles < 10 ? `${distanceMiles.toFixed(1)} mi` : `${Math.round(distanceMiles)} mi`;
}

export function formatLightningAge(ageSec: number): string {
  if (ageSec < 90) return 'Just now';
  return `${Math.max(1, Math.round(ageSec / 60))}m ago`;
}
