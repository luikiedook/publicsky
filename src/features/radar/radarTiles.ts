import type maplibregl from 'maplibre-gl';
import type {
  RadarManifestResponse,
  RadarPaletteId,
  RadarSatelliteFrame,
} from '../../../shared/types';

export interface RadarPaletteOption {
  id: RadarPaletteId;
  label: string;
  schemeId: number;
  legendGradient: string;
}

export const RADAR_PALETTES: RadarPaletteOption[] = [
  {
    id: 'darksky',
    label: 'Dark Sky',
    schemeId: 8,
    legendGradient:
      'linear-gradient(90deg, #9ec5fe 0%, #3b7ddd 30%, #4f46e5 62%, #d946ef 84%, #f43f5e 100%)',
  },
  {
    id: 'universal-blue',
    label: 'Blue',
    schemeId: 2,
    legendGradient:
      'linear-gradient(90deg, #7dd3fc 0%, #0284c7 35%, #1d4ed8 58%, #facc15 80%, #ef4444 100%)',
  },
  {
    id: 'classic',
    label: 'Classic',
    schemeId: 4,
    legendGradient:
      'linear-gradient(90deg, #4ade80 0%, #16a34a 35%, #15803d 55%, #facc15 78%, #ef4444 100%)',
  },
  {
    id: 'nexrad',
    label: 'NEXRAD',
    schemeId: 6,
    legendGradient:
      'linear-gradient(90deg, #38bdf8 0%, #22c55e 32%, #eab308 60%, #f97316 78%, #ef4444 90%, #d946ef 100%)',
  },
];

export const NOAA_MRMS_LEGEND_GRADIENT =
  'linear-gradient(90deg, #60a5fa 0%, #22c55e 32%, #eab308 60%, #f97316 78%, #ef4444 90%, #d946ef 100%)';

export interface ResolvedRadarFrame {
  id: string;
  label: string;
  kind: 'past' | 'now' | 'future';
  offsetMinutes: number;
  timeEpochSec: number;
  tileUrl: string;
  tileSize: number;
  satelliteId: string | null;
}

export interface ResolvedSatelliteLayer {
  id: string;
  tileUrl: string;
  timeEpochSec: number;
}

export function getRadarPalette(id: RadarPaletteId): RadarPaletteOption {
  return RADAR_PALETTES.find((p) => p.id === id) ?? RADAR_PALETTES[0];
}

/**
 * OpenFreeMap vector basemap styles:
 * - Fiord: deep Dark Sky–style slate-navy for dark mode
 * - Positron: crisp minimal light canvas for light mode
 */
export function openFreeMapStyleUrl(dark: boolean): string {
  return dark
    ? 'https://tiles.openfreemap.org/styles/fiord'
    : 'https://tiles.openfreemap.org/styles/positron';
}

/**
 * Find the lowest boundary or symbol (text label) layer in the current MapLibre style
 * so weather radar and satellite overlays render UNDER state lines, highway shields,
 * and city names instead of obscuring them.
 */
export function findRadarInsertBeforeId(map: maplibregl.Map): string | undefined {
  const layers = map.getStyle()?.layers ?? [];
  for (const layer of layers) {
    if (layer.type === 'symbol') return layer.id;
    const sourceLayer = 'source-layer' in layer ? layer['source-layer'] : undefined;
    if (sourceLayer === 'boundary') return layer.id;
  }
  return undefined;
}

export function buildLibreWxrRadarTileUrl(
  host: string,
  path: string,
  paletteId: RadarPaletteId,
): string {
  const { schemeId } = getRadarPalette(paletteId);
  const cleanHost = host.replace(/\/+$/, '');
  // 512px smoothed tiles with snow/mix coloring enabled (1_1)
  return `${cleanHost}${path}/512/{z}/{x}/{y}/${schemeId}/1_1.png`;
}

export function buildLibreWxrSatelliteTileUrl(host: string, path: string): string {
  const cleanHost = host.replace(/\/+$/, '');
  // GOES infrared cloud deck (scheme 0, options 0_0)
  return `${cleanHost}${path}/512/{z}/{x}/{y}/0/0_0.png`;
}

