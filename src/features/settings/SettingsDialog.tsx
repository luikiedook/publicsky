import { Bell, BellRing, Download, ExternalLink, Heart, Monitor, Moon, Sun } from 'lucide-react';
import type { TextSizePreference, ThemePreference, UnitSystem } from '../../../shared/types';
import { ModalDialog } from '../../components/ModalDialog';
import { DONATION_LABEL, DONATION_URL } from '../../lib/config';

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  units: UnitSystem;
  onChangeUnits: (units: UnitSystem) => void;
  theme: ThemePreference;
  systemDark: boolean;
  onChangeTheme: (theme: ThemePreference) => void;
  textSize: TextSizePreference;
  onChangeTextSize: (size: TextSizePreference) => void;
  pushEnabled: boolean;
  onOpenPushAlerts: () => void;
  canInstallNative: boolean;
  onTriggerNativeInstall: () => Promise<boolean>;
}

export function SettingsDialog({
  open,
  onClose,
  units,
  onChangeUnits,
  theme,
  systemDark,
  onChangeTheme,
  textSize,
  onChangeTextSize,
  pushEnabled,
  onOpenPushAlerts,
  canInstallNative,
  onTriggerNativeInstall,
}: SettingsDialogProps) {
  const themeOptions: Array<{
    id: ThemePreference;
    label: string;
    detail?: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'system',
      label: 'System',
      detail: systemDark ? 'Currently dark' : 'Currently light',
      icon: <Monitor size={15} aria-hidden="true" />,
    },
    { id: 'light', label: 'Light', icon: <Sun size={15} aria-hidden="true" /> },
    { id: 'dark', label: 'Dark', icon: <Moon size={15} aria-hidden="true" /> },
  ];

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Settings &amp; About"
      subtitle="PublicSky · Privacy-first US weather &amp; radar"
    >
      <div className="space-y-5">
        {/* Units preference */}
        <div>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
            Units
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'imperial', label: 'US Imperial', detail: '°F · mph · in' },
                { id: 'metric', label: 'Metric', detail: '°C · km/h · mm' },
              ] as const
            ).map((opt) => {
              const active = units === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeUnits(opt.id)}
                  aria-pressed={active}
                  className="rounded-xl px-3.5 py-2.5 text-left transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface-subtle)',
                    border: active ? '1px solid var(--accent)' : '1px solid var(--border-hairline)',
                  }}
                >
                  <div className="text-sm font-semibold">{opt.label}</div>
                  <div className="text-2xs" style={{ color: 'var(--text-secondary)' }}>
                    {opt.detail}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tri-state appearance control (Modern Web Guidance) */}
        <div>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
            Appearance
          </h2>
          <div className="grid grid-cols-3 gap-2">
            {themeOptions.map((opt) => {
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTheme(opt.id)}
                  aria-pressed={active}
                  className="flex flex-col items-center justify-center gap-1 rounded-xl px-2.5 py-2.5 text-center transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface-subtle)',
                    border: active ? '1px solid var(--accent)' : '1px solid var(--border-hairline)',
                  }}
                >
                  <span style={{ color: active ? 'var(--accent)' : 'var(--text-secondary)' }}>
                    {opt.icon}
                  </span>
                  <span className="text-xs font-semibold">{opt.label}</span>
                  {opt.detail && (
                    <span className="text-3xs" style={{ color: 'var(--text-muted)' }}>
                      {opt.detail}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dynamic typography size preference (scales text without bloating layout chrome) */}
        <div>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
            Text Size
          </h2>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'default', label: 'Default', detail: '100%', sampleSize: '0.875rem' },
                { id: 'large', label: 'Large', detail: '115%', sampleSize: '1.05rem' },
                { id: 'xlarge', label: 'Extra Large', detail: '130%', sampleSize: '1.22rem' },
              ] as const
            ).map((opt) => {
              const active = textSize === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTextSize(opt.id)}
                  aria-pressed={active}
                  className="flex flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-2.5 text-center transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface-subtle)',
                    border: active ? '1px solid var(--accent)' : '1px solid var(--border-hairline)',
                  }}
                >
                  <span
                    className="font-semibold leading-tight"
                    style={{
                      fontSize: opt.sampleSize,
                      color: active ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                    aria-hidden="true"
                  >
                    Aa
                  </span>
                  <span className="text-xs font-semibold leading-tight">{opt.label}</span>
                  <span className="text-3xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {opt.detail}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Push alerts & PWA install shortcuts */}
        <div className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
            Alerts &amp; App
          </h2>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPushAlerts();
            }}
            className="flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-surface-subtle)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {pushEnabled ? (
                <BellRing size={16} className="shrink-0 text-emerald-400" aria-hidden="true" />
              ) : (
                <Bell size={16} className="shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold">Rain &amp; Severe Weather Push Alerts</div>
                <div className="text-2xs" style={{ color: 'var(--text-secondary)' }}>
                  {pushEnabled
                    ? 'Active · tap to customize or send a test alert'
                    : 'Get heads-up rain alerts & NWS warnings'}
                </div>
              </div>
            </div>
            <span
              className="shrink-0 rounded-full px-2.5 py-0.5 text-2xs font-semibold"
              style={{
                backgroundColor: pushEnabled ? 'rgba(16, 185, 129, 0.16)' : 'var(--accent-soft)',
                color: pushEnabled ? '#34d399' : 'var(--accent)',
              }}
            >
              {pushEnabled ? 'On' : 'Configure'}
            </span>
          </button>

          {canInstallNative && (
            <button
              type="button"
              onClick={() => void onTriggerNativeInstall()}
              className="flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--bg-surface-subtle)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Download size={16} className="shrink-0" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Install PublicSky App</div>
                  <div className="text-2xs" style={{ color: 'var(--text-secondary)' }}>
                    Add to your home screen for instant launches
                  </div>
                </div>
              </div>
              <span
                className="shrink-0 rounded-full px-2.5 py-0.5 text-2xs font-semibold"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                Install
              </span>
            </button>
          )}
        </div>

        {/* Subtle voluntary donation support */}
        <div
          className="rounded-xl p-4"
          style={{
            backgroundColor: 'var(--bg-surface-subtle)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Heart size={15} className="text-rose-400" aria-hidden="true" />
            <span>Free, Ad-Free &amp; Reader-Supported</span>
          </div>
          <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            PublicSky runs with zero ads, zero user tracking, and no paywalls—built on public-domain
            US meteorological data and open weather models.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {DONATION_URL && (
              <a
                href={DONATION_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                <span>{DONATION_LABEL}</span>
                <ExternalLink size={12} aria-hidden="true" />
              </a>
            )}
            <a
              href="https://github.com/luikiedook/publicsky"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <span>GitHub (publicsky)</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* Required CC BY 4.0 & Public-Domain Data Attributions */}
        <div className="space-y-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <h2 className="font-semibold uppercase tracking-wide text-2xs">
            Data Sources &amp; Attribution
          </h2>
          <ul className="space-y-1 leading-relaxed">
            <li>
              • <strong>NOAA / National Weather Service</strong> — 2.5 km forecasts, ASOS observations,
              severe weather alerts, and MRMS radar (Public Domain).
            </li>
            <li>
              •{' '}
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                Weather data by Open-Meteo.com
              </a>{' '}
              — NOAA HRRR, NBM, ECMWF IFS, and ERA5 historical archive (CC BY 4.0).
            </li>
            <li>
              •{' '}
              <a
                href="https://librewxr.net/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                LibreWXR
              </a>{' '}
              — Smoothed high-DPI MRMS radar, 60-min nowcast, and GOES infrared clouds (CC BY 4.0).
            </li>
            <li>
              • <strong>Iowa Environmental Mesonet (IEM)</strong> — Live NEXRAD ground-truth
              reflectivity sampling.
            </li>
            <li>
              • <strong>OpenFreeMap &amp; OpenStreetMap</strong> — Vector basemap tiles.
            </li>
          </ul>
        </div>
      </div>
    </ModalDialog>
  );
}
