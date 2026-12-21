/**
 * Zero-dependency PNG decoder using the Web Standard DecompressionStream API.
 * Supports 8-bit Grayscale (0), RGB (2), Indexed Palette (3, with optional tRNS),
 * Grayscale+Alpha (4), and RGBA (6) PNGs — including IEM NEXRAD n0q tiles.
 */

export interface DecodedPng {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

async function inflateZlib(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(new Uint8Array(compressed)).then(() => writer.close());

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      totalLength += value.byteLength;
    }
  }

  await writePromise;

  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function decodePng(bytes: Uint8Array): Promise<DecodedPng> {
  if (bytes.byteLength < 33) {
    throw new Error('Invalid PNG: file too small');
  }
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) {
      throw new Error('Invalid PNG signature');
    }
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  let transparency: Uint8Array | null = null;
  const idatChunks: Uint8Array[] = [];

  while (offset + 8 <= bytes.byteLength) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > bytes.byteLength) break;

    if (type === 'IHDR') {
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
      bitDepth = bytes[dataStart + 8];
      colorType = bytes[dataStart + 9];
      interlace = bytes[dataStart + 12];
    } else if (type === 'PLTE') {
      palette = bytes.subarray(dataStart, dataEnd);
    } else if (type === 'tRNS') {
      transparency = bytes.subarray(dataStart, dataEnd);
    } else if (type === 'IDAT') {
      idatChunks.push(bytes.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4; // skip CRC
  }

  if (!width || !height) {
    throw new Error('Invalid PNG: missing IHDR dimensions');
  }
  if (interlace !== 0) {
    throw new Error('Unsupported PNG: interlaced Adam7 is not supported');
  }
  if (bitDepth !== 8 && !(colorType === 3 && (bitDepth === 4 || bitDepth === 2 || bitDepth === 1))) {
    throw new Error(`Unsupported PNG bit depth ${bitDepth} for color type ${colorType}`);
  }

  let totalIdat = 0;
  for (const c of idatChunks) totalIdat += c.byteLength;
  const combinedIdat = new Uint8Array(totalIdat);
  let idatPos = 0;
  for (const c of idatChunks) {
    combinedIdat.set(c, idatPos);
    idatPos += c.byteLength;
  }

  const raw = await inflateZlib(combinedIdat);

  let channels = 1;
  if (colorType === 2) channels = 3;
  else if (colorType === 4) channels = 2;
  else if (colorType === 6) channels = 4;

  const bitsPerPixel = channels * bitDepth;
  const bytesPerPixel = Math.max(1, Math.ceil(bitsPerPixel / 8));
  const rowBytes = Math.ceil((width * bitsPerPixel) / 8);

  const recon = new Uint8Array(height * rowBytes);
  let inPos = 0;

  for (let y = 0; y < height; y++) {
    const filter = raw[inPos++];
    const rowStart = y * rowBytes;

    for (let x = 0; x < rowBytes; x++) {
      const val = raw[inPos++];
      const a = x >= bytesPerPixel ? recon[rowStart + x - bytesPerPixel] : 0;
      const b = y > 0 ? recon[rowStart - rowBytes + x] : 0;
      const c =
        x >= bytesPerPixel && y > 0
          ? recon[rowStart - rowBytes + x - bytesPerPixel]
          : 0;

      let outByte = val;
      switch (filter) {
        case 0:
          outByte = val;
          break;
        case 1:
          outByte = (val + a) & 0xff;
          break;
        case 2:
          outByte = (val + b) & 0xff;
          break;
        case 3:
          outByte = (val + ((a + b) >> 1)) & 0xff;
          break;
        case 4:
          outByte = (val + paethPredictor(a, b, c)) & 0xff;
          break;
        default:
          throw new Error(`Unsupported PNG filter type ${filter}`);
      }
      recon[rowStart + x] = outByte;
    }
  }

  const rgba = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    const rowStart = y * rowBytes;
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      if (colorType === 6) {
        const src = rowStart + x * 4;
        rgba[dst] = recon[src];
        rgba[dst + 1] = recon[src + 1];
        rgba[dst + 2] = recon[src + 2];
        rgba[dst + 3] = recon[src + 3];
      } else if (colorType === 2) {
        const src = rowStart + x * 3;
        const r = recon[src];
        const g = recon[src + 1];
        const b = recon[src + 2];
        let a = 255;
        if (transparency && transparency.length >= 6) {
          const tr = (transparency[0] << 8) | transparency[1];
          const tg = (transparency[2] << 8) | transparency[3];
          const tb = (transparency[4] << 8) | transparency[5];
          if (r === tr && g === tg && b === tb) a = 0;
        }
        rgba[dst] = r;
        rgba[dst + 1] = g;
        rgba[dst + 2] = b;
        rgba[dst + 3] = a;
      } else if (colorType === 3 && palette) {
        let index: number;
        if (bitDepth === 8) {
          index = recon[rowStart + x];
        } else {
          const pixelsPerByte = 8 / bitDepth;
          const byteVal = recon[rowStart + Math.floor(x / pixelsPerByte)];
          const shift = 8 - bitDepth * ((x % pixelsPerByte) + 1);
          const mask = (1 << bitDepth) - 1;
          index = (byteVal >> shift) & mask;
        }
        const pIdx = index * 3;
        rgba[dst] = palette[pIdx] ?? 0;
        rgba[dst + 1] = palette[pIdx + 1] ?? 0;
        rgba[dst + 2] = palette[pIdx + 2] ?? 0;
        rgba[dst + 3] =
          transparency && index < transparency.length ? transparency[index] : 255;
      } else if (colorType === 4) {
        const src = rowStart + x * 2;
        const g = recon[src];
        rgba[dst] = g;
        rgba[dst + 1] = g;
        rgba[dst + 2] = g;
        rgba[dst + 3] = recon[src + 1];
      } else {
        const g = recon[rowStart + x];
        rgba[dst] = g;
        rgba[dst + 1] = g;
        rgba[dst + 2] = g;
        rgba[dst + 3] = 255;
      }
    }
  }

  return { width, height, rgba };
}
