import { useEffect, useRef, useState, useCallback } from 'react';
import { X, Loader2, AlertTriangle, RefreshCw, CheckCircle2 } from 'lucide-react';
import type { ServerClaimedKeyResponse, ServerSessionStartResponse } from '../types/app.ts';
import { recordIssuedKeyInFirestore } from '../services/firestoreService.ts';
import { toBengaliDigits } from '../utils/bengali.ts';
import { fetchWithTimeout, parseJsonSafely } from '../utils/apiClient.ts';

interface RewardedAdModalProps {
  session: ServerSessionStartResponse;
  onClose: () => void;
  onKeyIssued: (data: ServerClaimedKeyResponse) => void;
}

type ModalStage = 'playing' | 'waiting_webhook' | 'verifying' | 'claiming' | 'error';

export function RewardedAdModal({ session, onClose, onKeyIssued }: RewardedAdModalProps) {
  const [stage, setStage] = useState<ModalStage>('playing');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');

  const timerRef = useRef<number | null>(null);
  const pollRef = useRef<number | null>(null);
  const startedAtMsRef = useRef<number>(Date.now());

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
  }, [onKeyIssued, session.nonce, session.sessionId, session.workerSession]);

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
    [claimKey, clearTimers, session.nonce, session.sessionId]
  );

  useEffect(() => {
    startedAtMsRef.current = Date.now();
    timerRef.current = window.setInterval(() => {
      const diffSec = (Date.now() - startedAtMsRef.current) / 1000;
      if (diffSec >= session.requiredSeconds) {
        setElapsedSec(session.requiredSeconds);
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        void verifyCompletion(false);
      } else {
        setElapsedSec(diffSec);
      }
    }, 150);

    return () => clearTimers();
  }, [clearTimers, session.requiredSeconds, verifyCompletion]);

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

  const remainingSec = Math.max(0, Math.ceil(session.requiredSeconds - elapsedSec));
  const progressPct = Math.min(
    100,
    Math.max(0, (elapsedSec / Math.max(1, session.requiredSeconds)) * 100)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="charcoal-surface-strong animate-modal-in w-full max-w-sm rounded-2xl p-6 shadow-2xl">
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

        <div className="pt-5">
          {stage === 'playing' && (
            <div className="space-y-4 text-center">
              <div className="rounded-xl border border-white/10 bg-[#111113] p-5">
                <p className="text-sm font-medium text-zinc-300">
                  {session.providerLabel || 'অনুমোদিত রিওয়ার্ডেড বিজ্ঞাপন'}
                </p>
                <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-300">
                  {toBengaliDigits(remainingSec)} সেকেন্ড
                </p>
                <p className="mt-1 text-xs text-zinc-500">শেষ হলেই কি তৈরি হবে</p>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 via-emerald-400 to-rose-400 transition-[width] duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {stage === 'waiting_webhook' && (
            <div className="py-6 text-center">
              <Loader2 className="mx-auto h-9 w-9 animate-spin text-amber-300" />
              <p className="mt-3 text-sm font-medium text-white">সার্ভার নিশ্চিতকরণের অপেক্ষায়...</p>
            </div>
          )}

          {(stage === 'verifying' || stage === 'claiming') && (
            <div className="py-6 text-center">
              <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-400" />
              <p className="mt-3 text-sm font-semibold text-white">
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
