import { Bell, Check, RotateCcw, X } from 'lucide-react';
import { useEffect } from 'react';
import {
  ALL_RUST_LEAGUE_IDS,
  DEFAULT_RUST_PREFERENCES,
  RUST_PRO_LEAGUES,
  RUST_TIMEZONE_OPTIONS,
  type RustCardDensity,
  type RustKickoffReminder,
  type RustPreferences,
  type RustTimeFormat,
} from '../utils/rustPreferences';
import { hasNativeStreamRelay } from '../utils/nativeBridge';
import type { BrowserNotifPermission } from './NotificationCenter';

interface RustPreferencesDrawerProps {
  open: boolean;
  preferences: RustPreferences;
  browserPermission: BrowserNotifPermission;
  onRequestBrowserPermission: () => void;
  onSendTestNotification?: () => void;
  onUpdate: (next: RustPreferences) => void;
  onClose: () => void;
}

export function RustPreferencesDrawer({
  open,
  preferences,
  browserPermission,
  onRequestBrowserPermission,
  onSendTestNotification,
  onUpdate,
  onClose,
}: RustPreferencesDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectedSet = new Set(preferences.selectedLeagueIds);
  const allSelected = preferences.selectedLeagueIds.length === ALL_RUST_LEAGUE_IDS.length;

  const toggleLeague = (id: string) => {
    const next = new Set(selectedSet);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    onUpdate({
      ...preferences,
      selectedLeagueIds: ALL_RUST_LEAGUE_IDS.filter((lid) => next.has(lid)),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Rust Preferences"
    >
      <aside
        className="flex h-full w-80 max-w-[90vw] flex-col border-l border-[#34245C] bg-[#0B0714] text-[#F5F3FF] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#34245C] px-5 py-4">
          <h2 className="font-display text-lg font-bold tracking-tight text-white">
            Preferences
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preferences"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#34245C] bg-[#140E24] text-purple-200 transition hover:border-[#A855F7] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Controls */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Time format */}
          <div className="space-y-1.5">
            <label
              htmlFor="rust-pref-time-format"
              className="block text-xs font-semibold text-purple-100"
            >
              Time format
            </label>
            <select
              id="rust-pref-time-format"
              value={preferences.timeFormat}
              onChange={(e) =>
                onUpdate({
                  ...preferences,
                  timeFormat: e.target.value as RustTimeFormat,
                })
              }
              className="w-full rounded-xl border border-[#34245C] bg-[#140E24] px-3 py-2.5 text-sm text-white focus:border-[#A855F7] focus:outline-none"
            >
              <option value="auto">Auto (device default)</option>
              <option value="12h">12-hour (AM / PM)</option>
              <option value="24h">24-hour (HH:MM)</option>
            </select>
          </div>

          {/* Timezone */}
          <div className="space-y-1.5">
            <label
              htmlFor="rust-pref-timezone"
              className="block text-xs font-semibold text-purple-100"
            >
              Timezone
            </label>
            <select
              id="rust-pref-timezone"
              value={preferences.timezone}
              onChange={(e) =>
                onUpdate({
                  ...preferences,
                  timezone: e.target.value,
                })
              }
              className="w-full rounded-xl border border-[#34245C] bg-[#140E24] px-3 py-2.5 text-sm text-white focus:border-[#A855F7] focus:outline-none"
            >
              {RUST_TIMEZONE_OPTIONS.map((tz) => (
                <option key={tz.value} value={tz.value}>
                  {tz.label}
                </option>
              ))}
            </select>
          </div>

          {/* Match card density */}
          <div className="space-y-1.5">
            <label
              htmlFor="rust-pref-density"
              className="block text-xs font-semibold text-purple-100"
            >
              Match card density
            </label>
            <select
              id="rust-pref-density"
              value={preferences.cardDensity}
              onChange={(e) =>
                onUpdate({
                  ...preferences,
                  cardDensity: e.target.value as RustCardDensity,
                })
              }
              className="w-full rounded-xl border border-[#34245C] bg-[#140E24] px-3 py-2.5 text-sm text-white focus:border-[#A855F7] focus:outline-none"
            >
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          </div>

          {/* Kickoff reminders */}
          <div className="space-y-1.5">
            <label
              htmlFor="rust-pref-reminder"
              className="block text-xs font-semibold text-purple-100"
            >
              Kickoff reminders
            </label>
            <select
              id="rust-pref-reminder"
              value={preferences.kickoffReminder}
              onChange={(e) =>
                onUpdate({
                  ...preferences,
                  kickoffReminder: e.target.value as RustKickoffReminder,
                })
              }
              className="w-full rounded-xl border border-[#34245C] bg-[#140E24] px-3 py-2.5 text-sm text-white focus:border-[#A855F7] focus:outline-none"
            >
              <option value="15">On — notify 15 min before a followed match</option>
              <option value="30">On — notify 30 min before a followed match</option>
              <option value="45">On — notify 45 min before a followed match</option>
              <option value="0">On — notify only at kickoff / live</option>
              <option value="off">Off</option>
            </select>

            {preferences.kickoffReminder !== 'off' && browserPermission === 'default' && (
              <button
                type="button"
                onClick={onRequestBrowserPermission}
                className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#A855F7]/60 bg-[#A855F7]/15 px-3 py-1.5 text-xs font-semibold text-purple-200 transition hover:bg-[#A855F7]/25"
              >
                <Bell className="h-3.5 w-3.5" />
                <span>
                  {hasNativeStreamRelay()
                    ? 'Allow phone notifications'
                    : 'Allow browser notifications'}
                </span>
              </button>
            )}

            {preferences.kickoffReminder !== 'off' && browserPermission === 'denied' && (
              <p className="mt-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                Notifications are blocked in device settings. In-app alerts still appear while StreamVault is open.
              </p>
            )}

            {preferences.kickoffReminder !== 'off' &&
              (browserPermission === 'granted' || browserPermission === 'unsupported') &&
              onSendTestNotification && (
                <button
                  type="button"
                  onClick={onSendTestNotification}
                  className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
                >
                  <Bell className="h-3.5 w-3.5" />
                  <span>Send test notification</span>
                </button>
              )}
          </div>

          {/* Divider */}
          <div className="border-t border-[#34245C]" />

          {/* My Leagues */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h3 className="font-display text-sm font-bold text-white">My Leagues</h3>
                <span className="font-mono text-[10px] text-purple-300/75 tabular-nums">
                  {preferences.selectedLeagueIds.length}/{ALL_RUST_LEAGUE_IDS.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdate({
                    ...preferences,
                    selectedLeagueIds: allSelected ? [] : ALL_RUST_LEAGUE_IDS,
                  })
                }
                className="text-[11px] font-semibold text-purple-300 transition hover:text-white"
              >
                {allSelected ? 'Clear all' : 'Select all'}
              </button>
            </div>
            <p className="text-xs leading-relaxed text-purple-200/70">
              Major leagues, MLS, Brasileirão, and Saudi Pro League are on by default. Toggle any other league or cup below.
            </p>

            {(['major', 'more'] as const).map((groupKey) => {
              const items = RUST_PRO_LEAGUES.filter((l) => l.group === groupKey);
              return (
                <div key={groupKey} className="space-y-1 pt-1">
                  <div className="px-2 pb-0.5 font-mono text-[10px] font-semibold tracking-wider text-purple-300/75 uppercase">
                    {groupKey === 'major' ? 'Major Leagues (Default)' : 'More Leagues & Cups'}
                  </div>
                  {items.map((league) => {
                    const checked = selectedSet.has(league.id);
                    return (
                      <button
                        key={league.id}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleLeague(league.id)}
                        className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm transition hover:bg-[#140E24]"
                      >
                        <span
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                            checked
                              ? 'border-[#3B82F6] bg-[#3B82F6] text-white'
                              : 'border-[#47337A] bg-[#140E24] text-transparent'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5 stroke-[3]" />
                        </span>
                        <span className={checked ? 'font-medium text-white' : 'text-purple-200/65'}>
                          {league.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#34245C] bg-[#0F0A1C] px-5 py-3.5">
          <button
            type="button"
            onClick={() => onUpdate(DEFAULT_RUST_PREFERENCES)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#34245C] bg-[#140E24] px-3 py-1.5 text-xs font-semibold text-purple-200 transition hover:border-[#A855F7] hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset defaults</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#A855F7] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#C084FC]"
          >
            Done
          </button>
        </div>
      </aside>
    </div>
  );
}
