import { classifyUSRegion, snapCoordinates } from '../shared/geo';
import { isAllowedApiOrigin, shouldServeCachedForecast } from './lib/cachePolicy';
import { blendForecast } from './services/blending';
import { searchUSLocations } from './services/geocode';
import { sampleLiveNexrad, unavailableGroundTruth } from './services/nexradSampler';
import { fetchNwsBundle } from './services/nws';
import { fetchOpenMeteoForecast, fetchOpenMeteoHistory } from './services/openMeteo';
import { fetchRadarManifest, normalizeMrmsRegion } from './services/radarManifest';
import { fetchLightningFlashes } from './services/lightning';
import { handlePushRequest, runScheduledPushChecks } from './services/pushAlerts';
import { fetchWindField, snapWindBounds } from './services/windField';

export interface Env {
  ASSETS?: Fetcher;
  PUSH_DB?: D1Database;
  NWS_USER_AGENT?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_JWK?: string;
  VAPID_SUBJECT?: string;
}

const DEFAULT_UA = 'PublicSky/1.0 (https://github.com/luikiedook/publicsky; PublicSky US Weather PWA)';

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
  'X-Frame-Options': 'SAMEORIGIN',
};

function jsonResponse(
  data: unknown,
  status = 200,
  cacheControl = 'no-store',
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

function getEdgeCache(): Cache | undefined {
  try {
    return (caches as unknown as { default?: Cache }).default;
  } catch {
    return undefined;
  }
}

function parseCoords(url: URL): { lat: number; lon: number } | null {
  const lat = Number(url.searchParams.get('lat'));
  const lon = Number(url.searchParams.get('lon'));
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return null;
  }
  return { lat, lon };
}

async function handleForecast(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const coords = parseCoords(url);
  if (!coords) {
    return jsonResponse({ error: 'Valid lat and lon query parameters are required.' }, 400);
  }

  const region = classifyUSRegion(coords.lat, coords.lon);
  if (region === 'outside_us') {
    return jsonResponse(
      {
        error: 'PublicSky currently covers the 50 United States and US territories.',
        code: 'OUTSIDE_US',
      },
      422,
    );
  }

  const snapped = snapCoordinates(coords.lat, coords.lon);
  const requestedName = url.searchParams.get('name') ?? '';
  const forceRefresh = url.searchParams.has('nocache');
  const cache = getEdgeCache();
  const cacheKeyUrl = new URL(request.url);
  cacheKeyUrl.search = `?lat=${snapped.lat}&lon=${snapped.lon}`;
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const cachedAtHeader = cached.headers.get('X-PublicSky-Cached-At');
      const cachedAtMs = cachedAtHeader ? Number(cachedAtHeader) : null;
      if (shouldServeCachedForecast(cachedAtMs, forceRefresh)) {
        if (requestedName) {
          const body = (await cached.json()) as { location?: { name?: string } };
          if (body.location) body.location.name = requestedName;
          return jsonResponse(body, 200, 'public, max-age=300, stale-while-revalidate=600', {
            'X-PublicSky-Cache': 'HIT',
            ...(cachedAtHeader ? { 'X-PublicSky-Cached-At': cachedAtHeader } : {}),
          });
        }
        return cached;
      }
    }
  }

  const userAgent = env.NWS_USER_AGENT || DEFAULT_UA;

  const [nws, omBundle, radar] = await Promise.all([
    fetchNwsBundle(snapped.lat, snapped.lon, userAgent, cache),
    fetchOpenMeteoForecast(snapped.lat, snapped.lon, region),
    region === 'conus'
      ? sampleLiveNexrad(coords.lat, coords.lon, userAgent, cache)
      : Promise.resolve(unavailableGroundTruth(new Date().toISOString())),
  ]);

  if (!omBundle.primary) {
    return jsonResponse(
      { error: 'Unable to retrieve forecast data right now. Please try again shortly.' },
      502,
    );
  }

  const payload = blendForecast({
    lat: coords.lat,
    lon: coords.lon,
    snappedLat: snapped.lat,
    snappedLon: snapped.lon,
    requestedName: requestedName || undefined,
    region,
    nws,
    openMeteo: omBundle.primary,
    multiModel: omBundle.multiModel,
    radar,
  });

  const cachedAt = String(Date.now());
  const response = jsonResponse(payload, 200, 'public, max-age=600, stale-while-revalidate=900', {
    'X-PublicSky-Cache': 'MISS',
    'X-PublicSky-Cached-At': cachedAt,
  });

  if (cache) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }

  return response;
}

