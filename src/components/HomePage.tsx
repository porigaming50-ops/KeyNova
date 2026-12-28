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

/**
 * Safely attaches admin-configured Popunder <script> tags strictly on the public homepage.
 * Admin Panel (/admin) never mounts HomePage so ad scripts never load in admin context.
 */
function usePublicPopunderScript(enabled: boolean, code: string) {
  useEffect(() => {
    const trimmed = code.trim();
    if (!enabled || !trimmed) return;

    const parser = new DOMParser();
    const parsed = parser.parseFromString(trimmed, 'text/html');
    const sourceScripts = Array.from(parsed.querySelectorAll('script'));
    const appended: HTMLScriptElement[] = [];

    for (const srcTag of sourceScripts) {
      const srcAttr = srcTag.getAttribute('src')?.trim() || '';
      if (srcAttr) {
        if (!isSafeHttpUrl(srcAttr)) continue;
        const el = document.createElement('script');
        el.src = srcAttr;
        el.async = true;
        if (srcTag.hasAttribute('data-cfasync')) {
          el.setAttribute('data-cfasync', srcTag.getAttribute('data-cfasync') || 'false');
        }
        el.setAttribute('data-aquakey-ad', 'popunder');
        document.body.appendChild(el);
        appended.push(el);
      }
    }

    return () => {
      for (const el of appended) {
        el.remove();
      }
    };
  }, [enabled, code]);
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

  // Load Popunder strictly on public homepage when admin enabled it
  usePublicPopunderScript(settings.popunderEnabled, settings.popunderCode);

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

  return (
    <div className="flex min-h-screen flex-col bg-[#111113] text-zinc-100">
      {/* Top Reserved Ad Band for Social Bar / Notification Ads (height controlled live from Admin Panel) */}
      {hasSocialBar && topSpacerHeight > 0 && (
        <AdsterraSlot
          enabled={settings.socialBarEnabled}
          code={settings.socialBarCode}
          slotLabel="Social Bar বিজ্ঞাপন"
          minHeightPx={topSpacerHeight}
          variant="socialbar"
        />
      )}

      {/* Clean Minimal Charcoal Header with Two-Tone Bold Geometric Logo & Video Buttons */}
      <header className="border-b border-white/10 bg-[#141417]">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2.5 px-4 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleSecretBrandTap}
              className="rounded py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60"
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
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/45 bg-gradient-to-b from-rose-500 to-rose-700 px-2.5 text-white shadow-[0_6px_16px_-6px_rgba(244,63,94,0.65)] transition-transform hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0.5"
                  >
                    <Play
                      className="shrink-0 fill-current"
                      style={{ width: `${videoIconSize}px`, height: `${videoIconSize}px` }}
                      aria-hidden="true"
                    />
                    {btn.label.trim() && (
                      <span
                        className="font-bold whitespace-nowrap leading-none"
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
        className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 pb-24 sm:px-6"
        style={{ paddingTop: `${cardsTopOffsetPx}px` }}
      >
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

        {/* 3 Equal 3D Buttons Per Row (Gold, Emerald, Ruby) — Always Visible & NEVER Covered */}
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
          <div className="relative z-10 grid grid-cols-3 gap-2.5 sm:gap-4">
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

        {/* Private Active Keys Panel — Persists across refresh until exact expiration, strictly per deviceId */}
        {activeKeys.length > 0 && (
          <section className="mt-7 space-y-3" aria-label="আপনার সক্রিয় কি">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-white sm:text-base">
                <KeyRound className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                <span>আপনার সক্রিয় কি ({toBengaliDigits(activeKeys.length)})</span>
              </h2>
              <span className="text-[11px] text-zinc-400">শুধু আপনার এই ডিভাইসেই দেখা যায়</span>
            </div>

            <div className="space-y-2.5">
              {activeKeys.map((item) => {
                const isCopied = copiedKeyId === item.id;
                return (
                  <div
                    key={item.id}
                    className="charcoal-surface-strong rounded-2xl p-3.5 border border-emerald-500/25 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-amber-300">{item.planLabel}</span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-emerald-300 tabular-nums">
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>বাকি: {formatRemainingBn(getEffectiveExpiresAtMs(item), nowMs)}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0E0E11] px-3 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          setIssuedKey(item);
                          setAnimateKeyReveal(false);
                          setShowKeyPopup(true);
                        }}
                        className="min-w-0 flex-1 truncate text-left font-mono text-sm font-semibold text-white hover:text-amber-200"
                        title="পুরো কি দেখুন"
                      >
                        {item.key}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopySavedKey(item)}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors ${
                          isCopied
                            ? 'bg-emerald-500 text-zinc-950'
                            : 'bg-amber-400 text-zinc-950 hover:bg-amber-300'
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

        {/* Always-below-cards ad container (in normal document flow so adding more cards pushes ads down) */}
        {(hasBanner300x250 || hasNativeBanner) && (
          <section className="mt-10 space-y-6" aria-label="বিজ্ঞাপন বিভাগ">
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
