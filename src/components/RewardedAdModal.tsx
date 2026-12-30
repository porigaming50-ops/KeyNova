import { useEffect, useRef, useState, useCallback } from 'react';
import { X, Loader2, AlertTriangle, RefreshCw, CheckCircle2, ExternalLink } from 'lucide-react';
import type { ServerClaimedKeyResponse, ServerSessionStartResponse } from '../types/app.ts';
import { recordIssuedKeyInFirestore } from '../services/firestoreService.ts';
import { toBengaliDigits } from '../utils/bengali.ts';
import { fetchWithTimeout, parseJsonSafely } from '../utils/apiClient.ts';
import { AdsterraSlot } from './AdsterraSlot.tsx';

interface RewardedAdModalProps {
  session: ServerSessionStartResponse;
  deviceId: string;
  bannerEnabled?: boolean;
  bannerCode?: string;
  onClose: () => void;
  onKeyIssued: (data: ServerClaimedKeyResponse) => void;
}

type ModalStage = 'playing' | 'waiting_webhook' | 'verifying' | 'claiming' | 'error';

function getSafeSmartlink(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function RewardedAdModal({
  session,
  deviceId,
  bannerEnabled = false,
  bannerCode = '',
  onClose,
  onKeyIssued,
}: RewardedAdModalProps) {
  const safeSmartlink = session.normalAdsEnabled === false ? '' : getSafeSmartlink(session.smartlinkUrl);
  const requiredViews = safeSmartlink ? Math.max(1, Math.floor(session.requiredAdViews || 1)) : 0;
  const requiredSeconds = Math.max(20, Math.floor(session.requiredSeconds || 22));

  const [stage, setStage] = useState<ModalStage>('playing');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [adsOpened, setAdsOpened] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');

  const timerRef = useRef<number | null>(null);
  const pollRef = useRef<number | null>(null);
  const startedAtMsRef = useRef<number>(Date.now());
  const autoClaimTriggeredRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const claimKey = useCallback(async () => {
    setStage('claiming');
    try {
      const res = await fetchWithTimeout(
        '/api/keys/claim',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: session.sessionId,
            nonce: session.nonce,
            planId: session.planId,
            deviceId: deviceId || session.deviceId,
            session: session.workerSession,
          }),
        },
        15000
      );
      const parsed = await parseJsonSafely<ServerClaimedKeyResponse & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || !parsed.data.key) {
        setStage('error');
        setErrorMessage(parsed.data?.error || parsed.error || 'কি তৈরি করা যায়নি, আবার চেষ্টা করুন');
        return;
      }

      // Persist verified key record in background so popup opens instantly
      void recordIssuedKeyInFirestore(parsed.data).catch((fsErr) => {
        console.error('Failed to record key in Firestore:', fsErr);
      });

      onKeyIssued(parsed.data);
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      setStage('error');
      setErrorMessage(
        isTimeout
          ? 'সার্ভারের উত্তর আসতে বেশি সময় লেগেছে। আবার চেষ্টা করুন।'
          : 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে। আবার চেষ্টা করুন।'
      );
    }
  }, [deviceId, onKeyIssued, session.deviceId, session.nonce, session.planId, session.sessionId, session.workerSession]);

  const verifyCompletion = useCallback(
    async (fromPoll = false) => {
      if (!fromPoll) setStage('verifying');
      try {
        const res = await fetchWithTimeout(
          '/api/ads/verify-completion',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: session.sessionId,
              nonce: session.nonce,
              planId: session.planId,
              deviceId: deviceId || session.deviceId,
            }),
          },
          12000
        );
        const parsed = await parseJsonSafely<{
          verified?: boolean;
          waitingForWebhook?: boolean;
          error?: string;
        }>(res);

        if (res.status === 202 && parsed.data?.waitingForWebhook) {
          setStage('waiting_webhook');
          return;
        }
        if (!parsed.ok || !parsed.data?.verified) {
          clearTimers();
          setStage('error');
          setErrorMessage(
            parsed.data?.error || parsed.error || 'বিজ্ঞাপন সম্পূর্ণ হওয়া যাচাই করা যায়নি।'
          );
          return;
        }
        clearTimers();
        await claimKey();
      } catch {
        if (!fromPoll) {
          setStage('error');
          setErrorMessage('সার্ভারে যাচাই করা যায়নি। আবার চেষ্টা করুন।');
        }
      }
    },
    [claimKey, clearTimers, deviceId, session.deviceId, session.nonce, session.planId, session.sessionId]
  );

  useEffect(() => {
    startedAtMsRef.current = Date.now();
    timerRef.current = window.setInterval(() => {
      const diffSec = (Date.now() - startedAtMsRef.current) / 1000;
      if (diffSec >= requiredSeconds) {
        setElapsedSec(requiredSeconds);
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
      } else {
        setElapsedSec(diffSec);
      }
    }, 200);

    return () => clearTimers();
  }, [clearTimers, requiredSeconds]);

  // Trigger verification & claim ONLY when both minimum 20s+ wait AND required Smartlink views finish
  useEffect(() => {
    if (stage !== 'playing' || autoClaimTriggeredRef.current) return;
    const timerDone = elapsedSec >= requiredSeconds;
    const adsDone = requiredViews === 0 || adsOpened >= requiredViews;
    if (timerDone && adsDone) {
      autoClaimTriggeredRef.current = true;
      void verifyCompletion(false);
    }
  }, [adsOpened, elapsedSec, requiredSeconds, requiredViews, stage, verifyCompletion]);

  useEffect(() => {
    if (stage !== 'waiting_webhook') return;
    pollRef.current = window.setInterval(() => {
      void verifyCompletion(true);
    }, 3000);
    return () => {
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [stage, verifyCompletion]);

  const handleSmartlinkClick = () => {
    setAdsOpened((prev) => prev + 1);
  };

  const remainingSec = Math.max(0, Math.ceil(requiredSeconds - elapsedSec));
  const progressPct = Math.min(
    100,
    Math.max(0, (elapsedSec / Math.max(1, requiredSeconds)) * 100)
  );
  const viewsRemaining = Math.max(0, requiredViews - adsOpened);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="charcoal-surface-strong animate-modal-in max-h-[92vh] w-full max-w-sm overflow-y-auto rounded-2xl p-5 shadow-2xl sm:p-6">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <div>
            <h2 className="text-lg font-bold text-white">বিজ্ঞাপন যাচাই</h2>
            <p className="text-xs text-zinc-400">{session.planLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:bg-white/5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="pt-4">
          {stage === 'playing' && (
            <div className="space-y-4 text-center">
              <div className="rounded-xl border border-white/10 bg-[#0B0D12] p-4 shadow-inner shadow-black/40 space-y-2">
                <p className="text-sm font-medium text-zinc-300">
                  {safeSmartlink
                    ? `বিজ্ঞাপন দেখুন ও সময় শেষ হলেই কি তৈরি হবে`
                    : session.providerLabel || 'অনুমোদিত রিওয়ার্ডেড বিজ্ঞাপন'}
                </p>
                <p className="font-mono text-2xl font-bold tabular-nums text-amber-300">
                  {remainingSec > 0 ? `${toBengaliDigits(remainingSec)} সেকেন্ড` : 'সময় সম্পন্ন!'}
                </p>
                {requiredViews > 0 && (
                  <p className="text-xs font-semibold text-zinc-300">
                    বিজ্ঞাপন সম্পন্ন: {toBengaliDigits(Math.min(adsOpened, requiredViews))} /{' '}
                    {toBengaliDigits(requiredViews)}
                  </p>
                )}
                <p className="text-[11px] text-zinc-400">
                  {viewsRemaining > 0
                    ? `কি পেতে আরও ${toBengaliDigits(viewsRemaining)}বার নিচের বাটনে বিজ্ঞাপন দেখুন।`
                    : 'অপেক্ষা শেষ হলেই স্বয়ংক্রিয়ভাবে কি তৈরি হবে।'}
                </p>
              </div>

              <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800/90 shadow-inner">
                <div
                  className="h-full w-full origin-left rounded-full bg-gradient-to-r from-amber-400 via-emerald-400 to-rose-400 transition-transform duration-150 ease-out"
                  style={{ transform: `scaleX(${Math.max(0.01, progressPct / 100)})` }}
                />
              </div>

              {safeSmartlink && viewsRemaining > 0 && (
                <a
                  href={safeSmartlink}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleSmartlinkClick}
                  className="btn-3d btn-3d-emerald inline-flex w-full items-center justify-center gap-2 px-5 py-3 text-sm font-bold"
                >
                  <ExternalLink className="h-4 w-4 shrink-0" />
                  <span>
                    বিজ্ঞাপন দেখুন ({toBengaliDigits(adsOpened + 1)}/{toBengaliDigits(requiredViews)})
                  </span>
                </a>
              )}

              {bannerEnabled && bannerCode.trim() && (
                <div className="pt-1">
                  <AdsterraSlot
                    enabled={bannerEnabled}
                    code={bannerCode}
                    slotLabel="Modal Banner 300x250"
                    minHeightPx={250}
                    variant="banner300x250"
                  />
                </div>
              )}
            </div>
          )}

          {stage === 'waiting_webhook' && (
            <div className="py-6 text-center">
              <Loader2 className="mx-auto h-9 w-9 animate-spin text-amber-300" />
              <p className="mt-3 text-sm font-medium text-white">সার্ভার নিশ্চিতকরণের অপেক্ষায়...</p>
            </div>
          )}

          {(stage === 'verifying' || stage === 'claiming') && (
            <div className="flex flex-col items-center py-6 text-center">
              <div className="relative flex h-20 w-20 items-center justify-center">
                <svg
                  className="animate-forge-spin absolute inset-0 h-20 w-20"
                  viewBox="0 0 80 80"
                  fill="none"
                >
                  <circle
                    cx="40"
                    cy="40"
                    r="35"
                    stroke="rgba(56,189,248,0.2)"
                    strokeWidth="2"
                  />
                  <circle
                    cx="40"
                    cy="40"
                    r="35"
                    stroke="#38BDF8"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeDasharray="48 72 24 76"
                  />
                </svg>
                <svg
                  className="animate-forge-spin-reverse absolute inset-1.5 h-[68px] w-[68px]"
                  viewBox="0 0 68 68"
                  fill="none"
                >
                  <circle
                    cx="34"
                    cy="34"
                    r="27"
                    stroke="#34D399"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray="22 20 30 22"
                  />
                </svg>
                <CheckCircle2 className="relative h-7 w-7 text-emerald-300" aria-hidden="true" />
              </div>
              <p className="mt-4 text-sm font-semibold text-white">
                {stage === 'verifying' ? 'যাচাই হচ্ছে...' : 'কি তৈরি হচ্ছে...'}
              </p>
            </div>
          )}

          {stage === 'error' && (
            <div className="space-y-4 py-3 text-center">
              <AlertTriangle className="mx-auto h-9 w-9 text-rose-400" />
              <p className="text-sm text-zinc-200">{errorMessage}</p>
              <button
                type="button"
                onClick={onClose}
                className="btn-3d btn-3d-gold inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold"
              >
                <RefreshCw className="h-4 w-4" />
                <span>বন্ধ করে আবার চেষ্টা করুন</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