async function handleHistory(request: Request, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const coords = parseCoords(url);
  const date = url.searchParams.get('date') ?? '';
  const name = url.searchParams.get('name') ?? '';

  if (!coords) {
    return jsonResponse({ error: 'Valid lat and lon query parameters are required.' }, 400);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return jsonResponse({ error: 'Date must be in YYYY-MM-DD format.' }, 400);
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  if (date < '1940-01-01' || date >= todayIso) {
    return jsonResponse(
      { error: 'Time Machine supports historical dates from 1940-01-01 through yesterday.' },
      400,
    );
  }

  const region = classifyUSRegion(coords.lat, coords.lon);
  if (region === 'outside_us') {
    return jsonResponse(
      { error: 'PublicSky Time Machine covers the 50 United States and US territories.' },
      422,
    );
  }

  const snapped = snapCoordinates(coords.lat, coords.lon);
  const cache = getEdgeCache();
  const cacheKeyUrl = new URL(request.url);
  cacheKeyUrl.search = `?lat=${snapped.lat}&lon=${snapped.lon}&date=${date}`;
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  const history = await fetchOpenMeteoHistory(
    snapped.lat,
    snapped.lon,
    date,
    name || `${coords.lat.toFixed(2)}, ${coords.lon.toFixed(2)}`,
  );

  if (!history) {
    return jsonResponse(
      { error: 'Historical weather archive is temporarily unavailable for this date.' },
      502,
    );
  }

  // Historical archive dates are immutable — cache aggressively for 30 days
  const response = jsonResponse(history, 200, 'public, max-age=2592000, immutable', {
    'X-PublicSky-Cache': 'MISS',
  });
  if (cache) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }

  return response;
}

async function handleGeocode(request: Request, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') ?? '').trim();
  if (q.length < 2) {
    return jsonResponse({ results: [] }, 200, 'public, max-age=3600');
  }

  const cache = getEdgeCache();
  const cacheKeyUrl = new URL(request.url);
  cacheKeyUrl.search = `?q=${encodeURIComponent(q.toLowerCase())}`;
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  const results = await searchUSLocations(q);
  const response = jsonResponse({ results }, 200, 'public, max-age=86400');

  if (cache) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }

  return response;
}

async function handleRadarManifest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const region = normalizeMrmsRegion(url.searchParams.get('region'));
  const forceRefresh = url.searchParams.has('nocache');
  const cache = getEdgeCache();
  const cacheKeyUrl = new URL(request.url);
  cacheKeyUrl.search = `?region=${region}`;
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const cachedAtHeader = cached.headers.get('X-PublicSky-Cached-At');
      const cachedAtMs = cachedAtHeader ? Number(cachedAtHeader) : null;
      // Respect a 60-second floor on forced radar refreshes so upstream isn't hammered
      if (!forceRefresh || (cachedAtMs !== null && Date.now() - cachedAtMs < 60_000)) {
        return cached;
      }
    }
  }

  const userAgent = env.NWS_USER_AGENT || DEFAULT_UA;
  const manifest = await fetchRadarManifest(region, userAgent);
  const response = jsonResponse(manifest, 200, 'public, max-age=120, stale-while-revalidate=180', {
    'X-PublicSky-Cache': 'MISS',
    'X-PublicSky-Cached-At': String(Date.now()),
    'X-PublicSky-Radar-Provider': manifest.provider,
  });

  if (cache) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }

  return response;
}

