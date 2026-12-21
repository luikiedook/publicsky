import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Cloud, Crosshair, Loader2, Palette, Pause, Play, RefreshCw } from 'lucide-react';
import type {
  ForecastResponse,
  RadarManifestResponse,
  RadarPaletteId,
} from '../../../shared/types';
import { fetchRadarManifest } from '../../lib/api';
import { isTimestampStale, RADAR_STALE_MS } from '../../lib/freshness';
import {
  loadRadarClouds,
  loadRadarPalette,
  saveRadarClouds,
  saveRadarPalette,
} from '../../lib/storage';
import {
  buildClientFallbackManifest,
  ensureCloudTileProtocol,
  findRadarInsertBeforeId,
  getRadarPalette,
  NOAA_MRMS_LEGEND_GRADIENT,
  openFreeMapStyleUrl,
  polishBasemapForRadar,
  RADAR_PALETTES,
  resolveRadarTimeline,
} from './radarTiles';

interface RadarViewProps {
  forecast: ForecastResponse;
  resolvedDark: boolean;
}

const SPEEDS = [
  { label: '0.5×', ms: 900 },
  { label: '1×', ms: 540 },
  { label: '2×', ms: 300 },
];

export function RadarView({ forecast, resolvedDark }: RadarViewProps) {
  const { lat, lon, timezone } = forecast.location;
  const regionKey: 'conus' | 'alaska' | 'hawaii' | 'carib' =
    forecast.radar.mode === 'conus' ? 'conus' : (forecast.radar.mrmsRegion ?? 'hawaii');

  const [manifest, setManifest] = useState<RadarManifestResponse | null>(null);
  const [loadingManifest, setLoadingManifest] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [palette, setPalette] = useState<RadarPaletteId>(() => loadRadarPalette());
  const [paletteMenuOpen, setPaletteMenuOpen] = useState(false);
  const [showClouds, setShowClouds] = useState<boolean>(() => loadRadarClouds());

  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [mapReady, setMapReady] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const mountedRadarIdsRef = useRef<string[]>([]);
  const mountedSatIdsRef = useRef<string[]>([]);
  const activeIdxRef = useRef(frameIdx);
  activeIdxRef.current = frameIdx;
  const activeSatIdRef = useRef<string | null>(null);

  // Fetch unified radar manifest (LibreWXR primary + NOAA MRMS automatic fallback)
  const loadManifest = useCallback(
    async (nocache = false, signal?: AbortSignal) => {
      if (nocache) setRefreshing(true);
      else setLoadingManifest(true);
      try {
        const data = await fetchRadarManifest(regionKey, { nocache, signal });
        if (!signal?.aborted) {
          setManifest(data);
        }
      } catch {
        if (!signal?.aborted) {
          setManifest((prev) => prev ?? buildClientFallbackManifest(regionKey));
        }
      } finally {
        if (!signal?.aborted) {
          setLoadingManifest(false);
          setRefreshing(false);
        }
      }
    },
    [regionKey],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadManifest(false, controller.signal);
    return () => controller.abort();
  }, [loadManifest]);

  // Auto-refresh radar frames if stale when resuming the app or staying on the Radar tab
  useEffect(() => {
    const checkStale = () => {
      if (document.visibilityState !== 'visible') return;
      if (manifest && isTimestampStale(manifest.generatedAt, RADAR_STALE_MS)) {
        void loadManifest(true);
      }
    };
    document.addEventListener('visibilitychange', checkStale);
    const timer = window.setInterval(checkStale, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', checkStale);
      window.clearInterval(timer);
    };
  }, [manifest, loadManifest]);

  const timeline = useMemo(() => {
    const effective = manifest ?? buildClientFallbackManifest(regionKey);
    return resolveRadarTimeline(effective, palette, timezone, resolvedDark);
  }, [manifest, regionKey, palette, timezone, resolvedDark]);

  activeSatIdRef.current = timeline.frames[frameIdx]?.satelliteId ?? null;

  // Reset playhead to "Now" when manifest or location region changes
  useEffect(() => {
    setFrameIdx(timeline.nowIndex);
    setPlaying(timeline.frames.length > 1);
  }, [timeline.nowIndex, timeline.frames.length, regionKey]);

  // 1. Initialize MapLibre GL map (re-initializes only when light/dark basemap changes)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    ensureCloudTileProtocol();
    setMapReady(false);
    mountedRadarIdsRef.current = [];
    mountedSatIdsRef.current = [];

    const map = new maplibregl.Map({
      container: el,
      style: openFreeMapStyleUrl(resolvedDark),
      center: [lon, lat],
      zoom: regionKey === 'conus' ? 6.8 : 6.2,
      minZoom: 3,
      maxZoom: 12,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    const pinEl = document.createElement('div');
    pinEl.style.width = '14px';
    pinEl.style.height = '14px';
    pinEl.style.borderRadius = '999px';
    pinEl.style.backgroundColor = '#38bdf8';
    pinEl.style.border = '2.5px solid #ffffff';
    pinEl.style.boxShadow = '0 0 0 6px rgba(56, 189, 248, 0.28)';
    const marker = new maplibregl.Marker({ element: pinEl }).setLngLat([lon, lat]).addTo(map);
    markerRef.current = marker;

    map.on('load', () => {
      polishBasemapForRadar(map, resolvedDark);
      setMapReady(true);
    });

    mapRef.current = map;

    return () => {
      mountedRadarIdsRef.current = [];
      mountedSatIdsRef.current = [];
      marker.remove();
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedDark]);

  // 2. Smoothly recenter map & pin when active location changes
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (marker) marker.setLngLat([lon, lat]);
    if (map) {
      map.jumpTo({ center: [lon, lat], zoom: regionKey === 'conus' ? 6.8 : 6.2 });
    }
  }, [lat, lon, regionKey]);

  // 3. Mount / update radar frame layers UNDER city labels & state borders
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !manifest) return;

    // Clean up previous radar layers & sources
    for (const id of mountedRadarIdsRef.current) {
      const lyr = `radar-lyr-${id}`;
      const src = `radar-src-${id}`;
      if (map.getLayer(lyr)) map.removeLayer(lyr);
      if (map.getSource(src)) map.removeSource(src);
    }
    mountedRadarIdsRef.current = [];

    const beforeId = findRadarInsertBeforeId(map);
    const activeOpacity = resolvedDark ? 0.8 : 0.74;
    const activeIdx = Math.min(activeIdxRef.current, Math.max(0, timeline.frames.length - 1));

    // Add active frame first so the user sees live precipitation immediately,
    // then mount the rest of the timeline underneath borders & labels.
    const order = [
      activeIdx,
      ...timeline.frames.map((_, i) => i).filter((i) => i !== activeIdx),
    ];

    for (const i of order) {
      const frame = timeline.frames[i];
      if (!frame) continue;
      const srcId = `radar-src-${frame.id}`;
      const lyrId = `radar-lyr-${frame.id}`;

      map.addSource(srcId, {
        type: 'raster',
        tiles: [frame.tileUrl],
        tileSize: frame.tileSize,
      });

      map.addLayer(
        {
          id: lyrId,
          type: 'raster',
          source: srcId,
          paint: {
            'raster-opacity': i === activeIdx ? activeOpacity : 0,
            'raster-opacity-transition': { duration: 180, delay: 0 },
            'raster-fade-duration': 0,
            'raster-resampling': 'linear',
          },
        },
        beforeId,
      );

      mountedRadarIdsRef.current.push(frame.id);
    }
  }, [mapReady, manifest, timeline.frames, resolvedDark]);

  // 4. Mount / remove GOES infrared cloud satellite overlay UNDER radar & labels
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    for (const id of mountedSatIdsRef.current) {
      const lyr = `sat-lyr-${id}`;
      const src = `sat-src-${id}`;
      if (map.getLayer(lyr)) map.removeLayer(lyr);
      if (map.getSource(src)) map.removeSource(src);
    }
    mountedSatIdsRef.current = [];

    if (!showClouds || timeline.satellites.length === 0) return;

    // Insert satellite directly under the lowest radar layer (or under labels if none)
    const firstRadarId = mountedRadarIdsRef.current[0];
    const firstRadarLayer = firstRadarId ? `radar-lyr-${firstRadarId}` : undefined;
    const beforeId =
      firstRadarLayer && map.getLayer(firstRadarLayer)
        ? firstRadarLayer
        : findRadarInsertBeforeId(map);

    const activeSatId = activeSatIdRef.current;
    const satOpacity = resolvedDark ? 0.72 : 0.66;

    for (const sat of timeline.satellites) {
      const srcId = `sat-src-${sat.id}`;
      const lyrId = `sat-lyr-${sat.id}`;

      map.addSource(srcId, {
        type: 'raster',
        tiles: [sat.tileUrl],
        tileSize: 512,
      });

      map.addLayer(
        {
          id: lyrId,
          type: 'raster',
          source: srcId,
          paint: {
            'raster-opacity': sat.id === activeSatId ? satOpacity : 0,
            'raster-opacity-transition': { duration: 220, delay: 0 },
            'raster-fade-duration': 0,
            'raster-resampling': 'linear',
          },
        },
        beforeId,
      );

      mountedSatIdsRef.current.push(sat.id);
    }
  }, [mapReady, showClouds, timeline.satellites, resolvedDark]);

  // 5. Cross-fade active radar & satellite frames cleanly during playback/scrubbing
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const activeOpacity = resolvedDark ? 0.8 : 0.74;
    for (let i = 0; i < timeline.frames.length; i++) {
      const lyrId = `radar-lyr-${timeline.frames[i].id}`;
      if (map.getLayer(lyrId)) {
        map.setPaintProperty(lyrId, 'raster-opacity', i === frameIdx ? activeOpacity : 0);
      }
    }

    if (showClouds && timeline.satellites.length > 0) {
      const currentFrame = timeline.frames[frameIdx];
      const activeSatId = currentFrame?.satelliteId ?? null;
      const baseSatOpacity = resolvedDark ? 0.72 : 0.66;
      const satOpacity = currentFrame?.kind === 'future' ? baseSatOpacity * 0.5 : baseSatOpacity;
      for (const sat of timeline.satellites) {
        const lyrId = `sat-lyr-${sat.id}`;
        if (map.getLayer(lyrId)) {
          map.setPaintProperty(lyrId, 'raster-opacity', sat.id === activeSatId ? satOpacity : 0);
        }
      }
    }
  }, [frameIdx, timeline.frames, timeline.satellites, mapReady, resolvedDark, showClouds]);

  // 6. Animation playback loop
  useEffect(() => {
    if (!playing || timeline.frames.length <= 1 || !mapReady) return;
    const isPauseOnNow = timeline.frames[frameIdx]?.kind === 'now';
    const isEndOfLoop = frameIdx === timeline.frames.length - 1;
    const delay = isEndOfLoop
      ? SPEEDS[speedIdx].ms * 2.1
      : isPauseOnNow
        ? SPEEDS[speedIdx].ms * 1.5
        : SPEEDS[speedIdx].ms;

    const timer = window.setTimeout(() => {
      setFrameIdx((prev) => (prev + 1) % timeline.frames.length);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [playing, frameIdx, timeline.frames, speedIdx, mapReady]);

  const currentFrame = timeline.frames[frameIdx] ?? timeline.frames[0];
  const isLibreWxr = (manifest?.provider ?? 'librewxr') === 'librewxr';
  const activePalette = getRadarPalette(palette);
  const legendGradient = isLibreWxr ? activePalette.legendGradient : NOAA_MRMS_LEGEND_GRADIENT;

  const firstOffsetMin = timeline.frames[0]?.offsetMinutes ?? 0;
  const lastOffsetMin = timeline.frames[timeline.frames.length - 1]?.offsetMinutes ?? 0;
  const nowMarkerPercent =
    timeline.frames.length > 1
      ? (timeline.nowIndex / (timeline.frames.length - 1)) * 100
      : 100;

  const handleRecenter = () => {
    mapRef.current?.flyTo({
      center: [lon, lat],
      zoom: regionKey === 'conus' ? 7 : 6.4,
      duration: 550,
    });
  };

  const handleSelectPalette = (next: RadarPaletteId) => {
    setPalette(next);
    saveRadarPalette(next);
    setPaletteMenuOpen(false);
  };

  const handleToggleClouds = () => {
    setShowClouds((prev) => {
      const next = !prev;
      saveRadarClouds(next);
      return next;
    });
  };

  const kindBadge =
    currentFrame.kind === 'future'
      ? { text: 'FORECAST', bg: 'rgba(139, 92, 246, 0.24)', color: '#c4b5fd' }
      : currentFrame.kind === 'now'
        ? { text: 'LIVE', bg: 'rgba(56, 189, 248, 0.24)', color: '#7dd3fc' }
        : { text: 'PAST', bg: 'rgba(148, 163, 184, 0.22)', color: '#cbd5e1' };

  return (
    <section
      aria-label="Interactive weather radar"
      className="relative flex h-[calc(100dvh-10.5rem)] min-h-[26rem] w-full flex-col overflow-hidden rounded-2xl border"
      style={{ borderColor: 'var(--border-hairline)' }}
    >
      <div
        ref={containerRef}
        className="ps-map-surface h-full w-full"
        onClick={() => {
          if (paletteMenuOpen) setPaletteMenuOpen(false);
        }}
      />

      {/* Top-left floating status & dynamic intensity legend */}
      <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-2">
        <div className="pointer-events-auto inline-flex items-center gap-2 rounded-xl bg-slate-950/80 px-3 py-2 text-xs text-slate-100 backdrop-blur-md shadow-lg">
          <span
            className="rounded-md px-1.5 py-0.5 text-3xs font-bold tracking-wider"
            style={{ backgroundColor: kindBadge.bg, color: kindBadge.color }}
          >
            {kindBadge.text}
          </span>
          <span className="font-semibold tabular-nums">{currentFrame.label}</span>
          {currentFrame.offsetMinutes !== 0 && (
            <span className="text-2xs tabular-nums text-slate-400">
              ({currentFrame.offsetMinutes > 0 ? `+${currentFrame.offsetMinutes}m` : `${currentFrame.offsetMinutes}m`})
            </span>
          )}
          {loadingManifest && (
            <Loader2 size={12} className="animate-spin text-sky-400" aria-hidden="true" />
          )}
        </div>

        {/* Dynamic intensity legend matching active color scheme */}
        <div className="pointer-events-auto rounded-xl bg-slate-950/75 px-3 py-2 text-3xs text-slate-200 backdrop-blur-md">
          <div className="flex items-center gap-2">
            <span className="text-slate-400">Light</span>
            <span
              className="h-2 w-24 rounded-full"
              style={{ background: legendGradient }}
              aria-hidden="true"
            />
            <span className="text-slate-400">Heavy</span>
          </div>
          {isLibreWxr ? (
            <div className="mt-1 flex items-center gap-3 text-3xs text-slate-300">
              <span>{activePalette.label}</span>
              <span className="inline-flex items-center gap-1 text-slate-400">
                <span className="h-2 w-2 rounded-full bg-sky-200" /> Snow/Mix
              </span>
              {showClouds && (
                <span className="inline-flex items-center gap-1 text-sky-300">
                  <Cloud size={10} aria-hidden="true" /> Clouds
                </span>
              )}
            </div>
          ) : (
            <div className="mt-1 text-3xs text-slate-400">Official NOAA MRMS</div>
          )}
        </div>
      </div>

      {/* Top-right quick map action buttons */}
      <div className="absolute right-3 top-24 flex flex-col items-end gap-2">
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
          onClick={() => void loadManifest(true)}
          disabled={refreshing}
          aria-label="Refresh radar frames"
          title="Refresh radar frames"
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950/80 text-slate-100 backdrop-blur-md shadow-md transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />
        </button>

        {isLibreWxr && timeline.satellites.length > 0 && (
          <button
            type="button"
            onClick={handleToggleClouds}
            aria-pressed={showClouds}
            aria-label={showClouds ? 'Hide satellite clouds' : 'Show satellite clouds'}
            title={showClouds ? 'Hide GOES infrared clouds' : 'Show GOES infrared clouds'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl backdrop-blur-md shadow-md transition-colors"
            style={{
              backgroundColor: showClouds ? 'rgba(56, 189, 248, 0.92)' : 'rgba(2, 6, 23, 0.80)',
              color: showClouds ? '#020617' : '#f1f5f9',
            }}
          >
            <Cloud size={16} aria-hidden="true" />
          </button>
        )}

        {isLibreWxr && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setPaletteMenuOpen((open) => !open)}
              aria-expanded={paletteMenuOpen}
              aria-label="Choose radar color palette"
              title="Radar color style"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl backdrop-blur-md shadow-md transition-colors"
              style={{
                backgroundColor: paletteMenuOpen ? 'rgba(56, 189, 248, 0.92)' : 'rgba(2, 6, 23, 0.80)',
                color: paletteMenuOpen ? '#020617' : '#f1f5f9',
              }}
            >
              <Palette size={16} aria-hidden="true" />
            </button>

            {paletteMenuOpen && (
              <div
                role="menu"
                aria-label="Radar color palettes"
                className="absolute right-11 top-0 z-20 flex min-w-[9.5rem] flex-col gap-1 rounded-xl bg-slate-950/92 p-1.5 text-xs text-slate-100 backdrop-blur-md shadow-xl border border-slate-700/60"
              >
                {RADAR_PALETTES.map((opt) => {
                  const active = opt.id === palette;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => handleSelectPalette(opt.id)}
                      className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors"
                      style={{
                        backgroundColor: active ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                        color: active ? '#7dd3fc' : '#e2e8f0',
                      }}
                    >
                      <span className="font-medium">{opt.label}</span>
                      <span
                        className="h-2 w-7 rounded-full shrink-0"
                        style={{ background: opt.legendGradient }}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom floating timeline scrubber */}
      <div className="absolute inset-x-3 bottom-3 rounded-2xl bg-slate-950/84 p-3 text-slate-100 backdrop-blur-md shadow-xl sm:inset-x-auto sm:left-1/2 sm:w-[min(36rem,calc(100%-1.5rem))] sm:-translate-x-1/2">
        {timeline.frames.length > 1 ? (
          <>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                aria-label={playing ? 'Pause radar animation' : 'Play radar animation'}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-500 text-slate-950 transition-transform hover:scale-105"
              >
                {playing ? (
                  <Pause size={16} aria-hidden="true" />
                ) : (
                  <Play size={16} aria-hidden="true" />
                )}
              </button>

              <div className="flex-1 min-w-0">
                <div className="relative flex items-center">
                  {timeline.hasFuture && (
                    <span
                      aria-hidden="true"
                      title="Now"
                      className="pointer-events-none absolute top-1/2 z-0 h-3.5 w-0.5 -translate-y-1/2 rounded-full bg-sky-400/80"
                      style={{ left: `${nowMarkerPercent}%` }}
                    />
                  )}
                  <input
                    type="range"
                    min={0}
                    max={timeline.frames.length - 1}
                    step={1}
                    value={Math.min(frameIdx, timeline.frames.length - 1)}
                    onChange={(e) => {
                      setPlaying(false);
                      setFrameIdx(Number(e.target.value));
                    }}
                    aria-label="Radar timeline scrubber"
                    className="ps-range relative z-10 w-full"
                  />
                </div>
                <div className="mt-1 flex items-center justify-between text-3xs font-medium tabular-nums text-slate-400">
                  <span>{firstOffsetMin < 0 ? `${firstOffsetMin}m Past` : 'Past'}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      setFrameIdx(timeline.nowIndex);
                    }}
                    className="font-semibold text-sky-400 hover:underline"
                  >
                    Now
                  </button>
                  <span>
                    {timeline.hasFuture && lastOffsetMin > 0
                      ? `+${lastOffsetMin}m Forecast`
                      : 'Live'}
                  </span>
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
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-3xs text-slate-400">
              <span>
                {isLibreWxr ? 'Smooth radar via LibreWXR · NOAA MRMS' : 'NOAA OpenGeo MRMS'}
              </span>
              <span>
                {timeline.hasFuture ? 'Past + 1h Nowcast' : 'Quality-Controlled Radar'}
              </span>
            </div>
          </>
        ) : (
          <div className="flex items-center justify-between gap-3 text-xs">
            <div>
              <span className="font-semibold text-sky-300">Live NOAA MRMS Radar</span>
              <p className="mt-0.5 text-2xs text-slate-300">
                Real-time quality-controlled US radar mosaic.
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
