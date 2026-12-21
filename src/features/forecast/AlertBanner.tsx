import { useState } from 'react';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import type { WeatherAlert } from '../../../shared/types';
import { ModalDialog } from '../../components/ModalDialog';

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

  if (alerts.length === 0) return null;

  const primary = alerts[0];
  const tone = severityColors(primary.severity);

  return (
    <>
      <section aria-label="Active weather alerts" className="space-y-2">
        {alerts.map((alert) => {
          const colors = severityColors(alert.severity);
          return (
            <button
              key={alert.id}
              type="button"
              onClick={() => setSelected(alert)}
              className="flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition-opacity hover:opacity-90"
              style={{
                backgroundColor: colors.bg,
                border: `1px solid ${colors.border}`,
              }}
            >
              <div className="flex items-start gap-3 min-w-0">
                <AlertTriangle
                  size={18}
                  className="mt-0.5 shrink-0"
                  style={{ color: colors.accent }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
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
                style={{ color: tone.accent }}
                aria-hidden="true"
              />
            </button>
          );
        })}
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
          </div>
        )}
      </ModalDialog>
    </>
  );
}
