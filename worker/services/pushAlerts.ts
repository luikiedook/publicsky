import { classifyUSRegion, snapCoordinates } from '../../shared/geo';
import type {
  PrecipIntensity,
  PrecipType,
  PushAlertPreferences,
  PushSubscribeRequest,
  PushSubscriptionInput,
  UnitSystem,
  WeatherAlert,
} from '../../shared/types';
import {
  classifyPrecipRateMmHr,
  fToC,
  inToMm,
  intensityRank,
  precipTypeFromWmoCode,
} from '../../shared/weatherCodes';
import {
  base64UrlDecode,
  isValidPushEndpoint,
  sendWebPushNotification,
  type VapidConfig,
} from './webpush';

export interface PushEnv {
  PUSH_DB?: D1Database;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_JWK?: string;
  VAPID_SUBJECT?: string;
  NWS_USER_AGENT?: string;
}

interface PushSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  lat: number;
  lon: number;
  snapped_lat: number;
  snapped_lon: number;
  location_name: string;
  timezone: string;
  units: string;
  rain_alerts: number;
  severe_alerts: number;
  quiet_start_hour: number | null;
  quiet_end_hour: number | null;
  last_rain_state: string;
  last_rain_alert_at: number;
  last_alert_ids: string;
  last_checked_at: number;
}

const DEFAULT_UA = 'PublicSky/1.0 (https://github.com/luikiedook/publicsky; PublicSky US Weather PWA)';
const DEFAULT_SUBJECT = 'mailto:alerts@publicsky.app';
const RAIN_COOLDOWN_MS = 90 * 60_000;
const MAX_CELLS_PER_CRON = 15;
const MAX_SUBSCRIPTIONS_PER_CRON = 120;

export async function hashEndpointId(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex.slice(0, 32);
}

export function isInQuietHours(
  localHour: number,
  quietStart: number | null,
  quietEnd: number | null,
): boolean {
  if (
    quietStart === null ||
    quietEnd === null ||
    !Number.isInteger(quietStart) ||
    !Number.isInteger(quietEnd) ||
    quietStart < 0 ||
    quietStart > 23 ||
    quietEnd < 0 ||
    quietEnd > 23 ||
    quietStart === quietEnd
  ) {
    return false;
  }
  if (quietStart < quietEnd) {
    return localHour >= quietStart && localHour < quietEnd;
  }
  // Overnight span (e.g. 22 -> 7)
  return localHour >= quietStart || localHour < quietEnd;
}

export function getLocalHour(timezone: string, now = new Date()): number {
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      hour12: false,
    }).format(now);
    const parsed = Number(formatted);
    if (Number.isFinite(parsed)) return parsed % 24;
  } catch {
    // fallback to UTC
  }
  return now.getUTCHours();
}

export interface Minutely15Sample {
  time: string[];
  precipitation: number[];
  snowfall?: number[];
  weather_code?: number[];
  temperature_2m?: number[];
}

export interface RainPushEvaluation {
  hasPrecip: boolean;
  shouldNotify: boolean;
  headline: string;
  peakIntensity: PrecipIntensity;
  precipType: PrecipType;
  startsInMin: number | null;
}

function precipNoun(intensity: PrecipIntensity, precipType: PrecipType): string {
  const noun = precipType === 'snow' ? 'snow' : precipType === 'mix' ? 'wintry mix' : 'rain';
  switch (intensity) {
    case 'heavy':
      return `Heavy ${noun}`;
    case 'moderate':
      return `Moderate ${noun}`;
    case 'light':
      return `Light ${noun}`;
    case 'drizzle':
      return precipType === 'snow' ? 'Flurries' : 'Drizzle';
    default:
      return 'Dry';
  }
}

/**
 * Evaluate upcoming 15-minute HRRR precipitation slots for a Dark Sky-style heads-up rain alert.
 */
