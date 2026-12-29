import { describe, expect, it } from 'vitest';
import { buildSkyStory } from '../shared/skyStory';
import type { ForecastResponse, HourlyPoint } from '../shared/types';
import { applyPreferredStation } from '../src/features/forecast/NearbyStationsDialog';
import {
  resolvePressureTrend,
  selectSpotlightMetric,
} from '../src/features/forecast/skyTheme';
import { blendForecast } from '../worker/services/blending';
import type { NwsBundle } from '../worker/services/nws';
import type { OpenMeteoForecastPayload } from '../worker/services/openMeteo';

function makeHour(overrides: Partial<HourlyPoint> & { time: string }): HourlyPoint {
  return {
    time: overrides.time,
    tempF: overrides.tempF ?? 55,
    feelsLikeF: overrides.feelsLikeF ?? overrides.tempF ?? 55,
    dewPointF: overrides.dewPointF ?? 40,
    humidity: overrides.humidity ?? 50,
    precipProb: overrides.precipProb ?? 0,
    precipIn: overrides.precipIn ?? 0,
    snowIn: overrides.snowIn ?? 0,
    windSpeedMph: overrides.windSpeedMph ?? 6,
    windGustMph: overrides.windGustMph ?? 10,
    windDirDeg: overrides.windDirDeg ?? 180,
    uvIndex: overrides.uvIndex ?? 0,
    cloudCover: overrides.cloudCover ?? 10,
    visibilityMi: overrides.visibilityMi ?? 10,
    pressureMb: overrides.pressureMb ?? 1018,
    condition: overrides.condition ?? 'Clear',
    icon: overrides.icon ?? 'clear-day',
    isDay: overrides.isDay ?? true,
  };
}

