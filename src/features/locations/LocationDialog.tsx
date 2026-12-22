import { useEffect, useState } from 'react';
import {
  Check,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import type { GeocodeResult, SavedLocation } from '../../../shared/types';
import { ModalDialog } from '../../components/ModalDialog';
import { buildShareUrl, fetchGeocode } from '../../lib/api';

interface LocationDialogProps {
  open: boolean;
  onClose: () => void;
  activeLocation: SavedLocation;
  locationDisplayName: string;
  savedLocations: SavedLocation[];
  onSelectLocation: (loc: SavedLocation) => void;
  onAddSavedLocation: (loc: SavedLocation) => void;
  onRemoveSavedLocation: (id: string) => void;
  onUseCurrentGps: (onSuccess?: () => void) => void;
  gpsLoading: boolean;
  gpsError: string | null;
}

export function LocationDialog({
  open,
  onClose,
  activeLocation,
  locationDisplayName,
  savedLocations,
  onSelectLocation,
  onAddSavedLocation,
  onRemoveSavedLocation,
  onUseCurrentGps,
  gpsLoading,
  gpsError,
}: LocationDialogProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setResults([]);
      setCopied(false);
      return;
    }
  }, [open]);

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
    }, 240);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const handlePickResult = (r: GeocodeResult) => {
    const loc: SavedLocation = {
      id: r.id,
      name: r.name,
      state: r.admin1,
      lat: r.lat,
      lon: r.lon,
    };
    onAddSavedLocation(loc);
    onSelectLocation(loc);
    onClose();
  };

  const handleCopyShare = async () => {
    const shareLoc: SavedLocation = activeLocation.isCurrentLocation
      ? { ...activeLocation, name: locationDisplayName, state: null }
      : activeLocation;
    const url = buildShareUrl(shareLoc);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback: prompt copy
      window.prompt('Shareable PublicSky link:', url);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Locations"
      subtitle="Search any US city or 5-digit ZIP code · Stored privately on your device"
    >
      <div className="space-y-4">
        {/* Search box */}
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
            placeholder="Search US city or ZIP (e.g. Denver, 60611, Anchorage)…"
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

        {/* Search results */}
        {query.trim().length >= 2 && (
          <div className="space-y-1">
            {results.length > 0 ? (
              results.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handlePickResult(r)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors hover:bg-current/5"
                  style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MapPin size={15} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                    <span className="truncate font-medium">{r.displayName}</span>
                  </div>
                  <span
                    className="inline-flex items-center gap-1 text-xs shrink-0"
                    style={{ color: 'var(--accent)' }}
                  >
                    <Plus size={14} aria-hidden="true" /> Select
                  </span>
                </button>
              ))
            ) : !searching ? (
              <p className="px-2 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                No US locations found for &ldquo;{query.trim()}&rdquo;. PublicSky covers all 50 US states and US territories.
              </p>
            ) : null}
          </div>
        )}

        {/* Quick actions: GPS + Share link */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onUseCurrentGps(onClose)}
            disabled={gpsLoading}
            className="flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent)',
              border: '1px solid var(--accent)',
            }}
          >
            {gpsLoading ? (
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <Navigation
                size={14}
                fill={activeLocation.isCurrentLocation ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            )}
            <span>
              {activeLocation.isCurrentLocation
                ? 'Following Location · Update'
                : 'Follow Current Location'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleCopyShare}
            className="flex items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-surface-subtle)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            {copied ? (
              <>
                <Check size={14} className="text-emerald-400" aria-hidden="true" />
                <span>Share Link Copied</span>
              </>
            ) : (
              <>
                <Share2 size={14} aria-hidden="true" />
                <span>Copy Shareable URL</span>
              </>
            )}
          </button>
        </div>

        {activeLocation.isCurrentLocation && (
          <p className="text-2xs" style={{ color: 'var(--text-secondary)' }}>
            Automatically tracks your phone when you open, return to, or move (&gt;0.5 mi) with
            PublicSky. Pick any saved place below to lock to a fixed city.
          </p>
        )}

        {gpsError && (
          <p className="text-xs text-rose-400">{gpsError}</p>
        )}

        {/* Saved locations list */}
        <div>
          <h2
            className="mb-2 text-xs font-semibold uppercase tracking-wide"
            style={{ color: 'var(--text-secondary)' }}
          >
            Saved Places
          </h2>
          <ul className="space-y-1.5">
            {savedLocations.map((loc) => {
              const isActive =
                !activeLocation.isCurrentLocation &&
                Math.abs(loc.lat - activeLocation.lat) < 0.005 &&
                Math.abs(loc.lon - activeLocation.lon) < 0.005;
              const label = loc.state ? `${loc.name}, ${loc.state}` : loc.name;
              return (
                <li
                  key={loc.id}
                  className="flex items-center justify-between gap-2 rounded-xl px-3 py-2"
                  style={{
                    backgroundColor: isActive ? 'var(--accent-soft)' : 'var(--bg-surface-subtle)',
                    border: isActive
                      ? '1px solid var(--accent)'
                      : '1px solid transparent',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectLocation(loc);
                      onClose();
                    }}
                    className="flex flex-1 items-center gap-2.5 text-left text-sm font-medium min-w-0"
                  >
                    <MapPin
                      size={15}
                      style={{ color: isActive ? 'var(--accent)' : 'var(--text-secondary)' }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{label}</span>
                  </button>
                  {savedLocations.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onRemoveSavedLocation(loc.id)}
                      aria-label={`Remove ${label} from saved places`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg transition-opacity hover:opacity-80"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </ModalDialog>
  );
}