export function evaluateRainForPush(
  minutely15: Minutely15Sample | undefined,
  currentTempF: number,
): RainPushEvaluation {
  if (!minutely15?.time?.length || !minutely15.precipitation?.length) {
    return {
      hasPrecip: false,
      shouldNotify: false,
      headline: 'Dry for the next hour',
      peakIntensity: 'none',
      precipType: 'none',
      startsInMin: null,
    };
  }

  // Inspect slots 0..4 (0, 15, 30, 45, 60 min ahead)
  const count = Math.min(5, minutely15.precipitation.length);
  let firstWetSlot = -1;
  let peakIntensity: PrecipIntensity = 'none';
  let dominantType: PrecipType = 'rain';
  let peakRateMmHr = 0;

  for (let i = 0; i < count; i++) {
    const precipIn15 = minutely15.precipitation[i] ?? 0;
    const rateMmHr = inToMm(Math.max(0, precipIn15)) * 4;
    const intensity = classifyPrecipRateMmHr(rateMmHr);
    if (intensity !== 'none') {
      if (firstWetSlot === -1) firstWetSlot = i;
      if (rateMmHr > peakRateMmHr) peakRateMmHr = rateMmHr;
      if (intensityRank(intensity) > intensityRank(peakIntensity)) {
        peakIntensity = intensity;
        const code = minutely15.weather_code?.[i];
        const tF = minutely15.temperature_2m?.[i] ?? currentTempF;
        const snow = minutely15.snowfall?.[i] ?? 0;
        let pType = precipTypeFromWmoCode(code, tF);
        if (pType === 'none') {
          pType = snow > 0 || tF <= 32 ? 'snow' : tF <= 35 ? 'mix' : 'rain';
        }
        dominantType = pType;
      }
    }
  }

  if (firstWetSlot === -1) {
    return {
      hasPrecip: false,
      shouldNotify: false,
      headline: 'Dry for the next hour',
      peakIntensity: 'none',
      precipType: 'none',
      startsInMin: null,
    };
  }

  const startsInMin = firstWetSlot * 15;
  const label = precipNoun(peakIntensity, dominantType);
  const headline =
    startsInMin === 0
      ? `${label} starting now`
      : `${label} starting in about ${startsInMin} min`;

  // Notify for meaningful upcoming precipitation within 45 min (avoid false alarms on trace 0.08 mm/hr drizzle unless snow)
  const meaningful =
    peakIntensity === 'light' ||
    peakIntensity === 'moderate' ||
    peakIntensity === 'heavy' ||
    (dominantType === 'snow' && peakRateMmHr >= 0.15);

  const shouldNotify = meaningful && startsInMin <= 45;

  return {
    hasPrecip: true,
    shouldNotify,
    headline,
    peakIntensity,
    precipType: dominantType,
    startsInMin,
  };
}

/**
 * Filter active NWS alerts down to significant alerts not yet notified for this subscriber.
 */
export function filterNewSevereAlerts(
  alerts: WeatherAlert[],
  alreadyNotifiedIds: string[],
): { toNotify: WeatherAlert[]; nextNotifiedIds: string[] } {
  const seen = new Set(alreadyNotifiedIds);
  const significant = alerts.filter(
    (a) => a.severity === 'Extreme' || a.severity === 'Severe' || a.severity === 'Moderate',
  );
  const toNotify = significant.filter((a) => !seen.has(a.id));

  // Keep active alert IDs plus any newly notified IDs (capped at 25 to keep D1 row compact)
  const activeIds = significant.map((a) => a.id);
  const merged = Array.from(new Set([...toNotify.map((a) => a.id), ...activeIds, ...alreadyNotifiedIds])).slice(
    0,
    25,
  );

  return { toNotify, nextNotifiedIds: merged };
}

function getVapidConfig(env: PushEnv): VapidConfig | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK) return null;
  try {
    const privateKeyJwk = JSON.parse(env.VAPID_PRIVATE_JWK) as JsonWebKey;
    return {
      subject: env.VAPID_SUBJECT || DEFAULT_SUBJECT,
      publicKeyB64Url: env.VAPID_PUBLIC_KEY,
      privateKeyJwk,
    };
  } catch {
    return null;
  }
}

