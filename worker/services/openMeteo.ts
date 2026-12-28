import type { HistoryResponse, USRegion } from '../../shared/types';
import { wmoToCondition } from '../../shared/weatherCodes';

export interface OpenMeteoForecastPayload {
  latitude: number;
  longitude: number;
  elevation?: number;
  timezone: string;
  timezone_abbreviation: string;
  current?: {
    time: string;
    temperature_2m: number;
    apparent_temperature: number;
    relative_humidity_2m: number;
    dew_point_2m?: number;
    precipitation: number;
    weather_code: number;
    cloud_cover: number;
    wind_speed_10m: number;
    wind_gusts_10m: number;
    wind_direction_10m: number;
    pressure_msl?: number;
    surface_pressure?: number;
    is_day: number;
  };
  minutely_15?: {
    time: string[];
    precipitation?: Array<number | null>;
    rain?: Array<number | null>;
    snowfall?: Array<number | null>;
    weather_code?: Array<number | null>;
    temperature_2m?: Array<number | null>;
  };
  hourly: {
    time: string[];
    temperature_2m: Array<number | null>;
    apparent_temperature: Array<number | null>;
    dew_point_2m: Array<number | null>;
    relative_humidity_2m: Array<number | null>;
    precipitation_probability: Array<number | null>;
    precipitation: Array<number | null>;
    snowfall: Array<number | null>;
    weather_code: Array<number | null>;
    wind_speed_10m: Array<number | null>;
    wind_gusts_10m: Array<number | null>;
    wind_direction_10m: Array<number | null>;
    uv_index: Array<number | null>;
    cloud_cover: Array<number | null>;
    visibility?: Array<number | null>;
    pressure_msl?: Array<number | null>;
    surface_pressure?: Array<number | null>;
    is_day: Array<number | null>;
  };
  daily: {
    time: string[];
    weather_code: Array<number | null>;
    temperature_2m_max: Array<number | null>;
    temperature_2m_min: Array<number | null>;
    sunrise: Array<string | null>;
    sunset: Array<string | null>;
    uv_index_max: Array<number | null>;
    precipitation_sum: Array<number | null>;
    snowfall_sum: Array<number | null>;
    precipitation_probability_max: Array<number | null>;
    wind_speed_10m_max: Array<number | null>;
  };
}

export interface OpenMeteoMultiModelPayload {
  hourly?: {
    time: string[];
    [key: string]: Array<number | null> | string[];
  };
}

async function fetchJson<T>(url: string, timeoutMs = 7000): Promise<T | null> {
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

export async function fetchOpenMeteoForecast(
  lat: number,
  lon: number,
  region: USRegion,
): Promise<{
  primary: OpenMeteoForecastPayload | null;
  multiModel: OpenMeteoMultiModelPayload | null;
}> {
  const primaryParams = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    timezone: 'auto',
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    forecast_days: '8',
    forecast_minutely_15: '12',
    current: [
      'temperature_2m',
      'apparent_temperature',
      'relative_humidity_2m',
      'dew_point_2m',
      'precipitation',
      'weather_code',
      'cloud_cover',
      'wind_speed_10m',
      'wind_gusts_10m',
      'wind_direction_10m',
      'pressure_msl',
      'is_day',
    ].join(','),
    minutely_15: [
      'precipitation',
      'rain',
      'snowfall',
      'weather_code',
      'temperature_2m',
    ].join(','),
    hourly: [
      'temperature_2m',
      'apparent_temperature',
      'dew_point_2m',
      'relative_humidity_2m',
      'precipitation_probability',
      'precipitation',
      'snowfall',
      'weather_code',
      'wind_speed_10m',
      'wind_gusts_10m',
      'wind_direction_10m',
      'uv_index',
      'cloud_cover',
      'visibility',
      'pressure_msl',
      'is_day',
    ].join(','),
    daily: [
      'weather_code',
      'temperature_2m_max',
      'temperature_2m_min',
      'sunrise',
      'sunset',
      'uv_index_max',
      'precipitation_sum',
      'snowfall_sum',
      'precipitation_probability_max',
      'wind_speed_10m_max',
    ].join(','),
  });

  const models =
    region === 'conus'
      ? 'ncep_hrrr_conus,ncep_nbm_conus,ecmwf_ifs025'
      : 'gfs_seamless,ecmwf_ifs025';

  const compareParams = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    timezone: 'auto',
    temperature_unit: 'fahrenheit',
    precipitation_unit: 'inch',
    forecast_days: '4',
    models,
    hourly: 'temperature_2m,precipitation',
  });

  const [primary, multiModel] = await Promise.all([
    fetchJson<OpenMeteoForecastPayload>(
      `https://api.open-meteo.com/v1/forecast?${primaryParams.toString()}`,
      7500,
    ),
    fetchJson<OpenMeteoMultiModelPayload>(
      `https://api.open-meteo.com/v1/forecast?${compareParams.toString()}`,
      6500,
    ),
  ]);

  return { primary, multiModel };
}

