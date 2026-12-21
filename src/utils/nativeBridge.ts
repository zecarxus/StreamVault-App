import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type NativeNotifPermission = 'default' | 'granted' | 'denied' | 'unsupported';

export interface NativeRelayStatus {
  running: boolean;
  port: number;
  baseUrl: string;
}

export interface NativeAppInfo {
  versionName: string;
  versionCode: number;
  packageName: string;
}

export interface NativeNotificationPayload {
  kind?: 'message' | 'match-live' | 'match-soon';
  friendshipId?: string;
  matchId?: string;
  homeTeam?: string;
  awayTeam?: string;
  competition?: string;
  startTime?: string;
}

interface StreamVaultNativePluginInterface {
  getRelayStatus(): Promise<NativeRelayStatus>;
  startRelay(): Promise<NativeRelayStatus>;
  buildRelayUrl(options: {
    url: string;
    ref?: string;
    isHls?: boolean;
    isSegment?: boolean;
  }): Promise<{ relayUrl: string; port: number }>;
  getNotificationPermission(): Promise<{ permission: 'granted' | 'denied' | 'default' }>;
  requestNotificationPermission(): Promise<{ permission: 'granted' | 'denied' | 'default' }>;
  showNotification(options: {
    id?: number;
    title: string;
    body: string;
    channel?: 'streamvault_matches' | 'streamvault_alerts';
    payload?: NativeNotificationPayload;
  }): Promise<{ shown: boolean; id: number }>;
  scheduleNotification(options: {
    id?: number;
    title: string;
    body: string;
    triggerAtMs: number;
    channel?: 'streamvault_matches' | 'streamvault_alerts';
    payload?: NativeNotificationPayload;
  }): Promise<{ scheduled: boolean; id: number }>;
  cancelNotification(options: { id: number }): Promise<{ cancelled: boolean }>;
  getAppInfo(): Promise<NativeAppInfo>;
  openExternalUrl(options: { url: string }): Promise<{ opened: boolean }>;
  setImmersiveFullscreen(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  addListener(
    eventName: 'notificationTap',
    listenerFunc: (event: { payload?: NativeNotificationPayload; rawPayload?: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const StreamVaultNative = registerPlugin<StreamVaultNativePluginInterface>('StreamVaultNative');

let cachedRelayBaseUrl = '';
let startRelayPromise: Promise<NativeRelayStatus | null> | null = null;

export function isNativeAndroidApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function hasNativeStreamRelay(): boolean {
  try {
    return isNativeAndroidApp() && Capacitor.isPluginAvailable('StreamVaultNative');
  } catch {
    return false;
  }
}

/**
 * Deterministic positive 31-bit integer notification ID derived from a string key
 * so repeat alerts for the same match/message update cleanly instead of spamming.
 */
export function hashNotificationId(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash & 0x7fffffff) || 1;
}

export async function ensureNativeRelayStarted(): Promise<NativeRelayStatus | null> {
  if (!hasNativeStreamRelay()) return null;
  if (cachedRelayBaseUrl) {
    try {
      const status = await StreamVaultNative.getRelayStatus();
      if (status.running && status.baseUrl) {
        cachedRelayBaseUrl = status.baseUrl;
        return status;
      }
    } catch {
      cachedRelayBaseUrl = '';
    }
  }
  if (!startRelayPromise) {
    startRelayPromise = StreamVaultNative.startRelay()
      .then((status) => {
        if (status.running && status.baseUrl) {
          cachedRelayBaseUrl = status.baseUrl;
          return status;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        startRelayPromise = null;
      });
  }
  return startRelayPromise;
}

export async function buildNativeRelayUrl(options: {
  url: string;
  ref?: string;
  isHls?: boolean;
  isSegment?: boolean;
}): Promise<string | null> {
  if (!hasNativeStreamRelay()) return null;
  try {
    const res = await StreamVaultNative.buildRelayUrl(options);
    if (res?.relayUrl) {
      return res.relayUrl;
    }
  } catch {
    // Attempt one relay restart if the loopback socket closed while backgrounded
    cachedRelayBaseUrl = '';
    const restarted = await ensureNativeRelayStarted();
    if (!restarted?.baseUrl) return null;
    try {
      const retry = await StreamVaultNative.buildRelayUrl(options);
      return retry?.relayUrl || null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function getNativeNotificationPermission(): Promise<NativeNotifPermission> {
  if (!hasNativeStreamRelay()) return 'unsupported';
  try {
    const res = await StreamVaultNative.getNotificationPermission();
    return res.permission || 'default';
  } catch {
    return 'unsupported';
  }
}

export async function requestNativeNotificationPermission(): Promise<NativeNotifPermission> {
  if (!hasNativeStreamRelay()) return 'unsupported';
  try {
    const res = await StreamVaultNative.requestNotificationPermission();
    return res.permission || 'default';
  } catch {
    return 'denied';
  }
}

export async function showNativeNotification(options: {
  key: string;
  title: string;
  body: string;
  channel?: 'streamvault_matches' | 'streamvault_alerts';
  payload?: NativeNotificationPayload;
}): Promise<boolean> {
  if (!hasNativeStreamRelay()) return false;
  try {
    const res = await StreamVaultNative.showNotification({
      id: hashNotificationId(options.key),
      title: options.title,
      body: options.body,
      channel: options.channel || 'streamvault_alerts',
      payload: options.payload,
    });
    return Boolean(res?.shown);
  } catch {
    return false;
  }
}

export async function scheduleNativeNotification(options: {
  key: string;
  title: string;
  body: string;
  triggerAtMs: number;
  channel?: 'streamvault_matches' | 'streamvault_alerts';
  payload?: NativeNotificationPayload;
}): Promise<boolean> {
  if (!hasNativeStreamRelay()) return false;
  try {
    const res = await StreamVaultNative.scheduleNotification({
      id: hashNotificationId(options.key),
      title: options.title,
      body: options.body,
      triggerAtMs: options.triggerAtMs,
      channel: options.channel || 'streamvault_matches',
      payload: options.payload,
    });
    return Boolean(res?.scheduled);
  } catch {
    return false;
  }
}

export async function cancelNativeNotification(key: string): Promise<void> {
  if (!hasNativeStreamRelay()) return;
  try {
    await StreamVaultNative.cancelNotification({ id: hashNotificationId(key) });
  } catch {
    // Ignore cancel errors
  }
}

export async function addNativeNotificationTapListener(
  callback: (payload: NativeNotificationPayload) => void,
): Promise<(() => void) | null> {
  if (!hasNativeStreamRelay()) return null;
  try {
    const handle = await StreamVaultNative.addListener('notificationTap', (event) => {
      if (event?.payload) {
        callback(event.payload);
      }
    });
    return () => {
      void handle.remove();
    };
  } catch {
    return null;
  }
}

export async function getNativeAppInfo(): Promise<NativeAppInfo | null> {
  if (!hasNativeStreamRelay()) return null;
  try {
    return await StreamVaultNative.getAppInfo();
  } catch {
    return null;
  }
}

export async function openExternalUrlNative(url: string): Promise<boolean> {
  if (!hasNativeStreamRelay()) return false;
  try {
    const res = await StreamVaultNative.openExternalUrl({ url });
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function setNativeImmersiveFullscreen(enabled: boolean): Promise<boolean> {
  if (!hasNativeStreamRelay()) return false;
  try {
    const res = await StreamVaultNative.setImmersiveFullscreen({ enabled });
    return Boolean(res?.enabled === enabled);
  } catch {
    return false;
  }
}
