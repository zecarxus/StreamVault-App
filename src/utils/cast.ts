import QRCode from 'qrcode';

declare global {
  interface Window {
    __onGCastApiAvailable?: (isAvailable: boolean) => void;
    cast?: {
      framework?: {
        CastContext: {
          getInstance: () => {
            setOptions: (options: { receiverApplicationId: string; autoJoinPolicy: string }) => void;
            requestSession: () => Promise<void>;
            getCurrentSession: () => {
              loadMedia: (request: unknown) => Promise<void>;
              getCastDevice: () => { friendlyName?: string };
            } | null;
          };
        };
      };
    };
    chrome?: {
      cast?: {
        AutoJoinPolicy?: { ORIGIN_SCOPED: string };
        media?: {
          DEFAULT_MEDIA_RECEIVER_APP_ID: string;
          MediaInfo: new (contentId: string, contentType: string) => {
            metadata?: unknown;
            streamType?: string;
            hlsSegmentFormat?: string;
            hlsVideoSegmentFormat?: string;
          };
          GenericMediaMetadata: new () => {
            title?: string;
            images?: Array<{ url: string }>;
          };
          LoadRequest: new (mediaInfo: unknown) => unknown;
          StreamType?: { BUFFERED: string };
          HlsSegmentFormat?: { TS: string };
          HlsVideoSegmentFormat?: { MPEG2_TS: string };
        };
      };
    };
  }
}

export interface CastAttemptResult {
  ok: boolean;
  message: string;
  deviceName?: string;
  cancelled?: boolean;
}

let castInitPromise: Promise<boolean> | null = null;

export function ensureGoogleCastReady(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.cast?.framework && window.chrome?.cast?.media) {
    try {
      const ctx = window.cast.framework.CastContext.getInstance();
      ctx.setOptions({
        receiverApplicationId: window.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID || 'CC1AD845',
        autoJoinPolicy: window.chrome.cast.AutoJoinPolicy?.ORIGIN_SCOPED || 'origin_scoped',
      });
      return Promise.resolve(true);
    } catch {
      return Promise.resolve(false);
    }
  }

  if (castInitPromise) return castInitPromise;

  castInitPromise = new Promise<boolean>((resolve) => {
    const timer = window.setTimeout(() => resolve(false), 2500);
    const prevCallback = window.__onGCastApiAvailable;
    window.__onGCastApiAvailable = (isAvailable: boolean) => {
      window.clearTimeout(timer);
      if (prevCallback) prevCallback(isAvailable);
      if (!isAvailable || !window.cast?.framework || !window.chrome?.cast?.media) {
        resolve(false);
        return;
      }
      try {
        const ctx = window.cast.framework.CastContext.getInstance();
        ctx.setOptions({
          receiverApplicationId: window.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID || 'CC1AD845',
          autoJoinPolicy: window.chrome.cast.AutoJoinPolicy?.ORIGIN_SCOPED || 'origin_scoped',
        });
        resolve(true);
      } catch {
        resolve(false);
      }
    };
  });

  return castInitPromise;
}

