import { describe, expect, it } from 'vitest';
import { dbzToPrecipRateMmHr, rgbaToNexradDbz } from '../worker/services/nexradSampler';
import { decodePng } from '../worker/services/pngDecoder';

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  // CRC is skipped by our decoder
  return out;
}

async function deflateZlib(raw: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  const writePromise = writer.write(new Uint8Array(raw)).then(() => writer.close());
  const reader = cs.readable.getReader();
  const parts: Uint8Array[] = [];
  let len = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      parts.push(value);
      len += value.byteLength;
    }
  }
  await writePromise;
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

async function buildIndexedPng2x2(): Promise<Uint8Array> {
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, 2, false); // width
  iv.setUint32(4, 2, false); // height
  ihdr[8] = 8; // bitDepth
  ihdr[9] = 3; // indexed color

  // Palette: index 0 = transparent black, index 1 = bright green (22 dBZ), index 2 = red (51 dBZ)
  const plte = new Uint8Array([0, 0, 0, 2, 253, 2, 253, 0, 0]);
  const trns = new Uint8Array([0, 255, 255]);

  // 2 rows, each preceded by filter byte 0 (None)
  const rawScanlines = new Uint8Array([0, 0, 1, 0, 2, 1]);
  const compressed = await deflateZlib(rawScanlines);

  const chunks = [
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('PLTE', plte),
    makeChunk('tRNS', trns),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', new Uint8Array(0)),
  ];

  const total = chunks.reduce((s, c) => s + c.byteLength, 0);
  const png = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    png.set(c, pos);
    pos += c.byteLength;
  }
  return png;
}

describe('NEXRAD PNG decoder & reflectivity conversion', () => {
  it('decodes an indexed-palette PNG with tRNS transparency', async () => {
    const pngBytes = await buildIndexedPng2x2();
    const decoded = await decodePng(pngBytes);
    expect(decoded.width).toBe(2);
    expect(decoded.height).toBe(2);

    // Pixel (0,0) -> transparent
    expect(decoded.rgba[3]).toBe(0);
    // Pixel (1,0) -> bright green
    expect([decoded.rgba[4], decoded.rgba[5], decoded.rgba[6], decoded.rgba[7]]).toEqual([
      2, 253, 2, 255,
    ]);
    // Pixel (0,1) -> red
    expect([decoded.rgba[8], decoded.rgba[9], decoded.rgba[10], decoded.rgba[11]]).toEqual([
      253, 0, 0, 255,
    ]);
  });

  it('maps NEXRAD n0q RGBA pixels to dBZ and Marshall-Palmer rainfall rates', () => {
    expect(rgbaToNexradDbz(0, 0, 0, 0)).toBeNull();
    expect(rgbaToNexradDbz(10, 10, 10, 255)).toBeNull();
    // Regression: IEM clear-air pale gray-green and muted steel-blue must never decode as severe/hail
    expect(rgbaToNexradDbz(185, 190, 180, 255)).toBeNull();
    expect(rgbaToNexradDbz(71, 97, 160, 255)).toBeNull();
    expect(rgbaToNexradDbz(65, 91, 158, 255)).toBeNull();
    // Real IEM light-to-extreme reflectivity colors
    expect(rgbaToNexradDbz(86, 153, 195, 255)).toBe(17);
    expect(rgbaToNexradDbz(2, 253, 2, 255)).toBe(22);
    expect(rgbaToNexradDbz(12, 149, 16, 255)).toBe(27);
    expect(rgbaToNexradDbz(253, 248, 2, 255)).toBe(37);
    expect(rgbaToNexradDbz(253, 0, 0, 255)).toBe(51);
    expect(rgbaToNexradDbz(248, 0, 253, 255)).toBe(65);
    expect(rgbaToNexradDbz(152, 84, 198, 255)).toBe(70);

    expect(dbzToPrecipRateMmHr(null)).toBe(0);
    expect(dbzToPrecipRateMmHr(10)).toBe(0);
    expect(dbzToPrecipRateMmHr(25)).toBeGreaterThan(0.8);
    expect(dbzToPrecipRateMmHr(25)).toBeLessThan(1.5);
    expect(dbzToPrecipRateMmHr(45)).toBeGreaterThan(20);
  });
});
