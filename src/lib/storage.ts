import type {
  ForecastResponse,
  PushAlertPreferences,
  RadarMapMode,
  RadarPaletteId,
  SavedLocation,
  TextSizePreference,
  ThemePreference,
  UnitSystem,
} from '../../shared/types';

const KEYS = {
  savedLocations: 'publicsky:saved-locations:v1',
  activeLocation: 'publicsky:active-location:v1',
  locationChosen: 'publicsky:location-chosen:v1',
  units: 'publicsky:units:v1',
  theme: 'color-scheme', // Matches index.html inline FOUC-prevention script
  textSize: 'publicsky:text-size:v1', // Matches index.html inline FOUC-prevention script
  lastForecastPrefix: 'publicsky:last-forecast:',
  radarPalette: 'publicsky:radar-palette:v1',
  radarClouds: 'publicsky:radar-clouds:v1',
  radarLightning: 'publicsky:radar-lightning:v1',
  radarMode: 'publicsky:radar-mode:v1',
  dismissedAlerts: 'publicsky:dismissed-alerts:v1',
  pushEnabled: 'publicsky:push-enabled:v1',
  pushPrefs: 'publicsky:push-prefs:v1',
  visitCount: 'publicsky:visit-count:v1',
  installDismissedAt: 'publicsky:install-dismissed-at:v1',
  preferredStation: 'publicsky:preferred-station:v1',
};

export const DEFAULT_US_LOCATIONS: SavedLocation[] = [
  { id: 'chicago-il', name: 'Chicago', state: 'IL', lat: 41.8781, lon: -87.6298 },
  { id: 'seattle-wa', name: 'Seattle', state: 'WA', lat: 47.6062, lon: -122.3321 },
  { id: 'new-york-ny', name: 'New York', state: 'NY', lat: 40.7128, lon: -74.006 },
  { id: 'honolulu-hi', name: 'Honolulu', state: 'HI', lat: 21.3069, lon: -157.8583 },
];

export function loadSavedLocations(): SavedLocation[] {
  try {
    const raw = localStorage.getItem(KEYS.savedLocations);
    if (!raw) return DEFAULT_US_LOCATIONS.slice(0, 3);
    const parsed = JSON.parse(raw) as SavedLocation[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_US_LOCATIONS.slice(0, 3);
  } catch {
    return DEFAULT_US_LOCATIONS.slice(0, 3);
  }
}

export function saveSavedLocations(locations: SavedLocation[]): void {
  try {
    localStorage.setItem(KEYS.savedLocations, JSON.stringify(locations));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadActiveLocation(): SavedLocation {
  try {
    const raw = localStorage.getItem(KEYS.activeLocation);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedLocation;
      if (parsed && Number.isFinite(parsed.lat) && Number.isFinite(parsed.lon)) {
        return parsed;
      }
    }
  } catch {
    // fallback
  }
  return DEFAULT_US_LOCATIONS[0];
}

export function saveActiveLocation(loc: SavedLocation): void {
  try {
    localStorage.setItem(KEYS.activeLocation, JSON.stringify(loc));
  } catch {
    // ignore
  }
}

export function loadUnits(): UnitSystem {
  try {
    const raw = localStorage.getItem(KEYS.units);
    if (raw === 'metric' || raw === 'imperial') return raw;
  } catch {
    // ignore
  }
  return 'imperial';
}

export function saveUnits(units: UnitSystem): void {
  try {
    localStorage.setItem(KEYS.units, units);
  } catch {
    // ignore
  }
}

export function loadThemePreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(KEYS.theme);
    if (raw === 'light' || raw === 'dark') return raw;
  } catch {
    // ignore
  }
  return 'system';
}

export function applyThemePreference(pref: ThemePreference): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const content = pref === 'system' ? 'light dark' : pref;
  if (meta) {
    meta.setAttribute('content', content);
  }
  try {
    if (pref === 'system') {
      localStorage.removeItem(KEYS.theme);
    } else {
      localStorage.setItem(KEYS.theme, pref);
    }
  } catch {
    // ignore storage errors; scheme is still applied to DOM
  }
}

export function saveLastForecast(locId: string, data: ForecastResponse): void {
  try {
    localStorage.setItem(
      `${KEYS.lastForecastPrefix}${locId}`,
      JSON.stringify({ savedAt: new Date().toISOString(), data }),
    );
  } catch {
    // ignore
  }
}

export function loadLastForecast(
  locId: string,
): { savedAt: string; data: ForecastResponse } | null {
  try {
    const raw = localStorage.getItem(`${KEYS.lastForecastPrefix}${locId}`);
    if (!raw) return null;
    return JSON.parse(raw) as { savedAt: string; data: ForecastResponse };
  } catch {
    return null;
  }
}

export function hasChosenLocation(): boolean {
  try {
    return localStorage.getItem(KEYS.locationChosen) === '1';
  } catch {
    return true;
  }
}

export function markLocationChosen(): void {
  try {
    localStorage.setItem(KEYS.locationChosen, '1');
  } catch {
    // ignore
  }
}

