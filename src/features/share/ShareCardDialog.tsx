import { useEffect, useState } from 'react';
import { Check, Copy, Download, Link2, Loader2, Share2 } from 'lucide-react';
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
  const [copiedImage, setCopiedImage] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareNote, setShareNote] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setCopiedImage(false);
      setCopiedLink(false);
      setShareNote(null);
    }
  }, [open]);

  const canUseWebShareFiles = (() => {
    if (!artifact || typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      return false;
    }
    try {
      const file = new File([artifact.blob], artifact.filename, { type: 'image/png' });
      return typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  })();

  const canCopyImage =
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function' &&
    typeof ClipboardItem !== 'undefined';

  const handleNativeShare = async () => {
    if (!artifact) return;
    setShareNote(null);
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
      // Fallback: download PNG if native share sheet rejects
      handleDownload();
    }
  };

  const handleDownload = () => {
    if (!artifact) return;
    const a = document.createElement('a');
    a.href = artifact.previewUrl;
    a.download = artifact.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setShareNote('Image saved! Ready to text or post.');
  };

  const handleCopyImage = async () => {
    if (!artifact || !canCopyImage) return;
    setShareNote(null);
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': artifact.blob })]);
      setCopiedImage(true);
      window.setTimeout(() => setCopiedImage(false), 2200);
    } catch {
      setShareNote('Image copy is restricted in this browser — use Download PNG instead.');
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      window.prompt('Shareable PublicSky link:', shareUrl);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={dialogTitle}
      subtitle="Clean, ad-free image ready to text or post"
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
            <span>Rendering high-res weather card…</span>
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

            {shareNote && (
              <p className="text-center text-xs text-emerald-400" role="status">
                {shareNote}
              </p>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {canUseWebShareFiles ? (
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-950 transition-opacity hover:opacity-90 sm:col-span-2"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Share2 size={16} aria-hidden="true" />
                  <span>Share Image</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-950 transition-opacity hover:opacity-90 sm:col-span-2"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Download size={16} aria-hidden="true" />
                  <span>Download PNG</span>
                </button>
              )}

              {canUseWebShareFiles && (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-opacity hover:opacity-85"
                  style={{
                    backgroundColor: 'var(--bg-surface-subtle)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Download size={14} aria-hidden="true" />
                  <span>Save PNG</span>
                </button>
              )}

              {canCopyImage && (
                <button
                  type="button"
                  onClick={() => void handleCopyImage()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-opacity hover:opacity-85"
                  style={{
                    backgroundColor: 'var(--bg-surface-subtle)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {copiedImage ? (
                    <>
                      <Check size={14} className="text-emerald-400" aria-hidden="true" />
                      <span>Image Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} aria-hidden="true" />
                      <span>Copy Image</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-opacity hover:opacity-85"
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
            </div>
          </>
        ) : null}
      </div>
    </ModalDialog>
  );
}