export function buildFallbackNoaaMrmsTileUrl(
  region: 'conus' | 'alaska' | 'hawaii' | 'carib',
): string {
  const layer = `${region}_bref_qcd`;
  return `https://opengeo.ncep.noaa.gov/geoserver/${region}/${layer}/ows?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&FORMAT=image/png&TRANSPARENT=true&LAYERS=${layer}&CRS=EPSG:3857&WIDTH=512&HEIGHT=512&BBOX={bbox-epsg-3857}`;
}

export function buildClientFallbackManifest(
  region: 'conus' | 'alaska' | 'hawaii' | 'carib',
): RadarManifestResponse {
  const nowSec = Math.floor(Date.now() / 1000);
  return {
    provider: 'noaa-mrms',
    host: 'https://opengeo.ncep.noaa.gov',
    generatedAt: new Date(nowSec * 1000).toISOString(),
    frames: [
      {
        id: `mrms-${region}-live`,
        timeEpochSec: nowSec,
        kind: 'now',
        tileUrl: buildFallbackNoaaMrmsTileUrl(region),
      },
    ],
    satelliteFrames: [],
  };
}

function findNearestSatelliteId(
  targetEpochSec: number,
  satFrames: RadarSatelliteFrame[],
): string | null {
  if (satFrames.length === 0) return null;
  let best = satFrames[0];
  let bestDiff = Math.abs(targetEpochSec - best.timeEpochSec);
  for (let i = 1; i < satFrames.length; i++) {
    const diff = Math.abs(targetEpochSec - satFrames[i].timeEpochSec);
    if (diff < bestDiff) {
      best = satFrames[i];
      bestDiff = diff;
    }
  }
  return best.id;
}

/**
 * Convert a server RadarManifestResponse into display-ready MapLibre frames
 * for the selected palette and location timezone.
 */
export function resolveRadarTimeline(
  manifest: RadarManifestResponse,
  paletteId: RadarPaletteId,
  timezone: string,
): {
  frames: ResolvedRadarFrame[];
  satellites: ResolvedSatelliteLayer[];
  nowIndex: number;
  hasFuture: boolean;
} {
  const fmtTime = (epochSec: number) => {
    const d = new Date(epochSec * 1000);
    try {
      return new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: timezone,
      }).format(d);
    } catch {
      return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
  };

  const nowFrame =
    manifest.frames.find((f) => f.kind === 'now') ?? manifest.frames[manifest.frames.length - 1];
  const anchorSec = nowFrame?.timeEpochSec ?? Math.floor(Date.now() / 1000);

  const frames: ResolvedRadarFrame[] = manifest.frames.map((frame) => {
    const tileUrl =
      manifest.provider === 'librewxr' && frame.path
        ? buildLibreWxrRadarTileUrl(manifest.host, frame.path, paletteId)
        : frame.tileUrl ?? buildFallbackNoaaMrmsTileUrl('conus');

    const rawOffsetMin = Math.round((frame.timeEpochSec - anchorSec) / 60);
    const offsetMinutes = frame.kind === 'now' ? 0 : rawOffsetMin;

    return {
      id: frame.id,
      label: fmtTime(frame.timeEpochSec),
      kind: frame.kind,
      offsetMinutes,
      timeEpochSec: frame.timeEpochSec,
      tileUrl,
      tileSize: 512,
      satelliteId:
        manifest.provider === 'librewxr'
          ? findNearestSatelliteId(frame.timeEpochSec, manifest.satelliteFrames)
          : null,
    };
  });

  const satellites: ResolvedSatelliteLayer[] =
    manifest.provider === 'librewxr'
      ? manifest.satelliteFrames.map((sat) => ({
          id: sat.id,
          timeEpochSec: sat.timeEpochSec,
          tileUrl: buildLibreWxrSatelliteTileUrl(manifest.host, sat.path),
        }))
      : [];

  const foundNow = frames.findIndex((f) => f.kind === 'now');
  const nowIndex = foundNow >= 0 ? foundNow : Math.max(0, frames.length - 1);
  const hasFuture = frames.some((f) => f.kind === 'future');

  return { frames, satellites, nowIndex, hasFuture };
}
