import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  LogOut,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ShieldAlert,
} from 'lucide-react';
import { ADMIN_EMAIL } from '../firebase.ts';
import { useFirebase } from '../context/FirebaseContext.tsx';
import {
  readCachedAllPlans,
  subscribeAdminKeys,
  subscribeAllPlans,
} from '../services/firestoreService.ts';
import type { IssuedKeyDoc, PlanDoc, PublicSettingsDoc } from '../types/app.ts';
import { fetchWithTimeout, parseJsonSafely } from '../utils/apiClient.ts';
import { AdminPlansFirestoreTab } from './admin/AdminPlansFirestoreTab.tsx';
import { AdminSettingsFirestoreTab } from './admin/AdminSettingsFirestoreTab.tsx';
import { AdminWorkerKeysTab } from './admin/AdminWorkerKeysTab.tsx';
import { AdminWorkerTab } from './admin/AdminWorkerTab.tsx';
import { AdminAdsTab } from './admin/AdminAdsTab.tsx';
import { toBengaliDigits } from '../utils/bengali.ts';

interface AdminPageProps {
  settings: PublicSettingsDoc;
  onNavigate: (path: string) => void;
}

type AdminTab = 'plans' | 'ads_slots' | 'api' | 'rewarded' | 'keys';

const TABS: Array<{ id: AdminTab; num: number; label: string; hint: string }> = [
  {
    id: 'plans',
    num: 1,
    label: 'বাটন, VPLink ও সীমা',
    hint: 'প্রতি বাটনে দৈনিক সীমা, নিজস্ব গন্তব্য লিংক কপি ও VPLink সেট করুন।',
  },
  {
    id: 'ads_slots',
    num: 2,
    label: 'অ্যাড কোড ও সাইট নাম',
    hint: 'Social Bar, Banner 300x250, Native Banner, Popunder, Smartlink ও প্রতি কি-তে অ্যাড সংখ্যা নিয়ন্ত্রণ করুন।',
  },
  {
    id: 'api',
    num: 3,
    label: 'Worker ও Test',
    hint: 'Cloudflare Worker সংযোগ অবস্থা দেখুন এবং /admin/list দিয়ে সংযোগ পরীক্ষা করুন।',
  },
  {
    id: 'rewarded',
    num: 4,
    label: 'Rewarded Ad সেটিংস',
    hint: 'কোনো বাটনে VPLink খালি থাকলে এই অনুমোদিত Rewarded Ad চলবে।',
  },
  {
    id: 'keys',
    num: 5,
    label: 'ফ্রি কি ও তালিকা',
    hint: 'Worker থেকে ফ্রি কি তৈরি করুন, সব কি দেখুন এবং বাতিল করুন।',
  },
];

