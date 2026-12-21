import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';

const INTRO_SESSION_KEY = 'streamvault_intro_seen_v3';

// Pixel-locked sculpted crimson ribbon "S" matching #sv-boot-curtain in index.html 1:1
const S_RIBBON_PATH =
  'M90 31C84 18 67 14 49 17C31 20 22 33 25 46C28 60 45 63 62 67C80 71 95 79 92 96C89 112 72 119 50 116C34 114 24 106 19 95';

// Lightweight GPU-only vertical gradient streaks (zero animated blur filters for 60fps on mobile WebView)
const LIGHT_STREAKS = [
  { id: 's1', x: -185, width: 22, color: 'rgba(139, 6, 14, 0.55)', delay: 0.08 },
  { id: 's2', x: -120, width: 34, color: 'rgba(229, 9, 20, 0.72)', delay: 0.04 },
  { id: 's3', x: -58, width: 26, color: 'rgba(255, 65, 76, 0.62)', delay: 0.02 },
  { id: 's4', x: 0, width: 42, color: 'rgba(229, 9, 20, 0.78)', delay: 0 },
  { id: 's5', x: 60, width: 28, color: 'rgba(255, 72, 82, 0.64)', delay: 0.03 },
  { id: 's6', x: 124, width: 34, color: 'rgba(201, 7, 17, 0.68)', delay: 0.06 },
  { id: 's7', x: 190, width: 22, color: 'rgba(122, 4, 12, 0.5)', delay: 0.1 },
];

interface NetflixIntroProps {
  onComplete: () => void;
}

export function shouldShowNetflixIntro(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(INTRO_SESSION_KEY) !== '1';
  } catch {
    return false;
  }
}

function removeBootCurtain(): void {
  try {
    document.getElementById('sv-boot-curtain')?.remove();
    document.getElementById('sv-boot-curtain-style')?.remove();
  } catch {
    // Ignore DOM cleanup errors
  }
}

/**
 * Synthesizes a punchy two-hit theatrical cinema "ta-dum" sound via Web Audio API.
 * Plays automatically inside the Android APK (mediaPlaybackRequiresUserGesture = false)
 * and gracefully skips if a desktop browser blocks autoplay audio.
 */
function playStreamVaultIntroSound(): () => void {
  let ctx: AudioContext | null = null;
  let closeTimer: number | null = null;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return () => {};

    ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-16, now);
    compressor.knee.setValueAtTime(18, now);
    compressor.ratio.setValueAtTime(4, now);
    compressor.attack.setValueAtTime(0.005, now);
    compressor.release.setValueAtTime(0.22, now);

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.72, now);
    compressor.connect(master);
    master.connect(ctx.destination);

    // Subtle hall echo feedback tail
    const delayL = ctx.createDelay(0.5);
    const delayR = ctx.createDelay(0.5);
    delayL.delayTime.setValueAtTime(0.14, now);
    delayR.delayTime.setValueAtTime(0.26, now);
    const delayGain = ctx.createGain();
    delayGain.gain.setValueAtTime(0.22, now);
    delayL.connect(delayGain);
    delayR.connect(delayGain);
    delayGain.connect(compressor);

    const triggerImpact = (
      startAt: number,
      startHz: number,
      endHz: number,
      peak: number,
      dur: number,
    ) => {
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(startHz, startAt);
      osc.frequency.exponentialRampToValueAtTime(endHz, startAt + Math.min(0.28, dur));
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.linearRampToValueAtTime(peak, startAt + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
      osc.connect(gain);
      gain.connect(compressor);
      osc.start(startAt);
      osc.stop(startAt + dur + 0.05);
    };

    const noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.12), ctx.sampleRate);
    const noiseData = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseData.length; i += 1) {
      noiseData[i] = (Math.random() * 2 - 1) * (1 - i / noiseData.length);
    }
    const triggerThudTexture = (startAt: number, freq: number, peak: number) => {
      if (!ctx) return;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freq, startAt);
      bp.Q.setValueAtTime(1.6, startAt);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(peak, startAt);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.1);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(compressor);
      src.start(startAt);
    };

    // "TA" — tight first beat
    const taAt = now + 0.06;
    triggerImpact(taAt, 132, 46, 0.72, 0.28);
    triggerThudTexture(taAt, 260, 0.26);

    // "DUM" — deep cinema sub drop + lush brassy swell chord
    const dumAt = now + 0.4;
    triggerImpact(dumAt, 110, 36.7, 0.95, 1.9);
    triggerImpact(dumAt, 220, 73.42, 0.42, 0.48);
    triggerThudTexture(dumAt, 190, 0.34);

    const chordFilter = ctx.createBiquadFilter();
    chordFilter.type = 'lowpass';
    chordFilter.frequency.setValueAtTime(300, dumAt);
    chordFilter.frequency.exponentialRampToValueAtTime(2200, dumAt + 0.16);
    chordFilter.frequency.exponentialRampToValueAtTime(420, dumAt + 1.85);
    chordFilter.Q.setValueAtTime(2.1, dumAt);

    const chordGain = ctx.createGain();
    chordGain.gain.setValueAtTime(0.0001, dumAt);
    chordGain.gain.linearRampToValueAtTime(0.32, dumAt + 0.055);
    chordGain.gain.exponentialRampToValueAtTime(0.18, dumAt + 0.55);
    chordGain.gain.exponentialRampToValueAtTime(0.0001, dumAt + 1.95);

    chordFilter.connect(chordGain);
    chordGain.connect(compressor);
    chordGain.connect(delayL);
    chordGain.connect(delayR);

    const freqs = [73.42, 110.0, 146.83, 185.0, 220.0, 293.66, 369.99];
    freqs.forEach((hz, idx) => {
      if (!ctx) return;
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      const detune = idx % 2 === 0 ? -6 + idx * 1.5 : 5 - idx * 1.2;
      osc.frequency.setValueAtTime(hz, dumAt);
      osc.detune.setValueAtTime(detune, dumAt);
      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(idx < 2 ? 0.24 : idx < 4 ? 0.14 : 0.09, dumAt);
      osc.connect(voiceGain);
      voiceGain.connect(chordFilter);
      osc.start(dumAt);
      osc.stop(dumAt + 2.05);
    });

    closeTimer = window.setTimeout(() => {
      if (ctx && ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
      ctx = null;
    }, 2800);
  } catch {
    // Web Audio unavailable or blocked; keep visual intro seamless
  }

  return () => {
    if (closeTimer !== null) window.clearTimeout(closeTimer);
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
  };
}

