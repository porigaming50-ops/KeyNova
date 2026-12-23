import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  RefreshCw,
  Copy,
  Check,
  Ban,
  Loader2,
  AlertCircle,
  Trash2,
} from 'lucide-react';
import type { DurationUnit, IssuedKeyDoc, WorkerKeyItem } from '../../types/app.ts';
import { deleteKeyInFirestore, durationToSeconds } from '../../services/firestoreService.ts';
import { formatDateTimeBn, toBengaliDigits } from '../../utils/bengali.ts';
import { parseJsonSafely } from '../../utils/apiClient.ts';

interface AdminWorkerKeysTabProps {
  firestoreKeys: IssuedKeyDoc[];
  adminFetch: (url: string, options?: RequestInit) => Promise<Response>;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

function formatExpiry(item: WorkerKeyItem): string {
  const raw = item.expiresAt ?? item.expires_at ?? item.exp;
  if (raw === undefined || raw === null || raw === '') return '—';
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    return formatDateTimeBn(new Date(ms).toISOString());
  }
  if (typeof raw === 'string') {
    const dt = new Date(raw);
    if (!Number.isNaN(dt.getTime())) {
      return formatDateTimeBn(dt.toISOString());
    }
    return raw;
  }
  return '—';
}

function getItemHint(item: WorkerKeyItem): string {
  if (typeof item.hint === 'string' && item.hint.trim()) return item.hint.trim();
  if (typeof item.key === 'string' && item.key.trim()) return item.key.trim().slice(-8);
  return '';
}

function isItemRevoked(item: WorkerKeyItem): boolean {
  if (item.revoked === true) return true;
  if (typeof item.status === 'string' && item.status.toLowerCase() === 'revoked') return true;
  return false;
}

