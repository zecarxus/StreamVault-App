import { Coffee, Heart, QrCode, X } from 'lucide-react';
import { useEffect, useState } from 'react';

interface SupportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SupportModal({ isOpen, onClose }: SupportModalProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setImgFailed(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="support-modal-title"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-6 text-[var(--sv-text)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--sv-border)] pb-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <Coffee className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="support-modal-title"
                className="font-display text-lg font-bold text-[var(--sv-text)]"
              >
                Buy me a cawfee!
              </h2>
              <p className="text-xs text-[var(--sv-muted)]">
                Scan the QR code below to chip in
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-1.5 text-[var(--sv-muted)] transition hover:text-[var(--sv-text)]"
            aria-label="Close support dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center text-center">
          <div className="relative flex h-64 w-64 items-center justify-center overflow-hidden rounded-xl border border-[var(--sv-border)] bg-[#0e0e0e] p-2">
            {!imgFailed ? (
              <img
                src="/assets/aistudio/IMG_20261217_134325_121_fdb749bd.jpg"
                alt="Buy me a cawfee QR code"
                onError={() => setImgFailed(true)}
                className="h-full w-full rounded-lg object-contain"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-lg bg-[var(--sv-surface-2)] p-4 text-[var(--sv-muted)]">
                <QrCode className="h-10 w-10 text-[var(--sv-accent)]" />
                <span className="font-display text-sm font-bold text-[var(--sv-text)]">
                  Buy me a cawfee!
                </span>
                <span className="text-xs">Thank you for supporting the project</span>
              </div>
            )}
          </div>

          <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--sv-text)]">
            <Heart className="h-3.5 w-3.5 fill-rose-400 text-rose-400" />
            <span>Truly appreciate any help!</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--sv-muted)]">
            Every little tip helps keep StreamVault fast, clean, and ad-free. Thanks a ton for
            watching and supporting!
          </p>

          <div className="mt-5 flex w-full items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-lg bg-[var(--sv-accent)] px-4 py-2.5 text-xs font-semibold text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)]"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
