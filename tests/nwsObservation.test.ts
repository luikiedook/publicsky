import { describe, expect, it } from 'vitest';
import { selectBestStationObservation, type NwsStationObservation } from '../worker/services/nws';
import { blendForecast } from '../worker/services/blending';
import { unavailableGroundTruth } from '../worker/services/nexradSampler';

function makeObs(
  stationId: string,
  tempF: number | null,
  ageMinutes: number,
  nowMs: number,
): NwsStationObservation {
  return {
    stationId,
    stationName: stationId,
    observedAt: new Date(nowMs - ageMinutes * 60_000).toISOString(),
    tempF,
    feelsLikeF: null,
    dewPointF: 24,
    humidity: 45,
    windSpeedMph: 8,
    windGustMph: null,
    windDirDeg: 10,
    visibilityMi: 10,
    pressureMb: 1025,
    condition: 'Clear',
  };
}

describe('NWS station freshness selection & blending caps', () => {
  it('skips stale nearest station (e.g. KATT 94m old) and picks fresh nearby station (KAUS 20m old)', () => {
    const now = Date.parse('2026-12-28T02:25:00Z');
    const chosen = selectBestStationObservation(
      [
        makeObs('KATT', 52, 94, now),
        makeObs('KEDC', null, 50, now),
        makeObs('KAUS', 41, 20, now),
        makeObs('KGTU', 39.2, 25, now),
      ],
      now,
    );
    expect(chosen?.stationId).toBe('KAUS');
    expect(chosen?.tempF).toBe(41);
  });

  it('prefers the nearest station when multiple stations are fresh', () => {
    const now = Date.parse('2026-12-28T02:25:00Z');
    const chosen = selectBestStationObservation(
      [makeObs('KATT', 42, 18, now), makeObs('KAUS', 41, 5, now)],
      now,
    );
    expect(chosen?.stationId).toBe('KATT');
  });

  it('falls back to the freshest station under 120m when all stations are delayed, and rejects >120m', () => {
    const now = Date.parse('2026-12-28T02:25:00Z');
    const delayed = selectBestStationObservation(
      [makeObs('KATT', 52, 110, now), makeObs('KAUS', 43, 85, now)],
      now,
    );
    expect(delayed?.stationId).toBe('KAUS');

    const allStale = selectBestStationObservation(
      [makeObs('KATT', 52, 150, now), makeObs('KAUS', 43, 130, now)],
      now,
    );
    expect(allStale).toBeNull();
  });

  it('uses pressure_msl, caps Open-Meteo visibility at 10 mi, and computes wind chill from live station temp', () => {
    const nowIso = new Date().toISOString();
    const res = blendForecast({
      lat: 30.4007,
      lon: -97.7118,
      snappedLat: 30.39,
      snappedLon: -97.71,
      region: 'conus',
      nws: {
        ok: true,
        point: {
          city: 'Austin',
          state: 'TX',
          timezone: 'America/Chicago',
          forecastUrl: '',
          forecastHourlyUrl: '',
          observationStationsUrl: '',
        },
        observation: {
          stationId: 'KAUS',
          stationName: 'Austin-Bergstrom',
          observedAt: nowIso,
          tempF: 41,
          feelsLikeF: null,
          dewPointF: 23,
          humidity: 48,
          windSpeedMph: 10,
          windGustMph: null,
          windDirDeg: 10,
          visibilityMi: null,
          pressureMb: null,
          condition: 'Clear',
        },
        hourly: [],
        dailyPeriods: [],
        alerts: [],
      },
      openMeteo: {
        latitude: 30.4,
        longitude: -97.71,
        timezone: 'America/Chicago',
        timezone_abbreviation: 'CST',
        current: {
          time: '2026-12-27T20:15',
          temperature_2m: 48.9,
          apparent_temperature: 47.2, // Lagging warm model
          relative_humidity_2m: 36,
          dew_point_2m: 23,
          precipitation: 0,
          weather_code: 0,
          cloud_cover: 0,
          wind_speed_10m: 5,
          wind_gusts_10m: 7,
          wind_direction_10m: 49,
          pressure_msl: 1025.3,
          surface_pressure: 998,
          is_day: 0,
        },
        hourly: {
          time: ['2026-12-27T20:00', '2026-12-27T21:00'],
          temperature_2m: [49, 47],
          apparent_temperature: [47, 45],
          dew_point_2m: [23, 22],
          relative_humidity_2m: [36, 38],
          precipitation_probability: [0, 0],
          precipitation: [0, 0],
          snowfall: [0, 0],
          weather_code: [0, 0],
          wind_speed_10m: [5, 5],
          wind_gusts_10m: [7, 7],
          wind_direction_10m: [49, 49],
          uv_index: [0, 0],
          cloud_cover: [0, 0],
          visibility: [173_500, 173_500], // ~107.8 mi raw model value
          pressure_msl: [1025.3, 1025.6],
          is_day: [0, 0],
        },
        daily: {
          time: ['2026-12-27'],
          weather_code: [0],
          temperature_2m_max: [62],
          temperature_2m_min: [38],
          sunrise: ['2026-12-27T07:24'],
          sunset: ['2026-12-27T17:38'],
          uv_index_max: [4],
          precipitation_sum: [0],
          snowfall_sum: [0],
          precipitation_probability_max: [0],
          wind_speed_10m_max: [12],
        },
      },
      multiModel: null,
      radar: unavailableGroundTruth(nowIso),
    });

    expect(res.current.tempF).toBe(41);
    expect(res.current.stationId).toBe('KAUS');
    // Wind chill at 41°F and 10 mph wind is ~34.9°F, NOT lagging Open-Meteo 47.2°F!
    expect(res.current.feelsLikeF).toBeLessThan(38);
    expect(res.current.visibilityMi).toBe(10);
    expect(res.current.pressureMb).toBe(1025);
  });
});
