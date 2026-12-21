import { AnimatePresence, motion } from 'motion/react';
import { ArrowDownToLine, ExternalLink, X } from 'lucide-react';
import { useEffect } from 'react';
import {
  formatBytes,
  openUpdateDownload,
  type AppUpdateInfo,
} from '../utils/appUpdate';

interface AppUpdateModalProps {
  update: AppUpdateInfo | null;
  onClose: () => void;
}

function formatReleaseDate(iso?: string): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return null;
  }
}

export function AppUpdateModal({ update, onClose }: AppUpdateModalProps) {
  useEffect(() => {
    if (!update) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [update, onClose]);

  const handleUpdateNow = async () => {
    if (!update) return;
    await openUpdateDownload(update.downloadUrl);
    onClose();
  };

  const sizeLabel = update ? formatBytes(update.assetSizeBytes) : null;
  const dateLabel = update ? formatReleaseDate(update.publishedAt) : null;
  const cleanNotes = (update?.releaseNotes || '').trim();

  return (
    <AnimatePresence>
      {update && (
        <motion.div
          key="app-update-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="app-update-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-[90] flex items-end justify-center bg-black/80 p-4 backdrop-blur-sm sm:items-center"
        >
          <motion.div
            key="app-update-sheet"
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text)] shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-[var(--sv-border)] px-5 py-4">
              <div className="min-w-0">
                <h2
                  id="app-update-title"
                  className="font-display text-lg font-semibold text-[var(--sv-text)]"
                >
                  Update available
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--sv-muted)] tabular-nums">
                  <span>Current v{update.currentVersion}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[var(--sv-text)]">New v{update.latestVersion}</span>
                  {sizeLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{sizeLabel}</span>
                    </>
                  )}
                  {dateLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{dateLabel}</span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close update prompt"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] text-[var(--sv-muted)] transition hover:text-[var(--sv-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="space-y-4 px-5 py-4">
              <p className="text-sm leading-relaxed text-[var(--sv-muted)]">
                A newer release of <span className="font-medium text-[var(--sv-text)]">StreamVault</span> is ready on GitHub. Download the latest APK to get the newest improvements and fixes.
              </p>

              {cleanNotes && (
                <div className="max-h-36 overflow-y-auto rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3.5 py-3">
                  <div className="mb-1.5 text-xs font-semibold text-[var(--sv-text)]">
                    What&apos;s new
                  </div>
                  <p className="whitespace-pre-line text-xs leading-relaxed text-[var(--sv-muted)]">
                    {cleanNotes}
                  </p>
                </div>
              )}
            </div>

            {/* Footer actions */}
            <div className="flex items-center gap-3 border-t border-[var(--sv-border)] bg-[var(--sv-bg)]/40 px-5 py-3.5">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] px-4 py-2.5 text-sm font-medium whitespace-nowrap text-[var(--sv-text)] transition hover:border-[var(--sv-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]"
              >
                Later
              </button>
              <button
                type="button"
                onClick={() => void handleUpdateNow()}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--sv-accent)] px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--sv-surface)]"
              >
                {update.assetName?.toLowerCase().endsWith('.apk') ? (
                  <ArrowDownToLine className="h-4 w-4 shrink-0" />
                ) : (
                  <ExternalLink className="h-4 w-4 shrink-0" />
                )}
                <span>Update now</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
