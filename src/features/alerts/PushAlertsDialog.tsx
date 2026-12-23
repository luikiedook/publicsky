import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  CloudRain,
  Loader2,
  Moon,
  Send,
  Share,
  ShieldCheck,
} from 'lucide-react';
import type { PushAlertPreferences, UnitSystem } from '../../../shared/types';
import { ModalDialog } from '../../components/ModalDialog';
import {
  getActivePushSubscription,
  getNotificationPermission,
  isPushSupported,
  needsIosHomeScreenInstall,
  sendTestPushNotification,
  subscribeToPushAlerts,
  syncActivePushSubscription,
  unsubscribeFromPushAlerts,
} from '../../lib/pushClient';

interface PushAlertsDialogProps {
  open: boolean;
  onClose: () => void;
  locationName: string;
  isFollowingGps: boolean;
  lat: number;
  lon: number;
  timezone: string;
  units: UnitSystem;
  pushEnabled: boolean;
  preferences: PushAlertPreferences;
  onPushStateChange: (enabled: boolean, prefs: PushAlertPreferences) => void;
}

export function PushAlertsDialog({
  open,
  onClose,
  locationName,
  isFollowingGps,
  lat,
  lon,
  timezone,
  units,
  pushEnabled,
  preferences,
  onPushStateChange,
}: PushAlertsDialogProps) {
  const [draft, setDraft] = useState<PushAlertPreferences>(preferences);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hasBrowserSub, setHasBrowserSub] = useState<boolean>(pushEnabled);

  const iosNeedsInstall = needsIosHomeScreenInstall();
  const supported = isPushSupported();
  const permission = getNotificationPermission();

  useEffect(() => {
    if (!open) {
      setStatusMessage(null);
      setErrorMessage(null);
      return;
    }
    setDraft(preferences);
    let cancelled = false;
    getActivePushSubscription().then((sub) => {
      if (cancelled) return;
      const active = Boolean(sub) && Notification.permission === 'granted';
      setHasBrowserSub(active);
      if (active !== pushEnabled) {
        onPushStateChange(active, preferences);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, preferences, pushEnabled, onPushStateChange]);

  const quietEnabled = draft.quietStartHour !== null && draft.quietEndHour !== null;

  const updateDraftAndSync = async (next: PushAlertPreferences) => {
    // Ensure at least one alert category stays active if already subscribed
    if (!next.rainAlerts && !next.severeAlerts) {
      next = { ...next, severeAlerts: true };
    }
    setDraft(next);
    setErrorMessage(null);
    setStatusMessage(null);

    if (hasBrowserSub) {
      setBusy(true);
      try {
        const ok = await syncActivePushSubscription({
          lat,
          lon,
          locationName,
          timezone,
          units,
          preferences: next,
        });
        onPushStateChange(true, next);
        if (ok) setStatusMessage('Alert preferences updated.');
      } catch (err: unknown) {
        setErrorMessage(err instanceof Error ? err.message : 'Could not update preferences.');
      } finally {
        setBusy(false);
      }
    } else {
      onPushStateChange(false, next);
    }
  };

  const handleEnable = async () => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await subscribeToPushAlerts({
        lat,
        lon,
        locationName,
        timezone,
        units,
        preferences: draft,
      });
      setHasBrowserSub(true);
      onPushStateChange(true, draft);
      setStatusMessage(`Alerts enabled for ${locationName}.`);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to enable push alerts.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await unsubscribeFromPushAlerts();
      setHasBrowserSub(false);
      onPushStateChange(false, draft);
      setStatusMessage('Push alerts turned off and removed from server.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to turn off alerts.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendTest = async () => {
    setTesting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await sendTestPushNotification(locationName, lat, lon);
      setStatusMessage('Test notification sent! You should see it in a few seconds.');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not send test alert.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Rain &amp; Severe Alerts"
      subtitle={`Dark Sky–style heads-up notifications for ${locationName}`}
    >
      <div className="space-y-4">
        {/* Status header pill */}
        <div
          className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-3"
          style={{
            backgroundColor: hasBrowserSub
              ? 'rgba(16, 185, 129, 0.12)'
              : 'var(--bg-surface-subtle)',
            border: hasBrowserSub
              ? '1px solid rgba(16, 185, 129, 0.32)'
              : '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {hasBrowserSub ? (
              <BellRing size={18} className="shrink-0 text-emerald-400" aria-hidden="true" />
            ) : (
              <Bell size={18} className="shrink-0" style={{ color: 'var(--text-secondary)' }} aria-hidden="true" />
            )}
            <div className="min-w-0">
              <div className="text-sm font-semibold">
                {hasBrowserSub ? `Active for ${locationName}` : 'Alerts are off'}
              </div>
              <div className="text-2xs" style={{ color: 'var(--text-secondary)' }}>
                {isFollowingGps
                  ? 'Automatically syncs when your location updates'
                  : 'Checked every 5 minutes via NOAA HRRR & NWS'}
              </div>
            </div>
          </div>
        </div>

        {/* iPhone Safari Add-to-Home-Screen prerequisite callout */}
        {iosNeedsInstall && (
          <div
            className="rounded-xl p-3.5 text-xs leading-relaxed"
            style={{
              backgroundColor: 'rgba(56, 189, 248, 0.12)',
              border: '1px solid rgba(56, 189, 248, 0.32)',
            }}
          >
            <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--accent)' }}>
              <Share size={14} aria-hidden="true" />
              <span>One quick step on iPhone / iPad</span>
            </div>
            <p className="mt-1" style={{ color: 'var(--text-secondary)' }}>
              Apple requires web apps to be installed before delivering push notifications (iOS 16.4+):
            </p>
            <ol className="mt-1.5 list-decimal space-y-0.5 pl-4" style={{ color: 'var(--text-primary)' }}>
              <li>Tap the Safari <strong>Share</strong> button at the bottom of your screen.</li>
              <li>Tap <strong>Add to Home Screen</strong>, then open PublicSky from your Home Screen.</li>
            </ol>
          </div>
        )}

        {!iosNeedsInstall && !supported && (
          <div
            className="rounded-xl p-3.5 text-xs"
            style={{
              backgroundColor: 'rgba(245, 158, 11, 0.12)',
              border: '1px solid rgba(245, 158, 11, 0.32)',
              color: 'var(--text-secondary)',
            }}
          >
            This browser doesn&apos;t support Web Push notifications. Try Chrome, Edge, Firefox, or
            Safari 16.4+ installed to your Home Screen.
          </div>
        )}

        {!iosNeedsInstall && supported && permission === 'denied' && (
          <div
            className="rounded-xl p-3.5 text-xs text-rose-400"
            style={{
              backgroundColor: 'rgba(244, 63, 94, 0.12)',
              border: '1px solid rgba(244, 63, 94, 0.3)',
            }}
          >
            Notifications are currently blocked in your browser settings. Allow notifications for{' '}
            <strong>publicsky.app</strong> in Site Settings and try again.
          </div>
        )}

        {/* Alert category toggles */}
        <div className="space-y-2">
          <AlertToggleRow
            icon={<CloudRain size={16} className="text-sky-400" aria-hidden="true" />}
            title="Next-hour rain &amp; snow"
            description="Heads-up like “Light rain starting in about 15 min”"
            checked={draft.rainAlerts}
            disabled={busy}
            onToggle={() =>
              void updateDraftAndSync({ ...draft, rainAlerts: !draft.rainAlerts })
            }
          />

          <AlertToggleRow
            icon={<AlertTriangle size={16} className="text-amber-400" aria-hidden="true" />}
            title="NWS severe weather alerts"
            description="Tornado, severe thunderstorm, flash flood &amp; winter warnings"
            checked={draft.severeAlerts}
            disabled={busy}
            onToggle={() =>
              void updateDraftAndSync({ ...draft, severeAlerts: !draft.severeAlerts })
            }
          />

          <AlertToggleRow
            icon={<Moon size={16} className="text-indigo-400" aria-hidden="true" />}
            title="Quiet hours for rain (10 PM – 7 AM)"
            description="Pauses rain alerts overnight · Extreme/Severe NWS warnings still come through"
            checked={quietEnabled}
            disabled={busy}
            onToggle={() =>
              void updateDraftAndSync({
                ...draft,
                quietStartHour: quietEnabled ? null : 22,
                quietEndHour: quietEnabled ? null : 7,
              })
            }
          />
        </div>

        {/* Feedback banners */}
        {statusMessage && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-emerald-400"
            style={{
              backgroundColor: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid rgba(16, 185, 129, 0.28)',
            }}
          >
            <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl px-3 py-2 text-xs text-rose-400"
            style={{
              backgroundColor: 'rgba(244, 63, 94, 0.12)',
              border: '1px solid rgba(244, 63, 94, 0.3)',
            }}
          >
            {errorMessage}
          </div>
        )}

        {/* Primary actions */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {!hasBrowserSub ? (
            <button
              type="button"
              onClick={() => void handleEnable()}
              disabled={busy || iosNeedsInstall || !supported}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-950 transition-opacity hover:opacity-90 disabled:opacity-45"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {busy ? (
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <BellRing size={15} aria-hidden="true" />
              )}
              <span>Enable Push Alerts</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void handleSendTest()}
                disabled={testing || busy}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                  border: '1px solid var(--accent)',
                }}
              >
                {testing ? (
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Send size={14} aria-hidden="true" />
                )}
                <span>Send Test Alert</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDisable()}
                disabled={busy || testing}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-rose-400 transition-opacity hover:opacity-85 disabled:opacity-50"
                style={{
                  backgroundColor: 'rgba(244, 63, 94, 0.10)',
                  border: '1px solid rgba(244, 63, 94, 0.28)',
                }}
              >
                <BellOff size={14} aria-hidden="true" />
                <span>Turn Off</span>
              </button>
            </>
          )}
        </div>

        {/* Privacy note */}
        <p
          className="flex items-start gap-2 text-2xs leading-relaxed"
          style={{ color: 'var(--text-muted)' }}
        >
          <ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>
            No account, email, or tracking ID. Only your city coordinates and encrypted browser
            push token are stored, and turning alerts off deletes them immediately.
          </span>
        </p>
      </div>
    </ModalDialog>
  );
}

function AlertToggleRow({
  icon,
  title,
  description,
  checked,
  disabled,
  onToggle,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onToggle}
      className="flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors disabled:opacity-60"
      style={{
        backgroundColor: 'var(--bg-surface-subtle)',
        border: '1px solid var(--border-hairline)',
      }}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <span className="mt-0.5 shrink-0">{icon}</span>
        <div className="min-w-0">
          <div className="text-xs font-semibold">{title}</div>
          <div className="mt-0.5 text-2xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
            {description}
          </div>
        </div>
      </div>
      <span
        className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors"
        style={{
          backgroundColor: checked ? 'var(--accent)' : 'var(--border-hairline)',
        }}
        aria-hidden="true"
      >
        <span
          className="inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform"
          style={{
            transform: checked ? 'translateX(18px)' : 'translateX(3px)',
          }}
        />
      </span>
    </button>
  );
}
