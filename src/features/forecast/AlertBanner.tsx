import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight, X } from 'lucide-react';
import type { WeatherAlert } from '../../../shared/types';
import { ModalDialog } from '../../components/ModalDialog';
import { loadDismissedAlertIds, saveDismissedAlertIds } from '../../lib/storage';

interface AlertBannerProps {
  alerts: WeatherAlert[];
}

function severityColors(severity: WeatherAlert['severity']) {
  switch (severity) {
    case 'Extreme':
      return {
        bg: 'rgba(225, 29, 72, 0.16)',
        border: 'rgba(244, 63, 94, 0.48)',
        accent: '#fb7185',
      };
    case 'Severe':
      return {
        bg: 'rgba(234, 88, 12, 0.15)',
        border: 'rgba(249, 115, 22, 0.45)',
        accent: '#fb923c',
      };
    case 'Moderate':
      return {
        bg: 'rgba(217, 119, 6, 0.14)',
        border: 'rgba(245, 158, 11, 0.4)',
        accent: '#fbbf24',
      };
    default:
      return {
        bg: 'rgba(14, 165, 233, 0.13)',
        border: 'rgba(56, 189, 248, 0.35)',
        accent: '#38bdf8',
      };
  }
}

export function AlertBanner({ alerts }: AlertBannerProps) {
  const [selected, setSelected] = useState<WeatherAlert | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>(() => loadDismissedAlertIds());

  const dismissedSet = useMemo(() => new Set(dismissedIds), [dismissedIds]);

  const visibleAlerts = useMemo(
    () => alerts.filter((alert) => !dismissedSet.has(alert.id)),
    [alerts, dismissedSet],
  );
  const dismissedActiveCount = alerts.length - visibleAlerts.length;

  if (alerts.length === 0) return null;

  const handleDismiss = (alertId: string) => {
    setDismissedIds((prev) => {
      if (prev.includes(alertId)) return prev;
      const next = [alertId, ...prev].slice(0, 50);
      saveDismissedAlertIds(next);
      return next;
    });
    if (selected?.id === alertId) {
      setSelected(null);
    }
  };

  const handleRestoreAlerts = () => {
    const activeIds = new Set(alerts.map((a) => a.id));
    setDismissedIds((prev) => {
      const next = prev.filter((id) => !activeIds.has(id));
      saveDismissedAlertIds(next);
      return next;
    });
  };

  return (
    <>
      <section aria-label="Active weather alerts" className="space-y-2">
        {visibleAlerts.map((alert) => {
          const colors = severityColors(alert.severity);
          return (
            <div
              key={alert.id}
              className="flex w-full items-center gap-1 rounded-2xl pr-2"
              style={{
                backgroundColor: colors.bg,
                border: `1px solid ${colors.border}`,
              }}
            >
              <button
                type="button"
                onClick={() => setSelected(alert)}
                className="flex min-w-0 flex-1 items-center justify-between gap-2.5 rounded-2xl py-3 pl-4 pr-1 text-left transition-opacity hover:opacity-90"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <AlertTriangle
                    size={18}
                    className="mt-0.5 shrink-0"
                    style={{ color: colors.accent }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold leading-tight">{alert.event}</span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                        style={{
                          backgroundColor: colors.border,
                          color: 'var(--text-primary)',
                        }}
                      >
                        {alert.severity}
                      </span>
                    </div>
                    <p
                      className="mt-0.5 truncate text-xs"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {alert.headline}
                    </p>
                  </div>
                </div>
                <ChevronRight
                  size={16}
                  className="shrink-0"
                  style={{ color: colors.accent }}
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                onClick={() => handleDismiss(alert.id)}
                aria-label={`Dismiss ${alert.event}`}
                title="Dismiss alert"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/15"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          );
        })}

        {dismissedActiveCount > 0 && (
          <div className="flex items-center justify-end px-1">
            <button
              type="button"
              onClick={handleRestoreAlerts}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-85"
              style={{
                backgroundColor: 'var(--bg-surface-subtle)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <AlertTriangle size={11} className="text-amber-400" aria-hidden="true" />
              <span>
                {dismissedActiveCount} active {dismissedActiveCount === 1 ? 'alert' : 'alerts'} dismissed · Show
              </span>
            </button>
          </div>
        )}
      </section>

      <ModalDialog
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.event ?? 'Weather Alert'}
        subtitle={selected?.senderName}
      >
        {selected && (
          <div className="space-y-4 text-sm leading-relaxed">
            <p className="font-medium">{selected.headline}</p>
            {selected.expires && (
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Expires: {new Date(selected.expires).toLocaleString()}
              </p>
            )}
            {selected.instruction && (
              <div
                className="rounded-xl p-3.5 text-xs leading-relaxed"
                style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
              >
                <div className="mb-1 font-semibold uppercase tracking-wide text-[11px]">
                  Recommended Action
                </div>
                <p className="whitespace-pre-line">{selected.instruction}</p>
              </div>
            )}
            <div className="whitespace-pre-line text-xs" style={{ color: 'var(--text-secondary)' }}>
              {selected.description}
            </div>
            <div className="flex justify-end pt-2 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
              <button
                type="button"
                onClick={() => handleDismiss(selected.id)}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: 'var(--bg-surface-subtle)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                <X size={13} aria-hidden="true" />
                <span>Dismiss Alert</span>
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </>
  );
}
