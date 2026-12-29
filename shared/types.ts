export type USRegion =
  | 'conus'
  | 'alaska'
  | 'hawaii'
  | 'puerto_rico'
  | 'territories'
  | 'outside_us';

export type WeatherIconKey =
  | 'clear-day'
  | 'clear-night'
  | 'partly-cloudy-day'
  | 'partly-cloudy-night'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'heavy-rain'
  | 'freezing-rain'
  | 'sleet'
  | 'snow'
  | 'heavy-snow'
  | 'thunderstorm'
  | 'wind';

export type PrecipIntensity = 'none' | 'drizzle' | 'light' | 'moderate' | 'heavy';
export type PrecipType = 'none' | 'rain' | 'snow' | 'mix';
export type PressureTrend = 'rising' | 'falling' | 'steady';
export type UnitSystem = 'imperial' | 'metric';
export type ThemePreference = 'system' | 'light' | 'dark';
export type TextSizePreference = 'default' | 'large' | 'xlarge';
export type RadarPaletteId = 'darksky' | 'universal-blue' | 'classic' | 'nexrad';
export type RadarMapMode = 'radar' | 'wind';

export interface WindFieldBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface WindFieldFrame {
  /** UTC ISO timestamp for this frame (e.g. "2026-12-23T03:15:00Z"). */
  time: string;
  /** Hours from now (0 for live current conditions, 3..24 for forecast steps). */
  offsetHours: number;
  /** Row-major south-to-north, west-to-east eastward wind component (mph, + = blowing East). */
  u: number[];
  /** Row-major south-to-north, west-to-east northward wind component (mph, + = blowing North). */
  v: number[];
  /** Row-major south-to-north, west-to-east 10m wind gusts (mph). */
  gust: number[];
}

export interface WindFieldResponse {
  provider: 'open-meteo';
  generatedAt: string;
  rows: number;
  cols: number;
  bounds: WindFieldBounds;
  frames: WindFieldFrame[];
}

export interface LightningFlash {
  lat: number;
  lon: number;
  timeEpochSec: number;
}

export interface LightningResponse {
  provider: 'noaa-goes-glm';
  satellite: 'GOES-19' | 'GOES-18';
  generatedAt: string;
  windowMinutes: number;
  pendingGranules: number;
  flashes: LightningFlash[];
}

export interface RadarManifestFrame {
  id: string;
  timeEpochSec: number;
  kind: 'past' | 'now' | 'future';
  /** LibreWXR path prefix (e.g. "/v2/radar/1797856200"). */
  path?: string;
  /** Full raster tile URL template for non-LibreWXR fallback frames (NOAA MRMS). */
  tileUrl?: string;
}

export interface RadarSatelliteFrame {
  id: string;
  timeEpochSec: number;
  path: string;
}

export interface RadarManifestResponse {
  provider: 'librewxr' | 'noaa-mrms';
  host: string;
  generatedAt: string;
  frames: RadarManifestFrame[];
  satelliteFrames: RadarSatelliteFrame[];
}

export interface SavedLocation {
  id: string;
  name: string;
  state: string | null;
  lat: number;
  lon: number;
  isCurrentLocation?: boolean;
}

export interface GeocodeResult {
  id: string;
  name: string;
  admin1: string | null;
  postalCode: string | null;
  lat: number;
  lon: number;
  region: USRegion;
  displayName: string;
}

export interface RadarGroundTruth {
  available: boolean;
  dbz: number | null;
  nearbyMaxDbz: number | null;
  intensity: PrecipIntensity;
  precipRateMmHr: number;
  observedAt: string;
  source: 'iem-nexrad-n0q' | 'unavailable';
}

export interface NextHourPoint {
  time: string;
  minutesFromNow: number;
  precipRateMmHr: number;
  precipProb: number;
  intensity: PrecipIntensity;
  precipType: PrecipType;
  source: 'nexrad' | 'hrrr' | 'blended';
}

export interface NextHourForecast {
  headline: string;
  sublabel: string;
  hasPrecip: boolean;
  peakIntensity: PrecipIntensity;
  radarGroundTruth: RadarGroundTruth;
  points: NextHourPoint[];
}

export interface CurrentConditions {
  time: string;
  tempF: number;
  feelsLikeF: number;
  dewPointF: number;
  humidity: number;
  windSpeedMph: number;
  windGustMph: number | null;
  windDirDeg: number | null;
  uvIndex: number | null;
  visibilityMi: number | null;
  pressureMb: number | null;
  pressureTrend?: PressureTrend | null;
  pressureDeltaMb3h?: number | null;
  cloudCover: number | null;
  condition: string;
  icon: WeatherIconKey;
  isDay: boolean;
  stationName: string | null;
  stationId: string | null;
  observedAt: string;
  source: 'nws-station' | 'open-meteo';
}

