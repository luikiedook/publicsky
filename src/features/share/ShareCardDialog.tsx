import { useEffect, useState } from 'react';
import { Check, Image as ImageIcon, Link2, Loader2, Share2 } from 'lucide-react';
import { ModalDialog } from '../../components/ModalDialog';
import type { ShareCardArtifact } from './shareCardRenderer';

interface ShareCardDialogProps {
  open: boolean;
  onClose: () => void;
  dialogTitle?: string;
  artifact: ShareCardArtifact | null;
  loading: boolean;
  error: string | null;
  shareUrl: string;
  forecastShareMode?: 'now' | 'weekly' | null;
  onChangeForecastShareMode?: (mode: 'now' | 'weekly') => void;
}

export function ShareCardDialog({
  open,
  onClose,
  dialogTitle = 'Share Weather Card',
  artifact,
  loading,
  error,
  shareUrl,
  forecastShareMode = null,
  onChangeForecastShareMode,
}: ShareCardDialogProps) {
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!open) {
      setCopiedLink(false);
    }
  }, [open]);

  const canShareLink =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const canShareImageFile = (() => {
    if (!artifact || !canShareLink) return false;
    try {
      const file = new File([artifact.blob], artifact.filename, { type: 'image/png' });
      return typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  })();

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      window.prompt('Shareable PublicSky link:', shareUrl);
    }
  };

  const handleShareLink = async () => {
    if (!canShareLink) {
      await handleCopyLink();
      return;
    }
    try {
      await navigator.share({
        title: artifact?.title ?? dialogTitle,
        text: artifact?.text ?? 'Check out this forecast on PublicSky',
        url: shareUrl,
      });
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      await handleCopyLink();
    }
  };

  const handleShareImage = async () => {
    if (!artifact || !canShareImageFile) return;
    try {
      const file = new File([artifact.blob], artifact.filename, { type: 'image/png' });
      await navigator.share({
        files: [file],
        title: artifact.title,
        text: artifact.text,
        url: shareUrl,
      });
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={dialogTitle}
      subtitle="Share an interactive forecast link or card"
    >
      <div className="space-y-4">
        {forecastShareMode !== null && onChangeForecastShareMode && (
          <div
            role="tablist"
            aria-label="Forecast share card view"
            className="grid grid-cols-2 gap-1 rounded-xl p-1"
            style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
          >
            {(
              [
                { id: 'now', label: 'Right Now' },
                { id: 'weekly', label: '7-Day Outlook' },
              ] as const
            ).map((opt) => {
              const active = forecastShareMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChangeForecastShareMode(opt.id)}
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    boxShadow: active ? '0 1px 3px rgba(2, 6, 23, 0.16)' : 'none',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}

        {loading ? (
          <div
            className="flex h-64 flex-col items-center justify-center gap-2 rounded-2xl text-xs"
            style={{
              backgroundColor: 'var(--bg-surface-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <Loader2 size={22} className="animate-spin" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <span>Rendering weather card…</span>
          </div>
        ) : error ? (
          <div
            className="rounded-xl p-4 text-xs text-rose-400"
            style={{
              backgroundColor: 'rgba(244, 63, 94, 0.12)',
              border: '1px solid rgba(244, 63, 94, 0.3)',
            }}
          >
            {error}
          </div>
        ) : artifact ? (
          <>
            <div
              className="overflow-hidden rounded-2xl shadow-lg"
              style={{ border: '1px solid var(--border-hairline)' }}
            >
              <img
                src={artifact.previewUrl}
                alt={artifact.title}
                className="block h-auto max-h-[22rem] w-full object-contain bg-slate-950"
              />
            </div>

            <div className="space-y-2">
              {/* Standout primary CTA: Share Link (native sheet on mobile, Copy Link on desktop) */}
              <button
                type="button"
                onClick={() => void handleShareLink()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-slate-950 shadow-sm transition-opacity hover:opacity-90"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                {canShareLink ? (
                  <>
                    <Share2 size={16} aria-hidden="true" />
                    <span>Share Link</span>
                  </>
                ) : copiedLink ? (
                  <>
                    <Check size={16} aria-hidden="true" />
                    <span>Link Copied</span>
                  </>
                ) : (
                  <>
                    <Link2 size={16} aria-hidden="true" />
                    <span>Copy Share Link</span>
                  </>
                )}
              </button>

              {/* Secondary actions: Copy Link (when primary uses native share) + subtle Share Image */}
              {(canShareLink || canShareImageFile) && (
                <div
                  className={
                    canShareLink && canShareImageFile
                      ? 'grid grid-cols-2 gap-2'
                      : 'grid grid-cols-1 gap-2'
                  }
                >
                  {canShareLink && (
                    <button
                      type="button"
                      onClick={() => void handleCopyLink()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-opacity hover:opacity-85"
                      style={{
                        backgroundColor: 'var(--bg-surface-subtle)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {copiedLink ? (
                        <>
                          <Check size={14} className="text-emerald-400" aria-hidden="true" />
                          <span>Link Copied</span>
                        </>
                      ) : (
                        <>
                          <Link2 size={14} aria-hidden="true" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>
                  )}

                  {canShareImageFile && (
                    <button
                      type="button"
                      onClick={() => void handleShareImage()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-medium transition-opacity hover:opacity-85"
                      style={{
                        backgroundColor: 'var(--bg-surface-subtle)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <ImageIcon size={14} aria-hidden="true" />
                      <span>Share Image</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </ModalDialog>
  );
}
