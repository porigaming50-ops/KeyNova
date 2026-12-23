import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import type {
  PlanColorVariant,
  PlanDoc,
  PublicSettingsDoc,
  ServerClaimedKeyResponse,
  ServerSessionStartResponse,
} from '../types/app.ts';
import { recordIssuedKeyInFirestore } from '../services/firestoreService.ts';
import { fetchWithTimeout, parseJsonSafely } from '../utils/apiClient.ts';
import { AdsterraSlot } from './AdsterraSlot.tsx';
import { RewardedAdModal } from './RewardedAdModal.tsx';
import { KeyPopupModal } from './KeyPopupModal.tsx';

interface HomePageProps {
  settings: PublicSettingsDoc;
  plans: PlanDoc[];
  plansLoading: boolean;
  isReturnRoute: boolean;
  onNavigate: (path: string) => void;
}

const VPLINK_SESSION_KEY = 'aquakey_vplink_pending_session';
const DEVICE_ID_STORAGE_KEY = 'aquakey_device_id';
const TELEGRAM_BOT_FALLBACK_URL = 'https://t.me/OfficialSupportBD';
const SECRET_TAP_COUNT = 5;
const SECRET_TAP_WINDOW_MS = 3000;

function readInitialDeviceId(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = (params.get('device') || '').trim().slice(0, 128);
    if (fromUrl) {
      window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, fromUrl);
      window.sessionStorage.setItem(DEVICE_ID_STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    const fromLocal = (window.localStorage.getItem(DEVICE_ID_STORAGE_KEY) || '').trim().slice(0, 128);
    if (fromLocal) return fromLocal;
    return (window.sessionStorage.getItem(DEVICE_ID_STORAGE_KEY) || '').trim().slice(0, 128);
  } catch {
    return '';
  }
}

function getColorClass(variant: PlanColorVariant, index: number): string {
  if (variant === 'gold') return 'btn-3d-gold';
  if (variant === 'emerald') return 'btn-3d-emerald';
  if (variant === 'ruby') return 'btn-3d-ruby';
  return index % 3 === 0 ? 'btn-3d-gold' : index % 3 === 1 ? 'btn-3d-emerald' : 'btn-3d-ruby';
}

