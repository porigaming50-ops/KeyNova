import { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles, Loader2 } from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';

interface IntroVideoSplashProps {
  siteName: string;
  onExitStart?: () => void;
  onComplete: () => void;
}

const INTRO_VIDEO_SRC = '/assets/aistudio/lv_7603714660889546037_20261228102453_05b1769d.mp4';
const INTRO_LOGO_SRC = '/assets/aistudio/1796008862139_2ca35c8e.jpg';
// Video duration is 18.368s -> cut exactly 5 seconds before the end (13.37s) on the glowing MR LALA sphere
const CUT_SECONDS_BEFORE_END = 5;
const FALLBACK_CUT_TIMESTAMP_SEC = 13.37;
const EXIT_DURATION_MS = 680;

type IntroStage = 'gate' | 'starting' | 'playing' | 'exiting';

export function IntroVideoSplash({ siteName, onExitStart, onComplete }: IntroVideoSplashProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<IntroStage>('gate');
  const unmountedRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const fadeAudioTimerRef = useRef<number | null>(null);

  const [stage, setStage] = useState<IntroStage>('gate');
  const [videoPainted, setVideoPainted] = useState(false);

  const updateStage = useCallback((next: IntroStage) => {
    stageRef.current = next;
    setStage(next);
  }, []);

  const getCutTimestamp = (video: HTMLVideoElement): number => {
    if (Number.isFinite(video.duration) && video.duration > CUT_SECONDS_BEFORE_END + 1) {
      return video.duration - CUT_SECONDS_BEFORE_END;
    }
    return FALLBACK_CUT_TIMESTAMP_SEC;
  };

  const triggerSeamlessExit = useCallback(() => {
    if (stageRef.current === 'exiting' || unmountedRef.current) return;
    updateStage('exiting');
    onExitStart?.();

    // Smoothly fade audio down during the zoom-through warp transition
    const video = videoRef.current;
    if (video && !video.muted) {
      const startVol = video.volume || 1;
      const startedAt = performance.now();
      const fadeMs = 520;
      fadeAudioTimerRef.current = window.setInterval(() => {
        const progress = Math.min(1, (performance.now() - startedAt) / fadeMs);
        try {
          video.volume = Math.max(0, startVol * (1 - progress));
        } catch {
          // ignore
        }
        if (progress >= 1 && fadeAudioTimerRef.current !== null) {
          window.clearInterval(fadeAudioTimerRef.current);
          fadeAudioTimerRef.current = null;
        }
      }, 30);
    }

    exitTimerRef.current = window.setTimeout(() => {
      if (fadeAudioTimerRef.current !== null) {
        window.clearInterval(fadeAudioTimerRef.current);
        fadeAudioTimerRef.current = null;
      }
      if (videoRef.current) {
        try {
          videoRef.current.pause();
        } catch {
          // ignore
        }
      }
      if (!unmountedRef.current) {
        onComplete();
      }
    }, EXIT_DURATION_MS);
  }, [onComplete, onExitStart, updateStage]);

  // Lock page scrolling while entry portal or intro animation is active
  useEffect(() => {
    unmountedRef.current = false;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      unmountedRef.current = true;
      document.body.style.overflow = previousOverflow;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
      if (fadeAudioTimerRef.current !== null) {
        window.clearInterval(fadeAudioTimerRef.current);
      }
    };
  }, []);

  // Frame-accurate watcher to cut exactly 5 seconds before video end and launch the warp transition
  useEffect(() => {
    const watch = () => {
      if (unmountedRef.current || stageRef.current === 'exiting') return;
      const video = videoRef.current;
      if (video && !video.paused && stageRef.current === 'playing') {
        if (video.currentTime >= getCutTimestamp(video)) {
          triggerSeamlessExit();
          return;
        }
      }
      rafRef.current = window.requestAnimationFrame(watch);
    };
    rafRef.current = window.requestAnimationFrame(watch);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [triggerSeamlessExit]);

  const handleOpenClick = () => {
    if (stageRef.current !== 'gate') return;

    const video = videoRef.current;
    if (!video) {
      triggerSeamlessExit();
      return;
    }

    updateStage('starting');

    try {
      if (video.currentTime > 0.05) {
        video.currentTime = 0;
      }
    } catch {
      // ignore initial seek errors before metadata loads
    }

    // Genuine user click gesture -> unmuted audio plays reliably on mobile & desktop
    video.muted = false;
    video.volume = 1;

    const playPromise = video.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (!unmountedRef.current && stageRef.current === 'starting') {
            updateStage('playing');
          }
        })
        .catch(() => {
          if (unmountedRef.current || stageRef.current === 'exiting') return;
          video.muted = true;
          video
            .play()
            .then(() => {
              if (!unmountedRef.current && stageRef.current === 'starting') {
                updateStage('playing');
              }
            })
            .catch(() => {
              triggerSeamlessExit();
            });
        });
    } else {
      updateStage('playing');
    }
  };

  const handleVideoPlaying = () => {
    setVideoPainted(true);
    if (stageRef.current === 'starting') {
      updateStage('playing');
    }
  };

  const isVideoVisible =
    stage === 'playing' || stage === 'exiting' || (stage === 'starting' && videoPainted);
  const isGateVisible = stage === 'gate' || (stage === 'starting' && !videoPainted);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-[#03060E]"
      role="dialog"
      aria-modal="true"
      aria-label="ওয়েবসাইট প্রবেশ"
    >
      {/* True full-bleed edge-to-edge video layer — ZERO blurred strip, ZERO bars on mobile or desktop */}
      <div
        className={`pointer-events-none fixed inset-0 z-10 overflow-hidden bg-[#03060E] transition-opacity duration-200 ${
          isVideoVisible && videoPainted ? 'opacity-100' : 'opacity-0'
        } ${stage === 'exiting' ? 'animate-portal-warp-out' : ''}`}
      >
        <video
          ref={videoRef}
          src={INTRO_VIDEO_SRC}
          playsInline
          preload="auto"
          controls={false}
          disablePictureInPicture
          disableRemotePlayback
          controlsList="nodownload noplaybackrate noremoteplayback"
          onPlaying={handleVideoPlaying}
          onTimeUpdate={() => {
            const v = videoRef.current;
            if (v && stageRef.current === 'playing' && v.currentTime >= getCutTimestamp(v)) {
              triggerSeamlessExit();
            }
          }}
          onEnded={triggerSeamlessExit}
          onError={() => {
            if (stageRef.current !== 'gate') {
              triggerSeamlessExit();
            }
          }}
          className="pointer-events-none h-full w-full select-none object-cover object-center"
        />
      </div>

      {/* Luminous radial cyan energy burst that seamlessly bridges the holographic sphere into the homepage */}
      {stage === 'exiting' && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center"
        >
          <div
            className="animate-portal-flash h-[85vmax] w-[85vmax] rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(186,230,253,0.95) 0%, rgba(56,189,248,0.65) 28%, rgba(37,99,235,0.22) 56%, transparent 76%)',
            }}
          />
        </div>
      )}

      {/* Entry Portal Screen with circular MR LALA logo, multi-layer spinning rings & colorful 3D button */}
      <div
        className={`relative z-20 flex h-full w-full flex-col items-center justify-center px-6 text-center transition-[opacity,transform,filter] duration-500 ease-out ${
          isGateVisible
            ? 'opacity-100 scale-100'
            : 'pointer-events-none scale-105 opacity-0 blur-[4px]'
        }`}
      >
        {/* Layered chromatic aurora glow background */}
        <div
          aria-hidden="true"
          className="animate-portal-aura pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full opacity-50 blur-[90px] sm:h-96 sm:w-96"
          style={{
            background:
              'radial-gradient(circle, rgba(6,182,212,0.75) 0%, rgba(37,99,235,0.25) 55%, transparent 75%)',
          }}
        />
        <div
          aria-hidden="true"
          className="animate-portal-aura-alt pointer-events-none absolute -bottom-24 -right-24 h-80 w-80 rounded-full opacity-50 blur-[95px] sm:h-[420px] sm:w-[420px]"
          style={{
            background:
              'radial-gradient(circle, rgba(236,72,153,0.7) 0%, rgba(124,58,237,0.3) 55%, transparent 75%)',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 50% 45%, rgba(14,165,233,0.16) 0%, rgba(3,6,14,0.45) 52%, rgba(3,6,14,0.92) 92%)',
          }}
        />

        <div className="relative z-10 flex w-full max-w-sm flex-col items-center">
          {/* Circular MR LALA logo surrounded by 3 layered continuously rotating orbit rings */}
          <div className="relative flex h-44 w-44 items-center justify-center sm:h-48 sm:w-48">
            {/* Outer multi-color gradient orbital ring */}
            <svg
              className="animate-portal-orbit-slow pointer-events-none absolute inset-0 h-full w-full"
              viewBox="0 0 200 200"
              fill="none"
            >
              <defs>
                <linearGradient id="portalRingOuter" x1="0" y1="0" x2="200" y2="200" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#38BDF8" />
                  <stop offset="35%" stopColor="#818CF8" />
                  <stop offset="70%" stopColor="#EC4899" />
                  <stop offset="100%" stopColor="#FBBF24" />
                </linearGradient>
              </defs>
              <circle
                cx="100"
                cy="100"
                r="94"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="1.5"
              />
              <circle
                cx="100"
                cy="100"
                r="94"
                stroke="url(#portalRingOuter)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray="115 110 68 120 42 135"
              />
            </svg>

            {/* Middle counter-rotating emerald & cyan HUD ring */}
            <svg
              className="animate-portal-orbit-reverse pointer-events-none absolute inset-2.5 h-[calc(100%-20px)] w-[calc(100%-20px)]"
              viewBox="0 0 180 180"
              fill="none"
            >
              <circle
                cx="90"
                cy="90"
                r="82"
                stroke="#34D399"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeDasharray="52 38 18 28 74 44"
                strokeOpacity="0.88"
              />
              <circle
                cx="90"
                cy="90"
                r="82"
                stroke="#38BDF8"
                strokeWidth="1.2"
                strokeDasharray="6 14"
                strokeOpacity="0.55"
              />
            </svg>

            {/* Fast inner orbiting light arc with glowing comet bead */}
            <div className="animate-portal-orbit-fast pointer-events-none absolute inset-5 rounded-full border border-sky-300/20">
              <span
                aria-hidden="true"
                className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-sky-200 shadow-[0_0_14px_3px_rgba(56,189,248,0.95)]"
              />
              <span
                aria-hidden="true"
                className="absolute -bottom-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-pink-300 shadow-[0_0_12px_2px_rgba(236,72,153,0.9)]"
              />
            </div>

            {/* Crisp circular MR LALA logo */}
            <div className="animate-portal-logo-pulse relative h-28 w-28 overflow-hidden rounded-full border-2 border-sky-300/75 bg-[#060913] shadow-[0_0_40px_rgba(56,189,248,0.52),0_0_24px_rgba(236,72,153,0.3)] sm:h-32 sm:w-32">
              <img
                src={INTRO_LOGO_SRC}
                alt="MR LALA"
                className="h-full w-full select-none object-cover object-center"
                draggable={false}
              />
            </div>
          </div>

          <div className="mt-6">
            <BrandLogo name={siteName || 'AquaKey'} size="lg" />
          </div>

          <p className="mt-3 max-w-[260px] text-base font-medium leading-relaxed text-zinc-200/90">
            ওয়েবসাইটটি ওপেন করতে নিচের বাটনে ক্লিক করুন
          </p>

          {/* Vibrant Colorful 3D Open Button */}
          <button
            type="button"
            disabled={stage === 'starting'}
            onClick={handleOpenClick}
            className="btn-portal-rainbow relative mt-7 inline-flex min-h-[58px] w-full max-w-[290px] items-center justify-center gap-2.5 overflow-hidden rounded-2xl px-7 py-3.5 text-lg font-extrabold tracking-wide text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#03060E] disabled:opacity-90"
          >
            <span
              aria-hidden="true"
              className="animate-portal-btn-sheen pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-transparent via-white/40 to-transparent"
            />
            {stage === 'starting' ? (
              <>
                <Loader2 className="relative z-10 h-5 w-5 animate-spin" aria-hidden="true" />
                <span className="relative z-10 drop-shadow-sm">ওপেন হচ্ছে...</span>
              </>
            ) : (
              <>
                <Sparkles className="relative z-10 h-5 w-5 shrink-0 drop-shadow-sm" aria-hidden="true" />
                <span className="relative z-10 drop-shadow-sm">ওয়েবসাইট ওপেন করুন</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
