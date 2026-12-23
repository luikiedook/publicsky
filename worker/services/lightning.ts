import { haversineDistanceMiles } from '../../shared/geo';
import type { LightningFlash, LightningResponse } from '../../shared/types';
import type { MrmsRegionKey } from './radarManifest';

export type GlmSatelliteId = 'GOES-19' | 'GOES-18';

const GLM_WINDOW_SECONDS = 600; // Trailing 10 minutes
const MAX_TARGET_GRANULES = 8; // 2 consecutive newest 20s granules + 6 evenly spaced across 10m
const MAX_UNCACHED_DECODES_PER_REQ = 3; // ~3.3ms total CPU on native DecompressionStream
const MAX_RETURNED_FLASHES = 1200;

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
    return parsed.reverse();
  }

  const chosen: Array<{ key: string; epochSec: number }> = [
    parsed[parsed.length - 1],
    parsed[parsed.length - 2],
  ];

  const older = parsed.slice(0, parsed.length - 2);
  const remainingSlots = Math.max(0, maxGranules - chosen.length);
  if (remainingSlots > 0 && older.length > 0) {
    for (let i = 0; i < remainingSlots; i++) {
      const idx = Math.round(
        ((older.length - 1) * (remainingSlots - 1 - i)) / Math.max(1, remainingSlots - 1),
      );
      const candidate = older[idx];
      if (candidate && !chosen.some((c) => c.key === candidate.key)) {
        chosen.push(candidate);
      }
    }
  }

  return chosen.sort((a, b) => b.epochSec - a.epochSec);
}

async function inflateZlib(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.byteLength === 0) return new Uint8Array(0);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const ds = new DecompressionStream('deflate');
  const out = await new Response(new Blob([copy]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(out);
}

function unshuffleBytes(bytes: Uint8Array, elemSize: number): Uint8Array {
  if (elemSize <= 1 || bytes.length === 0) return bytes;
  const count = Math.floor(bytes.length / elemSize);
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < count; i++) {
    for (let b = 0; b < elemSize; b++) {
      out[i * elemSize + b] = bytes[b * count + i];
    }
  }
  return out;
}

/**
 * Zero-dependency native HDF5 v2 / NetCDF4 decoder for NOAA GOES GLM-L2-LCFA granules.
 * Uses native Web Streams `DecompressionStream('deflate')` to read only `flash_lat`, `flash_lon`,
 * and `flash_quality_flag` (~1.1ms warm), returning US-filtered quality-controlled flashes.
 */
