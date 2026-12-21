import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Maximize2, Radar } from 'lucide-react';
import type { ForecastResponse } from '../../../shared/types';
import { buildLiveRadarTileUrl, openFreeMapStyleUrl } from '../radar/radarTiles';

interface RadarPreviewCardProps {
  forecast: ForecastResponse;
  resolvedDark: boolean;
  onOpenFullRadar: () => void;
}

/**
 * Interactive-ready lightweight live radar thumbnail right on the Forecast tab.
 * Tapping opens the full animated Radar view with past NEXRAD + future HRRR scrubbing.
 */
export function RadarPreviewCard({
  forecast,
  resolvedDark,
  onOpenFullRadar,
}: RadarPreviewCardProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  const { lat, lon } = forecast.location;
  const { mode, mrmsRegion } = forecast.radar;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = new maplibregl.Map({
      container: el,
      style: openFreeMapStyleUrl(resolvedDark),
      center: [lon, lat],
      zoom: 6.5,
      interactive: false,
      attributionControl: false,
    });

    map.on('load', () => {
      const tileUrl = buildLiveRadarTileUrl(mode, mrmsRegion);
      map.addSource('preview-radar', {
        type: 'raster',
        tiles: [tileUrl],
        tileSize: 256,
      });
      map.addLayer({
        id: 'preview-radar-layer',
        type: 'raster',
        source: 'preview-radar',
        paint: {
          'raster-opacity': 0.72,
          'raster-fade-duration': 0,
        },
      });
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [lat, lon, mode, mrmsRegion, resolvedDark]);

  return (
    <section aria-label="Live radar preview" className="ps-card overflow-hidden">
      <button
        type="button"
        onClick={onOpenFullRadar}
        className="group relative block h-44 w-full text-left sm:h-52"
        aria-label="Open full animated radar map"
      >
        <div ref={containerRef} className="h-full w-full pointer-events-none" />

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
          <span>{mode === 'conus' ? 'Live NEXRAD + Future HRRR' : 'Live NOAA MRMS Radar'}</span>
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
