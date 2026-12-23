import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  PlugZap,
  ShieldCheck,
  KeyRound,
  RefreshCw,
} from 'lucide-react';
import type { WorkerStatusResponse } from '../../types/app.ts';
import { toBengaliDigits } from '../../utils/bengali.ts';
import { parseJsonSafely } from '../../utils/apiClient.ts';

interface AdminWorkerTabProps {
  adminFetch: (url: string, options?: RequestInit) => Promise<Response>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onStatusChange?: (connected: boolean) => void;
}

interface TestResult {
  ok: boolean;
  count?: number;
  error?: string;
}

export function AdminWorkerTab({
  adminFetch,
  onNotify,
  onStatusChange,
}: AdminWorkerTabProps) {
  const [status, setStatus] = useState<WorkerStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError('');
    try {
      const res = await adminFetch('/api/admin/worker/status');
      const parsed = await parseJsonSafely<WorkerStatusResponse & { error?: string }>(res);
      if (!parsed.ok || !parsed.data || typeof parsed.data.hasUrl !== 'boolean') {
        const errText =
          parsed.data?.error ||
          parsed.error ||
          `সার্ভার অবস্থা জানা যায়নি (HTTP ${res.status})। আবার চেষ্টা করুন।`;
        setStatusError(errText);
        setStatus(null);
        onStatusChange?.(false);
        return;
      }
      setStatus(parsed.data);
      onStatusChange?.(Boolean(parsed.data.connected));
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      setStatusError(
        isTimeout
          ? 'সার্ভারের উত্তর আসতে বেশি সময় লেগেছে (Timeout)। আবার চেষ্টা করুন।'
          : 'সার্ভারের সাথে সংযোগ করা যায়নি। Netlify Functions চালু আছে কিনা যাচাই করুন।'
      );
      setStatus(null);
      onStatusChange?.(false);
    } finally {
      setLoadingStatus(false);
    }
  }, [adminFetch, onStatusChange]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await adminFetch('/api/admin/worker/test', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const parsed = await parseJsonSafely<{
        ok?: boolean;
        connected?: boolean;
        count?: number;
        error?: string;
      }>(res);
      if (!parsed.ok || !parsed.data?.ok) {
        const errText =
          parsed.data?.error || parsed.error || 'Worker সংযোগ পরীক্ষা ব্যর্থ হয়েছে।';
        setTestResult({ ok: false, error: errText });
        onStatusChange?.(false);
        onNotify(errText, 'error');
        return;
      }
      setTestResult({ ok: true, count: Number(parsed.data.count || 0) });
      onStatusChange?.(true);
      onNotify('Cloudflare Worker সংযোগ সফল হয়েছে।', 'success');
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      const msg = isTimeout
        ? 'সার্ভারের উত্তর আসতে বেশি সময় লেগেছে (Timeout)।'
        : 'সার্ভারের সাথে সংযোগ করা যায়নি।';
      setTestResult({ ok: false, error: msg });
      onNotify(msg, 'error');
    } finally {
      setTesting(false);
    }
  };

  const secretItems = status
    ? [
        { name: 'WORKER_URL', ready: status.hasUrl },
        { name: 'SITE_SECRET', ready: status.hasSiteSecret },
        { name: 'ADMIN_TOKEN', ready: status.hasAdminToken },
      ]
    : [];

  return (
    <div className="space-y-5">
      {/* Connection Status Card */}
      <div className="charcoal-surface rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-white">Cloudflare Worker সংযোগ অবস্থা</h3>
          <p className="mt-1 text-xs text-zinc-400">
            সব অনুরোধ শুধুমাত্র সার্ভার থেকে POST + JSON আকারে পাঠানো হয়। কোনো গোপন মান ব্রাউজারে আসে না।
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold ${
            status?.connected
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
          }`}
        >
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              status?.connected ? 'bg-emerald-400' : 'bg-rose-400'
            }`}
          />
          <span>
            {loadingStatus ? 'যাচাই হচ্ছে...' : status?.connected ? 'সংযুক্ত' : 'সংযুক্ত নয়'}
          </span>
        </span>
      </div>

      {/* Required Secrets Checklist */}
      <div className="charcoal-surface rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-amber-400" />
            <h3 className="text-base font-semibold text-white">সার্ভার Secrets অবস্থা</h3>
          </div>
          <button
            type="button"
            disabled={loadingStatus}
            onClick={() => void loadStatus()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
            রিফ্রেশ
          </button>
        </div>

        <p className="text-xs text-zinc-400">
          Netlify-এর <strong>Environment variables</strong> (বা সার্ভার Secrets) প্যানেলে নিচের ৩টি মান যোগ করুন। কোড বা ব্রাউজারে কোনো Secret রাখা হয় না।
        </p>

        {loadingStatus ? (
          <div className="flex items-center gap-2 py-3 text-sm text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
            <span>অবস্থা লোড হচ্ছে...</span>
          </div>
        ) : statusError ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm text-rose-100">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            <div className="space-y-1">
              <p className="font-semibold">{statusError}</p>
              <button
                type="button"
                onClick={() => void loadStatus()}
                className="text-xs font-semibold text-amber-300 underline hover:text-amber-200"
              >
                আবার চেষ্টা করুন
              </button>
            </div>
          </div>
        ) : status ? (
          <div className="grid gap-3 sm:grid-cols-3">
            {secretItems.map((item) => (
              <div
                key={item.name}
                className={`flex items-center justify-between rounded-xl border px-3.5 py-3 ${
                  item.ready
                    ? 'border-emerald-500/35 bg-emerald-500/10'
                    : 'border-rose-500/35 bg-rose-500/10'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <KeyRound
                    className={`h-4 w-4 shrink-0 ${item.ready ? 'text-emerald-400' : 'text-rose-400'}`}
                  />
                  <span className="truncate font-mono text-xs font-semibold text-white">
                    {item.name}
                  </span>
                </div>
                <span
                  className={`text-xs font-semibold shrink-0 ${
                    item.ready ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {item.ready ? 'সেট করা আছে' : 'বাকি আছে'}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        <div className="pt-2">
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTest()}
            className="btn-3d btn-3d-gold inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold disabled:opacity-60"
          >
            {testing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <PlugZap className="h-4 w-4" />
            )}
            <span>{testing ? 'পরীক্ষা চলছে...' : 'Test (/admin/list)'}</span>
          </button>
        </div>

        {testResult && (
          <div
            className={`rounded-xl border p-4 text-sm ${
              testResult.ok
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
                : 'border-rose-500/35 bg-rose-500/10 text-rose-100'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {testResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
              ) : (
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
              )}
              <div>
                <p className="font-semibold">
                  {testResult.ok
                    ? `সংযুক্ত — Worker থেকে মোট ${toBengaliDigits(testResult.count ?? 0)}টি কি পাওয়া গেছে।`
                    : testResult.error || 'সংযোগ পরীক্ষা ব্যর্থ হয়েছে।'}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
