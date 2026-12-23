import type { UnitSystem, WindFieldBounds, WindFieldResponse } from '../../../shared/types';
import { mphToKmh } from '../../../shared/weatherCodes';

export interface WindSample {
  u: number;
  v: number;
  speedMph: number;
  gustMph: number;
  fromDeg: number;
}

interface ColorStop {
  mph: number;
  rgba: [number, number, number, number];
}

// Refined Windy.com-inspired perceptual wind speed palette (calm indigo -> aqua -> emerald -> amber -> coral -> magenta)
// Calm air stays subtle and translucent so basemaps breathe cleanly; strong wind corridors glow vividly.
const DARK_STOPS: ColorStop[] = [
  { mph: 0, rgba: [18, 42, 74, 62] },
  { mph: 5, rgba: [28, 102, 174, 128] },
  { mph: 10, rgba: [14, 165, 198, 168] },
  { mph: 16, rgba: [16, 185, 129, 184] },
  { mph: 23, rgba: [154, 212, 54, 196] },
  { mph: 30, rgba: [245, 158, 11, 208] },
  { mph: 38, rgba: [249, 115, 22, 218] },
  { mph: 48, rgba: [239, 68, 68, 226] },
  { mph: 62, rgba: [192, 38, 211, 236] },
];

const LIGHT_STOPS: ColorStop[] = [
  { mph: 0, rgba: [148, 184, 218, 52] },
  { mph: 5, rgba: [56, 132, 204, 112] },
  { mph: 10, rgba: [14, 165, 198, 152] },
  { mph: 16, rgba: [16, 185, 129, 168] },
  { mph: 23, rgba: [142, 204, 46, 182] },
  { mph: 30, rgba: [238, 150, 12, 196] },
  { mph: 38, rgba: [244, 108, 22, 208] },
  { mph: 48, rgba: [232, 58, 68, 218] },
  { mph: 62, rgba: [184, 36, 204, 228] },
];

export const WIND_LEGEND_GRADIENT =
  'linear-gradient(90deg, #1d5ba3 0%, #0ea5c6 22%, #10b981 40%, #a3d638 56%, #f59e0b 70%, #f97316 82%, #ef4444 92%, #c026d3 100%)';

export function getWindLegendTicks(units: UnitSystem): string[] {
  return units === 'metric'
    ? ['0', '15', '30', '50', '75+ km/h']
    : ['0', '10', '20', '30', '45+ mph'];
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Convert geographic latitude (-85..85) into Web Mercator normalized Y coordinate.
 */
export function latToMercatorY(latDeg: number): number {
  const clamped = clamp(latDeg, -85.0511, 85.0511);
  const rad = (clamped * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2));
}

/**
 * Invert Web Mercator normalized Y coordinate back to geographic latitude in degrees.
 */
export function mercatorYToLat(mercY: number): number {
  return (2 * Math.atan(Math.exp(mercY)) - Math.PI / 2) * (180 / Math.PI);
}

/**
 * Map wind speed (mph) to an interpolated RGBA color for the heatmap canvas.
 */
export function windSpeedToRgba(
  speedMph: number,
  dark: boolean,
): [number, number, number, number] {
  const stops = dark ? DARK_STOPS : LIGHT_STOPS;
  const s = Math.max(0, Number.isFinite(speedMph) ? speedMph : 0);
  if (s <= stops[0].mph) return [...stops[0].rgba];
  const last = stops[stops.length - 1];
  if (s >= last.mph) return [...last.rgba];

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (s <= b.mph) {
      const t = (s - a.mph) / (b.mph - a.mph);
      return [
        Math.round(a.rgba[0] + (b.rgba[0] - a.rgba[0]) * t),
        Math.round(a.rgba[1] + (b.rgba[1] - a.rgba[1]) * t),
        Math.round(a.rgba[2] + (b.rgba[2] - a.rgba[2]) * t),
        Math.round(a.rgba[3] + (b.rgba[3] - a.rgba[3]) * t),
      ];
    }
  }
  return [...last.rgba];
}

/**
 * Return a crisp CSS accent color for a given wind speed (used for badges/pins).
 */
