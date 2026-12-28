import { useEffect, useState } from 'react';
import { Copy, Check, X, KeyRound } from 'lucide-react';
import type { ServerClaimedKeyResponse } from '../types/app.ts';
import { formatCountdownHMS, formatDateTimeBn } from '../utils/bengali.ts';

interface KeyPopupModalProps {
  keyData: ServerClaimedKeyResponse;
  animateReveal?: boolean;
  onClose: () => void;
}

const CIPHER_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const FORGE_DURATION_MS = 2500;
const SHOCKWAVE_CLEANUP_MS = 850;

function scrambleLike(target: string): string {
  const sample = (target || 'XXXX-XXXX-XXXX').slice(0, 24);
  let out = '';
  for (let i = 0; i < sample.length; i += 1) {
    const ch = sample[i];
    if (ch === '-' || ch === '_' || ch === ' ') {
      out += ch;
    } else {
      out += CIPHER_CHARS[Math.floor(Math.random() * CIPHER_CHARS.length)];
    }
  }
  return out;
}

export function KeyPopupModal({
  keyData,
  animateReveal = true,
  onClose,
}: KeyPopupModalProps) {
  const effectiveExpiryMs =
    typeof keyData.clientExpiresAtMs === 'number' && Number.isFinite(keyData.clientExpiresAtMs)
      ? keyData.clientExpiresAtMs
      : new Date(keyData.expiresAt).getTime();

  const shouldAnimateInitial = () => {
    if (!animateReveal) return false;
    if (typeof window === 'undefined') return false;
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  };

  const [phase, setPhase] = useState<'forging' | 'revealed'>(() =>
    shouldAnimateInitial() ? 'forging' : 'revealed'
  );
  const [forgeStep, setForgeStep] = useState<0 | 1 | 2>(0);
  const [cipherText, setCipherText] = useState(() => scrambleLike(keyData.key));
  const [showShockwave, setShowShockwave] = useState(false);
  const [copied, setCopied] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(() =>
    Math.max(0, Math.floor((effectiveExpiryMs - Date.now()) / 1000))
  );

  // Forging -> unlock reveal sequence (plays strictly on newly generated keys)
  useEffect(() => {
    if (phase !== 'forging') return;

    const scrambleId = window.setInterval(() => {
      setCipherText(scrambleLike(keyData.key));
    }, 52);

    const step1Id = window.setTimeout(() => setForgeStep(1), 820);
    const step2Id = window.setTimeout(() => setForgeStep(2), 1720);

    let shockwaveTimer: number | null = null;
    const revealId = window.setTimeout(() => {
      window.clearInterval(scrambleId);
      setPhase('revealed');
      setShowShockwave(true);
      shockwaveTimer = window.setTimeout(() => {
        setShowShockwave(false);
      }, SHOCKWAVE_CLEANUP_MS);
    }, FORGE_DURATION_MS);

    return () => {
      window.clearInterval(scrambleId);
      window.clearTimeout(step1Id);
      window.clearTimeout(step2Id);
      window.clearTimeout(revealId);
      if (shockwaveTimer !== null) {
        window.clearTimeout(shockwaveTimer);
      }
    };
  }, [keyData.key, phase]);

  // Live 1-second expiration countdown
  useEffect(() => {
    const update = () => {
      const diff = Math.floor((effectiveExpiryMs - Date.now()) / 1000);
      setRemainingSeconds(Math.max(0, diff));
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [effectiveExpiryMs]);

  const isExpired = remainingSeconds <= 0;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(keyData.key);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = keyData.key;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const forgeMessage =
    forgeStep === 0
      ? 'নিরাপদ চ্যানেল যাচাই হচ্ছে...'
      : forgeStep === 1
        ? 'ইউনিক কি তৈরি হচ্ছে...'
        : 'কি আনলক হচ্ছে...';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="key-popup-title"
      onClick={phase === 'revealed' ? onClose : undefined}
    >
      <div
        className={`animate-modal-in relative w-full max-w-sm overflow-hidden rounded-2xl border bg-[#13151B] p-6 shadow-2xl transition-colors duration-500 ${
          phase === 'forging'
            ? 'border-sky-400/45 shadow-[0_24px_70px_-16px_rgba(14,165,233,0.45)]'
            : 'border-emerald-400/35 shadow-[0_24px_70px_-16px_rgba(16,185,129,0.35)]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Subtle cyber corner brackets */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 rounded-tl border-l-2 border-t-2 transition-colors duration-500 ${
            phase === 'forging' ? 'border-sky-400/70' : 'border-emerald-400/60'
          }`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 rounded-tr border-r-2 border-t-2 transition-colors duration-500 ${
            phase === 'forging' ? 'border-sky-400/70' : 'border-emerald-400/60'
          }`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-2.5 left-2.5 h-3.5 w-3.5 rounded-bl border-b-2 border-l-2 transition-colors duration-500 ${
            phase === 'forging' ? 'border-sky-400/70' : 'border-emerald-400/60'
          }`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-2.5 right-2.5 h-3.5 w-3.5 rounded-br border-b-2 border-r-2 transition-colors duration-500 ${
            phase === 'forging' ? 'border-sky-400/70' : 'border-emerald-400/60'
          }`}
        />

        {/* Ambient radial core aura */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-20 h-44 transition-opacity duration-500"
          style={{
            background:
              phase === 'forging'
                ? 'radial-gradient(ellipse at center, rgba(56,189,248,0.22) 0%, rgba(37,99,235,0.08) 50%, transparent 75%)'
                : 'radial-gradient(ellipse at center, rgba(52,211,153,0.2) 0%, rgba(56,189,248,0.07) 52%, transparent 75%)',
          }}
        />

        {/* Expanding shockwave burst right as key unlocks */}
        {showShockwave && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <div className="animate-forge-shockwave h-28 w-28 rounded-full border-2 border-sky-300/80 bg-sky-400/15" />
          </div>
        )}

        {phase === 'forging' ? (
          <div className="relative z-10 flex flex-col items-center py-4 text-center">
            {/* Dual counter-rotating HUD reticle around glowing key core */}
            <div className="relative flex h-28 w-28 items-center justify-center">
              <svg
                className="animate-forge-spin absolute inset-0 h-28 w-28"
                viewBox="0 0 112 112"
                fill="none"
              >
                <circle
                  cx="56"
                  cy="56"
                  r="50"
                  stroke="rgba(56,189,248,0.18)"
                  strokeWidth="1.5"
                />
                <circle
                  cx="56"
                  cy="56"
                  r="50"
                  stroke="#38BDF8"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray="62 96 28 128"
                />
              </svg>

              <svg
                className="animate-forge-spin-reverse absolute inset-2 h-24 w-24"
                viewBox="0 0 96 96"
                fill="none"
              >
                <circle
                  cx="48"
                  cy="48"
                  r="40"
                  stroke="#2563EB"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeDasharray="16 14 44 18"
                />
              </svg>

              <div className="animate-forge-core relative flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-300/45 bg-gradient-to-br from-sky-500/25 via-blue-600/25 to-emerald-500/20 shadow-[0_0_28px_rgba(56,189,248,0.45)]">
                <KeyRound className="h-7 w-7 text-sky-200" aria-hidden="true" />
              </div>
            </div>

            <h2 id="key-popup-title" className="mt-4 text-lg font-bold text-white">
              {forgeMessage}
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              {keyData.planLabel} ·{' '}
              {keyData.method === 'vplink' ? 'VPLink যাচাইকৃত' : 'বিজ্ঞাপন যাচাইকৃত'}
            </p>

            {/* Encrypted cipher vault with vertical laser scan sweep */}
            <div className="relative mt-5 w-full overflow-hidden rounded-xl border border-sky-400/35 bg-[#090B10] px-4 py-3.5">
              <div
                aria-hidden="true"
                className="animate-forge-scan pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-transparent via-sky-400/30 to-transparent"
              />
              <code className="relative z-10 block truncate font-mono text-base font-semibold tracking-widest text-sky-300/90 tabular-nums">
                {cipherText}
              </code>
            </div>

            {/* Compositor-only scaleX forging progress bar */}
            <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/90">
              <div className="animate-forge-progress h-full w-full rounded-full bg-gradient-to-r from-sky-400 via-blue-500 to-emerald-400" />
            </div>
          </div>
        ) : (
          <div className={`relative z-10 ${animateReveal ? 'animate-key-reveal' : ''}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="key-popup-title" className="text-xl font-bold text-white">
                  {isExpired ? 'মেয়াদ শেষ' : 'আপনার কি তৈরি'}
                </h2>
                <p className="mt-0.5 text-sm text-zinc-400">
                  {keyData.planLabel} ·{' '}
                  {keyData.method === 'vplink' ? 'VPLink যাচাইকৃত' : 'বিজ্ঞাপন যাচাইকৃত'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="বন্ধ করুন"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 text-zinc-400 transition-colors hover:bg-white/5 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Revealed metallic cyan/emerald key vault with one-time sheen sweep */}
            <div className="relative mt-5 overflow-hidden rounded-xl border border-sky-400/45 bg-[#090B10] p-4 text-center shadow-[inset_0_0_24px_rgba(56,189,248,0.12)]">
              {animateReveal && (
                <div
                  aria-hidden="true"
                  className="animate-key-sheen pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-transparent via-white/25 to-transparent"
                />
              )}
              <code className="relative z-10 block break-all font-mono text-lg font-bold tracking-wider text-amber-300 select-all">
                {keyData.key}
              </code>
            </div>

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="btn-3d btn-3d-emerald mt-4 inline-flex min-h-[48px] w-full items-center justify-center gap-2 px-4 py-3 text-base font-bold"
            >
              {copied ? (
                <>
                  <Check className="h-5 w-5" aria-hidden="true" />
                  <span>কপি হয়েছে</span>
                </>
              ) : (
                <>
                  <Copy className="h-5 w-5" aria-hidden="true" />
                  <span>কপি করুন</span>
                </>
              )}
            </button>

            <div className="mt-5 flex flex-col items-center rounded-xl border border-white/10 bg-[#171A21] px-4 py-3 text-center">
              <span className="text-xs text-zinc-400">অবশিষ্ট সময়</span>
              <span
                className={`mt-0.5 font-mono text-xl font-bold tabular-nums ${
                  isExpired ? 'text-rose-400' : 'text-white'
                }`}
              >
                {isExpired ? '০০:০০:০০' : formatCountdownHMS(remainingSeconds)}
              </span>
              <span className="mt-1 text-[11px] text-zinc-500">
                শেষ হবে: {formatDateTimeBn(keyData.expiresAt)}
              </span>
              {!isExpired && (
                <span className="mt-1.5 text-[11px] text-emerald-300/90">
                  মেয়াদ শেষ না হওয়া পর্যন্ত এটি হোম পেজে সংরক্ষিত থাকবে (রিফ্রেশ করলেও মুছবে না)।
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