function makeSampleForecast(overrides?: Partial<ForecastResponse>): ForecastResponse {
  const hourly: HourlyPoint[] = Array.from({ length: 24 }, (_, idx) => {
    const hh = String((8 + idx) % 24).padStart(2, '0');
    const day = 8 + idx >= 24 ? '2026-12-30' : '2026-12-29';
    const isDay = Number(hh) >= 7 && Number(hh) < 18;
    return makeHour({
      time: `${day}T${hh}:00`,
      tempF: isDay ? 48 + Math.min(16, (Number(hh) - 7) * 2) : 42,
      uvIndex: isDay ? 5 : 0,
      isDay,
      icon: isDay ? 'clear-day' : 'clear-night',
      condition: isDay ? 'Sunny' : 'Clear',
    });
  });

  return {
    location: {
      lat: 30.4007,
      lon: -97.7118,
      snappedLat: 30.39,
      snappedLon: -97.71,
      name: 'Austin, TX',
      state: 'TX',
      region: 'conus',
      timezone: 'America/Chicago',
      timezoneAbbr: 'CST',
      elevationFt: 740,
    },
    fetchedAt: new Date().toISOString(),
    degradedNws: false,
    headline: 'Clear throughout the day, warming to 64° by 3 PM.',
    current: {
      time: '2026-12-29T08:30',
      tempF: 48,
      feelsLikeF: 46,
      dewPointF: 36,
      humidity: 52,
      windSpeedMph: 7,
      windGustMph: 11,
      windDirDeg: 350,
      uvIndex: 1,
      visibilityMi: 10,
      pressureMb: 1020,
      pressureTrend: 'steady',
      pressureDeltaMb3h: 0.4,
      cloudCover: 5,
      condition: 'Sunny',
      icon: 'clear-day',
      isDay: true,
      stationName: 'Austin Camp Mabry',
      stationId: 'KATT',
      observedAt: new Date().toISOString(),
      source: 'nws-station',
    },
    nextHour: {
      headline: 'Dry for the next hour',
      sublabel: 'Confirmed dry on live NEXRAD Doppler & 3 km HRRR',
      hasPrecip: false,
      peakIntensity: 'none',
      radarGroundTruth: {
        available: true,
        dbz: null,
        nearbyMaxDbz: null,
        intensity: 'none',
        precipRateMmHr: 0,
        observedAt: new Date().toISOString(),
        source: 'iem-nexrad-n0q',
      },
      points: [],
    },
    hourly,
    daily: [
      {
        date: '2026-12-29',
        tempHighF: 64,
        tempLowF: 38,
        precipProb: 0,
        precipIn: 0,
        snowIn: 0,
        windMaxMph: 11,
        uvMax: 5,
        sunrise: '2026-12-29T07:26',
        sunset: '2026-12-29T17:38',
        summary: 'Sunny today.',
        shortCondition: 'Sunny',
        icon: 'clear-day',
        hourly: hourly.slice(0, 16),
      },
      {
        date: '2026-12-30',
        tempHighF: 66,
        tempLowF: 41,
        precipProb: 0,
        precipIn: 0,
        snowIn: 0,
        windMaxMph: 10,
        uvMax: 5,
        sunrise: '2026-12-30T07:26',
        sunset: '2026-12-30T17:39',
        summary: 'Sunny tomorrow.',
        shortCondition: 'Sunny',
        icon: 'clear-day',
        hourly: hourly.slice(16),
      },
    ],
    alerts: [],
    confidence: {
      level: 'high',
      label: 'High agreement',
      summary: 'Models agree.',
      tempSpread24hF: 2,
      precipSpread24hIn: 0,
      models: [],
    },
    nearbyStations: [
      {
        stationId: 'KATT',
        stationName: 'Austin Camp Mabry',
        distanceMi: 4.2,
        observedAt: new Date(Date.now() - 15 * 60_000).toISOString(),
        tempF: 48,
        feelsLikeF: 46,
        dewPointF: 36,
        humidity: 52,
        windSpeedMph: 7,
        windGustMph: 11,
        windDirDeg: 350,
        visibilityMi: 10,
        pressureMb: 1020,
        condition: 'Clear',
      },
      {
        stationId: 'KAUS',
        stationName: 'Austin-Bergstrom International Airport',
        distanceMi: 14.8,
        observedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
        tempF: 41,
        feelsLikeF: 41,
        dewPointF: 35,
        humidity: 78,
        windSpeedMph: 2,
        windGustMph: null,
        windDirDeg: 0,
        visibilityMi: 10,
        pressureMb: 1021,
        condition: 'Clear',
      },
    ],
    radar: { mode: 'conus', mrmsRegion: null, hrrrAvailable: true },
    ...overrides,
  };
}

describe('Sky Story natural-language headline', () => {
  it('describes overnight cooling instead of "Sunny today" after sunset and converts to metric', () => {
    const nightHours: HourlyPoint[] = [
      makeHour({ time: '2026-12-29T20:00', tempF: 50, isDay: false, icon: 'clear-night', condition: 'Clear' }),
      makeHour({ time: '2026-12-29T22:00', tempF: 45, isDay: false, icon: 'clear-night', condition: 'Clear' }),
      makeHour({ time: '2026-12-30T01:00', tempF: 41, isDay: false, icon: 'clear-night', condition: 'Clear' }),
      makeHour({ time: '2026-12-30T06:00', tempF: 37, isDay: false, icon: 'clear-night', condition: 'Clear' }),
      makeHour({ time: '2026-12-30T09:00', tempF: 46, isDay: true, icon: 'clear-day', condition: 'Sunny' }),
    ];
    const fc = makeSampleForecast({
      current: {
        ...makeSampleForecast().current,
        time: '2026-12-29T20:30',
        tempF: 50,
        isDay: false,
        condition: 'Sunny',
        icon: 'clear-night',
      },
      hourly: nightHours,
    });

    const imperial = buildSkyStory(fc, 'imperial');
    expect(imperial).toBe('Clear tonight, dropping to 37° by 6 AM.');
    expect(imperial.toLowerCase()).not.toContain('sunny today');

    const metric = buildSkyStory(fc, 'metric');
    expect(metric).toBe('Clear tonight, dropping to 3° by 6 AM.');
  });

  it('calls out incoming rain and a sharp cold front drop within 18 hours', () => {
    const frontHours: HourlyPoint[] = [
      makeHour({ time: '2026-12-29T11:00', tempF: 68 }),
      makeHour({ time: '2026-12-29T12:00', tempF: 70 }),
      makeHour({ time: '2026-12-29T16:00', tempF: 64, precipProb: 80, precipIn: 0.15, icon: 'rain', condition: 'Rain' }),
      makeHour({ time: '2026-12-29T20:00', tempF: 48, precipProb: 20, icon: 'cloudy', condition: 'Cloudy' }),
      makeHour({ time: '2026-12-29T23:00', tempF: 42, isDay: false, icon: 'clear-night', condition: 'Clear' }),
    ];
    const fc = makeSampleForecast({
      current: {
        ...makeSampleForecast().current,
        time: '2026-12-29T11:15',
        tempF: 68,
      },
      hourly: frontHours,
    });

    expect(buildSkyStory(fc, 'imperial')).toBe(
      'Dry until 4 PM, then rain (80%) and dropping to 42°.',
    );
  });
});