function validateSubscriptionInput(sub: unknown): PushSubscriptionInput | null {
  if (!sub || typeof sub !== 'object') return null;
  const candidate = sub as Partial<PushSubscriptionInput>;
  if (typeof candidate.endpoint !== 'string' || !isValidPushEndpoint(candidate.endpoint)) {
    return null;
  }
  const p256dh = candidate.keys?.p256dh;
  const auth = candidate.keys?.auth;
  if (typeof p256dh !== 'string' || typeof auth !== 'string') return null;
  try {
    const pub = base64UrlDecode(p256dh);
    const authBytes = base64UrlDecode(auth);
    if (pub.length !== 65 || pub[0] !== 0x04 || authBytes.length !== 16) return null;
  } catch {
    return null;
  }
  return { endpoint: candidate.endpoint, keys: { p256dh, auth } };
}

function normalizePreferences(prefs: unknown): PushAlertPreferences {
  const p = (prefs && typeof prefs === 'object' ? prefs : {}) as Partial<PushAlertPreferences>;
  const quietStart =
    typeof p.quietStartHour === 'number' &&
    Number.isInteger(p.quietStartHour) &&
    p.quietStartHour >= 0 &&
    p.quietStartHour <= 23
      ? p.quietStartHour
      : null;
  const quietEnd =
    typeof p.quietEndHour === 'number' &&
    Number.isInteger(p.quietEndHour) &&
    p.quietEndHour >= 0 &&
    p.quietEndHour <= 23
      ? p.quietEndHour
      : null;
  return {
    rainAlerts: p.rainAlerts !== false,
    severeAlerts: p.severeAlerts !== false,
    quietStartHour: quietStart !== null && quietEnd !== null ? quietStart : null,
    quietEndHour: quietStart !== null && quietEnd !== null ? quietEnd : null,
  };
}

function buildLocationUrl(lat: number, lon: number, name: string): string {
  const params = new URLSearchParams({
    lat: lat.toFixed(4),
    lon: lon.toFixed(4),
    name,
  });
  return `/?${params.toString()}`;
}

function formatTempShort(tempF: number, units: UnitSystem): string {
  if (!Number.isFinite(tempF)) return '';
  return units === 'metric' ? `${Math.round(fToC(tempF))}°C` : `${Math.round(tempF)}°F`;
}

export type JsonResponder = (
  data: unknown,
  status?: number,
  cacheControl?: string,
  extraHeaders?: Record<string, string>,
) => Response;