export function NetflixIntro({ onComplete }: NetflixIntroProps) {
  const prefersReduced = useReducedMotion();
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    // Remove static #sv-boot-curtain on the next paint frame for a zero-blink handoff
    const rafId = window.requestAnimationFrame(() => {
      removeBootCurtain();
    });
    try {
      window.sessionStorage.setItem(INTRO_SESSION_KEY, '1');
    } catch {
      // Ignore storage failures
    }
    return () => {
      window.cancelAnimationFrame(rafId);
      removeBootCurtain();
    };
  }, []);

  useEffect(() => {
    if (prefersReduced) return;
    return playStreamVaultIntroSound();
  }, [prefersReduced]);

  useEffect(() => {
    const durationMs = prefersReduced ? 480 : 2100;
    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, durationMs);
    return () => window.clearTimeout(hideTimer);
  }, [prefersReduced]);

  return (
    <AnimatePresence onExitComplete={onComplete}>
      {visible && (
        <motion.div
          key="streamvault-cinema-intro"
          role="presentation"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReduced ? 0.22 : 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[100] flex cursor-default items-center justify-center overflow-hidden bg-[#050507] select-none"
        >
          {/* Smooth radial crimson cinema bloom (GPU transform + opacity only) */}
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 1, scale: 1 }}
            animate={
              prefersReduced
                ? { opacity: 1, scale: 1 }
                : { opacity: [1, 1, 0.55], scale: [1, 1.48, 1.78] }
            }
            transition={{
              duration: prefersReduced ? 0.3 : 2.05,
              times: prefersReduced ? undefined : [0, 0.55, 1],
              ease: [0.22, 1, 0.36, 1],
            }}
            className="pointer-events-none absolute h-[520px] w-[520px] rounded-full bg-[radial-gradient(circle,rgba(229,9,20,0.36)_0%,rgba(139,6,14,0.14)_44%,rgba(5,5,7,0)_72%)] will-change-transform"
          />

          {/* Silky 60fps pre-feathered gradient light streaks (no expensive blur() filter animation) */}
          {!prefersReduced && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
            >
              {LIGHT_STREAKS.map((streak) => (
                <motion.span
                  key={streak.id}
                  initial={{ opacity: 0, x: 0, scaleX: 0.7, scaleY: 0.35 }}
                  animate={{
                    opacity: [0, 0.85, 0],
                    x: [0, streak.x * 2.1],
                    scaleX: [0.7, 2.8],
                    scaleY: [0.35, 1.35],
                  }}
                  transition={{
                    duration: 1.45,
                    delay: 0.36 + streak.delay,
                    times: [0, 0.35, 1],
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{
                    width: `${streak.width}px`,
                    height: '72vh',
                    background: `linear-gradient(90deg, rgba(5,5,7,0) 0%, ${streak.color} 50%, rgba(5,5,7,0) 100%)`,
                    maskImage:
                      'linear-gradient(180deg, transparent 0%, black 22%, black 78%, transparent 100%)',
                    WebkitMaskImage:
                      'linear-gradient(180deg, transparent 0%, black 22%, black 78%, transparent 100%)',
                  }}
                  className="absolute will-change-transform"
                />
              ))}
            </div>
          )}

          {/* Subtle horizontal crimson gleam synced with the DUM swell */}
          {!prefersReduced && (
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0, scaleX: 0.12 }}
              animate={{ opacity: [0, 0.9, 0], scaleX: [0.12, 1.55] }}
              transition={{
                duration: 1.1,
                delay: 0.38,
                times: [0, 0.32, 1],
                ease: [0.22, 1, 0.36, 1],
              }}
              className="pointer-events-none absolute h-[2px] w-[78vw] max-w-2xl rounded-full bg-gradient-to-r from-transparent via-[#ff4b56] to-transparent will-change-transform"
            />
          )}

          {/* Pixel-locked StreamVault "S" Monogram + Wordmark — smooth monotonic dolly zoom */}
          <motion.div
            initial={{ opacity: 1, scale: 1 }}
            animate={prefersReduced ? { opacity: 1, scale: 1 } : { opacity: 1, scale: 1.24 }}
            transition={{
              duration: prefersReduced ? 0.3 : 2.05,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="relative z-10 flex flex-col items-center px-6 text-center will-change-transform"
          >
            {/* Identical 108x118 dimensions and SVG paths as #sv-boot-curtain (zero jump!) */}
            <svg
              width="108"
              height="118"
              viewBox="0 0 120 132"
              fill="none"
              aria-hidden="true"
              className="block"
            >
              <defs>
                <linearGradient
                  id="svIntroSBase"
                  x1="20"
                  y1="16"
                  x2="96"
                  y2="116"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#ff3b46" />
                  <stop offset="48%" stopColor="#e50914" />
                  <stop offset="100%" stopColor="#8b040c" />
                </linearGradient>
                <linearGradient
                  id="svIntroSHighlight"
                  x1="30"
                  y1="14"
                  x2="88"
                  y2="118"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#ffb3b8" stopOpacity="0.72" />
                  <stop offset="45%" stopColor="#ff2b37" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0.28" />
                </linearGradient>
              </defs>

              <path
                d={S_RIBBON_PATH}
                transform="translate(2.5 3.5)"
                stroke="#460106"
                strokeWidth="24"
                strokeLinecap="butt"
                strokeLinejoin="round"
              />
              <path
                d={S_RIBBON_PATH}
                stroke="url(#svIntroSBase)"
                strokeWidth="22"
                strokeLinecap="butt"
                strokeLinejoin="round"
              />
              <path
                d="M84 27C77 18 63 16 49 19C35 21 28 31 30 41C33 52 47 55 62 59"
                stroke="url(#svIntroSHighlight)"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            </svg>

            <div className="mt-[14px] font-display text-[42px] leading-[1.05] font-bold tracking-[0.055em] text-white">
              <span className="text-[#e50914]">Stream</span>
              <span>Vault</span>
            </div>

            <motion.div
              aria-hidden="true"
              initial={{ opacity: 1, scaleX: 1 }}
              animate={
                prefersReduced
                  ? { opacity: 0.55, scaleX: 1 }
                  : { opacity: [1, 0.9, 0], scaleX: [1, 1.35, 1.7] }
              }
              transition={{
                duration: prefersReduced ? 0.3 : 1.7,
                times: prefersReduced ? undefined : [0, 0.45, 1],
                ease: [0.22, 1, 0.36, 1],
              }}
              className="mt-[14px] h-[2px] w-[180px] origin-center rounded-full bg-gradient-to-r from-transparent via-[#e50914]/70 to-transparent will-change-transform"
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
