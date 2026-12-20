import { Check, Copy, ExternalLink, QrCode, Smartphone, Tv, Wifi, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ExtractedVideo } from '../types';
import {
  buildWatchReceiverUrl,
  castToChromecast,
  ensureGoogleCastReady,
  extractProxyRefParam,
  generateQrCodeDataUrl,
  triggerBrowserRemotePlayback,
} from '../utils/cast';

interface CastModalProps {
  isOpen: boolean;
  onClose: () => void;
  video: ExtractedVideo;
  useRelay: boolean;
  videoElement: HTMLVideoElement | null;
  onOpenWatchMode: (
    streamUrl: string,
    title: string,
    format?: ExtractedVideo['format'],
    ref?: string,
  ) => void;
}

export function CastModal({
  isOpen,
  onClose,
  video,
  useRelay,
  videoElement,
  onOpenWatchMode,
}: CastModalProps) {
  const [castAvailable, setCastAvailable] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [busyAction, setBusyAction] = useState<'chromecast' | 'remote' | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<'receiver' | 'direct' | null>(null);

  const streamRef = useMemo(() => extractProxyRefParam(video.proxyUrl), [video.proxyUrl]);

  const receiverUrl = useMemo(
    () =>
      buildWatchReceiverUrl({
        streamUrl: video.url,
        title: video.title,
        useRelay,
        format: video.format,
        ref: streamRef,
      }),
    [video.url, video.title, useRelay, video.format, streamRef],
  );

  // Absolute proxy URL for Chromecast devices (Chromecast fetches URL directly)
  const absoluteRelayUrl = useMemo(() => {
    if (typeof window === 'undefined') return video.url;
    return `${window.location.origin}${video.proxyUrl}`;
  }, [video.proxyUrl, video.url]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setStatusMessage(null);
    setStatusError(false);

    ensureGoogleCastReady().then((ok) => {
      if (active) setCastAvailable(ok);
    });

    generateQrCodeDataUrl(receiverUrl)
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, receiverUrl, onClose]);

  if (!isOpen) return null;

  const handleCopy = async (text: string, which: 'receiver' | 'direct') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(which);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setStatusMessage('Clipboard access was denied by the browser.');
      setStatusError(true);
    }
  };

  const handleChromecast = async () => {
    setBusyAction('chromecast');
    setStatusMessage(null);
    setStatusError(false);
    // Chromecast receivers cannot reach localhost or auth-gated dev preview origins directly
    const host = window.location.hostname;
    const isPrivateOrigin =
      host === 'localhost' || host === '127.0.0.1' || host.startsWith('ais-dev-');
    const targetUrl = isPrivateOrigin ? video.url : useRelay ? absoluteRelayUrl : video.url;

    const resolvedMime =
      video.mimeType ||
      (video.format === 'hls'
        ? 'application/x-mpegurl'
        : video.format === 'webm'
          ? 'video/webm'
          : 'video/mp4');

    const result = await castToChromecast({
      streamUrl: targetUrl,
      title: video.title,
      mimeType: resolvedMime,
      posterUrl: video.posterUrl,
    });
    setBusyAction(null);
    if (!result.ok && isPrivateOrigin && useRelay) {
      setStatusMessage(
        `${result.message} Note: Chromecast hardware on Wi-Fi cannot reach localhost or auth-gated preview URLs directly—deploy from GitHub or use your Shared App URL / AirPlay / QR TV Receiver.`,
      );
      setStatusError(true);
      return;
    }
    setStatusMessage(result.message);
    setStatusError(!result.ok);
  };

  const handleRemotePlayback = async () => {
    setBusyAction('remote');
    setStatusMessage(null);
    setStatusError(false);
    const result = await triggerBrowserRemotePlayback(videoElement);
    setBusyAction(null);
    setStatusMessage(result.message);
    setStatusError(!result.ok);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cast-modal-title"
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-6 text-[var(--sv-text)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--sv-border)] pb-4">
          <div className="min-w-0">
            <h2 id="cast-modal-title" className="font-display text-xl font-semibold text-[var(--sv-text)]">
              Cast to TV or Another Device
            </h2>
            <p className="mt-1 truncate text-sm text-[var(--sv-muted)]">
              {video.title} · {video.format.toUpperCase()} · {video.host}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-2 text-[var(--sv-muted)] transition hover:text-[var(--sv-text)]"
            aria-label="Close cast dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {statusMessage && (
          <div
            className={`mt-4 rounded-lg border px-4 py-3 text-sm ${
              statusError
                ? 'border-red-500/40 bg-red-500/10 text-red-500'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
            }`}
          >
            {statusMessage}
          </div>
        )}

        <div className="mt-5 grid gap-5 md:grid-cols-5">
          {/* Left column: Wireless Cast Actions */}
          <div className="space-y-3 md:col-span-3">
            <button
              type="button"
              onClick={handleChromecast}
              disabled={busyAction !== null}
              className="flex w-full items-center justify-between gap-3 rounded-lg border border-[var(--sv-accent)] bg-[var(--sv-accent-soft)] px-4 py-3.5 text-left transition hover:border-[var(--sv-accent-hover)] disabled:opacity-50"
            >
              <div className="flex items-center gap-3">
                <Tv className="h-5 w-5 shrink-0 text-[var(--sv-accent)]" />
                <div>
                  <div className="text-sm font-semibold text-[var(--sv-text)]">
                    {busyAction === 'chromecast' ? 'Connecting to Chromecast…' : 'Google Cast / Chromecast'}
                  </div>
                  <div className="text-xs text-[var(--sv-muted)]">
                    {castAvailable
                      ? 'Cast SDK ready · Launches Chrome device picker'
                      : 'Triggers Google Cast when supported by your browser'}
                  </div>
                </div>
              </div>
              <span className="font-mono text-xs text-[var(--sv-accent)]">Launch</span>
            </button>

            <button
              type="button"
              onClick={handleRemotePlayback}
              disabled={busyAction !== null}
              className="flex w-full items-center justify-between gap-3 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-4 py-3.5 text-left transition hover:border-[var(--sv-accent)] disabled:opacity-50"
            >
              <div className="flex items-center gap-3">
                <Wifi className="h-5 w-5 shrink-0 text-[var(--sv-accent)]" />
                <div>
                  <div className="text-sm font-semibold text-[var(--sv-text)]">
                    {busyAction === 'remote'
                      ? 'Searching Nearby TVs…'
                      : 'Wireless TV / AirPlay Picker'}
                  </div>
                  <div className="text-xs text-[var(--sv-muted)]">
                    Uses native AirPlay or browser Remote Playback API
                  </div>
                </div>
              </div>
              <span className="font-mono text-xs text-[var(--sv-muted)]">Scan</span>
            </button>

            <div className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--sv-text)]">
                <Smartphone className="h-4 w-4 text-[var(--sv-muted)]" />
                <span>Direct Ad-Free Links for Smart TVs &amp; Players (VLC / Kodi / Web Browser)</span>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(receiverUrl, 'receiver')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-3 py-2 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                >
                  {copiedKey === 'receiver' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[var(--sv-muted)]" />
                  )}
                  <span>{copiedKey === 'receiver' ? 'Copied TV Link' : 'Copy TV Receiver Link'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopy(video.url, 'direct')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-3 py-2 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                >
                  {copiedKey === 'direct' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[var(--sv-muted)]" />
                  )}
                  <span>{copiedKey === 'direct' ? 'Copied Stream URL' : 'Copy Raw Stream URL'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenWatchMode(video.url, video.title, video.format, streamRef);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-3 py-2 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-[var(--sv-muted)]" />
                  <span>Preview TV Mode</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right column: QR Code Handoff */}
          <div className="flex flex-col items-center justify-center rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-4 text-center md:col-span-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--sv-text)]">
              <QrCode className="h-3.5 w-3.5 text-[var(--sv-accent)]" />
              <span>Scan on Phone or TV</span>
            </div>

            <div className="mt-3 flex h-44 w-44 items-center justify-center rounded-lg bg-slate-50 p-2">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="QR code to open ad-free stream on another device"
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="text-xs text-slate-500">Generating QR…</span>
              )}
            </div>

            <p className="mt-3 text-xs leading-relaxed text-[var(--sv-muted)]">
              Opens a clean full-screen video receiver with zero ads or popups.
            </p>
            {typeof window !== 'undefined' &&
              (window.location.hostname === 'localhost' ||
                window.location.hostname === '127.0.0.1' ||
                window.location.hostname.startsWith('ais-dev-')) && (
                <p className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] leading-snug text-amber-400">
                  Tip: Smart TVs cannot log into private preview URLs. Open your public Shared App
                  URL or Render URL so your TV loads without signing in.
                </p>
              )}
          </div>
        </div>
      </div>
    </div>
  );
}
