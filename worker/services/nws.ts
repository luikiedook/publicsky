import { cToF, metersToMiles, msToMph, nwsTextToIcon } from '../../shared/weatherCodes';
import type { WeatherAlert, WeatherIconKey } from '../../shared/types';

export interface NwsPointInfo {
  city: string;
  state: string;
  timezone: string;
  forecastUrl: string;
  forecastHourlyUrl: string;
  observationStationsUrl: string;
}

export interface NwsStationObservation {
  stationId: string;
  stationName: string;
  lat?: number | null;
  lon?: number | null;
  observedAt: string;
  tempF: number | null;
  feelsLikeF: number | null;
  dewPointF: number | null;
  humidity: number | null;
  windSpeedMph: number | null;
  windGustMph: number | null;
  windDirDeg: number | null;
  visibilityMi: number | null;
  pressureMb: number | null;
  condition: string | null;
}

export interface NwsHourlyPeriod {
  startTime: string;
  tempF: number;
  precipProb: number;
  dewPointF: number | null;
  humidity: number | null;
  windSpeedMph: number;
  windDirDeg: number | null;
  shortForecast: string;
  icon: WeatherIconKey;
  isDay: boolean;
}

export interface NwsDailyPeriod {
  name: string;
  startTime: string;
  isDaytime: boolean;
  tempF: number;
  precipProb: number;
  shortForecast: string;
  detailedForecast: string;
}

export interface NwsBundle {
  ok: boolean;
  point: NwsPointInfo | null;
  observation: NwsStationObservation | null;
  nearbyObservations?: NwsStationObservation[];
  hourly: NwsHourlyPeriod[];
  dailyPeriods: NwsDailyPeriod[];
  alerts: WeatherAlert[];
}

async function fetchJsonWithTimeout<T>(
  url: string,
  userAgent: string,
  timeoutMs = 8500,
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/geo+json, application/json',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseNwsWindSpeed(windStr: string | null | undefined): number {
  if (!windStr) return 0;
  const nums = windStr.match(/\d+/g)?.map(Number) ?? [];
  if (nums.length === 0) return 0;
  if (nums.length === 1) return nums[0];
  return Math.round((nums[0] + nums[1]) / 2);
}

function parseCardinalDeg(dir: string | null | undefined): number | null {
  if (!dir) return null;
  const table: Record<string, number> = {
    N: 0,
    NNE: 22.5,
    NE: 45,
    ENE: 67.5,
    E: 90,
    ESE: 112.5,
    SE: 135,
    SSE: 157.5,
    S: 180,
    SSW: 202.5,
    SW: 225,
    WSW: 247.5,
    W: 270,
    WNW: 292.5,
    NW: 315,
    NNW: 337.5,
  };
  return table[dir.toUpperCase()] ?? null;
}

function nwsQuantityToTempF(q: { value?: number | null; unitCode?: string } | undefined): number | null {
  if (!q || q.value === null || q.value === undefined) return null;
  if (q.unitCode?.includes('degF')) return q.value;
  return cToF(q.value);
}

function nwsQuantityToMph(q: { value?: number | null; unitCode?: string } | undefined): number | null {
  if (!q || q.value === null || q.value === undefined) return null;
  if (q.unitCode?.includes('km_h-1')) return q.value * 0.621371;
  if (q.unitCode?.includes('m_s-1')) return msToMph(q.value);
  return q.value;
}

interface NwsPointApiResponse {
  properties?: {
    forecast?: string;
    forecastHourly?: string;
    observationStations?: string;
    timeZone?: string;
    relativeLocation?: {
      properties?: {
        city?: string;
        state?: string;
      };
    };
  };
}

interface NwsForecastApiResponse {
  properties?: {
    periods?: Array<{
      name?: string;
      startTime: string;
      isDaytime: boolean;
      temperature: number;
      temperatureUnit?: string;
      probabilityOfPrecipitation?: { value: number | null };
      dewpoint?: { value: number | null; unitCode?: string };
      relativeHumidity?: { value: number | null };
      windSpeed?: string;
      windDirection?: string;
      shortForecast?: string;
      detailedForecast?: string;
    }>;
  };
}

interface NwsStationsApiResponse {
  features?: Array<{
    id?: string;
    geometry?: {
      coordinates?: [number, number];
    };
    properties?: {
      stationIdentifier?: string;
      name?: string;
    };
  }>;
}

interface NwsLatestObsApiResponse {
  properties?: {
    timestamp?: string;
    textDescription?: string;
    temperature?: { value: number | null; unitCode?: string };
    dewpoint?: { value: number | null; unitCode?: string };
    heatIndex?: { value: number | null; unitCode?: string };
    windChill?: { value: number | null; unitCode?: string };
    relativeHumidity?: { value: number | null };
    windSpeed?: { value: number | null; unitCode?: string };
    windGust?: { value: number | null; unitCode?: string };
    windDirection?: { value: number | null };
    visibility?: { value: number | null };
    barometricPressure?: { value: number | null };
    seaLevelPressure?: { value: number | null };
  };
}

