import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Maximize2, Radar } from 'lucide-react';
import type { ForecastResponse } from '../../../shared/types';
import { ErrorBoundary } from '../../components/ErrorBoundary';

const RadarPreviewCard = lazy(() =>
  import('./RadarPreviewCard').then((m) => ({
    default: m.RadarPreviewCard,
  })),
);

interface LazyRadarPreviewProps {
  forecast: ForecastResponse;
  resolvedDark: boolean;
  resetKey: string;
  onOpenFullRadar: () => void;
}

/**
 * Defers downloading and initializing the ~285 KB compressed MapLibre GL library
 * until the radar preview card scrolls into view (and after initial paint settles),
 * making first load noticeably faster on phones while preserving zero layout shift (CLS = 0).
 */
export function LazyRadarPreview({
  forecast,
  resolvedDark,
  resetKey,
  onOpenFullRadar,
}: LazyRadarPreviewProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    if (shouldLoad) return;
    const el = wrapperRef.current;
    if (!el) return;

    let idleHandle: number | null = null;
    let timeoutHandle: number | null = null;
    let cancelled = false;

    const scheduleMount = () => {
      if (cancelled) return;
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === 'function') {
        idleHandle = win.requestIdleCallback(
          () => {
            if (!cancelled) setShouldLoad(true);
          },
          { timeout: 350 },
        );
      } else {
        timeoutHandle = window.setTimeout(() => {
          if (!cancelled) setShouldLoad(true);
        }, 120);
      }
    };

    if (typeof IntersectionObserver === 'undefined') {
      scheduleMount();
      return () => {
        cancelled = true;
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          scheduleMount();
        }
      },
      { rootMargin: '80px 0px', threshold: 0.05 },
    );

    observer.observe(el);

    return () => {
      cancelled = true;
      observer.disconnect();
      const win = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (idleHandle !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleHandle);
      }
      if (timeoutHandle !== null) {
        window.clearTimeout(timeoutHandle);
      }
    };
  }, [shouldLoad]);

  const placeholder = (
    <section aria-label="Live radar preview" className="ps-card overflow-hidden">
      <button
        type="button"
        onClick={onOpenFullRadar}
        className="group relative block h-44 w-full overflow-hidden text-left sm:h-52"
        aria-label="Open full animated radar map"
        style={{
          background: resolvedDark
            ? 'radial-gradient(circle at 50% 50%, rgba(56, 189, 248, 0.14) 0%, rgba(15, 23, 42, 0.96) 72%)'
            : 'radial-gradient(circle at 50% 50%, rgba(2, 132, 199, 0.12) 0%, rgba(226, 236, 248, 0.95) 72%)',
        }}
      >
        {/* Subtle concentric radar rings for an instant zero-JS visual preview */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <span
            className="h-24 w-24 rounded-full border"
            style={{
              borderColor: resolvedDark
                ? 'rgba(56, 189, 248, 0.18)'
                : 'rgba(2, 132, 199, 0.16)',
            }}
          />
          <span
            className="absolute h-44 w-44 rounded-full border"
            style={{
              borderColor: resolvedDark
                ? 'rgba(56, 189, 248, 0.11)'
                : 'rgba(2, 132, 199, 0.10)',
            }}
          />
          <span
            className="absolute h-64 w-64 rounded-full border"
            style={{
              borderColor: resolvedDark
                ? 'rgba(56, 189, 248, 0.06)'
                : 'rgba(2, 132, 199, 0.06)',
            }}
          />
        </div>

        {/* Center pin */}
        <span
          className="pointer-events-none absolute left-1/2 top-1/2 flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
          aria-hidden="true"
        >
          <span className="absolute h-4 w-4 animate-ping rounded-full bg-sky-400 opacity-35" />
          <span className="relative h-2.5 w-2.5 rounded-full bg-sky-400 ring-2 ring-white" />
        </span>

        {/* Top-left live badge */}
        <div className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-slate-950/75 px-3 py-1 text-xs font-medium text-slate-100 backdrop-blur-md">
          <Radar size={13} className="text-sky-400" aria-hidden="true" />
          <span>
            {forecast.radar.mode === 'conus'
              ? 'Live Radar · 1h Forecast'
              : 'Live NOAA MRMS Radar'}
          </span>
        </div>

        {/* Bottom-right CTA */}
        <div className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-slate-950/80 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md transition-transform group-hover:scale-105">
          <span>Animate Radar</span>
          <Maximize2 size={13} aria-hidden="true" />
        </div>
      </button>
    </section>
  );

  return (
    <div ref={wrapperRef}>
      {shouldLoad ? (
        <ErrorBoundary
          compact
          resetKey={resetKey}
          fallbackTitle="Live radar preview unavailable"
          fallbackMessage="Your browser may have WebGL disabled. Forecast, hourly, and Time Machine data continue to work normally."
        >
          <Suspense fallback={placeholder}>
            <RadarPreviewCard
              forecast={forecast}
              resolvedDark={resolvedDark}
              onOpenFullRadar={onOpenFullRadar}
            />
          </Suspense>
        </ErrorBoundary>
      ) : (
        placeholder
      )}
    </div>
  );
}