export async function castToChromecast(params: {
  streamUrl: string;
  title: string;
  mimeType?: string;
  posterUrl?: string;
}): Promise<CastAttemptResult> {
  const ready = await ensureGoogleCastReady();
  const castFramework = window.cast?.framework;
  const chromeCast = window.chrome?.cast;

  if (!ready || !castFramework || !chromeCast?.media) {
    return {
      ok: false,
      message:
        'Chromecast sender is unavailable in this browser or embedded frame. Use the QR Code / Smart TV Receiver link below, or Chrome’s Cast menu.',
    };
  }

  try {
    const ctx = castFramework.CastContext.getInstance();
    let session = ctx.getCurrentSession();
    if (!session) {
      await ctx.requestSession();
      session = ctx.getCurrentSession();
    }
    if (!session) {
      return { ok: false, message: 'No Chromecast device was selected.' };
    }

    const lowerUrl = params.streamUrl.toLowerCase();
    const isHlsStream =
      (params.mimeType || '').toLowerCase().includes('mpegurl') ||
      lowerUrl.includes('.m3u8') ||
      lowerUrl.includes('hls=1');

    const guessedMime =
      params.mimeType ||
      (isHlsStream
        ? 'application/x-mpegurl'
        : lowerUrl.includes('.webm')
          ? 'video/webm'
          : 'video/mp4');

    const mediaInfo = new chromeCast.media.MediaInfo(params.streamUrl, guessedMime);
    const metadata = new chromeCast.media.GenericMediaMetadata();
    metadata.title = params.title;
    if (params.posterUrl) {
      metadata.images = [{ url: params.posterUrl }];
    }
    mediaInfo.metadata = metadata;
    if (chromeCast.media.StreamType?.BUFFERED) {
      mediaInfo.streamType = chromeCast.media.StreamType.BUFFERED;
    }
    if (isHlsStream) {
      mediaInfo.hlsSegmentFormat = chromeCast.media.HlsSegmentFormat?.TS || 'ts';
      mediaInfo.hlsVideoSegmentFormat = chromeCast.media.HlsVideoSegmentFormat?.MPEG2_TS || 'mpeg2_ts';
    }

    const request = new chromeCast.media.LoadRequest(mediaInfo);
    await session.loadMedia(request);
    const deviceName = session.getCastDevice?.()?.friendlyName;
    return {
      ok: true,
      deviceName,
      message: deviceName
        ? `Playing ad-free stream on ${deviceName}.`
        : 'Stream sent to Chromecast receiver.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      message:
        msg === 'cancel'
          ? 'Cast device selection cancelled.'
          : `Could not connect to Chromecast (${msg}). Try Wireless Remote Playback or the TV Receiver QR link.`,
    };
  }
}

export async function triggerBrowserRemotePlayback(
  videoEl: HTMLVideoElement | null,
): Promise<CastAttemptResult> {
  if (!videoEl) {
    return { ok: false, message: 'Load a video stream first before casting.' };
  }

  const webkitEl = videoEl as HTMLVideoElement & {
    webkitShowPlaybackTargetPicker?: () => void;
  };
  if (typeof webkitEl.webkitShowPlaybackTargetPicker === 'function') {
    try {
      webkitEl.webkitShowPlaybackTargetPicker();
      return { ok: true, message: 'Opened AirPlay device picker.' };
    } catch {
      return { ok: false, message: 'AirPlay picker could not be opened on this device.' };
    }
  }

  const remote = (
    videoEl as HTMLVideoElement & {
      remote?: { prompt: () => Promise<void> };
    }
  ).remote;

  if (remote && typeof remote.prompt === 'function') {
    try {
      await remote.prompt();
      return { ok: true, message: 'Sent playback prompt to selected wireless display.' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const lowerMsg = msg.toLowerCase();
      if (lowerMsg.includes('dismissed') || lowerMsg.includes('cancel') || lowerMsg.includes('abort')) {
        return {
          ok: false,
          cancelled: true,
          message:
            'Cast picker closed. If no TV showed up, turn on screen mirroring (Smart View / AirPlay) or open the QR TV Receiver link on your TV.',
        };
      }
      if (lowerMsg.includes('notfound') || lowerMsg.includes('notavailable')) {
        return {
          ok: false,
          message:
            'No wireless TVs were auto-discovered by this browser. Scan the QR code below on your TV or phone to play instantly.',
        };
      }
      return {
        ok: false,
        message: `Wireless playback could not start (${msg}). Use the QR TV Receiver link below instead.`,
      };
    }
  }

  return {
    ok: false,
    message:
      'This browser does not expose native Remote Playback here. Open the QR Code / Clean TV link on any Smart TV or device browser.',
  };
}

export function extractProxyRefParam(proxyUrl: string): string | undefined {
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const ref = new URL(proxyUrl, base).searchParams.get('ref');
    return ref?.trim() || undefined;
  } catch {
    return undefined;
  }
}

export function buildWatchReceiverUrl(params: {
  streamUrl: string;
  title: string;
  useRelay: boolean;
  format?: string;
  ref?: string;
}): string {
  const url = new URL(window.location.origin);
  url.searchParams.set('watch', params.streamUrl);
  url.searchParams.set('title', params.title);
  url.searchParams.set('relay', params.useRelay ? '1' : '0');
  if (params.format) {
    url.searchParams.set('fmt', params.format);
  }
  if (params.ref) {
    url.searchParams.set('ref', params.ref);
  }
  return url.toString();
}

export async function generateQrCodeDataUrl(targetUrl: string): Promise<string> {
  return QRCode.toDataURL(targetUrl, {
    width: 240,
    margin: 2,
    color: {
      dark: '#0B0E14',
      light: '#F8FAFC',
    },
  });
}