interface NwsAlertsApiResponse {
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

function normalizeSeverity(val: string | undefined): WeatherAlert['severity'] {
  if (val === 'Extreme' || val === 'Severe' || val === 'Moderate' || val === 'Minor') {
    return val;
  }
  return 'Unknown';
}

export const FRESH_OBS_MAX_AGE_MS = 75 * 60 * 1000;
export const FALLBACK_OBS_MAX_AGE_MS = 120 * 60 * 1000;
const FUTURE_OBS_TOLERANCE_MS = 15 * 60 * 1000;

/**
 * Pick the best NWS ASOS/AWOS station observation from nearest-first candidates:
 * 1. Prefer the nearest station with a valid temperature reported within the last 75 minutes.
 * 2. If all nearby stations are slightly delayed (75..120 min), pick the freshest valid one.
 * 3. Reject stale (>120 min) or null-temperature observations so we never freeze on outdated temps.
 */
export function selectBestStationObservation(
  candidates: NwsStationObservation[],
  nowMs = Date.now(),
): NwsStationObservation | null {
  let freshestFallback: { obs: NwsStationObservation; ageMs: number } | null = null;

  for (const obs of candidates) {
    if (obs.tempF === null || !Number.isFinite(obs.tempF)) continue;
    const obsMs = Date.parse(obs.observedAt);
    if (!Number.isFinite(obsMs)) continue;
    const ageMs = nowMs - obsMs;
    if (ageMs < -FUTURE_OBS_TOLERANCE_MS) continue;

    if (ageMs <= FRESH_OBS_MAX_AGE_MS) {
      return obs;
    }

    if (ageMs <= FALLBACK_OBS_MAX_AGE_MS) {
      if (!freshestFallback || ageMs < freshestFallback.ageMs) {
        freshestFallback = { obs, ageMs };
      }
    }
  }

  return freshestFallback?.obs ?? null;
}

export async function fetchNwsBundle(
  lat: number,
  lon: number,
  userAgent: string,
  cache?: Cache,
): Promise<NwsBundle> {
  const lat4 = lat.toFixed(4);
  const lon4 = lon.toFixed(4);
  const pointsUrl = `https://api.weather.gov/points/${lat4},${lon4}`;
  const alertsUrl = `https://api.weather.gov/alerts/active?point=${lat4},${lon4}`;

  // Check cached /points lookup first (gridpoints rarely change)
  let pointData: NwsPointApiResponse | null = null;
  if (cache) {
    const cachedPt = await cache.match(new Request(pointsUrl));
    if (cachedPt) {
      pointData = (await cachedPt.json()) as NwsPointApiResponse;
    }
  }

  const alertsPromise = fetchJsonWithTimeout<NwsAlertsApiResponse>(alertsUrl, userAgent, 7000);

  if (!pointData) {
    pointData = await fetchJsonWithTimeout<NwsPointApiResponse>(pointsUrl, userAgent, 8500);
    if (pointData && cache) {
      await cache.put(
        new Request(pointsUrl),
        new Response(JSON.stringify(pointData), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' },
        }),
      );
    }
  }

  const alertsRaw = await alertsPromise;
  const alerts: WeatherAlert[] = (alertsRaw?.features ?? [])
    .map((f) => {
      const p = f.properties;
      if (!p?.event) return null;
      return {
        id: p.id ?? f.id ?? `${p.event}-${p.effective ?? ''}`,
        event: p.event,
        severity: normalizeSeverity(p.severity),
        urgency: p.urgency ?? 'Unknown',
        headline: p.headline ?? p.event,
        description: p.description ?? '',
        instruction: p.instruction ?? null,
        effective: p.effective ?? null,
        expires: p.expires ?? null,
        senderName: p.senderName ?? 'National Weather Service',
      } satisfies WeatherAlert;
    })
    .filter((a): a is WeatherAlert => a !== null);

  const props = pointData?.properties;
  if (!props?.forecastHourly || !props?.forecast) {
    return {
      ok: false,
      point: null,
      observation: null,
      hourly: [],
      dailyPeriods: [],
      alerts,
    };
  }

  const point: NwsPointInfo = {
    city: props.relativeLocation?.properties?.city ?? '',
    state: props.relativeLocation?.properties?.state ?? '',
    timezone: props.timeZone ?? 'America/Chicago',
    forecastUrl: props.forecast,
    forecastHourlyUrl: props.forecastHourly,
    observationStationsUrl: props.observationStations ?? '',
  };

  // Fetch hourly forecast, 7-day forecast, and 5 nearest station obs in parallel
  const [hourlyRes, dailyRes, stationsRes] = await Promise.all([
    fetchJsonWithTimeout<NwsForecastApiResponse>(point.forecastHourlyUrl, userAgent, 8500),
    fetchJsonWithTimeout<NwsForecastApiResponse>(point.forecastUrl, userAgent, 8500),
    point.observationStationsUrl
      ? fetchJsonWithTimeout<NwsStationsApiResponse>(
          `${point.observationStationsUrl}?limit=5`,
          userAgent,
          7500,
        )
      : Promise.resolve(null),
  ]);

