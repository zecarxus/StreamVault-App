import Hls from 'hls.js';
import {
  Check,
  Copy,
  Download,
  Languages,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  SlidersHorizontal,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { type MouseEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { ExtractedVideo } from '../types';
import { extractProxyRefParam } from '../utils/cast';
import {
  buildNativeRelayUrl,
  hasNativeStreamRelay,
  setNativeImmersiveFullscreen,
} from '../utils/nativeBridge';

interface VideoTheaterProps {
  video: ExtractedVideo;
  useRelay: boolean;
  theaterGlow?: boolean;
  defaultPlaybackRate?: number;
  allowAutoFallback?: boolean;
  onToggleRelay: (videoUrl?: string) => void;
  onRelaySessionBind?: (videoUrl: string) => void;
  onRelaySessionEnd?: (videoUrl: string) => void;
  onOpenCast: (videoEl: HTMLVideoElement | null) => void;
  onVideoElementReady?: (videoEl: HTMLVideoElement | null) => void;
}

interface HlsQualityOption {
  index: number;
  label: string;
}

interface HlsAudioOption {
  index: number;
  name: string;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function VideoTheater({
  video,
  useRelay,
  theaterGlow = true,
  defaultPlaybackRate = 1,
  allowAutoFallback = false,
  onToggleRelay,
  onRelaySessionBind,
  onRelaySessionEnd,
  onOpenCast,
  onVideoElementReady,
}: VideoTheaterProps) {
  const safeDefaultRate =
    Number.isFinite(defaultPlaybackRate) && defaultPlaybackRate > 0 ? defaultPlaybackRate : 1;
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const lastStallNudgeRef = useRef<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [rateIndex, setRateIndex] = useState(() => {
    const index = PLAYBACK_RATES.indexOf(safeDefaultRate as (typeof PLAYBACK_RATES)[number]);
    return index >= 0 ? index : 1;
  });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [autoFallbackUsed, setAutoFallbackUsed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isStageFullscreen, setIsStageFullscreen] = useState(false);
  const [isNativeVideoFullscreen, setIsNativeVideoFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [seekBurst, setSeekBurst] = useState<{
    side: 'left' | 'right';
    seconds: number;
    key: number;
  } | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);
  const seekBurstTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; zone: 'left' | 'center' | 'right' }>({
    time: 0,
    zone: 'center',
  });
  const seekBurstAccumRef = useRef<{ side: 'left' | 'right' | null; seconds: number; expiresAt: number }>({
    side: null,
    seconds: 0,
    expiresAt: 0,
  });

  const [qualityLevels, setQualityLevels] = useState<HlsQualityOption[]>([]);
  const [selectedLevel, setSelectedLevel] = useState<number>(-1);
  const [audioTracks, setAudioTracks] = useState<HlsAudioOption[]>([]);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState<number>(0);

  const nativeRelaySupported = hasNativeStreamRelay();
  const [nativeRelayUrl, setNativeRelayUrl] = useState<string | null>(null);
  const [nativeRelayFailed, setNativeRelayFailed] = useState(false);

  const isUsingNativeDirect = nativeRelaySupported && !useRelay && !autoFallbackUsed;
  const activeSourceUrl =
    useRelay || autoFallbackUsed
      ? video.proxyUrl
      : nativeRelaySupported
        ? nativeRelayUrl || ''
        : video.url;

  const clearHideTimer = useCallback(() => {
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  }, []);

  const revealFullscreenControls = useCallback(
    (autoHide = true) => {
      setControlsVisible(true);
      clearHideTimer();
      if (autoHide && isStageFullscreen && isPlaying) {
        hideControlsTimerRef.current = window.setTimeout(() => {
          setControlsVisible(false);
        }, 4000);
      }
    },
    [clearHideTimer, isStageFullscreen, isPlaying],
  );

  useEffect(() => {
    if (!isStageFullscreen || !isPlaying) {
      clearHideTimer();
      setControlsVisible(true);
      return;
    }
    hideControlsTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 4000);
    return clearHideTimer;
  }, [isStageFullscreen, isPlaying, clearHideTimer]);

  useEffect(() => {
    if (!isStageFullscreen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.dataset.svFullscreen = 'true';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      delete document.documentElement.dataset.svFullscreen;
    };
  }, [isStageFullscreen]);

  useEffect(() => {
    const el = videoRef.current;
    if (el) el.playbackRate = safeDefaultRate;
    const index = PLAYBACK_RATES.indexOf(safeDefaultRate as (typeof PLAYBACK_RATES)[number]);
    if (index >= 0) setRateIndex(index);
  }, [safeDefaultRate]);

  useEffect(() => {
    setAutoFallbackUsed(false);
    setLoadError(null);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setQualityLevels([]);
    setSelectedLevel(-1);
    setAudioTracks([]);
    setSelectedAudioTrack(0);
    setNativeRelayUrl(null);
    setNativeRelayFailed(false);
  }, [video.id, video.url, useRelay]);

  // Resolve the phone-local 127.0.0.1 OkHttp relay URL when running inside the Android APK in Direct mode.
  useEffect(() => {
    if (!nativeRelaySupported || useRelay || autoFallbackUsed) {
      setNativeRelayUrl(null);
      setNativeRelayFailed(false);
      return;
    }

    let cancelled = false;
    const isHls =
      video.format === 'hls' ||
      video.url.toLowerCase().includes('.m3u8') ||
      (video.mimeType || '').toLowerCase().includes('mpegurl');
    const refOrigin = extractProxyRefParam(video.proxyUrl);

    setIsBuffering(true);
    setNativeRelayFailed(false);

    void buildNativeRelayUrl({
      url: video.url,
      ref: refOrigin,
      isHls,
    }).then((resolvedUrl) => {
      if (cancelled) return;
      if (resolvedUrl) {
        setNativeRelayUrl(resolvedUrl);
      } else {
        setNativeRelayFailed(true);
        setIsBuffering(false);
        setLoadError(
          'On-device direct stream relay could not start. Tap Switch to Server Relay to play via fallback.',
        );
      }
    });

    return () => {
      cancelled = true;
    };
  }, [nativeRelaySupported, useRelay, autoFallbackUsed, video.url, video.proxyUrl, video.format, video.mimeType]);

  useEffect(() => {
    onRelaySessionBind?.(video.url);
    return () => {
      onRelaySessionEnd?.(video.url);
    };
  }, [video.url, onRelaySessionBind, onRelaySessionEnd]);

  useEffect(() => {
    const el = videoRef.current;
    onVideoElementReady?.(el);
    return () => onVideoElementReady?.(null);
  }, [onVideoElementReady]);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    // Wait while the local Android OkHttp relay URL resolves (never hit Render /api/proxy implicitly)
    if (!activeSourceUrl) {
      return;
    }

    if (!nativeRelayFailed) {
      setLoadError(null);
    }

    const isHls =
      video.format === 'hls' ||
      video.url.toLowerCase().includes('.m3u8') ||
      (video.mimeType || '').toLowerCase().includes('mpegurl');

    if (isHls && Hls.isSupported()) {
      // Smooth anti-buffer tuning: larger cushion, conservative ABR, automatic gap & retry recovery
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        backBufferLength: 30,
        maxBufferHole: 0.5,
        nudgeOffset: 0.2,
        nudgeMaxRetry: 5,
        startLevel: -1,
        abrBandWidthFactor: 0.85,
        abrBandWidthUpFactor: 0.7,
        manifestLoadingMaxRetry: 4,
        manifestLoadingRetryDelay: 1000,
        levelLoadingMaxRetry: 4,
        levelLoadingRetryDelay: 1000,
        fragLoadingTimeOut: 20_000,
        fragLoadingMaxRetry: 6,
        fragLoadingRetryDelay: 800,
        fragLoadingMaxRetryTimeout: 16_000,
      });
      hlsRef.current = hls;
      let recoveryAttempts = 0;

      hls.loadSource(activeSourceUrl);
      hls.attachMedia(videoEl);

      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        setLoadError(null);
        const levels = data.levels.map((lvl, index) => ({
          index,
          label: lvl.height ? `${lvl.height}p` : `${Math.round(lvl.bitrate / 1000)}k`,
        }));
        setQualityLevels(levels);
        setSelectedLevel(-1);
      });

      hls.on(Hls.Events.FRAG_BUFFERED, () => {
        setLoadError(null);
        setIsBuffering(false);
      });

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_evt, data) => {
        const tracks = data.audioTracks.map((trk, index) => ({
          index,
          name: trk.name || trk.lang || `Audio ${index + 1}`,
        }));
        setAudioTracks(tracks);
        setSelectedAudioTrack(hls.audioTrack >= 0 ? hls.audioTrack : 0);
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        // Silently nudge past brief non-fatal buffer stalls so playback keeps rolling
        if (!data.fatal) {
          if (
            data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR ||
            data.details === Hls.ErrorDetails.BUFFER_NUDGE_ON_STALL
          ) {
            setIsBuffering(true);
            const now = Date.now();
            if (now - lastStallNudgeRef.current > 4000 && !videoEl.paused) {
              lastStallNudgeRef.current = now;
              try {
                if (Number.isFinite(videoEl.currentTime)) {
                  videoEl.currentTime += 0.25;
                }
                hls.startLoad();
              } catch {
                // Ignore nudge errors
              }
            }
          }
          return;
        }

        // Only auto-fallback from Direct to Server Relay when explicitly permitted (e.g., authorized session).
        if (allowAutoFallback && !nativeRelaySupported && !useRelay && !autoFallbackUsed) {
          setAutoFallbackUsed(true);
          return;
        }

        // If device reports HEVC support but fails to decode an hvc1 level, fall back to AVC (H.264)
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && hls.levels.length > 1) {
          const current = hls.levels[hls.currentLevel];
          const isHevc = current?.videoCodec && /hvc1|hev1/i.test(current.videoCodec);
          const avcIndex = hls.levels.findIndex(
            (lvl) => !lvl.videoCodec || /avc1/i.test(lvl.videoCodec),
          );
          if (isHevc && avcIndex !== -1) {
            hls.currentLevel = avcIndex;
            hls.recoverMediaError();
            return;
          }
        }

        if (recoveryAttempts < 3) {
          recoveryAttempts += 1;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            // Step down one quality level automatically if repeated network errors hit a high bitrate
            if (recoveryAttempts >= 2 && hls.currentLevel > 0) {
              hls.currentLevel = hls.currentLevel - 1;
            }
            window.setTimeout(() => {
              if (hlsRef.current === hls) {
                hls.startLoad();
              }
            }, recoveryAttempts * 500);
            return;
          }
        }

        setIsPlaying(false);
        setIsBuffering(false);
        setLoadError(
          `Unable to decode this HLS stream (${data.details || 'stream error'}). Try switching quality/relay mode or opening via Cast.`,
        );
      });
    } else {
      videoEl.src = activeSourceUrl;
      videoEl.load();
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      try {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch {
        // Ignore teardown errors on unmounted media element
      }
    };
  }, [activeSourceUrl, video.format, video.mimeType, video.url, useRelay, autoFallbackUsed, allowAutoFallback, nativeRelaySupported, nativeRelayFailed]);

  const handleQualityChange = (nextLevel: number) => {
    setSelectedLevel(nextLevel);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = nextLevel;
    }
    revealFullscreenControls();
  };

  const handleAudioTrackChange = (nextTrack: number) => {
    setSelectedAudioTrack(nextTrack);
    if (hlsRef.current) {
      hlsRef.current.audioTrack = nextTrack;
    }
    revealFullscreenControls();
  };

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      setLoadError(null);
      el.play().catch(() => {
        setIsPlaying(false);
        if (allowAutoFallback && !nativeRelaySupported && !useRelay && !autoFallbackUsed) {
          setAutoFallbackUsed(true);
          return;
        }
        setLoadError(
          'Playback could not start automatically. Tap Play again or open via Cast.',
        );
      });
    } else {
      el.pause();
    }
    revealFullscreenControls();
  };

  const clearTapTimers = useCallback(() => {
    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
    if (seekBurstTimerRef.current !== null) {
      window.clearTimeout(seekBurstTimerRef.current);
      seekBurstTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTapTimers, [clearTapTimers]);

  const handleStageTap = () => {
    // In fullscreen (big-player style), tapping the screen toggles overlay bars without pausing playback
    if (isStageFullscreen) {
      if (controlsVisible) {
        clearHideTimer();
        setControlsVisible(false);
      } else {
        revealFullscreenControls();
      }
      return;
    }
    togglePlay();
  };

  const skipBy = (delta: number) => {
    const el = videoRef.current;
    if (!el) return;
    const maxTime =
      Number.isFinite(el.duration) && el.duration > 0
        ? el.duration
        : el.currentTime + Math.abs(delta);
    el.currentTime = Math.max(0, Math.min(maxTime, el.currentTime + delta));
    setCurrentTime(el.currentTime);
    revealFullscreenControls();
  };

  const triggerDoubleTapSeek = (side: 'left' | 'right') => {
    const delta = side === 'left' ? -10 : 10;
    skipBy(delta);

    const now = Date.now();
    const prev = seekBurstAccumRef.current;
    const nextSeconds =
      prev.side === side && prev.expiresAt > now ? prev.seconds + 10 : 10;
    seekBurstAccumRef.current = {
      side,
      seconds: nextSeconds,
      expiresAt: now + 800,
    };
    setSeekBurst({ side, seconds: nextSeconds, key: now });
    if (seekBurstTimerRef.current !== null) {
      window.clearTimeout(seekBurstTimerRef.current);
    }
    seekBurstTimerRef.current = window.setTimeout(() => {
      setSeekBurst(null);
      seekBurstAccumRef.current = { side: null, seconds: 0, expiresAt: 0 };
    }, 750);
  };

  const handleStageSurfaceClick = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const width = rect.width || 1;
    const relX = (e.clientX - rect.left) / width;
    const zone: 'left' | 'center' | 'right' =
      relX < 0.4 ? 'left' : relX > 0.6 ? 'right' : 'center';
    const now = Date.now();

    if (
      (zone === 'left' || zone === 'right') &&
      lastTapRef.current.zone === zone &&
      now - lastTapRef.current.time < 300
    ) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = { time: now, zone };
      triggerDoubleTapSeek(zone);
      return;
    }

    lastTapRef.current = { time: now, zone };

    // When fullscreen controls are hidden, reveal them immediately on any tap without pausing
    if (isStageFullscreen && !controlsVisible) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      revealFullscreenControls();
      return;
    }

    if (zone === 'center') {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      handleStageTap();
      return;
    }

    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
    }
    singleTapTimerRef.current = window.setTimeout(() => {
      singleTapTimerRef.current = null;
      handleStageTap();
    }, 240);
  };

  const handleSeek = (nextVal: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = nextVal;
    setCurrentTime(nextVal);
    revealFullscreenControls();
  };

  const toggleMute = () => {
    const el = videoRef.current;
    if (!el) return;
    const next = !el.muted;
    el.muted = next;
    setIsMuted(next);
    revealFullscreenControls();
  };

  const handleVolumeChange = (nextVol: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.volume = nextVol;
    el.muted = nextVol === 0;
    setVolume(nextVol);
    setIsMuted(nextVol === 0);
    revealFullscreenControls();
  };

  const cyclePlaybackRate = () => {
    const nextIdx = (rateIndex + 1) % PLAYBACK_RATES.length;
    setRateIndex(nextIdx);
    if (videoRef.current) {
      videoRef.current.playbackRate = PLAYBACK_RATES[nextIdx];
    }
    revealFullscreenControls();
  };

  const handlePiP = async () => {
    const el = videoRef.current;
    if (!el || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await el.requestPictureInPicture();
      }
    } catch {
      // Ignore if browser rejects PiP request
    }
  };

  const nativeImmersiveRef = useRef(false);
  const enteredWebFullscreenRef = useRef(false);

  const exitAllFullscreen = useCallback(async () => {
    nativeImmersiveRef.current = false;
    enteredWebFullscreenRef.current = false;
    setIsStageFullscreen(false);
    setIsNativeVideoFullscreen(false);
    void setNativeImmersiveFullscreen(false);

    try {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null })
          .webkitFullscreenElement;
      if (fsEl) {
        if (typeof document.exitFullscreen === 'function') {
          await document.exitFullscreen();
        } else {
          await (
            document as Document & { webkitExitFullscreen?: () => Promise<void> }
          ).webkitExitFullscreen?.();
        }
      }
    } catch {
      // Ignore exit fullscreen error
    }

    try {
      const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
      orientation.unlock?.();
    } catch {
      // Ignore unsupported orientation unlock
    }
  }, []);

  useEffect(() => {
    const syncFullscreenState = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null })
          .webkitFullscreenElement;
      const stageFs = Boolean(stageRef.current && fsEl === stageRef.current);
      const nativeFs = Boolean(videoRef.current && fsEl === videoRef.current);
      const anyFs = stageFs || nativeFs;

      if (anyFs) {
        enteredWebFullscreenRef.current = true;
        nativeImmersiveRef.current = true;
        setIsStageFullscreen(stageFs);
        setIsNativeVideoFullscreen(nativeFs);
        setControlsVisible(true);
        void setNativeImmersiveFullscreen(true);
      } else if (
        enteredWebFullscreenRef.current ||
        !nativeImmersiveRef.current ||
        !nativeRelaySupported
      ) {
        enteredWebFullscreenRef.current = false;
        nativeImmersiveRef.current = false;
        setIsStageFullscreen(false);
        setIsNativeVideoFullscreen(false);
        setControlsVisible(true);
        void setNativeImmersiveFullscreen(false);
        try {
          const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
          orientation.unlock?.();
        } catch {
          // Ignore unsupported orientation unlock
        }
      }
    };
    document.addEventListener('fullscreenchange', syncFullscreenState);
    document.addEventListener('webkitfullscreenchange', syncFullscreenState);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreenState);
      document.removeEventListener('webkitfullscreenchange', syncFullscreenState);
    };
  }, [nativeRelaySupported]);

  // Never leave Android stuck in hidden-bars / landscape mode if the player closes
  useEffect(() => {
    return () => {
      if (nativeImmersiveRef.current) {
        nativeImmersiveRef.current = false;
        void setNativeImmersiveFullscreen(false);
      }
    };
  }, []);

  // Support Escape key in CSS/native fallback fullscreen
  useEffect(() => {
    if (!isStageFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void exitAllFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isStageFullscreen, exitAllFullscreen]);

  const handleFullscreen = async () => {
    const stageEl = stageRef.current;
    const videoEl = videoRef.current;
    if (!stageEl || !videoEl) return;

    const fsEl =
      document.fullscreenElement ||
      (document as Document & { webkitFullscreenElement?: Element | null })
        .webkitFullscreenElement;
    if (fsEl || isStageFullscreen) {
      await exitAllFullscreen();
      return;
    }

    // Activate true Android sticky immersive mode & landscape lock BEFORE entering stage fullscreen
    nativeImmersiveRef.current = true;
    setIsStageFullscreen(true);
    setControlsVisible(true);
    void setNativeImmersiveFullscreen(true);

    // Inside the native Android APK, BridgeActivity + our immersive fullscreen plugin handle
    // full edge-to-edge display and landscape rotation directly (avoid WebChromeClient flicker).
    if (nativeRelaySupported) {
      return;
    }

    try {
      // Fullscreen the stage wrapper so our custom Audio & Quality controls stay visible
      if (typeof stageEl.requestFullscreen === 'function') {
        await stageEl.requestFullscreen();
      } else {
        await (
          stageEl as HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> }
        ).webkitRequestFullscreen?.();
      }
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (o: 'landscape') => Promise<void>;
        };
        await orientation.lock?.('landscape');
      } catch {
        // Desktop browsers may disallow orientation lock
      }
    } catch {
      // Keep the CSS fixed-inset-0 fullscreen active smoothly
    }
  };

  const handleCopyStream = async () => {
    try {
      await navigator.clipboard.writeText(video.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleNativeError = () => {
    if (allowAutoFallback && !nativeRelaySupported && !useRelay && !autoFallbackUsed) {
      setAutoFallbackUsed(true);
      return;
    }
    setIsBuffering(false);
    setLoadError(
      nativeRelaySupported && !useRelay
        ? 'Stream could not load directly on this device. Try re-fetching the link or switching to Server Relay.'
        : 'Stream could not load in Direct mode. Some hosts require Server Relay (one-time code) or casting.',
    );
  };

  const renderControlBar = (inFullscreenOverlay: boolean) => (
    <div
      onClick={(e) => e.stopPropagation()}
      onPointerDown={() => {
        if (inFullscreenOverlay) revealFullscreenControls();
      }}
      className={
        inFullscreenOverlay
          ? 'bg-gradient-to-t from-black/90 via-black/60 to-transparent pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]'
          : 'border-t border-[var(--sv-border)] bg-[var(--sv-surface-2)] px-3 py-2.5 sm:px-4 sm:py-3'
      }
    >
      <input
        type="range"
        min={0}
        max={Number.isFinite(duration) && duration > 0 ? duration : 1}
        step={0.25}
        disabled={!Number.isFinite(duration) || duration <= 0}
        value={
          Number.isFinite(duration) && duration > 0
            ? currentTime
            : duration === Infinity
              ? 1
              : 0
        }
        onChange={(e) => handleSeek(Number(e.target.value))}
        aria-label="Seek video timeline"
        style={{ accentColor: 'var(--sv-accent)' }}
        className={`h-1.5 w-full cursor-pointer appearance-none rounded-lg disabled:cursor-default ${
          inFullscreenOverlay ? 'bg-white/30' : 'bg-[var(--sv-border)]'
        }`}
      />

      <div
        className={
          inFullscreenOverlay
            ? 'mt-2.5 flex flex-nowrap items-center justify-between gap-2 overflow-x-auto pb-0.5'
            : 'mt-2.5 flex flex-wrap items-center justify-between gap-2 sm:mt-3 sm:gap-3'
        }
      >
        <div
          className={
            inFullscreenOverlay
              ? 'flex shrink-0 items-center gap-1.5'
              : 'flex min-w-0 max-w-full flex-wrap items-center gap-1.5'
          }
        >
          <button
            type="button"
            onClick={togglePlay}
            className={`inline-flex shrink-0 items-center justify-center rounded-lg bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)] ${
              inFullscreenOverlay ? 'h-9 w-9' : 'h-8 w-8 sm:h-9 sm:w-9'
            }`}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
          </button>

          <button
            type="button"
            onClick={() => skipBy(-10)}
            className={`inline-flex shrink-0 items-center gap-1 rounded-lg border font-mono text-xs transition hover:border-[var(--sv-accent)] ${
              inFullscreenOverlay
                ? 'h-9 border-white/25 bg-black/55 px-2.5 text-white'
                : 'h-8 border-[var(--sv-border)] bg-[var(--sv-surface)] px-2 text-[var(--sv-text)] sm:h-9 sm:px-2.5'
            }`}
            title="Rewind 10 seconds"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>10s</span>
          </button>

          <button
            type="button"
            onClick={() => skipBy(10)}
            className={`inline-flex shrink-0 items-center gap-1 rounded-lg border font-mono text-xs transition hover:border-[var(--sv-accent)] ${
              inFullscreenOverlay
                ? 'h-9 border-white/25 bg-black/55 px-2.5 text-white'
                : 'h-8 border-[var(--sv-border)] bg-[var(--sv-surface)] px-2 text-[var(--sv-text)] sm:h-9 sm:px-2.5'
            }`}
            title="Forward 10 seconds"
          >
            <span>10s</span>
            <RotateCw className="h-3.5 w-3.5" />
          </button>

          <div className="ml-0.5 flex shrink-0 items-center gap-1 sm:ml-1 sm:gap-2">
            <button
              type="button"
              onClick={toggleMute}
              className={`rounded-lg p-1.5 transition sm:p-2 ${
                inFullscreenOverlay
                  ? 'text-white hover:bg-white/15'
                  : 'text-[var(--sv-text)] hover:bg-[var(--sv-surface)]'
              }`}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted || volume === 0 ? (
                <VolumeX className={`h-4 w-4 ${inFullscreenOverlay ? 'text-white/70' : 'text-[var(--sv-muted)]'}`} />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              aria-label="Volume"
              style={{ accentColor: 'var(--sv-accent)' }}
              className={`hidden h-1 w-20 cursor-pointer appearance-none rounded-lg lg:block ${
                inFullscreenOverlay ? 'bg-white/30' : 'bg-[var(--sv-border)]'
              }`}
            />
          </div>

          <span
            className={`ml-0.5 whitespace-nowrap font-mono text-[11px] tabular-nums sm:text-xs ${
              inFullscreenOverlay ? 'text-white/90' : 'text-[var(--sv-muted)]'
            }`}
          >
            {formatTime(currentTime)} /{' '}
            {Number.isFinite(duration) && duration > 0
              ? formatTime(duration)
              : duration === Infinity
                ? 'LIVE'
                : '0:00'}
          </span>
        </div>

        <div
          className={
            inFullscreenOverlay
              ? 'flex shrink-0 flex-nowrap items-center gap-1.5'
              : 'flex min-w-0 max-w-full flex-wrap items-center gap-1.5'
          }
        >
          {/* Audio Language Selector — always shown in BOTH normal and fullscreen */}
          {audioTracks.length > 1 && (
            <label
              className={`inline-flex h-8 max-w-full items-center gap-1 rounded-lg border px-2 text-xs ${
                inFullscreenOverlay
                  ? 'border-white/25 bg-black/65 text-white backdrop-blur-xs'
                  : 'border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text)]'
              }`}
            >
              <Languages className="h-3.5 w-3.5 shrink-0 text-[var(--sv-accent)]" />
              <select
                value={selectedAudioTrack}
                onChange={(e) => handleAudioTrackChange(Number(e.target.value))}
                aria-label="Audio track"
                className="max-w-[92px] truncate bg-transparent text-xs focus:outline-none sm:max-w-[140px]"
              >
                {audioTracks.map((trk) => (
                  <option
                    key={trk.index}
                    value={trk.index}
                    className="bg-slate-950 text-white"
                  >
                    {trk.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Video Quality Selector — always shown in BOTH normal and fullscreen */}
          {qualityLevels.length > 1 && (
            <label
              className={`inline-flex h-8 max-w-full items-center gap-1 rounded-lg border px-2 text-xs ${
                inFullscreenOverlay
                  ? 'border-white/25 bg-black/65 text-white backdrop-blur-xs'
                  : 'border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text)]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[var(--sv-accent)]" />
              <select
                value={selectedLevel}
                onChange={(e) => handleQualityChange(Number(e.target.value))}
                aria-label="Video quality"
                className="max-w-[84px] truncate bg-transparent font-mono text-xs focus:outline-none sm:max-w-none"
              >
                <option value={-1} className="bg-slate-950 text-white">
                  Auto
                </option>
                {qualityLevels.map((lvl) => (
                  <option
                    key={lvl.index}
                    value={lvl.index}
                    className="bg-slate-950 text-white"
                  >
                    {lvl.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          <button
            type="button"
            onClick={cyclePlaybackRate}
            className={`h-8 shrink-0 rounded-lg border px-2 font-mono text-xs transition hover:border-[var(--sv-accent)] sm:px-2.5 ${
              inFullscreenOverlay
                ? 'border-white/25 bg-black/60 text-white'
                : 'border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text)]'
            }`}
            title="Playback speed"
          >
            {PLAYBACK_RATES[rateIndex]}x
          </button>

          {!inFullscreenOverlay && (
            <>
              <button
                type="button"
                onClick={handleCopyStream}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2 text-xs text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] sm:px-2.5"
                title="Copy clean stream link"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
              </button>

              {video.format !== 'hls' && (
                <a
                  href={isUsingNativeDirect && nativeRelayUrl ? nativeRelayUrl : video.proxyUrl}
                  download
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2 text-xs text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] sm:px-2.5"
                  title="Download video file"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Save</span>
                </a>
              )}
            </>
          )}

          <button
            type="button"
            onClick={handlePiP}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition hover:border-[var(--sv-accent)] ${
              inFullscreenOverlay
                ? 'border-white/25 bg-black/60 text-white'
                : 'border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text)]'
            }`}
            title="Picture-in-Picture"
            aria-label="Picture-in-Picture"
          >
            <PictureInPicture2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleFullscreen}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition hover:border-[var(--sv-accent)] ${
              inFullscreenOverlay
                ? 'border-white/25 bg-black/60 text-white'
                : 'border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text)]'
            }`}
            title={inFullscreenOverlay ? 'Exit Fullscreen' : 'Fullscreen'}
            aria-label={inFullscreenOverlay ? 'Exit Fullscreen' : 'Fullscreen'}
          >
            {inFullscreenOverlay ? (
              <Minimize className="h-3.5 w-3.5" />
            ) : (
              <Maximize className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <section
      ref={containerRef}
      className={
        isStageFullscreen
          ? 'bg-black'
          : 'overflow-hidden rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] transition-shadow'
      }
      style={!isStageFullscreen && theaterGlow ? { boxShadow: '0 0 30px var(--sv-accent-soft)' } : undefined}
      aria-label="Ad-free video player"
    >
      {/* Top Theater Header */}
      <div className="flex flex-col gap-3 border-b border-[var(--sv-border)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-base font-semibold text-[var(--sv-text)] sm:text-lg">
            {video.title}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--sv-muted)]">
            <span className="font-mono uppercase text-[var(--sv-accent)]">{video.format}</span>
            {video.qualityLabel && (
              <span className="font-mono text-[var(--sv-text)]">{video.qualityLabel}</span>
            )}
            <span className="inline-flex items-center gap-1 whitespace-nowrap text-emerald-500">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>
                {useRelay || autoFallbackUsed
                  ? 'Ad-Free Server Relay'
                  : isUsingNativeDirect
                    ? 'Direct Device Stream'
                    : 'Direct Clean Stream'}
              </span>
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!useRelay && autoFallbackUsed) {
                setAutoFallbackUsed(false);
              }
              onToggleRelay(video.url);
            }}
            className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
            title={
              useRelay || autoFallbackUsed
                ? 'Switch back to Direct mode'
                : 'Switch to Server Relay (owner or 1-time code required)'
            }
          >
            {useRelay || autoFallbackUsed ? 'Mode: Relay' : 'Mode: Direct'}
          </button>

          <button
            type="button"
            onClick={() => onOpenCast(videoRef.current)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--sv-accent)] px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)]"
          >
            <Tv className="h-3.5 w-3.5" />
            <span>Cast to TV</span>
          </button>
        </div>
      </div>

      {/* Video Stage (Fullscreened wrapper keeps our Language & Quality controls visible!) */}
      <div
        ref={stageRef}
        onClick={handleStageSurfaceClick}
        onPointerMove={(e) => {
          if (isStageFullscreen && e.pointerType === 'mouse') {
            revealFullscreenControls();
          }
        }}
        className={
          isStageFullscreen
            ? 'fixed inset-0 z-[9999] flex h-full w-full select-none items-center justify-center bg-black'
            : 'relative aspect-video w-full select-none bg-black'
        }
      >
        <video
          ref={videoRef}
          poster={video.posterUrl}
          playsInline
          controls={isNativeVideoFullscreen}
          preload="metadata"
          onPlay={() => setIsPlaying(true)}
          onPlaying={() => {
            setIsPlaying(true);
            setIsBuffering(false);
            setLoadError(null);
          }}
          onCanPlay={() => setIsBuffering(false)}
          onWaiting={() => setIsBuffering(true)}
          onStalled={() => {
            if (isPlaying) setIsBuffering(true);
          }}
          onPause={() => {
            setIsPlaying(false);
            setIsBuffering(false);
          }}
          onEnded={() => {
            setIsPlaying(false);
            setIsBuffering(false);
          }}
          onEmptied={() => {
            setIsPlaying(false);
            setIsBuffering(false);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            setDuration(e.currentTarget.duration || 0);
            e.currentTarget.playbackRate = safeDefaultRate;
          }}
          onDurationChange={(e) => setDuration(e.currentTarget.duration || 0)}
          onError={handleNativeError}
          className="h-full w-full cursor-pointer object-contain"
        />

        {/* Double-Tap Left / Right 10s Seek Visual Feedback */}
        {seekBurst && (
          <div
            key={seekBurst.key}
            className={`pointer-events-none absolute inset-y-0 flex w-2/5 items-center justify-center ${
              seekBurst.side === 'left'
                ? 'left-0 bg-gradient-to-r from-white/15 to-transparent'
                : 'right-0 bg-gradient-to-l from-white/15 to-transparent'
            }`}
          >
            <div className="flex flex-col items-center gap-1 rounded-2xl bg-black/75 px-4 py-2.5 text-white shadow-lg backdrop-blur-xs">
              {seekBurst.side === 'left' ? (
                <RotateCcw className="h-6 w-6 text-[var(--sv-accent)]" />
              ) : (
                <RotateCw className="h-6 w-6 text-[var(--sv-accent)]" />
              )}
              <span className="font-mono text-xs font-bold tracking-wide tabular-nums">
                {seekBurst.side === 'left' ? `-${seekBurst.seconds}s` : `+${seekBurst.seconds}s`}
              </span>
            </div>
          </div>
        )}

        {/* Subtle Buffering Spinner */}
        {isBuffering && !loadError && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="inline-flex items-center gap-2 rounded-full bg-black/70 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-xs">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--sv-accent)]" />
              <span>Buffering…</span>
            </div>
          </div>
        )}

        {/* Fullscreen Overlay Header, Center Play/Pause Button & Bottom Controls */}
        {isStageFullscreen && (
          <>
            <div
              className={`absolute inset-x-0 top-0 flex items-center justify-between gap-3 bg-gradient-to-b from-black/85 via-black/45 to-transparent pt-[max(0.75rem,env(safe-area-inset-top))] pb-6 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] transition-opacity duration-200 ${
                controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              <span className="truncate font-display text-sm font-semibold text-white sm:text-base">
                {video.title}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleFullscreen();
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/25 bg-black/60 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:border-[var(--sv-accent)]"
              >
                <Minimize className="h-3.5 w-3.5" />
                <span>Exit</span>
              </button>
            </div>

            {/* Center Cinema Play / Pause Button */}
            {!isBuffering && !loadError && (
              <div
                className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-all duration-200 ${
                  controlsVisible ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePlay();
                  }}
                  onPointerDown={() => revealFullscreenControls()}
                  aria-label={isPlaying ? 'Pause video' : 'Play video'}
                  className={`inline-flex h-16 w-16 items-center justify-center rounded-full border border-white/30 bg-black/65 text-white shadow-2xl backdrop-blur-xs transition hover:scale-105 hover:border-[var(--sv-accent)] hover:bg-black/80 active:scale-95 ${
                    controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
                  }`}
                >
                  {isPlaying ? (
                    <Pause className="h-7 w-7 fill-current" />
                  ) : (
                    <Play className="h-7 w-7 translate-x-0.5 fill-current" />
                  )}
                </button>
              </div>
            )}

            <div
              onClick={(e) => e.stopPropagation()}
              className={`absolute inset-x-0 bottom-0 transition-opacity duration-200 ${
                controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              {renderControlBar(true)}
            </div>
          </>
        )}

        {loadError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-6 text-center">
            <p className="max-w-md text-sm text-red-300">{loadError}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {!useRelay && (
                <button
                  type="button"
                  onClick={() => onToggleRelay(video.url)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-500"
                >
                  Switch to Server Relay
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenCast(videoRef.current)}
                className="rounded-lg bg-[var(--sv-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--sv-accent-fg)] hover:bg-[var(--sv-accent-hover)]"
              >
                Cast / Open on TV
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Normal (Minimized) Custom Transport Controls */}
      {!isStageFullscreen && renderControlBar(false)}
    </section>
  );
}
