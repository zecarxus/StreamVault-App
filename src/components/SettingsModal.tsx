import {
  Check,
  Copy,
  Download,
  Heart,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { UserProfile } from '../types';
import { getCurrentAppVersion } from '../utils/appUpdate';
import {
  RELAY_CODE_NOTE_MAX,
  deleteRelayCode,
  generateRelayCode,
  listRelayCodes,
  type RelayCodeRecord,
} from '../utils/relayCodes';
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
  isOwner?: boolean;
  ownerUid?: string | null;
  effectiveUseRelay?: boolean;
  relayPassArmed?: boolean;
  onRequestRelayToggle?: (next: boolean) => void;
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
  isOwner = false,
  ownerUid = null,
  effectiveUseRelay,
  relayPassArmed = false,
  onRequestRelayToggle,
}: SettingsModalProps) {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [appVersion, setAppVersion] = useState<string>(
    () => (import.meta.env.VITE_APP_VERSION as string | undefined) || '1.1.4',
  );
  const [updateCheckState, setUpdateCheckState] = useState<
    'idle' | 'checking' | 'up-to-date' | 'unavailable'
  >('idle');

  // Owner-only Relay Access Code manager state
  const [relayCodes, setRelayCodes] = useState<RelayCodeRecord[]>([]);
  const [codesLoading, setCodesLoading] = useState(false);
  const [codesError, setCodesError] = useState<string | null>(null);
  const [codeNote, setCodeNote] = useState('');
  const [creatingCode, setCreatingCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadCodes = useCallback(async () => {
    if (!isOwner || !ownerUid) return;
    setCodesLoading(true);
    setCodesError(null);
    try {
      const items = await listRelayCodes(50);
      setRelayCodes(items);
    } catch {
      setCodesError('Could not load relay codes. Make sure you are online.');
    } finally {
      setCodesLoading(false);
    }
  }, [isOwner, ownerUid]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void getCurrentAppVersion().then((v) => {
      if (active) setAppVersion(v);
    });
    if (isOwner && ownerUid) {
      void loadCodes();
    }
    return () => {
      active = false;
    };
  }, [isOpen, isOwner, ownerUid, loadCodes]);

  const handleGenerateCode = async () => {
    if (!isOwner || !ownerUid || creatingCode) return;
    setCreatingCode(true);
    setCodesError(null);
    try {
      const created = await generateRelayCode(ownerUid, codeNote);
      setRelayCodes((prev) => [created, ...prev]);
      setCodeNote('');
      try {
        await navigator.clipboard.writeText(created.code);
        setCopiedCode(created.code);
        window.setTimeout(() => setCopiedCode((prev) => (prev === created.code ? null : prev)), 2200);
      } catch {
        // Clipboard optional
      }
    } catch {
      setCodesError('Could not generate a code right now. Please try again.');
    } finally {
      setCreatingCode(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDeleteCode = async (code: string) => {
    setCodesError(null);
    try {
      await deleteRelayCode(code);
      setRelayCodes((prev) => prev.filter((item) => item.code !== code));
    } catch {
      setCodesError('Could not delete that code.');
    }
  };

  const relaySwitchChecked =
    typeof effectiveUseRelay === 'boolean' ? effectiveUseRelay : settings.useRelay;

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
              description={
                isOwner
                  ? 'Direct mode is default. Owner access (@zecarxus) can toggle Server Relay anytime.'
                  : relaySwitchChecked
                    ? relayPassArmed
                      ? '1-time Relay pass ready — applies to your next watch, then returns to Direct.'
                      : 'Active for this watch session. Turning off returns to Direct mode.'
                    : 'Direct mode is default. Turn on with a 1-time access code from @zecarxus.'
              }
              checked={relaySwitchChecked}
              onChange={(nextRelay) => {
                if (onRequestRelayToggle) {
                  onRequestRelayToggle(nextRelay);
                } else {
                  onUpdateSettings({ ...settings, useRelay: nextRelay });
                }
              }}
            />

            <ToggleRow
              label="Show Quick Try Links"
              description="Display sample stream links below the URL box."
              checked={settings.showSampleLinks}
              onChange={(showSampleLinks) => onUpdateSettings({ ...settings, showSampleLinks })}
            />
          </div>

          {/* Owner-Only One-Time Relay Access Codes */}
          {isOwner && ownerUid && (
            <div className="space-y-3 rounded-xl border border-[var(--sv-accent)]/40 bg-[var(--sv-bg)] p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 shrink-0 text-[var(--sv-accent)]" />
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[var(--sv-text)]">
                      Owner Relay Codes
                    </h3>
                    <p className="text-[11px] text-[var(--sv-muted)]">
                      Generate 1-time codes for others to use Server Relay once.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={codesLoading}
                  onClick={() => void loadCodes()}
                  className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1.5 text-[var(--sv-muted)] transition hover:text-[var(--sv-text)] disabled:opacity-50"
                  title="Refresh relay codes"
                  aria-label="Refresh relay codes"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${codesLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={RELAY_CODE_NOTE_MAX}
                  value={codeNote}
                  onChange={(e) => setCodeNote(e.target.value)}
                  placeholder="Optional label (e.g. Alex)"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-3 py-2 text-xs text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/60 focus:border-[var(--sv-accent)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={creatingCode}
                  onClick={() => void handleGenerateCode()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--sv-accent)] px-3 py-2 text-xs font-semibold text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)] disabled:opacity-60"
                >
                  {creatingCode ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  <span>Generate</span>
                </button>
              </div>

              {codesError && (
                <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-400">
                  {codesError}
                </p>
              )}

              {codesLoading && relayCodes.length === 0 ? (
                <p className="py-2 text-center text-xs text-[var(--sv-muted)]">Loading codes…</p>
              ) : relayCodes.length === 0 ? (
                <p className="py-1 text-center text-xs text-[var(--sv-muted)]">
                  No codes created yet. Generate one above to share.
                </p>
              ) : (
                <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                  {relayCodes.map((item) => {
                    const isCopied = copiedCode === item.code;
                    return (
                      <div
                        key={item.code}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`font-mono text-xs font-semibold tracking-wider ${
                                item.used
                                  ? 'text-[var(--sv-muted)] line-through'
                                  : 'text-[var(--sv-text)]'
                              }`}
                            >
                              {item.code}
                            </span>
                            <span
                              className={`font-mono text-[10px] font-medium ${
                                item.used ? 'text-[var(--sv-muted)]' : 'text-emerald-400'
                              }`}
                            >
                              {item.used ? 'Used' : 'Unused'}
                            </span>
                          </div>
                          {item.note && (
                            <p className="truncate text-[11px] text-[var(--sv-muted)]">
                              {item.note}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {!item.used && (
                            <button
                              type="button"
                              onClick={() => void handleCopyCode(item.code)}
                              className="rounded-md border border-[var(--sv-border)] bg-[var(--sv-bg)] p-1.5 text-[var(--sv-muted)] transition hover:text-[var(--sv-text)]"
                              title="Copy code"
                              aria-label={`Copy code ${item.code}`}
                            >
                              {isCopied ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteCode(item.code)}
                            className="rounded-md border border-[var(--sv-border)] bg-[var(--sv-bg)] p-1.5 text-[var(--sv-muted)] transition hover:border-red-500/50 hover:text-red-400"
                            title={item.used ? 'Remove used code' : 'Revoke code'}
                            aria-label={`Delete code ${item.code}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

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
