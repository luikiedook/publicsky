import { classifyUSRegion } from '../../shared/geo';
import type { GeocodeResult } from '../../shared/types';

interface OpenMeteoGeocodeResponse {
  results?: Array<{
    id: number;
    name: string;
    latitude: number;
    longitude: number;
    admin1?: string;
    country_code?: string;
    postcodes?: string[];
  }>;
}

interface ZippopotamResponse {
  'post code'?: string;
  places?: Array<{
    'place name': string;
    state: string;
    'state abbreviation': string;
    latitude: string;
    longitude: string;
  }>;
}

async function fetchJson<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchUSLocations(rawQuery: string): Promise<GeocodeResult[]> {
  const q = rawQuery.trim();
  if (q.length < 2) return [];

  const results: GeocodeResult[] = [];

  // Handle 5-digit US ZIP codes directly via Zippopotam.us (free, no key)
  if (/^\d{5}$/.test(q)) {
    const zipData = await fetchJson<ZippopotamResponse>(`https://api.zippopotam.us/us/${q}`);
    if (zipData?.places?.length) {
      for (const place of zipData.places) {
        const lat = Number(place.latitude);
        const lon = Number(place.longitude);
        const region = classifyUSRegion(lat, lon);
        if (region === 'outside_us') continue;
        const name = place['place name'];
        const state = place['state abbreviation'] || place.state;
        results.push({
          id: `zip-${q}-${lat.toFixed(3)}-${lon.toFixed(3)}`,
          name,
          admin1: state,
          postalCode: q,
          lat,
          lon,
          region,
          displayName: `${name}, ${state} ${q}`,
        });
      }
      if (results.length > 0) return results;
    }
  }

  // City / town / county search via Open-Meteo Geocoding API (US-filtered, includes PR/US territories)
  const params = new URLSearchParams({
    name: q,
    count: '10',
    language: 'en',
    format: 'json',
    countryCode: 'US',
  });

  const [usRes, prRes] = await Promise.all([
    fetchJson<OpenMeteoGeocodeResponse>(
      `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`,
    ),
    // Also query PR if user searches Puerto Rico cities (Open-Meteo indexes PR under countryCode=PR)
    fetchJson<OpenMeteoGeocodeResponse>(
      `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({
        name: q,
        count: '3',
        language: 'en',
        format: 'json',
        countryCode: 'PR',
      }).toString()}`,
    ),
  ]);

  const combined = [...(usRes?.results ?? []), ...(prRes?.results ?? [])];
  const seen = new Set<string>();

  for (const r of combined) {
    const region = classifyUSRegion(r.latitude, r.longitude);
    if (region === 'outside_us') continue;
    const admin = r.country_code === 'PR' ? 'PR' : r.admin1 ?? null;
    const dedupKey = `${r.name.toLowerCase()}|${(admin ?? '').toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    results.push({
      id: `om-${r.id}`,
      name: r.name,
      admin1: admin,
      postalCode: r.postcodes?.[0] ?? null,
      lat: Number(r.latitude.toFixed(4)),
      lon: Number(r.longitude.toFixed(4)),
      region,
      displayName: admin ? `${r.name}, ${admin}` : r.name,
    });
    if (results.length >= 8) break;
  }

  return results;
}