describe('Smart 2-tile spotlight selector & pressure trend', () => {
  it('never selects UV at night, even when daytime peak UV was high', () => {
    const base = makeSampleForecast();
    const nightFc = makeSampleForecast({
      current: {
        ...base.current,
        time: '2026-12-29T22:15',
        isDay: false,
        uvIndex: 0,
        dewPointF: 42,
        humidity: 55,
        visibilityMi: 10,
        pressureMb: 1019,
        pressureTrend: 'steady',
        pressureDeltaMb3h: 0.2,
      },
    });
    expect(selectSpotlightMetric(nightFc)).not.toBe('uv');
    expect(selectSpotlightMetric(nightFc)).toBe('dewpoint');
  });

  it('promotes visibility during fog and pressure during rapid barometric drops', () => {
    const base = makeSampleForecast();
    const foggyDay = makeSampleForecast({
      current: {
        ...base.current,
        isDay: true,
        uvIndex: 6,
        visibilityMi: 2.0,
      },
    });
    expect(selectSpotlightMetric(foggyDay)).toBe('visibility');

    const fallingPressureNight = makeSampleForecast({
      current: {
        ...base.current,
        isDay: false,
        uvIndex: 0,
        pressureMb: 1009,
        pressureTrend: 'falling',
        pressureDeltaMb3h: -3.4,
      },
    });
    expect(selectSpotlightMetric(fallingPressureNight)).toBe('pressure');
    expect(resolvePressureTrend(fallingPressureNight).arrow).toBe('↓');
  });
});