export async function handlePushRequest(
  request: Request,
  env: PushEnv,
  jsonResponse: JsonResponder,
): Promise<Response> {
  const url = new URL(request.url);
  const vapid = getVapidConfig(env);

  if (url.pathname === '/api/push/vapid-key') {
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed.' }, 405);
    }
    return jsonResponse(
      {
        enabled: Boolean(vapid && env.PUSH_DB),
        publicKey: vapid?.publicKeyB64Url ?? null,
      },
      200,
      'public, max-age=3600',
    );
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  if (!vapid || !env.PUSH_DB) {
    return jsonResponse(
      { error: 'Push notifications are not configured on this server.' },
      503,
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  if (url.pathname === '/api/push/subscribe') {
    const reqBody = body as Partial<PushSubscribeRequest>;
    const sub = validateSubscriptionInput(reqBody.subscription);
    if (!sub) {
      return jsonResponse({ error: 'Invalid Web Push subscription payload.' }, 400);
    }

    const lat = Number(reqBody.lat);
    const lon = Number(reqBody.lon);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      classifyUSRegion(lat, lon) === 'outside_us'
    ) {
      return jsonResponse(
        { error: 'Push alerts currently cover the 50 United States and US territories.' },
        422,
      );
    }

    const snapped = snapCoordinates(lat, lon);
    const locationName =
      typeof reqBody.locationName === 'string' && reqBody.locationName.trim()
        ? reqBody.locationName.trim().slice(0, 80)
        : `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
    const timezone =
      typeof reqBody.timezone === 'string' && reqBody.timezone.trim()
        ? reqBody.timezone.trim().slice(0, 64)
        : 'America/Chicago';
    const units: UnitSystem = reqBody.units === 'metric' ? 'metric' : 'imperial';
    const prefs = normalizePreferences(reqBody.preferences);
    const id = await hashEndpointId(sub.endpoint);
    const now = Date.now();

    const existing = await env.PUSH_DB.prepare(
      'SELECT snapped_lat, snapped_lon, last_rain_state, last_rain_alert_at, last_alert_ids FROM push_subscriptions WHERE id = ?',
    )
      .bind(id)
      .first<{
        snapped_lat: number;
        snapped_lon: number;
        last_rain_state: string;
        last_rain_alert_at: number;
        last_alert_ids: string;
      }>();

    const locationChanged =
      !existing ||
      Math.abs(existing.snapped_lat - snapped.lat) > 0.15 ||
      Math.abs(existing.snapped_lon - snapped.lon) > 0.15;

    const lastRainState = locationChanged ? 'dry' : existing.last_rain_state;
    const lastRainAlertAt = locationChanged ? 0 : existing.last_rain_alert_at;
    const lastAlertIds = locationChanged ? '[]' : existing.last_alert_ids;

    await env.PUSH_DB.prepare(
      `INSERT INTO push_subscriptions (
        id, endpoint, p256dh, auth, lat, lon, snapped_lat, snapped_lon,
        location_name, timezone, units, rain_alerts, severe_alerts,
        quiet_start_hour, quiet_end_hour, last_rain_state, last_rain_alert_at,
        last_alert_ids, last_checked_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        endpoint = excluded.endpoint,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        lat = excluded.lat,
        lon = excluded.lon,
        snapped_lat = excluded.snapped_lat,
        snapped_lon = excluded.snapped_lon,
        location_name = excluded.location_name,
        timezone = excluded.timezone,
        units = excluded.units,
        rain_alerts = excluded.rain_alerts,
        severe_alerts = excluded.severe_alerts,
        quiet_start_hour = excluded.quiet_start_hour,
        quiet_end_hour = excluded.quiet_end_hour,
        last_rain_state = excluded.last_rain_state,
        last_rain_alert_at = excluded.last_rain_alert_at,
        last_alert_ids = excluded.last_alert_ids,
        updated_at = excluded.updated_at`,
    )
      .bind(
        id,
        sub.endpoint,
        sub.keys.p256dh,
        sub.keys.auth,
        Number(lat.toFixed(4)),
        Number(lon.toFixed(4)),
        snapped.lat,
        snapped.lon,
        locationName,
        timezone,
        units,
        prefs.rainAlerts ? 1 : 0,
        prefs.severeAlerts ? 1 : 0,
        prefs.quietStartHour,
        prefs.quietEndHour,
        lastRainState,
        lastRainAlertAt,
        lastAlertIds,
        now,
        now,
      )
      .run();

    return jsonResponse({ ok: true, id, locationName, preferences: prefs }, 200);
  }

  if (url.pathname === '/api/push/unsubscribe') {
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
    if (!isValidPushEndpoint(endpoint)) {
      return jsonResponse({ error: 'Valid push endpoint is required.' }, 400);
    }
    const id = await hashEndpointId(endpoint);
    await env.PUSH_DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(id).run();
    return jsonResponse({ ok: true }, 200);
  }

  if (url.pathname === '/api/push/test') {
    const sub = validateSubscriptionInput(body.subscription);
    if (!sub) {
      return jsonResponse({ error: 'Invalid Web Push subscription payload.' }, 400);
    }
    const locationName =
      typeof body.locationName === 'string' && body.locationName.trim()
        ? body.locationName.trim().slice(0, 80)
        : 'your location';
    const lat = Number(body.lat);
    const lon = Number(body.lon);
    const targetUrl =
      Number.isFinite(lat) && Number.isFinite(lon)
        ? buildLocationUrl(lat, lon, locationName)
        : '/';

    const result = await sendWebPushNotification(
      sub,
      {
        title: 'PublicSky Alerts Active',
        body: `You're set for rain & NWS severe weather alerts in ${locationName}.`,
        tag: 'publicsky-test',
        url: targetUrl,
        kind: 'test',
        urgency: 'normal',
      },
      vapid,
      { ttlSec: 300, topic: 'publicsky-test' },
    );

    if (result.expired) {
      const id = await hashEndpointId(sub.endpoint);
      await env.PUSH_DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(id).run();
    }

    if (!result.ok) {
      return jsonResponse(
        {
          ok: false,
          status: result.status,
          expired: result.expired,
          error: result.error || 'Failed to deliver test notification.',
        },
        502,
      );
    }

    return jsonResponse({ ok: true, status: result.status }, 200);
  }

  return jsonResponse({ error: 'Not found.' }, 404);
}

