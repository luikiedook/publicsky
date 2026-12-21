import type {
  ForecastResponse,
  GeocodeResult,
  HistoryResponse,
  SavedLocation,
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
      const parts = display.split(',').map((s) => s.trim());
      return {
        id: `url-${lat.toFixed(3)}-${lon.toFixed(3)}`,
        name: parts[0] || display,
        state: parts[1] ?? null,
        lat,
        lon,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function buildShareUrl(loc: SavedLocation): string {
  const url = new URL(window.location.origin + window.location.pathname);
  url.searchParams.set('lat', loc.lat.toFixed(4));
  url.searchParams.set('lon', loc.lon.toFixed(4));
  url.searchParams.set('name', loc.state ? `${loc.name}, ${loc.state}` : loc.name);
  return url.toString();
}
