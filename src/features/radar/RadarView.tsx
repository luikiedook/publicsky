import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair, Pause, Play, RefreshCw } from 'lucide-react';
import type { ForecastResponse } from '../../../shared/types';
import { buildRadarFrames, openFreeMapStyleUrl } from './radarTiles';

interface RadarViewProps {
  forecast: ForecastResponse;
  resolvedDark: boolean;
}

const SPEEDS = [
  { label: '0.5×', ms: 900 },
  { label: '1×', ms: 520 },
  { label: '2×', ms: 280 },
];

export function RadarView({ forecast, resolvedDark }: RadarViewProps) {
  const { lat, lon, timezone } = forecast.location;
  const { mode, mrmsRegion } = forecast.radar;

  const [refreshTick, setRefreshTick] = useState(0);
  const frames = useMemo(
    () => buildRadarFrames(mode, mrmsRegion, timezone),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, mrmsRegion, timezone, refreshTick],
  );

  const nowFrameIdx = useMemo(() => {
    const idx = frames.findIndex((f) => f.kind === 'now' || f.kind === 'live-mrms');
    return idx >= 0 ? idx : 0;
  }, [frames]);

  const [frameIdx, setFrameIdx] = useState(nowFrameIdx);
  const [playing, setPlaying] = useState(mode === 'conus');
  const [speedIdx, setSpeedIdx] = useState(1);
  const [mapReady, setMapReady] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const activeIdxRef = useRef(frameIdx);
  activeIdxRef.current = frameIdx;

  // Reset frame index when location/mode changes
  useEffect(() => {
    setFrameIdx(nowFrameIdx);
    setPlaying(mode === 'conus');
  }, [nowFrameIdx, mode]);

  // Initialize MapLibre GL map and register raster frame stack
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    setMapReady(false);
    const map = new maplibregl.Map({
      container: el,
      style: openFreeMapStyleUrl(resolvedDark),
      center: [lon, lat],
      zoom: mode === 'conus' ? 6.8 : 6.2,
      minZoom: 3,
      maxZoom: 12,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    // Add location pin marker
    const pinEl = document.createElement('div');
    pinEl.style.width = '14px';
    pinEl.style.height = '14px';
    pinEl.style.borderRadius = '999px';
    pinEl.style.backgroundColor = '#38bdf8';
    pinEl.style.border = '2.5px solid #ffffff';
    pinEl.style.boxShadow = '0 0 0 6px rgba(56, 189, 248, 0.28)';
    new maplibregl.Marker({ element: pinEl }).setLngLat([lon, lat]).addTo(map);

    map.on('load', () => {
      for (let i = 0; i < frames.length; i++) {
        const frame = frames[i];
        const srcId = `radar-src-${frame.id}`;
        const layerId = `radar-lyr-${frame.id}`;

        map.addSource(srcId, {
          type: 'raster',
          tiles: [frame.tileUrl],
          tileSize: 256,
        });

        map.addLayer({
          id: layerId,
          type: 'raster',
          source: srcId,
          paint: {
            'raster-opacity': i === activeIdxRef.current ? 0.74 : 0,
            'raster-fade-duration': 0,
          },
        });
      }
      setMapReady(true);
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [lat, lon, resolvedDark, frames, mode]);

  // Toggle visible radar frame via instant opacity switch (flicker-free)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    for (let i = 0; i < frames.length; i++) {
      const layerId = `radar-lyr-${frames[i].id}`;
      if (map.getLayer(layerId)) {
        map.setPaintProperty(layerId, 'raster-opacity', i === frameIdx ? 0.74 : 0);
      }
    }
  }, [frameIdx, frames, mapReady]);

  // Animation loop
  useEffect(() => {
    if (!playing || frames.length <= 1 || !mapReady) return;
    const isPauseOnNow = frames[frameIdx]?.kind === 'now';
    const isEndOfLoop = frameIdx === frames.length - 1;
    const delay = isEndOfLoop
      ? SPEEDS[speedIdx].ms * 2.2
      : isPauseOnNow
        ? SPEEDS[speedIdx].ms * 1.6
        : SPEEDS[speedIdx].ms;

    const timer = window.setTimeout(() => {
      setFrameIdx((prev) => (prev + 1) % frames.length);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [playing, frameIdx, frames, speedIdx, mapReady]);

  const currentFrame = frames[frameIdx] ?? frames[0];

  const handleRecenter = () => {
    mapRef.current?.flyTo({ center: [lon, lat], zoom: mode === 'conus' ? 7 : 6.4, duration: 550 });
  };

  const kindBadge =
    currentFrame.kind === 'future'
      ? { text: 'FORECAST · HRRR', bg: 'rgba(139, 92, 246, 0.22)', color: '#c4b5fd' }
      : currentFrame.kind === 'now'
        ? { text: 'NOW · NEXRAD', bg: 'rgba(56, 189, 248, 0.24)', color: '#7dd3fc' }
        : currentFrame.kind === 'live-mrms'
          ? { text: 'LIVE · NOAA MRMS', bg: 'rgba(56, 189, 248, 0.24)', color: '#7dd3fc' }
          : { text: 'PAST · NEXRAD', bg: 'rgba(148, 163, 184, 0.22)', color: '#cbd5e1' };

  return (
    <section
      aria-label="Interactive weather radar"
      className="relative flex h-[calc(100dvh-10.5rem)] min-h-[26rem] w-full flex-col overflow-hidden rounded-2xl border"
      style={{ borderColor: 'var(--border-hairline)' }}
    >
      <div ref={containerRef} className="h-full w-full" />

      {/* Top-left floating legend & status */}
      <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-2">
        <div className="pointer-events-auto inline-flex items-center gap-2 rounded-xl bg-slate-950/80 px-3 py-2 text-xs text-slate-100 backdrop-blur-md shadow-lg">
          <span
            className="rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wider"
            style={{ backgroundColor: kindBadge.bg, color: kindBadge.color }}
          >
            {kindBadge.text}
          </span>
          <span className="font-semibold tabular-nums">{currentFrame.label}</span>
          {currentFrame.offsetMinutes !== 0 && (
            <span className="text-[11px] tabular-nums text-slate-400">
              ({currentFrame.offsetMinutes > 0 ? `+${currentFrame.offsetMinutes}m` : `${currentFrame.offsetMinutes}m`})
            </span>
          )}
        </div>

        {/* Compact reflectivity + precip-type legend */}
        <div className="pointer-events-auto rounded-xl bg-slate-950/75 px-3 py-2 text-[10px] text-slate-200 backdrop-blur-md">
          <div className="flex items-center gap-2">
            <span className="text-slate-400">Rain</span>
            <span
              className="h-2 w-24 rounded-full"
              style={{
                background:
                  'linear-gradient(90deg, #04e9e7 0%, #02fd02 25%, #fdf802 52%, #fd9500 72%, #fd0000 88%, #f800fd 100%)',
              }}
              aria-hidden="true"
            />
            <span className="text-slate-400">Heavy</span>
          </div>
          {mode === 'conus' && (
            <div className="mt-1 flex items-center gap-3 text-[10px] text-slate-300">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-sky-300" /> Snow (HRRR)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-fuchsia-400" /> Mix/Ice
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Quick map action buttons (Recenter & Refresh tiles) */}
      <div className="absolute right-3 top-24 flex flex-col gap-2">
        <button
          type="button"
          onClick={handleRecenter}
          aria-label="Recenter radar on current location"
          title="Recenter on location"
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950/80 text-slate-100 backdrop-blur-md shadow-md transition-opacity hover:opacity-90"
        >
          <Crosshair size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setRefreshTick((n) => n + 1)}
          aria-label="Refresh radar tiles"
          title="Refresh radar frames"
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950/80 text-slate-100 backdrop-blur-md shadow-md transition-opacity hover:opacity-90"
        >
          <RefreshCw size={15} aria-hidden="true" />
        </button>
      </div>

      {/* Bottom floating timeline scrubber */}
      <div className="absolute inset-x-3 bottom-3 rounded-2xl bg-slate-950/82 p-3 text-slate-100 backdrop-blur-md shadow-xl sm:inset-x-auto sm:left-1/2 sm:w-[min(36rem,calc(100%-1.5rem))] sm:-translate-x-1/2">
        {mode === 'conus' ? (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? 'Pause radar animation' : 'Play radar animation'}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-500 text-slate-950 transition-transform hover:scale-105"
            >
              {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            </button>

            <div className="flex-1 min-w-0">
              <div className="relative flex items-center">
                <input
                  type="range"
                  min={0}
                  max={frames.length - 1}
                  step={1}
                  value={frameIdx}
                  onChange={(e) => {
                    setPlaying(false);
                    setFrameIdx(Number(e.target.value));
                  }}
                  aria-label="Radar timeline scrubber"
                  className="ps-range w-full"
                />
              </div>
              <div className="mt-1 flex items-center justify-between text-[10px] font-medium tabular-nums text-slate-400">
                <span>-50m Past</span>
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setFrameIdx(nowFrameIdx);
                  }}
                  className="font-semibold text-sky-400 hover:underline"
                >
                  Now
                </button>
                <span>+3h HRRR Future</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
              aria-label={`Change playback speed, currently ${SPEEDS[speedIdx].label}`}
              className="shrink-0 rounded-lg bg-slate-800/90 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-slate-200 hover:bg-slate-700"
            >
              {SPEEDS[speedIdx].label}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 text-xs">
            <div>
              <span className="font-semibold text-sky-300">Live NOAA MRMS Radar</span>
              <p className="mt-0.5 text-[11px] text-slate-300">
                Real-time radar mosaic for Alaska, Hawaii, and US territories (HRRR future radar is Lower 48 only).
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
