import * as hdf5 from 'jsfive';
import { haversineDistanceMiles } from '../../shared/geo';
import type { LightningFlash, LightningResponse } from '../../shared/types';
import type { MrmsRegionKey } from './radarManifest';

export type GlmSatelliteId = 'GOES-19' | 'GOES-18';

const GLM_WINDOW_SECONDS = 600; // Trailing 10 minutes
const MAX_TARGET_GRANULES = 8; // 2 consecutive newest 20s granules + 6 evenly spaced across 10m
const MAX_UNCACHED_DECODES_PER_REQ = 2; // Strictly < 5ms CPU per Worker request on CF free tier
const MAX_RETURNED_FLASHES = 1200;

interface JsfiveDataset {
  value: ArrayLike<number> | null;
}

interface JsfiveFile {
  get(name: string): JsfiveDataset | null;
}

/**
 * Select the primary NOAA GOES satellite covering a US radar region:
 * - GOES-19 (East, 75.2°W) covers CONUS, Puerto Rico, and USVI cleanly in one feed.
 * - GOES-18 (West, 137.2°W) covers Hawaii, Alaska, and the Pacific.
 */
export function selectGlmSatellite(region: MrmsRegionKey): {
  satellite: GlmSatelliteId;
  bucketHost: string;
} {
  if (region === 'alaska' || region === 'hawaii') {
    return { satellite: 'GOES-18', bucketHost: 'https://noaa-goes18.s3.amazonaws.com' };
  }
  return { satellite: 'GOES-19', bucketHost: 'https://noaa-goes19.s3.amazonaws.com' };
}

/**
 * Parse the observation end UTC epoch seconds directly from a NOAA GOES GLM-L2-LCFA S3 key.
 * Example: OR_GLM-L2-LCFA_G19_s20263570628400_e20263570629000_c20263570629020.nc
 */
export function parseGlmFilenameEpochSec(key: string): number | null {
  const m = key.match(/_e(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})\d_/);
  if (!m) return null;
  const year = Number(m[1]);
  const doy = Number(m[2]);
  const hour = Number(m[3]);
  const min = Number(m[4]);
  const sec = Number(m[5]);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(doy) ||
    doy < 1 ||
    doy > 366 ||
    hour > 23 ||
    min > 59 ||
    sec > 59
  ) {
    return null;
  }
  const baseMs = Date.UTC(year, 0, 1, hour, min, sec) + (doy - 1) * 86_400_000;
  return Math.floor(baseMs / 1000);
}

/**
 * Build S3 prefixes covering the trailing 10-minute UTC window (handles hour/day/year rollover).
 */
export function buildGlmS3Prefixes(nowMs: number): string[] {
  const formatPrefix = (ms: number) => {
    const d = new Date(ms);
    const year = d.getUTCFullYear();
    const startOfYear = Date.UTC(year, 0, 1);
    const doy = String(Math.floor((ms - startOfYear) / 86_400_000) + 1).padStart(3, '0');
    const hr = String(d.getUTCHours()).padStart(2, '0');
    return `GLM-L2-LCFA/${year}/${doy}/${hr}/`;
  };

  const current = formatPrefix(nowMs);
  const earlier = formatPrefix(nowMs - (GLM_WINDOW_SECONDS + 120) * 1000);
  return earlier === current ? [current] : [earlier, current];
}

/**
 * Pick up to `maxGranules` recent GLM keys within the trailing window:
 * keeps the 2 newest consecutive 20s granules for ultra-fresh detections plus evenly spaced
 * snapshots back across the 10-minute window so storm tracks look full without clutter.
 */
