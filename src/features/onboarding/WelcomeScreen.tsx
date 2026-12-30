import { useEffect, useState } from 'react';
import {
  CloudRain,
  Loader2,
  MapPin,
  Navigation,
  Radar,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { GeocodeResult, SavedLocation } from '../../../shared/types';
import { fetchGeocode } from '../../lib/api';

interface WelcomeScreenProps {
  onUseCurrentGps: () => void;
  onPickLocation: (loc: SavedLocation) => void;
  gpsLoading: boolean;
  gpsError: string | null;
}

const QUICK_CITIES: SavedLocation[] = [
  { id: 'chicago-il', name: 'Chicago', state: 'IL', lat: 41.8781, lon: -87.6298 },
  { id: 'new-york-ny', name: 'New York', state: 'NY', lat: 40.7128, lon: -74.006 },
  { id: 'seattle-wa', name: 'Seattle', state: 'WA', lat: 47.6062, lon: -122.3321 },
  { id: 'denver-co', name: 'Denver', state: 'CO', lat: 39.7392, lon: -104.9903 },
];

export function WelcomeScreen({
  onUseCurrentGps,
  onPickLocation,
  gpsLoading,
  gpsError,
}: WelcomeScreenProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(() => {
      fetchGeocode(trimmed, controller.signal)
        .then((res) => setResults(res))
        .catch(() => {
          if (!controller.signal.aborted) setResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const handleSelectResult = (r: GeocodeResult) => {
    onPickLocation({
      id: r.id,
      name: r.name,
      state: r.admin1,
      lat: r.lat,
      lon: r.lon,
    });
  };

  return (
    <section
      aria-label="Welcome to PublicSky"
      className="mx-auto my-2 max-w-xl sm:my-8"
    >
      <div className="ps-card p-6 sm:p-8">
        {/* Brand hero */}
        <div className="flex flex-col items-center text-center">
          <img
            src="/icon-192.png"
            alt="PublicSky"
            width={56}
            height={56}
            className="rounded-2xl shadow-lg"
          />
          <h1 className="mt-4 text-2xl font-bold tracking-tight sm:text-3xl">
            Welcome to PublicSky
          </h1>
          <p
            className="mt-2 max-w-md text-sm leading-relaxed"
            style={{ color: 'var(--text-secondary)' }}
          >
            Hyperlocal US weather in the spirit of Dark Sky — powered by official NOAA/NWS data,
            live Doppler radar, and open models. Always free, ad-free, and private.
          </p>
        </div>

        {/* Three concise value pillars */}
        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <FeaturePill
            icon={<CloudRain size={15} className="text-sky-400" aria-hidden="true" />}
            title="Minute-by-Minute"
            detail="Next-hour rain anchored to live NEXRAD"
          />
          <FeaturePill
            icon={<Radar size={15} className="text-emerald-400" aria-hidden="true" />}
            title="Radar, Wind &amp; Lightning"
            detail="Smooth 1h forecast &amp; live GOES strikes"
          />
          <FeaturePill
            icon={<ShieldCheck size={15} className="text-amber-400" aria-hidden="true" />}
            title="Zero Ads or Tracking"
            detail="No accounts · locations stay on your phone"
          />
        </div>

        {/* Primary one-tap location CTA */}
        <div className="mt-6">
          <button
            type="button"
            onClick={onUseCurrentGps}
            disabled={gpsLoading}
            className="flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-semibold text-slate-950 shadow-md transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {gpsLoading ? (
              <Loader2 size={17} className="animate-spin" aria-hidden="true" />
            ) : (
              <Navigation size={16} fill="currentColor" aria-hidden="true" />
            )}
            <span>{gpsLoading ? 'Finding your location…' : 'Use My Current Location'}</span>
          </button>

          {gpsError && (
            <p
              role="status"
              className="mt-2.5 rounded-xl px-3 py-2 text-xs leading-relaxed text-rose-400"
              style={{
                backgroundColor: 'rgba(244, 63, 94, 0.12)',
                border: '1px solid rgba(244, 63, 94, 0.3)',
              }}
            >
              {gpsError}
            </p>
          )}
        </div>

        {/* Divider */}
        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1" style={{ backgroundColor: 'var(--border-hairline)' }} />
          <span className="text-2xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            or search a US city / ZIP
          </span>
          <div className="h-px flex-1" style={{ backgroundColor: 'var(--border-hairline)' }} />
        </div>

        {/* Inline instant US city / ZIP search */}
        <div className="relative">
          <Search
            size={16}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--text-secondary)' }}
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="City or 5-digit ZIP (e.g. Austin, 60611, Anchorage)…"
            aria-label="Search US city or ZIP code"
            className="w-full rounded-xl py-2.5 pl-10 pr-9 text-base"
            style={{
              backgroundColor: 'var(--bg-surface-subtle)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          />
          {searching && (
            <Loader2
              size={15}
              className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin"
              style={{ color: 'var(--text-secondary)' }}
              aria-hidden="true"
            />
          )}
        </div>

        {query.trim().length >= 2 && (
          <div className="mt-2 space-y-1">
            {results.length > 0 ? (
              results.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleSelectResult(r)}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-colors hover:opacity-85"
                  style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
                >
                  <MapPin size={15} style={{ color: 'var(--accent)' }} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">{r.displayName}</span>
                </button>
              ))
            ) : !searching ? (
              <p className="px-2 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                No US locations found for &ldquo;{query.trim()}&rdquo;. PublicSky covers all 50 US
                states and territories.
              </p>
            ) : null}
          </div>
        )}

        {/* Quick preview pills */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-1.5 text-xs">
          <span className="text-2xs" style={{ color: 'var(--text-muted)' }}>
            Or explore:
          </span>
          {QUICK_CITIES.map((city) => (
            <button
              key={city.id}
              type="button"
              onClick={() => onPickLocation(city)}
              className="rounded-full px-3 py-1 text-2xs font-medium transition-opacity hover:opacity-85"
              style={{
                backgroundColor: 'var(--bg-surface-subtle)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              {city.name}, {city.state}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function FeaturePill({
  icon,
  title,
  detail,
}: {
  icon: React.ReactNode;
  title: string;
  detail: string;
}) {
  return (
    <div
      className="rounded-xl p-3 text-left"
      style={{
        backgroundColor: 'var(--bg-surface-subtle)',
        border: '1px solid var(--border-hairline)',
      }}
    >
      <div className="flex items-center gap-1.5 text-xs font-semibold">
        {icon}
        <span>{title}</span>
      </div>
      <p className="mt-1 text-2xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
        {detail}
      </p>
    </div>
  );
}