export function windSpeedToCssColor(speedMph: number): string {
  const [r, g, b] = windSpeedToRgba(speedMph, true);
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * 1D Catmull-Rom cubic interpolation for C1-smooth gradients without grid crease artifacts.
 */
function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleGridBicubic(
  arr: number[],
  rows: number,
  cols: number,
  fy: number,
  fx: number,
): number {
  const r1 = clamp(Math.floor(fy), 0, rows - 1);
  const c1 = clamp(Math.floor(fx), 0, cols - 1);
  const ty = clamp(fy - r1, 0, 1);
  const tx = clamp(fx - c1, 0, 1);

  const r0 = Math.max(0, r1 - 1);
  const r2 = Math.min(rows - 1, r1 + 1);
  const r3 = Math.min(rows - 1, r1 + 2);

  const c0 = Math.max(0, c1 - 1);
  const c2 = Math.min(cols - 1, c1 + 1);
  const c3 = Math.min(cols - 1, c1 + 2);

  const rowVal = (r: number) => {
    const base = r * cols;
    return catmullRom(arr[base + c0], arr[base + c1], arr[base + c2], arr[base + c3], tx);
  };

  return catmullRom(rowVal(r0), rowVal(r1), rowVal(r2), rowVal(r3), ty);
}

function sampleGridBilinear(
  arr: number[],
  rows: number,
  cols: number,
  fy: number,
  fx: number,
): number {
  const r0 = clamp(Math.floor(fy), 0, rows - 1);
  const c0 = clamp(Math.floor(fx), 0, cols - 1);
  const r1 = Math.min(rows - 1, r0 + 1);
  const c1 = Math.min(cols - 1, c0 + 1);
  const ty = clamp(fy - r0, 0, 1);
  const tx = clamp(fx - c0, 0, 1);

  const v00 = arr[r0 * cols + c0];
  const v10 = arr[r0 * cols + c1];
  const v01 = arr[r1 * cols + c0];
  const v11 = arr[r1 * cols + c1];

  const top = v00 + (v10 - v00) * tx;
  const bot = v01 + (v11 - v01) * tx;
  return top + (bot - top) * ty;
}

/**
 * Fast bilinear sample of wind vector, speed, gust, and meteorological "from" bearing
 * at any geographic (lat, lon) inside the wind field bounds.
 */
export function sampleWindAt(
  field: WindFieldResponse,
  frameIdx: number,
  lat: number,
  lon: number,
  mode: 'bilinear' | 'bicubic' = 'bilinear',
): WindSample | null {
  const frame = field.frames[frameIdx];
  if (!frame) return null;
  const { south, west, north, east } = field.bounds;
  if (lat < south || lat > north || lon < west || lon > east) {
    return null;
  }

  const latSpan = Math.max(1e-6, north - south);
  const lonSpan = Math.max(1e-6, east - west);
  const fy = ((lat - south) / latSpan) * (field.rows - 1);
  const fx = ((lon - west) / lonSpan) * (field.cols - 1);

  const sampler = mode === 'bicubic' ? sampleGridBicubic : sampleGridBilinear;
  const u = sampler(frame.u, field.rows, field.cols, fy, fx);
  const v = sampler(frame.v, field.rows, field.cols, fy, fx);
  const speedMph = Math.hypot(u, v);
  const rawGust = sampler(frame.gust, field.rows, field.cols, fy, fx);
  const gustMph = Math.max(speedMph, rawGust);
  const fromDeg =
    speedMph < 0.05 ? 0 : ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360;

  return { u, v, speedMph, gustMph, fromDeg };
}

/**
 * Fast spatial + continuous temporal interpolation of wind vector, speed, gust,
 * and meteorological "from" bearing at any fractional timeline position (e.g. 3.4h).
 * Interpolating Cartesian (u, v) avoids 359°->0° wraparound glitches completely.
 */
export function sampleWindAtTime(
  field: WindFieldResponse,
  playPos: number,
  lat: number,
  lon: number,
  mode: 'bilinear' | 'bicubic' = 'bilinear',
): WindSample | null {
  if (field.frames.length === 0) return null;
  const clamped = clamp(playPos, 0, field.frames.length - 1);
  const i0 = Math.floor(clamped);
  const i1 = Math.min(field.frames.length - 1, i0 + 1);
  const frac = clamped - i0;

  const s0 = sampleWindAt(field, i0, lat, lon, mode);
  if (!s0) return null;
  if (frac <= 1e-4 || i0 === i1) return s0;

  const s1 = sampleWindAt(field, i1, lat, lon, mode);
  if (!s1) return s0;

  const u = s0.u + (s1.u - s0.u) * frac;
  const v = s0.v + (s1.v - s0.v) * frac;
  const speedMph = Math.hypot(u, v);
  const gustMph = Math.max(speedMph, s0.gustMph + (s1.gustMph - s0.gustMph) * frac);
  const fromDeg =
    speedMph < 0.05 ? 0 : ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360;

  return { u, v, speedMph, gustMph, fromDeg };
}

/**
 * Exact Porter-Duff dual-layer raster opacity split so cross-fading Layer A (under)
 * and Layer B (over) maintains constant total opacity `baseOpacity` with zero midpoint dip.
 */
export function computeCrossfadeOpacities(
  baseOpacity: number,
  frac: number,
): { opacityA: number; opacityB: number } {
  const o = clamp(baseOpacity, 0, 1);
  const t = clamp(frac, 0, 1);
  if (t <= 0) return { opacityA: o, opacityB: 0 };
  if (t >= 1) return { opacityA: 0, opacityB: o };
  const opacityB = o * t;
  const opacityA = (o * (1 - t)) / Math.max(0.001, 1 - opacityB);
  return { opacityA, opacityB };
}

/**
 * Ping-pong dual-layer state assignment (even hours -> Layer A underneath, odd hours -> Layer B on top).
 * Guarantees that whichever layer swaps textures at an integer hour boundary is at opacity 0,
 * eliminating image-decode flicker completely while keeping constant total visual opacity.
 */
export function computeParityLayerState(
  playPos: number,
  frameCount: number,
  baseOpacity: number,
): {
  evenIdx: number;
  oddIdx: number;
  opacityA: number;
  opacityB: number;
} {
  if (frameCount <= 1) {
    return { evenIdx: 0, oddIdx: 0, opacityA: clamp(baseOpacity, 0, 1), opacityB: 0 };
  }
  const maxIdx = frameCount - 1;
  const clamped = clamp(playPos, 0, maxIdx);
  const i0 = Math.floor(clamped);
  const i1 = Math.min(maxIdx, i0 + 1);
  const frac = clamped - i0;

  if (i0 % 2 === 0) {
    // Even hour (Layer A) -> Odd hour (Layer B on top)
    const { opacityA, opacityB } = computeCrossfadeOpacities(baseOpacity, frac);
    return { evenIdx: i0, oddIdx: i1, opacityA, opacityB };
  }
  // Odd hour (Layer B on top) -> Even hour (Layer A underneath)
  // Top layer (B) carries weight (1 - frac); bottom layer (A) carries weight frac
  const { opacityA, opacityB } = computeCrossfadeOpacities(baseOpacity, 1 - frac);
  return { evenIdx: i1, oddIdx: i0, opacityA, opacityB };
}

/**
 * Format an interpolated timestamp along the wind forecast timeline in the location's timezone.
 * Snaps fractional times cleanly to 15-minute marks so the clock glides smoothly without jitter.
 */
export function formatInterpolatedWindTime(
  field: WindFieldResponse | null,
  playPos: number,
  timezone: string,
): string {
  if (!field || field.frames.length === 0) return 'Now';
  const clamped = clamp(playPos, 0, field.frames.length - 1);
  const i0 = Math.floor(clamped);
  const i1 = Math.min(field.frames.length - 1, i0 + 1);
  const frac = clamped - i0;
  const f0 = field.frames[i0];
  const f1 = field.frames[i1];

  const t0 = Date.parse(f0.time);
  const t1 = Date.parse(f1.time);
  if (!Number.isFinite(t0)) {
    return clamped < 0.1 ? 'Now' : `+${Math.round(clamped)}h`;
  }

  let ms = Number.isFinite(t1) && i1 !== i0 ? t0 + (t1 - t0) * frac : t0;
  // Snap smoothly to 15-minute increments while scrubbing/playing between hourly frames
  if (clamped > 0.05) {
    const stepMs = 15 * 60_000;
    ms = Math.round(ms / stepMs) * stepMs;
  }

  const date = new Date(ms);
  try {
    const timeStr = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone,
    }).format(date);
    if (clamped >= 18) {
      const dayStr = new Intl.DateTimeFormat('en-US', {
        weekday: 'short',
        timeZone: timezone,
      }).format(date);
      return `${dayStr} ${timeStr}`;
    }
    return timeStr;
  } catch {
    return clamped < 0.1 ? 'Now' : `+${Math.round(clamped)}h`;
  }
}

