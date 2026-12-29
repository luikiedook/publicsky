import { getRadarConfigForRegion, haversineDistanceMiles } from '../../shared/geo';
import { buildSkyStory } from '../../shared/skyStory';
import {
  classifyPrecipRateMmHr,
  inToMm,
  intensityRank,
  metersToFeet,
  metersToMiles,
  nwsTextToIcon,
  precipTypeFromWmoCode,
  wmoToCondition,
} from '../../shared/weatherCodes';
import type {
  CurrentConditions,
  DailyPoint,
  ForecastResponse,
  HourlyPoint,
  ModelComparisonEntry,
  ModelConfidence,
  NearbyStationObservation,
  NextHourForecast,
  NextHourPoint,
  PrecipIntensity,
  PrecipType,
  PressureTrend,
  RadarGroundTruth,
  USRegion,
} from '../../shared/types';
import type { NwsBundle, NwsHourlyPeriod } from './nws';
import type { OpenMeteoForecastPayload, OpenMeteoMultiModelPayload } from './openMeteo';

/**
 * Normalize an ISO timestamp string to an hour key `YYYY-MM-DDTHH` in local time.
 * Both Open-Meteo (`timezone=auto`) and NWS (`startTime` with local offset) share the same local hour prefix!
 */
export function localHourKey(isoLike: string): string {
  return isoLike.slice(0, 13);
}

function localDateKey(isoLike: string): string {
  return isoLike.slice(0, 10);
}