describe('Nearby stations pinning & Worker blending metadata', () => {
  it('applies a fresh pinned local station and ignores the pin when traveling elsewhere', () => {
    const fc = makeSampleForecast();
    const pinned = applyPreferredStation(fc, 'KAUS');
    expect(pinned.current.stationId).toBe('KAUS');
    expect(pinned.current.tempF).toBe(41);

    // Different city where KAUS is not in nearbyStations -> automatic station preserved
    const denver = makeSampleForecast({
      current: { ...fc.current, stationId: 'KDEN', tempF: 34 },
      nearbyStations: [
        { ...fc.nearbyStations![0], stationId: 'KDEN', stationName: 'Denver Intl', tempF: 34 },
      ],
    });
    const afterTravel = applyPreferredStation(denver, 'KAUS');
    expect(afterTravel.current.stationId).toBe('KDEN');
    expect(afterTravel.current.tempF).toBe(34);
  });

  it('computes 3-hour pressure trend, nearby station distances, and clamps Today low/high to live temp', () => {
    const nowIso = new Date(Date.now() - 15 * 60_000).toISOString();
    const nws: NwsBundle = {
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
        lat: 30.1945,
        lon: -97.6699,
        observedAt: nowIso,
        tempF: 39,
        feelsLikeF: null,
        dewPointF: 34,
        humidity: 80,
        windSpeedMph: 5,
        windGustMph: null,
        windDirDeg: 10,
        visibilityMi: 10,
        pressureMb: 1014,
        condition: 'Clear',
      },
      nearbyObservations: [
        {
          stationId: 'KAUS',
          stationName: 'Austin-Bergstrom',
          lat: 30.1945,
          lon: -97.6699,
          observedAt: nowIso,
          tempF: 39,
          feelsLikeF: null,
          dewPointF: 34,
          humidity: 80,
          windSpeedMph: 5,
          windGustMph: null,
          windDirDeg: 10,
          visibilityMi: 10,
          pressureMb: 1014,
          condition: 'Clear',
        },
      ],
      hourly: [],
      dailyPeriods: [],
      alerts: [],
    };

    const om: OpenMeteoForecastPayload = {
      latitude: 30.4,
      longitude: -97.71,
      elevation: 225,
      timezone: 'America/Chicago',
      timezone_abbreviation: 'CST',
      current: {
        time: '2026-12-29T04:00',
        temperature_2m: 44,
        apparent_temperature: 42,
        relative_humidity_2m: 70,
        dew_point_2m: 35,
        precipitation: 0,
        weather_code: 0,
        cloud_cover: 0,
        wind_speed_10m: 5,
        wind_gusts_10m: 8,
        wind_direction_10m: 10,
        pressure_msl: 1014,
        is_day: 0,
      },
      hourly: {
        time: [
          '2026-12-29T01:00',
          '2026-12-29T02:00',
          '2026-12-29T03:00',
          '2026-12-29T04:00',
          '2026-12-29T05:00',
        ],
        temperature_2m: [47, 46, 45, 44, 43],
        apparent_temperature: [45, 44, 43, 42, 41],
        dew_point_2m: [35, 35, 35, 35, 35],
        relative_humidity_2m: [70, 70, 70, 70, 70],
        precipitation_probability: [0, 0, 0, 0, 0],
        precipitation: [0, 0, 0, 0, 0],
        snowfall: [0, 0, 0, 0, 0],
        weather_code: [0, 0, 0, 0, 0],
        wind_speed_10m: [5, 5, 5, 5, 5],
        wind_gusts_10m: [8, 8, 8, 8, 8],
        wind_direction_10m: [10, 10, 10, 10, 10],
        uv_index: [0, 0, 0, 0, 0],
        cloud_cover: [0, 0, 0, 0, 0],
        visibility: [24140, 24140, 24140, 24140, 24140],
        pressure_msl: [1018.2, 1017.0, 1015.6, 1014.0, 1013.2],
        is_day: [0, 0, 0, 0, 0],
      },
      daily: {
        time: ['2026-12-29'],
        weather_code: [0],
        temperature_2m_max: [61],
        temperature_2m_min: [42], // model low is 42, while live station is 39!
        sunrise: ['2026-12-29T07:26'],
        sunset: ['2026-12-29T17:38'],
        uv_index_max: [5],
        precipitation_sum: [0],
        snowfall_sum: [0],
        precipitation_probability_max: [0],
        wind_speed_10m_max: [9],
      },
    };

    const blended = blendForecast({
      lat: 30.4007,
      lon: -97.7118,
      snappedLat: 30.39,
      snappedLon: -97.71,
      region: 'conus',
      nws,
      openMeteo: om,
      multiModel: null,
      radar: {
        available: false,
        dbz: null,
        nearbyMaxDbz: null,
        intensity: 'none',
        precipRateMmHr: 0,
        observedAt: nowIso,
        source: 'unavailable',
      },
    });

    expect(blended.current.pressureTrend).toBe('falling');
    expect(blended.current.pressureDeltaMb3h).toBe(-4.2);
    expect(blended.daily[0].tempLowF).toBe(39); // clamped down to live 39°F observation
    expect(blended.nearbyStations).toHaveLength(1);
    expect(blended.nearbyStations![0].distanceMi).toBeGreaterThan(13);
    expect(blended.nearbyStations![0].distanceMi).toBeLessThan(16);
  });
});
