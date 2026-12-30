import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  CloudSun,
  History,
  Loader2,
  MapPin,
  Navigation,
  Radar,
  RefreshCw,
  Settings,
  WifiOff,
  X,
} from 'lucide-react';
import { hasMovedSignificantly } from '../shared/geo';
import type {
  DailyPoint,
  ForecastResponse,
  HourlyPoint,
  PushAlertPreferences,
  SavedLocation,
  TextSizePreference,
  ThemePreference,
  UnitSystem,
} from '../shared/types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PushAlertsDialog } from './features/alerts/PushAlertsDialog';
import { AlertBanner } from './features/forecast/AlertBanner';
import { ConditionsDetailDialog } from './features/forecast/ConditionsDetailDialog';
import { DailyForecast } from './features/forecast/DailyForecast';
import { HeroCurrent } from './features/forecast/HeroCurrent';
import { HourDetailDialog } from './features/forecast/HourDetailDialog';
import { HourlyTimeline } from './features/forecast/HourlyTimeline';
import { LazyRadarPreview } from './features/forecast/LazyRadarPreview';
import { ModelCompareDialog } from './features/forecast/ModelCompareDialog';
import { MoonCard } from './features/forecast/MoonCard';
import {
  applyPreferredStation,
  NearbyStationsDialog,
} from './features/forecast/NearbyStationsDialog';
import { NextHourPrecip } from './features/forecast/NextHourPrecip';
import {
  getSkyBackdrop,
  getSkyTimePhase,
  type ConditionMetricId,
} from './features/forecast/skyTheme';
import { LocationDialog } from './features/locations/LocationDialog';
import { InstallPromptBanner } from './features/onboarding/InstallPromptBanner';
import { WelcomeScreen } from './features/onboarding/WelcomeScreen';
import { SettingsDialog } from './features/settings/SettingsDialog';
import { ShareCardDialog } from './features/share/ShareCardDialog';
import {
  renderDailyShareCard,
  renderForecastShareCard,
  renderHourlyShareCard,
  renderRadarShareCard,
  renderWeeklyShareCard,
  type RadarSnapshotInput,
  type ShareCardArtifact,
} from './features/share/shareCardRenderer';
import { TimeMachineView } from './features/timemachine/TimeMachineView';

const RadarView = lazy(() =>
  import('./features/radar/RadarView').then((m) => ({
    default: m.RadarView,
  })),
);
import {
  ApiError,
  buildShareUrl,
  fetchForecast,
  parseDeepLinkFromUrl,
  parseLocationFromUrl,
  type ShareUrlTarget,
} from './lib/api';
import { DONATION_LABEL, DONATION_URL } from './lib/config';
import {
  formatDayName,
  formatGeolocationError,
  formatHourWithWeekday,
  formatRelativeAge,
  isIosDevice,
} from './lib/format';
import { isForecastStale } from './lib/freshness';
import { syncActivePushSubscription } from './lib/pushClient';
import {
  applyTextSizePreference,
  applyThemePreference,
  hasChosenLocation,
  loadActiveLocation,
  loadLastForecast,
  loadPreferredStationId,
  loadPushEnabled,
  loadPushPreferences,
  loadSavedLocations,
  loadTextSizePreference,
  loadThemePreference,
  loadUnits,
  markLocationChosen,
  saveActiveLocation,
  saveLastForecast,
  savePreferredStationId,
  savePushEnabled,
  savePushPreferences,
  saveRadarMode,
  saveSavedLocations,
  saveUnits,
} from './lib/storage';
import { useInstallPrompt } from './lib/useInstallPrompt';

type TabId = 'forecast' | 'radar' | 'timemachine';

const GPS_RESUME_COOLDOWN_MS = 2 * 60_000;
const GPS_WATCH_MIN_INTERVAL_MS = 90_000;
const GPS_MOVE_THRESHOLD_MILES = 0.5;

