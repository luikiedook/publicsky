import maplibregl from 'maplibre-gl';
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
 * - Dark: deep crisp obsidian charcoal so clouds and precipitation pop cleanly with zero blue haze
 * - Positron: crisp minimal light canvas for light mode
 */
export function openFreeMapStyleUrl(dark: boolean): string {
  return dark
    ? 'https://tiles.openfreemap.org/styles/dark'
    : 'https://tiles.openfreemap.org/styles/positron';
}

/**
 * Tune OpenFreeMap Dark basemap paint properties on load for crisp dark-charcoal contrast,
 * distinct ink-slate water, clean state boundaries, and bright legible city labels over storms.
 */
export function polishBasemapForRadar(map: maplibregl.Map, dark: boolean): void {
  if (!dark) return;

  const setPaint = (layerId: string, prop: string, value: unknown) => {
    if (map.getLayer(layerId)) {
      try {
        map.setPaintProperty(layerId, prop, value);
      } catch {
        // Ignore if upstream style renamed a layer property
      }
    }
  };

  setPaint('background', 'background-color', '#0a0e14');
  setPaint('water', 'fill-color', '#131b26');
  setPaint('waterway', 'line-color', '#131b26');
  setPaint('landcover_wood', 'fill-color', '#10161e');
  setPaint('landuse_park', 'fill-color', '#10161e');
  setPaint('landuse_residential', 'fill-color', '#0e131b');
  setPaint('building', 'fill-color', '#0b0f16');

  setPaint('boundary_state', 'line-color', '#475569');
  setPaint('boundary_country_z0-4', 'line-color', '#52627a');
  setPaint('boundary_country_z5-', 'line-color', '#52627a');

  const labelLayers = [
    'place_other',
    'place_suburb',
    'place_village',
    'place_town',
    'place_city',
    'place_city_large',
    'place_state',
    'place_country_other',
    'place_country_minor',
    'place_country_major',
  ];
  for (const id of labelLayers) {
    setPaint(id, 'text-color', '#cbd5e1');
    setPaint(id, 'text-halo-color', 'rgba(8, 12, 20, 0.92)');
    setPaint(id, 'text-halo-width', 1.4);
  }
  setPaint('highway_name_other', 'text-color', '#94a3b8');
  setPaint('highway_name_motorway', 'text-color', '#94a3b8');
}

/**
 * Find the lowest boundary, road-label, or place-label layer in the MapLibre style
 * so weather radar and satellite clouds render ABOVE land/water/roads and UNDER
 * state borders, highway shields, and city/state names.
 */
export function findRadarInsertBeforeId(map: maplibregl.Map): string | undefined {
  const layers = map.getStyle()?.layers ?? [];
  for (const layer of layers) {
    const sourceLayer = 'source-layer' in layer ? layer['source-layer'] : undefined;
    if (
      sourceLayer === 'boundary' ||
      sourceLayer === 'transportation_name' ||
      sourceLayer === 'place'
    ) {
      return layer.id;
    }
  }
  for (const layer of layers) {
    if (layer.type === 'symbol') return layer.id;
  }
  return undefined;
}

/**
 * Pure pixel transform that removes warm-ground clear-sky IR haze from GOES satellite tiles
 * and boosts true cloud decks into crisp white (dark mode) or cool slate (light mode).
 */
export function filterSatelliteCloudPixels(rgba: Uint8ClampedArray, dark: boolean): void {
  const cloudR = dark ? 238 : 65;
  const cloudG = dark ? 245 : 80;
  const cloudB = dark ? 255 : 102;
  const maxAlpha = dark ? 228 : 196;

  // Empirically calibrated against LibreWXR GOES IR tiles:
  // clear sky / warm ground haze has effective lum*alpha <= 0.14; solid cloud tops reach 0.45-0.60.
  const floor = 0.14;
  const span = 0.36;

  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a === 0) continue;
    const score = (rgba[i] / 255) * (a / 255);
    if (score <= floor) {
      rgba[i + 3] = 0;
      continue;
    }
    const norm = Math.min(1, (score - floor) / span);
    const curved = Math.pow(norm, 0.82);
    rgba[i] = cloudR;
    rgba[i + 1] = cloudG;
    rgba[i + 2] = cloudB;
    rgba[i + 3] = Math.round(curved * maxAlpha);
  }
}

let cloudProtocolRegistered = false;

/**
 * Register the `ps-clouds://` MapLibre tile protocol once so GOES infrared cloud tiles
 * render cleanly without clear-sky haze on both dark and light basemaps.
 */
export function ensureCloudTileProtocol(): void {
  if (cloudProtocolRegistered || typeof window === 'undefined') return;
  cloudProtocolRegistered = true;

  maplibregl.addProtocol('ps-clouds', async (params, abortController) => {
    const raw = params.url.replace(/^ps-clouds:\/\//, '');
    const slashIdx = raw.indexOf('/');
    const mode = slashIdx > 0 ? raw.slice(0, slashIdx) : 'dark';
    const upstreamUrl = slashIdx > 0 ? raw.slice(slashIdx + 1) : raw;
    const isDark = mode !== 'light';

    const res = await fetch(upstreamUrl, { signal: abortController.signal });
    if (!res.ok) {
      throw new Error(`Satellite tile failed: ${res.status}`);
    }
    const blob = await res.blob();

    if (typeof createImageBitmap !== 'function') {
      return { data: await blob.arrayBuffer() };
    }

    const bitmap = await createImageBitmap(blob);
    try {
      let outBlob: Blob | null = null;
      if (typeof OffscreenCanvas !== 'undefined') {
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0);
          const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
          filterSatelliteCloudPixels(img.data, isDark);
          ctx.putImageData(img, 0, 0);
          outBlob = await canvas.convertToBlob({ type: 'image/png' });
        }
      } else if (typeof document !== 'undefined') {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0);
          const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
          filterSatelliteCloudPixels(img.data, isDark);
          ctx.putImageData(img, 0, 0);
          outBlob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob((b) => resolve(b), 'image/png'),
          );
        }
      }

      if (outBlob) {
        return { data: await outBlob.arrayBuffer() };
      }
      return { data: await blob.arrayBuffer() };
    } finally {
      bitmap.close();
    }
  });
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

export function buildLibreWxrSatelliteTileUrl(
  host: string,
  path: string,
  dark = true,
): string {
  const cleanHost = host.replace(/\/+$/, '');
  // Route GOES IR clouds through haze-removing protocol so clear skies stay 100% transparent
  return `ps-clouds://${dark ? 'dark' : 'light'}/${cleanHost}${path}/512/{z}/{x}/{y}/0/0_0.png`;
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
 * for the selected palette, theme, and location timezone.
 */
export function resolveRadarTimeline(
  manifest: RadarManifestResponse,
  paletteId: RadarPaletteId,
  timezone: string,
  dark = true,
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
          tileUrl: buildLibreWxrSatelliteTileUrl(manifest.host, sat.path, dark),
        }))
      : [];

  const foundNow = frames.findIndex((f) => f.kind === 'now');
  const nowIndex = foundNow >= 0 ? foundNow : Math.max(0, frames.length - 1);
  const hasFuture = frames.some((f) => f.kind === 'future');

  return { frames, satellites, nowIndex, hasFuture };
}
