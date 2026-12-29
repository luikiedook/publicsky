import type {
  CurrentConditions,
  DailyPoint,
  HourlyPoint,
  NextHourForecast,
  UnitSystem,
} from './types';
import { fToC, mphToKmh } from './weatherCodes';

export interface SkyStoryInput {
  current: CurrentConditions;
  nextHour: NextHourForecast;
  hourly: HourlyPoint[];
  daily: DailyPoint[];
}

function fmtStoryTemp(tempF: number, units: UnitSystem): string {
  const val = units === 'metric' ? fToC(tempF) : tempF;
  return `${Math.round(val)}°`;
}

function fmtStoryWind(mph: number, units: UnitSystem): string {
  if (units === 'metric') {
    return `${Math.round(mphToKmh(mph))} km/h`;
  }
  return `${Math.round(mph)} mph`;
}

function fmtStoryHour(isoLocal: string): string {
  const hh = Number(isoLocal.slice(11, 13));
  if (!Number.isFinite(hh)) return isoLocal.slice(11, 16);
  if (hh === 0) return 'midnight';
  if (hh === 12) return 'noon';
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 || 12;
  return `${h12} ${period}`;
}

function normalizeNightCondition(cond: string): string {
  const lower = cond.trim().toLowerCase();
  if (lower === 'sunny' || lower === 'clear') return 'Clear';
  if (lower.includes('mostly sunny') || lower.includes('mostly clear')) return 'Mostly clear';
  if (lower.includes('partly sunny') || lower.includes('partly cloudy')) return 'Partly cloudy';
  if (lower.includes('mostly cloudy')) return 'Mostly cloudy';
  if (lower.includes('overcast') || lower === 'cloudy') return 'Overcast';
  if (lower.includes('fog')) return 'Patchy fog';
  return cond.trim() || 'Clear';
}

function normalizeDayCondition(cond: string): string {
  const lower = cond.trim().toLowerCase();
  if (lower === 'clear' || lower === 'sunny') return 'Clear';
  if (lower.includes('mostly sunny') || lower.includes('mostly clear')) return 'Mostly sunny';
  if (lower.includes('partly')) return 'Partly cloudy';
  if (lower.includes('mostly cloudy')) return 'Mostly cloudy';
  if (lower.includes('overcast') || lower === 'cloudy') return 'Overcast';
  if (lower.includes('fog')) return 'Foggy';
  return cond.trim() || 'Clear';
}

function isCloudyIcon(icon: HourlyPoint['icon']): boolean {
  return icon === 'cloudy' || icon === 'fog';
}

function isClearOrPartlyIcon(icon: HourlyPoint['icon']): boolean {
  return (
    icon === 'clear-day' ||
    icon === 'clear-night' ||
    icon === 'partly-cloudy-day' ||
    icon === 'partly-cloudy-night'
  );
}

function classifyHourlyPrecipNoun(h: HourlyPoint): string {
  if (h.icon === 'thunderstorm') return 'storms';
  if (h.icon === 'freezing-rain' || h.icon === 'sleet') return 'wintry mix';
  if (h.snowIn >= 0.05 || h.icon === 'snow' || h.icon === 'heavy-snow') return 'snow';
  if (h.icon === 'drizzle') return 'drizzle';
  return 'rain';
}

function isWetHour(h: HourlyPoint): boolean {
  return (
    h.precipProb >= 45 ||
    h.precipIn >= 0.02 ||
    h.snowIn >= 0.05 ||
    h.icon === 'thunderstorm' ||
    h.icon === 'rain' ||
    h.icon === 'heavy-rain' ||
    h.icon === 'snow' ||
    h.icon === 'heavy-snow' ||
    h.icon === 'freezing-rain' ||
    h.icon === 'sleet'
  );
}

/**
 * Build a Dark Sky-inspired, time- and transition-aware natural-language headline ("Story of the Sky").
 * Adapts to active precipitation, incoming fronts/rain within 18 hours, morning/afternoon warming,
 * and post-peak evening/overnight cooling — without ever saying "Sunny today" after dark.
 */