export function selectRecentGlmKeys(
  keys: string[],
  nowEpochSec: number,
  windowSec = GLM_WINDOW_SECONDS,
  maxGranules = MAX_TARGET_GRANULES,
): Array<{ key: string; epochSec: number }> {
  const parsed: Array<{ key: string; epochSec: number }> = [];
  const minEpoch = nowEpochSec - windowSec - 45;
  const maxEpoch = nowEpochSec + 60;

  for (const key of keys) {
    const epochSec = parseGlmFilenameEpochSec(key);
    if (epochSec !== null && epochSec >= minEpoch && epochSec <= maxEpoch) {
      parsed.push({ key, epochSec });
    }
  }

  parsed.sort((a, b) => a.epochSec - b.epochSec);
  if (parsed.length <= maxGranules) {
    return parsed.reverse(); // Newest first
  }

  // Always include the 2 freshest consecutive 20s granules
  const chosen: Array<{ key: string; epochSec: number }> = [
    parsed[parsed.length - 1],
    parsed[parsed.length - 2],
  ];

  // Sample the remaining slots evenly from the earlier portion of the 10-minute window
  const older = parsed.slice(0, parsed.length - 2);
  const remainingSlots = Math.max(0, maxGranules - chosen.length);
  if (remainingSlots > 0 && older.length > 0) {
    for (let i = 0; i < remainingSlots; i++) {
      const idx = Math.round(((older.length - 1) * (remainingSlots - 1 - i)) / Math.max(1, remainingSlots - 1));
      const candidate = older[idx];
      if (candidate && !chosen.some((c) => c.key === candidate.key)) {
        chosen.push(candidate);
      }
    }
  }

  return chosen.sort((a, b) => b.epochSec - a.epochSec);
}

/**
 * Decode a binary NOAA GOES GLM-L2-LCFA NetCDF4/HDF5 buffer into US-filtered lightning flashes.
 * Only decompresses `flash_lat`, `flash_lon`, and `flash_quality_flag` (~2.3ms warm).
 */
export function decodeGlmGranuleBuffer(
  buffer: ArrayBuffer,
  timeEpochSec: number,
): LightningFlash[] {
  const FileCtor = (hdf5 as unknown as { File: new (buf: ArrayBuffer, name?: string) => JsfiveFile }).File;
  const file = new FileCtor(buffer, 'glm.nc');

  const lats = file.get('flash_lat')?.value;
  const lons = file.get('flash_lon')?.value;
  const quals = file.get('flash_quality_flag')?.value;

  if (!lats || !lons) return [];

  const count = Math.min(lats.length, lons.length);
  const out: LightningFlash[] = [];

  for (let i = 0; i < count; i++) {
    if (quals && quals[i] !== 0) continue;
    const lat = lats[i];
    const lon = lons[i];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    // US 50 states, Puerto Rico, USVI, and surrounding coastal waters
    if (lat < 17 || lat > 72 || lon < -180 || lon > -64) continue;

    out.push({
      lat: Math.round(lat * 1000) / 1000,
      lon: Math.round(lon * 1000) / 1000,
      timeEpochSec,
    });
  }

  return out;
}

/**
 * Deduplicate dense overlapping flashes and bound payload size while prioritizing
 * fresh strikes and storms near the user's active location.
 */
export function capAndPrioritizeFlashes(
  flashes: LightningFlash[],
  maxFlashes = MAX_RETURNED_FLASHES,
  focusLat?: number,
  focusLon?: number,
): LightningFlash[] {
  const hasFocus =
    focusLat !== undefined &&
    focusLon !== undefined &&
    Number.isFinite(focusLat) &&
    Number.isFinite(focusLon);

  // Deduplicate flashes falling in the exact same ~2km cell within the same minute
  const seen = new Set<string>();
  const deduped: LightningFlash[] = [];
  const sortedNewest = [...flashes].sort((a, b) => b.timeEpochSec - a.timeEpochSec);

  for (const f of sortedNewest) {
    const cellKey = `${Math.round(f.lat * 40)},${Math.round(f.lon * 40)},${Math.floor(f.timeEpochSec / 60)}`;
    if (seen.has(cellKey)) continue;
    seen.add(cellKey);
    deduped.push(f);
  }

  if (deduped.length <= maxFlashes) return deduped;

  if (hasFocus) {
    // Guarantee nearby flashes within 150 miles are always kept before nationwide pruning
    const nearby: LightningFlash[] = [];
    const distant: LightningFlash[] = [];
    for (const f of deduped) {
      if (haversineDistanceMiles(focusLat, focusLon, f.lat, f.lon) <= 150) {
        nearby.push(f);
      } else {
        distant.push(f);
      }
    }
    return [...nearby, ...distant].slice(0, maxFlashes);
  }

  return deduped.slice(0, maxFlashes);
}

