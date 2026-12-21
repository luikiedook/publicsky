import { latLonToTilePixel } from '../../shared/geo';
import { classifyPrecipRateMmHr } from '../../shared/weatherCodes';
import type { RadarGroundTruth } from '../../shared/types';
import { decodePng } from './pngDecoder';

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

/**
 * Convert an RGBA pixel from an IEM NEXRAD n0q tile to an estimated dBZ value
 * using HSV hue/saturation/value bands calibrated to IEM's official N0Q color ramp.
 *
 * Returns null for transparent/background pixels and sub-15 dBZ clear-air/clutter echoes
 * (such as IEM's pale gray-green 0-5 dBZ and muted slate-blue 5-14 dBZ bands).
 */
export function rgbaToNexradDbz(r: number, g: number, b: number, a: number): number | null {
  if (a < 100) return null;

  const { h, s, v } = rgbToHsv(r, g, b);

  // Near-black background or dark artifacts
  if (v < 0.16) return null;

  // Bright pure white peak reflectivity (75 dBZ extreme hail core)
  if (v >= 0.95 && s <= 0.08) return 75;

  // Low-saturation gray/pale gray-green (0-5 dBZ clear-air returns like 185,190,180)
  if (s < 0.22) return null;

  // Cyan / Blue band (175° - 255°): 5-20 dBZ light returns & clear air
  if (h >= 175 && h <= 255) {
    // Muted steel-blue (e.g. IEM 5-14 dBZ: 71,97,160 / 87,109,164) is clear-air / trace virga
    if (h >= 210 && s < 0.72) return null;
    // Brighter sky-cyan / saturated blue (15-19 dBZ: very light drizzle/flurries)
    if (g >= 145 || s >= 0.72) return 17;
    return null;
  }

  // Green band (80° - 174°): 20-34 dBZ light to light-moderate precipitation
  if (h >= 80 && h < 175) {
    if (v >= 0.8) return 22; // bright green
    if (v >= 0.52) return 27; // medium green (e.g. 12,149,16)
    return 32; // dark green
  }

  // Yellow / Gold band (44° - 79°): 35-42 dBZ moderate precipitation
  if (h >= 44 && h < 80) {
    return h >= 55 ? 37 : 41;
  }

  // Orange / Amber band (16° - 43°): 43-49 dBZ heavy precipitation
  if (h >= 16 && h < 44) {
    return 46;
  }

  // Red / Crimson band (0° - 15° or 340° - 360°): 50-61 dBZ intense rain / storm core
  if (h < 16 || h >= 340) {
    if (v >= 0.86) return 51;
    if (v >= 0.72) return 56;
    return 60;
  }

  // Purple / Magenta band (268° - 339°): 62-72 dBZ severe hail / extreme core
  // Guard with r > g + 30 and s >= 0.35 so slate blues never collide with purple
  if (h >= 268 && h < 340 && r > g + 30 && s >= 0.35) {
    return v >= 0.82 ? 65 : 70;
  }

  return null;
}

/**
 * Standard NWS convective Z-R relation (Z = 300 * R^1.4) converting dBZ to mm/hr.
 */
export function dbzToPrecipRateMmHr(dbz: number | null): number {
  if (dbz === null || dbz < 15) return 0;
  const z = 10 ** (dbz / 10);
  const rate = (z / 300) ** (1 / 1.4);
  return Number(Math.min(120, Math.max(0, rate)).toFixed(2));
}

function sampleKernelDbz(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
): { medianDbz: number | null; maxDbz: number | null } {
  const values: number[] = [];
  let maxDbz: number | null = null;

  for (let dy = -radius; dy <= radius; dy++) {
    const y = cy + dy;
    if (y < 0 || y >= height) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const x = cx + dx;
      if (x < 0 || x >= width) continue;
      if (dx * dx + dy * dy > radius * radius + 1) continue;
      const idx = (y * width + x) * 4;
      const dbz = rgbaToNexradDbz(rgba[idx], rgba[idx + 1], rgba[idx + 2], rgba[idx + 3]);
      if (dbz !== null) {
        values.push(dbz);
        if (maxDbz === null || dbz > maxDbz) maxDbz = dbz;
      }
    }
  }

  if (values.length === 0) {
    return { medianDbz: null, maxDbz: null };
  }
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  const medianDbz = values[mid];
  return { medianDbz, maxDbz };
}

export function unavailableGroundTruth(nowIso: string): RadarGroundTruth {
  return {
    available: false,
    dbz: null,
    nearbyMaxDbz: null,
    intensity: 'none',
    precipRateMmHr: 0,
    observedAt: nowIso,
    source: 'unavailable',
  };
}

/**
 * Sample live IEM NEXRAD n0q reflectivity right at (lat, lon) in CONUS.
 * Zoom 8 gives ~0.5 km/pixel at mid-US latitudes — crisp, single small tile (~5-20 KB).
 */
export async function sampleLiveNexrad(
  lat: number,
  lon: number,
  userAgent: string,
  cache?: Cache,
): Promise<RadarGroundTruth> {
  const nowIso = new Date().toISOString();
  const zoom = 8;
  const { x, y, px, py } = latLonToTilePixel(lat, lon, zoom, 256);
  const tileUrl = `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q/${zoom}/${x}/${y}.png`;

  try {
    let response: Response | undefined;
    const cacheReq = new Request(tileUrl);

    if (cache) {
      response = await cache.match(cacheReq);
    }

    if (!response) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      try {
        const upstream = await fetch(tileUrl, {
          signal: controller.signal,
          headers: { 'User-Agent': userAgent },
        });
        if (!upstream.ok) {
          return unavailableGroundTruth(nowIso);
        }
        const buf = await upstream.arrayBuffer();
        response = new Response(buf, {
          status: 200,
          headers: {
            'Content-Type': 'image/png',
            'Cache-Control': 'public, max-age=180',
          },
        });
        if (cache) {
          await cache.put(cacheReq, response.clone());
        }
      } finally {
        clearTimeout(timeout);
      }
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    const decoded = await decodePng(bytes);

    // 1-pixel radius (~1.5 km box) at the user's exact pin to suppress single-pixel noise
    const pinSample = sampleKernelDbz(decoded.rgba, decoded.width, decoded.height, px, py, 1);
    // 8-pixel radius (~4-5 km) to detect rain arriving right at the doorstep
    const nearbySample = sampleKernelDbz(decoded.rgba, decoded.width, decoded.height, px, py, 8);

    const dbz = pinSample.medianDbz;
    const precipRateMmHr = dbzToPrecipRateMmHr(dbz);
    const intensity = classifyPrecipRateMmHr(precipRateMmHr);

    return {
      available: true,
      dbz,
      nearbyMaxDbz: nearbySample.maxDbz,
      intensity,
      precipRateMmHr,
      observedAt: nowIso,
      source: 'iem-nexrad-n0q',
    };
  } catch {
    return unavailableGroundTruth(nowIso);
  }
}
