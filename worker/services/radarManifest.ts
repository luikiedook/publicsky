import type {
  RadarManifestFrame,
  RadarManifestResponse,
  RadarSatelliteFrame,
} from '../../shared/types';

export type MrmsRegionKey = 'conus' | 'alaska' | 'hawaii' | 'carib';

interface LibreWxrRawFrame {
  time: number;
  path: string;
}

interface LibreWxrApiPayload {
  host?: string;
  generated?: number;
  radar?: {
    past?: LibreWxrRawFrame[];
    nowcast?: LibreWxrRawFrame[];
  };
  satellite?: {
    infrared?: LibreWxrRawFrame[];
  };
}

const LIBREWXR_MANIFEST_URL = 'https://api.librewxr.net/public/weather-maps.json';
const MAX_PAST_FRAMES = 9; // ~80 min of 10-min past frames (last one becomes "now")
const MAX_FUTURE_FRAMES = 6; // +60 min of 10-min future nowcast
const MAX_MRMS_FRAMES = 10; // ~90 min of quality-controlled NOAA MRMS frames

/**
 * Pure transformer for LibreWXR weather-maps.json into PublicSky's unified radar manifest.
 * Keeps uniform 10-minute cadence across past + now + future so storm motion stays smooth.
 */
export function buildLibreWxrManifest(
  raw: LibreWxrApiPayload,
  nowIso: string = new Date().toISOString(),
): RadarManifestResponse | null {
  const host = (raw.host || 'https://api.librewxr.net').replace(/\/+$/, '');
  const rawPast = Array.isArray(raw.radar?.past)
    ? raw.radar.past.filter((f) => typeof f?.time === 'number' && typeof f?.path === 'string' && f.path.startsWith('/'))
    : [];
  const rawNowcast = Array.isArray(raw.radar?.nowcast)
    ? raw.radar.nowcast.filter((f) => typeof f?.time === 'number' && typeof f?.path === 'string' && f.path.startsWith('/'))
    : [];

  if (rawPast.length === 0) return null;

  const pastSlice = rawPast.slice(-MAX_PAST_FRAMES);
  const futureSlice = rawNowcast.slice(0, MAX_FUTURE_FRAMES);

  const frames: RadarManifestFrame[] = pastSlice.map((item, idx) => ({
    id: `lw-r-${item.time}`,
    timeEpochSec: item.time,
    kind: idx === pastSlice.length - 1 ? 'now' : 'past',
    path: item.path,
  }));

  for (const item of futureSlice) {
    frames.push({
      id: `lw-f-${item.time}`,
      timeEpochSec: item.time,
      kind: 'future',
      path: item.path,
    });
  }

  const rawSat = Array.isArray(raw.satellite?.infrared)
    ? raw.satellite.infrared.filter((f) => typeof f?.time === 'number' && typeof f?.path === 'string' && f.path.startsWith('/'))
    : [];

  const satelliteFrames: RadarSatelliteFrame[] = rawSat.slice(-MAX_PAST_FRAMES).map((item) => ({
    id: `lw-s-${item.time}`,
    timeEpochSec: item.time,
    path: item.path,
  }));

  return {
    provider: 'librewxr',
    host,
    generatedAt:
      typeof raw.generated === 'number'
        ? new Date(raw.generated * 1000).toISOString()
        : nowIso,
    frames,
    satelliteFrames,
  };
}

/**
 * Parse ISO 8601 timestamps from a NOAA OpenGeo WMS GetCapabilities XML document.
 */
export function parseMrmsCapabilitiesTimes(xml: string): string[] {
  const match = xml.match(/<Dimension[^>]*name=["']time["'][^>]*>([\s\S]*?)<\/Dimension>/i);
  if (!match) return [];
  return match[1]
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s));
}

export function buildNoaaMrmsTileUrl(region: MrmsRegionKey, isoTime?: string): string {
  const layer = `${region}_bref_qcd`;
  const base = `https://opengeo.ncep.noaa.gov/geoserver/${region}/${layer}/ows?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&FORMAT=image/png&TRANSPARENT=true&LAYERS=${layer}&CRS=EPSG:3857&WIDTH=512&HEIGHT=512&BBOX={bbox-epsg-3857}`;
  return isoTime ? `${base}&TIME=${encodeURIComponent(isoTime)}` : base;
}

