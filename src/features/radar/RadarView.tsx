import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  ArrowUp,
  Cloud,
  Crosshair,
  Loader2,
  Palette,
  Pause,
  Play,
  Radar,
  RefreshCw,
  Share2,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import type {
  ForecastResponse,
  LightningFlash,
  RadarManifestResponse,
  RadarMapMode,
  RadarPaletteId,
  UnitSystem,
  WindFieldBounds,
  WindFieldResponse,
} from '../../../shared/types';
import { compassDirection } from '../../../shared/weatherCodes';
import { fetchLightning, fetchRadarManifest, fetchWindField } from '../../lib/api';
import { formatWind } from '../../lib/format';
import { isTimestampStale, RADAR_STALE_MS } from '../../lib/freshness';
import {
  loadRadarClouds,
  loadRadarLightning,
  loadRadarMode,
  loadRadarPalette,
  saveRadarClouds,
  saveRadarLightning,
  saveRadarMode,
  saveRadarPalette,
} from '../../lib/storage';
import {
  buildLightningGeoJson,
  findNearestLightning,
  formatLightningAge,
  formatLightningDistance,
  NOWCOAST_LIGHTNING_DENSITY_TILE_URL,
} from './lightningHelpers';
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
import {
  computeParityLayerState,
  doesFieldCoverViewport,
  formatInterpolatedWindTime,
  formatSpeedNumber,
  getWindLegendTicks,
  renderWindHeatmapDataUrl,
  sampleWindAtTime,
  WIND_LEGEND_GRADIENT,
  windSpeedToCssColor,
} from './windFieldMath';
import { WindStreamlinesCanvas } from './WindStreamlinesCanvas';
import type { RadarSnapshotInput } from '../share/shareCardRenderer';

interface RadarViewProps {
  forecast: ForecastResponse;
  units: UnitSystem;
  resolvedDark: boolean;
  onShareRadar?: (snapshot: RadarSnapshotInput) => void;
}

const SPEEDS = [
  { label: '0.5×', ms: 900 },
  { label: '1×', ms: 540 },
  { label: '2×', ms: 300 },
];

const WIND_SPEEDS = [
  { label: '0.5×', hoursPerSec: 1.25 },
  { label: '1×', hoursPerSec: 2.5 },
  { label: '2×', hoursPerSec: 5.0 },
];

const WIND_STALE_MS = 20 * 60_000;
const WIND_SRC_A = 'ps-wind-heatmap-src-a';
const WIND_LYR_A = 'ps-wind-heatmap-lyr-a';
const WIND_SRC_B = 'ps-wind-heatmap-src-b';
const WIND_LYR_B = 'ps-wind-heatmap-lyr-b';
const WIND_END_HOLD_MS = 650;
const LIGHTNING_POLL_MS = 45_000;
const NLDN_SRC_ID = 'ps-nldn-density-src';
const NLDN_LYR_ID = 'ps-nldn-density-lyr';
const GLM_SRC_ID = 'ps-glm-flashes-src';
const GLM_GLOW_LYR_ID = 'ps-glm-flashes-glow-lyr';
const GLM_CORE_LYR_ID = 'ps-glm-flashes-core-lyr';

function getMapViewportBounds(map: maplibregl.Map): WindFieldBounds {
  const b = map.getBounds();
  return {
    south: b.getSouth(),
    west: b.getWest(),
    north: b.getNorth(),
    east: b.getEast(),
  };
}