/**
 * Render a smooth, Mercator-aligned wind speed heatmap PNG data URL for a MapLibre `image` source.
 * Uses Catmull-Rom bicubic interpolation and exact Web Mercator Y inversion so the color field
 * aligns to the sub-pixel with coastlines, state borders, and animated streamlines.
 */
export function renderWindHeatmapDataUrl(
  field: WindFieldResponse,
  frameIdx: number,
  dark: boolean,
  width = 224,
  height = 224,
): string | null {
  const frame = field.frames[frameIdx];
  if (!frame || typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(width, height);
  const data = img.data;
  const { south, west, north, east } = field.bounds;
  const latSpan = Math.max(1e-6, north - south);
  const lonSpan = Math.max(1e-6, east - west);

  const mercNorth = latToMercatorY(north);
  const mercSouth = latToMercatorY(south);
  const mercSpan = mercSouth - mercNorth;

  // Precompute fractional grid X coordinates for all columns
  const fxTable = new Float32Array(width);
  for (let px = 0; px < width; px++) {
    const lon = west + (px / (width - 1)) * lonSpan;
    fxTable[px] = ((lon - west) / lonSpan) * (field.cols - 1);
  }

  for (let py = 0; py < height; py++) {
    // py = 0 is top edge (north), py = height - 1 is bottom edge (south)
    const mercY = mercNorth + (py / (height - 1)) * mercSpan;
    const lat = mercatorYToLat(mercY);
    const fy = clamp(((lat - south) / latSpan) * (field.rows - 1), 0, field.rows - 1);

    const rowOffset = py * width * 4;
    for (let px = 0; px < width; px++) {
      const fx = fxTable[px];
      const u = sampleGridBicubic(frame.u, field.rows, field.cols, fy, fx);
      const v = sampleGridBicubic(frame.v, field.rows, field.cols, fy, fx);
      const speed = Math.hypot(u, v);
      const [r, g, b, a] = windSpeedToRgba(speed, dark);
      const idx = rowOffset + px * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Determine whether the currently loaded wind field still covers the visible map viewport
 * at an appropriate resolution (avoids unnecessary fetches on gentle pans, while fetching
 * sharper local detail if the user zooms way in or pans outside the grid).
 */
export function doesFieldCoverViewport(
  field: WindFieldResponse | null,
  viewport: WindFieldBounds,
): boolean {
  if (!field) return false;
  const b = field.bounds;
  // Require the entire visible viewport to sit comfortably inside the loaded grid
  if (
    viewport.south < b.south ||
    viewport.north > b.north ||
    viewport.west < b.west ||
    viewport.east > b.east
  ) {
    return false;
  }

  // If user zoomed deeply into a much smaller area than the loaded coarse tile, fetch higher resolution
  const loadedLatSpan = b.north - b.south;
  const viewLatSpan = Math.max(0.25, viewport.north - viewport.south);
  if (loadedLatSpan > 6 && loadedLatSpan / viewLatSpan > 3.2) {
    return false;
  }

  return true;
}

/**
 * Format a wind forecast frame's UTC timestamp in the active location's timezone.
 */
export function formatWindFrameTime(
  utcIso: string,
  offsetHours: number,
  timezone: string,
): string {
  const date = new Date(utcIso);
  if (!Number.isFinite(date.getTime())) {
    return offsetHours === 0 ? 'Now' : `+${offsetHours}h`;
  }
  try {
    const timeStr = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: offsetHours === 0 ? '2-digit' : undefined,
      timeZone: timezone,
    }).format(date);
    if (offsetHours === 0) return timeStr;
    if (offsetHours >= 18) {
      const dayStr = new Intl.DateTimeFormat('en-US', {
        weekday: 'short',
        timeZone: timezone,
      }).format(date);
      return `${dayStr} ${timeStr}`;
    }
    return timeStr;
  } catch {
    return offsetHours === 0 ? 'Now' : `+${offsetHours}h`;
  }
}

export function formatSpeedNumber(speedMph: number, units: UnitSystem): number {
  return Math.round(units === 'metric' ? mphToKmh(speedMph) : speedMph);
}
