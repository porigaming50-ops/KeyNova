import { useCallback, useEffect, useRef, useState } from 'react';

interface IntroVideoSplashProps {
  onExitStart?: () => void;
  onComplete: () => void;
}

const INTRO_VIDEO_SRC = '/assets/aistudio/lv_7603714660889546037_20261228102453_05b1769d.mp4';
// Verified frame-by-frame: MR LALA final logo settles crisply at 16.95s–17.15s; swirl distortion starts at 17.30s.
const LOGO_HOLD_TIMESTAMP_SEC = 17.10;
const LOGO_HOLD_DURATION_MS = 2000;
const EXIT_DURATION_MS = 600;
const STALL_TIMEOUT_MS = 8500;
const HARD_MAX_MS = 26000;

export function IntroVideoSplash({ onExitStart, onComplete }: IntroVideoSplashProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ambientCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const startedRef = useRef(false);
  const holdingRef = useRef(false);
  const exitingRef = useRef(false);
  const unmountedRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const unlockCleanupRef = useRef<(() => void) | null>(null);

  const [isReady, setIsReady] = useState(false);
  const [isHoldingLogo, setIsHoldingLogo] = useState(false);
  const [isExiting, setIsExiting] = useState(false);

  const startExit = useCallback(() => {
    if (exitingRef.current || unmountedRef.current) return;
    exitingRef.current = true;

    if (unlockCleanupRef.current) {
      unlockCleanupRef.current();
      unlockCleanupRef.current = null;
    }

    onExitStart?.();
    setIsExiting(true);

    exitTimerRef.current = window.setTimeout(() => {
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
  }, [onComplete, onExitStart]);

  const enterLogoHold = useCallback(() => {
    if (holdingRef.current || exitingRef.current || unmountedRef.current) return;
    holdingRef.current = true;

    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
        // Snap cleanly to the crisp settled logo frame before the swirl outro
        if (Math.abs(video.currentTime - LOGO_HOLD_TIMESTAMP_SEC) > 0.12) {
          video.currentTime = LOGO_HOLD_TIMESTAMP_SEC;
        }
      } catch {
        // ignore seek errors
      }
    }

    setIsHoldingLogo(true);
    holdTimerRef.current = window.setTimeout(() => {
      startExit();
    }, LOGO_HOLD_DURATION_MS);
  }, [startExit]);

  const attachSilentAudioUnlock = useCallback(() => {
    if (unlockCleanupRef.current) return;

    const tryUnlock = () => {
      const video = videoRef.current;
      if (!video || exitingRef.current || holdingRef.current) return;
      try {
        video.muted = false;
        video.volume = 1;
        if (video.paused) {
          void video.play().catch(() => {
            // ignore
          });
        }
      } catch {
        // ignore
      }
      if (unlockCleanupRef.current) {
        unlockCleanupRef.current();
        unlockCleanupRef.current = null;
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'touchstart',
      'click',
      'keydown',
    ];
    events.forEach((evt) => {
      window.addEventListener(evt, tryUnlock, { capture: true, passive: true });
    });

    unlockCleanupRef.current = () => {
      events.forEach((evt) => {
        window.removeEventListener(evt, tryUnlock, { capture: true });
      });
    };
  }, []);

  // Live ambient full-bleed canvas painting + exact logo-frame cut watcher
  useEffect(() => {
    const paintLoop = () => {
      if (unmountedRef.current) return;
      const video = videoRef.current;
      const canvas = ambientCanvasRef.current;

      if (video && !video.paused && !holdingRef.current && video.currentTime >= LOGO_HOLD_TIMESTAMP_SEC) {
        enterLogoHold();
      }

      if (video && canvas && video.readyState >= 2) {
        const ctx = canvas.getContext('2d', { alpha: false });
        if (ctx) {
          try {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          } catch {
            // ignore transient frame read errors
          }
        }
      }

      if (!exitingRef.current) {
        rafRef.current = window.requestAnimationFrame(paintLoop);
      }
    };

    rafRef.current = window.requestAnimationFrame(paintLoop);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [enterLogoHold]);

  useEffect(() => {
    unmountedRef.current = false;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      onExitStart?.();
      onComplete();
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const stallTimer = window.setTimeout(() => {
      if (!startedRef.current) {
        startExit();
      }
    }, STALL_TIMEOUT_MS);

    const hardMaxTimer = window.setTimeout(() => {
      startExit();
    }, HARD_MAX_MS);

    const video = videoRef.current;
    if (video) {
      // Try unmuted autoplay FIRST so visitors hear the full audio automatically whenever allowed
      video.muted = false;
      video.volume = 1;
      const unmutedAttempt = video.play();
      if (unmutedAttempt && typeof unmutedAttempt.catch === 'function') {
        unmutedAttempt.catch(() => {
          // Browser blocked unmuted autoplay without gesture — fall back silently to muted playback
          // and unlock full audio automatically on the user's very first touch anywhere (zero UI buttons).
          if (unmountedRef.current || exitingRef.current) return;
          video.muted = true;
          const mutedAttempt = video.play();
          attachSilentAudioUnlock();
          if (mutedAttempt && typeof mutedAttempt.catch === 'function') {
            mutedAttempt.catch(() => {
              startExit();
            });
          }
        });
      }
    }

    return () => {
      unmountedRef.current = true;
      document.body.style.overflow = previousOverflow;
      window.clearTimeout(stallTimer);
      window.clearTimeout(hardMaxTimer);
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
      }
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
      if (unlockCleanupRef.current) {
        unlockCleanupRef.current();
        unlockCleanupRef.current = null;
      }
    };
  }, [attachSilentAudioUnlock, onComplete, onExitStart, startExit]);

  const handlePlaying = () => {
    startedRef.current = true;
    setIsReady(true);
  };

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-[#02050D] transition-[opacity,transform,filter] duration-[600ms] ease-out ${
        isExiting
          ? 'pointer-events-none scale-[1.06] opacity-0 blur-[5px]'
          : 'opacity-100 scale-100'
      }`}
      role="presentation"
      aria-hidden={isExiting || undefined}
    >
      {/* Layer 1: Live ambient blurred canvas matching every video frame edge-to-edge (zero empty black bars on portrait phones) */}
      <canvas
        ref={ambientCanvasRef}
        width={128}
        height={72}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover blur-[32px] brightness-[0.82] saturate-[1.35] transition-opacity duration-300 ${
          isReady ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Deep ambient radial glow fallback for the first frame before video paints */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, rgba(14, 165, 233, 0.2) 0%, rgba(30, 58, 138, 0.14) 36%, rgba(2, 5, 13, 0.72) 78%)',
        }}
      />

      {/* Layer 2: Crisp video window — seamless full-bleed on landscape, feathered-edge uncropped zoom on portrait phones */}
      <div
        className={`relative z-10 flex h-full w-full items-center justify-center ${
          isHoldingLogo ? 'animate-intro-hold' : ''
        }`}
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
          onPlaying={handlePlaying}
          onCanPlay={handlePlaying}
          onEnded={enterLogoHold}
          onError={startExit}
          className={`pointer-events-none select-none transition-opacity duration-200 portrait:w-[155%] portrait:max-w-none portrait:shrink-0 portrait:[mask-image:linear-gradient(to_bottom,transparent_0%,black_18%,black_82%,transparent_100%)] portrait:[-webkit-mask-image:linear-gradient(to_bottom,transparent_0%,black_18%,black_82%,transparent_100%)] landscape:h-full landscape:w-full landscape:object-cover ${
            isReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>
    </div>
  );
}
