import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  Loader2,
  Play,
} from 'lucide-react';
import type {
  PlanColorVariant,
  PlanDoc,
  PublicSettingsDoc,
  ServerClaimedKeyResponse,
  ServerSessionStartResponse,
} from '../types/app.ts';
import { recordIssuedKeyInFirestore } from '../services/firestoreService.ts';
import { fetchWithTimeout, parseJsonSafely } from '../utils/apiClient.ts';
import { toBengaliDigits } from '../utils/bengali.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { AdsterraSlot } from './AdsterraSlot.tsx';
import { RewardedAdModal } from './RewardedAdModal.tsx';
import { KeyPopupModal } from './KeyPopupModal.tsx';
import { AmbientStudioBackground } from './AmbientStudioBackground.tsx';

interface HomePageProps {
  settings: PublicSettingsDoc;
  plans: PlanDoc[];
  plansLoading: boolean;
  isReturnRoute: boolean;
  onNavigate: (path: string) => void;
}

const VPLINK_SESSION_KEY = 'aquakey_vplink_pending_session';
const VPLINK_PLAN_SESSION_PREFIX = 'aquakey_vplink_pending_plan_';
const DEVICE_ID_STORAGE_KEY = 'aquakey_device_id';
const DEVICE_KEYS_PREFIX = 'aquakey_my_keys_v1_';
const TELEGRAM_BOT_FALLBACK_URL = 'https://t.me/OfficialSupportBD';
const SECRET_TAP_COUNT = 5;
const SECRET_TAP_WINDOW_MS = 3000;

function clearPendingVplinkSessions(): void {
  const stores: Storage[] = [];
  try {
    stores.push(window.sessionStorage);
  } catch {
    // ignore
  }
  try {
    stores.push(window.localStorage);
  } catch {
    // ignore
  }
  for (const store of stores) {
    try {
      store.removeItem(VPLINK_SESSION_KEY);
      const toRemove: string[] = [];
      for (let i = 0; i < store.length; i += 1) {
        const k = store.key(i);
        if (k && k.startsWith(VPLINK_PLAN_SESSION_PREFIX)) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        store.removeItem(k);
      }
    } catch {
      // ignore
    }
  }
}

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

/**
 * Deterministic private storage bucket strictly scoped to the current deviceId
 * so one user's generated keys can never appear under another deviceId.
 */
function getDeviceKeysStorageKey(devId: string): string {
  const clean = devId.trim();
  if (!clean) return '';
  let h = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const safe = clean.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'dev';
  return `${DEVICE_KEYS_PREFIX}${safe}_${(h >>> 0).toString(16)}`;
}