export function loadRadarPalette(): RadarPaletteId {
  try {
    const raw = localStorage.getItem(KEYS.radarPalette);
    if (raw === 'darksky' || raw === 'universal-blue' || raw === 'classic' || raw === 'nexrad') {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'darksky';
}

export function saveRadarPalette(palette: RadarPaletteId): void {
  try {
    localStorage.setItem(KEYS.radarPalette, palette);
  } catch {
    // ignore
  }
}

export function loadRadarClouds(): boolean {
  try {
    return localStorage.getItem(KEYS.radarClouds) === '1';
  } catch {
    return false;
  }
}

export function saveRadarClouds(enabled: boolean): void {
  try {
    localStorage.setItem(KEYS.radarClouds, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadRadarLightning(): boolean {
  try {
    const raw = localStorage.getItem(KEYS.radarLightning);
    if (raw === '0') return false;
    if (raw === '1') return true;
  } catch {
    // ignore
  }
  return true;
}

export function saveRadarLightning(enabled: boolean): void {
  try {
    localStorage.setItem(KEYS.radarLightning, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadRadarMode(): RadarMapMode {
  try {
    const raw = localStorage.getItem(KEYS.radarMode);
    if (raw === 'wind' || raw === 'radar') return raw;
  } catch {
    // ignore
  }
  return 'radar';
}

export function saveRadarMode(mode: RadarMapMode): void {
  try {
    localStorage.setItem(KEYS.radarMode, mode);
  } catch {
    // ignore
  }
}

export function loadDismissedAlertIds(): string[] {
  try {
    const raw = localStorage.getItem(KEYS.dismissedAlerts);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string').slice(0, 50)
      : [];
  } catch {
    return [];
  }
}

export function saveDismissedAlertIds(ids: string[]): void {
  try {
    localStorage.setItem(KEYS.dismissedAlerts, JSON.stringify(ids.slice(0, 50)));
  } catch {
    // ignore
  }
}

export function loadTextSizePreference(): TextSizePreference {
  try {
    const raw = localStorage.getItem(KEYS.textSize);
    if (raw === 'large' || raw === 'xlarge') return raw;
  } catch {
    // ignore
  }
  return 'default';
}

export function applyTextSizePreference(pref: TextSizePreference): void {
  if (typeof document !== 'undefined') {
    if (pref === 'default') {
      delete document.documentElement.dataset.textSize;
    } else {
      document.documentElement.dataset.textSize = pref;
    }
  }
  try {
    if (pref === 'default') {
      localStorage.removeItem(KEYS.textSize);
    } else {
      localStorage.setItem(KEYS.textSize, pref);
    }
  } catch {
    // ignore storage errors; attribute is still applied to DOM
  }
}

export const DEFAULT_PUSH_PREFERENCES: PushAlertPreferences = {
  rainAlerts: true,
  severeAlerts: true,
  quietStartHour: 22,
  quietEndHour: 7,
};

export function loadPushEnabled(): boolean {
  try {
    return localStorage.getItem(KEYS.pushEnabled) === '1';
  } catch {
    return false;
  }
}

export function savePushEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(KEYS.pushEnabled, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadPushPreferences(): PushAlertPreferences {
  try {
    const raw = localStorage.getItem(KEYS.pushPrefs);
    if (!raw) return DEFAULT_PUSH_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<PushAlertPreferences>;
    return {
      rainAlerts: parsed.rainAlerts !== false,
      severeAlerts: parsed.severeAlerts !== false,
      quietStartHour:
        typeof parsed.quietStartHour === 'number' ? parsed.quietStartHour : null,
      quietEndHour: typeof parsed.quietEndHour === 'number' ? parsed.quietEndHour : null,
    };
  } catch {
    return DEFAULT_PUSH_PREFERENCES;
  }
}

export function savePushPreferences(prefs: PushAlertPreferences): void {
  try {
    localStorage.setItem(KEYS.pushPrefs, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

const SESSION_VISIT_KEY = 'publicsky:session-counted:v1';

/**
 * Increment visit counter once per browser session so returning users can be shown
 * a gentle "Add to Home Screen" prompt on their 2nd+ visit.
 */
export function recordAndLoadVisitCount(): number {
  try {
    const prev = Number(localStorage.getItem(KEYS.visitCount) ?? '0');
    const safePrev = Number.isFinite(prev) && prev >= 0 ? Math.floor(prev) : 0;
    if (sessionStorage.getItem(SESSION_VISIT_KEY) === '1') {
      return Math.max(1, safePrev);
    }
    const next = safePrev + 1;
    localStorage.setItem(KEYS.visitCount, String(next));
    sessionStorage.setItem(SESSION_VISIT_KEY, '1');
    return next;
  } catch {
    return 1;
  }
}

export function isInstallPromptDismissed(nowMs = Date.now(), cooldownDays = 30): boolean {
  try {
    const raw = localStorage.getItem(KEYS.installDismissedAt);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return nowMs - ts < cooldownDays * 86_400_000;
  } catch {
    return false;
  }
}

export function dismissInstallPrompt(nowMs = Date.now()): void {
  try {
    localStorage.setItem(KEYS.installDismissedAt, String(nowMs));
  } catch {
    // ignore
  }
}

export function loadPreferredStationId(): string | null {
  try {
    const raw = localStorage.getItem(KEYS.preferredStation)?.trim();
    return raw ? raw : null;
  } catch {
    return null;
  }
}

export function savePreferredStationId(stationId: string | null): void {
  try {
    if (!stationId) {
      localStorage.removeItem(KEYS.preferredStation);
    } else {
      localStorage.setItem(KEYS.preferredStation, stationId);
    }
  } catch {
    // ignore
  }
}