export function HomePage({
  settings,
  plans,
  plansLoading,
  isReturnRoute,
  onNavigate,
}: HomePageProps) {
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);
  const [rewardedSession, setRewardedSession] = useState<ServerSessionStartResponse | null>(null);
  const [issuedKey, setIssuedKey] = useState<ServerClaimedKeyResponse | null>(null);
  const [showKeyPopup, setShowKeyPopup] = useState(false);
  const [notice, setNotice] = useState<{ type: 'error' | 'info' | 'success'; text: string } | null>(null);
  const [verifyingReturn, setVerifyingReturn] = useState(false);
  const [apiConnected, setApiConnected] = useState<boolean | null>(null);
  const [deviceId, setDeviceId] = useState<string>(() => readInitialDeviceId());

  const tapTimestampsRef = useRef<number[]>([]);
  const returnHandledRef = useRef(false);

  useEffect(() => {
    const fromUrl = (new URLSearchParams(window.location.search).get('device') || '').trim().slice(0, 128);
    if (fromUrl) {
      setDeviceId(fromUrl);
      try {
        window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, fromUrl);
        window.sessionStorage.setItem(DEVICE_ID_STORAGE_KEY, fromUrl);
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    document.title = settings.siteName || 'AquaKey';
  }, [settings.siteName]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetchWithTimeout('/api/ads/public-config', {}, 6000);
        const parsed = await parseJsonSafely<{ apiConnected?: boolean }>(res);
        if (active && parsed.ok && parsed.data && typeof parsed.data.apiConnected === 'boolean') {
          setApiConnected(parsed.data.apiConnected);
        }
      } catch {
        // leave null
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Handle VPLink destination return (/return?plan=<planId>)
  useEffect(() => {
    if (!isReturnRoute || returnHandledRef.current) return;
    returnHandledRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const planId = params.get('plan') || '';

    let pending: { session?: string; sessionId: string; nonce: string; planId: string } | null = null;
    try {
      const raw = window.sessionStorage.getItem(VPLINK_SESSION_KEY);
      if (raw) {
        pending = JSON.parse(raw) as { session?: string; sessionId: string; nonce: string; planId: string };
      }
      // Immediately clear one-time token so refreshing cannot replay it
      window.sessionStorage.removeItem(VPLINK_SESSION_KEY);
    } catch {
      pending = null;
    }

    if (!pending || !pending.sessionId || !pending.nonce || !planId || pending.planId !== planId) {
      setNotice({
        type: 'error',
        text: 'সরাসরি লিংক খুলে বা রিফ্রেশ করে কি পাওয়া যাবে না। অনুগ্রহ করে বাটনে ক্লিক করে শুরু করুন।',
      });
      onNavigate('/');
      return;
    }

    setVerifyingReturn(true);
    void (async () => {
      try {
        const res = await fetchWithTimeout(
          '/api/sessions/verify-return',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: pending.sessionId,
              nonce: pending.nonce,
              planId,
              session: pending.session || '',
            }),
          },
          15000
        );
        const parsed = await parseJsonSafely<ServerClaimedKeyResponse & { error?: string }>(res);
        if (!parsed.ok || !parsed.data || !parsed.data.key) {
          setNotice({
            type: 'error',
            text: parsed.data?.error || parsed.error || 'কি তৈরি করা যায়নি, আবার চেষ্টা করুন',
          });
          onNavigate('/');
          return;
        }

        // Persist verified key in Firestore in background so popup opens instantly
        void recordIssuedKeyInFirestore(parsed.data).catch((fsErr) => {
          console.error('Firestore key save failed:', fsErr);
        });

        setIssuedKey(parsed.data);
        setShowKeyPopup(true);
        setNotice({ type: 'success', text: 'যাচাই সফল হয়েছে! আপনার কি তৈরি।' });
        onNavigate('/');
      } catch (err) {
        const isTimeout = err instanceof Error && err.name === 'AbortError';
        setNotice({
          type: 'error',
          text: isTimeout
            ? 'সার্ভারের উত্তর আসতে বেশি সময় লেগেছে। আবার চেষ্টা করুন।'
            : 'সার্ভারের সাথে সংযোগ করা যায়নি। আবার চেষ্টা করুন।',
        });
        onNavigate('/');
      } finally {
        setVerifyingReturn(false);
      }
    })();
  }, [isReturnRoute, onNavigate]);

  // Secret Admin Trigger: 5 taps on "AquaKey" name within 3 seconds
  const handleSecretBrandTap = () => {
    const now = Date.now();
    const recent = tapTimestampsRef.current.filter((t) => now - t <= SECRET_TAP_WINDOW_MS);
    recent.push(now);
    tapTimestampsRef.current = recent;
    if (recent.length >= SECRET_TAP_COUNT) {
      tapTimestampsRef.current = [];
      onNavigate('/admin');
    }
  };

  const handlePlanClick = async (plan: PlanDoc) => {
    setNotice(null);
    const activeDeviceId = (deviceId || readInitialDeviceId()).trim();
    if (!activeDeviceId) {
      // No device ID -> immediately open Telegram link; create zero session or key
      window.location.assign(TELEGRAM_BOT_FALLBACK_URL);
      return;
    }
    setBusyPlanId(plan.id);
    try {
      const res = await fetchWithTimeout(
        '/api/sessions/start',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            planId: plan.id,
            deviceId: activeDeviceId,
            label: plan.label,
            durationSeconds: plan.durationSeconds,
            dailyTotalLimit: plan.dailyTotalLimit,
            dailyUserLimit: plan.dailyUserLimit,
            vplinkUrl: plan.vplinkUrl,
            minReturnSeconds: plan.minReturnSeconds,
          }),
        },
        15000
      );
      const parsed = await parseJsonSafely<
        ServerSessionStartResponse & { error?: string; code?: string }
      >(res);
      if (!parsed.ok || !parsed.data || !parsed.data.sessionId) {
        if (parsed.data?.code === 'API_NOT_CONFIGURED') {
          setApiConnected(false);
        }
        setNotice({
          type: 'error',
          text: parsed.data?.error || parsed.error || 'কি তৈরি করা যায়নি, আবার চেষ্টা করুন',
        });
        return;
      }
      const data = parsed.data;

      if (data.mode === 'vplink' && data.redirectUrl) {
        try {
          window.sessionStorage.setItem(
            VPLINK_SESSION_KEY,
            JSON.stringify({
              session: data.workerSession,
              sessionId: data.sessionId,
              nonce: data.nonce,
              planId: data.planId,
            })
          );
        } catch {
          // ignore
        }
        window.location.assign(data.redirectUrl);
        return;
      }

      // No VPLink set -> open rewarded ad verification modal
      setRewardedSession(data);
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      setNotice({
        type: 'error',
        text: isTimeout
          ? 'সার্ভারের উত্তর আসতে বেশি সময় লেগেছে। আবার চেষ্টা করুন।'
          : 'সার্ভারের সাথে সংযোগ করা যায়নি। আবার চেষ্টা করুন।',
      });
    } finally {
      setBusyPlanId(null);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#111113] text-zinc-100">
      {/* Clean Minimal Charcoal Header with Top-Left Text Logo */}
      <header className="border-b border-white/10 bg-[#141417]">
        <div className="mx-auto flex max-w-4xl items-center px-4 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={handleSecretBrandTap}
            className="font-display text-2xl font-bold tracking-tight text-white select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60 rounded"
            aria-label={settings.siteName}
          >
            {settings.siteName}
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 pt-3 pb-6 sm:px-6">
        {/* Adsterra Native Banner Slot (right below header, reserved space, never overlaps) */}
        {settings.adsterraNativeEnabled && settings.adsterraNativeCode.trim() && (
          <div className="mb-4">
            <AdsterraSlot
              enabled={settings.adsterraNativeEnabled}
              code={settings.adsterraNativeCode}
              slotLabel="Native Banner বিজ্ঞাপন"
              minHeightPx={96}
            />
          </div>
        )}

        {/* Status / Verification Notice */}
        {apiConnected === false && !notice && !verifyingReturn && (
          <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-100">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>কি সিস্টেম এখনো চালু হয়নি</span>
          </div>
        )}

        {verifyingReturn && (
          <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-sm font-medium text-amber-100">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-300" />
            <span>আপনার সেশন যাচাই করা হচ্ছে...</span>
          </div>
        )}

        {notice && !verifyingReturn && (
          <div
            className={`mb-4 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium ${
              notice.type === 'error'
                ? 'border-rose-500/35 bg-rose-500/10 text-rose-100'
                : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
            }`}
          >
            {notice.type === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* Optional short tagline (only if admin set one) */}
        {settings.subtitle.trim() && (
          <p className="mb-3 text-base font-medium text-zinc-300">{settings.subtitle}</p>
        )}

        {/* 3 Equal 3D Buttons Per Row (Gold, Emerald, Ruby) — Always Visible */}
        {plansLoading ? (
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-2xl border border-white/10 bg-[#1A1A1F] sm:h-28"
              />
            ))}
          </div>
        ) : plans.length === 0 ? (
          <div className="charcoal-surface rounded-2xl px-6 py-10 text-center">
            <p className="text-base font-semibold text-white">বর্তমানে কোনো বাটন প্রকাশিত নেই</p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
            {plans.map((plan, index) => {
              const colorClass = getColorClass(plan.colorVariant, index);
              const isBusy = busyPlanId === plan.id;
              return (
                <button
                  key={plan.id}
                  type="button"
                  disabled={busyPlanId !== null}
                  onClick={() => void handlePlanClick(plan)}
                  className={`btn-3d ${colorClass} flex min-h-[96px] w-full flex-col items-center justify-center gap-1 px-2 py-3 text-center disabled:opacity-75 sm:min-h-[116px] sm:px-4 sm:py-4`}
                >
                  {isBusy ? (
                    <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                  ) : (
                    <>
                      <span className="w-full truncate text-base font-bold leading-tight tabular-nums sm:text-2xl">
                        {plan.label}
                      </span>
                      <span className="text-xs font-bold opacity-90 sm:text-sm">কি নিন</span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Quick reopen trigger if user closed their newly issued key popup */}
        {issuedKey && (
          <div className="mt-6 flex justify-center">
            <button
              type="button"
              onClick={() => setShowKeyPopup(true)}
              className="rounded-xl border border-white/15 bg-[#1C1C21] px-4 py-2 text-sm font-medium text-amber-300 transition-colors hover:border-amber-400/50 hover:text-amber-200"
            >
              শেষ প্রাপ্ত কি দেখুন ({issuedKey.planLabel})
            </button>
          </div>
        )}

        {/* Spacer pushes bottom banner cleanly to bottom of page */}
        <div className="flex-1" />

        {/* Adsterra Banner Slot at Bottom of Page (in-flow, never floating/popup) */}
        {settings.adsterraBannerEnabled && settings.adsterraBannerCode.trim() && (
          <div className="mt-8">
            <AdsterraSlot
              enabled={settings.adsterraBannerEnabled}
              code={settings.adsterraBannerCode}
              slotLabel="Banner বিজ্ঞাপন"
              minHeightPx={90}
            />
          </div>
        )}
      </main>

      {/* Rewarded Ad Modal (shown only when button has no VPLink) */}
      {rewardedSession && (
        <RewardedAdModal
          session={rewardedSession}
          onClose={() => setRewardedSession(null)}
          onKeyIssued={(data) => {
            setRewardedSession(null);
            setIssuedKey(data);
            setShowKeyPopup(true);
          }}
        />
      )}

      {/* Key Popup Modal */}
      {showKeyPopup && issuedKey && (
        <KeyPopupModal keyData={issuedKey} onClose={() => setShowKeyPopup(false)} />
      )}
    </div>
  );
}
