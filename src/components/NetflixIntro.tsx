import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';

const INTRO_SESSION_KEY = 'streamvault_intro_seen_v1';

interface NetflixIntroProps {
  onComplete: () => void;
  forceShow?: boolean;
}

const RIBBON_CONFIG = [
  { id: 'r1', x: -160, color: '#8f0610', delay: 0.25, width: 10, opacity: 0.45 },
  { id: 'r2', x: -115, color: '#e50914', delay: 0.18, width: 18, opacity: 0.72 },
  { id: 'r3', x: -72, color: '#ff2b37', delay: 0.12, width: 12, opacity: 0.58 },
  { id: 'r4', x: -34, color: '#b90712', delay: 0.08, width: 22, opacity: 0.85 },
  { id: 'r5', x: 0, color: '#e50914', delay: 0.04, width: 28, opacity: 0.95 },
  { id: 'r6', x: 38, color: '#ff3b45', delay: 0.1, width: 16, opacity: 0.75 },
  { id: 'r7', x: 78, color: '#b90712', delay: 0.16, width: 20, opacity: 0.68 },
  { id: 'r8', x: 122, color: '#e50914', delay: 0.22, width: 12, opacity: 0.5 },
  { id: 'r9', x: 168, color: '#7a050d', delay: 0.28, width: 10, opacity: 0.4 },
];

export function shouldShowNetflixIntro(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(INTRO_SESSION_KEY) !== '1';
  } catch {
    return false;
  }
}

export function NetflixIntro({ onComplete, forceShow = false }: NetflixIntroProps) {
  const prefersReduced = useReducedMotion();
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(INTRO_SESSION_KEY, '1');
    } catch {
      // Ignore storage failures
    }
  }, []);

  useEffect(() => {
    const durationMs = prefersReduced ? 450 : forceShow ? 2300 : 2200;
    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, durationMs);
    return () => window.clearTimeout(hideTimer);
  }, [prefersReduced, forceShow]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        setVisible(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  return (
    <AnimatePresence onExitComplete={onComplete}>
      {visible && (
        <motion.div
          key="streamvault-netflix-intro"
          role="presentation"
          onClick={() => setVisible(false)}
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReduced ? 0.2 : 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="fixed inset-0 z-[100] flex cursor-pointer items-center justify-center overflow-hidden bg-[#050507] select-none"
        >
          {/* Ambient radial crimson cinema bloom */}
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.75 }}
            animate={
              prefersReduced
                ? { opacity: 0.32, scale: 1 }
                : { opacity: [0, 0.52, 0.36, 0.85], scale: [0.75, 1.05, 1.12, 1.55] }
            }
            transition={{
              duration: prefersReduced ? 0.3 : 2.1,
              times: prefersReduced ? undefined : [0, 0.35, 0.65, 1],
              ease: [0.16, 1, 0.3, 1],
            }}
            className="pointer-events-none absolute h-[520px] w-[520px] rounded-full bg-[radial-gradient(circle,rgba(229,9,20,0.42)_0%,rgba(139,6,14,0.16)_42%,rgba(5,5,7,0)_74%)]"
          />

          {/* Sweeping cinema ribbon light bars */}
          {!prefersReduced && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              {RIBBON_CONFIG.map((ribbon) => (
                <motion.span
                  key={ribbon.id}
                  initial={{ opacity: 0, scaleY: 0.12, scaleX: 1, x: 0 }}
                  animate={{
                    opacity: [0, ribbon.opacity, ribbon.opacity * 0.9, 0],
                    scaleY: [0.12, 1.15, 1.35, 1.6],
                    scaleX: [1, 1.15, 2.2, 4.2],
                    x: [0, ribbon.x * 0.35, ribbon.x * 1.65, ribbon.x * 3.1],
                  }}
                  transition={{
                    duration: 1.55,
                    delay: 0.5 + ribbon.delay * 0.45,
                    times: [0, 0.3, 0.65, 1],
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{
                    width: `${ribbon.width}px`,
                    height: '62vh',
                    background: `linear-gradient(180deg, rgba(5,5,7,0) 0%, ${ribbon.color} 28%, #ff4550 50%, ${ribbon.color} 72%, rgba(5,5,7,0) 100%)`,
                  }}
                  className="absolute rounded-full blur-[6px]"
                />
              ))}
            </div>
          )}

          {/* Center Monumental Brand Lockup */}
          <motion.div
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.88 }}
            animate={
              prefersReduced
                ? { opacity: 1 }
                : { opacity: [0, 1, 1, 1], scale: [0.88, 1, 1.03, 1.14] }
            }
            transition={{
              duration: prefersReduced ? 0.25 : 1.95,
              times: prefersReduced ? undefined : [0, 0.24, 0.72, 1],
              ease: [0.16, 1, 0.3, 1],
            }}
            className="relative z-10 flex flex-col items-center px-6 text-center"
          >
            {/* Geometric StreamVault Ribbon Emblem */}
            <motion.svg
              width="78"
              height="78"
              viewBox="0 0 80 80"
              fill="none"
              aria-hidden="true"
              className="mb-4 drop-shadow-[0_12px_36px_rgba(229,9,20,0.45)]"
              initial={prefersReduced ? { opacity: 1 } : { scale: 0.7, opacity: 0 }}
              animate={prefersReduced ? { opacity: 1 } : { scale: 1, opacity: 1 }}
              transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            >
              <path
                d="M18 14H33L52 66H37L18 14Z"
                fill="url(#svRibbonFront)"
              />
              <path
                d="M47 14H62L62 66H47V14Z"
                fill="#8c050e"
              />
              <path
                d="M18 14H33V66H18V14Z"
                fill="#b80712"
              />
              <path
                d="M18 14H33L62 66H47L18 14Z"
                fill="url(#svRibbonGlow)"
              />
              <defs>
                <linearGradient id="svRibbonFront" x1="18" y1="14" x2="52" y2="66" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#ff2f3a" />
                  <stop offset="0.55" stopColor="#e50914" />
                  <stop offset="1" stopColor="#85040c" />
                </linearGradient>
                <linearGradient id="svRibbonGlow" x1="18" y1="14" x2="62" y2="66" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#ff4752" />
                  <stop offset="0.48" stopColor="#e50914" />
                  <stop offset="1" stopColor="#a0060f" />
                </linearGradient>
              </defs>
            </motion.svg>

            {/* Wordmark */}
            <div className="font-display text-4xl font-bold tracking-[0.06em] text-white sm:text-6xl">
              <span className="text-[#e50914]">Stream</span>
              <span>Vault</span>
            </div>

            {/* Subtle horizontal projector horizon line */}
            <motion.div
              aria-hidden="true"
              initial={prefersReduced ? { scaleX: 1, opacity: 0.7 } : { scaleX: 0, opacity: 0 }}
              animate={
                prefersReduced
                  ? { scaleX: 1, opacity: 0.7 }
                  : { scaleX: [0, 1, 1.35], opacity: [0, 0.95, 0] }
              }
              transition={{ duration: 1.5, delay: 0.25, times: [0, 0.5, 1], ease: [0.16, 1, 0.3, 1] }}
              className="mt-3 h-[2px] w-48 origin-center rounded-full bg-gradient-to-r from-transparent via-[#e50914] to-transparent sm:w-64"
            />
          </motion.div>

          {/* Subtle tap-to-skip cue */}
          <motion.span
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.45 }}
            transition={{ delay: 0.65, duration: 0.4 }}
            className="pointer-events-none absolute bottom-7 text-xs tracking-wide text-neutral-400"
          >
            Tap anywhere to skip
          </motion.span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
