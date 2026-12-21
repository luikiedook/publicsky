import { describe, expect, it } from 'vitest';
import type { RadarGroundTruth } from '../shared/types';
import {
  blendForecast,
  buildModelConfidence,
  buildNextHourForecast,
} from '../worker/services/blending';
import type { NwsBundle } from '../worker/services/nws';
import type {
  OpenMeteoForecastPayload,
  OpenMeteoMultiModelPayload,
} from '../worker/services/openMeteo';

function makeOpenMeteoFixture(precip15: number[]): OpenMeteoForecastPayload {
  const timesHourly: string[] = [];
  for (let i = 0; i < 168; i++) {
    const dt = new Date(Date.UTC(2026, 5, 10, 12 + i, 0, 0));
    timesHourly.push(dt.toISOString().slice(0, 16));
  }
  const times15: string[] = [];
  for (let i = 0; i < precip15.length; i++) {
    const dt = new Date(Date.UTC(2026, 5, 10, 12, i * 15, 0));
    times15.push(dt.toISOString().slice(0, 16));
  }

  return {
    latitude: 41.88,
    longitude: -87.63,
    elevation: 180,
    timezone: 'America/Chicago',
    timezone_abbreviation: 'CDT',
    current: {
      time: timesHourly[0],
      temperature_2m: 72,
      apparent_temperature: 73,
      relative_humidity_2m: 62,
      dew_point_2m: 58,
      precipitation: 0,
      weather_code: 2,
      cloud_cover: 40,
      wind_speed_10m: 9,
      wind_gusts_10m: 15,
      wind_direction_10m: 210,
      surface_pressure: 1014,
      is_day: 1,
    },
    minutely_15: {
      time: times15,
      precipitation: precip15,
      rain: precip15,
      snowfall: precip15.map(() => 0),
      weather_code: precip15.map((p) => (p > 0 ? 61 : 2)),
      temperature_2m: precip15.map(() => 72),
    },
    hourly: {
      time: timesHourly,
      temperature_2m: timesHourly.map((_, i) => 70 + (i % 12)),
      apparent_temperature: timesHourly.map((_, i) => 71 + (i % 12)),
      dew_point_2m: timesHourly.map(() => 58),
      relative_humidity_2m: timesHourly.map(() => 60),
      precipitation_probability: timesHourly.map(() => 30),
      precipitation: timesHourly.map(() => 0),
      snowfall: timesHourly.map(() => 0),
      weather_code: timesHourly.map(() => 2),
      wind_speed_10m: timesHourly.map(() => 10),
      wind_gusts_10m: timesHourly.map(() => 16),
      wind_direction_10m: timesHourly.map(() => 200),
      uv_index: timesHourly.map(() => 6),
      cloud_cover: timesHourly.map(() => 35),
      visibility: timesHourly.map(() => 16000),
      surface_pressure: timesHourly.map(() => 1014),
      is_day: timesHourly.map(() => 1),
    },
    daily: {
      time: ['2026-06-10', '2026-06-11', '2026-06-12', '2026-06-13', '2026-06-14', '2026-06-15', '2026-06-16'],
      weather_code: [2, 61, 1, 0, 2, 3, 63],
      temperature_2m_max: [80, 76, 79, 82, 84, 78, 74],
      temperature_2m_min: [62, 60, 61, 64, 65, 61, 59],
      sunrise: Array(7).fill('2026-06-10T05:15'),
      sunset: Array(7).fill('2026-06-10T20:28'),
      uv_index_max: [8, 6, 8, 9, 8, 5, 4],
      precipitation_sum: [0.05, 0.35, 0, 0, 0.02, 0.1, 0.5],
      snowfall_sum: Array(7).fill(0),
      precipitation_probability_max: [20, 75, 10, 5, 15, 30, 80],
      wind_speed_10m_max: [14, 18, 11, 10, 12, 15, 20],
    },
  };
}