async function handleWindField(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const south = Number(url.searchParams.get('south'));
  const west = Number(url.searchParams.get('west'));
  const north = Number(url.searchParams.get('north'));
  const east = Number(url.searchParams.get('east'));

  if (
    !Number.isFinite(south) ||
    !Number.isFinite(west) ||
    !Number.isFinite(north) ||
    !Number.isFinite(east) ||
    south < -90 ||
    north > 90 ||
    west < -360 ||
    east > 360
  ) {
    return jsonResponse(
      { error: 'Valid south, west, north, and east bounds are required.' },
      400,
    );
  }

  const snapped = snapWindBounds({ south, west, north, east });
  const forceRefresh = url.searchParams.has('nocache');
  const cache = getEdgeCache();
  const cacheKeyUrl = new URL(request.url);
  cacheKeyUrl.search = `?v=2&south=${snapped.south}&west=${snapped.west}&north=${snapped.north}&east=${snapped.east}`;
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const cachedAtHeader = cached.headers.get('X-PublicSky-Cached-At');
      const cachedAtMs = cachedAtHeader ? Number(cachedAtHeader) : null;
      // 2-minute floor on forced wind refreshes so upstream Open-Meteo quota is well-protected
      if (!forceRefresh || (cachedAtMs !== null && Date.now() - cachedAtMs < 120_000)) {
        return cached;
      }
    }
  }

  const userAgent = env.NWS_USER_AGENT || DEFAULT_UA;
  const field = await fetchWindField(snapped, userAgent);
  if (!field) {
    return jsonResponse(
      { error: 'Unable to retrieve live wind field right now. Please try again shortly.' },
      502,
    );
  }

  const response = jsonResponse(field, 200, 'public, max-age=1800, stale-while-revalidate=1800', {
    'X-PublicSky-Cache': 'MISS',
    'X-PublicSky-Cached-At': String(Date.now()),
  });

  if (cache) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }

  return response;
}

async function handleLightning(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const region = normalizeMrmsRegion(url.searchParams.get('region'));
  const rawLat = url.searchParams.get('lat');
  const rawLon = url.searchParams.get('lon');
  const focusLat = rawLat !== null ? Number(rawLat) : undefined;
  const focusLon = rawLon !== null ? Number(rawLon) : undefined;
  const validLat = focusLat !== undefined && Number.isFinite(focusLat) ? focusLat : undefined;
  const validLon = focusLon !== undefined && Number.isFinite(focusLon) ? focusLon : undefined;

  const cache = getEdgeCache();
  const userAgent = env.NWS_USER_AGENT || DEFAULT_UA;
  const payload = await fetchLightningFlashes(region, userAgent, cache, ctx, validLat, validLon);

  // Short cache while backfilling cold granules; 20s cache once full 10-minute window is warm
  const cacheControl =
    payload.pendingGranules > 0
      ? 'no-store'
      : 'public, max-age=20, stale-while-revalidate=30';

  return jsonResponse(payload, 200, cacheControl, {
    'X-PublicSky-Lightning-Sat': payload.satellite,
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.hostname === 'www.publicsky.app') {
      url.hostname = 'publicsky.app';
      return Response.redirect(url.toString(), 301);
    }

    if (url.pathname.startsWith('/api/')) {
      const origin = request.headers.get('Origin');
      if (!isAllowedApiOrigin(origin, url.origin)) {
        return jsonResponse({ error: 'Cross-origin API requests are not permitted.' }, 403);
      }

      if (url.pathname.startsWith('/api/push/')) {
        return handlePushRequest(request, env, jsonResponse);
      }

      if (request.method !== 'GET') {
        return jsonResponse({ error: 'Method not allowed.' }, 405);
      }

      if (url.pathname === '/api/forecast') {
        return handleForecast(request, env, ctx);
      }
      if (url.pathname === '/api/history') {
        return handleHistory(request, ctx);
      }
      if (url.pathname === '/api/geocode') {
        return handleGeocode(request, ctx);
      }
      if (url.pathname === '/api/radar') {
        return handleRadarManifest(request, env, ctx);
      }
      if (url.pathname === '/api/wind') {
        return handleWindField(request, env, ctx);
      }
      if (url.pathname === '/api/lightning') {
        return handleLightning(request, env, ctx);
      }
      if (url.pathname === '/api/health') {
        return jsonResponse({ status: 'ok', service: 'publicsky' }, 200);
      }
      return jsonResponse({ error: 'Not found.' }, 404);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404, headers: SECURITY_HEADERS });
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runScheduledPushChecks(env));
  },
};
