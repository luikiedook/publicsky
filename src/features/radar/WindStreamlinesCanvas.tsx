import { useEffect, useRef, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import type { WindFieldResponse } from '../../../shared/types';
import { sampleWindAt } from './windFieldMath';

interface WindStreamlinesCanvasProps {
  map: maplibregl.Map | null;
  active: boolean;
  field: WindFieldResponse | null;
  frameIdx: number;
  resolvedDark: boolean;
}

interface ScreenVectorGrid {
  cols: number;
  rows: number;
  width: number;
  height: number;
  u: Float32Array;
  v: Float32Array;
  valid: Uint8Array;
}

const GRID_COLS = 44;
const GRID_ROWS = 44;

function buildScreenVectorGrid(
  map: maplibregl.Map,
  field: WindFieldResponse,
  frameIdx: number,
  width: number,
  height: number,
): ScreenVectorGrid {
  const total = GRID_COLS * GRID_ROWS;
  const u = new Float32Array(total);
  const v = new Float32Array(total);
  const valid = new Uint8Array(total);

  for (let r = 0; r < GRID_ROWS; r++) {
    const y = (r / (GRID_ROWS - 1)) * height;
    const rowOff = r * GRID_COLS;
    for (let c = 0; c < GRID_COLS; c++) {
      const x = (c / (GRID_COLS - 1)) * width;
      const lngLat = map.unproject([x, y]);
      const sample = sampleWindAt(field, frameIdx, lngLat.lat, lngLat.lng, 'bilinear');
      if (sample) {
        u[rowOff + c] = sample.u;
        v[rowOff + c] = sample.v;
        valid[rowOff + c] = 1;
      }
    }
  }

  return { cols: GRID_COLS, rows: GRID_ROWS, width, height, u, v, valid };
}

function lookupScreenVector(
  grid: ScreenVectorGrid,
  x: number,
  y: number,
  out: [number, number],
): boolean {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return false;
  const fx = (x / grid.width) * (grid.cols - 1);
  const fy = (y / grid.height) * (grid.rows - 1);
  const c0 = Math.floor(fx);
  const r0 = Math.floor(fy);
  const c1 = Math.min(grid.cols - 1, c0 + 1);
  const r1 = Math.min(grid.rows - 1, r0 + 1);

  const i00 = r0 * grid.cols + c0;
  const i10 = r0 * grid.cols + c1;
  const i01 = r1 * grid.cols + c0;
  const i11 = r1 * grid.cols + c1;

  if (!grid.valid[i00] || !grid.valid[i10] || !grid.valid[i01] || !grid.valid[i11]) {
    return false;
  }

  const tx = fx - c0;
  const ty = fy - r0;
  const uTop = grid.u[i00] + (grid.u[i10] - grid.u[i00]) * tx;
  const uBot = grid.u[i01] + (grid.u[i11] - grid.u[i01]) * tx;
  const vTop = grid.v[i00] + (grid.v[i10] - grid.v[i00]) * tx;
  const vBot = grid.v[i01] + (grid.v[i11] - grid.v[i01]) * tx;

  out[0] = uTop + (uBot - uTop) * ty;
  out[1] = vTop + (vBot - vTop) * ty;
  return true;
}

/**
 * Draw graceful static wind flow ribbons when `prefers-reduced-motion: reduce` is enabled.
 */
function drawStaticStreamlines(
  ctx: CanvasRenderingContext2D,
  grid: ScreenVectorGrid,
  dark: boolean,
): void {
  ctx.clearRect(0, 0, grid.width, grid.height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const spacing = Math.max(30, Math.round(Math.sqrt((grid.width * grid.height) / 210)));
  const vec: [number, number] = [0, 0];

  for (let gy = spacing * 0.5; gy < grid.height; gy += spacing) {
    for (let gx = spacing * 0.5; gx < grid.width; gx += spacing) {
      let x = gx + (((gy * 17) % 11) - 5);
      let y = gy + (((gx * 13) % 11) - 5);
      if (!lookupScreenVector(grid, x, y, vec)) continue;
      const speed0 = Math.hypot(vec[0], vec[1]);
      if (speed0 < 0.4) continue;

      const steps = 11;
      const pts: Array<[number, number]> = [[x, y]];
      for (let s = 0; s < steps; s++) {
        if (!lookupScreenVector(grid, x, y, vec)) break;
        const spd = Math.hypot(vec[0], vec[1]);
        if (spd < 0.3) break;
        const stepPx = Math.min(5.2, 1.1 + spd * 0.14);
        x += (vec[0] / spd) * stepPx;
        y -= (vec[1] / spd) * stepPx;
        pts.push([x, y]);
      }

      if (pts.length < 3) continue;
      const alpha = Math.min(0.86, 0.28 + speed0 * 0.022);
      ctx.strokeStyle = dark
        ? `rgba(241, 248, 255, ${alpha.toFixed(2)})`
        : speed0 < 8
          ? `rgba(30, 58, 95, ${(alpha * 0.85).toFixed(2)})`
          : `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
      ctx.lineWidth = speed0 > 22 ? 1.55 : 1.25;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.stroke();

      // Tiny crisp directional dot at the leading head of each streamline
      const head = pts[pts.length - 1];
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.arc(head[0], head[1], 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Silky 60fps Windy.com-style particle streamline layer synced cleanly to MapLibre's viewport.
 * Uses a precomputed 44×44 screen-space vector table for zero-GC 60/120fps animation, fades out
 * gracefully during map drag/pinch, pauses when hidden, and falls back to static ribbons under
 * `prefers-reduced-motion: reduce`.
 */
export function WindStreamlinesCanvas({
  map,
  active,
  field,
  frameIdx,
  resolvedDark,
}: WindStreamlinesCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cameraMoving, setCameraMoving] = useState(false);

  const fieldRef = useRef<WindFieldResponse | null>(field);
  fieldRef.current = field;
  const frameIdxRef = useRef(frameIdx);
  frameIdxRef.current = frameIdx;
  const darkRef = useRef(resolvedDark);
  darkRef.current = resolvedDark;
  const refreshGridRef = useRef<((clearCanvas: boolean) => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !map || !active) {
      setCameraMoving(false);
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let disposed = false;
    let isDragging = false;
    let isVisible = document.visibilityState === 'visible';
    let width = 0;
    let height = 0;
    let dpr = 1;
    let grid: ScreenVectorGrid | null = null;

    // Flat typed particle arrays for allocation-free 60fps animation
    let count = 0;
    let px = new Float32Array(0);
    let py = new Float32Array(0);
    let age = new Float32Array(0);
    let maxAge = new Float32Array(0);

    const respawn = (i: number, randomAge: boolean) => {
      px[i] = Math.random() * width;
      py[i] = Math.random() * height;
      maxAge[i] = 72 + Math.random() * 82;
      age[i] = randomAge ? Math.random() * maxAge[i] : 0;
    };

    const initParticles = () => {
      const nextCount = Math.max(300, Math.min(760, Math.round((width * height) / 1050)));
      if (nextCount !== count) {
        count = nextCount;
        px = new Float32Array(count);
        py = new Float32Array(count);
        age = new Float32Array(count);
        maxAge = new Float32Array(count);
      }
      for (let i = 0; i < count; i++) {
        respawn(i, true);
      }
    };

    const syncCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      const nextW = Math.max(1, Math.round(rect.width));
      const nextH = Math.max(1, Math.round(rect.height));
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (nextW !== width || nextH !== height || nextDpr !== dpr) {
        width = nextW;
        height = nextH;
        dpr = nextDpr;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        initParticles();
      }
    };

    const rebuildGrid = (clearCanvas: boolean) => {
      syncCanvasSize();
      if (clearCanvas) {
        ctx.clearRect(0, 0, width, height);
      }
      const currentField = fieldRef.current;
      if (!currentField || width <= 1 || height <= 1) {
        grid = null;
        return;
      }
      grid = buildScreenVectorGrid(map, currentField, frameIdxRef.current, width, height);
      if (prefersReducedMotion) {
        drawStaticStreamlines(ctx, grid, darkRef.current);
      } else if (clearCanvas) {
        initParticles();
      }
    };

    refreshGridRef.current = rebuildGrid;

    // 4 speed-tiered stroke styles: 4 crisp draw calls per frame instead of 600
    const bucketPaths: Array<Array<number>> = [[], [], [], []];
    const vec: [number, number] = [0, 0];
    let lastTs = performance.now();

    const stepFrame = (nowTs: number) => {
      if (disposed || prefersReducedMotion) return;
      rafId = window.requestAnimationFrame(stepFrame);

      if (!isVisible || isDragging || !grid || width <= 1 || height <= 1) {
        lastTs = nowTs;
        return;
      }

      const dtMs = Math.min(34, Math.max(8, nowTs - lastTs));
      lastTs = nowTs;
      const dtNorm = dtMs / 16.667;

      // Silky alpha trail fade via destination-in (never muddies the basemap below)
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      const fadeKeep = Math.pow(0.922, dtNorm);
      ctx.fillStyle = `rgba(0, 0, 0, ${fadeKeep.toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();

      bucketPaths[0].length = 0;
      bucketPaths[1].length = 0;
      bucketPaths[2].length = 0;
      bucketPaths[3].length = 0;

      // Fluid ribbon pace: calm winds drift lazily, breezy winds flow in ~35-70px silky ribbons
      const speedFactor = 0.145 * dtNorm;

      for (let i = 0; i < count; i++) {
        age[i] += dtNorm;
        if (age[i] >= maxAge[i]) {
          respawn(i, false);
          continue;
        }

        const x0 = px[i];
        const y0 = py[i];
        if (!lookupScreenVector(grid, x0, y0, vec)) {
          respawn(i, false);
          continue;
        }

        const u = vec[0];
        const v = vec[1];
        const speed = Math.hypot(u, v);
        if (speed < 0.25) {
          age[i] += 2 * dtNorm;
          continue;
        }

        // Mild nonlinear curve keeps calm zones visible while keeping 45+ mph winds fluid
        const glide = (0.35 + Math.pow(speed, 0.86)) * speedFactor;
        const dx = (u / speed) * glide;
        const dy = -(v / speed) * glide;
        const x1 = x0 + dx;
        const y1 = y0 + dy;

        if (x1 < 0 || x1 >= width || y1 < 0 || y1 >= height) {
          respawn(i, false);
          continue;
        }

        px[i] = x1;
        py[i] = y1;

        const bucketIdx = speed < 6 ? 0 : speed < 14 ? 1 : speed < 26 ? 2 : 3;
        bucketPaths[bucketIdx].push(x0, y0, x1, y1);
      }

      const dark = darkRef.current;
      const styles = dark
        ? [
            { color: 'rgba(226, 240, 255, 0.34)', width: 1.05 },
            { color: 'rgba(241, 248, 255, 0.56)', width: 1.25 },
            { color: 'rgba(248, 252, 255, 0.78)', width: 1.45 },
            { color: 'rgba(255, 255, 255, 0.94)', width: 1.7 },
          ]
        : [
            { color: 'rgba(30, 58, 95, 0.42)', width: 1.05 },
            { color: 'rgba(255, 255, 255, 0.68)', width: 1.25 },
            { color: 'rgba(255, 255, 255, 0.84)', width: 1.45 },
            { color: 'rgba(255, 255, 255, 0.95)', width: 1.7 },
          ];

      ctx.lineCap = 'round';
      for (let b = 0; b < 4; b++) {
        const segs = bucketPaths[b];
        if (segs.length === 0) continue;
        ctx.strokeStyle = styles[b].color;
        ctx.lineWidth = styles[b].width;
        ctx.beginPath();
        for (let k = 0; k < segs.length; k += 4) {
          ctx.moveTo(segs[k], segs[k + 1]);
          ctx.lineTo(segs[k + 2], segs[k + 3]);
        }
        ctx.stroke();
      }
    };

    const onMoveStart = () => {
      isDragging = true;
      setCameraMoving(true);
      ctx.clearRect(0, 0, width, height);
    };

    const onMoveEnd = () => {
      isDragging = false;
      setCameraMoving(false);
      rebuildGrid(true);
    };

    const onResize = () => {
      rebuildGrid(true);
    };

    const onVisibilityChange = () => {
      isVisible = document.visibilityState === 'visible';
      lastTs = performance.now();
    };

    map.on('movestart', onMoveStart);
    map.on('moveend', onMoveEnd);
    map.on('resize', onResize);
    document.addEventListener('visibilitychange', onVisibilityChange);

    rebuildGrid(true);
    if (!prefersReducedMotion) {
      rafId = window.requestAnimationFrame(stepFrame);
    }

    return () => {
      disposed = true;
      refreshGridRef.current = null;
      if (rafId) window.cancelAnimationFrame(rafId);
      map.off('movestart', onMoveStart);
      map.off('moveend', onMoveEnd);
      map.off('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      ctx.clearRect(0, 0, width, height);
    };
  }, [map, active]);

  // Smoothly pivot active wind streamlines in-place when forecast hour, wind field, or theme changes
  useEffect(() => {
    if (!active) return;
    refreshGridRef.current?.(false);
  }, [active, field, frameIdx, resolvedDark]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-150"
      style={{ opacity: cameraMoving ? 0 : 1 }}
    />
  );
}
