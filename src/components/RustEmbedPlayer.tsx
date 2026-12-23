import { ChevronDown, ChevronUp, Maximize2, Minimize2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  hasNativeStreamRelay,
  setNativeImmersiveFullscreen,
} from '../utils/nativeBridge';

interface RustEmbedPlayerProps {
  src: string;
  title: string;
  channelLabel?: string;
  isLive?: boolean;
}

/**
 * Fullscreen-aware wrapper for embedded Rust sports players.
 * Mirrors VideoTheater's native Android immersive fullscreen lifecycle
 * (hides status bar, navigation bar, and app header; locks landscape)
 * and provides a one-tap show/hide top control bar without blocking the
 * embedded player's own controls.
 */
export function RustEmbedPlayer({
  src,
  title,
  channelLabel,
  isLive = false,
}: RustEmbedPlayerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const nativeImmersiveRef = useRef(false);
  const enteredWebFullscreenRef = useRef(false);
  const nativeRelaySupported = hasNativeStreamRelay();

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [barVisible, setBarVisible] = useState(true);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHideBar = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      setBarVisible(false);
    }, 3200);
  }, [clearHideTimer]);

  const toggleBar = useCallback(() => {
    setBarVisible((prev) => {
      const next = !prev;
      if (next) {
        scheduleHideBar();
      } else {
        clearHideTimer();
      }
      return next;
    });
  }, [clearHideTimer, scheduleHideBar]);

  // Auto-hide the overlay bar when entering fullscreen
  useEffect(() => {
    if (!isFullscreen) {
      clearHideTimer();
      setBarVisible(true);
      return;
    }
    setBarVisible(true);
    scheduleHideBar();
    return clearHideTimer;
  }, [isFullscreen, clearHideTimer, scheduleHideBar]);

  // Hide the sticky app header and lock scroll while fullscreen (matches VideoTheater)
  useEffect(() => {
    if (!isFullscreen) return;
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
  }, [isFullscreen]);

  const exitFullscreen = useCallback(async () => {
    nativeImmersiveRef.current = false;
    enteredWebFullscreenRef.current = false;
    setIsFullscreen(false);
    setBarVisible(true);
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
      // Ignore exit errors
    }

    try {
      const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
      orientation.unlock?.();
    } catch {
      // Ignore unsupported orientation unlock
    }
  }, []);

  const enterFullscreen = useCallback(async () => {
    const stageEl = stageRef.current;
    if (!stageEl) return;

    nativeImmersiveRef.current = true;
    setIsFullscreen(true);
    setBarVisible(true);
    void setNativeImmersiveFullscreen(true);

    // Inside the Android APK, MainActivity handles true edge-to-edge sticky immersive mode
    // and landscape lock directly without WebChromeClient flicker.
    if (nativeRelaySupported) {
      return;
    }

    try {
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
      // Keep CSS fixed-inset-0 fullscreen active
    }
  }, [nativeRelaySupported]);

  // Also sync if the user taps the embedded player's own fullscreen button
  useEffect(() => {
    const syncFullscreen = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null })
          .webkitFullscreenElement;
      const ourStage = Boolean(stageRef.current && fsEl === stageRef.current);
      const anyFs = Boolean(fsEl);

      if (anyFs) {
        enteredWebFullscreenRef.current = true;
        nativeImmersiveRef.current = true;
        if (ourStage) {
          setIsFullscreen(true);
        }
        void setNativeImmersiveFullscreen(true);
      } else if (
        enteredWebFullscreenRef.current ||
        !nativeImmersiveRef.current ||
        !nativeRelaySupported
      ) {
        enteredWebFullscreenRef.current = false;
        nativeImmersiveRef.current = false;
        setIsFullscreen(false);
        setBarVisible(true);
        void setNativeImmersiveFullscreen(false);
        try {
          const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
          orientation.unlock?.();
        } catch {
          // Ignore unsupported orientation unlock
        }
      }
    };

    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
    };
  }, [nativeRelaySupported]);

  // Escape key exits fullscreen
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void exitFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, exitFullscreen]);

  // Never leave Android stuck in hidden-bars / landscape mode if player closes
  useEffect(() => {
    return () => {
      clearHideTimer();
      if (nativeImmersiveRef.current) {
        nativeImmersiveRef.current = false;
        void setNativeImmersiveFullscreen(false);
      }
    };
  }, [clearHideTimer]);

  return (
    <div
      ref={stageRef}
      className={
        isFullscreen
          ? 'fixed inset-0 z-[100] h-dvh w-screen overflow-hidden bg-black'
          : 'relative aspect-video w-full overflow-hidden rounded-xl border border-[#34245C] bg-black'
      }
    >
      <iframe
        key={src}
        src={src}
        title={title}
        allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
        allowFullScreen
        referrerPolicy="no-referrer"
        className="h-full w-full border-0"
      />

      {!isFullscreen ? (
        <button
          type="button"
          onClick={() => void enterFullscreen()}
          aria-label="Open true fullscreen"
          className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-black/70 px-2.5 py-1.5 text-xs font-semibold text-white backdrop-blur-sm transition hover:border-[#A855F7] hover:bg-black/90"
        >
          <Maximize2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Fullscreen</span>
        </button>
      ) : (
        <>
          {/* Translucent top overlay bar — one tap anywhere on the bar hides/shows it */}
          <div
            onClick={() => {
              if (barVisible) toggleBar();
            }}
            className={`absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 bg-gradient-to-b from-black/85 via-black/45 to-transparent pt-[max(0.65rem,env(safe-area-inset-top))] pb-4 pr-[max(0.85rem,env(safe-area-inset-right))] pl-[max(0.85rem,env(safe-area-inset-left))] transition-opacity duration-200 ${
              barVisible
                ? 'pointer-events-auto cursor-pointer opacity-100'
                : 'pointer-events-none opacity-0'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              {isLive && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-500/25 px-2 py-0.5 font-mono text-[10px] font-bold text-red-200 ring-1 ring-red-400/50 uppercase">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-400" />
                  <span>Live</span>
                </span>
              )}
              <span className="truncate text-xs font-semibold text-white sm:text-sm">
                {title}
              </span>
              {channelLabel && (
                <span className="hidden shrink-0 rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px] text-purple-100 sm:inline">
                  {channelLabel}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleBar();
                }}
                aria-label="Hide bar"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-black/55 text-white backdrop-blur-sm transition hover:border-white/40 hover:bg-black/80"
              >
                <ChevronUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void exitFullscreen();
                }}
                aria-label="Exit fullscreen"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-black/65 px-2.5 py-1.5 text-xs font-semibold text-white backdrop-blur-sm transition hover:border-[#A855F7] hover:bg-black/90"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Exit</span>
              </button>
            </div>
          </div>

          {/* Unobtrusive single-tap toggle handle when the bar is hidden */}
          {!barVisible && (
            <button
              type="button"
              onClick={toggleBar}
              aria-label="Show fullscreen bar"
              className="absolute top-[max(0.35rem,env(safe-area-inset-top))] left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/20 bg-black/55 px-3 py-1 text-[10px] font-semibold text-white/90 backdrop-blur-xs transition hover:bg-black/80"
            >
              <ChevronDown className="h-3 w-3" />
              <span>Controls</span>
            </button>
          )}
        </>
      )}
    </div>
  );
}
