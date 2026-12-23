import type {
  ForecastResponse,
  GeocodeResult,
  HistoryResponse,
  LightningResponse,
  RadarManifestResponse,
  SavedLocation,
  WindFieldBounds,
  WindFieldResponse,
} from '../../shared/types';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function fetchForecast(
  lat: number,
  lon: number,
  name?: string,
  options?: { nocache?: boolean; signal?: AbortSignal },
): Promise<ForecastResponse> {
  const params = new URLSearchParams({
    lat: lat.toFixed(4),
    lon: lon.toFixed(4),
  });
  if (name) params.set('name', name);
  if (options?.nocache) params.set('nocache', '1');

  const res = await fetch(`/api/forecast?${params.toString()}`, {
    signal: options?.signal,
  });
  const body = (await res.json()) as ForecastResponse & { error?: string; code?: string };
  if (!res.ok) {
    throw new ApiError(body.error || 'Failed to load forecast', res.status, body.code);
  }
  return body;
}

export async function fetchHistory(
  lat: number,
  lon: number,
  date: string,
  name?: string,
  signal?: AbortSignal,
): Promise<HistoryResponse> {
  const params = new URLSearchParams({
    lat: lat.toFixed(4),
    lon: lon.toFixed(4),
    date,
  });
  if (name) params.set('name', name);

  const res = await fetch(`/api/history?${params.toString()}`, { signal });
  const body = (await res.json()) as HistoryResponse & { error?: string };
  if (!res.ok) {
    throw new ApiError(body.error || 'Failed to load historical weather', res.status);
  }
  return body;
}

export async function fetchGeocode(
  query: string,
  signal?: AbortSignal,
): Promise<GeocodeResult[]> {
  if (query.trim().length < 2) return [];
  const params = new URLSearchParams({ q: query.trim() });
  const res = await fetch(`/api/geocode?${params.toString()}`, { signal });
  if (!res.ok) return [];
  const body = (await res.json()) as { results?: GeocodeResult[] };
  return body.results ?? [];
}

const radarManifestCache = new Map<string, { fetchedAt: number; data: RadarManifestResponse }>();
const RADAR_CLIENT_CACHE_MS = 90_000;

export async function fetchRadarManifest(
  region: 'conus' | 'alaska' | 'hawaii' | 'carib',
  options?: { nocache?: boolean; signal?: AbortSignal },
): Promise<RadarManifestResponse> {
  const cached = radarManifestCache.get(region);
  if (!options?.nocache && cached && Date.now() - cached.fetchedAt < RADAR_CLIENT_CACHE_MS) {
    return cached.data;
  }

  const params = new URLSearchParams({ region });
  if (options?.nocache) params.set('nocache', '1');

  const res = await fetch(`/api/radar?${params.toString()}`, { signal: options?.signal });
  if (!res.ok) {
    throw new ApiError('Failed to load radar timeline', res.status);
  }
  const data = (await res.json()) as RadarManifestResponse;
  radarManifestCache.set(region, { fetchedAt: Date.now(), data });
  return data;
}

const windFieldCache = new Map<string, { fetchedAt: number; data: WindFieldResponse }>();
const WIND_CLIENT_CACHE_MS = 5 * 60_000;