export function AdminPage({ settings, onNavigate }: AdminPageProps) {
  const { user, authReady, isAdmin, signInWithGoogle, signOutAdmin, getIdToken } = useFirebase();
  const [activeTab, setActiveTab] = useState<AdminTab>('plans');
  const [plans, setPlans] = useState<PlanDoc[]>(() => readCachedAllPlans() ?? []);
  const [keys, setKeys] = useState<IssuedKeyDoc[]>([]);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const [apiConnected, setApiConnected] = useState<boolean | null>(null);
  const [plansLoadedFromServer, setPlansLoadedFromServer] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const autoSyncedRef = useRef(false);

  const notify = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  const adminFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const doRequest = async (forceRefresh: boolean) => {
        const headers = new Headers(options.headers);
        const idToken = await getIdToken(forceRefresh);
        if (idToken) {
          headers.set('Authorization', `Bearer ${idToken}`);
        }
        if (options.body && !headers.has('Content-Type')) {
          headers.set('Content-Type', 'application/json');
        }
        return fetchWithTimeout(url, { ...options, headers }, 15000);
      };
      const first = await doRequest(false);
      if (first.status === 401) {
        return doRequest(true);
      }
      return first;
    },
    [getIdToken]
  );

  useEffect(() => {
    document.title = `অ্যাডমিন — ${settings.siteName}`;
  }, [settings.siteName]);

  // Live Firestore subscriptions & API connection status (strictly gated on authReady && isAdmin)
  useEffect(() => {
    if (!authReady || !isAdmin) return;
    const unsubPlans = subscribeAllPlans(
      (livePlans) => {
        setPlans(livePlans);
        setPlansLoadedFromServer(true);
      },
      () => {
        notify('Firestore থেকে বাটন পড়তে সমস্যা হয়েছে।', 'error');
      }
    );
    const unsubKeys = subscribeAdminKeys(setKeys, () => {
      notify('Firestore থেকে কি তালিকা পড়তে সমস্যা হয়েছে।', 'error');
    });
    void (async () => {
      try {
        const res = await adminFetch('/api/admin/worker/status');
        const parsed = await parseJsonSafely<{ connected?: boolean }>(res);
        if (parsed.ok && parsed.data) {
          setApiConnected(Boolean(parsed.data.connected));
        } else {
          setApiConnected(false);
        }
      } catch {
        setApiConnected(false);
      }
    })();
    return () => {
      unsubPlans();
      unsubKeys();
    };
  }, [authReady, isAdmin, adminFetch, notify]);

  // One-time automatic sync of live Firestore plans to Cloudflare Worker when connected
  useEffect(() => {
    if (!isAdmin || !apiConnected || !plansLoadedFromServer || plans.length === 0 || autoSyncedRef.current) return;
    autoSyncedRef.current = true;
    void (async () => {
      try {
        const res = await adminFetch('/api/admin/worker/buttons/sync-all', {
          method: 'POST',
          body: JSON.stringify({
            buttons: plans.map((p) => ({
              id: p.id,
              seconds: p.durationSeconds,
              dailyTotal: p.dailyTotalLimit,
              dailyDevice: p.dailyUserLimit,
              active: p.isPublished,
            })),
          }),
        });
        const parsed = await parseJsonSafely<{
          ok?: boolean;
          synced?: number;
          failed?: number;
          errors?: string[];
          error?: string;
        }>(res);
        if (!parsed.ok || !parsed.data) {
          notify(
            parsed.data?.error || parsed.error || 'Worker-এ বাটন স্বয়ংক্রিয় সিঙ্ক ব্যর্থ হয়েছে।',
            'error'
          );
          return;
        }
        if ((parsed.data.failed ?? 0) > 0) {
          notify(
            `${toBengaliDigits(parsed.data.synced ?? 0)}টি সিঙ্ক হয়েছে, ${toBengaliDigits(parsed.data.failed ?? 0)}টি ব্যর্থ। ${parsed.data.errors?.[0] || ''}`,
            'error'
          );
        } else if ((parsed.data.synced ?? 0) > 0) {
          notify(`মোট ${toBengaliDigits(parsed.data.synced ?? 0)}টি বাটন Worker-এ সিঙ্ক হয়েছে।`, 'success');
        }
      } catch {
        notify('Worker-এ বাটন স্বয়ংক্রিয় সিঙ্ক করা যায়নি। "সব বাটন Worker-এ সিঙ্ক করুন" চাপুন।', 'error');
      }
    })();
  }, [isAdmin, apiConnected, plansLoadedFromServer, plans, adminFetch, notify]);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google লগইন সম্পন্ন করা যায়নি। পপআপ অনুমতি দিন।'
      );
    } finally {
      setSigningIn(false);
    }
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#111113] text-zinc-300">
        <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
      </div>
    );
  }

  // Strictly restrict Admin Panel to verified owner Google account
  if (!user || !isAdmin) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#111113] px-4 py-12">
        <div className="w-full max-w-sm space-y-5">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" /> ফিরে যান
          </button>

          <div className="charcoal-surface-strong rounded-2xl p-6 space-y-5 shadow-2xl">
            <div>
              <h1 className="font-display text-2xl font-bold text-white">{settings.siteName}</h1>
              <p className="mt-1 text-sm text-zinc-400">গোপন অ্যাডমিন লগইন (শুধু অনুমোদিত Google অ্যাকাউন্ট)</p>
            </div>

            {user && !isAdmin && (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs text-rose-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <div>
                  <p className="font-semibold">অনুমতি নেই</p>
                  <p className="mt-0.5">
                    {user.email} অনুমোদিত নয়। শুধুমাত্র <span className="font-mono">{ADMIN_EMAIL}</span> দিয়ে প্রবেশ করা যাবে।
                  </p>
                </div>
              </div>
            )}

            {authError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {authError}
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleGoogleSignIn()}
                className="btn-3d btn-3d-gold w-full px-4 py-3 text-sm font-bold disabled:opacity-60"
              >
                {signingIn ? 'লগইন হচ্ছে...' : 'Google দিয়ে অ্যাডমিন লগইন'}
              </button>

              {user && !isAdmin && (
                <button
                  type="button"
                  onClick={() => void signOutAdmin()}
                  className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-medium text-zinc-300 hover:bg-white/10"
                >
                  অন্য অ্যাকাউন্টে পরিবর্তন করুন (লগআউট)
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const currentTab = TABS.find((t) => t.id === activeTab) ?? TABS[0];

  return (
    <div className="min-h-screen bg-[#111113] text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#141417]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <h1 className="font-display truncate text-lg font-bold text-white">
              {settings.siteName} · অ্যাডমিন
            </h1>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-zinc-400">
              <span className="truncate">{user.email}</span>
              {apiConnected !== null && (
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    apiConnected ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      apiConnected ? 'bg-emerald-400' : 'bg-rose-400'
                    }`}
                  />
                  API: {apiConnected ? 'সংযুক্ত' : 'সংযুক্ত নয়'}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> সাইট
            </button>
            <button
              type="button"
              onClick={() => void signOutAdmin()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20"
            >
              <LogOut className="h-3.5 w-3.5" /> লগআউট
            </button>
          </div>
        </div>
      </header>

      {toast && (
        <div className="fixed bottom-5 right-5 left-5 sm:left-auto z-50 animate-modal-in">
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-medium shadow-2xl ${
              toast.type === 'success'
                ? 'border-emerald-500/40 bg-[#13261E] text-emerald-100'
                : 'border-rose-500/40 bg-[#2B141A] text-rose-100'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span>{toast.msg}</span>
          </div>
        </div>
      )}

      <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 space-y-5">
        <nav className="flex gap-2 overflow-x-auto pb-1">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors sm:text-sm ${
                  active
                    ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                    : 'border-white/10 bg-[#18181B] text-zinc-400 hover:text-white'
                }`}
              >
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                    active ? 'bg-amber-400 text-[#111]' : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  {toBengaliDigits(tab.num)}
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="rounded-xl border border-white/10 bg-[#18181B] px-4 py-2.5 text-xs text-zinc-300 sm:text-sm">
          {toBengaliDigits(currentTab.num)}. {currentTab.hint}
        </div>

        <main className="min-w-0">
          {activeTab === 'plans' && (
            <AdminPlansFirestoreTab plans={plans} adminFetch={adminFetch} onNotify={notify} />
          )}
          {activeTab === 'ads_slots' && (
            <AdminSettingsFirestoreTab settings={settings} plans={plans} onNotify={notify} />
          )}
          {activeTab === 'api' && (
            <AdminWorkerTab
              adminFetch={adminFetch}
              onNotify={notify}
              onStatusChange={setApiConnected}
            />
          )}
          {activeTab === 'rewarded' && (
            <AdminAdsTab adminFetch={adminFetch} onNotify={notify} />
          )}
          {activeTab === 'keys' && (
            <AdminWorkerKeysTab
              firestoreKeys={keys}
              adminFetch={adminFetch}
              onNotify={notify}
            />
          )}
        </main>
      </div>
    </div>
  );
}
