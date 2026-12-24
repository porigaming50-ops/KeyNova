import { useEffect, useState } from 'react';
import { Copy, Check, X } from 'lucide-react';
import type { ServerClaimedKeyResponse } from '../types/app.ts';
import { formatCountdownHMS, formatDateTimeBn } from '../utils/bengali.ts';

interface KeyPopupModalProps {
  keyData: ServerClaimedKeyResponse;
  onClose: () => void;
}

export function KeyPopupModal({ keyData, onClose }: KeyPopupModalProps) {
  const effectiveExpiryMs =
    typeof keyData.clientExpiresAtMs === 'number' && Number.isFinite(keyData.clientExpiresAtMs)
      ? keyData.clientExpiresAtMs
      : new Date(keyData.expiresAt).getTime();

  const [copied, setCopied] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(() =>
    Math.max(0, Math.floor((effectiveExpiryMs - Date.now()) / 1000))
  );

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="key-popup-title"
      onClick={onClose}
    >
      <div
        className="charcoal-surface-strong animate-modal-in w-full max-w-sm rounded-2xl p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="key-popup-title" className="text-xl font-bold text-white">
              {isExpired ? 'মেয়াদ শেষ' : 'আপনার কি তৈরি'}
            </h2>
            <p className="mt-0.5 text-sm text-zinc-400">
              {keyData.planLabel} · {keyData.method === 'vplink' ? 'VPLink যাচাইকৃত' : 'বিজ্ঞাপন যাচাইকৃত'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:bg-white/5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 rounded-xl border border-amber-400/35 bg-[#0D0D10] p-4 text-center">
          <code className="block break-all font-mono text-lg font-semibold tracking-wider text-amber-300 select-all">
            {keyData.key}
          </code>
        </div>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="btn-3d btn-3d-emerald mt-4 inline-flex w-full items-center justify-center gap-2 px-4 py-3 text-base font-bold"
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

        <div className="mt-5 flex flex-col items-center rounded-xl border border-white/10 bg-[#141418] px-4 py-3 text-center">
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
    </div>
  );
}