interface BatchOpenMeteoItem {
  current?: { temperature_2m?: number };
  minutely_15?: Minutely15Sample;
}

async function fetchBatchMinutelyPrecip(
  cells: Array<{ lat: number; lon: number }>,
  userAgent: string,
): Promise<Array<{ tempF: number; rain: RainPushEvaluation } | null>> {
  if (cells.length === 0) return [];
  const lats = cells.map((c) => c.lat.toFixed(3)).join(',');
  const lons = cells.map((c) => c.lon.toFixed(3)).join(',');
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lats}&longitude=${lons}` +
    `&current=temperature_2m` +
    `&minutely_15=precipitation,snowfall,weather_code,temperature_2m` +
    `&temperature_unit=fahrenheit&precipitation_unit=inch&timezone=auto&forecast_minutely_15=6`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': userAgent, Accept: 'application/json' },
    });
    if (!res.ok) return cells.map(() => null);
    const raw = (await res.json()) as BatchOpenMeteoItem | BatchOpenMeteoItem[];
    const items = Array.isArray(raw) ? raw : [raw];
    return cells.map((_, i) => {
      const item = items[i];
      if (!item) return null;
      const tempF = item.current?.temperature_2m ?? 60;
      return {
        tempF,
        rain: evaluateRainForPush(item.minutely_15, tempF),
      };
    });
  } catch {
    return cells.map(() => null);
  } finally {
    clearTimeout(timer);
  }
}

interface NwsAlertsResponse {
  features?: Array<{
    id?: string;
    properties?: {
      id?: string;
      event?: string;
      severity?: string;
      urgency?: string;
      headline?: string;
      description?: string;
      instruction?: string | null;
      effective?: string | null;
      expires?: string | null;
      senderName?: string;
    };
  }>;
}

function normalizeNwsSeverity(val: string | undefined): WeatherAlert['severity'] {
  if (val === 'Extreme' || val === 'Severe' || val === 'Moderate' || val === 'Minor') {
    return val;
  }
  return 'Unknown';
}

async function fetchNwsActiveAlerts(
  lat: number,
  lon: number,
  userAgent: string,
): Promise<WeatherAlert[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(
      `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': userAgent,
          Accept: 'application/geo+json, application/json',
        },
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as NwsAlertsResponse;
    return (data.features ?? [])
      .map((f): WeatherAlert | null => {
        const p = f.properties;
        if (!p?.event) return null;
        return {
          id: p.id || f.id || `${p.event}-${p.effective ?? ''}`,
          event: p.event,
          severity: normalizeNwsSeverity(p.severity),
          urgency: p.urgency || 'Unknown',
          headline: p.headline || p.event,
          description: p.description || '',
          instruction: p.instruction ?? null,
          effective: p.effective ?? null,
          expires: p.expires ?? null,
          senderName: p.senderName || 'National Weather Service',
        };
      })
      .filter((a): a is WeatherAlert => a !== null);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Scheduled Cloudflare Worker Cron handler (every 5 min).
 * Deduplicates subscribers by snapped grid cell, checks HRRR 15-min precipitation
 * (1 batched Open-Meteo call) and NWS active severe weather alerts, and delivers
 * encrypted Web Push notifications within Cloudflare's Free Plan limits.
 */
