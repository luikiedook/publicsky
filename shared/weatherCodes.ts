import type { PrecipIntensity, PrecipType, WeatherIconKey } from './types';

export function cToF(c: number): number {
  return (c * 9) / 5 + 32;
}

export function fToC(f: number): number {
  return ((f - 32) * 5) / 9;
}

export function mmToIn(mm: number): number {
  return mm / 25.4;
}

export function inToMm(inches: number): number {
  return inches * 25.4;
}

export function kmhToMph(kmh: number): number {
  return kmh * 0.621371;
}

export function mphToKmh(mph: number): number {
  return mph / 0.621371;
}

export function msToMph(ms: number): number {
  return ms * 2.236936;
}

export function metersToMiles(m: number): number {
  return m / 1609.344;
}

export function metersToFeet(m: number): number {
  return m * 3.28084;
}

export function compassDirection(deg: number | null): string {
  if (deg === null || !Number.isFinite(deg)) return '';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export function classifyPrecipRateMmHr(mmHr: number): PrecipIntensity {
  if (mmHr < 0.08) return 'none';
  if (mmHr < 0.5) return 'drizzle';
  if (mmHr < 2.5) return 'light';
  if (mmHr < 7.6) return 'moderate';
  return 'heavy';
}

export function intensityRank(intensity: PrecipIntensity): number {
  switch (intensity) {
    case 'none':
      return 0;
    case 'drizzle':
      return 1;
    case 'light':
      return 2;
    case 'moderate':
      return 3;
    case 'heavy':
      return 4;
  }
}

export function precipTypeFromWmoCode(
  code: number | null | undefined,
  tempF?: number,
): PrecipType {
  if (code === null || code === undefined) return 'none';
  if (
    code === 71 ||
    code === 73 ||
    code === 75 ||
    code === 77 ||
    code === 85 ||
    code === 86
  ) {
    return 'snow';
  }
  if (code === 56 || code === 57 || code === 66 || code === 67) {
    return 'mix';
  }
  if (
    (code >= 51 && code <= 65) ||
    (code >= 80 && code <= 82) ||
    code >= 95
  ) {
    if (tempF !== undefined && tempF <= 32) return 'snow';
    if (tempF !== undefined && tempF <= 35) return 'mix';
    return 'rain';
  }
  return 'none';
}

export function wmoToCondition(
  code: number | null | undefined,
  isDay: boolean,
): { condition: string; icon: WeatherIconKey } {
  switch (code) {
    case 0:
      return {
        condition: 'Clear',
        icon: isDay ? 'clear-day' : 'clear-night',
      };
    case 1:
      return {
        condition: 'Mostly Clear',
        icon: isDay ? 'clear-day' : 'clear-night',
      };
    case 2:
      return {
        condition: 'Partly Cloudy',
        icon: isDay ? 'partly-cloudy-day' : 'partly-cloudy-night',
      };
    case 3:
      return { condition: 'Overcast', icon: 'cloudy' };
    case 45:
    case 48:
      return { condition: 'Fog', icon: 'fog' };
    case 51:
    case 53:
    case 55:
      return { condition: 'Drizzle', icon: 'drizzle' };
    case 56:
    case 57:
      return { condition: 'Freezing Drizzle', icon: 'freezing-rain' };
    case 61:
      return { condition: 'Light Rain', icon: 'rain' };
    case 63:
      return { condition: 'Rain', icon: 'rain' };
    case 65:
      return { condition: 'Heavy Rain', icon: 'heavy-rain' };
    case 66:
    case 67:
      return { condition: 'Freezing Rain', icon: 'freezing-rain' };
    case 71:
      return { condition: 'Light Snow', icon: 'snow' };
    case 73:
      return { condition: 'Snow', icon: 'snow' };
    case 75:
      return { condition: 'Heavy Snow', icon: 'heavy-snow' };
    case 77:
      return { condition: 'Snow Grains', icon: 'snow' };
    case 80:
      return { condition: 'Light Showers', icon: 'rain' };
    case 81:
      return { condition: 'Showers', icon: 'rain' };
    case 82:
      return { condition: 'Heavy Showers', icon: 'heavy-rain' };
    case 85:
    case 86:
      return { condition: 'Snow Showers', icon: 'snow' };
    case 95:
      return { condition: 'Thunderstorm', icon: 'thunderstorm' };
    case 96:
    case 99:
      return { condition: 'Severe Thunderstorm', icon: 'thunderstorm' };
    default:
      return {
        condition: 'Partly Cloudy',
        icon: isDay ? 'partly-cloudy-day' : 'partly-cloudy-night',
      };
  }
}

export function nwsTextToIcon(text: string, isDay: boolean): WeatherIconKey {
  const lower = text.toLowerCase();
  if (lower.includes('thunder') || lower.includes('t-storm')) {
    return 'thunderstorm';
  }
  if (lower.includes('freezing')) return 'freezing-rain';
  if (lower.includes('sleet') || lower.includes('wintry mix') || lower.includes('ice pellets')) {
    return 'sleet';
  }
  if (lower.includes('heavy snow') || lower.includes('blizzard')) {
    return 'heavy-snow';
  }
  if (lower.includes('snow') || lower.includes('flurr')) return 'snow';
  if (lower.includes('heavy rain')) return 'heavy-rain';
  if (lower.includes('drizzle') || lower.includes('sprinkle')) return 'drizzle';
  if (lower.includes('rain') || lower.includes('shower')) return 'rain';
  if (lower.includes('fog') || lower.includes('mist') || lower.includes('haze') || lower.includes('smoke')) {
    return 'fog';
  }
  if (lower.includes('breezy') || lower.includes('windy') || lower.includes('blustery')) {
    return 'wind';
  }
  if (lower.includes('overcast') || lower.includes('mostly cloudy') || lower.includes('cloudy')) {
    return 'cloudy';
  }
  if (lower.includes('partly') || lower.includes('scattered')) {
    return isDay ? 'partly-cloudy-day' : 'partly-cloudy-night';
  }
  return isDay ? 'clear-day' : 'clear-night';
}