export async function decodeGlmGranuleBuffer(
  arrayBuffer: ArrayBuffer,
  timeEpochSec: number,
): Promise<LightningFlash[]> {
  if (arrayBuffer.byteLength < 48) return [];
  const buf = new Uint8Array(arrayBuffer);
  const dv = new DataView(arrayBuffer);
  const td = new TextDecoder();

  const u64 = (off: number): number => {
    if (off < 0 || off + 8 > buf.length) return Number.MAX_SAFE_INTEGER;
    return Number(dv.getBigUint64(off, true));
  };
  const ascii = (off: number, len: number): string => {
    if (off < 0 || off + len > buf.length) return '';
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(buf[off + i]);
    return s;
  };
  const readUintLE = (off: number, n: number): number => {
    if (off < 0 || off + n > buf.length) return 0;
    let v = 0;
    for (let i = 0; i < n; i++) v += buf[off + i] * 256 ** i;
    return v;
  };

  // Validate HDF5 magic + Superblock Version 2 (standard NetCDF4)
  if (buf[0] !== 0x89 || ascii(1, 3) !== 'HDF' || buf[8] !== 2) {
    return [];
  }

  interface OhdrMessage {
    type: number;
    size: number;
    offset: number;
  }

  const parseOhdr = (addr: number): OhdrMessage[] => {
    if (addr + 10 > buf.length || ascii(addr, 4) !== 'OHDR') return [];
    const flags = buf[addr + 5];
    let p = addr + 6;
    if (flags & 0x20) p += 16;
    if (flags & 0x10) p += 4;
    const cBytes = 1 << (flags & 0x03);
    const c0 = readUintLE(p, cBytes);
    p += cBytes;
    const hasCo = (flags & 0x04) !== 0;

    const msgs: OhdrMessage[] = [];
    const queue: Array<[number, number]> = [[p, Math.min(buf.length, p + c0)]];

    while (queue.length > 0) {
      const next = queue.shift();
      if (!next) break;
      let [cur, end] = next;
      while (cur + 4 <= end) {
        const type = buf[cur];
        const size = dv.getUint16(cur + 1, true);
        cur += 4 + (hasCo ? 2 : 0);
        if (cur + size > end) break;
        const start = cur;
        cur += size;
        if (type === 0x10) {
          const co = u64(start);
          const cl = u64(start + 8);
          if (co + cl <= buf.length && ascii(co, 4) === 'OCHK') {
            queue.push([co + 4, co + cl - 4]);
          }
        } else if (type !== 0) {
          msgs.push({ type, size, offset: start });
        }
      }
    }
    return msgs;
  };

  const parseFractalHeap = (addr: number) => {
    const tableWidth = dv.getUint16(addr + 110, true);
    const startBlockSize = u64(addr + 112);
    const maxDirectBlockSize = u64(addr + 120);
    const maxHeapSizeBits = dv.getUint16(addr + 128, true);
    const offBytes = Math.ceil(maxHeapSizeBits / 8);
    const rootBlockAddr = u64(addr + 132);
    const curNumRowsRoot = dv.getUint16(addr + 140, true);
    const blocks: Array<{ heapOffset: number; fileOffset: number; size: number }> = [];

    const walkBlock = (bAddr: number, bSize: number, numRows: number) => {
      if (bAddr >= buf.length) return;
      const sig = ascii(bAddr, 4);
      if (sig === 'FHDB') {
        const blockOff = readUintLE(bAddr + 13, offBytes);
        blocks.push({ heapOffset: blockOff, fileOffset: bAddr, size: bSize });
      } else if (sig === 'FHIB') {
        let p = bAddr + 13 + offBytes;
        const maxDirectRows = Math.floor(Math.log2(maxDirectBlockSize / startBlockSize)) + 2;
        for (let r = 0; r < numRows; r++) {
          const rowBlockSize = r < 2 ? startBlockSize : startBlockSize * 2 ** (r - 1);
          for (let c = 0; c < tableWidth; c++) {
            const childAddr = u64(p);
            p += 8;
            if (childAddr < buf.length && r < maxDirectRows) {
              walkBlock(childAddr, rowBlockSize, 0);
            }
          }
        }
      }
    };

    walkBlock(rootBlockAddr, startBlockSize, curNumRowsRoot);
    return { offBytes, blocks };
  };

  const readBtreeV2Records = (bthdAddr: number): number[] => {
    const nodeSize = dv.getUint32(bthdAddr + 6, true);
    const recSize = dv.getUint16(bthdAddr + 10, true);
    const depth = dv.getUint16(bthdAddr + 12, true);
    const rootNode = u64(bthdAddr + 16);
    const numRecsRoot = dv.getUint16(bthdAddr + 24, true);
    const records: number[] = [];
    const maxLeaf = Math.floor((nodeSize - 10) / Math.max(1, recSize));
    const numRecBytes = maxLeaf < 256 ? 1 : 2;

    const walkNode = (nAddr: number, nRecs: number, d: number) => {
      if (nAddr >= buf.length) return;
      const sig = ascii(nAddr, 4);
      let p = nAddr + 6;
      for (let i = 0; i < nRecs; i++) {
        records.push(p);
        p += recSize;
      }
      if (d > 0 && sig === 'BTIN') {
        for (let i = 0; i <= nRecs; i++) {
          const childAddr = u64(p);
          p += 8;
          const childRecs = readUintLE(p, numRecBytes);
          p += numRecBytes;
          if (d > 1) p += 2;
          walkNode(childAddr, childRecs, d - 1);
        }
      }
    };

    walkNode(rootNode, numRecsRoot, depth);
    return records;
  };

  const rootMsgs = parseOhdr(u64(36));
  const links = new Map<string, number>();

  const parseLinkAt = (startPos: number) => {
    let mp = startPos;
    if (mp + 4 >= buf.length) return;
    mp += 1; // link version
    const mflags = buf[mp++];
    const ltype = mflags & 0x08 ? buf[mp++] : 0;
    if (mflags & 0x04) mp += 8;
    if (mflags & 0x10) mp += 1;
    const nlBytes = 1 << (mflags & 0x03);
    const nl = readUintLE(mp, nlBytes);
    mp += nlBytes;
    if (mp + nl + 8 > buf.length) return;
    const name = td.decode(buf.subarray(mp, mp + nl));
    mp += nl;
    if (ltype === 0) {
      links.set(name, u64(mp));
    }
  };

  for (const m of rootMsgs) {
    if (m.type === 0x06) parseLinkAt(m.offset);
  }
  const li = rootMsgs.find((m) => m.type === 0x02);
  if (li) {
    let lp = li.offset + 1;
    const lf = buf[lp++];
    if (lf & 1) lp += 8;
    const frhpAddr = u64(lp);
    const bthdAddr = u64(lp + 8);
    if (frhpAddr < buf.length && bthdAddr < buf.length) {
      const heap = parseFractalHeap(frhpAddr);
      const recs = readBtreeV2Records(bthdAddr);
      for (const recOff of recs) {
        const heapOff = readUintLE(recOff + 5, heap.offBytes);
        const blk = heap.blocks.find(
          (b) => heapOff >= b.heapOffset && heapOff < b.heapOffset + b.size,
        );
        if (blk) parseLinkAt(blk.fileOffset + (heapOff - blk.heapOffset));
      }
    }
  }

  const read1dDataset = async (name: string): Promise<ArrayLike<number> | null> => {
    const addr = links.get(name);
    if (addr === undefined) return null;
    const msgs = parseOhdr(addr);
    const ds = msgs.find((m) => m.type === 0x01);
    const dt = msgs.find((m) => m.type === 0x03);
    const dl = msgs.find((m) => m.type === 0x08);
    const fp = msgs.find((m) => m.type === 0x0b);
    if (!ds || !dt || !dl) return null;

    const dsVer = buf[ds.offset];
    const ndims = buf[ds.offset + 1];
    if (ndims !== 1) return null;
    const dimLen = dsVer === 2 ? u64(ds.offset + 4) : u64(ds.offset + 8);
    if (dimLen === 0 || dimLen > 100_000) return new Float32Array(0);

    const dtClass = buf[dt.offset] & 0x0f;
    const elemSize = dv.getUint32(dt.offset + 4, true);
    if (elemSize < 1 || elemSize > 8) return null;

    const filters: number[] = [];
    if (fp) {
      const fpVer = buf[fp.offset];
      const nFilters = buf[fp.offset + 1];
      let fpos = fp.offset + (fpVer === 1 ? 8 : 2);
      for (let i = 0; i < nFilters; i++) {
        const id = dv.getUint16(fpos, true);
        fpos += 2;
        let nameLen = 0;
        if (fpVer === 1 || id >= 256) {
          nameLen = dv.getUint16(fpos, true);
          fpos += 2;
        }
        const nClientVals = dv.getUint16(fpos + 2, true);
        fpos += 4;
        if (nameLen > 0) fpos += fpVer === 1 ? Math.ceil(nameLen / 8) * 8 : nameLen;
        fpos += nClientVals * 4;
        if (fpVer === 1 && nClientVals % 2 === 1) fpos += 4;
        filters.push(id);
      }
    }

    const layoutClass = buf[dl.offset + 1];
    const rawOut = new Uint8Array(dimLen * elemSize);

    if (layoutClass === 1) {
      const dataAddr = u64(dl.offset + 2);
      if (dataAddr + dimLen * elemSize <= buf.length) {
        rawOut.set(buf.subarray(dataAddr, dataAddr + dimLen * elemSize));
      }
    } else if (layoutClass === 2) {
      const btreeAddr = u64(dl.offset + 3);
      const chunkElems = dv.getUint32(dl.offset + 11, true);
      const chunks: Array<{
        chunkSize: number;
        filterMask: number;
        startElem: number;
        addr: number;
      }> = [];

      const walkV1Btree = (nodeAddr: number) => {
        if (nodeAddr + 24 > buf.length || ascii(nodeAddr, 4) !== 'TREE') return;
        const level = buf[nodeAddr + 5];
        const entries = dv.getUint16(nodeAddr + 6, true);
        let cp = nodeAddr + 24;
        const keyBytes = 8 + (ndims + 1) * 8;
        for (let i = 0; i < entries; i++) {
          if (cp + keyBytes + 8 > buf.length) break;
          const chunkSize = dv.getUint32(cp, true);
          const filterMask = dv.getUint32(cp + 4, true);
          const startElem = u64(cp + 8);
          const childAddr = u64(cp + keyBytes);
          if (level === 0) {
            chunks.push({ chunkSize, filterMask, startElem, addr: childAddr });
          } else {
            walkV1Btree(childAddr);
          }
          cp += keyBytes + 8;
        }
      };
      walkV1Btree(btreeAddr);

      for (const ch of chunks) {
        if (ch.addr + ch.chunkSize > buf.length) continue;
        let data: Uint8Array = buf.subarray(ch.addr, ch.addr + ch.chunkSize);
        for (let fi = filters.length - 1; fi >= 0; fi--) {
          if ((ch.filterMask & (1 << fi)) !== 0) continue;
          const fid = filters[fi];
          if (fid === 1) data = await inflateZlib(data);
          else if (fid === 2) data = unshuffleBytes(data, elemSize);
        }
        const copyElems = Math.min(
          chunkElems,
          dimLen - ch.startElem,
          Math.floor(data.byteLength / elemSize),
        );
        if (copyElems > 0) {
          rawOut.set(data.subarray(0, copyElems * elemSize), ch.startElem * elemSize);
        }
      }
    }

    const outDv = new DataView(rawOut.buffer);
    if (dtClass === 1 && elemSize === 4) {
      const arr = new Float32Array(dimLen);
      for (let i = 0; i < dimLen; i++) arr[i] = outDv.getFloat32(i * 4, true);
      return arr;
    }
    if (dtClass === 0 && elemSize === 2) {
      const arr = new Int16Array(dimLen);
      for (let i = 0; i < dimLen; i++) arr[i] = outDv.getInt16(i * 2, true);
      return arr;
    }
    if (dtClass === 0 && elemSize === 1) {
      return rawOut;
    }
    if (dtClass === 0 && elemSize === 4) {
      const arr = new Int32Array(dimLen);
      for (let i = 0; i < dimLen; i++) arr[i] = outDv.getInt32(i * 4, true);
      return arr;
    }
    return null;
  };

  const [lats, lons, quals] = await Promise.all([
    read1dDataset('flash_lat'),
    read1dDataset('flash_lon'),
    read1dDataset('flash_quality_flag'),
  ]);

  if (!lats || !lons) return [];

  const count = Math.min(lats.length, lons.length);
  const out: LightningFlash[] = [];

  for (let i = 0; i < count; i++) {
    if (quals && quals[i] !== 0) continue;
    const lat = lats[i];
    const lon = lons[i];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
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
  const cacheReq = new Request(
    `https://publicsky-internal.cache/glm-list/v1/${encodeURIComponent(bucketHost)}/${encodeURIComponent(prefix)}`,
  );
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

  misses.sort((a, b) => b.epochSec - a.epochSec);
  const toDecode = misses.slice(0, MAX_UNCACHED_DECODES_PER_REQ);
  const pendingGranules = Math.max(0, misses.length - toDecode.length);

  await Promise.all(
    toDecode.map(async (item) => {
      const res = await fetchWithTimeout(`${bucketHost}/${item.key}`, userAgent, 4500);
      if (!res) return;
      try {
        const ab = await res.arrayBuffer();
        const decoded = await decodeGlmGranuleBuffer(ab, item.epochSec);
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