function getEffectiveExpiresAtMs(item: Partial<ServerClaimedKeyResponse>): number {
  if (typeof item.clientExpiresAtMs === 'number' && Number.isFinite(item.clientExpiresAtMs)) {
    return item.clientExpiresAtMs;
  }
  if (typeof item.expiresAt === 'string') {
    const parsed = Date.parse(item.expiresAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return NaN;
}

function loadActiveKeysForDevice(devId: string): ServerClaimedKeyResponse[] {
  const key = getDeviceKeysStorageKey(devId);
  if (!key) return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    const now = Date.now();
    const active = list.filter((item): item is ServerClaimedKeyResponse => {
      if (!item || typeof item !== 'object') return false;
      const candidate = item as Partial<ServerClaimedKeyResponse>;
      if (typeof candidate.key !== 'string' || !candidate.key.trim()) return false;
      const expMs = getEffectiveExpiresAtMs(candidate);
      return Number.isFinite(expMs) && expMs > now;
    });
    if (active.length !== list.length) {
      window.localStorage.setItem(key, JSON.stringify(active));
    }
    return active;
  } catch {
    return [];
  }
}

function saveKeyForDevice(devId: string, item: ServerClaimedKeyResponse): ServerClaimedKeyResponse[] {
  const key = getDeviceKeysStorageKey(devId);
  const rawExp = Date.parse(item.expiresAt);
  const serverNowMs = item.serverNow ? Date.parse(item.serverNow) : NaN;
  const fallbackMs = Date.now() + Math.max(60, Number(item.durationSeconds) || 600) * 1000;
  const clientExpiresAtMs = Number.isFinite(rawExp)
    ? Number.isFinite(serverNowMs)
      ? Date.now() + (rawExp - serverNowMs)
      : rawExp
    : fallbackMs;

  const enriched: ServerClaimedKeyResponse = {
    ...item,
    clientExpiresAtMs: Math.max(Date.now() + 5000, clientExpiresAtMs),
  };

  if (!key) return [enriched];
  const existing = loadActiveKeysForDevice(devId);
  const deduped = [
    enriched,
    ...existing.filter((k) => k.key !== enriched.key && k.id !== enriched.id),
  ].slice(0, 30);
  try {
    window.localStorage.setItem(key, JSON.stringify(deduped));
  } catch {
    // ignore storage quota errors
  }
  return deduped;
}

function formatRemainingBn(expiresAtMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const pad = (n: number) => toBengaliDigits(String(n).padStart(2, '0'));
  if (days > 0) {
    return `${toBengaliDigits(days)} দিন ${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

function getColorClass(variant: PlanColorVariant, index: number): string {
  if (variant === 'gold') return 'btn-3d-gold';
  if (variant === 'emerald') return 'btn-3d-emerald';
  if (variant === 'ruby') return 'btn-3d-ruby';
  return index % 3 === 0 ? 'btn-3d-gold' : index % 3 === 1 ? 'btn-3d-emerald' : 'btn-3d-ruby';
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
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
  const [deviceId, setDeviceId] = useState<string>(() => readInitialDeviceId());
  const [activeKeys, setActiveKeys] = useState<ServerClaimedKeyResponse[]>(() =>
    loadActiveKeysForDevice(readInitialDeviceId())
  );
  const [issuedKey, setIssuedKey] = useState<ServerClaimedKeyResponse | null>(null);
  const [showKeyPopup, setShowKeyPopup] = useState(false);
  const [animateKeyReveal, setAnimateKeyReveal] = useState(true);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [notice, setNotice] = useState<{ type: 'error' | 'info' | 'success'; text: string } | null>(null);
  const [verifyingReturn, setVerifyingReturn] = useState(false);
  const [apiConnected, setApiConnected] = useState<boolean | null>(null);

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

  // Re-load strictly this device's saved active keys whenever deviceId changes
  useEffect(() => {
    setActiveKeys(loadActiveKeysForDevice(deviceId));
  }, [deviceId]);

  // Live 1-second countdown + auto-pruning of expired keys
  useEffect(() => {
    if (activeKeys.length === 0) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      setActiveKeys((prev) => {
        const stillValid = prev.filter((k) => {
          const exp = getEffectiveExpiresAtMs(k);
          return Number.isFinite(exp) && exp > current;
        });
        if (stillValid.length !== prev.length) {
          const storageKey = getDeviceKeysStorageKey(deviceId);
          if (storageKey) {
            try {
              window.localStorage.setItem(storageKey, JSON.stringify(stillValid));
            } catch {
              // ignore
            }
          }
          return stillValid;
        }
        return prev;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [activeKeys.length, deviceId]);

  const registerNewIssuedKey = useCallback(
    (data: ServerClaimedKeyResponse) => {
      const activeDev = (deviceId || readInitialDeviceId()).trim();
      const updated = saveKeyForDevice(activeDev, data);
      const savedEntry = updated.find((k) => k.key === data.key || k.id === data.id) ?? data;
      setActiveKeys(updated);
      setNowMs(Date.now());
      setIssuedKey(savedEntry);
      setAnimateKeyReveal(true);
      setShowKeyPopup(true);
    },
    [deviceId]
  );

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
    const urlDeviceId = (params.get('device') || '').trim().slice(0, 128);
    const activeReturnDevice = (urlDeviceId || readInitialDeviceId() || '').trim();

    let pending: {
      session?: string;
      sessionId: string;
      nonce: string;
      deviceId?: string;
      planId: string;
      expiresAtMs?: number;
    } | null = null;
    try {
      const perPlanKey = planId ? `${VPLINK_PLAN_SESSION_PREFIX}${planId}` : '';
      const raw =
        (perPlanKey && window.sessionStorage.getItem(perPlanKey)) ||
        (perPlanKey && window.localStorage.getItem(perPlanKey)) ||
        window.sessionStorage.getItem(VPLINK_SESSION_KEY) ||
        window.localStorage.getItem(VPLINK_SESSION_KEY);
      if (raw) {
        pending = JSON.parse(raw) as {
          session?: string;
          sessionId: string;
          nonce: string;
          deviceId?: string;
          planId: string;
          expiresAtMs?: number;
        };
      }
    } catch {
      pending = null;
    } finally {
      // Immediately clear all one-time pending sessions so refreshing or clicking another button cannot replay them
      clearPendingVplinkSessions();
    }

    if (
      !pending ||
      !pending.sessionId ||
      !pending.nonce ||
      !planId ||
      pending.planId !== planId ||
      (typeof pending.expiresAtMs === 'number' && Date.now() > pending.expiresAtMs)
    ) {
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
              deviceId: activeReturnDevice,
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

        registerNewIssuedKey(parsed.data);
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
  }, [isReturnRoute, onNavigate, registerNewIssuedKey]);

  // Secret Admin Trigger: 5 taps on logo within 3 seconds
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

  const handleCopySavedKey = async (item: ServerClaimedKeyResponse) => {
    try {
      await navigator.clipboard.writeText(item.key);
      setCopiedKeyId(item.id);
      window.setTimeout(() => setCopiedKeyId((prev) => (prev === item.id ? null : prev)), 1800);
    } catch {
      setIssuedKey(item);
      setAnimateKeyReveal(false);
      setShowKeyPopup(true);
    }
  };

  const handlePlanClick = async (plan: PlanDoc) => {
    setNotice(null);
    // Always clear any previous button session before creating a fresh session on this click
    clearPendingVplinkSessions();
    setRewardedSession(null);

    const activeDeviceId = (deviceId || readInitialDeviceId()).trim();
    if (!activeDeviceId) {
      // No device ID -> immediately open Telegram link; create zero session or key
      window.location.assign(TELEGRAM_BOT_FALLBACK_URL);
      return;
    }

    const useVplinkForCard = Boolean(plan.useVplink && plan.vplinkUrl.trim());
    const normalAdsForCard = useVplinkForCard ? Boolean(plan.normalAdsEnabled) : true;
    const effectiveSmartlink =
      normalAdsForCard && settings.smartlinkEnabled && isSafeHttpUrl(settings.smartlinkUrl.trim())
        ? settings.smartlinkUrl.trim()
        : '';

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
            vplinkUrl: useVplinkForCard ? plan.vplinkUrl.trim() : '',
            useVplink: useVplinkForCard,
            normalAdsEnabled: normalAdsForCard,
            minReturnSeconds: Math.max(20, plan.minReturnSeconds || 22),
            minWatchSeconds: Math.max(20, settings.minWatchSeconds || 22),
            requiredAdViews: normalAdsForCard ? Math.max(1, settings.requiredAdViews || 1) : 1,
            smartlinkUrl: effectiveSmartlink,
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
          const payloadStr = JSON.stringify({
            session: data.workerSession,
            sessionId: data.sessionId,
            nonce: data.nonce,
            deviceId: data.deviceId || activeDeviceId,
            planId: data.planId,
            expiresAtMs: Date.now() + 30 * 60 * 1000,
          });
          const perPlanKey = `${VPLINK_PLAN_SESSION_PREFIX}${data.planId}`;
          clearPendingVplinkSessions();
          window.sessionStorage.setItem(perPlanKey, payloadStr);
          window.localStorage.setItem(perPlanKey, payloadStr);
          window.sessionStorage.setItem(VPLINK_SESSION_KEY, payloadStr);
          window.localStorage.setItem(VPLINK_SESSION_KEY, payloadStr);
        } catch {
          // ignore
        }
        window.location.assign(data.redirectUrl);
        return;
      }

      // Normal ad / Smartlink verification modal
      setRewardedSession({
        ...data,
        deviceId: data.deviceId || activeDeviceId,
        smartlinkUrl: effectiveSmartlink,
        requiredAdViews: normalAdsForCard ? Math.max(1, settings.requiredAdViews || 1) : 1,
        normalAdsEnabled: normalAdsForCard,
      });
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

  const activeVideoButtons = useMemo(() => {
    if (!settings.videoButtonsEnabled || !Array.isArray(settings.videoButtons)) return [];
    return settings.videoButtons.filter(
      (btn) => btn.enabled && btn.url && isSafeHttpUrl(btn.url.trim())
    );
  }, [settings.videoButtonsEnabled, settings.videoButtons]);

  const videoBtnSize = Math.max(24, Math.min(64, Number(settings.videoButtonSizePx) || 38));
  const videoIconSize = Math.max(13, Math.round(videoBtnSize * 0.44));

  const hasSocialBar = Boolean(settings.socialBarEnabled && settings.socialBarCode.trim());
  const topSpacerHeight =
    typeof settings.topAdSpacerPx === 'number' && Number.isFinite(settings.topAdSpacerPx)
      ? Math.max(0, Math.min(320, settings.topAdSpacerPx))
      : 118;
  const cardsTopOffsetPx =
    typeof settings.cardsTopOffsetPx === 'number' && Number.isFinite(settings.cardsTopOffsetPx)
      ? Math.max(0, Math.min(240, settings.cardsTopOffsetPx))
      : 16;
  const hasBanner300x250 = Boolean(settings.adsterraBannerEnabled && settings.adsterraBannerCode.trim());
  const hasNativeBanner = Boolean(settings.adsterraNativeEnabled && settings.adsterraNativeCode.trim());

  const alignClass =
    settings.buttonAlign === 'left'
      ? 'justify-start'
      : settings.buttonAlign === 'right'
        ? 'justify-end'
        : 'justify-center';

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-[#0A0D14] text-zinc-100">
      {/* Rich animated colorful dark-studio backdrop behind all sections */}
      <AmbientStudioBackground />

      {/* Top Reserved Ad Band for Social Bar / Notification Ads (strictly isolated above header) */}
      {hasSocialBar && topSpacerHeight > 0 && (
        <div className="relative z-10">
          <AdsterraSlot
            enabled={settings.socialBarEnabled}
            code={settings.socialBarCode}
            slotLabel="Social Bar বিজ্ঞাপন"
            minHeightPx={topSpacerHeight}
            variant="socialbar"
          />
        </div>
      )}

      {/* Elevated Studio Header with Subtle Chromatic Hairline */}
      <header className="studio-header-bar relative z-10">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2.5 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSecretBrandTap}
              className="rounded-lg py-0.5 transition-transform duration-150 hover:scale-[1.02] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60"
              aria-label={settings.siteName}
            >
              <BrandLogo name={settings.siteName} size="lg" />
            </button>

            {activeVideoButtons.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {activeVideoButtons.map((btn) => (
                  <a
                    key={btn.id}
                    href={btn.url.trim()}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={btn.label || 'ভিডিও দেখুন'}
                    aria-label={btn.label || 'ভিডিও দেখুন'}
                    style={{
                      height: `${videoBtnSize}px`,
                      minWidth: `${videoBtnSize}px`,
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-300/45 bg-gradient-to-b from-rose-400 via-rose-500 to-rose-700 px-3 text-white shadow-[0_8px_18px_-6px_rgba(244,63,94,0.68),inset_0_1px_1px_rgba(255,255,255,0.4)] transition-[transform,filter] duration-150 hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0.5 active:scale-95"
                  >
                    <Play
                      className="shrink-0 fill-current drop-shadow-sm"
                      style={{ width: `${videoIconSize}px`, height: `${videoIconSize}px` }}
                      aria-hidden="true"
                    />
                    {btn.label.trim() && (
                      <span
                        className="whitespace-nowrap font-bold leading-none drop-shadow-sm"
                        style={{ fontSize: `${Math.max(11, Math.round(videoBtnSize * 0.34))}px` }}
                      >
                        {btn.label.trim()}
                      </span>
                    )}
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      <main
        className="relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 pb-16 sm:px-6"
        style={{ paddingTop: `${cardsTopOffsetPx}px` }}
      >
        {/* Status / Verification Notice */}
        {apiConnected === false && !notice && !verifyingReturn && (
          <div className="animate-notice-in mb-4 flex items-center gap-3 rounded-xl border border-rose-500/30 border-l-4 border-l-rose-400 bg-[#1B1317] px-4 py-3 text-sm font-medium text-rose-100 shadow-lg shadow-black/30">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>কি সিস্টেম এখনো চালু হয়নি</span>
          </div>
        )}

        {verifyingReturn && (
          <div className="animate-notice-in mb-4 flex items-center gap-3 rounded-xl border border-amber-400/30 border-l-4 border-l-amber-400 bg-[#1B1811] px-4 py-3 text-sm font-medium text-amber-100 shadow-lg shadow-black/30">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-300" />
            <span>আপনার সেশন যাচাই করা হচ্ছে...</span>
          </div>
        )}

        {notice && !verifyingReturn && (
          <div
            className={`animate-notice-in mb-4 flex items-start gap-3 rounded-xl border border-l-4 px-4 py-3 text-sm font-medium shadow-lg shadow-black/30 ${
              notice.type === 'error'
                ? 'border-rose-500/30 border-l-rose-400 bg-[#1B1317] text-rose-100'
                : 'border-emerald-500/30 border-l-emerald-400 bg-[#111B17] text-emerald-100'
            }`}
          >
            {notice.type === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            )}
            <span className="leading-relaxed">{notice.text}</span>
          </div>
        )}

        {/* Key Selection Control Deck */}
        <section
          className="charcoal-surface-strong relative isolate z-20 overflow-hidden rounded-3xl p-4 sm:p-6"
          aria-label="কি নির্বাচন করুন"
        >
          {/* Subtle top multi-tone accent hairline inside deck */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-[1.5px]"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, rgba(251,191,36,0.6) 28%, rgba(52,211,153,0.65) 54%, rgba(251,113,133,0.6) 78%, transparent 100%)',
            }}
          />
          {/* Precision colored corner ticks */}
          <span aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-3 w-3 rounded-tl border-l-2 border-t-2 border-amber-400/50" />
          <span aria-hidden="true" className="pointer-events-none absolute right-3 top-3 h-3 w-3 rounded-tr border-r-2 border-t-2 border-emerald-400/50" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-3 left-3 h-3 w-3 rounded-bl border-b-2 border-l-2 border-sky-400/45" />
          <span aria-hidden="true" className="pointer-events-none absolute bottom-3 right-3 h-3 w-3 rounded-br border-b-2 border-r-2 border-rose-400/50" />

          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-white/[0.07] pb-3">
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white sm:text-xl">
                সময় বেছে নিয়ে কি নিন
              </h1>
              {settings.subtitle.trim() && (
                <p className="mt-0.5 text-sm text-zinc-400">{settings.subtitle}</p>
              )}
            </div>
            {plans.length > 0 && (
              <span className="text-xs font-semibold text-zinc-400 tabular-nums">
                {toBengaliDigits(plans.length)}টি অপশন
              </span>
            )}
          </div>

          {plansLoading ? (
            <div className={`flex flex-wrap gap-2.5 sm:gap-4 ${alignClass}`}>
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-[104px] w-[calc((100%-1.25rem)/3)] min-w-[92px] animate-pulse rounded-[18px] border border-white/10 bg-[#1F242E] sm:h-[124px] sm:w-[calc((100%-2rem)/3)]"
                />
              ))}
            </div>
          ) : plans.length === 0 ? (
            <div className="rounded-2xl border border-white/8 bg-[#12151B] px-6 py-10 text-center">
              <p className="text-base font-semibold text-white">বর্তমানে কোনো বাটন প্রকাশিত নেই</p>
            </div>
          ) : (
            <div className={`flex flex-wrap gap-2.5 sm:gap-4 ${alignClass}`}>
              {plans.map((plan, index) => {
                const colorClass = getColorClass(plan.colorVariant, index);
                const isBusy = busyPlanId === plan.id;
                const delayMs = Math.min(index * 55, 330);
                const widthClass =
                  plans.length === 1
                    ? 'w-full max-w-[208px] sm:max-w-[260px]'
                    : 'w-[calc((100%-1.25rem)/3)] min-w-[92px] sm:w-[calc((100%-2rem)/3)]';
                return (
                  <button
                    key={plan.id}
                    type="button"
                    disabled={busyPlanId !== null}
                    onClick={() => void handlePlanClick(plan)}
                    style={{ animationDelay: `${delayMs}ms` }}
                    className={`btn-3d animate-card-rise ${colorClass} ${widthClass} flex min-h-[102px] flex-col items-center justify-center gap-1 px-2 py-3 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:opacity-75 sm:min-h-[124px] sm:px-4 sm:py-4`}
                  >
                    {isBusy ? (
                      <Loader2 className="relative z-10 h-6 w-6 animate-spin" aria-hidden="true" />
                    ) : (
                      <>
                        <span className="relative z-10 w-full truncate text-base font-extrabold leading-tight tracking-tight tabular-nums sm:text-2xl">
                          {plan.label}
                        </span>
                        <span className="relative z-10 text-[11px] font-bold opacity-90 sm:text-sm">
                          কি নিন
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Private Active Keys Vault — Tactile cards with left status accent rail */}
        {activeKeys.length > 0 && (
          <section className="relative z-10 mt-7 space-y-3" aria-label="আপনার সক্রিয় কি">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <h2 className="flex items-center gap-2 text-sm font-bold text-white sm:text-base">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-400/25 bg-emerald-500/12 text-emerald-300">
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span>আপনার সক্রিয় কি ({toBengaliDigits(activeKeys.length)})</span>
              </h2>
              <span className="text-[11px] text-zinc-400">শুধু আপনার এই ডিভাইসেই সংরক্ষিত</span>
            </div>

            <div className="space-y-3">
              {activeKeys.map((item, idx) => {
                const isCopied = copiedKeyId === item.id;
                const expMs = getEffectiveExpiresAtMs(item);
                const isUrgent = expMs - nowMs <= 5 * 60 * 1000;
                return (
                  <div
                    key={item.id}
                    style={{ animationDelay: `${Math.min(idx * 50, 250)}ms` }}
                    className={`charcoal-surface animate-card-rise space-y-2.5 rounded-2xl border-l-4 p-4 transition-[transform,border-color] duration-200 hover:-translate-y-0.5 ${
                      isUrgent
                        ? 'border-l-amber-400 hover:border-amber-400/35'
                        : 'border-l-emerald-400 hover:border-emerald-400/35'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold text-white">{item.planLabel}</span>
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono text-xs font-bold tabular-nums ${
                          isUrgent ? 'text-amber-300' : 'text-emerald-300'
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>বাকি {formatRemainingBn(expMs, nowMs)}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#0B0D12] px-3 py-2.5 shadow-inner shadow-black/40">
                      <button
                        type="button"
                        onClick={() => {
                          setIssuedKey(item);
                          setAnimateKeyReveal(false);
                          setShowKeyPopup(true);
                        }}
                        className="min-w-0 flex-1 truncate text-left font-mono text-sm font-semibold text-amber-200 transition-colors hover:text-amber-100"
                        title="পুরো কি দেখুন"
                      >
                        {item.key}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopySavedKey(item)}
                        className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-[transform,background-color] duration-150 active:scale-95 ${
                          isCopied
                            ? 'bg-gradient-to-b from-emerald-400 to-emerald-600 text-zinc-950 shadow-md shadow-emerald-900/40'
                            : 'bg-gradient-to-b from-amber-300 to-amber-500 text-zinc-950 shadow-md shadow-amber-900/40 hover:brightness-105'
                        }`}
                      >
                        {isCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{isCopied ? 'কপি হয়েছে' : 'কপি'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Always-below-cards ad container (cleanly separated below the deck) */}
        {(hasBanner300x250 || hasNativeBanner) && (
          <section
            className="mt-10 space-y-6 border-t border-white/[0.07] pt-8"
            aria-label="বিজ্ঞাপন বিভাগ"
          >
            {hasBanner300x250 && (
              <AdsterraSlot
                enabled={settings.adsterraBannerEnabled}
                code={settings.adsterraBannerCode}
                slotLabel="Banner 300x250 বিজ্ঞাপন"
                minHeightPx={250}
                variant="banner300x250"
              />
            )}

            {hasNativeBanner && (
              <AdsterraSlot
                enabled={settings.adsterraNativeEnabled}
                code={settings.adsterraNativeCode}
                slotLabel="Native Banner বিজ্ঞাপন"
                minHeightPx={180}
                variant="native"
              />
            )}
          </section>
        )}
      </main>

      {/* Minimal Polished Studio Footer Bar */}
      <footer className="relative z-10 mt-auto border-t border-white/[0.06] bg-black/25 backdrop-blur-[2px]">
        <div
          aria-hidden="true"
          className="h-[1px] w-full"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(251,191,36,0.35) 25%, rgba(52,211,153,0.45) 50%, rgba(251,113,133,0.35) 75%, transparent 100%)',
          }}
        />
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <BrandLogo name={settings.siteName} size="sm" />
          <span className="text-[11px] text-zinc-400">দ্রুত ও সুরক্ষিত অ্যাক্সেস</span>
        </div>
      </footer>

      {/* Rewarded Ad / Smartlink Verification Modal */}
      {rewardedSession && (
        <RewardedAdModal
          session={rewardedSession}
          deviceId={(deviceId || readInitialDeviceId()).trim()}
          bannerEnabled={
            rewardedSession.normalAdsEnabled !== false && hasBanner300x250
          }
          bannerCode={settings.adsterraBannerCode}
          onClose={() => setRewardedSession(null)}
          onKeyIssued={(data) => {
            setRewardedSession(null);
            registerNewIssuedKey(data);
          }}
        />
      )}

      {/* Key Popup Modal */}
      {showKeyPopup && issuedKey && (
        <KeyPopupModal
          keyData={issuedKey}
          animateReveal={animateKeyReveal}
          onClose={() => setShowKeyPopup(false)}
        />
      )}
    </div>
  );
}