export interface HourlyPoint {
  time: string;
  tempF: number;
  feelsLikeF: number;
  dewPointF: number;
  humidity: number;
  precipProb: number;
  precipIn: number;
  snowIn: number;
  windSpeedMph: number;
  windGustMph: number | null;
  windDirDeg: number | null;
  uvIndex: number;
  cloudCover: number;
  visibilityMi?: number | null;
  pressureMb?: number | null;
  condition: string;
  icon: WeatherIconKey;
  isDay: boolean;
}

export interface DailyPoint {
  date: string;
  tempHighF: number;
  tempLowF: number;
  precipProb: number;
  precipIn: number;
  snowIn: number;
  windMaxMph: number;
  uvMax: number;
  sunrise: string | null;
  sunset: string | null;
  summary: string;
  shortCondition: string;
  icon: WeatherIconKey;
  hourly: HourlyPoint[];
}

export interface WeatherAlert {
  id: string;
  event: string;
  severity: 'Extreme' | 'Severe' | 'Moderate' | 'Minor' | 'Unknown';
  urgency: string;
  headline: string;
  description: string;
  instruction: string | null;
  effective: string | null;
  expires: string | null;
  senderName: string;
}

export interface ModelComparisonEntry {
  id: 'nws' | 'hrrr' | 'nbm' | 'ecmwf' | 'gfs';
  name: string;
  subtitle: string;
  available: boolean;
  next24hHighF: number | null;
  next24hLowF: number | null;
  next24hPrecipIn: number | null;
  day3HighF: number | null;
  day3LowF: number | null;
  hourlyTemps: Array<{
    time: string;
    tempF: number | null;
    precipIn: number | null;
  }>;
}

export interface ModelConfidence {
  level: 'high' | 'moderate' | 'split';
  label: string;
  summary: string;
  tempSpread24hF: number;
  precipSpread24hIn: number;
  models: ModelComparisonEntry[];
}

export interface NearbyStationObservation {
  stationId: string;
  stationName: string;
  distanceMi: number | null;
  observedAt: string;
  tempF: number;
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

export interface ForecastResponse {
  location: {
    lat: number;
    lon: number;
    snappedLat: number;
    snappedLon: number;
    name: string;
    state: string | null;
    region: USRegion;
    timezone: string;
    timezoneAbbr: string;
    elevationFt: number | null;
  };
  fetchedAt: string;
  degradedNws: boolean;
  headline: string;
  current: CurrentConditions;
  nextHour: NextHourForecast;
  hourly: HourlyPoint[];
  daily: DailyPoint[];
  alerts: WeatherAlert[];
  confidence: ModelConfidence;
  nearbyStations?: NearbyStationObservation[];
  radar: {
    mode: 'conus' | 'mrms';
    mrmsRegion: 'alaska' | 'hawaii' | 'carib' | null;
    hrrrAvailable: boolean;
  };
}

export interface HistoryHourlyPoint {
  time: string;
  tempF: number;
  feelsLikeF: number;
  precipIn: number;
  snowIn: number;
  windSpeedMph: number;
  humidity: number | null;
  condition: string;
  icon: WeatherIconKey;
  isDay: boolean;
}

export interface HistoryResponse {
  location: {
    lat: number;
    lon: number;
    name: string;
    timezone: string;
  };
  date: string;
  dataset: 'ERA5-Land / ERA5';
  summary: {
    tempHighF: number;
    tempLowF: number;
    tempMeanF: number;
    precipIn: number;
    snowIn: number;
    windMaxMph: number;
    sunrise: string | null;
    sunset: string | null;
    condition: string;
    icon: WeatherIconKey;
  };
  hourly: HistoryHourlyPoint[];
}

export interface PushAlertPreferences {
  rainAlerts: boolean;
  severeAlerts: boolean;
  quietStartHour: number | null;
  quietEndHour: number | null;
}

export interface PushSubscriptionKeys {
  p256dh: string;
  auth: string;
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: PushSubscriptionKeys;
}

export interface PushSubscribeRequest {
  subscription: PushSubscriptionInput;
  lat: number;
  lon: number;
  locationName: string;
  timezone: string;
  units: UnitSystem;
  preferences: PushAlertPreferences;
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  kind: 'rain' | 'severe' | 'test';
  urgency: 'normal' | 'high';
}
