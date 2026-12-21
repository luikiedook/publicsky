import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Maximize2, Radar } from 'lucide-react';
import type { ForecastResponse } from '../../../shared/types';
import { fetchRadarManifest } from '../../lib/api';
import { loadRadarPalette } from '../../lib/storage';
import {
  buildClientFallbackManifest,
  findRadarInsertBeforeId,
  openFreeMapStyleUrl,
  polishBasemapForRadar,
  resolveRadarTimeline,
} from '../radar/radarTiles';

interface RadarPreviewCardProps {
  forecast: ForecastResponse;
  resolvedDark: boolean;
  onOpenFullRadar: () => void;
}

/**
 * Lightweight live radar thumbnail right on the Forecast tab.
 * Uses the same clutter-free Dark Sky smooth radar underneath city labels & borders.
 */
export function RadarPreviewCard({
  forecast,
  resolvedDark,
  onOpenFullRadar,
}: RadarPreviewCardProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [hasFuture, setHasFuture] = useState(true);

  const { lat, lon, timezone } = forecast.location;
  const regionKey: 'conus' | 'alaska' | 'hawaii' | 'carib' =
    forecast.radar.mode === 'conus' ? 'conus' : (forecast.radar.mrmsRegion ?? 'hawaii');

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;
    const controller = new AbortController();

    const map = new maplibregl.Map({
      container: el,
      style: openFreeMapStyleUrl(resolvedDark),
      center: [lon, lat],
      zoom: 6.5,
      interactive: false,
      attributionControl: false,
    });

    const mountRadarLayer = async () => {
      let manifest;
      try {
        manifest = await fetchRadarManifest(regionKey, { signal: controller.signal });
      } catch {
        manifest = buildClientFallbackManifest(regionKey);
      }
      if (cancelled) return;

      const palette = loadRadarPalette();
      const timeline = resolveRadarTimeline(manifest, palette, timezone);
      setHasFuture(timeline.hasFuture);

      const liveFrame = timeline.frames[timeline.nowIndex] ?? timeline.frames[0];
      if (!liveFrame || map.getSource('preview-radar')) return;

      const beforeId = findRadarInsertBeforeId(map);
      map.addSource('preview-radar', {
        type: 'raster',
        tiles: [liveFrame.tileUrl],
        tileSize: liveFrame.tileSize,
      });
      map.addLayer(
        {
          id: 'preview-radar-layer',
          type: 'raster',
          source: 'preview-radar',
          paint: {
            'raster-opacity': resolvedDark ? 0.78 : 0.72,
            'raster-fade-duration': 0,
            'raster-resampling': 'linear',
          },
        },
        beforeId,
      );
    };

    map.on('load', () => {
      polishBasemapForRadar(map, resolvedDark);
      void mountRadarLayer();
    });

    mapRef.current = map;

    return () => {
      cancelled = true;
      controller.abort();
      map.remove();
      mapRef.current = null;
    };
  }, [lat, lon, regionKey, timezone, resolvedDark]);

  return (
    <section aria-label="Live radar preview" className="ps-card overflow-hidden">
      <button
        type="button"
        onClick={onOpenFullRadar}
        className="ps-map-surface group relative block h-44 w-full text-left sm:h-52"
        aria-label="Open full animated radar map"
      >
        <div ref={containerRef} className="ps-map-surface h-full w-full pointer-events-none" />

        {/* Center pin */}
        <span
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-4 w-4 items-center justify-center"
          aria-hidden="true"
        >
          <span className="absolute h-4 w-4 rounded-full bg-sky-400 opacity-40 animate-ping" />
          <span className="relative h-2.5 w-2.5 rounded-full bg-sky-400 ring-2 ring-white" />
        </span>

        {/* Top-left live badge */}
        <div className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-slate-950/75 px-3 py-1 text-xs font-medium text-slate-100 backdrop-blur-md">
          <Radar size={13} className="text-sky-400" aria-hidden="true" />
          <span>{hasFuture ? 'Live Radar · 1h Forecast' : 'Live NOAA MRMS Radar'}</span>
        </div>

        {/* Bottom-right CTA */}
        <div className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-slate-950/80 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md transition-transform group-hover:scale-105">
          <span>Animate Radar</span>
          <Maximize2 size={13} aria-hidden="true" />
        </div>
      </button>
    </section>
  );
}