interface OpenMeteoArchivePayload {
  latitude: number;
  longitude: number;
  timezone: string;
  hourly?: {
    time: string[];
    temperature_2m: Array<number | null>;
    apparent_temperature: Array<number | null>;
    precipitation: Array<number | null>;
    snowfall: Array<number | null>;
    wind_speed_10m: Array<number | null>;
    relative_humidity_2m: Array<number | null>;
    weather_code: Array<number | null>;
    is_day?: Array<number | null>;
  };
  daily?: {
    time: string[];
    weather_code: Array<number | null>;
    temperature_2m_max: Array<number | null>;
    temperature_2m_min: Array<number | null>;
    temperature_2m_mean: Array<number | null>;
    precipitation_sum: Array<number | null>;
    snowfall_sum: Array<number | null>;
    wind_speed_10m_max: Array<number | null>;
    sunrise?: Array<string | null>;
    sunset?: Array<string | null>;
  };
}

export async function fetchOpenMeteoHistory(
  lat: number,
  lon: number,
  date: string,
  locationName: string,
): Promise<HistoryResponse | null> {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    start_date: date,
    end_date: date,
    timezone: 'auto',
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    hourly: [
      'temperature_2m',
      'apparent_temperature',
      'precipitation',
      'snowfall',
      'wind_speed_10m',
      'relative_humidity_2m',
      'weather_code',
    ].join(','),
    daily: [
      'weather_code',
      'temperature_2m_max',
      'temperature_2m_min',
      'temperature_2m_mean',
      'precipitation_sum',
      'snowfall_sum',
      'wind_speed_10m_max',
      'sunrise',
      'sunset',
    ].join(','),
  });

  const data = await fetchJson<OpenMeteoArchivePayload>(
    `https://archive-api.open-meteo.com/v1/archive?${params.toString()}`,
    8500,
  );

  if (!data?.daily?.time?.length || !data.hourly?.time?.length) {
    return null;
  }

  const d = data.daily;
  const h = data.hourly;
  const dailyCode = d.weather_code[0];
  const dailyCond = wmoToCondition(dailyCode, true);

  const sunriseStr = d.sunrise?.[0] ?? null;
  const sunsetStr = d.sunset?.[0] ?? null;
  const sunriseHour = sunriseStr ? Number(sunriseStr.slice(11, 13)) : 6;
  const sunsetHour = sunsetStr ? Number(sunsetStr.slice(11, 13)) : 19;

  const hourly = h.time.map((time, idx) => {
    const hourNum = Number(time.slice(11, 13));
    const isDay = hourNum >= sunriseHour && hourNum < sunsetHour;
    const tempF = h.temperature_2m[idx] ?? d.temperature_2m_mean[0] ?? 50;
    const feelsLikeF = h.apparent_temperature[idx] ?? tempF;
    const cond = wmoToCondition(h.weather_code[idx], isDay);
    return {
      time,
      tempF: Number(tempF.toFixed(1)),
      feelsLikeF: Number(feelsLikeF.toFixed(1)),
      precipIn: Number((h.precipitation[idx] ?? 0).toFixed(3)),
      snowIn: Number(((h.snowfall[idx] ?? 0) * 0.393701).toFixed(2)), // Open-Meteo archive snowfall is in cm
      windSpeedMph: Number((h.wind_speed_10m[idx] ?? 0).toFixed(1)),
      humidity: h.relative_humidity_2m[idx] !== null ? Math.round(h.relative_humidity_2m[idx]!) : null,
      condition: cond.condition,
      icon: cond.icon,
      isDay,
    };
  });

  const validTemps = hourly.map((x) => x.tempF);
  const high = d.temperature_2m_max[0] ?? Math.max(...validTemps);
  const low = d.temperature_2m_min[0] ?? Math.min(...validTemps);
  const mean = d.temperature_2m_mean[0] ?? (high + low) / 2;

  return {
    location: {
      lat: data.latitude,
      lon: data.longitude,
      name: locationName,
      timezone: data.timezone,
    },
    date,
    dataset: 'ERA5-Land / ERA5',
    summary: {
      tempHighF: Number(high.toFixed(1)),
      tempLowF: Number(low.toFixed(1)),
      tempMeanF: Number(mean.toFixed(1)),
      precipIn: Number((d.precipitation_sum[0] ?? 0).toFixed(2)),
      snowIn: Number(((d.snowfall_sum[0] ?? 0) * 0.393701).toFixed(2)),
      windMaxMph: Number((d.wind_speed_10m_max[0] ?? 0).toFixed(1)),
      sunrise: sunriseStr,
      sunset: sunsetStr,
      condition: dailyCond.condition,
      icon: dailyCond.icon,
    },
    hourly,
  };
}