  let observation: NwsStationObservation | null = null;
  let nearbyObservations: NwsStationObservation[] = [];
  const candidateStations = (stationsRes?.features ?? []).slice(0, 5);
  if (candidateStations.length > 0) {
    const obsResults = await Promise.all(
      candidateStations.map(async (st) => {
        const sid = st.properties?.stationIdentifier;
        if (!sid) return null;
        const obsRes = await fetchJsonWithTimeout<NwsLatestObsApiResponse>(
          `https://api.weather.gov/stations/${sid}/observations/latest`,
          userAgent,
          7000,
        );
        return obsRes ? { st, sid, obsRes } : null;
      }),
    );

    const parsedCandidates: NwsStationObservation[] = [];
    for (const item of obsResults) {
      if (!item) continue;
      const op = item.obsRes.properties;
      const tempF = nwsQuantityToTempF(op?.temperature);
      if (op && tempF !== null) {
        const heatF = nwsQuantityToTempF(op.heatIndex);
        const chillF = nwsQuantityToTempF(op.windChill);
        const pressurePa = op.seaLevelPressure?.value ?? op.barometricPressure?.value ?? null;
        const coords = item.st.geometry?.coordinates;
        const stLon = Array.isArray(coords) && Number.isFinite(coords[0]) ? coords[0] : null;
        const stLat = Array.isArray(coords) && Number.isFinite(coords[1]) ? coords[1] : null;
        parsedCandidates.push({
          stationId: item.sid,
          stationName: item.st.properties?.name ?? item.sid,
          lat: stLat,
          lon: stLon,
          observedAt: op.timestamp ?? new Date().toISOString(),
          tempF,
          feelsLikeF: heatF ?? chillF ?? null,
          dewPointF: nwsQuantityToTempF(op.dewpoint),
          humidity:
            op.relativeHumidity?.value !== null && op.relativeHumidity?.value !== undefined
              ? Math.round(op.relativeHumidity.value)
              : null,
          windSpeedMph: nwsQuantityToMph(op.windSpeed),
          windGustMph: nwsQuantityToMph(op.windGust),
          windDirDeg: op.windDirection?.value ?? null,
          visibilityMi:
            op.visibility?.value !== null && op.visibility?.value !== undefined
              ? Math.min(10, Number(metersToMiles(op.visibility.value).toFixed(1)))
              : null,
          pressureMb: pressurePa !== null ? Math.round(pressurePa / 100) : null,
          condition: op.textDescription?.trim() || null,
        });
      }
    }

    observation = selectBestStationObservation(parsedCandidates);
    const nowMs = Date.now();
    nearbyObservations = parsedCandidates.filter((c) => {
      const t = Date.parse(c.observedAt);
      if (!Number.isFinite(t)) return false;
      const ageMs = nowMs - t;
      return ageMs >= -FUTURE_OBS_TOLERANCE_MS && ageMs <= FALLBACK_OBS_MAX_AGE_MS;
    });
  }

  const hourly: NwsHourlyPeriod[] = (hourlyRes?.properties?.periods ?? []).map((p) => {
    const tempF = p.temperatureUnit === 'C' ? cToF(p.temperature) : p.temperature;
    const shortForecast = p.shortForecast ?? 'Clear';
    return {
      startTime: p.startTime,
      tempF,
      precipProb: p.probabilityOfPrecipitation?.value ?? 0,
      dewPointF: nwsQuantityToTempF(p.dewpoint),
      humidity:
        p.relativeHumidity?.value !== null && p.relativeHumidity?.value !== undefined
          ? Math.round(p.relativeHumidity.value)
          : null,
      windSpeedMph: parseNwsWindSpeed(p.windSpeed),
      windDirDeg: parseCardinalDeg(p.windDirection),
      shortForecast,
      icon: nwsTextToIcon(shortForecast, p.isDaytime),
      isDay: p.isDaytime,
    };
  });

  const dailyPeriods: NwsDailyPeriod[] = (dailyRes?.properties?.periods ?? []).map((p) => ({
    name: p.name ?? '',
    startTime: p.startTime,
    isDaytime: p.isDaytime,
    tempF: p.temperatureUnit === 'C' ? cToF(p.temperature) : p.temperature,
    precipProb: p.probabilityOfPrecipitation?.value ?? 0,
    shortForecast: p.shortForecast ?? '',
    detailedForecast: p.detailedForecast ?? '',
  }));

  return {
    ok: hourly.length > 0 || dailyPeriods.length > 0,
    point,
    observation,
    nearbyObservations,
    hourly,
    dailyPeriods,
    alerts,
  };
}
