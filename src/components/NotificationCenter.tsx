import { Bell, BellOff, CheckCheck, MessageSquare, Radio, Trash2, Trophy, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { NotificationItem } from '../types';
import {
  getNativeNotificationPermission,
  hasNativeStreamRelay,
  requestNativeNotificationPermission,
  showNativeNotification,
  type NativeNotificationPayload,
} from '../utils/nativeBridge';

export type BrowserNotifPermission = 'default' | 'granted' | 'denied' | 'unsupported';

export function getBrowserNotificationPermission(): BrowserNotifPermission {
  if (hasNativeStreamRelay()) {
    return 'default';
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export async function syncAppNotificationPermission(): Promise<BrowserNotifPermission> {
  if (hasNativeStreamRelay()) {
    return getNativeNotificationPermission();
  }
  return getBrowserNotificationPermission();
}

export async function requestAppNotificationPermission(): Promise<BrowserNotifPermission> {
  if (hasNativeStreamRelay()) {
    return requestNativeNotificationPermission();
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await window.Notification.requestPermission();
  } catch {
    return getBrowserNotificationPermission();
  }
}

export function showBrowserNotification(
  title: string,
  body: string,
  options?: {
    tag?: string;
    icon?: string;
    channel?: 'streamvault_matches' | 'streamvault_alerts';
    payload?: NativeNotificationPayload;
    onClick?: () => void;
  },
): void {
  if (hasNativeStreamRelay()) {
    void showNativeNotification({
      key: options?.tag || `${title}_${body}`,
      title,
      body,
      channel: options?.channel || 'streamvault_alerts',
      payload: options?.payload,
    });
    return;
  }

  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (window.Notification.permission !== 'granted') return;

  try {
    const notif = new window.Notification(title, {
      body,
      tag: options?.tag,
      icon: options?.icon,
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus errors
      }
      options?.onClick?.();
      notif.close();
    };
  } catch {
    // Some mobile browsers require a service worker for Notification constructor
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            tag: options?.tag,
            icon: options?.icon,
          }),
        )
        .catch(() => {});
    }
  }
}