describe('worker/services/blending', () => {
  it('anchors next-hour precip to live NEXRAD Doppler and builds start-time headline', () => {
    // Dry now, then rain starts in 30 minutes (slot index 2)
    const om = makeOpenMeteoFixture([0, 0, 0.03, 0.04, 0.02, 0, 0]);
    const dryRadar: RadarGroundTruth = {
      available: true,
      dbz: null,
      nearbyMaxDbz: null,
      intensity: 'none',
      precipRateMmHr: 0,
      observedAt: '2026-06-10T12:00:00Z',
      source: 'iem-nexrad-n0q',
    };

    const nextHour = buildNextHourForecast(om, dryRadar, 72);
    expect(nextHour.hasPrecip).toBe(true);
    expect(nextHour.points[0].source).toBe('nexrad');
    expect(nextHour.points[0].precipRateMmHr).toBe(0);
    expect(nextHour.headline.toLowerCase()).toContain('starting in about');
  });

  it('flags nearby showers on NEXRAD when dry at pin and HRRR is dry', () => {
    const om = makeOpenMeteoFixture([0, 0, 0, 0, 0, 0, 0]);
    const nearbyRadar: RadarGroundTruth = {
      available: true,
      dbz: null,
      nearbyMaxDbz: 34,
      intensity: 'none',
      precipRateMmHr: 0,
      observedAt: '2026-06-10T12:00:00Z',
      source: 'iem-nexrad-n0q',
    };

    const nextHour = buildNextHourForecast(om, nearbyRadar, 72);
    expect(nextHour.hasPrecip).toBe(false);
    expect(nextHour.headline).toContain('showers nearby');
  });

  it('detects split model confidence when HRRR and ECMWF diverge significantly', () => {
    const times: string[] = [];
    for (let i = 0; i < 72; i++) {
      const dt = new Date(Date.UTC(2026, 5, 10, 12 + i, 0, 0));
      times.push(dt.toISOString().slice(0, 16));
    }

    const multiModel: OpenMeteoMultiModelPayload = {
      hourly: {
        time: times,
        temperature_2m_ncep_hrrr_conus: times.map(() => 84),
        precipitation_ncep_hrrr_conus: times.map(() => 0.04), // 0.96" in 24h
        temperature_2m_ncep_nbm_conus: times.map(() => 79),
        precipitation_ncep_nbm_conus: times.map(() => 0.01),
        temperature_2m_ecmwf_ifs025: times.map(() => 74),
        precipitation_ecmwf_ifs025: times.map(() => 0),
      },
    };

    const conf = buildModelConfidence([], multiModel, 'conus', '2026-06-10T12');
    expect(conf.level).toBe('split');
    expect(conf.tempSpread24hF).toBe(10);
    expect(conf.precipSpread24hIn).toBeGreaterThan(0.5);
  });

  it('falls back cleanly with degradedNws=true when NWS returns an outage', () => {
    const om = makeOpenMeteoFixture([0, 0, 0, 0, 0, 0, 0]);
    const failedNws: NwsBundle = {
      ok: false,
      point: null,
      observation: null,
      hourly: [],
      dailyPeriods: [],
      alerts: [],
    };
    const radar: RadarGroundTruth = {
      available: false,
      dbz: null,
      nearbyMaxDbz: null,
      intensity: 'none',
      precipRateMmHr: 0,
      observedAt: '2026-06-10T12:00:00Z',
      source: 'unavailable',
    };

    const result = blendForecast({
      lat: 41.8781,
      lon: -87.6298,
      snappedLat: 41.88,
      snappedLon: -87.63,
      requestedName: 'Chicago, IL',
      region: 'conus',
      nws: failedNws,
      openMeteo: om,
      multiModel: null,
      radar,
    });

    expect(result.degradedNws).toBe(true);
    expect(result.location.name).toBe('Chicago, IL');
    expect(result.hourly.length).toBe(48);
    expect(result.daily.length).toBe(7);
    expect(result.current.source).toBe('open-meteo');
  });
});