function intensityLabel(intensity: PrecipIntensity, precipType: PrecipType): string {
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
 * Build the Dark Sky-style next-hour (0..75 min in 5-min steps) precipitation curve
 * by smoothly interpolating HRRR 15-min precipitation and anchoring t=0 to live NEXRAD Doppler radar.
 */
export function buildNextHourForecast(
  om: OpenMeteoForecastPayload,
  radar: RadarGroundTruth,
  currentTempF: number,
): NextHourForecast {
  const m15 = om.minutely_15;
  const currentTimeStr = om.current?.time ?? om.hourly.time[0];

  // Extract up to 7 upcoming 15-minute buckets starting around currentTime
  interface Bucket15 {
    time: string;
    minutesOffset: number;
    rateMmHr: number;
    precipType: PrecipType;
  }

  const buckets: Bucket15[] = [];
  if (m15?.time?.length && m15.precipitation?.length) {
    // Open-Meteo `forecast_minutely_15` starts at the current 15-minute slot in local time
    const startIdx = Math.max(
      0,
      m15.time.findIndex((t) => t >= currentTimeStr.slice(0, 16)) - 1,
    );
    const baseIdx = startIdx >= 0 ? startIdx : 0;
    for (let i = 0; i < 7 && baseIdx + i < m15.time.length; i++) {
      const idx = baseIdx + i;
      const precipIn15 = m15.precipitation[idx] ?? 0;
      // Convert 15-min inch accumulation to mm/hr rate: inches * 25.4 * 4
      const rateMmHr = Number((inToMm(precipIn15) * 4).toFixed(2));
      const code = m15.weather_code?.[idx];
      const tF = m15.temperature_2m?.[idx] ?? currentTempF;
      const snowVal = m15.snowfall?.[idx] ?? 0;
      let pType = precipTypeFromWmoCode(code, tF);
      if (pType === 'none' && rateMmHr >= 0.08) {
        pType = snowVal > 0 || tF <= 32 ? 'snow' : 'rain';
      }
      buckets.push({
        time: m15.time[idx],
        minutesOffset: i * 15,
        rateMmHr,
        precipType: pType,
      });
    }
  }

  // Fallback to hourly precip if minutely_15 unavailable (e.g., outside CONUS)
  if (buckets.length < 2) {
    const h0 = om.hourly.precipitation[0] ?? 0;
    const h1 = om.hourly.precipitation[1] ?? h0;
    const w0 = om.hourly.weather_code[0];
    const pType = precipTypeFromWmoCode(w0, currentTempF);
    for (let i = 0; i < 6; i++) {
      const frac = i / 4;
      const rateInHr = i < 4 ? h0 : h0 * (1 - (frac - 1)) + h1 * (frac - 1);
      const rateMmHr = Number(inToMm(Math.max(0, rateInHr)).toFixed(2));
      buckets.push({
        time: currentTimeStr,
        minutesOffset: i * 15,
        rateMmHr,
        precipType: rateMmHr >= 0.08 ? (pType === 'none' ? 'rain' : pType) : 'none',
      });
    }
  }

  const baseProb = om.hourly.precipitation_probability[0] ?? 0;
  const points: NextHourPoint[] = [];

  for (let min = 0; min <= 75; min += 5) {
    const slotFloat = min / 15;
    const i0 = Math.min(buckets.length - 1, Math.floor(slotFloat));
    const i1 = Math.min(buckets.length - 1, Math.ceil(slotFloat));
    const t = slotFloat - i0;
    // Smoothstep interpolation between 15-minute HRRR buckets
    const smoothT = t * t * (3 - 2 * t);
    let rateMmHr = buckets[i0].rateMmHr * (1 - smoothT) + buckets[i1].rateMmHr * smoothT;
    let source: NextHourPoint['source'] = 'hrrr';

    // Ground-truth anchor near t=0 using live NEXRAD Doppler reflectivity
    if (radar.available && min <= 20) {
      // Exponential decay of Doppler anchor weight from 1.0 at t=0 down to 0.0 after 20 min
      const radarWeight = Math.max(0, 1 - min / 20);
      if (min === 0) {
        rateMmHr = radar.precipRateMmHr;
        source = 'nexrad';
      } else {
        rateMmHr = radar.precipRateMmHr * radarWeight + rateMmHr * (1 - radarWeight);
        source = 'blended';
      }
    }

    rateMmHr = Number(Math.max(0, rateMmHr).toFixed(2));
    const intensity = classifyPrecipRateMmHr(rateMmHr);
    let precipType: PrecipType =
      buckets[i0].precipType !== 'none' ? buckets[i0].precipType : buckets[i1].precipType;
    if (intensity === 'none') {
      precipType = 'none';
    } else if (precipType === 'none') {
      precipType = currentTempF <= 32 ? 'snow' : currentTempF <= 35 ? 'mix' : 'rain';
    }

    const derivedProb =
      intensity !== 'none'
        ? Math.max(baseProb, Math.min(99, Math.round(55 + rateMmHr * 12)))
        : Math.min(baseProb, 25);

    points.push({
      time: buckets[i0].time,
      minutesFromNow: min,
      precipRateMmHr: rateMmHr,
      precipProb: derivedProb,
      intensity,
      precipType,
      source,
    });
  }

  let peakIntensity: PrecipIntensity = 'none';
  let dominantType: PrecipType = 'rain';
  for (const pt of points) {
    if (intensityRank(pt.intensity) > intensityRank(peakIntensity)) {
      peakIntensity = pt.intensity;
      if (pt.precipType !== 'none') dominantType = pt.precipType;
    }
  }

  const firstWetIdx = points.findIndex((p) => p.intensity !== 'none');
  const hasPrecip = firstWetIdx !== -1;

  let headline = 'Dry for the next hour';
  let sublabel = radar.available
    ? 'Confirmed dry on live NEXRAD Doppler & 3 km HRRR'
    : 'Based on 3 km HRRR short-term guidance';

  if (hasPrecip) {
    const label = intensityLabel(peakIntensity, dominantType);
    if (firstWetIdx === 0) {
      const stopIdx = points.findIndex((p, idx) => idx > 0 && p.intensity === 'none');
      if (stopIdx !== -1) {
        const stopMin = points[stopIdx].minutesFromNow;
        headline = `${label} stopping in about ${stopMin} min`;
      } else {
        headline = `${label} continuing for the next hour`;
      }
    } else {
      const startMin = points[firstWetIdx].minutesFromNow;
      headline = `${label} starting in about ${startMin} min`;
    }
    sublabel = radar.available
      ? 'Live NEXRAD Doppler + 3 km HRRR 15-min guidance'
      : '3 km HRRR 15-min precipitation guidance';
  } else if (radar.available && radar.nearbyMaxDbz !== null && radar.nearbyMaxDbz >= 22) {
    headline = 'Dry at your pin — showers nearby on radar';
    sublabel = `Live NEXRAD detects ${Math.round(radar.nearbyMaxDbz)} dBZ echoes within ~3 miles`;
  }

  return {
    headline,
    sublabel,
    hasPrecip,
    peakIntensity,
    radarGroundTruth: radar,
    points,
  };
}

/**
 * Compute model comparison entries and forecast agreement confidence across NWS, HRRR, NBM, ECMWF/GFS.
 */
export function buildModelConfidence(
  nwsHourly: NwsHourlyPeriod[],
  multiModel: OpenMeteoMultiModelPayload | null,
  region: USRegion,
  nowHourKey: string,
): ModelConfidence {
  const models: ModelComparisonEntry[] = [];

  // 1. NWS entry
  const nwsUpcoming = nwsHourly.filter((h) => localHourKey(h.startTime) >= nowHourKey);
  if (nwsUpcoming.length > 0) {
    const next24 = nwsUpcoming.slice(0, 24);
    const day3 = nwsUpcoming.slice(48, 72);
    models.push({
      id: 'nws',
      name: 'NWS Official',
      subtitle: 'Local meteorologist 2.5 km grid',
      available: true,
      next24hHighF: Math.round(Math.max(...next24.map((h) => h.tempF))),
      next24hLowF: Math.round(Math.min(...next24.map((h) => h.tempF))),
      next24hPrecipIn: null, // NWS hourly endpoint exposes PoP, not QPF inches
      day3HighF: day3.length ? Math.round(Math.max(...day3.map((h) => h.tempF))) : null,
      day3LowF: day3.length ? Math.round(Math.min(...day3.map((h) => h.tempF))) : null,
      hourlyTemps: next24.slice(0, 24).map((h) => ({
        time: h.startTime.slice(0, 16),
        tempF: Math.round(h.tempF),
        precipIn: null,
      })),
    });
  }

  const mmHourly = multiModel?.hourly;
  const mmTimes = (mmHourly?.time ?? []) as string[];
  const startIdx = Math.max(
    0,
    mmTimes.findIndex((t) => localHourKey(t) >= nowHourKey),
  );

  const specs: Array<{
    id: ModelComparisonEntry['id'];
    suffix: string;
    name: string;
    subtitle: string;
  }> =
    region === 'conus'
      ? [
          {
            id: 'hrrr',
            suffix: 'ncep_hrrr_conus',
            name: 'NOAA HRRR',
            subtitle: '3 km hourly rapid-refresh',
          },
          {
            id: 'nbm',
            suffix: 'ncep_nbm_conus',
            name: 'NOAA NBM',
            subtitle: 'National Blend of Models',
          },
          {
            id: 'ecmwf',
            suffix: 'ecmwf_ifs025',
            name: 'ECMWF IFS',
            subtitle: 'European global gold standard',
          },
        ]
      : [
          {
            id: 'gfs',
            suffix: 'gfs_seamless',
            name: 'NOAA GFS',
            subtitle: 'Global Forecast System',
          },
          {
            id: 'ecmwf',
            suffix: 'ecmwf_ifs025',
            name: 'ECMWF IFS',
            subtitle: 'European global gold standard',
          },
        ];

  for (const spec of specs) {
    const tempsArr = mmHourly?.[`temperature_2m_${spec.suffix}`] as
      | Array<number | null>
      | undefined;
    const precipsArr = mmHourly?.[`precipitation_${spec.suffix}`] as
      | Array<number | null>
      | undefined;

    if (!tempsArr || !mmTimes.length) {
      models.push({
        id: spec.id,
        name: spec.name,
        subtitle: spec.subtitle,
        available: false,
        next24hHighF: null,
        next24hLowF: null,
        next24hPrecipIn: null,
        day3HighF: null,
        day3LowF: null,
        hourlyTemps: [],
      });
      continue;
    }

    const slice24Temps: number[] = [];
    let slice24Precip = 0;
    let hasPrecipData = false;
    const hourlyTemps: ModelComparisonEntry['hourlyTemps'] = [];

    for (let i = startIdx; i < Math.min(mmTimes.length, startIdx + 24); i++) {
      const t = tempsArr[i];
      const p = precipsArr?.[i] ?? null;
      if (t !== null && t !== undefined) slice24Temps.push(t);
      if (p !== null && p !== undefined) {
        slice24Precip += p;
        hasPrecipData = true;
      }
      hourlyTemps.push({
        time: mmTimes[i],
        tempF: t !== null && t !== undefined ? Math.round(t) : null,
        precipIn: p !== null && p !== undefined ? Number(p.toFixed(3)) : null,
      });
    }

    const sliceDay3Temps: number[] = [];
    for (let i = startIdx + 48; i < Math.min(mmTimes.length, startIdx + 72); i++) {
      const t = tempsArr[i];
      if (t !== null && t !== undefined) sliceDay3Temps.push(t);
    }

    models.push({
      id: spec.id,
      name: spec.name,
      subtitle: spec.subtitle,
      available: slice24Temps.length > 0,
      next24hHighF: slice24Temps.length ? Math.round(Math.max(...slice24Temps)) : null,
      next24hLowF: slice24Temps.length ? Math.round(Math.min(...slice24Temps)) : null,
      next24hPrecipIn: hasPrecipData ? Number(slice24Precip.toFixed(2)) : null,
      day3HighF: sliceDay3Temps.length ? Math.round(Math.max(...sliceDay3Temps)) : null,
      day3LowF: sliceDay3Temps.length ? Math.round(Math.min(...sliceDay3Temps)) : null,
      hourlyTemps,
    });
  }

  const availableHighs = models
    .map((m) => m.next24hHighF)
    .filter((v): v is number => v !== null);
  const availablePrecips = models
    .map((m) => m.next24hPrecipIn)
    .filter((v): v is number => v !== null);

  const tempSpread24hF =
    availableHighs.length >= 2
      ? Math.max(...availableHighs) - Math.min(...availableHighs)
      : 0;
  const precipSpread24hIn =
    availablePrecips.length >= 2
      ? Number((Math.max(...availablePrecips) - Math.min(...availablePrecips)).toFixed(2))
      : 0;

  let level: ModelConfidence['level'] = 'high';
  let label = 'High agreement';
  let summary = 'NWS and numerical models closely agree over the next 24 hours.';

  if (tempSpread24hF >= 7 || precipSpread24hIn >= 0.4) {
    level = 'split';
    label =
      precipSpread24hIn >= 0.4
        ? 'Models split on precip'
        : 'Models split on temps';
    summary = `Forecast models diverge by ${tempSpread24hF}°F in highs${
      precipSpread24hIn >= 0.15 ? ` and ${precipSpread24hIn.toFixed(2)}" in rain totals` : ''
    }. Tap to inspect each model.`;
  } else if (tempSpread24hF >= 4 || precipSpread24hIn >= 0.15) {
    level = 'moderate';
    label = 'Moderate agreement';
    summary = `Models agree on the overall trend with a ${tempSpread24hF}°F spread in 24-hour highs.`;
  }

  return {
    level,
    label,
    summary,
    tempSpread24hF,
    precipSpread24hIn,
    models,
  };
}

/**
 * Blend NWS human-refined forecasts + live ASOS obs + Open-Meteo (HRRR/NBM/ECMWF) + live NEXRAD
 * into PublicSky's unified ForecastResponse.
 */
export function blendForecast(params: {
  lat: number;
  lon: number;
  snappedLat: number;
  snappedLon: number;
  requestedName?: string;
  region: USRegion;
  nws: NwsBundle;
  openMeteo: OpenMeteoForecastPayload;
  multiModel: OpenMeteoMultiModelPayload | null;
  radar: RadarGroundTruth;
}): ForecastResponse {
  const { lat, lon, snappedLat, snappedLon, requestedName, region, nws, openMeteo, multiModel, radar } =
    params;

  const nowIso = new Date().toISOString();
  const omCur = openMeteo.current;
  const currentTimeStr = omCur?.time ?? openMeteo.hourly.time[0];
  const nowHourKey = localHourKey(currentTimeStr);

  // Build map of NWS hourly periods keyed by local YYYY-MM-DDTHH
  const nwsHourlyMap = new Map<string, NwsHourlyPeriod>();
  for (const p of nws.hourly) {
    nwsHourlyMap.set(localHourKey(p.startTime), p);
  }

  // Current conditions: prefer fresh NWS ASOS/AWOS station obs (selectBestStationObservation already enforces <=120m with <=75m preference)
  let useStation = false;
  if (nws.observation && nws.observation.tempF !== null) {
    const obsAgeMs = Date.now() - Date.parse(nws.observation.observedAt);
    if (Number.isFinite(obsAgeMs) && obsAgeMs <= 120 * 60 * 1000 && obsAgeMs > -15 * 60 * 1000) {
      useStation = true;
    }
  }

  const omIsDay = (omCur?.is_day ?? 1) === 1;
  const omCond = wmoToCondition(omCur?.weather_code, omIsDay);
  const nwsCurrentHour = nwsHourlyMap.get(nowHourKey);

  const currentTempF = useStation
    ? nws.observation!.tempF!
    : omCur?.temperature_2m ?? nwsCurrentHour?.tempF ?? 60;
  const stationWindMph =
    (useStation ? nws.observation!.windSpeedMph : null) ?? omCur?.wind_speed_10m ?? 0;

  let currentFeelsLikeF: number;
  if (useStation) {
    if (nws.observation!.feelsLikeF !== null) {
      currentFeelsLikeF = nws.observation!.feelsLikeF;
    } else if (currentTempF <= 50 && stationWindMph >= 3) {
      // Official NWS Wind Chill formula so feels-like stays physically consistent with live station temp
      const vPow = Math.pow(stationWindMph, 0.16);
      currentFeelsLikeF =
        35.74 + 0.6215 * currentTempF - 35.75 * vPow + 0.4275 * currentTempF * vPow;
    } else {
      currentFeelsLikeF = currentTempF;
    }
  } else {
    currentFeelsLikeF = omCur?.apparent_temperature ?? currentTempF;
  }

  let currentCondition =
    (useStation && nws.observation?.condition) ||
    nwsCurrentHour?.shortForecast ||
    omCond.condition;
  let currentIcon =
    useStation && nws.observation?.condition
      ? nwsTextToIcon(nws.observation.condition, omIsDay)
      : nwsCurrentHour
        ? nwsCurrentHour.icon
        : omCond.icon;

  // If live NEXRAD detects active moderate/heavy precip overhead while station says dry, reflect it
  if (radar.available && radar.intensity !== 'none' && radar.dbz !== null && radar.dbz >= 25) {
    if (!currentCondition.toLowerCase().match(/rain|snow|shower|storm|drizzle|sleet/)) {
      currentCondition = currentTempF <= 32 ? 'Snow' : radar.dbz >= 40 ? 'Heavy Rain' : 'Light Rain';
      currentIcon = currentTempF <= 32 ? 'snow' : radar.dbz >= 40 ? 'heavy-rain' : 'rain';
    }
  }

  const currentHourIdx = Math.max(
    0,
    openMeteo.hourly.time.findIndex((t) => localHourKey(t) >= nowHourKey),
  );

  // Compute 3-hour sea-level barometric pressure tendency (past 3h when available, else upcoming 3h)
  const hourlyPressureArr = openMeteo.hourly.pressure_msl ?? openMeteo.hourly.surface_pressure;
  const resolvedPressureMb =
    (useStation ? nws.observation!.pressureMb : null) ??
    (omCur?.pressure_msl ?? omCur?.surface_pressure
      ? Math.round((omCur?.pressure_msl ?? omCur?.surface_pressure)!)
      : hourlyPressureArr?.[currentHourIdx] != null
        ? Math.round(hourlyPressureArr[currentHourIdx]!)
        : null);

  let pressureDeltaMb3h: number | null = null;
  let pressureTrend: PressureTrend | null = null;
  if (hourlyPressureArr && hourlyPressureArr.length > currentHourIdx) {
    const pNow = hourlyPressureArr[currentHourIdx];
    const pPrev3 = currentHourIdx >= 3 ? hourlyPressureArr[currentHourIdx - 3] : null;
    const pNext3 =
      currentHourIdx + 3 < hourlyPressureArr.length
        ? hourlyPressureArr[currentHourIdx + 3]
        : null;
    if (pNow != null && pPrev3 != null) {
      pressureDeltaMb3h = Number((pNow - pPrev3).toFixed(1));
    } else if (pNow != null && pNext3 != null) {
      pressureDeltaMb3h = Number((pNext3 - pNow).toFixed(1));
    }
    if (pressureDeltaMb3h !== null) {
      pressureTrend =
        pressureDeltaMb3h >= 1.5
          ? 'rising'
          : pressureDeltaMb3h <= -1.5
            ? 'falling'
            : 'steady';
    }
  }

  const current: CurrentConditions = {
    time: currentTimeStr,
    tempF: Number(currentTempF.toFixed(1)),
    feelsLikeF: Number(currentFeelsLikeF.toFixed(1)),
    dewPointF: Number(
      (
        (useStation ? nws.observation!.dewPointF : null) ??
        omCur?.dew_point_2m ??
        openMeteo.hourly.dew_point_2m[currentHourIdx] ??
        currentTempF - 10
      ).toFixed(1),
    ),
    humidity: Math.round(
      (useStation ? nws.observation!.humidity : null) ??
        omCur?.relative_humidity_2m ??
        openMeteo.hourly.relative_humidity_2m[currentHourIdx] ??
        50,
    ),
    windSpeedMph: Number(
      (
        (useStation ? nws.observation!.windSpeedMph : null) ??
        omCur?.wind_speed_10m ??
        0
      ).toFixed(1),
    ),
    windGustMph:
      (useStation ? nws.observation!.windGustMph : null) ??
      (omCur?.wind_gusts_10m !== undefined ? Number(omCur.wind_gusts_10m.toFixed(1)) : null),
    windDirDeg:
      (useStation ? nws.observation!.windDirDeg : null) ?? omCur?.wind_direction_10m ?? null,
    uvIndex:
      openMeteo.hourly.uv_index[currentHourIdx] !== null &&
      openMeteo.hourly.uv_index[currentHourIdx] !== undefined
        ? Number(openMeteo.hourly.uv_index[currentHourIdx]!.toFixed(1))
        : null,
    visibilityMi:
      (useStation ? nws.observation!.visibilityMi : null) ??
      (openMeteo.hourly.visibility?.[currentHourIdx] != null
        ? Math.min(10, Number(metersToMiles(openMeteo.hourly.visibility[currentHourIdx]!).toFixed(1)))
        : null),
    pressureMb: resolvedPressureMb,
    pressureTrend,
    pressureDeltaMb3h,
    cloudCover: omCur?.cloud_cover !== undefined ? Math.round(omCur.cloud_cover) : null,
    condition: currentCondition,
    icon: currentIcon,
    isDay: omIsDay,
    stationName: useStation ? nws.observation!.stationName : null,
    stationId: useStation ? nws.observation!.stationId : null,
    observedAt: useStation ? nws.observation!.observedAt : nowIso,
    source: useStation ? 'nws-station' : 'open-meteo',
  };

  // Build blended hourly array across all 7 days so daily expandable rows can also show hourly details
  const allHourly: HourlyPoint[] = [];
  for (let i = currentHourIdx; i < openMeteo.hourly.time.length; i++) {
    const time = openMeteo.hourly.time[i];
    const key = localHourKey(time);
    const nwsH = nwsHourlyMap.get(key);
    const omTemp = openMeteo.hourly.temperature_2m[i] ?? currentTempF;
    const isDay = (openMeteo.hourly.is_day[i] ?? 1) === 1;
    const omWmo = wmoToCondition(openMeteo.hourly.weather_code[i], isDay);

    // Blend NWS human-refined temperature (65%) with HRRR/NBM Open-Meteo (35%) in first 48h
    const hoursAhead = i - currentHourIdx;
    const blendedTemp =
      nwsH && hoursAhead < 48
        ? nwsH.tempF * 0.65 + omTemp * 0.35
        : nwsH
          ? nwsH.tempF * 0.5 + omTemp * 0.5
          : omTemp;

    const omProb = openMeteo.hourly.precipitation_probability[i] ?? 0;
    const blendedProb = nwsH ? Math.round(nwsH.precipProb * 0.6 + omProb * 0.4) : Math.round(omProb);

    const tempDiff = blendedTemp - omTemp;
    const omFeels = openMeteo.hourly.apparent_temperature[i] ?? omTemp;

    allHourly.push({
      time,
      tempF: Number(blendedTemp.toFixed(1)),
      feelsLikeF: Number((omFeels + tempDiff).toFixed(1)),
      dewPointF: Number(
        (nwsH?.dewPointF ?? openMeteo.hourly.dew_point_2m[i] ?? blendedTemp - 10).toFixed(1),
      ),
      humidity: Math.round(nwsH?.humidity ?? openMeteo.hourly.relative_humidity_2m[i] ?? 50),
      precipProb: Math.min(100, Math.max(0, blendedProb)),
      precipIn: Number((openMeteo.hourly.precipitation[i] ?? 0).toFixed(3)),
      snowIn: Number(((openMeteo.hourly.snowfall[i] ?? 0) * 0.393701).toFixed(2)),
      windSpeedMph: Number(
        (nwsH
          ? nwsH.windSpeedMph * 0.5 + (openMeteo.hourly.wind_speed_10m[i] ?? nwsH.windSpeedMph) * 0.5
          : (openMeteo.hourly.wind_speed_10m[i] ?? 0)
        ).toFixed(1),
      ),
      windGustMph:
        openMeteo.hourly.wind_gusts_10m[i] != null
          ? Number(openMeteo.hourly.wind_gusts_10m[i]!.toFixed(1))
          : null,
      windDirDeg: nwsH?.windDirDeg ?? openMeteo.hourly.wind_direction_10m[i] ?? null,
      uvIndex: Number((openMeteo.hourly.uv_index[i] ?? 0).toFixed(1)),
      cloudCover: Math.round(openMeteo.hourly.cloud_cover[i] ?? 0),
      visibilityMi:
        openMeteo.hourly.visibility?.[i] != null
          ? Math.min(10, Number(metersToMiles(openMeteo.hourly.visibility[i]!).toFixed(1)))
          : null,
      pressureMb:
        hourlyPressureArr?.[i] != null ? Math.round(hourlyPressureArr[i]!) : null,
      condition: nwsH?.shortForecast ?? omWmo.condition,
      icon: nwsH?.icon ?? omWmo.icon,
      isDay,
    });
  }

  const hourly48 = allHourly.slice(0, 48);

  // Map NWS daily narrative summaries by local YYYY-MM-DD
  const nwsDayByDate = new Map<
    string,
    { dayHigh?: number; nightLow?: number; summary?: string; short?: string; precipProb?: number }
  >();
  for (const dp of nws.dailyPeriods) {
    const dk = localDateKey(dp.startTime);
    const existing = nwsDayByDate.get(dk) ?? {};
    if (dp.isDaytime) {
      existing.dayHigh = dp.tempF;
      existing.summary = dp.detailedForecast;
      existing.short = dp.shortForecast;
      existing.precipProb = Math.max(existing.precipProb ?? 0, dp.precipProb);
    } else {
      existing.nightLow = dp.tempF;
      if (!existing.summary) existing.summary = dp.detailedForecast;
      if (!existing.short) existing.short = dp.shortForecast;
      existing.precipProb = Math.max(existing.precipProb ?? 0, dp.precipProb);
    }
    nwsDayByDate.set(dk, existing);
  }

  // Group hourly by local date for expandable 7-day rows
  const hourlyByDate = new Map<string, HourlyPoint[]>();
  for (const h of allHourly) {
    const dk = localDateKey(h.time);
    const arr = hourlyByDate.get(dk);
    if (arr) arr.push(h);
    else hourlyByDate.set(dk, [h]);
  }

  const daily: DailyPoint[] = [];
  const d = openMeteo.daily;
  for (let i = 0; i < Math.min(7, d.time.length); i++) {
    const date = d.time[i];
    const nwsD = nwsDayByDate.get(date);
    const omHigh = d.temperature_2m_max[i] ?? currentTempF;
    const omLow = d.temperature_2m_min[i] ?? currentTempF - 10;

    // Blend NWS official highs/lows with Open-Meteo/ECMWF
    const high =
      nwsD?.dayHigh !== undefined ? nwsD.dayHigh * 0.6 + omHigh * 0.4 : omHigh;
    const low =
      nwsD?.nightLow !== undefined ? nwsD.nightLow * 0.5 + omLow * 0.5 : omLow;

    const omDailyCond = wmoToCondition(d.weather_code[i], true);
    const shortCondition = nwsD?.short || omDailyCond.condition;
    const icon = nwsD?.short ? nwsTextToIcon(nwsD.short, true) : omDailyCond.icon;
    const precipProb = Math.round(
      nwsD?.precipProb !== undefined
        ? nwsD.precipProb * 0.6 + (d.precipitation_probability_max[i] ?? 0) * 0.4
        : (d.precipitation_probability_max[i] ?? 0),
    );
    const precipIn = Number((d.precipitation_sum[i] ?? 0).toFixed(2));
    const snowIn = Number(((d.snowfall_sum[i] ?? 0) * 0.393701).toFixed(2));
    const windMaxMph = Number((d.wind_speed_10m_max[i] ?? 0).toFixed(1));
    const uvMax = Number((d.uv_index_max[i] ?? 0).toFixed(1));

    const synthesizedSummary = `${shortCondition} with a high near ${Math.round(high)}° and low around ${Math.round(low)}°.${
      precipProb >= 20 ? ` ${precipProb}% chance of precipitation.` : ''
    } Winds up to ${Math.round(windMaxMph)} mph.`;

    // Ensure Today's high/low envelope always encompasses the live observed temperature
    const rawDayHigh = Math.max(high, low);
    const rawDayLow = Math.min(high, low);
    const finalHigh = i === 0 ? Math.max(rawDayHigh, current.tempF) : rawDayHigh;
    const finalLow = i === 0 ? Math.min(rawDayLow, current.tempF) : rawDayLow;

    daily.push({
      date,
      tempHighF: Number(finalHigh.toFixed(1)),
      tempLowF: Number(finalLow.toFixed(1)),
      precipProb: Math.min(100, Math.max(0, precipProb)),
      precipIn,
      snowIn,
      windMaxMph,
      uvMax,
      sunrise: d.sunrise[i] ?? null,
      sunset: d.sunset[i] ?? null,
      summary: nwsD?.summary || synthesizedSummary,
      shortCondition,
      icon,
      hourly: hourlyByDate.get(date) ?? [],
    });
  }

  const nextHour = buildNextHourForecast(openMeteo, radar, current.tempF);
  const confidence = buildModelConfidence(nws.hourly, multiModel, region, nowHourKey);

  // Dark Sky-style time- & transition-aware "Story of the Sky" headline
  const headline = buildSkyStory(
    {
      current,
      nextHour,
      hourly: hourly48,
      daily,
    },
    'imperial',
  );

  // Build nearby live NWS station list with distance in miles from the user's actual coordinates
  const rawStations =
    nws.nearbyObservations && nws.nearbyObservations.length > 0
      ? nws.nearbyObservations
      : nws.observation && nws.observation.tempF !== null
        ? [nws.observation]
        : [];

  const nearbyStations: NearbyStationObservation[] = rawStations
    .filter((s): s is typeof s & { tempF: number } => s.tempF !== null && Number.isFinite(s.tempF))
    .map((s) => {
      const dist =
        s.lat != null && s.lon != null
          ? Number(haversineDistanceMiles(lat, lon, s.lat, s.lon).toFixed(1))
          : null;
      let feels = s.feelsLikeF;
      const wMph = s.windSpeedMph ?? 0;
      if (feels === null && s.tempF <= 50 && wMph >= 3) {
        const vp = Math.pow(wMph, 0.16);
        feels = 35.74 + 0.6215 * s.tempF - 35.75 * vp + 0.4275 * s.tempF * vp;
      }
      return {
        stationId: s.stationId,
        stationName: s.stationName,
        distanceMi: dist,
        observedAt: s.observedAt,
        tempF: Number(s.tempF.toFixed(1)),
        feelsLikeF: feels !== null ? Number(feels.toFixed(1)) : null,
        dewPointF: s.dewPointF !== null ? Number(s.dewPointF.toFixed(1)) : null,
        humidity: s.humidity,
        windSpeedMph: s.windSpeedMph !== null ? Number(s.windSpeedMph.toFixed(1)) : null,
        windGustMph: s.windGustMph !== null ? Number(s.windGustMph.toFixed(1)) : null,
        windDirDeg: s.windDirDeg,
        visibilityMi: s.visibilityMi,
        pressureMb: s.pressureMb,
        condition: s.condition,
      };
    })
    .sort((a, b) => (a.distanceMi ?? 999) - (b.distanceMi ?? 999));

  const locationName =
    requestedName?.trim() ||
    (nws.point?.city && nws.point?.state
      ? `${nws.point.city}, ${nws.point.state}`
      : nws.point?.city || `${lat.toFixed(2)}, ${lon.toFixed(2)}`);

  return {
    location: {
      lat,
      lon,
      snappedLat,
      snappedLon,
      name: locationName,
      state: nws.point?.state || null,
      region,
      timezone: openMeteo.timezone || nws.point?.timezone || 'America/Chicago',
      timezoneAbbr: openMeteo.timezone_abbreviation || 'LT',
      elevationFt:
        openMeteo.elevation !== undefined ? Math.round(metersToFeet(openMeteo.elevation)) : null,
    },
    fetchedAt: nowIso,
    degradedNws: !nws.ok,
    headline,
    current,
    nextHour,
    hourly: hourly48,
    daily,
    alerts: nws.alerts,
    confidence,
    nearbyStations,
    radar: getRadarConfigForRegion(region),
  };
}