function formatNotifTime(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

interface NotificationBellProps {
  notifications: NotificationItem[];
  unreadCount: number;
  browserPermission: BrowserNotifPermission;
  favoriteTeamsCount: number;
  onRequestBrowserPermission: () => void;
  onSyncPermission?: () => void;
  onSendTestNotification?: () => void;
  onSelectNotification: (item: NotificationItem) => void;
  onMarkAllRead: () => void;
  onClearAll: () => void;
}

export function NotificationBell({
  notifications,
  unreadCount,
  browserPermission,
  favoriteTeamsCount,
  onRequestBrowserPermission,
  onSyncPermission,
  onSendTestNotification,
  onSelectNotification,
  onMarkAllRead,
  onClearAll,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      onSyncPermission?.();
    }
  }, [open, onSyncPermission]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex items-center justify-center rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] p-2 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        title="Notifications & alerts"
      >
        <Bell className="h-3.5 w-3.5 text-[var(--sv-muted)]" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 inline-flex min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 font-mono text-[9px] font-bold leading-4 text-white shadow-sm tabular-nums">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed top-16 right-3 z-50 w-[calc(100vw-24px)] max-w-sm overflow-hidden rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] shadow-2xl sm:absolute sm:top-full sm:right-0 sm:mt-2 sm:w-80">
          <div className="flex items-center justify-between border-b border-[var(--sv-border)] px-4 py-3">
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold text-[var(--sv-text)]">
                Notifications
              </h3>
              <p className="text-[11px] text-[var(--sv-muted)]">
                {favoriteTeamsCount > 0
                  ? `Watching ${favoriteTeamsCount} favorite ${favoriteTeamsCount === 1 ? 'team' : 'teams'} & messages`
                  : 'Messages & favorite team alerts'}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="rounded-lg p-1.5 text-[var(--sv-muted)] transition hover:bg-[var(--sv-bg)] hover:text-[var(--sv-text)]"
                  title="Mark all as read"
                  aria-label="Mark all notifications as read"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                </button>
              )}
              {notifications.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAll}
                  className="rounded-lg p-1.5 text-[var(--sv-muted)] transition hover:bg-[var(--sv-bg)] hover:text-rose-400"
                  title="Clear all notifications"
                  aria-label="Clear all notifications"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {browserPermission !== 'granted' && browserPermission !== 'unsupported' ? (
            <div className="flex items-center justify-between gap-2 border-b border-[var(--sv-border)] bg-[var(--sv-bg)]/60 px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2 text-[11px] text-[var(--sv-muted)]">
                {browserPermission === 'denied' ? (
                  <BellOff className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : (
                  <Bell className="h-3.5 w-3.5 shrink-0 text-[var(--sv-accent)]" />
                )}
                <span className="truncate">
                  {browserPermission === 'denied'
                    ? 'Alerts blocked in device settings'
                    : hasNativeStreamRelay()
                      ? 'Enable phone alerts for matches & chats'
                      : 'Get device alerts when teams play'}
                </span>
              </div>
              {browserPermission === 'default' && (
                <button
                  type="button"
                  onClick={onRequestBrowserPermission}
                  className="shrink-0 rounded-lg bg-[var(--sv-accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--sv-accent-fg)] transition hover:opacity-90"
                >
                  Enable
                </button>
              )}
            </div>
          ) : (
            onSendTestNotification && (
              <div className="flex items-center justify-between gap-2 border-b border-[var(--sv-border)] bg-[var(--sv-bg)]/60 px-4 py-2">
                <span className="truncate text-[11px] text-[var(--sv-muted)]">
                  {browserPermission === 'granted'
                    ? hasNativeStreamRelay()
                      ? 'Phone alerts are enabled'
                      : 'Device alerts are enabled'
                    : 'In-app alerts are active'}
                </span>
                <button
                  type="button"
                  onClick={onSendTestNotification}
                  className="shrink-0 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                >
                  Send test
                </button>
              </div>
            )
          )}

          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell className="mx-auto h-6 w-6 text-[var(--sv-muted)]/60" />
                <p className="mt-2 text-xs font-semibold text-[var(--sv-text)]">
                  You&apos;re all caught up
                </p>
                <p className="mt-1 text-[11px] text-[var(--sv-muted)]">
                  New chat messages and favorite team kickoffs will appear here.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--sv-border)]/70">
                {notifications.map((item) => {
                  const isMessage = item.kind === 'message';
                  const isLive = item.kind === 'match-live';
                  const isSystem = item.kind === 'system';
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectNotification(item);
                          setOpen(false);
                        }}
                        className={`flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-[var(--sv-bg)]/80 ${
                          item.read ? 'opacity-75' : 'bg-[var(--sv-accent-soft)]/25'
                        }`}
                      >
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
                            isMessage
                              ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                              : isLive
                                ? 'border-red-500/50 bg-red-500/15 text-red-300'
                                : isSystem
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                  : 'border-purple-500/40 bg-purple-500/15 text-purple-300'
                          }`}
                        >
                          {item.iconUrl ? (
                            <img
                              src={item.iconUrl}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="h-5 w-5 rounded-full object-contain"
                            />
                          ) : isMessage ? (
                            <MessageSquare className="h-3.5 w-3.5" />
                          ) : isLive ? (
                            <Radio className="h-3.5 w-3.5" />
                          ) : isSystem ? (
                            <Bell className="h-3.5 w-3.5" />
                          ) : (
                            <Trophy className="h-3.5 w-3.5" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-semibold text-[var(--sv-text)]">
                              {item.title}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-[var(--sv-muted)]">
                              {formatNotifTime(item.createdAtMs)}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-[var(--sv-muted)]">
                            {item.body}
                          </p>
                        </div>

                        {!item.read && (
                          <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[var(--sv-accent)]" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface NotificationToastsProps {
  toasts: NotificationItem[];
  onOpen: (item: NotificationItem) => void;
  onDismiss: (id: string) => void;
}

export function NotificationToasts({ toasts, onOpen, onDismiss }: NotificationToastsProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-3 bottom-4 z-50 flex w-[calc(100vw-24px)] max-w-sm flex-col gap-2 sm:right-5 sm:bottom-5"
      aria-live="polite"
    >
      {toasts.slice(0, 3).map((item) => {
        const isMessage = item.kind === 'message';
        const isLive = item.kind === 'match-live';
        const isSystem = item.kind === 'system';
        return (
          <div
            key={item.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-2xl border p-3.5 shadow-2xl backdrop-blur-md transition ${
              isLive
                ? 'border-red-500/50 bg-[#1B0E24]/95'
                : isMessage
                  ? 'border-sky-500/40 bg-[#0D1626]/95'
                  : isSystem
                    ? 'border-emerald-500/40 bg-[#0B1C19]/95'
                    : 'border-purple-500/45 bg-[#160F29]/95'
            }`}
          >
            <button
              type="button"
              onClick={() => onOpen(item)}
              className="flex min-w-0 flex-1 items-start gap-3 text-left"
            >
              <span
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                  isMessage
                    ? 'bg-sky-500/20 text-sky-300'
                    : isLive
                      ? 'bg-red-500/20 text-red-300'
                      : isSystem
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-purple-500/20 text-purple-300'
                }`}
              >
                {item.iconUrl ? (
                  <img
                    src={item.iconUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-5 w-5 rounded-full object-contain"
                  />
                ) : isMessage ? (
                  <MessageSquare className="h-4 w-4" />
                ) : isLive ? (
                  <Radio className="h-4 w-4" />
                ) : isSystem ? (
                  <Bell className="h-4 w-4" />
                ) : (
                  <Trophy className="h-4 w-4" />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-white">{item.title}</p>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-zinc-300">
                  {item.body}
                </p>
                <span className="mt-1 inline-block text-[10px] font-semibold text-[var(--sv-accent)]">
                  {isMessage
                    ? 'Tap to reply →'
                    : isSystem
                      ? 'Tap to dismiss'
                      : 'Tap to open match →'}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onDismiss(item.id)}
              className="shrink-0 rounded-lg p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
