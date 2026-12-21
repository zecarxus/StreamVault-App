import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';

const INTRO_SESSION_KEY = 'streamvault_intro_seen_v2';

// Bold sculpted crimson ribbon "S" path (shared visually with #sv-boot-curtain in index.html)
const S_RIBBON_PATH =
  'M90 31C84 18 67 14 49 17C31 20 22 33 25 46C28 60 45 63 62 67C80 71 95 79 92 96C89 112 72 119 50 116C34 114 24 106 19 95';

const RIBBON_CONFIG = [
  { id: 'r1', x: -210, color: '#7a040c', delay: 0.24, width: 12, opacity: 0.48 },
  { id: 'r2', x: -150, color: '#e50914', delay: 0.16, width: 20, opacity: 0.78 },
  { id: 'r3', x: -96, color: '#ff2b37', delay: 0.1, width: 14, opacity: 0.65 },
  { id: 'r4', x: -46, color: '#a80610', delay: 0.06, width: 26, opacity: 0.88 },
  { id: 'r5', x: 0, color: '#e50914', delay: 0.02, width: 34, opacity: 0.96 },
  { id: 'r6', x: 48, color: '#ff3d48', delay: 0.08, width: 18, opacity: 0.82 },
  { id: 'r7', x: 102, color: '#b90712', delay: 0.14, width: 24, opacity: 0.72 },
  { id: 'r8', x: 158, color: '#e50914', delay: 0.2, width: 14, opacity: 0.56 },
  { id: 'r9', x: 218, color: '#6b030a', delay: 0.26, width: 12, opacity: 0.44 },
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

    // Helper for deep percussive drum hit
    const triggerImpact = (startAt: number, startHz: number, endHz: number, peak: number, dur: number) => {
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

    // Short tactile noise burst for drum stick attack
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

    // "TA" — tight cinematic first hit
    const taAt = now + 0.06;
    triggerImpact(taAt, 132, 46, 0.72, 0.28);
    triggerThudTexture(taAt, 260, 0.26);

    // "DUM" — monumental sub drop + lush brassy swell chord
    const dumAt = now + 0.4;
    triggerImpact(dumAt, 110, 36.7, 0.95, 1.9);
    triggerImpact(dumAt, 220, 73.42, 0.42, 0.48);
    triggerThudTexture(dumAt, 190, 0.34);

    // Resonant low-pass filter opening across the D-major cinema bloom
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
    }, 2900);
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
    removeBootCurtain();
    try {
      window.sessionStorage.setItem(INTRO_SESSION_KEY, '1');
    } catch {
      // Ignore storage failures
    }
  }, []);

  useEffect(() => {
    if (prefersReduced) return;
    return playStreamVaultIntroSound();
  }, [prefersReduced]);

  useEffect(() => {
    const durationMs = prefersReduced ? 550 : 2550;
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
          transition={{ duration: prefersReduced ? 0.22 : 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-0 z-[100] flex cursor-default items-center justify-center overflow-hidden bg-[#050507] select-none"
        >
          {/* Ambient radial crimson cinema bloom synced to TA-DUM */}
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0.42, scale: 0.92 }}
            animate={
              prefersReduced
                ? { opacity: 0.45, scale: 1 }
                : {
                    opacity: [0.42, 0.65, 0.48, 0.95, 0.7],
                    scale: [0.92, 1.08, 1.04, 1.55, 1.9],
                  }
            }
            transition={{
              duration: prefersReduced ? 0.35 : 2.45,
              times: prefersReduced ? undefined : [0, 0.16, 0.28, 0.62, 1],
              ease: [0.16, 1, 0.3, 1],
            }}
            className="pointer-events-none absolute h-[540px] w-[540px] rounded-full bg-[radial-gradient(circle,rgba(229,9,20,0.48)_0%,rgba(139,6,14,0.2)_42%,rgba(5,5,7,0)_74%)]"
          />

          {/* Sweeping cinema ribbon light bars launching on the DUM hit */}
          {!prefersReduced && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              {RIBBON_CONFIG.map((ribbon) => (
                <motion.span
                  key={ribbon.id}
                  initial={{ opacity: 0, scaleY: 0.18, scaleX: 1, x: 0 }}
                  animate={{
                    opacity: [0, ribbon.opacity, ribbon.opacity * 0.9, 0],
                    scaleY: [0.18, 1.25, 1.48, 1.85],
                    scaleX: [1, 1.25, 2.4, 4.8],
                    x: [0, ribbon.x * 0.42, ribbon.x * 1.8, ribbon.x * 3.5],
                  }}
                  transition={{
                    duration: 1.75,
                    delay: 0.42 + ribbon.delay * 0.42,
                    times: [0, 0.24, 0.62, 1],
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{
                    width: `${ribbon.width}px`,
                    height: '68vh',
                    background: `linear-gradient(180deg, rgba(5,5,7,0) 0%, ${ribbon.color} 26%, #ff4752 50%, ${ribbon.color} 74%, rgba(5,5,7,0) 100%)`,
                  }}
                  className="absolute rounded-full blur-[7px]"
                />
              ))}
            </div>
          )}

          {/* Subtle horizontal lens flash on the DUM hit */}
          {!prefersReduced && (
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0, scaleX: 0.1 }}
              animate={{ opacity: [0, 0.85, 0], scaleX: [0.1, 1.35, 1.9] }}
              transition={{ duration: 0.95, delay: 0.4, times: [0, 0.28, 1], ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-none absolute h-[3px] w-[82vw] max-w-3xl rounded-full bg-gradient-to-r from-transparent via-[#ff4b56] to-transparent blur-[1px]"
            />
          )}

          {/* Center Monumental Sculpted Crimson "S" + StreamVault Lockup */}
          <motion.div
            initial={prefersReduced ? { opacity: 1 } : { opacity: 1, scale: 0.96 }}
            animate={
              prefersReduced
                ? { opacity: 1 }
                : {
                    opacity: [1, 1, 1, 1, 0.96],
                    scale: [0.96, 1.06, 1.02, 1.14, 1.32],
                  }
            }
            transition={{
              duration: prefersReduced ? 0.3 : 2.35,
              times: prefersReduced ? undefined : [0, 0.14, 0.24, 0.68, 1],
              ease: [0.16, 1, 0.3, 1],
            }}
            className="relative z-10 flex flex-col items-center px-6 text-center"
          >
            {/* Sculpted 3D Folded Ribbon "S" Monogram */}
            <motion.svg
              width="96"
              height="106"
              viewBox="0 0 120 132"
              fill="none"
              aria-hidden="true"
              className="drop-shadow-[0_14px_42px_rgba(229,9,20,0.58)] sm:h-[126px] sm:w-[114px]"
            >
              <defs>
                <linearGradient id="svIntroSBase" x1="20" y1="16" x2="96" y2="116" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#ff3b46" />
                  <stop offset="46%" stopColor="#e50914" />
                  <stop offset="100%" stopColor="#85040b" />
                </linearGradient>
                <linearGradient id="svIntroSFold" x1="24" y1="44" x2="92" y2="96" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#6e0309" stopOpacity="0.65" />
                  <stop offset="50%" stopColor="#e50914" stopOpacity="0" />
                  <stop offset="100%" stopColor="#ff6b74" stopOpacity="0.28" />
                </linearGradient>
                <linearGradient id="svIntroSHighlight" x1="30" y1="14" x2="88" y2="118" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#ffb3b8" stopOpacity="0.8" />
                  <stop offset="48%" stopColor="#ff2b37" stopOpacity="0.2" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0.38" />
                </linearGradient>
              </defs>

              {/* Deep burgundy 3D extrusion shadow */}
              <path
                d={S_RIBBON_PATH}
                transform="translate(2.5 3.5)"
                stroke="#460106"
                strokeWidth="25"
                strokeLinecap="butt"
              />

              {/* Primary crimson ribbon S */}
              <motion.path
                d={S_RIBBON_PATH}
                stroke="url(#svIntroSBase)"
                strokeWidth="22"
                strokeLinecap="butt"
                initial={prefersReduced ? { pathLength: 1 } : { pathLength: 0.92 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              />

              {/* Center folded ribbon shade for dimensional depth */}
              <path
                d="M25 46C28 60 45 63 62 67C80 71 95 79 92 96"
                stroke="url(#svIntroSFold)"
                strokeWidth="22"
                strokeLinecap="butt"
              />

              {/* Upper glossy specular highlight edge */}
              <path
                d="M84 27C77 18 63 16 49 19C35 21 28 31 30 41C33 52 47 55 62 59"
                stroke="url(#svIntroSHighlight)"
                strokeWidth="4"
                strokeLinecap="round"
              />

              {/* Lower tail subtle inner sheen */}
              <path
                d="M64 73C77 77 86 83 84 95C81 106 67 112 51 110"
                stroke="#ff8a91"
                strokeOpacity="0.35"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </motion.svg>

            {/* Wordmark */}
            <div className="mt-3.5 font-display text-4xl font-bold tracking-[0.06em] text-white sm:text-6xl">
              <span className="text-[#e50914]">Stream</span>
              <span>Vault</span>
            </div>

            {/* Subtle crimson cinema projector horizon line */}
            <motion.div
              aria-hidden="true"
              initial={prefersReduced ? { scaleX: 1, opacity: 0.7 } : { scaleX: 0, opacity: 0 }}
              animate={
                prefersReduced
                  ? { scaleX: 1, opacity: 0.7 }
                  : { scaleX: [0, 1, 1.45], opacity: [0, 1, 0] }
              }
              transition={{
                duration: 1.65,
                delay: 0.38,
                times: [0, 0.45, 1],
                ease: [0.16, 1, 0.3, 1],
              }}
              className="mt-3.5 h-[2px] w-52 origin-center rounded-full bg-gradient-to-r from-transparent via-[#e50914] to-transparent sm:w-72"
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