/**
 * Build a quality-controlled NOAA OpenGeo MRMS fallback manifest from parsed timestamps.
 * Picks evenly spaced frames ending on the latest timestamp (~10 min apart when 2h is available).
 */
export function buildNoaaMrmsManifest(
  region: MrmsRegionKey,
  isoTimes: string[],
  nowIso: string = new Date().toISOString(),
): RadarManifestResponse {
  if (isoTimes.length === 0) {
    const nowSec = Math.floor(Date.parse(nowIso) / 1000);
    return {
      provider: 'noaa-mrms',
      host: 'https://opengeo.ncep.noaa.gov',
      generatedAt: nowIso,
      frames: [
        {
          id: `mrms-${region}-live`,
          timeEpochSec: nowSec,
          kind: 'now',
          tileUrl: buildNoaaMrmsTileUrl(region),
        },
      ],
      satelliteFrames: [],
    };
  }

  // NOAA CONUS returns ~60 frames (every ~2 min). Sample ~10 evenly spaced frames ending at latest.
  const selected: string[] = [];
  if (isoTimes.length <= MAX_MRMS_FRAMES) {
    selected.push(...isoTimes);
  } else {
    const step = Math.max(1, Math.floor((isoTimes.length - 1) / (MAX_MRMS_FRAMES - 1)));
    for (let i = isoTimes.length - 1; i >= 0 && selected.length < MAX_MRMS_FRAMES; i -= step) {
      selected.unshift(isoTimes[i]);
    }
  }

  const frames: RadarManifestFrame[] = selected.map((iso, idx) => {
    const parsedSec = Math.floor(Date.parse(iso) / 1000);
    const epochSec = Number.isFinite(parsedSec) ? parsedSec : Math.floor(Date.now() / 1000);
    return {
      id: `mrms-${region}-${epochSec}-${idx}`,
      timeEpochSec: epochSec,
      kind: idx === selected.length - 1 ? 'now' : 'past',
      tileUrl: buildNoaaMrmsTileUrl(region, iso),
    };
  });

  return {
    provider: 'noaa-mrms',
    host: 'https://opengeo.ncep.noaa.gov',
    generatedAt: nowIso,
    frames,
    satelliteFrames: [],
  };
}

async function fetchWithTimeout(url: string, userAgent: string, timeoutMs: number): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/json, application/xml, text/xml;q=0.9',
      },
      signal: controller.signal,
    });
    return res.ok ? res : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeMrmsRegion(raw: string | null): MrmsRegionKey {
  if (raw === 'alaska' || raw === 'hawaii' || raw === 'carib') return raw;
  return 'conus';
}

/**
 * Fetch the live radar manifest: prefers LibreWXR (512px smooth Dark Sky/selectable palettes,
 * 2h past + 60m nowcast + GOES IR satellite across all 50 states & territories) and falls back
 * transparently to official NOAA OpenGeo Quality-Controlled MRMS if LibreWXR is unavailable.
 */
export async function fetchRadarManifest(
  region: MrmsRegionKey,
  userAgent: string,
): Promise<RadarManifestResponse> {
  const nowIso = new Date().toISOString();

  // 1. Primary: LibreWXR
  const lwRes = await fetchWithTimeout(LIBREWXR_MANIFEST_URL, userAgent, 4500);
  if (lwRes) {
    try {
      const payload = (await lwRes.json()) as LibreWxrApiPayload;
      const manifest = buildLibreWxrManifest(payload, nowIso);
      if (manifest && manifest.frames.length > 0) {
        return manifest;
      }
    } catch {
      // fall through to NOAA MRMS
    }
  }

  // 2. Fallback: Official NOAA OpenGeo Quality-Controlled MRMS WMS
  const layer = `${region}_bref_qcd`;
  const capUrl = `https://opengeo.ncep.noaa.gov/geoserver/${region}/${layer}/ows?service=WMS&version=1.3.0&request=GetCapabilities`;
  const capRes = await fetchWithTimeout(capUrl, userAgent, 5000);
  if (capRes) {
    try {
      const xml = await capRes.text();
      const times = parseMrmsCapabilitiesTimes(xml);
      return buildNoaaMrmsManifest(region, times, nowIso);
    } catch {
      // fall through to live single-frame NOAA MRMS
    }
  }

  return buildNoaaMrmsManifest(region, [], nowIso);
}
