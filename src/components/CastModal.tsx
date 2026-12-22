import {
  Cast,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Pause,
  Play,
  QrCode,
  Radio,
  RefreshCw,
  Share2,
  Smartphone,
  Square,
  Tv,
  Wifi,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ExtractedVideo } from '../types';
import {
  buildWatchReceiverUrl,
  castToChromecast,
  ensureGoogleCastReady,
  extractProxyRefParam,
  generateQrCodeDataUrl,
  triggerBrowserRemotePlayback,
} from '../utils/cast';
import {
  castToNativeTvDevice,
  controlNativeTvDevice,
  type DiscoveredTvDevice,
  discoverNativeTvDevices,
  getNativeLanTvShareStatus,
  hasNativeStreamRelay,
  type LanTvShareStatus,
  openNativeScreenCastSettings,
  openNativeStreamInExternalApp,
  startNativeLanTvShare,
  stopNativeLanTvShare,
} from '../utils/nativeBridge';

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
  const nativeAndroid = useMemo(() => hasNativeStreamRelay(), []);
  const [castAvailable, setCastAvailable] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<'success' | 'error' | 'info'>('success');
  const [busyAction, setBusyAction] = useState<
    'chromecast' | 'remote' | 'lan' | 'mirror' | 'external' | 'tv-cast' | 'tv-cmd' | null
  >(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<'receiver' | 'direct' | 'lan' | null>(null);
  const [lanShare, setLanShare] = useState<LanTvShareStatus | null>(null);
  const [tvDevices, setTvDevices] = useState<DiscoveredTvDevice[]>([]);
  const [tvScanning, setTvScanning] = useState(false);
  const [tvScannedOnce, setTvScannedOnce] = useState(false);
  const [activeTvDevice, setActiveTvDevice] = useState<DiscoveredTvDevice | null>(null);

  const streamRef = useMemo(() => extractProxyRefParam(video.proxyUrl), [video.proxyUrl]);
  const isHlsVideo =
    video.format === 'hls' ||
    video.url.toLowerCase().includes('.m3u8') ||
    (video.mimeType || '').toLowerCase().includes('mpegurl');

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

  // When Wi-Fi TV Share is active on Android, QR code points straight to the phone over Wi-Fi (0 site bandwidth)
  const activeQrTarget = lanShare?.active && lanShare.watchUrl ? lanShare.watchUrl : receiverUrl;

  // Absolute proxy URL for Chromecast devices (Chromecast fetches URL directly)
  const absoluteRelayUrl = useMemo(() => {
    if (typeof window === 'undefined') return video.url;
    return `${window.location.origin}${video.proxyUrl}`;
  }, [video.proxyUrl, video.url]);

  const runTvScan = useCallback(async () => {
    if (!nativeAndroid) return;
    setTvScanning(true);
    const res = await discoverNativeTvDevices(3200);
    setTvScanning(false);
    setTvScannedOnce(true);
    if (res.ok) {
      setTvDevices(res.devices);
    } else {
      setStatusMessage(res.error);
      setStatusTone('error');
    }
  }, [nativeAndroid]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setStatusMessage(null);
    setStatusTone('success');

    ensureGoogleCastReady().then((ok) => {
      if (active) setCastAvailable(ok);
    });

    if (nativeAndroid) {
      void getNativeLanTvShareStatus().then((status) => {
        if (active) {
          setLanShare(
            status?.active && status.watchUrl && status.title === video.title ? status : null,
          );
        }
      });
      void runTvScan();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, nativeAndroid, video.title, onClose, runTvScan]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    generateQrCodeDataUrl(activeQrTarget)
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [isOpen, activeQrTarget]);

  if (!isOpen) return null;

  const handleCopy = async (text: string, which: 'receiver' | 'direct' | 'lan') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(which);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setStatusMessage('Clipboard access was denied by the browser.');
      setStatusTone('error');
    }
  };

  const handleToggleLanShare = async () => {
    setBusyAction('lan');
    setStatusMessage(null);
    setStatusTone('success');
    if (lanShare?.active) {
      await stopNativeLanTvShare();
      setLanShare(null);
      setBusyAction(null);
      setStatusMessage('Wi-Fi TV Share stopped.');
      setStatusTone('info');
      return;
    }

    const res = await startNativeLanTvShare({
      url: video.url,
      ref: streamRef,
      title: video.title,
      isHls: isHlsVideo,
    });
    setBusyAction(null);
    if (res.ok) {
      setLanShare(res.status);
      setStatusMessage(
        'Wi-Fi TV Share is live on your local Wi-Fi. Zero website bandwidth is used while your TV streams straight from your phone.',
      );
      setStatusTone('success');
    } else {
      setStatusMessage(res.error);
      setStatusTone('error');
    }
  };

  const handleOpenMirrorSettings = async () => {
    setBusyAction('mirror');
    setStatusMessage(null);
    setStatusTone('info');
    const opened = await openNativeScreenCastSettings();
    setBusyAction(null);
    if (!opened) {
      setStatusMessage(
        'Could not open mirroring settings automatically. Pull down your phone Quick Settings and tap Cast / Smart View.',
      );
      setStatusTone('error');
    }
  };

  const handleOpenInCastApp = async (mode: 'view' | 'share') => {
    setBusyAction('external');
    setStatusMessage(null);
    setStatusTone('info');
    let targetStream = lanShare?.active && lanShare.streamUrl ? lanShare.streamUrl : '';
    if (!targetStream) {
      const started = await startNativeLanTvShare({
        url: video.url,
        ref: streamRef,
        title: video.title,
        isHls: isHlsVideo,
      });
      if (!started.ok) {
        setBusyAction(null);
        setStatusMessage(started.error);
        setStatusTone('error');
        return;
      }
      setLanShare(started.status);
      targetStream = mode === 'share' ? started.status.watchUrl : started.status.streamUrl;
    } else if (mode === 'share' && lanShare) {
      targetStream = lanShare.watchUrl;
    }

    const res = await openNativeStreamInExternalApp({
      url: targetStream,
      title: video.title,
      mode,
      mimeType: isHlsVideo ? 'application/x-mpegurl' : 'video/*',
    });
    setBusyAction(null);
    if (!res.ok) {
      setStatusMessage(res.error || 'No compatible TV Cast or video player app found.');
      setStatusTone('error');
    }
  };

  const handleCastToDiscoveredTv = async (device: DiscoveredTvDevice) => {
    if (!device.canDirectCast || !device.controlUrl) {
      // DIAL/Chromecast device without DLNA AVTransport — start Wi-Fi TV Share so user can send or open
      setStatusMessage(
        `${device.name} does not expose DLNA direct push. Use Wi-Fi TV Share (QR/link) or Open in Cast / VLC App below.`,
      );
      setStatusTone('info');
      return;
    }

    setBusyAction('tv-cast');
    setStatusMessage(`Connecting to ${device.name}…`);
    setStatusTone('info');

    let streamUrl =
      lanShare?.active && lanShare.streamUrl && lanShare.title === video.title
        ? lanShare.streamUrl
        : '';
    if (!streamUrl) {
      const started = await startNativeLanTvShare({
        url: video.url,
        ref: streamRef,
        title: video.title,
        isHls: isHlsVideo,
      });
      if (!started.ok) {
        setBusyAction(null);
        setStatusMessage(started.error);
        setStatusTone('error');
        return;
      }
      setLanShare(started.status);
      streamUrl = started.status.streamUrl;
    }

    const castRes = await castToNativeTvDevice({
      controlUrl: device.controlUrl,
      streamUrl,
      title: video.title,
      mimeType: isHlsVideo ? 'application/x-mpegurl' : video.mimeType || 'video/mp4',
    });
    setBusyAction(null);
    if (castRes.ok) {
      setActiveTvDevice(device);
      setStatusMessage(`Playing on ${device.name} over Wi-Fi (0 site bandwidth used).`);
      setStatusTone('success');
    } else {
      setStatusMessage(castRes.error);
      setStatusTone('error');
    }
  };

  const handleTvTransport = async (action: 'play' | 'pause' | 'stop') => {
    if (!activeTvDevice?.controlUrl) return;
    setBusyAction('tv-cmd');
    const res = await controlNativeTvDevice(activeTvDevice.controlUrl, action);
    setBusyAction(null);
    if (!res.ok) {
      setStatusMessage(res.error || 'TV did not respond to command.');
      setStatusTone('error');
      return;
    }
    if (action === 'stop') {
      setActiveTvDevice(null);
      setStatusMessage('Stopped TV playback.');
      setStatusTone('info');
    }
  };

  const handleChromecast = async () => {
    setBusyAction('chromecast');
    setStatusMessage(null);
    setStatusTone('info');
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
      setStatusTone('error');
      return;
    }
    setStatusMessage(result.message);
    setStatusTone(result.ok ? 'success' : result.cancelled ? 'info' : 'error');
  };

  const handleRemotePlayback = async () => {
    if (nativeAndroid) {
      await handleOpenMirrorSettings();
      return;
    }
    setBusyAction('remote');
    setStatusMessage(null);
    setStatusTone('info');
    const result = await triggerBrowserRemotePlayback(videoElement);
    setBusyAction(null);
    setStatusMessage(result.message);
    setStatusTone(result.ok ? 'success' : result.cancelled ? 'info' : 'error');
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
              statusTone === 'error'
                ? 'border-red-500/40 bg-red-500/10 text-red-400'
                : statusTone === 'info'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
            }`}
          >
            {statusMessage}
          </div>
        )}

        <div className="mt-5 grid max-h-[75vh] gap-5 overflow-y-auto pr-1 md:grid-cols-5">
          {/* Left column: Wireless Cast Actions */}
          <div className="space-y-3 md:col-span-3">
            {nativeAndroid && (
              <div className="space-y-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                    <Radio className={`h-3.5 w-3.5 ${lanShare?.active ? 'animate-pulse' : ''}`} />
                    <span>Wi-Fi TV Cast · 0 Site Bandwidth</span>
                  </div>
                  <button
                    type="button"
                    disabled={tvScanning || busyAction !== null}
                    onClick={() => void runTvScan()}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-300 transition hover:border-emerald-400 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${tvScanning ? 'animate-spin' : ''}`} />
                    <span>{tvScanning ? 'Scanning…' : 'Scan Wi-Fi'}</span>
                  </button>
                </div>

                {/* Live Discovered Smart TVs */}
                <div className="space-y-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-2.5">
                  <div className="text-[11px] font-medium text-[var(--sv-muted)]">
                    Nearby Smart TVs on your Wi-Fi
                  </div>
                  {tvScanning && tvDevices.length === 0 ? (
                    <div className="flex items-center gap-2 py-2 text-xs text-[var(--sv-muted)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                      <span>Searching your Wi-Fi for TVs…</span>
                    </div>
                  ) : tvDevices.length > 0 ? (
                    <div className="space-y-1.5">
                      {tvDevices.map((dev) => {
                        const isActiveTv = activeTvDevice?.id === dev.id;
                        return (
                          <div
                            key={dev.id}
                            className={`rounded-lg border p-2.5 transition ${
                              isActiveTv
                                ? 'border-emerald-400/70 bg-emerald-500/15'
                                : 'border-[var(--sv-border)] bg-[var(--sv-surface)]'
                            }`}
                          >
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => void handleCastToDiscoveredTv(dev)}
                              className="flex w-full items-center justify-between gap-2 text-left disabled:opacity-60"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <Tv className="h-4 w-4 shrink-0 text-emerald-400" />
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-semibold text-[var(--sv-text)]">
                                    {dev.name}
                                  </div>
                                  <div className="truncate text-[10px] text-[var(--sv-muted)]">
                                    {dev.canDirectCast
                                      ? 'Tap to play straight on TV (no TV app)'
                                      : 'Detected on Wi-Fi · Use link / Cast app'}
                                  </div>
                                </div>
                              </div>
                              <span className="shrink-0 font-mono text-[10px] font-semibold text-emerald-400">
                                {isActiveTv ? 'Playing' : dev.canDirectCast ? 'Cast' : 'Info'}
                              </span>
                            </button>

                            {isActiveTv && (
                              <div className="mt-2 flex items-center gap-1.5 border-t border-emerald-500/25 pt-2">
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() => void handleTvTransport('play')}
                                  className="inline-flex items-center gap-1 rounded border border-[var(--sv-border)] bg-[var(--sv-bg)] px-2 py-1 text-[11px] font-medium text-[var(--sv-text)] hover:border-emerald-400"
                                >
                                  <Play className="h-3 w-3" /> Play
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() => void handleTvTransport('pause')}
                                  className="inline-flex items-center gap-1 rounded border border-[var(--sv-border)] bg-[var(--sv-bg)] px-2 py-1 text-[11px] font-medium text-[var(--sv-text)] hover:border-emerald-400"
                                >
                                  <Pause className="h-3 w-3" /> Pause
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() => void handleTvTransport('stop')}
                                  className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-300 hover:border-red-400"
                                >
                                  <Square className="h-3 w-3" /> Stop
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="py-1 text-[11px] leading-relaxed text-[var(--sv-muted)]">
                      {tvScannedOnce
                        ? 'No DLNA Smart TV replied on this Wi-Fi. Make sure TV is ON and on the same Wi-Fi, or use Wi-Fi TV Share below.'
                        : 'Tap Scan Wi-Fi to detect nearby Smart TVs.'}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleToggleLanShare}
                  disabled={busyAction !== null}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition disabled:opacity-50 ${
                    lanShare?.active
                      ? 'border-emerald-400/70 bg-emerald-500/20 text-white hover:bg-emerald-500/25'
                      : 'border-emerald-500/50 bg-emerald-500/10 text-[var(--sv-text)] hover:border-emerald-400'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Wifi className="h-4 w-4 shrink-0 text-emerald-400" />
                    <div>
                      <div className="text-xs font-semibold">
                        {busyAction === 'lan'
                          ? 'Starting Wi-Fi TV Share…'
                          : lanShare?.active
                            ? 'Stop Wi-Fi TV Share'
                            : 'Start Wi-Fi TV Share (Browser / QR)'}
                      </div>
                      <div className="text-[10px] text-[var(--sv-muted)]">
                        {lanShare?.active
                          ? 'Phone is hosting the ad-free stream over home Wi-Fi'
                          : 'Fallback for TVs without DLNA — zero site bandwidth'}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold text-emerald-400">
                    {lanShare?.active ? 'Stop' : 'Start'}
                  </span>
                </button>

                {lanShare?.active && (
                  <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-[var(--sv-bg)] p-3">
                    <div className="text-[11px] font-medium text-[var(--sv-muted)]">
                      Open this link in your Smart TV browser (same Wi-Fi):
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="min-w-0 flex-1 truncate rounded bg-[var(--sv-surface)] px-2.5 py-1.5 font-mono text-xs text-emerald-300">
                        {lanShare.watchUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopy(lanShare.watchUrl, 'lan')}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--sv-text)] hover:border-emerald-400"
                      >
                        {copiedKey === 'lan' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedKey === 'lan' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleOpenInCastApp('view')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--sv-text)] hover:border-emerald-400 disabled:opacity-50"
                      >
                        <Cast className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Open in Cast / VLC App</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleOpenInCastApp('share')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--sv-text)] hover:border-emerald-400 disabled:opacity-50"
                      >
                        <Share2 className="h-3.5 w-3.5 text-[var(--sv-muted)]" />
                        <span>Share TV Link</span>
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleOpenMirrorSettings}
                  disabled={busyAction !== null}
                  className="flex w-full items-center justify-between gap-3 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-2 text-left text-[11px] text-[var(--sv-muted)] transition hover:border-[var(--sv-accent)] hover:text-[var(--sv-text)] disabled:opacity-50"
                >
                  <span>Phone Wireless Display Settings (optional)</span>
                  <span className="font-mono text-[10px]">Open</span>
                </button>
              </div>
            )}

            {!nativeAndroid && (
              <>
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
              </>
            )}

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
              <span>{lanShare?.active ? 'Scan for Wi-Fi TV Stream' : 'Scan on Phone or TV'}</span>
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
              {lanShare?.active
                ? 'Served directly by your phone over Wi-Fi — zero website bandwidth used.'
                : 'Opens a clean full-screen video receiver with zero ads or popups.'}
            </p>
            {!lanShare?.active &&
              typeof window !== 'undefined' &&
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