export function AdminWorkerKeysTab({
  firestoreKeys,
  adminFetch,
  onNotify,
}: AdminWorkerKeysTabProps) {
  const [items, setItems] = useState<WorkerKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [revokingHint, setRevokingHint] = useState<string | null>(null);

  // Free key creator
  const [durationValue, setDurationValue] = useState(2);
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('hour');
  const [creating, setCreating] = useState(false);
  const [createdKey, setCreatedKey] = useState<{ key: string; expiresAt: string } | null>(null);
  const [copiedNew, setCopiedNew] = useState(false);

  // Optional legacy Firestore demo cleanup
  const [purgingDemo, setPurgingDemo] = useState(false);
  const legacyDemoKeys = useMemo(
    () => firestoreKeys.filter((k) => k.isLegacyDemo),
    [firestoreKeys]
  );

  const loadList = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await adminFetch('/api/admin/worker/list', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const parsed = await parseJsonSafely<{
        ok?: boolean;
        items?: WorkerKeyItem[];
        error?: string;
      }>(res);
      if (!parsed.ok || !parsed.data?.ok) {
        setItems([]);
        setErrorMsg(parsed.data?.error || parsed.error || 'Worker থেকে কি তালিকা আনা যায়নি।');
        return;
      }
      setItems(Array.isArray(parsed.data.items) ? parsed.data.items : []);
    } catch (err) {
      setItems([]);
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      setErrorMsg(
        isTimeout
          ? 'সার্ভারের উত্তর আসতে বেশি সময় লেগেছে (Timeout)।'
          : 'সার্ভারের সাথে সংযোগ করা যায়নি।'
      );
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleCreateFreeKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreatedKey(null);
    setErrorMsg('');
    const seconds = durationToSeconds(durationValue, durationUnit);
    try {
      const res = await adminFetch('/api/admin/worker/key', {
        method: 'POST',
        body: JSON.stringify({ seconds }),
      });
      const parsed = await parseJsonSafely<{
        ok?: boolean;
        key?: string;
        expiresAt?: string;
        error?: string;
      }>(res);
      if (!parsed.ok || !parsed.data?.ok || !parsed.data.key) {
        const msg = parsed.data?.error || parsed.error || 'ফ্রি কি তৈরি করা যায়নি।';
        setErrorMsg(msg);
        onNotify(msg, 'error');
        return;
      }
      setCreatedKey({
        key: parsed.data.key,
        expiresAt: parsed.data.expiresAt || new Date(Date.now() + seconds * 1000).toISOString(),
      });
      onNotify('নতুন ফ্রি কি Worker থেকে তৈরি হয়েছে।', 'success');
      void loadList();
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      onNotify(
        isTimeout ? 'সার্ভারের উত্তর আসতে বেশি সময় লেগেছে।' : 'সার্ভারের সাথে সংযোগ করা যায়নি।',
        'error'
      );
    } finally {
      setCreating(false);
    }
  };

  const handleCopyNew = async () => {
    if (!createdKey) return;
    try {
      await navigator.clipboard.writeText(createdKey.key);
      setCopiedNew(true);
      window.setTimeout(() => setCopiedNew(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleRevoke = async (hint: string) => {
    if (!hint) return;
    setRevokingHint(hint);
    try {
      const res = await adminFetch('/api/admin/worker/revoke', {
        method: 'POST',
        body: JSON.stringify({ hint }),
      });
      const parsed = await parseJsonSafely<{ ok?: boolean; error?: string }>(res);
      if (!parsed.ok || !parsed.data?.ok) {
        onNotify(parsed.data?.error || parsed.error || 'কি বাতিল করা যায়নি।', 'error');
        return;
      }
      onNotify('কি-টি Worker থেকে বাতিল করা হয়েছে।', 'success');
      await loadList();
    } catch {
      onNotify('সার্ভারের সাথে সংযোগ করা যায়নি।', 'error');
    } finally {
      setRevokingHint(null);
    }
  };

  const handlePurgeLegacyDemo = async () => {
    if (!legacyDemoKeys.length) return;
    setPurgingDemo(true);
    try {
      await Promise.all(legacyDemoKeys.map((k) => deleteKeyInFirestore(k.id)));
      onNotify(`${toBengaliDigits(legacyDemoKeys.length)}টি পুরানো ডেমো কি মুছে ফেলা হয়েছে।`, 'success');
    } catch {
      onNotify('পুরানো ডেমো কি মুছতে সমস্যা হয়েছে।', 'error');
    } finally {
      setPurgingDemo(false);
    }
  };

  return (
    <div className="space-y-5">
      {legacyDemoKeys.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
          <span>
            Firestore-এ আগে তৈরি {toBengaliDigits(legacyDemoKeys.length)}টি পুরানো ডেমো কি পাওয়া গেছে।
          </span>
          <button
            type="button"
            disabled={purgingDemo}
            onClick={() => void handlePurgeLegacyDemo()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/30 disabled:opacity-60"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{purgingDemo ? 'মুছে ফেলা হচ্ছে...' : 'সব ডেমো কি মুছে দিন'}</span>
          </button>
        </div>
      )}

      {/* Free Key Generator (/admin/key) */}
      <form
        onSubmit={(e) => void handleCreateFreeKey(e)}
        className="charcoal-surface rounded-2xl p-5 space-y-4"
      >
        <div>
          <h3 className="text-base font-semibold text-white">ফ্রি কি তৈরি করুন (/admin/key)</h3>
          <p className="mt-1 text-xs text-zinc-400">
            সরাসরি আপনার Cloudflare Worker থেকে নির্ধারিত মেয়াদের একটি ফ্রি কি তৈরি করুন।
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="w-28">
            <label className="block text-xs text-zinc-300 mb-1">সময়ের মান</label>
            <input
              type="number"
              min={1}
              max={10000}
              required
              value={durationValue}
              onChange={(e) => setDurationValue(Math.max(1, Number(e.target.value) || 1))}
              className="w-full rounded-xl border border-white/15 bg-[#101014] px-3 py-2.5 text-sm text-white tabular-nums"
            />
          </div>

          <div className="w-32">
            <label className="block text-xs text-zinc-300 mb-1">একক</label>
            <select
              value={durationUnit}
              onChange={(e) => setDurationUnit(e.target.value as DurationUnit)}
              className="w-full rounded-xl border border-white/15 bg-[#101014] px-3 py-2.5 text-sm text-white"
            >
              <option value="minute">মিনিট</option>
              <option value="hour">ঘণ্টা</option>
              <option value="day">দিন</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="btn-3d btn-3d-emerald inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold disabled:opacity-60"
          >
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            <span>{creating ? 'তৈরি হচ্ছে...' : 'ফ্রি কি তৈরি করুন'}</span>
          </button>
        </div>

        {createdKey && (
          <div className="flex flex-col gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs text-emerald-200">নতুন তৈরি কি</p>
              <code className="mt-0.5 block break-all font-mono text-base font-bold text-amber-300 select-all">
                {createdKey.key}
              </code>
              <p className="mt-1 text-[11px] text-zinc-300">
                মেয়াদ শেষ: {formatDateTimeBn(createdKey.expiresAt)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyNew()}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-4 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
            >
              {copiedNew ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              <span>{copiedNew ? 'কপি হয়েছে' : 'কপি করুন'}</span>
            </button>
          </div>
        )}
      </form>

      {/* Error Bar */}
      {errorMsg && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Worker Keys Table (/admin/list + /admin/revoke) */}
      <div className="charcoal-surface overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <h3 className="text-sm font-semibold text-white">
            Worker কি তালিকা ({toBengaliDigits(items.length)})
          </h3>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadList()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            রিফ্রেশ
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead>
              <tr className="border-b border-white/10 bg-[#141418] text-xs text-zinc-400">
                <th className="px-4 py-3 font-medium">Hint / কি</th>
                <th className="px-4 py-3 font-medium">বাটন</th>
                <th className="px-4 py-3 font-medium">অবস্থা</th>
                <th className="px-4 py-3 font-medium">মেয়াদ শেষ</th>
                <th className="px-4 py-3 text-right font-medium">অ্যাকশন</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-zinc-400">
                    তালিকা লোড হচ্ছে...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-zinc-500">
                    কোনো কি পাওয়া যায়নি।
                  </td>
                </tr>
              ) : (
                items.map((item, idx) => {
                  const hint = getItemHint(item);
                  const revoked = isItemRevoked(item);
                  const rowKey = hint || String(idx);
                  return (
                    <tr key={rowKey} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3 font-mono text-xs text-amber-300">
                        {hint || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-300">
                        {typeof item.buttonId === 'string' && item.buttonId ? item.buttonId : 'ফ্রি কি'}
                      </td>
                      <td
                        className={`px-4 py-3 text-xs font-semibold ${
                          revoked ? 'text-rose-400' : 'text-emerald-400'
                        }`}
                      >
                        {revoked ? 'বাতিল' : 'সক্রিয়'}
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-400">{formatExpiry(item)}</td>
                      <td className="px-4 py-3 text-right">
                        {!revoked && hint ? (
                          <button
                            type="button"
                            disabled={revokingHint === hint}
                            onClick={() => void handleRevoke(hint)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                          >
                            {revokingHint === hint ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Ban className="h-3.5 w-3.5" />
                            )}
                            <span>বাতিল</span>
                          </button>
                        ) : (
                          <span className="text-xs text-zinc-500">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