export function App() {
  const initialDeepLinkRef = useRef<ShareUrlTarget | null>(parseDeepLinkFromUrl());
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const link = initialDeepLinkRef.current;
    if (link?.tab === 'radar') {
      if (link.mode) saveRadarMode(link.mode);
      return 'radar';
    }
    return 'forecast';
  });
  const [savedLocations, setSavedLocations] = useState<SavedLocation[]>(() => loadSavedLocations());
  const [activeLocation, setActiveLocation] = useState<SavedLocation>(
    () => parseLocationFromUrl() ?? loadActiveLocation(),
  );
  const [units, setUnits] = useState<UnitSystem>(() => loadUnits());
  const [theme, setTheme] = useState<ThemePreference>(() => loadThemePreference());
  const [textSize, setTextSize] = useState<TextSizePreference>(() => loadTextSizePreference());
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true,
  );

  const [forecast, setForecast] = useState<ForecastResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineCachedAt, setOfflineCachedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setClockTick] = useState(0);

  const inFlightRef = useRef(false);
  const requestSeqRef = useRef(0);
  const forecastRef = useRef<ForecastResponse | null>(null);
  forecastRef.current = forecast;
  const offlineRef = useRef<string | null>(null);
  offlineRef.current = offlineCachedAt;
  const activeLocationRef = useRef<SavedLocation>(activeLocation);
  activeLocationRef.current = activeLocation;
  const gpsInFlightRef = useRef(false);
  const lastGpsCheckMsRef = useRef(0);

  const [locationDialogOpen, setLocationDialogOpen] = useState(false);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [modelDialogOpen, setModelDialogOpen] = useState(false);
  const [conditionsDialogMetric, setConditionsDialogMetric] =
    useState<ConditionMetricId | null>(null);
  const [stationsDialogOpen, setStationsDialogOpen] = useState(false);
  const [preferredStationId, setPreferredStationId] = useState<string | null>(() =>
    loadPreferredStationId(),
  );
  const [pushDialogOpen, setPushDialogOpen] = useState(false);
  const [pushEnabled, setPushEnabled] = useState<boolean>(() => loadPushEnabled());
  const [pushPrefs, setPushPrefs] = useState<PushAlertPreferences>(() => loadPushPreferences());
  const lastPushSyncSigRef = useRef<string>('');

  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [shareDialogTitle, setShareDialogTitle] = useState('Share Weather Card');
  const [shareForecastMode, setShareForecastMode] = useState<'now' | 'weekly' | null>(null);
  const [shareTarget, setShareTarget] = useState<ShareUrlTarget | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareArtifact, setShareArtifact] = useState<ShareCardArtifact | null>(null);

  const [hourDetail, setHourDetail] = useState<{
    hours: HourlyPoint[];
    index: number;
  } | null>(null);
  const [highlightedDayDate, setHighlightedDayDate] = useState<string | null>(null);

  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [showWelcome, setShowWelcome] = useState<boolean>(
    () => !parseLocationFromUrl() && !hasChosenLocation(),
  );

  const effectiveForecast = useMemo(
    () => (forecast ? applyPreferredStation(forecast, preferredStationId) : null),
    [forecast, preferredStationId],
  );
  const isStationPinned = Boolean(
    preferredStationId &&
      forecast?.nearbyStations?.some((s) => s.stationId === preferredStationId),
  );

  const installPrompt = useInstallPrompt(!showWelcome);
  const resolvedDark = theme === 'dark' || (theme === 'system' && systemDark);
  const pageSkyGlow = effectiveForecast
    ? getSkyBackdrop(
        effectiveForecast.current.icon,
        getSkyTimePhase(
          effectiveForecast.current.time,
          effectiveForecast.daily[0]?.sunrise,
          effectiveForecast.daily[0]?.sunset,
          effectiveForecast.current.isDay,
        ),
        resolvedDark,
      ).pageGlow
    : undefined;

  // Track OS color scheme changes & cross-tab storage sync (Modern Web Guidance)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onMqChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onMqChange);

    const onStorage = (e: StorageEvent) => {
      if (e.key === 'color-scheme') {
        const next = loadThemePreference();
        setTheme(next);
        applyThemePreference(next);
      } else if (e.key === 'publicsky:text-size:v1') {
        const next = loadTextSizePreference();
        setTextSize(next);
        applyTextSizePreference(next);
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      mq.removeEventListener('change', onMqChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const handleChangeTheme = (next: ThemePreference) => {
    setTheme(next);
    applyThemePreference(next);
  };

  const handleChangeTextSize = (next: TextSizePreference) => {
    setTextSize(next);
    applyTextSizePreference(next);
  };

  const handleChangeUnits = (next: UnitSystem) => {
    setUnits(next);
    saveUnits(next);
  };

  const loadWeather = useCallback(
    async (
      loc: SavedLocation,
      opts?: { nocache?: boolean; silent?: boolean; signal?: AbortSignal },
    ) => {
      // For automatic GPS tracking, omit `name` so the Worker resolves the real NWS City, ST
      const label = loc.isCurrentLocation
        ? undefined
        : loc.state
          ? `${loc.name}, ${loc.state}`
          : loc.name;
      const seq = ++requestSeqRef.current;
      inFlightRef.current = true;
      if (opts?.nocache || opts?.silent) setRefreshing(true);
      else setLoading(true);
      if (!opts?.silent) {
        setError(null);
        setOfflineCachedAt(null);
      }

      try {
        const data = await fetchForecast(loc.lat, loc.lon, label, opts);
        if (seq !== requestSeqRef.current) return;
        setForecast(data);
        setOfflineCachedAt(null);
        setError(null);
        saveLastForecast(loc.id, data);
        if (loc.isCurrentLocation && data.location.name) {
          saveActiveLocation({
            ...loc,
            name: data.location.name,
            state: data.location.state,
          });
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (seq !== requestSeqRef.current) return;

        // On silent background auto-refresh, keep the currently rendered forecast intact
        if (opts?.silent && forecastRef.current) return;

        // If offline or upstream hiccup, show last cached forecast cleanly
        const cached = loadLastForecast(loc.id);
        if (cached && !(err instanceof ApiError && err.code === 'OUTSIDE_US')) {
          setForecast(cached.data);
          setOfflineCachedAt(cached.savedAt);
        } else {
          setError(err instanceof Error ? err.message : 'Unable to load weather forecast.');
        }
      } finally {
        if (seq === requestSeqRef.current) {
          inFlightRef.current = false;
          if (!opts?.signal?.aborted) {
            setLoading(false);
            setRefreshing(false);
          }
        }
      }
    },
    [],
  );

  const syncCurrentLocation = useCallback(
    (opts?: {
      silent?: boolean;
      forceForecastRefresh?: boolean;
      freshFix?: boolean;
      onSuccess?: () => void;
    }) => {
      const silent = opts?.silent ?? false;
      const forceForecastRefresh = opts?.forceForecastRefresh ?? false;
      const freshFix = opts?.freshFix ?? !silent;

      if (!('geolocation' in navigator)) {
        if (!silent) setGpsError('Geolocation is not supported by this browser.');
        if (forceForecastRefresh) {
          void loadWeather(activeLocationRef.current, { nocache: true, silent });
        }
        return;
      }

      if (gpsInFlightRef.current) return;
      gpsInFlightRef.current = true;
      if (!silent) {
        setGpsLoading(true);
        setGpsError(null);
      } else if (forceForecastRefresh) {
        setRefreshing(true);
      }

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          gpsInFlightRef.current = false;
          lastGpsCheckMsRef.current = Date.now();
          const lat = Number(pos.coords.latitude.toFixed(4));
          const lon = Number(pos.coords.longitude.toFixed(4));
          const prev = activeLocationRef.current;
          const moved =
            !prev.isCurrentLocation ||
            hasMovedSignificantly(prev.lat, prev.lon, lat, lon, GPS_MOVE_THRESHOLD_MILES);

          if (moved) {
            const loc: SavedLocation = {
              id: 'current-location',
              name: 'Current Location',
              state: null,
              lat,
              lon,
              isCurrentLocation: true,
            };
            markLocationChosen();
            setShowWelcome(false);
            setGpsError(null);
            setActiveLocation(loc);
          } else if (forceForecastRefresh) {
            void loadWeather(prev, { nocache: true, silent });
          } else if (silent) {
            setRefreshing(false);
          }

          setGpsLoading(false);
          opts?.onSuccess?.();
        },
        (geoErr) => {
          gpsInFlightRef.current = false;
          setGpsLoading(false);
          if (!silent) {
            setGpsError(formatGeolocationError(geoErr.code, isIosDevice()));
          } else if (forceForecastRefresh) {
            void loadWeather(activeLocationRef.current, { nocache: true, silent: true });
          } else {
            setRefreshing(false);
          }
        },
        {
          enableHighAccuracy: false,
          timeout: silent ? 12_000 : 15_000,
          maximumAge: freshFix ? 0 : 60_000,
        },
      );
    },
    [loadWeather],
  );

  const refreshIfStale = useCallback(
    (forceWhenOffline = false) => {
      if (inFlightRef.current) return;
      const current = forecastRef.current;
      const stale = current
        ? isForecastStale(current.fetchedAt, current.nextHour.hasPrecip)
        : false;
      const shouldRecoverOffline = forceWhenOffline && offlineRef.current !== null;

      if (
        activeLocationRef.current.isCurrentLocation &&
        Date.now() - lastGpsCheckMsRef.current >= GPS_RESUME_COOLDOWN_MS
      ) {
        syncCurrentLocation({
          silent: true,
          forceForecastRefresh: stale || shouldRecoverOffline,
        });
        return;
      }

      if (current && (stale || shouldRecoverOffline)) {
        void loadWeather(activeLocationRef.current, { nocache: true, silent: true });
      }
    },
    [loadWeather, syncCurrentLocation],
  );

  // On cold launch in Follow My Location mode, immediately check if the phone moved
  useEffect(() => {
    if (activeLocationRef.current.isCurrentLocation) {
      syncCurrentLocation({ silent: true, freshFix: true });
    }
  }, [syncCurrentLocation]);

  // Foreground-only GPS watch while Follow My Location is active (pauses when backgrounded)
  useEffect(() => {
    if (!activeLocation.isCurrentLocation || !('geolocation' in navigator)) return;

    let watchId: number | null = null;

    const startWatch = () => {
      if (watchId !== null || document.visibilityState !== 'visible') return;
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const now = Date.now();
          if (now - lastGpsCheckMsRef.current < GPS_WATCH_MIN_INTERVAL_MS) return;
          const lat = Number(pos.coords.latitude.toFixed(4));
          const lon = Number(pos.coords.longitude.toFixed(4));
          const prev = activeLocationRef.current;
          if (
            prev.isCurrentLocation &&
            hasMovedSignificantly(prev.lat, prev.lon, lat, lon, GPS_MOVE_THRESHOLD_MILES)
          ) {
            lastGpsCheckMsRef.current = now;
            setActiveLocation({
              id: 'current-location',
              name: 'Current Location',
              state: null,
              lat,
              lon,
              isCurrentLocation: true,
            });
          }
        },
        () => {
          // Silently ignore transient watchPosition errors while foregrounded
        },
        { enableHighAccuracy: false, maximumAge: 60_000, timeout: 20_000 },
      );
    };

    const stopWatch = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') startWatch();
      else stopWatch();
    };

    startWatch();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stopWatch();
    };
  }, [activeLocation.isCurrentLocation]);

  // Auto-refresh stale forecast on app resume, focus, reconnect, and 60-second heartbeat
  useEffect(() => {
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        setClockTick((n) => n + 1);
        refreshIfStale(true);
      }
    };
    const onFocusOrPageShow = () => {
      setClockTick((n) => n + 1);
      refreshIfStale(true);
    };
    const onOnline = () => {
      refreshIfStale(true);
    };

    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onFocusOrPageShow);
    window.addEventListener('pageshow', onFocusOrPageShow);
    window.addEventListener('online', onOnline);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setClockTick((n) => n + 1);
        refreshIfStale(false);
      }
    }, 60_000);

    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onFocusOrPageShow);
      window.removeEventListener('pageshow', onFocusOrPageShow);
      window.removeEventListener('online', onOnline);
      window.clearInterval(intervalId);
    };
  }, [refreshIfStale]);

  // Also check freshness whenever the user returns to the main Forecast tab
  useEffect(() => {
    if (activeTab === 'forecast') {
      refreshIfStale(true);
    }
  }, [activeTab, refreshIfStale]);

  // Load forecast whenever active location changes & keep URL synced (deferred during first-visit welcome)
  useEffect(() => {
    if (showWelcome) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    saveActiveLocation(activeLocation);

    if (activeLocation.isCurrentLocation) {
      // Keep the browser URL clean so reopening/restoring the tab keeps Follow My Location active
      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } else {
      const url = new URL(window.location.href);
      url.searchParams.set('lat', activeLocation.lat.toFixed(4));
      url.searchParams.set('lon', activeLocation.lon.toFixed(4));
      url.searchParams.set(
        'name',
        activeLocation.state
          ? `${activeLocation.name}, ${activeLocation.state}`
          : activeLocation.name,
      );
      if (!initialDeepLinkRef.current) {
        url.searchParams.delete('hour');
        url.searchParams.delete('day');
        url.searchParams.delete('view');
        url.searchParams.delete('tab');
        url.searchParams.delete('mode');
      }
      window.history.replaceState({}, '', url.toString());
    }

    void loadWeather(activeLocation, { signal: controller.signal });
    return () => controller.abort();
  }, [activeLocation, loadWeather, showWelcome]);

  // Apply one-time shared deep link (?hour=, ?day=, ?view=weekly, ?tab=radar&mode=wind) once forecast arrives
  useEffect(() => {
    const link = initialDeepLinkRef.current;
    if (!link || !forecast) return;
    initialDeepLinkRef.current = null;

    if (link.hour) {
      const hourPrefix = link.hour.slice(0, 13);
      const slice36 = forecast.hourly.slice(0, 36);
      const idx36 = slice36.findIndex((h) => h.time.slice(0, 13) === hourPrefix);
      if (idx36 !== -1) {
        setActiveTab('forecast');
        setHourDetail({ hours: slice36, index: idx36 });
        return;
      }
      for (const day of forecast.daily) {
        const dayIdx = day.hourly.findIndex((h) => h.time.slice(0, 13) === hourPrefix);
        if (dayIdx !== -1) {
          setActiveTab('forecast');
          setHighlightedDayDate(day.date);
          setHourDetail({ hours: day.hourly, index: dayIdx });
          return;
        }
      }
      return;
    }

    if (link.day) {
      const matchingDay = forecast.daily.find((d) => d.date === link.day);
      if (matchingDay) {
        setActiveTab('forecast');
        setHighlightedDayDate(matchingDay.date);
        window.setTimeout(() => {
          document
            .getElementById(`day-${matchingDay.date}`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
      }
      return;
    }

    if (link.view === 'weekly') {
      setActiveTab('forecast');
      window.setTimeout(() => {
        document
          .getElementById('weekly-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
      return;
    }

    if (link.tab === 'radar') {
      if (link.mode) saveRadarMode(link.mode);
      setActiveTab('radar');
    }
  }, [forecast]);

  // Keep push alert coordinates synced whenever location or units change while alerts are active
  useEffect(() => {
    if (!pushEnabled || !forecast) return;
    const { lat, lon, name, timezone } = forecast.location;
    const sig = `${lat.toFixed(3)},${lon.toFixed(3)},${name},${units},${pushPrefs.rainAlerts},${pushPrefs.severeAlerts},${pushPrefs.quietStartHour},${pushPrefs.quietEndHour}`;
    if (lastPushSyncSigRef.current === sig) return;
    lastPushSyncSigRef.current = sig;
    void syncActivePushSubscription({
      lat,
      lon,
      locationName: name,
      timezone,
      units,
      preferences: pushPrefs,
    });
  }, [pushEnabled, forecast, units, pushPrefs]);

  // Revoke generated PNG blob URLs when replaced or unmounted
  useEffect(() => {
    return () => {
      if (shareArtifact?.previewUrl) {
        URL.revokeObjectURL(shareArtifact.previewUrl);
      }
    };
  }, [shareArtifact]);

  const handleAddSavedLocation = (loc: SavedLocation) => {
    setSavedLocations((prev) => {
      const exists = prev.some(
        (p) => Math.abs(p.lat - loc.lat) < 0.01 && Math.abs(p.lon - loc.lon) < 0.01,
      );
      if (exists) return prev;
      const next = [loc, ...prev].slice(0, 12);
      saveSavedLocations(next);
      return next;
    });
  };

  const handleRemoveSavedLocation = (id: string) => {
    setSavedLocations((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveSavedLocations(next);
      return next;
    });
  };

  const handleSelectLocation = (loc: SavedLocation) => {
    markLocationChosen();
    setShowWelcome(false);
    setActiveLocation(loc);
  };

  const handleWelcomePickLocation = (loc: SavedLocation) => {
    handleAddSavedLocation(loc);
    handleSelectLocation(loc);
  };

  const handlePushStateChange = useCallback((enabled: boolean, prefs: PushAlertPreferences) => {
    setPushEnabled(enabled);
    setPushPrefs(prefs);
    savePushEnabled(enabled);
    savePushPreferences(prefs);
  }, []);

  const handleSelectPreferredStation = useCallback((stationId: string | null) => {
    setPreferredStationId(stationId);
    savePreferredStationId(stationId);
  }, []);

  const handleShareForecast = async (mode: 'now' | 'weekly' = 'now') => {
    if (!effectiveForecast) return;
    setShareDialogTitle('Share Forecast Card');
    setShareForecastMode(mode);
    setShareTarget(mode === 'weekly' ? { view: 'weekly' } : null);
    setShareDialogOpen(true);
    setShareLoading(true);
    setShareError(null);
    setShareArtifact(null);
    try {
      const artifact =
        mode === 'weekly'
          ? await renderWeeklyShareCard(effectiveForecast, units)
          : await renderForecastShareCard(effectiveForecast, units);
      setShareArtifact(artifact);
    } catch (err: unknown) {
      setShareError(err instanceof Error ? err.message : 'Unable to generate forecast image.');
    } finally {
      setShareLoading(false);
    }
  };

  const handleShareHour = async (hour: HourlyPoint, surroundingHours: HourlyPoint[]) => {
    if (!effectiveForecast) return;
    setHourDetail(null);
    setShareDialogTitle(`Share ${formatHourWithWeekday(hour.time)}`);
    setShareForecastMode(null);
    setShareTarget({ hour: hour.time.slice(0, 16) });
    setShareDialogOpen(true);
    setShareLoading(true);
    setShareError(null);
    setShareArtifact(null);
    try {
      const artifact = await renderHourlyShareCard(
        effectiveForecast,
        hour,
        units,
        surroundingHours,
      );
      setShareArtifact(artifact);
    } catch (err: unknown) {
      setShareError(err instanceof Error ? err.message : 'Unable to generate hourly card.');
    } finally {
      setShareLoading(false);
    }
  };

  const handleShareDay = async (day: DailyPoint, dayIndex: number) => {
    if (!effectiveForecast) return;
    setShareDialogTitle(`Share ${formatDayName(day.date, dayIndex)} Forecast`);
    setShareForecastMode(null);
    setShareTarget({ day: day.date });
    setShareDialogOpen(true);
    setShareLoading(true);
    setShareError(null);
    setShareArtifact(null);
    try {
      const artifact = await renderDailyShareCard(effectiveForecast, day, dayIndex, units);
      setShareArtifact(artifact);
    } catch (err: unknown) {
      setShareError(err instanceof Error ? err.message : 'Unable to generate daily card.');
    } finally {
      setShareLoading(false);
    }
  };

  const handleShareRadar = async (snapshot: RadarSnapshotInput) => {
    setShareDialogTitle(
      snapshot.mapMode === 'wind' ? 'Share Wind Map Snapshot' : 'Share Radar Snapshot',
    );
    setShareForecastMode(null);
    setShareTarget({ tab: 'radar', mode: snapshot.mapMode });
    setShareDialogOpen(true);
    setShareLoading(true);
    setShareError(null);
    setShareArtifact(null);
    try {
      const artifact = await renderRadarShareCard(snapshot);
      setShareArtifact(artifact);
    } catch {
      // Fallback gracefully to the Forecast card if a third-party map tile blocks canvas export
      if (effectiveForecast) {
        try {
          const fallback = await renderForecastShareCard(effectiveForecast, units);
          setShareArtifact(fallback);
        } catch (err: unknown) {
          setShareError(err instanceof Error ? err.message : 'Unable to export radar snapshot.');
        }
      } else {
        setShareError('Unable to export radar snapshot from this browser.');
      }
    } finally {
      setShareLoading(false);
    }
  };

  const handleUseCurrentGps = (onSuccess?: () => void) => {
    syncCurrentLocation({
      silent: false,
      forceForecastRefresh: true,
      freshFix: true,
      onSuccess,
    });
  };

  const handleManualRefresh = () => {
    if (activeLocation.isCurrentLocation) {
      syncCurrentLocation({
        silent: true,
        forceForecastRefresh: true,
        freshFix: true,
      });
    } else {
      void loadWeather(activeLocation, { nocache: true });
    }
  };

  const locationDisplayName =
    forecast?.location.name ||
    (activeLocation.state ? `${activeLocation.name}, ${activeLocation.state}` : activeLocation.name);

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'forecast', label: 'Forecast', icon: <CloudSun size={19} aria-hidden="true" /> },
    { id: 'radar', label: 'Radar', icon: <Radar size={19} aria-hidden="true" /> },
    { id: 'timemachine', label: 'Time Machine', icon: <History size={19} aria-hidden="true" /> },
  ];

  return (
    <div
      className="min-h-dvh flex flex-col"
      style={pageSkyGlow ? { backgroundImage: pageSkyGlow, backgroundRepeat: 'no-repeat' } : undefined}
    >
      {/* Top sticky header */}
      <header
        className="top-nav-safe sticky top-0 z-30 backdrop-blur-md"
        style={{
          backgroundColor: resolvedDark
            ? 'rgba(9, 16, 29, 0.84)'
            : 'rgba(243, 246, 251, 0.86)',
          borderBottom: '1px solid var(--border-hairline)',
        }}
      >
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2 px-3 sm:px-5">
          {/* Brand + Location button */}
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/icon-192.png"
              alt=""
              width={26}
              height={26}
              className="rounded-md shrink-0"
            />
            {showWelcome ? (
              <span className="text-sm font-bold tracking-tight">PublicSky</span>
            ) : (
              <button
                type="button"
                onClick={() => setLocationDialogOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold transition-colors hover:opacity-85 min-w-0"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-hairline)',
                }}
                aria-label={`Change location, currently ${locationDisplayName}${activeLocation.isCurrentLocation ? ' (following GPS)' : ''}`}
                title={
                  activeLocation.isCurrentLocation
                    ? 'Following your current location automatically'
                    : 'Change location'
                }
              >
                {activeLocation.isCurrentLocation ? (
                  <Navigation
                    size={13}
                    fill="currentColor"
                    style={{ color: 'var(--accent)' }}
                    className="shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <MapPin size={14} style={{ color: 'var(--accent)' }} className="shrink-0" aria-hidden="true" />
                )}
                <span className="truncate max-w-[11rem] sm:max-w-[16rem]">{locationDisplayName}</span>
              </button>
            )}
          </div>

          {/* Desktop inline tabs */}
          {!showWelcome && (
            <nav aria-label="Primary navigation" className="hidden items-center gap-1 sm:flex">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                      color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          )}

          {/* Header controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            {!showWelcome && (
              <>
                <button
                  type="button"
                  onClick={() => setPushDialogOpen(true)}
                  aria-label={pushEnabled ? 'Manage push weather alerts (active)' : 'Enable rain and severe weather push alerts'}
                  title={pushEnabled ? 'Push alerts active' : 'Rain & severe push alerts'}
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-full transition-opacity hover:opacity-80"
                  style={{
                    backgroundColor: pushEnabled ? 'rgba(16, 185, 129, 0.14)' : 'var(--bg-surface)',
                    border: pushEnabled
                      ? '1px solid rgba(16, 185, 129, 0.38)'
                      : '1px solid var(--border-hairline)',
                    color: pushEnabled ? '#34d399' : 'var(--text-secondary)',
                  }}
                >
                  {pushEnabled ? (
                    <BellRing size={15} aria-hidden="true" />
                  ) : (
                    <Bell size={15} aria-hidden="true" />
                  )}
                  {pushEnabled && (
                    <span
                      className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-emerald-400"
                      aria-hidden="true"
                    />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleManualRefresh}
                  disabled={refreshing || loading}
                  aria-label={
                    activeLocation.isCurrentLocation
                      ? 'Update location and refresh weather forecast'
                      : 'Refresh weather forecast'
                  }
                  title={
                    activeLocation.isCurrentLocation
                      ? 'Update location & refresh forecast'
                      : 'Refresh forecast'
                  }
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full transition-opacity hover:opacity-80 disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <RefreshCw
                    size={15}
                    className={refreshing ? 'animate-spin' : ''}
                    aria-hidden="true"
                  />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setSettingsDialogOpen(true)}
              aria-label="Open settings and attribution"
              title="Settings &amp; About"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full transition-opacity hover:opacity-80"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <Settings size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Main viewport */}
      <main className="mx-auto w-full max-w-4xl flex-1 px-3 py-4 pb-safe-nav sm:px-5 sm:py-5 sm:pb-8">
        {offlineCachedAt && (
          <div
            role="status"
            className="mb-3 flex items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs"
            style={{
              backgroundColor: 'rgba(245, 158, 11, 0.14)',
              border: '1px solid rgba(245, 158, 11, 0.35)',
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              <WifiOff size={14} className="text-amber-400" aria-hidden="true" />
              Offline — showing cached forecast from {formatRelativeAge(offlineCachedAt)}
            </span>
          </div>
        )}

        {showWelcome ? (
          <WelcomeScreen
            onUseCurrentGps={() => handleUseCurrentGps()}
            onPickLocation={handleWelcomePickLocation}
            gpsLoading={gpsLoading}
            gpsError={gpsError}
          />
        ) : loading && !forecast ? (
          <div className="ps-card flex flex-col items-center justify-center gap-3 p-14 text-center">
            <Loader2 size={26} className="animate-spin" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <p className="text-sm font-medium">Fetching NOAA/NWS, HRRR &amp; NEXRAD data…</p>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {locationDisplayName}
            </p>
          </div>
        ) : error && !forecast ? (
          <div className="ps-card p-8 text-center">
            <p className="text-base font-semibold">{error}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => void loadWeather(activeLocation, { nocache: true })}
                className="rounded-xl px-4 py-2 text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => setLocationDialogOpen(true)}
                className="rounded-xl px-4 py-2 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--bg-surface-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                Choose a US Location
              </button>
            </div>
          </div>
        ) : effectiveForecast && forecast ? (
          <>
            {activeTab === 'forecast' && (
              <div className="space-y-4">
                {installPrompt.shouldShowBanner && (
                  <InstallPromptBanner
                    canInstallNative={installPrompt.canInstallNative}
                    isIosInstallable={installPrompt.isIosInstallable}
                    onTriggerNativeInstall={installPrompt.triggerNativeInstall}
                    onDismiss={installPrompt.dismissBanner}
                  />
                )}

                {gpsError && (
                  <div
                    role="status"
                    className="flex items-start justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs text-rose-400"
                    style={{
                      backgroundColor: 'rgba(244, 63, 94, 0.12)',
                      border: '1px solid rgba(244, 63, 94, 0.3)',
                    }}
                  >
                    <span>{gpsError}</span>
                    <button
                      type="button"
                      onClick={() => setGpsError(null)}
                      aria-label="Dismiss location message"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-black/15"
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  </div>
                )}

                <AlertBanner alerts={effectiveForecast.alerts} />

                <HeroCurrent
                  forecast={effectiveForecast}
                  units={units}
                  resolvedDark={resolvedDark}
                  isStationPinned={isStationPinned}
                  onOpenModelCompare={() => setModelDialogOpen(true)}
                  onShareForecast={() => void handleShareForecast('now')}
                  onOpenConditionDetail={(metric) => setConditionsDialogMetric(metric)}
                  onOpenNearbyStations={() => setStationsDialogOpen(true)}
                />

                <NextHourPrecip
                  nextHour={effectiveForecast.nextHour}
                  units={units}
                  timezone={effectiveForecast.location.timezone}
                  fetchedAt={effectiveForecast.fetchedAt}
                  onOpenRadar={() => setActiveTab('radar')}
                />

                <LazyRadarPreview
                  forecast={effectiveForecast}
                  resolvedDark={resolvedDark}
                  resetKey={`${activeLocation.id}-${resolvedDark}`}
                  onOpenFullRadar={() => setActiveTab('radar')}
                />

                <HourlyTimeline
                  hourly={effectiveForecast.hourly}
                  daily={effectiveForecast.daily}
                  units={units}
                  latitude={effectiveForecast.location.lat}
                  onSelectHour={(hours, index) => setHourDetail({ hours, index })}
                />

                <DailyForecast
                  daily={effectiveForecast.daily}
                  currentTempF={effectiveForecast.current.tempF}
                  units={units}
                  latitude={effectiveForecast.location.lat}
                  highlightedDayDate={highlightedDayDate}
                  onShareDay={(day, idx) => void handleShareDay(day, idx)}
                  onSelectHour={(hours, index) => setHourDetail({ hours, index })}
                />

                <MoonCard forecast={effectiveForecast} units={units} />

                {/* Clean attribution & subtle voluntary support footer */}
                <footer
                  className="flex flex-wrap items-center justify-between gap-2 px-1 pt-2 text-2xs"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span>
                    PublicSky · Data: NOAA/NWS,{' '}
                    <a
                      href="https://open-meteo.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline hover:opacity-80"
                    >
                      Open-Meteo (CC BY 4.0)
                    </a>
                    ,{' '}
                    <a
                      href="https://librewxr.net/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline hover:opacity-80"
                    >
                      LibreWXR
                    </a>{' '}
                    · Updated {formatRelativeAge(forecast.fetchedAt)}
                  </span>
                  <div className="flex items-center gap-3">
                    {DONATION_URL && (
                      <a
                        href={DONATION_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        {DONATION_LABEL}
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setSettingsDialogOpen(true)}
                      className="underline hover:opacity-80"
                    >
                      About &amp; Attributions
                    </button>
                  </div>
                </footer>
              </div>
            )}

            {activeTab === 'radar' && (
              <ErrorBoundary
                resetKey={`radar-${activeLocation.id}-${resolvedDark}`}
                fallbackTitle="Interactive radar could not initialize"
                fallbackMessage="MapLibre GL requires WebGL support in your browser. Try enabling hardware acceleration or refreshing the page."
              >
                <Suspense
                  fallback={
                    <div
                      className="ps-card flex h-96 items-center justify-center gap-2 text-sm"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Loader2 size={18} className="animate-spin" aria-hidden="true" />
                      <span>Loading interactive radar…</span>
                    </div>
                  }
                >
                  <RadarView
                    forecast={effectiveForecast}
                    units={units}
                    resolvedDark={resolvedDark}
                    onShareRadar={(snap) => void handleShareRadar(snap)}
                  />
                </Suspense>
              </ErrorBoundary>
            )}

            {activeTab === 'timemachine' && (
              <TimeMachineView
                location={activeLocation}
                locationLabel={locationDisplayName}
                forecast={effectiveForecast}
                units={units}
              />
            )}
          </>
        ) : null}
      </main>

      {/* Mobile bottom tab bar */}
      {!showWelcome && (
        <nav
          aria-label="Mobile navigation"
          className="bottom-nav-safe fixed inset-x-0 bottom-0 z-30 backdrop-blur-md sm:hidden"
          style={{
            backgroundColor: resolvedDark
              ? 'rgba(9, 16, 29, 0.92)'
              : 'rgba(255, 255, 255, 0.92)',
            borderTop: '1px solid var(--border-hairline)',
          }}
        >
          <div className="mx-auto grid min-h-16 max-w-md grid-cols-3 py-1.5">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className="flex flex-col items-center justify-center gap-1 text-2xs font-semibold transition-colors"
                  style={{
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Native <dialog> Modals */}
      <LocationDialog
        open={locationDialogOpen}
        onClose={() => setLocationDialogOpen(false)}
        activeLocation={activeLocation}
        locationDisplayName={locationDisplayName}
        savedLocations={savedLocations}
        onSelectLocation={handleSelectLocation}
        onAddSavedLocation={handleAddSavedLocation}
        onRemoveSavedLocation={handleRemoveSavedLocation}
        onUseCurrentGps={handleUseCurrentGps}
        gpsLoading={gpsLoading}
        gpsError={gpsError}
      />

      <SettingsDialog
        open={settingsDialogOpen}
        onClose={() => setSettingsDialogOpen(false)}
        units={units}
        onChangeUnits={handleChangeUnits}
        theme={theme}
        systemDark={systemDark}
        onChangeTheme={handleChangeTheme}
        textSize={textSize}
        onChangeTextSize={handleChangeTextSize}
        pushEnabled={pushEnabled}
        onOpenPushAlerts={() => setPushDialogOpen(true)}
        canInstallNative={installPrompt.canInstallNative}
        onTriggerNativeInstall={installPrompt.triggerNativeInstall}
      />

      <PushAlertsDialog
        open={pushDialogOpen}
        onClose={() => setPushDialogOpen(false)}
        locationName={locationDisplayName}
        isFollowingGps={Boolean(activeLocation.isCurrentLocation)}
        lat={forecast?.location.lat ?? activeLocation.lat}
        lon={forecast?.location.lon ?? activeLocation.lon}
        timezone={forecast?.location.timezone ?? 'America/Chicago'}
        units={units}
        pushEnabled={pushEnabled}
        preferences={pushPrefs}
        onPushStateChange={handlePushStateChange}
      />

      {effectiveForecast && forecast && (
        <>
          <HourDetailDialog
            open={hourDetail !== null}
            onClose={() => setHourDetail(null)}
            locationName={locationDisplayName}
            latitude={effectiveForecast.location.lat}
            currentTempF={effectiveForecast.current.tempF}
            hours={hourDetail?.hours ?? []}
            selectedIndex={hourDetail?.index ?? 0}
            onSelectIndex={(nextIdx) =>
              setHourDetail((prev) => (prev ? { ...prev, index: nextIdx } : null))
            }
            units={units}
            onShareHour={(hour, surrounding) => void handleShareHour(hour, surrounding)}
          />

          <ConditionsDetailDialog
            open={conditionsDialogMetric !== null}
            onClose={() => setConditionsDialogMetric(null)}
            forecast={effectiveForecast}
            locationName={locationDisplayName}
            units={units}
            initialMetric={conditionsDialogMetric ?? 'wind'}
          />

          <NearbyStationsDialog
            open={stationsDialogOpen}
            onClose={() => setStationsDialogOpen(false)}
            forecast={effectiveForecast}
            autoStationId={forecast.current.stationId}
            preferredStationId={preferredStationId}
            onSelectPreferredStation={handleSelectPreferredStation}
            locationName={locationDisplayName}
            units={units}
          />
        </>
      )}

      <ShareCardDialog
        open={shareDialogOpen}
        onClose={() => setShareDialogOpen(false)}
        dialogTitle={shareDialogTitle}
        artifact={shareArtifact}
        loading={shareLoading}
        error={shareError}
        forecastShareMode={shareForecastMode}
        onChangeForecastShareMode={(mode) => void handleShareForecast(mode)}
        shareUrl={buildShareUrl(
          activeLocation.isCurrentLocation
            ? { ...activeLocation, name: locationDisplayName, state: null }
            : activeLocation,
          shareTarget,
        )}
      />

      {forecast && (
        <ModelCompareDialog
          open={modelDialogOpen}
          onClose={() => setModelDialogOpen(false)}
          confidence={forecast.confidence}
          units={units}
        />
      )}
    </div>
  );
}

export default App;