export function buildSkyStory(input: SkyStoryInput, units: UnitSystem = 'imperial'): string {
  const { current, nextHour, hourly, daily } = input;

  // 1. Active or imminent next-hour radar/HRRR precipitation always leads
  if (nextHour.hasPrecip && nextHour.headline) {
    return nextHour.headline;
  }

  const nowHour = Number(current.time.slice(11, 13));
  const safeNowHour = Number.isFinite(nowHour) ? nowHour : current.isDay ? 12 : 21;
  const todayDate = current.time.slice(0, 10) || daily[0]?.date || '';
  const upcoming18 = hourly.slice(1, 19);

  // 2. Incoming precipitation transition in the next 18 hours
  const firstWetIdx = upcoming18.findIndex(isWetHour);
  if (firstWetIdx !== -1 && !isWetHour(hourly[0] ?? ({ precipProb: 0, precipIn: 0, snowIn: 0, icon: current.icon } as HourlyPoint))) {
    const wetHour = upcoming18[firstWetIdx];
    const startLabel = fmtStoryHour(wetHour.time);
    const noun = classifyHourlyPrecipNoun(wetHour);
    const peakProb = Math.max(
      wetHour.precipProb,
      ...upcoming18.slice(firstWetIdx, Math.min(upcoming18.length, firstWetIdx + 4)).map((h) => h.precipProb),
    );
    const probTag = peakProb >= 35 ? ` (${Math.round(peakProb)}%)` : '';

    // Check if a sharp cold-front temperature drop follows within 12 hours
    const afterWindow = hourly.slice(firstWetIdx + 1, firstWetIdx + 13);
    const minAfter = afterWindow.length
      ? Math.min(...afterWindow.map((h) => h.tempF))
      : current.tempF;
    if (current.tempF - minAfter >= 14) {
      return `Dry until ${startLabel}, then ${noun}${probTag} and dropping to ${fmtStoryTemp(minAfter, units)}.`;
    }
    return `Dry until ${startLabel}, then ${noun} likely${probTag}.`;
  }

  // Optional breezy/windy clause if notable gusts arrive in the next 12 hours
  const next12 = hourly.slice(0, 12);
  let maxGust12 = current.windGustMph ?? current.windSpeedMph;
  let maxSustained12 = current.windSpeedMph;
  for (const h of next12) {
    maxSustained12 = Math.max(maxSustained12, h.windSpeedMph);
    maxGust12 = Math.max(maxGust12, h.windGustMph ?? h.windSpeedMph);
  }
  const windClause =
    maxGust12 >= 28
      ? `; gusts to ${fmtStoryWind(maxGust12, units)}`
      : maxSustained12 >= 18
        ? ', breezy'
        : '';

  // 3. Evening & Night (6 PM .. 4:59 AM): talk about tonight's low or early-morning warm-up
  if (safeNowHour >= 18 || safeNowHour < 5) {
    // Look across overnight hours through 10 AM
    const overnightWindow = hourly.slice(0, 15).filter((_, idx) => {
      const hh = Number(hourly[idx].time.slice(11, 13));
      return idx === 0 || hh >= 18 || hh <= 10;
    });

    let lowPoint: HourlyPoint | null = null;
    for (const h of overnightWindow) {
      if (!lowPoint || h.tempF < lowPoint.tempF) {
        lowPoint = h;
      }
    }

    const nightSky = normalizeNightCondition(
      overnightWindow[1]?.condition || current.condition,
    );

    if (lowPoint && current.tempF - lowPoint.tempF >= 4) {
      return `${nightSky} tonight${windClause}, dropping to ${fmtStoryTemp(lowPoint.tempF, units)} by ${fmtStoryHour(lowPoint.time)}.`;
    }

    // Already near the overnight bottom (e.g. pre-dawn 3-4 AM, or steady mild night)
    const upcomingDay = safeNowHour < 5 ? daily[0] : daily[1] ?? daily[0];
    if (upcomingDay) {
      const dayWord = safeNowHour < 5 ? 'today' : 'tomorrow';
      if (upcomingDay.tempHighF - current.tempF >= 6) {
        return `${nightSky} near ${fmtStoryTemp(lowPoint?.tempF ?? current.tempF, units)} early, warming to ${fmtStoryTemp(upcomingDay.tempHighF, units)} ${dayWord}.`;
      }
    }

    return `${nightSky} overnight${windClause}, low near ${fmtStoryTemp(lowPoint?.tempF ?? daily[0]?.tempLowF ?? current.tempF, units)}.`;
  }

  // 4. Late Afternoon (3 PM .. 5:59 PM): bridge late-day conditions into tonight's cooling
  if (safeNowHour >= 15) {
    const remainingToday = hourly.filter(
      (h) => h.time.slice(0, 10) === todayDate && Number(h.time.slice(11, 13)) <= 19,
    );
    let latePeak: HourlyPoint | null = null;
    for (const h of remainingToday) {
      if (!latePeak || h.tempF > latePeak.tempF) latePeak = h;
    }

    // If still climbing meaningfully late afternoon (common in Texas/summer where peak is 4-5 PM!)
    if (latePeak && latePeak.tempF - current.tempF >= 3.5) {
      const daySky = normalizeDayCondition(current.condition);
      return `${daySky} this afternoon${windClause}, reaching ${fmtStoryTemp(latePeak.tempF, units)} around ${fmtStoryHour(latePeak.time)}.`;
    }

    const tonightSlice = hourly.slice(1, 16);
    const overnightLow = tonightSlice.length
      ? Math.min(...tonightSlice.map((h) => h.tempF))
      : daily[0]?.tempLowF ?? current.tempF;
    const eveSky = normalizeDayCondition(hourly[1]?.condition || current.condition);
    return `${eveSky} through this evening${windClause}, cooling to ${fmtStoryTemp(overnightLow, units)} overnight.`;
  }

  // 5. Morning & Midday (5 AM .. 2:59 PM): describe sky evolution and daytime peak/front
  const daytimeHours = hourly.filter(
    (h) => h.time.slice(0, 10) === todayDate && Number(h.time.slice(11, 13)) <= 19,
  );

  let peakHour: HourlyPoint | null = null;
  let troughHour: HourlyPoint | null = null;
  for (const h of daytimeHours) {
    if (!peakHour || h.tempF > peakHour.tempF) peakHour = h;
    if (!troughHour || h.tempF < troughHour.tempF) troughHour = h;
  }

  // Detect sky clearing or clouding over between morning and afternoon
  const morningSample = daytimeHours.slice(0, 3);
  const afternoonSample = daytimeHours.filter((h) => {
    const hh = Number(h.time.slice(11, 13));
    return hh >= 13 && hh <= 17;
  });

  const morningCloudy =
    morningSample.length > 0 && morningSample.every((h) => isCloudyIcon(h.icon));
  const afternoonClear =
    afternoonSample.length > 0 && afternoonSample.some((h) => isClearOrPartlyIcon(h.icon)) &&
    !afternoonSample.every((h) => isCloudyIcon(h.icon));
  const morningClear =
    morningSample.length > 0 && morningSample.every((h) => isClearOrPartlyIcon(h.icon));
  const afternoonCloudy =
    afternoonSample.length >= 2 && afternoonSample.every((h) => isCloudyIcon(h.icon));

  let skyLead: string;
  if (morningCloudy && afternoonClear) {
    skyLead = 'Clouds clearing this afternoon';
  } else if (morningClear && afternoonCloudy) {
    skyLead = 'Increasing clouds this afternoon';
  } else {
    const baseSky = normalizeDayCondition(
      afternoonSample[0]?.condition || daily[0]?.shortCondition || current.condition,
    );
    skyLead =
      baseSky === 'Clear'
        ? 'Clear throughout the day'
        : `${baseSky} today`;
  }

  // Daytime cold front passage (temperatures falling steadily during daylight!)
  if (troughHour && current.tempF - troughHour.tempF >= 7 && (!peakHour || peakHour.tempF - current.tempF < 3)) {
    return `${skyLead}${windClause}, falling to ${fmtStoryTemp(troughHour.tempF, units)} by ${fmtStoryHour(troughHour.time)}.`;
  }

  const targetHighF = Math.max(peakHour?.tempF ?? -999, daily[0]?.tempHighF ?? current.tempF);
  if (peakHour && targetHighF - current.tempF >= 4) {
    return `${skyLead}${windClause}, warming to ${fmtStoryTemp(targetHighF, units)} by ${fmtStoryHour(peakHour.time)}.`;
  }

  return `${skyLead}${windClause}, high near ${fmtStoryTemp(Math.max(current.tempF, targetHighF), units)}.`;
}
