import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';

interface InstallPromptBannerProps {
  canInstallNative: boolean;
  isIosInstallable: boolean;
  onTriggerNativeInstall: () => Promise<boolean>;
  onDismiss: () => void;
}

export function InstallPromptBanner({
  canInstallNative,
  isIosInstallable,
  onTriggerNativeInstall,
  onDismiss,
}: InstallPromptBannerProps) {
  const [showIosSteps, setShowIosSteps] = useState(false);

  if (!canInstallNative && !isIosInstallable) return null;

  return (
    <aside
      aria-label="Add PublicSky to your Home Screen"
      className="ps-card px-4 py-3 text-xs"
    >
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            aria-hidden="true"
          >
            <Smartphone size={16} />
          </span>
          <div className="min-w-0">
            <div className="font-semibold">Add PublicSky to your Home Screen</div>
            <p className="text-2xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
              {isIosInstallable
                ? 'One-tap launches & unlocks iPhone rain and severe weather push alerts.'
                : 'Instant full-screen launches, offline forecasts & push rain alerts.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canInstallNative ? (
            <button
              type="button"
              onClick={() => void onTriggerNativeInstall()}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-2xs font-semibold text-slate-950 transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Download size={12} aria-hidden="true" />
              <span>Install</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowIosSteps((v) => !v)}
              aria-expanded={showIosSteps}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-2xs font-semibold transition-opacity hover:opacity-85"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              <Share size={12} aria-hidden="true" />
              <span>{showIosSteps ? 'Hide steps' : 'How to add'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss install prompt"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full transition-opacity hover:opacity-80"
            style={{ color: 'var(--text-muted)' }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      {isIosInstallable && showIosSteps && (
        <ol
          className="mt-2.5 list-decimal space-y-1 rounded-xl px-4 py-2.5 pl-8 text-2xs leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-surface-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <li>
            Tap the Safari <strong>Share</strong> icon (square with upward arrow) in the toolbar.
          </li>
          <li>
            Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
          </li>
        </ol>
      )}
    </aside>
  );
}
