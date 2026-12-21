import { Check, Download, Heart, RefreshCw, RotateCcw, ShieldCheck, Smartphone, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { UserProfile } from '../types';
import { getCurrentAppVersion } from '../utils/appUpdate';
import {
  APP_THEMES,
  BANNER_ARTWORKS,
  DEFAULT_SETTINGS,
  type AppSettings,
} from '../utils/themes';
import { AvatarUploader } from './UserAvatar';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onOpenInstallGuide: () => void;
  onOpenSupport?: () => void;
  onCheckForUpdates?: () => Promise<'found' | 'up-to-date' | 'unavailable'>;
  profile?: UserProfile | null;
  onUpdateAvatar?: (nextAvatar: string | undefined) => void;
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] px-4 py-3 text-left transition hover:border-[var(--sv-accent)]"
    >
      <div className="min-w-0">
        <div className="text-sm font-medium text-[var(--sv-text)]">{label}</div>
        <div className="mt-0.5 text-xs text-[var(--sv-muted)]">{description}</div>
      </div>
      <span
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
          checked
            ? 'border-[var(--sv-accent)] bg-[var(--sv-accent)]'
            : 'border-[var(--sv-border)] bg-[var(--sv-surface-2)]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full transition ${
            checked
              ? 'translate-x-5.5 bg-[var(--sv-accent-fg)]'
              : 'translate-x-1 bg-[var(--sv-muted)]'
          }`}
        />
      </span>
    </button>
  );
}

export function SettingsModal({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  onOpenInstallGuide,
  onOpenSupport,
  onCheckForUpdates,
  profile,
  onUpdateAvatar,
}: SettingsModalProps) {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [appVersion, setAppVersion] = useState<string>('1.0.0');
  const [updateCheckState, setUpdateCheckState] = useState<
    'idle' | 'checking' | 'up-to-date' | 'unavailable'
  >('idle');

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void getCurrentAppVersion().then((v) => {
      if (active) setAppVersion(v);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleInstallClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    onClose();
    onOpenInstallGuide();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-drawer-title"
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--sv-border)] px-5 py-4">
          <div>
            <h2
              id="settings-drawer-title"
              className="font-display text-lg font-semibold text-[var(--sv-text)]"
            >
              Settings &amp; Appearance
            </h2>
            <p className="text-xs text-[var(--sv-muted)]">
              Customize profile picture, themes, artwork, and playback
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-2 text-[var(--sv-muted)] transition hover:text-[var(--sv-text)]"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {profile && onUpdateAvatar && (
            <div className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[var(--sv-text)]">
                  Profile Picture
                </h3>
                <span className="font-mono text-xs text-[var(--sv-muted)]">@{profile.username}</span>
              </div>
              <AvatarUploader
                uid={profile.uid}
                displayName={profile.displayName}
                currentAvatar={profile.avatarData}
                onAvatarUpdated={onUpdateAvatar}
                compact
              />
            </div>
          )}

          {/* Color Theme Picker */}
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[var(--sv-text)]">
                Color Theme
              </h3>
              <span className="text-xs text-[var(--sv-muted)]">Applies app-wide</span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {APP_THEMES.map((theme) => {
                const selected = settings.themeId === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, themeId: theme.id })}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
                      selected
                        ? 'border-[var(--sv-accent)] bg-[var(--sv-accent-soft)]'
                        : 'border-[var(--sv-border)] bg-[var(--sv-bg)] hover:border-[var(--sv-muted)]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
                        style={{
                          backgroundColor: theme.vars.bg,
                          borderColor: theme.vars.border,
                        }}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full"
                          style={{ backgroundColor: theme.vars.accent }}
                        />
                      </span>
                      <div>
                        <div className="text-sm font-medium text-[var(--sv-text)]">
                          {theme.label}
                        </div>
                        <div className="text-xs text-[var(--sv-muted)]">{theme.subtitle}</div>
                      </div>
                    </div>
                    {selected && <Check className="h-4 w-4 shrink-0 text-[var(--sv-accent)]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Hero Backdrop Artwork */}
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-[var(--sv-text)]">
                Banner Artwork
              </h3>
              <span className="text-xs text-[var(--sv-muted)]">Optional backdrop</span>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {BANNER_ARTWORKS.map((art) => {
                const selected = settings.bannerId === art.id;
                return (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, bannerId: art.id })}
                    title={art.label}
                    className={`group flex flex-col items-center gap-1.5 rounded-lg border p-1.5 transition ${
                      selected
                        ? 'border-[var(--sv-accent)] bg-[var(--sv-accent-soft)]'
                        : 'border-[var(--sv-border)] bg-[var(--sv-bg)] hover:border-[var(--sv-muted)]'
                    }`}
                  >
                    <div className="h-11 w-full overflow-hidden rounded-md border border-[var(--sv-border)] bg-[var(--sv-surface-2)]">
                      {art.imageUrl ? (
                        <img
                          src={art.imageUrl}
                          alt={art.label}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[10px] font-medium text-[var(--sv-muted)]">
                          None
                        </div>
                      )}
                    </div>
                    <span className="w-full truncate text-center text-[10px] text-[var(--sv-muted)]">
                      {art.label.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Interface & Extraction Toggles */}
          <div className="space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-[var(--sv-text)]">
              Interface &amp; Playback
            </h3>

            <ToggleRow
              label="Ad-Free Server Relay"
              description="On by default to bypass CORS and block trackers. Turn off to use direct playback (zero server bandwidth inside the Android app)."
              checked={settings.useRelay}
              onChange={(useRelay) => onUpdateSettings({ ...settings, useRelay })}
            />

            <ToggleRow
              label="Show Quick Try Links"
              description="Display sample stream links below the URL box."
              checked={settings.showSampleLinks}
              onChange={(showSampleLinks) => onUpdateSettings({ ...settings, showSampleLinks })}
            />          </div>

          {/* Theater Preferences */}
          <div className="space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-[var(--sv-text)]">
              Theater Preferences
            </h3>
            <ToggleRow
              label="Ambient Theater Glow"
              description="Add a subtle accent-colour glow around the video theater."
              checked={settings.theaterGlow}
              onChange={(theaterGlow) => onUpdateSettings({ ...settings, theaterGlow })}
            />
            <label className="flex items-center justify-between gap-4 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] px-4 py-3">
              <span className="min-w-0">
                <span className="block text-sm font-medium text-[var(--sv-text)]">Default Playback Speed</span>
                <span className="mt-0.5 block text-xs text-[var(--sv-muted)]">Used when a new video starts.</span>
              </span>
              <select
                value={settings.defaultPlaybackRate}
                onChange={(e) => onUpdateSettings({ ...settings, defaultPlaybackRate: Number(e.target.value) })}
                className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-2 text-xs text-[var(--sv-text)] outline-none focus:border-[var(--sv-accent)]"
                aria-label="Default playback speed"
              >
                {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                  <option key={rate} value={rate}>{rate}×</option>
                ))}
              </select>
            </label>
          </div>

          {/* Mobile App & Support */}
          <div className="space-y-2 border-t border-[var(--sv-border)] pt-4">
            <h3 className="font-display text-sm font-semibold text-[var(--sv-text)]">
              App &amp; Support
            </h3>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {!isInstalled && (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-2.5 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                >
                  {isInstallable ? (
                    <Download className="h-3.5 w-3.5 text-[var(--sv-accent)]" />
                  ) : (
                    <Smartphone className="h-3.5 w-3.5 text-[var(--sv-accent)]" />
                  )}
                  <span>{isInstallable ? 'Install App' : 'Android / iOS App'}</span>
                </button>
              )}

              {onOpenSupport && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSupport();
                  }}
                  className={`inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-2.5 text-xs font-medium text-[var(--sv-text)] transition hover:border-rose-500/50 ${
                    isInstalled ? 'sm:col-span-2' : ''
                  }`}
                >
                  <Heart className="h-3.5 w-3.5 text-rose-400" />
                  <span>Support StreamVault (QR)</span>
                </button>
              )}
            </div>

            <div className="space-y-2.5 pt-1">
              <ToggleRow
                label="Show updates"
                description="Automatically notify when a newer StreamVault release is available on GitHub."
                checked={settings.showUpdates}
                onChange={(showUpdates) => onUpdateSettings({ ...settings, showUpdates })}
              />

              {onCheckForUpdates && (
                <button
                  type="button"
                  disabled={updateCheckState === 'checking'}
                  onClick={async () => {
                    setUpdateCheckState('checking');
                    const result = await onCheckForUpdates();
                    if (result === 'found') {
                      setUpdateCheckState('idle');
                      onClose();
                    } else {
                      setUpdateCheckState(result);
                    }
                  }}
                  className="inline-flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-2.5 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] disabled:opacity-60"
                >
                  <span className="inline-flex items-center gap-2">
                    <RefreshCw
                      className={`h-3.5 w-3.5 text-[var(--sv-accent)] ${
                        updateCheckState === 'checking' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>
                      {updateCheckState === 'checking'
                        ? 'Checking GitHub...'
                        : updateCheckState === 'up-to-date'
                          ? 'You are on the latest version'
                          : updateCheckState === 'unavailable'
                            ? 'No release published yet'
                            : 'Check for updates'}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] text-[var(--sv-muted)] tabular-nums">
                    v{appVersion}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[var(--sv-border)] px-5 py-3">
          <div className="flex items-center gap-1.5 text-xs text-[var(--sv-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            <span>Saved locally</span>
          </div>
          <button
            type="button"
            onClick={() => onUpdateSettings(DEFAULT_SETTINGS)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-1.5 text-xs font-medium text-[var(--sv-muted)] transition hover:text-[var(--sv-text)]"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