export function RadarView({ forecast, units, resolvedDark, onShareRadar }: RadarViewProps) {
  const { lat, lon, timezone } = forecast.location;
  const regionKey: 'conus' | 'alaska' | 'hawaii' | 'carib' =
    forecast.radar.mode === 'conus' ? 'conus' : (forecast.radar.mrmsRegion ?? 'hawaii');

  const [mapMode, setMapMode] = useState<RadarMapMode>(() => loadRadarMode());

  // Precipitation radar state
  const [manifest, setManifest] = useState<RadarManifestResponse | null>(null);
  const [loadingManifest, setLoadingManifest] = useState(true);
  const [refreshingRadar, setRefreshingRadar] = useState(false);
  const [palette, setPalette] = useState<RadarPaletteId>(() => loadRadarPalette());
  const [paletteMenuOpen, setPaletteMenuOpen] = useState(false);
  const [showClouds, setShowClouds] = useState<boolean>(() => loadRadarClouds());
  const [showLightning, setShowLightning] = useState<boolean>(() => loadRadarLightning());
  const [lightningFlashes, setLightningFlashes] = useState<LightningFlash[]>([]);
  const [lightningUpdatedAtSec, setLightningUpdatedAtSec] = useState<number>(() =>
    Math.floor(Date.now() / 1000),
  );
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speedIdx, setSpeedIdx] = useState(1);

  // Wind view state (continuous fractional playhead 0..24h for liquid 60fps playback)
  const [windField, setWindField] = useState<WindFieldResponse | null>(null);
  const [loadingWind, setLoadingWind] = useState(false);
  const [windError, setWindError] = useState<string | null>(null);
  const [windPlayPos, setWindPlayPos] = useState(0);
  const [windPlaying, setWindPlaying] = useState(false);
  const [windSpeedIdx, setWindSpeedIdx] = useState(1);
  const [inspectedPoint, setInspectedPoint] = useState<{ lat: number; lon: number } | null>(null);

  const [mapReady, setMapReady] = useState(false);

  const sectionRef = useRef<HTMLElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const inspectMarkerRef = useRef<maplibregl.Marker | null>(null);
  const mountedRadarIdsRef = useRef<string[]>([]);
  const mountedSatIdsRef = useRef<string[]>([]);

  // Ping-pong GPU heatmap texture cache & loaded-key tracking (zero-flicker hour transitions)
  const heatmapCacheRef = useRef<Map<string, string>>(new Map());
  const loadedHeatmapKeyARef = useRef<string | null>(null);
  const loadedHeatmapKeyBRef = useRef<string | null>(null);

  const windAbortRef = useRef<AbortController | null>(null);
  const lightningAbortRef = useRef<AbortController | null>(null);
  const windFieldRef = useRef<WindFieldResponse | null>(null);
  windFieldRef.current = windField;
  const windPlayPosRef = useRef<number>(windPlayPos);
  const mapModeRef = useRef<RadarMapMode>(mapMode);
  mapModeRef.current = mapMode;
  const resolvedDarkRef = useRef<boolean>(resolvedDark);
  resolvedDarkRef.current = resolvedDark;
  const mapReadyRef = useRef<boolean>(false);
  mapReadyRef.current = mapReady;
  const activeIdxRef = useRef(frameIdx);
  activeIdxRef.current = frameIdx;
  const activeSatIdRef = useRef<string | null>(null);

  // Imperatively sync dual ping-pong MapLibre heatmap layers at 60fps without React overhead
  const syncWindHeatmapGpu = useCallback(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;

    const field = windFieldRef.current;
    const isWind = mapModeRef.current === 'wind';
    const dark = resolvedDarkRef.current;

    if (!isWind || !field || field.frames.length === 0) {
      if (map.getLayer(WIND_LYR_A)) map.setPaintProperty(WIND_LYR_A, 'raster-opacity', 0);
      if (map.getLayer(WIND_LYR_B)) map.setPaintProperty(WIND_LYR_B, 'raster-opacity', 0);
      return;
    }

    const { south, west, north, east } = field.bounds;
    const targetOpacity = dark ? 0.66 : 0.56;
    const { evenIdx, oddIdx, opacityA, opacityB } = computeParityLayerState(
      windPlayPosRef.current,
      field.frames.length,
      targetOpacity,
    );

    const getFrameTexture = (idx: number): { key: string; url: string } | null => {
      const key = `${field.generatedAt}:${south},${west},${north},${east}:${idx}:${dark ? 'd' : 'l'}`;
      let url = heatmapCacheRef.current.get(key);
      if (!url) {
        const rendered = renderWindHeatmapDataUrl(field, idx, dark, 224, 224);
        if (!rendered) return null;
        url = rendered;
        heatmapCacheRef.current.set(key, url);
        if (heatmapCacheRef.current.size > 32) {
          const oldest = heatmapCacheRef.current.keys().next().value;
          if (oldest) heatmapCacheRef.current.delete(oldest);
        }
      }
      return { key, url };
    };

    const texA = getFrameTexture(evenIdx);
    const texB = getFrameTexture(oddIdx);
    if (!texA || !texB) return;

    const coordinates: [[number, number], [number, number], [number, number], [number, number]] = [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
    ];

    const beforeId = findRadarInsertBeforeId(map);

    const upsertLayer = (
      srcId: string,
      lyrId: string,
      tex: { key: string; url: string },
      loadedRef: React.MutableRefObject<string | null>,
      opacity: number,
    ) => {
      const existingSrc = map.getSource(srcId) as maplibregl.ImageSource | undefined;
      if (!existingSrc) {
        map.addSource(srcId, { type: 'image', url: tex.url, coordinates });
        map.addLayer(
          {
            id: lyrId,
            type: 'raster',
            source: srcId,
            paint: {
              'raster-opacity': opacity,
              'raster-opacity-transition': { duration: 0, delay: 0 },
              'raster-fade-duration': 0,
              'raster-resampling': 'linear',
            },
          },
          beforeId,
        );
        loadedRef.current = tex.key;
      } else {
        if (loadedRef.current !== tex.key) {
          existingSrc.updateImage({ url: tex.url, coordinates });
          loadedRef.current = tex.key;
        }
        if (map.getLayer(lyrId)) {
          map.setPaintProperty(lyrId, 'raster-opacity', opacity);
        }
      }
    };

    // Layer A (even hours) always sits directly underneath Layer B (odd hours), both beneath borders/labels
    upsertLayer(WIND_SRC_A, WIND_LYR_A, texA, loadedHeatmapKeyARef, opacityA);
    upsertLayer(WIND_SRC_B, WIND_LYR_B, texB, loadedHeatmapKeyBRef, opacityB);
  }, []);

  // Fetch unified radar manifest (LibreWXR primary + NOAA MRMS automatic fallback)
  const loadManifest = useCallback(
    async (nocache = false, signal?: AbortSignal) => {
      if (nocache) setRefreshingRadar(true);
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
          setRefreshingRadar(false);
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

  // Fetch live NOAA GOES-19/18 GLM individual lightning flashes when Lightning is toggled ON
  const loadLightning = useCallback(
    async (signal?: AbortSignal): Promise<number> => {
      try {
        const data = await fetchLightning(regionKey, lat, lon, { signal });
        if (!signal?.aborted) {
          setLightningFlashes(data.flashes);
          setLightningUpdatedAtSec(Math.floor(Date.now() / 1000));
          return data.pendingGranules;
        }
      } catch {
        // Keep existing flashes + nowCOAST NLDN density fallback intact on transient errors
      }
      return 0;
    },
    [regionKey, lat, lon],
  );

  useEffect(() => {
    if (!showLightning || mapMode !== 'radar') {
      lightningAbortRef.current?.abort();
      return;
    }

    let cancelled = false;
    let backfillTimer: number | null = null;
    let backfillSteps = 0;

    const runFetch = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      lightningAbortRef.current?.abort();
      const controller = new AbortController();
      lightningAbortRef.current = controller;
      const pending = await loadLightning(controller.signal);
      if (!cancelled && pending > 0 && backfillSteps < 3) {
        backfillSteps += 1;
        backfillTimer = window.setTimeout(() => {
          void runFetch();
        }, 350);
      }
    };

    void runFetch();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        backfillSteps = 0;
        void runFetch();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const pollId = window.setInterval(() => {
      backfillSteps = 0;
      void runFetch();
    }, LIGHTNING_POLL_MS);

    return () => {
      cancelled = true;
      if (backfillTimer !== null) window.clearTimeout(backfillTimer);
      lightningAbortRef.current?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(pollId);
    };
  }, [showLightning, mapMode, loadLightning]);

  // Fetch regional 10m wind field for the current map viewport
  const loadWindForViewport = useCallback(async (nocache = false) => {
    const map = mapRef.current;
    if (!map) return;

    const viewBounds = getMapViewportBounds(map);
    if (!nocache && doesFieldCoverViewport(windFieldRef.current, viewBounds)) {
      return;
    }

    windAbortRef.current?.abort();
    const controller = new AbortController();
    windAbortRef.current = controller;
    setLoadingWind(true);
    setWindError(null);

    try {
      const data = await fetchWindField(viewBounds, {
        nocache,
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        setWindField(data);
        const clamped = Math.min(windPlayPosRef.current, Math.max(0, data.frames.length - 1));
        windPlayPosRef.current = clamped;
        setWindPlayPos(clamped);
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (!controller.signal.aborted && !windFieldRef.current) {
        setWindError('Wind data temporarily unavailable.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoadingWind(false);
      }
    }
  }, []);

  // Auto-refresh stale radar or wind data when resuming the app
  useEffect(() => {
    const checkStale = () => {
      if (document.visibilityState !== 'visible') return;
      if (mapModeRef.current === 'radar') {
        if (manifest && isTimestampStale(manifest.generatedAt, RADAR_STALE_MS)) {
          void loadManifest(true);
        }
      } else if (
        windFieldRef.current &&
        isTimestampStale(windFieldRef.current.generatedAt, WIND_STALE_MS)
      ) {
        void loadWindForViewport(true);
      }
    };
    document.addEventListener('visibilitychange', checkStale);
    const timer = window.setInterval(checkStale, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', checkStale);
      window.clearInterval(timer);
    };
  }, [manifest, loadManifest, loadWindForViewport]);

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
    heatmapCacheRef.current.clear();
    loadedHeatmapKeyARef.current = null;
    loadedHeatmapKeyBRef.current = null;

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
      windAbortRef.current?.abort();
      lightningAbortRef.current?.abort();
      mountedRadarIdsRef.current = [];
      mountedSatIdsRef.current = [];
      loadedHeatmapKeyARef.current = null;
      loadedHeatmapKeyBRef.current = null;
      inspectMarkerRef.current?.remove();
      inspectMarkerRef.current = null;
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
    setInspectedPoint(null);
    if (marker) marker.setLngLat([lon, lat]);
    if (map) {
      map.jumpTo({ center: [lon, lat], zoom: regionKey === 'conus' ? 6.8 : 6.2 });
      if (mapModeRef.current === 'wind') {
        void loadWindForViewport(false);
      }
    }
  }, [lat, lon, regionKey, loadWindForViewport]);

  // 3. Mount / update radar frame layers UNDER city labels & state borders
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !manifest) return;

    for (const id of mountedRadarIdsRef.current) {
      const lyr = `radar-lyr-${id}`;
      const src = `radar-src-${id}`;
      if (map.getLayer(lyr)) map.removeLayer(lyr);
      if (map.getSource(src)) map.removeSource(src);
    }
    mountedRadarIdsRef.current = [];

    const beforeId = map.getLayer(NLDN_LYR_ID)
      ? NLDN_LYR_ID
      : map.getLayer(GLM_GLOW_LYR_ID)
        ? GLM_GLOW_LYR_ID
        : findRadarInsertBeforeId(map);
    const activeOpacity = mapModeRef.current === 'radar' ? (resolvedDark ? 0.8 : 0.74) : 0;
    const activeIdx = Math.min(activeIdxRef.current, Math.max(0, timeline.frames.length - 1));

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
            'raster-opacity-transition': { duration: 200, delay: 0 },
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

    const firstRadarId = mountedRadarIdsRef.current[0];
    const firstRadarLayer = firstRadarId ? `radar-lyr-${firstRadarId}` : undefined;
    const beforeId =
      firstRadarLayer && map.getLayer(firstRadarLayer)
        ? firstRadarLayer
        : findRadarInsertBeforeId(map);

    const activeSatId = activeSatIdRef.current;
    const satOpacity = mapModeRef.current === 'radar' ? (resolvedDark ? 0.72 : 0.66) : 0;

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

  // 5. Cross-fade active radar & satellite frames (and hide smoothly when Wind mode is active)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const showRadar = mapMode === 'radar';
    const activeOpacity = showRadar ? (resolvedDark ? 0.8 : 0.74) : 0;

    for (let i = 0; i < timeline.frames.length; i++) {
      const lyrId = `radar-lyr-${timeline.frames[i].id}`;
      if (map.getLayer(lyrId)) {
        map.setPaintProperty(lyrId, 'raster-opacity', i === frameIdx ? activeOpacity : 0);
      }
    }

    if (showClouds && timeline.satellites.length > 0) {
      const currentFrame = timeline.frames[frameIdx];
      const activeSatId = currentFrame?.satelliteId ?? null;
      const baseSatOpacity = showRadar ? (resolvedDark ? 0.72 : 0.66) : 0;
      const satOpacity = currentFrame?.kind === 'future' ? baseSatOpacity * 0.5 : baseSatOpacity;
      for (const sat of timeline.satellites) {
        const lyrId = `sat-lyr-${sat.id}`;
        if (map.getLayer(lyrId)) {
          map.setPaintProperty(lyrId, 'raster-opacity', sat.id === activeSatId ? satOpacity : 0);
        }
      }
    }
  }, [mapMode, frameIdx, timeline.frames, timeline.satellites, mapReady, resolvedDark, showClouds]);

  // 6. Load & keep wind field synced with viewport pans/zooms when in Wind mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || mapMode !== 'wind') return;

    void loadWindForViewport(false);

    let debounceTimer: number | null = null;
    const onMoveEnd = () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        void loadWindForViewport(false);
      }, 340);
    };

    const onMapClick = (e: maplibregl.MapMouseEvent) => {
      setInspectedPoint({
        lat: Number(e.lngLat.lat.toFixed(4)),
        lon: Number(e.lngLat.lng.toFixed(4)),
      });
    };

    map.on('moveend', onMoveEnd);
    map.on('click', onMapClick);

    return () => {
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      map.off('moveend', onMoveEnd);
      map.off('click', onMapClick);
    };
  }, [mapReady, mapMode, loadWindForViewport]);

  // 6b. Mount / remove dual NOAA lightning layers (nowCOAST NLDN density + GOES GLM flashes)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const removeLightningLayers = () => {
      if (map.getLayer(GLM_CORE_LYR_ID)) map.removeLayer(GLM_CORE_LYR_ID);
      if (map.getLayer(GLM_GLOW_LYR_ID)) map.removeLayer(GLM_GLOW_LYR_ID);
      if (map.getSource(GLM_SRC_ID)) map.removeSource(GLM_SRC_ID);
      if (map.getLayer(NLDN_LYR_ID)) map.removeLayer(NLDN_LYR_ID);
      if (map.getSource(NLDN_SRC_ID)) map.removeSource(NLDN_SRC_ID);
    };

    // Completely unmount when user toggles lightning OFF (zero tile fetches or GPU layers)
    if (!showLightning) {
      removeLightningLayers();
      return;
    }

    const visibleNow = mapMode === 'radar';
    const beforeId = findRadarInsertBeforeId(map);
    const nldnOpacity = visibleNow ? (resolvedDark ? 0.44 : 0.36) : 0;

    if (!map.getSource(NLDN_SRC_ID)) {
      map.addSource(NLDN_SRC_ID, {
        type: 'raster',
        tiles: [NOWCOAST_LIGHTNING_DENSITY_TILE_URL],
        tileSize: 512,
      });
    }
    if (!map.getLayer(NLDN_LYR_ID)) {
      map.addLayer(
        {
          id: NLDN_LYR_ID,
          type: 'raster',
          source: NLDN_SRC_ID,
          paint: {
            'raster-opacity': nldnOpacity,
            'raster-opacity-transition': { duration: 220, delay: 0 },
            'raster-fade-duration': 0,
            'raster-resampling': 'linear',
          },
        },
        beforeId,
      );
    } else {
      map.setPaintProperty(NLDN_LYR_ID, 'raster-opacity', nldnOpacity);
    }

    const geojson = buildLightningGeoJson(lightningFlashes, lightningUpdatedAtSec);
    const existingGlmSrc = map.getSource(GLM_SRC_ID) as maplibregl.GeoJSONSource | undefined;
    if (!existingGlmSrc) {
      map.addSource(GLM_SRC_ID, {
        type: 'geojson',
        data: geojson,
      });
    } else {
      existingGlmSrc.setData(geojson);
    }

    const visibility: 'visible' | 'none' = visibleNow ? 'visible' : 'none';

    if (!map.getLayer(GLM_GLOW_LYR_ID)) {
      map.addLayer(
        {
          id: GLM_GLOW_LYR_ID,
          type: 'circle',
          source: GLM_SRC_ID,
          layout: { visibility },
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['get', 'ageMin'], 0, 10.5, 4, 6.5, 10, 0],
            'circle-color': '#fde047',
            'circle-blur': 0.85,
            'circle-opacity': ['interpolate', ['linear'], ['get', 'ageMin'], 0, 0.48, 4, 0.16, 10, 0],
          },
        },
        beforeId,
      );
    } else {
      map.setLayoutProperty(GLM_GLOW_LYR_ID, 'visibility', visibility);
    }

    if (!map.getLayer(GLM_CORE_LYR_ID)) {
      map.addLayer(
        {
          id: GLM_CORE_LYR_ID,
          type: 'circle',
          source: GLM_SRC_ID,
          layout: { visibility },
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['get', 'ageMin'], 0, 3.8, 3, 3.1, 10, 2.3],
            'circle-color': [
              'interpolate',
              ['linear'],
              ['get', 'ageMin'],
              0,
              '#fef9c3',
              2,
              '#facc15',
              6,
              '#f59e0b',
              10,
              '#ea580c',
            ],
            'circle-stroke-width': 1,
            'circle-stroke-color': resolvedDark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(120, 53, 15, 0.65)',
            'circle-opacity': ['interpolate', ['linear'], ['get', 'ageMin'], 0, 0.96, 5, 0.78, 10, 0.45],
          },
        },
        beforeId,
      );
    } else {
      map.setLayoutProperty(GLM_CORE_LYR_ID, 'visibility', visibility);
    }
  }, [mapReady, showLightning, mapMode, resolvedDark, lightningFlashes, lightningUpdatedAtSec]);

  // 7. Sync dual-layer wind heatmap whenever mode, field, theme, or paused scrub position changes
  useEffect(() => {
    if (!mapReady) return;
    syncWindHeatmapGpu();
  }, [mapReady, mapMode, windField, windPlayPos, resolvedDark, syncWindHeatmapGpu]);

  // 8. Manage subtle tapped inspection ring marker on Wind map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || mapMode !== 'wind' || !inspectedPoint) {
      inspectMarkerRef.current?.remove();
      inspectMarkerRef.current = null;
      return;
    }

    if (!inspectMarkerRef.current) {
      const el = document.createElement('div');
      el.style.width = '14px';
      el.style.height = '14px';
      el.style.borderRadius = '999px';
      el.style.backgroundColor = 'rgba(255, 255, 255, 0.92)';
      el.style.border = '2.5px solid #020617';
      el.style.boxShadow = '0 0 0 5px rgba(255, 255, 255, 0.28)';
      inspectMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([inspectedPoint.lon, inspectedPoint.lat])
        .addTo(map);
    } else {
      inspectMarkerRef.current.setLngLat([inspectedPoint.lon, inspectedPoint.lat]);
    }
  }, [mapReady, mapMode, inspectedPoint]);

  // 9. Radar animation playback loop (paused automatically while in Wind mode)
  useEffect(() => {
    if (mapMode !== 'radar' || !playing || timeline.frames.length <= 1 || !mapReady) return;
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
  }, [mapMode, playing, frameIdx, timeline.frames, speedIdx, mapReady]);

  // 10. Continuous 60fps Wind forecast playback (glides GPU heatmap & streamlines in 1:1 lock)
  useEffect(() => {
    if (mapMode !== 'wind' || !windPlaying || !windField || windField.frames.length <= 1 || !mapReady) {
      return;
    }

    const maxIdx = windField.frames.length - 1;
    const hoursPerSec = WIND_SPEEDS[windSpeedIdx].hoursPerSec;
    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSyncTs = 0;
    let endHoldRemainingMs = 0;

    const tick = (nowTs: number) => {
      rafId = window.requestAnimationFrame(tick);

      if (document.visibilityState !== 'visible') {
        lastTs = nowTs;
        return;
      }

      const dtMs = Math.min(50, Math.max(4, nowTs - lastTs));
      lastTs = nowTs;

      if (endHoldRemainingMs > 0) {
        endHoldRemainingMs -= dtMs;
        if (endHoldRemainingMs <= 0) {
          windPlayPosRef.current = 0;
          syncWindHeatmapGpu();
          setWindPlayPos(0);
          lastUiSyncTs = nowTs;
        }
        return;
      }

      let nextPos = windPlayPosRef.current + (dtMs / 1000) * hoursPerSec;
      if (nextPos >= maxIdx) {
        nextPos = maxIdx;
        endHoldRemainingMs = WIND_END_HOLD_MS;
      }

      windPlayPosRef.current = nextPos;
      // Update GPU cross-fade every frame at 60fps; streamline canvas reads windPlayPosRef directly
      syncWindHeatmapGpu();

      // Throttle React slider/clock/arrow UI updates to ~18fps for fluid UI & minimal CPU
      if (nowTs - lastUiSyncTs >= 55 || nextPos === maxIdx) {
        lastUiSyncTs = nowTs;
        setWindPlayPos(nextPos);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [mapMode, windPlaying, windField, windSpeedIdx, mapReady, syncWindHeatmapGpu]);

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

  const targetPoint = inspectedPoint ?? { lat, lon };
  const sampledWind = useMemo(() => {
    if (!windField || windField.frames.length === 0) return null;
    return sampleWindAtTime(windField, windPlayPos, targetPoint.lat, targetPoint.lon, 'bilinear');
  }, [windField, windPlayPos, targetPoint.lat, targetPoint.lon]);

  // Fallback to active city's live wind while the first grid loads (~250ms) so UI never flashes empty
  const displayWind = useMemo(() => {
    if (sampledWind) {
      return {
        speedMph: sampledWind.speedMph,
        gustMph: sampledWind.gustMph,
        fromDeg: sampledWind.fromDeg,
      };
    }
    if (!inspectedPoint && windPlayPos < 0.05) {
      return {
        speedMph: forecast.current.windSpeedMph,
        gustMph: forecast.current.windGustMph ?? forecast.current.windSpeedMph,
        fromDeg: forecast.current.windDirDeg ?? 0,
      };
    }
    return null;
  }, [
    sampledWind,
    inspectedPoint,
    windPlayPos,
    forecast.current.windSpeedMph,
    forecast.current.windGustMph,
    forecast.current.windDirDeg,
  ]);

  const windLegendTicks = useMemo(() => getWindLegendTicks(units), [units]);

  const nearestLightning = useMemo(() => {
    if (!showLightning || lightningFlashes.length === 0) return null;
    return findNearestLightning(lightningFlashes, lat, lon, lightningUpdatedAtSec, 35);
  }, [showLightning, lightningFlashes, lat, lon, lightningUpdatedAtSec]);

  const handleSelectMode = (next: RadarMapMode) => {
    setMapMode(next);
    saveRadarMode(next);
    setPaletteMenuOpen(false);
    if (next === 'radar') {
      setWindPlaying(false);
      setInspectedPoint(null);
    }
  };

  const handleScrubWind = (nextPos: number) => {
    setWindPlaying(false);
    windPlayPosRef.current = nextPos;
    setWindPlayPos(nextPos);
    syncWindHeatmapGpu();
  };

  const handleRecenter = () => {
    mapRef.current?.flyTo({
      center: [lon, lat],
      zoom: regionKey === 'conus' ? 7 : 6.4,
      duration: 550,
    });
  };

  const handleRefresh = () => {
    if (mapMode === 'wind') {
      void loadWindForViewport(true);
    } else {
      void loadManifest(true);
      if (showLightning) {
        void loadLightning();
      }
    }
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

  const handleToggleLightning = () => {
    setShowLightning((prev) => {
      const next = !prev;
      saveRadarLightning(next);
      return next;
    });
  };

  const kindBadge =
    currentFrame.kind === 'future'
      ? { text: 'FORECAST', bg: 'rgba(139, 92, 246, 0.24)', color: '#c4b5fd' }
      : currentFrame.kind === 'now'
        ? { text: 'LIVE', bg: 'rgba(56, 189, 248, 0.24)', color: '#7dd3fc' }
        : { text: 'PAST', bg: 'rgba(148, 163, 184, 0.22)', color: '#cbd5e1' };

  const windFrameLabel = formatInterpolatedWindTime(windField, windPlayPos, timezone);
  const roundedWindHours = Math.round(windPlayPos);
  const isWindLive = windPlayPos < 0.1;
  const isBusyRefreshing = mapMode === 'wind' ? loadingWind : refreshingRadar;
  const showGusts =
    displayWind !== null && displayWind.gustMph - displayWind.speedMph >= 3;

  const handleShareSnapshot = () => {
    const map = mapRef.current;
    if (!map || !onShareRadar) return;
    const frameLabel =
      mapMode === 'wind'
        ? windFrameLabel
        : currentFrame.offsetMinutes === 0
          ? `${currentFrame.label} (Live)`
          : `${currentFrame.label} (${currentFrame.offsetMinutes > 0 ? `+${currentFrame.offsetMinutes}m` : `${currentFrame.offsetMinutes}m`})`;
    const lightningSummary = nearestLightning
      ? `Lightning ${formatLightningDistance(nearestLightning.distanceMiles, units)} ${nearestLightning.compass}`
      : null;

    map.once('render', () => {
      const overlayCanvas =
        mapMode === 'wind'
          ? (sectionRef.current?.querySelector<HTMLCanvasElement>(
              'canvas:not(.maplibregl-canvas)',
            ) ?? null)
          : null;
      const pin = map.project([lon, lat]);
      onShareRadar({
        mapCanvas: map.getCanvas(),
        overlayCanvas,
        pinScreenPos: { x: pin.x, y: pin.y },
        forecast,
        units,
        mapMode,
        frameLabel,
        lightningSummary,
      });
    });
    map.triggerRepaint();
  };

  return (
    <section
      ref={sectionRef}
      aria-label={mapMode === 'wind' ? 'Interactive animated wind map' : 'Interactive weather radar'}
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

      {/* Silky animated Windy.com-style particle streamlines */}
      <WindStreamlinesCanvas
        map={mapReady ? mapRef.current : null}
        active={mapReady && mapMode === 'wind'}
        field={windField}
        playPosRef={windPlayPosRef}
        playPosSnapshot={windPlayPos}
        resolvedDark={resolvedDark}
      />

      {/* Top-left floating mode switcher & clean contextual status */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-4.5rem)] flex-col items-start gap-2">
        {/* Sleek Radar | Wind segmented switcher */}
        <div
          role="tablist"
          aria-label="Map layer mode"
          className="pointer-events-auto inline-flex items-center rounded-xl border border-white/10 bg-slate-950/82 p-1 text-xs text-slate-200 backdrop-blur-md shadow-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mapMode === 'radar'}
            onClick={() => handleSelectMode('radar')}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-colors"
            style={{
              backgroundColor: mapMode === 'radar' ? 'rgba(56, 189, 248, 0.24)' : 'transparent',
              color: mapMode === 'radar' ? '#7dd3fc' : '#cbd5e1',
            }}
          >
            <Radar size={13} aria-hidden="true" />
            <span>Radar</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mapMode === 'wind'}
            onClick={() => handleSelectMode('wind')}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition-colors"
            style={{
              backgroundColor: mapMode === 'wind' ? 'rgba(16, 185, 129, 0.24)' : 'transparent',
              color: mapMode === 'wind' ? '#6ee7b7' : '#cbd5e1',
            }}
          >
            <Wind size={13} aria-hidden="true" />
            <span>Wind</span>
          </button>
        </div>

        {mapMode === 'radar' ? (
          <>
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
                  (
                  {currentFrame.offsetMinutes > 0
                    ? `+${currentFrame.offsetMinutes}m`
                    : `${currentFrame.offsetMinutes}m`}
                  )
                </span>
              )}
              {loadingManifest && (
                <Loader2 size={12} className="animate-spin text-sky-400" aria-hidden="true" />
              )}
            </div>

            {/* Dynamic precipitation intensity legend */}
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
                  {showLightning && (
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <Zap size={10} aria-hidden="true" /> Lightning
                    </span>
                  )}
                </div>
              ) : (
                <div className="mt-1 flex items-center gap-3 text-3xs text-slate-400">
                  <span>Official NOAA MRMS</span>
                  {showLightning && (
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <Zap size={10} aria-hidden="true" /> Lightning
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Auto-appearing nearby lightning proximity pill (hidden when skies are quiet) */}
            {nearestLightning && (
              <div
                role="status"
                className="pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border border-amber-400/35 bg-slate-950/85 px-3 py-1.5 text-2xs font-medium text-amber-200 backdrop-blur-md shadow-lg"
              >
                <Zap size={12} className="shrink-0 text-amber-400" fill="currentColor" aria-hidden="true" />
                <span className="tabular-nums">
                  Lightning {formatLightningDistance(nearestLightning.distanceMiles, units)}{' '}
                  {nearestLightning.compass}
                </span>
                <span className="text-amber-300/75">· {formatLightningAge(nearestLightning.ageSec)}</span>
              </div>
            )}
          </>
        ) : (
          /* Minimal, airy single-pill live Wind readout (tap anywhere on map to inspect) */
          <div className="pointer-events-auto inline-flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/80 px-3 py-2 text-xs text-slate-100 backdrop-blur-md shadow-lg">
            <span
              className="rounded-md px-1.5 py-0.5 text-3xs font-bold tracking-wider tabular-nums"
              style={
                isWindLive
                  ? { backgroundColor: 'rgba(16, 185, 129, 0.24)', color: '#6ee7b7' }
                  : { backgroundColor: 'rgba(139, 92, 246, 0.24)', color: '#c4b5fd' }
              }
            >
              {isWindLive ? 'LIVE' : `+${Math.max(1, roundedWindHours)}H`}
            </span>

            {displayWind ? (
              <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
                <span
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full"
                  style={{ backgroundColor: windSpeedToCssColor(displayWind.speedMph) }}
                  aria-hidden="true"
                >
                  <ArrowUp
                    size={10}
                    strokeWidth={2.75}
                    className="text-slate-950"
                    style={{
                      transform: `rotate(${Math.round((displayWind.fromDeg + 180) % 360)}deg)`,
                    }}
                  />
                </span>
                <span>{formatWind(displayWind.speedMph, units)}</span>
                {displayWind.speedMph >= 1 && (
                  <span className="text-2xs font-medium text-slate-300">
                    {compassDirection(displayWind.fromDeg)}
                  </span>
                )}
                {showGusts && (
                  <span className="text-2xs font-normal text-slate-400">
                    · Gusts {formatSpeedNumber(displayWind.gustMph, units)}
                  </span>
                )}
              </span>
            ) : windError ? (
              <span className="text-2xs text-rose-300">{windError}</span>
            ) : (
              <span className="text-2xs text-slate-300">Loading wind…</span>
            )}

            {inspectedPoint && (
              <button
                type="button"
                onClick={() => setInspectedPoint(null)}
                aria-label="Clear inspected map pin"
                title="Back to active location"
                className="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/10 text-slate-300 transition-colors hover:bg-white/20"
              >
                <X size={11} aria-hidden="true" />
              </button>
            )}

            {loadingWind && (
              <Loader2 size={12} className="animate-spin text-emerald-400" aria-hidden="true" />
            )}
          </div>
        )}
      </div>

      {/* Top-right quick map action buttons (contextual per mode so screen stays clean) */}
      <div className="absolute right-3 top-24 z-10 flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={handleRecenter}
          aria-label="Recenter map on current location"
          title="Recenter on location"
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950/80 text-slate-100 backdrop-blur-md shadow-md transition-opacity hover:opacity-90"
        >
          <Crosshair size={16} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={isBusyRefreshing}
          aria-label={mapMode === 'wind' ? 'Refresh wind data' : 'Refresh radar frames'}
          title={mapMode === 'wind' ? 'Refresh wind data' : 'Refresh radar frames'}
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950/80 text-slate-100 backdrop-blur-md shadow-md transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          <RefreshCw
            size={15}
            className={isBusyRefreshing ? 'animate-spin' : ''}
            aria-hidden="true"
          />
        </button>

        {onShareRadar && (
          <button
            type="button"
            onClick={handleShareSnapshot}
            disabled={!mapReady}
            aria-label={mapMode === 'wind' ? 'Share wind map image' : 'Share radar image'}
            title={mapMode === 'wind' ? 'Share wind map snapshot' : 'Share radar snapshot'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950/80 text-slate-100 backdrop-blur-md shadow-md transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Share2 size={15} aria-hidden="true" />
          </button>
        )}

        {mapMode === 'radar' && (
          <button
            type="button"
            onClick={handleToggleLightning}
            aria-pressed={showLightning}
            aria-label={showLightning ? 'Hide live lightning tracker' : 'Show live lightning tracker'}
            title={showLightning ? 'Hide live lightning (GOES GLM + NLDN)' : 'Show live lightning (GOES GLM + NLDN)'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl backdrop-blur-md shadow-md transition-colors"
            style={{
              backgroundColor: showLightning
                ? 'rgba(250, 204, 21, 0.92)'
                : 'rgba(2, 6, 23, 0.80)',
              color: showLightning ? '#020617' : '#f1f5f9',
            }}
          >
            <Zap size={16} fill={showLightning ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        )}

        {mapMode === 'radar' && isLibreWxr && timeline.satellites.length > 0 && (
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

        {mapMode === 'radar' && isLibreWxr && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setPaletteMenuOpen((open) => !open)}
              aria-expanded={paletteMenuOpen}
              aria-label="Choose radar color palette"
              title="Radar color style"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl backdrop-blur-md shadow-md transition-colors"
              style={{
                backgroundColor: paletteMenuOpen
                  ? 'rgba(56, 189, 248, 0.92)'
                  : 'rgba(2, 6, 23, 0.80)',
                color: paletteMenuOpen ? '#020617' : '#f1f5f9',
              }}
            >
              <Palette size={16} aria-hidden="true" />
            </button>

            {paletteMenuOpen && (
              <div
                role="menu"
                aria-label="Radar color palettes"
                className="absolute right-11 top-0 z-20 flex min-w-[9.5rem] flex-col gap-1 rounded-xl border border-slate-700/60 bg-slate-950/92 p-1.5 text-xs text-slate-100 backdrop-blur-md shadow-xl"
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
                        className="h-2 w-7 shrink-0 rounded-full"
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

      {/* Bottom floating timeline pill */}
      <div className="absolute inset-x-3 bottom-3 z-10 rounded-2xl bg-slate-950/84 p-3 text-slate-100 backdrop-blur-md shadow-xl sm:inset-x-auto sm:left-1/2 sm:w-[min(36rem,calc(100%-1.5rem))] sm:-translate-x-1/2">
        {mapMode === 'radar' ? (
          timeline.frames.length > 1 ? (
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

                <div className="min-w-0 flex-1">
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
          )
        ) : (
          /* Fluid 24h Wind Forecast Scrubber + Speed Control + Slim Speed Scale */
          <div className="space-y-2.5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setWindPlaying((p) => !p)}
                disabled={!windField || windField.frames.length <= 1}
                aria-label={windPlaying ? 'Pause wind forecast' : 'Play 24-hour wind forecast'}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-400 text-slate-950 transition-transform hover:scale-105 disabled:opacity-45"
              >
                {windPlaying ? (
                  <Pause size={16} aria-hidden="true" />
                ) : (
                  <Play size={16} aria-hidden="true" />
                )}
              </button>

              <div className="min-w-0 flex-1">
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, (windField?.frames.length ?? 1) - 1)}
                  step={0.1}
                  value={Math.min(windPlayPos, Math.max(0, (windField?.frames.length ?? 1) - 1))}
                  onChange={(e) => handleScrubWind(Number(e.target.value))}
                  disabled={!windField || windField.frames.length <= 1}
                  aria-label="Wind forecast timeline scrubber"
                  className="ps-range w-full"
                />
                <div className="mt-1 flex items-center justify-between text-3xs font-medium tabular-nums text-slate-400">
                  <button
                    type="button"
                    onClick={() => handleScrubWind(0)}
                    className={
                      isWindLive
                        ? 'font-semibold text-emerald-400'
                        : 'hover:text-slate-200 hover:underline'
                    }
                  >
                    Now
                  </button>
                  <span className="font-semibold text-slate-200">{windFrameLabel}</span>
                  <span>+24h Forecast</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setWindSpeedIdx((i) => (i + 1) % WIND_SPEEDS.length)}
                aria-label={`Change wind playback speed, currently ${WIND_SPEEDS[windSpeedIdx].label}`}
                className="shrink-0 rounded-lg bg-slate-800/90 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-slate-200 hover:bg-slate-700"
              >
                {WIND_SPEEDS[windSpeedIdx].label}
              </button>
            </div>

            {/* Integrated slim Windy-style speed gradient scale */}
            <div>
              <div
                className="h-1.5 w-full rounded-full"
                style={{ background: WIND_LEGEND_GRADIENT }}
                aria-hidden="true"
              />
              <div className="mt-1 flex items-center justify-between text-3xs tabular-nums text-slate-400">
                {windLegendTicks.map((tick) => (
                  <span key={tick}>{tick}</span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