export async function fetchWindField(
  bounds: WindFieldBounds,
  options?: { nocache?: boolean; signal?: AbortSignal },
): Promise<WindFieldResponse> {
  const key = [
    bounds.south.toFixed(2),
    bounds.west.toFixed(2),
    bounds.north.toFixed(2),
    bounds.east.toFixed(2),
  ].join(',');

  const cached = windFieldCache.get(key);
  if (!options?.nocache && cached && Date.now() - cached.fetchedAt < WIND_CLIENT_CACHE_MS) {
    return cached.data;
  }

  const params = new URLSearchParams({
    south: bounds.south.toFixed(2),
    west: bounds.west.toFixed(2),
    north: bounds.north.toFixed(2),
    east: bounds.east.toFixed(2),
  });
  if (options?.nocache) params.set('nocache', '1');

  const res = await fetch(`/api/wind?${params.toString()}`, { signal: options?.signal });
  if (!res.ok) {
    throw new ApiError('Failed to load wind field', res.status);
  }
  const data = (await res.json()) as WindFieldResponse;
  windFieldCache.set(key, { fetchedAt: Date.now(), data });
  // Keep in-memory client cache bounded
  if (windFieldCache.size > 16) {
    const oldestKey = windFieldCache.keys().next().value;
    if (oldestKey) windFieldCache.delete(oldestKey);
  }
  return data;
}

export async function fetchLightning(
  region: 'conus' | 'alaska' | 'hawaii' | 'carib',
  lat?: number,
  lon?: number,
  options?: { signal?: AbortSignal },
): Promise<LightningResponse> {
  const params = new URLSearchParams({ region });
  if (lat !== undefined && lon !== undefined && Number.isFinite(lat) && Number.isFinite(lon)) {
    params.set('lat', lat.toFixed(3));
    params.set('lon', lon.toFixed(3));
  }
  const res = await fetch(`/api/lightning?${params.toString()}`, { signal: options?.signal });
  if (!res.ok) {
    throw new ApiError('Failed to load lightning detections', res.status);
  }
  return (await res.json()) as LightningResponse;
}

export function parseLocationFromUrl(): SavedLocation | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const lat = Number(params.get('lat'));
    const lon = Number(params.get('lon'));
    const name = params.get('name');
    if (
      params.has('lat') &&
      params.has('lon') &&
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      const display = name?.trim() || `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
      const isGpsLegacy = display.toLowerCase() === 'current location';
      const parts = display.split(',').map((s) => s.trim());
      return {
        id: isGpsLegacy ? 'current-location' : `url-${lat.toFixed(3)}-${lon.toFixed(3)}`,
        name: parts[0] || display,
        state: parts[1] ?? null,
        lat,
        lon,
        ...(isGpsLegacy ? { isCurrentLocation: true } : {}),
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export interface ShareUrlTarget {
  hour?: string;
  day?: string;
  view?: 'weekly';
  tab?: 'radar';
  mode?: 'radar' | 'wind';
}

export function parseDeepLinkFromUrl(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
): ShareUrlTarget | null {
  try {
    const params = new URLSearchParams(search);
    const target: ShareUrlTarget = {};

    const hour = params.get('hour')?.trim();
    if (hour && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(hour)) {
      target.hour = hour;
    }

    const day = params.get('day')?.trim();
    if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
      target.day = day;
    }

    if (params.get('view') === 'weekly') {
      target.view = 'weekly';
    }

    if (params.get('tab') === 'radar') {
      target.tab = 'radar';
      const mode = params.get('mode');
      if (mode === 'wind' || mode === 'radar') {
        target.mode = mode;
      }
    }

    return Object.keys(target).length > 0 ? target : null;
  } catch {
    return null;
  }
}

export function buildShareUrl(
  loc: SavedLocation,
  target?: ShareUrlTarget | null,
  baseUrl?: string,
): string {
  const url = new URL(baseUrl ?? window.location.origin + window.location.pathname);
  url.search = '';
  url.searchParams.set('lat', loc.lat.toFixed(4));
  url.searchParams.set('lon', loc.lon.toFixed(4));
  url.searchParams.set('name', loc.state ? `${loc.name}, ${loc.state}` : loc.name);

  if (target?.hour) url.searchParams.set('hour', target.hour);
  if (target?.day) url.searchParams.set('day', target.day);
  if (target?.view) url.searchParams.set('view', target.view);
  if (target?.tab) url.searchParams.set('tab', target.tab);
  if (target?.mode) url.searchParams.set('mode', target.mode);

  return url.toString();
}
