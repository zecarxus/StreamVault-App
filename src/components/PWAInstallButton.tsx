import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useEffect } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallGuideModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { isIOS } = usePWAInstall();

  useEffect(() => {
    if (!isOpen) return;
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
      aria-labelledby="pwa-install-guide-title"
    >
      <div
        className="w-full max-w-md rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-5 text-[var(--sv-text)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--sv-border)] pb-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="StreamVault App Icon"
              className="h-10 w-10 rounded-lg border border-[var(--sv-border)] object-cover"
            />
            <div>
              <h2
                id="pwa-install-guide-title"
                className="font-display text-base font-semibold text-[var(--sv-text)]"
              >
                Install StreamVault on {isIOS ? 'iPhone / iPad' : 'Android'}
              </h2>
              <p className="text-xs text-[var(--sv-muted)]">
                Runs full-screen with custom app icon
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-1.5 text-[var(--sv-muted)] hover:text-[var(--sv-text)]"
            aria-label="Close install guide"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isIOS ? (
          <ol className="mt-4 list-decimal space-y-2 pl-4 text-xs leading-relaxed text-[var(--sv-muted)]">
            <li>
              Open your published/shared StreamVault link in{' '}
              <strong className="text-[var(--sv-text)]">Safari</strong> (outside any embedded preview
              frame).
            </li>
            <li>
              Tap the <strong className="text-[var(--sv-text)]">Share</strong> icon in Safari&apos;s
              toolbar.
            </li>
            <li>
              Scroll down and tap{' '}
              <strong className="text-[var(--sv-text)]">Add to Home Screen</strong>.
            </li>
          </ol>
        ) : (
          <ol className="mt-4 list-decimal space-y-2 pl-4 text-xs leading-relaxed text-[var(--sv-muted)]">
            <li>
              Open your published or shared app link directly in{' '}
              <strong className="text-[var(--sv-text)]">Chrome for Android</strong> (not inside an
              editor preview frame).
            </li>
            <li>
              Tap the <strong className="text-[var(--sv-text)]">Install App</strong> button or
              Chrome&apos;s{' '}
              <strong className="text-[var(--sv-text)]">
                ⋮ Menu → Add to Home screen / Install app
              </strong>
              .
            </li>
            <li>
              To package an APK build later, enter your live URL into{' '}
              <span className="font-mono text-[var(--sv-accent)]">pwabuilder.com</span> to generate
              a signed Android APK/AAB.
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-lg bg-[var(--sv-accent)] py-2.5 text-xs font-semibold text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)]"
        >
          Got It
        </button>
      </div>
    </div>
  );
}

export function PWAInstallButton({ onOpenGuide }: { onOpenGuide?: () => void }) {
  const { isInstallable, isInstalled, install } = usePWAInstall();

  if (isInstalled || !isInstallable) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={async () => {
        if (isInstallable) await install();
        else onOpenGuide?.();
      }}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-2 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] sm:px-3"
      title="Install StreamVault as an Android or mobile app"
    >
      {isInstallable ? (
        <Download className="h-3.5 w-3.5 text-[var(--sv-accent)]" />
      ) : (
        <Smartphone className="h-3.5 w-3.5 text-[var(--sv-accent)]" />
      )}
      <span className="hidden sm:inline">Install App</span>
      <span className="sm:hidden">App</span>
    </button>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-[var(--sv-accent)] bg-[var(--sv-surface)] px-3 py-2 text-xs font-medium text-[var(--sv-text)]">
      <WifiOff className="h-3.5 w-3.5 text-[var(--sv-accent)]" />
      <span>Offline Mode — Cached interface loaded</span>
    </div>
  );
}