async function fetchWithTimeout(
  url: string,
  userAgent: string,
  timeoutMs: number,
): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': userAgent },
      signal: controller.signal,
    });
    return res.ok ? res : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function listS3PrefixKeys(
  bucketHost: string,
  prefix: string,
  userAgent: string,
  cache: Cache | undefined,
  ctx: ExecutionContext,
): Promise<string[]> {
  const cacheReq = new Request(`https://publicsky-internal.cache/glm-list/v1/${encodeURIComponent(bucketHost)}/${encodeURIComponent(prefix)}`);
  if (cache) {
    const hit = await cache.match(cacheReq);
    if (hit) {
      try {
        return (await hit.json()) as string[];
      } catch {
        // fall through
      }
    }
  }

  const res = await fetchWithTimeout(
    `${bucketHost}/?list-type=2&prefix=${encodeURIComponent(prefix)}`,
    userAgent,
    4000,
  );
  if (!res) return [];
  const xml = await res.text();
  const keys: string[] = [];
  const re = /<Key>([^<]+\.nc)<\/Key>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    keys.push(m[1]);
  }

  if (cache && keys.length > 0) {
    ctx.waitUntil(
      cache.put(
        cacheReq,
        new Response(JSON.stringify(keys), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=25',
          },
        }),
      ),
    );
  }
  return keys;
}

/**
 * Fetch live US lightning flashes from NOAA GOES-19 / GOES-18 GLM S3 buckets with
 * per-granule Cloudflare Edge caching so CPU stays strictly under the Workers free-tier budget.
 */
export async function fetchLightningFlashes(
  region: MrmsRegionKey,
  userAgent: string,
  cache: Cache | undefined,
  ctx: ExecutionContext,
  focusLat?: number,
  focusLon?: number,
): Promise<LightningResponse> {
  const nowMs = Date.now();
  const nowEpochSec = Math.floor(nowMs / 1000);
  const { satellite, bucketHost } = selectGlmSatellite(region);
  const prefixes = buildGlmS3Prefixes(nowMs);

  const keyLists = await Promise.all(
    prefixes.map((prefix) => listS3PrefixKeys(bucketHost, prefix, userAgent, cache, ctx)),
  );
  const allKeys = keyLists.flat();
  const targets = selectRecentGlmKeys(allKeys, nowEpochSec, GLM_WINDOW_SECONDS, MAX_TARGET_GRANULES);

  const allFlashes: LightningFlash[] = [];
  const misses: Array<{ key: string; epochSec: number; cacheReq: Request }> = [];

  // 1. Pull all already-decoded granules from Cloudflare Edge Cache (~0.05ms each)
  await Promise.all(
    targets.map(async (target) => {
      const cacheReq = new Request(
        `https://publicsky-internal.cache/glm-granule/v1/${satellite}/${encodeURIComponent(target.key)}`,
      );
      if (cache) {
        const hit = await cache.match(cacheReq);
        if (hit) {
          try {
            const cachedFlashes = (await hit.json()) as LightningFlash[];
            if (Array.isArray(cachedFlashes)) {
              allFlashes.push(...cachedFlashes);
              return;
            }
          } catch {
            // fall through to decode
          }
        }
      }
      misses.push({ ...target, cacheReq });
    }),
  );

  // 2. Decode up to MAX_UNCACHED_DECODES_PER_REQ newest missing granules (keeps CPU < 5ms)
  misses.sort((a, b) => b.epochSec - a.epochSec);
  const toDecode = misses.slice(0, MAX_UNCACHED_DECODES_PER_REQ);
  const pendingGranules = Math.max(0, misses.length - toDecode.length);

  await Promise.all(
    toDecode.map(async (item) => {
      const res = await fetchWithTimeout(`${bucketHost}/${item.key}`, userAgent, 4500);
      if (!res) return;
      try {
        const ab = await res.arrayBuffer();
        const decoded = decodeGlmGranuleBuffer(ab, item.epochSec);
        allFlashes.push(...decoded);
        if (cache) {
          ctx.waitUntil(
            cache.put(
              item.cacheReq,
              new Response(JSON.stringify(decoded), {
                headers: {
                  'Content-Type': 'application/json',
                  'Cache-Control': 'public, max-age=1800, immutable',
                },
              }),
            ),
          );
        }
      } catch {
        // Ignore single malformed/partial granule cleanly
      }
    }),
  );

  return {
    provider: 'noaa-goes-glm',
    satellite,
    generatedAt: new Date(nowMs).toISOString(),
    windowMinutes: Math.round(GLM_WINDOW_SECONDS / 60),
    pendingGranules,
    flashes: capAndPrioritizeFlashes(allFlashes, MAX_RETURNED_FLASHES, focusLat, focusLon),
  };
}
