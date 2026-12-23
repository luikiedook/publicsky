import type {
  PushAlertPreferences,
  PushSubscriptionInput,
  UnitSystem,
} from '../../shared/types';
import { isIosDevice } from './format';
import { savePushEnabled, savePushPreferences } from './storage';

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

export function needsIosHomeScreenInstall(): boolean {
  return isIosDevice() && !isStandalonePwa();
}

export function isPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded =
    base64Url.replace(/-/g, '+').replace(/_/g, '/') +
    '='.repeat((4 - (base64Url.length % 4)) % 4);
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

export function serializePushSubscription(sub: PushSubscription): PushSubscriptionInput | null {
  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!sub.endpoint || !p256dh || !auth) return null;
  return {
    endpoint: sub.endpoint,
    keys: { p256dh, auth },
  };
}

let cachedVapidKey: string | null = null;

export async function fetchVapidPublicKey(): Promise<{ enabled: boolean; publicKey: string | null }> {
  if (cachedVapidKey) {
    return { enabled: true, publicKey: cachedVapidKey };
  }
  const res = await fetch('/api/push/vapid-key');
  if (!res.ok) return { enabled: false, publicKey: null };
  const data = (await res.json()) as { enabled?: boolean; publicKey?: string | null };
  if (data.enabled && data.publicKey) {
    cachedVapidKey = data.publicKey;
    return { enabled: true, publicKey: data.publicKey };
  }
  return { enabled: false, publicKey: null };
}

async function getReadyRegistration(): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator)) {
    throw new Error('Service workers are not supported in this browser.');
  }
  // Wait for active SW with a reasonable timeout so dev mode doesn't hang forever
  const timeout = new Promise<never>((_, reject) =>
    window.setTimeout(
      () => reject(new Error('Background service worker is still starting. Reload once and try again.')),
      6000,
    ),
  );
  return Promise.race([navigator.serviceWorker.ready, timeout]);
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await getReadyRegistration();
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export interface SubscribePushParams {
  lat: number;
  lon: number;
  locationName: string;
  timezone: string;
  units: UnitSystem;
  preferences: PushAlertPreferences;
}

export async function subscribeToPushAlerts(params: SubscribePushParams): Promise<void> {
  if (!isPushSupported()) {
    throw new Error(
      needsIosHomeScreenInstall()
        ? 'On iPhone, add PublicSky to your Home Screen first (Share → Add to Home Screen) to unlock push notifications.'
        : 'Push notifications are not supported by this browser.',
    );
  }

  const { enabled, publicKey } = await fetchVapidPublicKey();
  if (!enabled || !publicKey) {
    throw new Error('Push alerts are temporarily unavailable on the server.');
  }

  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    throw new Error(
      perm === 'denied'
        ? 'Notifications are blocked for PublicSky. Enable notifications in your browser or OS settings to receive weather alerts.'
        : 'Notification permission was dismissed. Allow notifications when prompted to enable alerts.',
    );
  }

  const reg = await getReadyRegistration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const serialized = serializePushSubscription(sub);
  if (!serialized) {
    throw new Error('Browser push subscription is missing encryption keys. Please try again.');
  }

  const res = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      subscription: serialized,
      lat: params.lat,
      lon: params.lon,
      locationName: params.locationName,
      timezone: params.timezone,
      units: params.units,
      preferences: params.preferences,
    }),
  });

  const body = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !body.ok) {
    throw new Error(body.error || 'Could not save push subscription.');
  }

  savePushPreferences(params.preferences);
  savePushEnabled(true);
}

/**
 * Quietly sync updated location, units, or preferences if push alerts are already active.
 */
export async function syncActivePushSubscription(params: SubscribePushParams): Promise<boolean> {
  const sub = await getActivePushSubscription();
  if (!sub) return false;
  const serialized = serializePushSubscription(sub);
  if (!serialized) return false;

  try {
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: serialized,
        lat: params.lat,
        lon: params.lon,
        locationName: params.locationName,
        timezone: params.timezone,
        units: params.units,
        preferences: params.preferences,
      }),
    });
    if (res.ok) {
      savePushPreferences(params.preferences);
      return true;
    }
  } catch {
    // Non-fatal background sync failure
  }
  return false;
}

export async function unsubscribeFromPushAlerts(): Promise<void> {
  const sub = await getActivePushSubscription();
  if (sub) {
    try {
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
    } catch {
      // Proceed with local unsubscribe even if offline
    }
    try {
      await sub.unsubscribe();
    } catch {
      // ignore
    }
  }
  savePushEnabled(false);
}

export async function sendTestPushNotification(
  locationName: string,
  lat: number,
  lon: number,
): Promise<void> {
  const sub = await getActivePushSubscription();
  if (!sub) {
    throw new Error('Enable push alerts first before sending a test notification.');
  }
  const serialized = serializePushSubscription(sub);
  if (!serialized) {
    throw new Error('Active push subscription could not be read.');
  }

  const res = await fetch('/api/push/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      subscription: serialized,
      locationName,
      lat,
      lon,
    }),
  });
  const body = (await res.json()) as { ok?: boolean; error?: string };
  if (!res.ok || !body.ok) {
    throw new Error(body.error || 'Could not deliver test notification.');
  }
}