export async function runScheduledPushChecks(env: PushEnv): Promise<{
  checkedSubscriptions: number;
  checkedCells: number;
  sent: number;
  expiredRemoved: number;
}> {
  const vapid = getVapidConfig(env);
  if (!vapid || !env.PUSH_DB) {
    return { checkedSubscriptions: 0, checkedCells: 0, sent: 0, expiredRemoved: 0 };
  }

  const userAgent = env.NWS_USER_AGENT || DEFAULT_UA;
  const nowMs = Date.now();
  const nowDate = new Date(nowMs);

  const queryRes = await env.PUSH_DB.prepare(
    `SELECT * FROM push_subscriptions
     WHERE rain_alerts = 1 OR severe_alerts = 1
     ORDER BY last_checked_at ASC
     LIMIT ?`,
  )
    .bind(MAX_SUBSCRIPTIONS_PER_CRON)
    .all<PushSubscriptionRow>();

  const rows = queryRes.results ?? [];
  if (rows.length === 0) {
    return { checkedSubscriptions: 0, checkedCells: 0, sent: 0, expiredRemoved: 0 };
  }

  // Group subscribers by snapped grid cell, keeping at most MAX_CELLS_PER_CRON cells per tick
  const cellMap = new Map<
    string,
    {
      lat: number;
      lon: number;
      needsRain: boolean;
      needsSevere: boolean;
      subs: PushSubscriptionRow[];
    }
  >();

  for (const row of rows) {
    const key = `${row.snapped_lat.toFixed(3)},${row.snapped_lon.toFixed(3)}`;
    let cell = cellMap.get(key);
    if (!cell) {
      if (cellMap.size >= MAX_CELLS_PER_CRON) continue;
      cell = {
        lat: row.snapped_lat,
        lon: row.snapped_lon,
        needsRain: false,
        needsSevere: false,
        subs: [],
      };
      cellMap.set(key, cell);
    }
    if (row.rain_alerts === 1) cell.needsRain = true;
    if (row.severe_alerts === 1) cell.needsSevere = true;
    cell.subs.push(row);
  }

  const cells = Array.from(cellMap.values());
  const rainCells = cells.filter((c) => c.needsRain);
  const severeCells = cells.filter((c) => c.needsSevere);

  // 1 single batched Open-Meteo call for all rain cells + parallel NWS active alert checks
  const [rainResults, severeResults] = await Promise.all([
    fetchBatchMinutelyPrecip(rainCells, userAgent),
    Promise.all(severeCells.map((c) => fetchNwsActiveAlerts(c.lat, c.lon, userAgent))),
  ]);

  const rainByCell = new Map<string, { tempF: number; rain: RainPushEvaluation }>();
  rainCells.forEach((c, idx) => {
    const res = rainResults[idx];
    if (res) rainByCell.set(`${c.lat.toFixed(3)},${c.lon.toFixed(3)}`, res);
  });

  const severeByCell = new Map<string, WeatherAlert[]>();
  severeCells.forEach((c, idx) => {
    const res = severeResults[idx];
    if (res) severeByCell.set(`${c.lat.toFixed(3)},${c.lon.toFixed(3)}`, res);
  });

  let sent = 0;
  let expiredRemoved = 0;
  const statements: D1PreparedStatement[] = [];
  let subrequestBudget = 45 - 1 - severeCells.length;

  for (const [cellKey, cell] of cellMap.entries()) {
    const rainInfo = rainByCell.get(cellKey);
    const activeAlerts = severeByCell.get(cellKey);

    for (const sub of cell.subs) {
      const units: UnitSystem = sub.units === 'metric' ? 'metric' : 'imperial';
      const targetUrl = buildLocationUrl(sub.lat, sub.lon, sub.location_name);
      const localHour = getLocalHour(sub.timezone, nowDate);
      const quiet = isInQuietHours(localHour, sub.quiet_start_hour, sub.quiet_end_hour);

      let nextRainState = sub.last_rain_state;
      let nextRainAlertAt = sub.last_rain_alert_at;
      let nextAlertIds: string[] = [];
      try {
        const parsed = JSON.parse(sub.last_alert_ids) as unknown;
        if (Array.isArray(parsed)) {
          nextAlertIds = parsed.filter((x): x is string => typeof x === 'string');
        }
      } catch {
        nextAlertIds = [];
      }

      let subscriptionExpired = false;

      // 1. Evaluate NWS Severe Weather Alerts (Extreme/Severe break through quiet hours!)
      if (sub.severe_alerts === 1 && activeAlerts) {
        const { toNotify, nextNotifiedIds } = filterNewSevereAlerts(activeAlerts, nextAlertIds);
        const deliverable = toNotify.filter(
          (a) => !quiet || a.severity === 'Extreme' || a.severity === 'Severe',
        );
        if (deliverable.length > 0 && subrequestBudget > 0) {
          const top = deliverable[0];
          const extra = deliverable.length > 1 ? ` (+${deliverable.length - 1} more)` : '';
          subrequestBudget--;
          const pushRes = await sendWebPushNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            {
              title: `${top.event}${extra}`,
              body: `${sub.location_name} · ${top.headline}`,
              tag: `nws-${top.id.slice(-16)}`,
              url: targetUrl,
              kind: 'severe',
              urgency: top.severity === 'Extreme' || top.severity === 'Severe' ? 'high' : 'normal',
            },
            vapid,
            { ttlSec: 3600 },
          );
          if (pushRes.ok) {
            sent++;
            nextAlertIds = nextNotifiedIds;
          } else if (pushRes.expired) {
            subscriptionExpired = true;
          }
        } else if (toNotify.length === 0) {
          nextAlertIds = nextNotifiedIds;
        }
      }

      // 2. Evaluate Dark Sky-style Rain / Snow Starting Alert
      if (!subscriptionExpired && sub.rain_alerts === 1 && rainInfo) {
        const { rain, tempF } = rainInfo;
        const cooldownElapsed = nowMs - sub.last_rain_alert_at >= RAIN_COOLDOWN_MS;
        if (
          sub.last_rain_state !== 'wet' &&
          rain.shouldNotify &&
          cooldownElapsed &&
          !quiet &&
          subrequestBudget > 0
        ) {
          subrequestBudget--;
          const tempText = formatTempShort(tempF, units);
          const pushRes = await sendWebPushNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            {
              title: rain.headline,
              body: `${sub.location_name}${tempText ? ` · ${tempText}` : ''} · NOAA 3 km HRRR`,
              tag: 'publicsky-rain',
              url: targetUrl,
              kind: 'rain',
              urgency: 'normal',
            },
            vapid,
            { ttlSec: 900, topic: 'publicsky-rain' },
          );
          if (pushRes.ok) {
            sent++;
            nextRainAlertAt = nowMs;
            nextRainState = 'wet';
          } else if (pushRes.expired) {
            subscriptionExpired = true;
          }
        } else {
          nextRainState = rain.hasPrecip ? 'wet' : 'dry';
        }
      }

      if (subscriptionExpired) {
        expiredRemoved++;
        statements.push(
          env.PUSH_DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(sub.id),
        );
      } else {
        statements.push(
          env.PUSH_DB.prepare(
            `UPDATE push_subscriptions
             SET last_rain_state = ?, last_rain_alert_at = ?, last_alert_ids = ?, last_checked_at = ?
             WHERE id = ?`,
          ).bind(nextRainState, nextRainAlertAt, JSON.stringify(nextAlertIds), nowMs, sub.id),
        );
      }
    }
  }

  if (statements.length > 0) {
    await env.PUSH_DB.batch(statements);
  }

  const summary = {
    checkedSubscriptions: cells.reduce((acc, c) => acc + c.subs.length, 0),
    checkedCells: cells.length,
    sent,
    expiredRemoved,
  };
  console.log(JSON.stringify({ event: 'push_cron_complete', ...summary }));
  return summary;
}
