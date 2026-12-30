import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase.ts';
import type {
  ButtonAlignMode,
  DurationUnit,
  IssuedKeyDoc,
  PlanColorVariant,
  PlanDoc,
  PublicSettingsDoc,
  ServerClaimedKeyResponse,
  VideoButtonItem,
} from '../types/app.ts';

export const DEFAULT_BANNER_300X250_CODE = `<script>
  atOptions = {
    'key' : '2af9aef5986619625cf280b759a8cb9e',
    'format' : 'iframe',
    'height' : 250,
    'width' : 300,
    'params' : {}
  };
</script>
<script data-cfasync="false" src="https://bicea.org/22/2af9aef5986619625cf280b759a8cb9e"></script>`;

export const DEFAULT_NATIVE_BANNER_CODE = `<script async fetchpriority="high" data-cfasync="false" src="https://bicea.org/21/26a3f596a6f0fd31620c12d4f2a461c1"></script>
<div id="container-26a3f596a6f0fd31620c12d4f2a461c1"></div>`;

export const DEFAULT_SOCIAL_BAR_CODE = `<script data-cfasync="false" src="https://bicea.org/14/7aa28c584df2f2d7f4c71fdfa640482d"></script>`;

export const DEFAULT_POPUNDER_CODE = `<script data-cfasync="false" src="https://afders.org/1/1c543b7ef5fb5b3e6d8628639794d009"></script>`;

export const DEFAULT_SMARTLINK_URL = 'https://full-measure.org/4/a8d2e88b9da8df6604b60d8c177e9f06';

export const DEFAULT_PUBLIC_SETTINGS: PublicSettingsDoc = {
  siteName: 'AquaKey',
  subtitle: '',
  adsterraBannerEnabled: true,
  adsterraBannerCode: DEFAULT_BANNER_300X250_CODE,
  adsterraNativeEnabled: true,
  adsterraNativeCode: DEFAULT_NATIVE_BANNER_CODE,
  socialBarEnabled: true,
  socialBarCode: DEFAULT_SOCIAL_BAR_CODE,
  popunderEnabled: false,
  popunderCode: DEFAULT_POPUNDER_CODE,
  smartlinkEnabled: true,
  smartlinkUrl: DEFAULT_SMARTLINK_URL,
  topAdSpacerPx: 118,
  cardsTopOffsetPx: 16,
  buttonAlign: 'center',
  requiredAdViews: 1,
  minWatchSeconds: 22,
  videoButtonsEnabled: true,
  videoButtonSizePx: 38,
  videoButtons: [],
};

export const DEFAULT_PLAN_VPLINKS: Record<string, string> = {
  plan_2h: 'https://vplink.in/UO1F',
  plan_5h: 'https://vplink.in/6jYh',
  plan_12h: 'https://vplink.in/XwrVgK',
};

const CACHE_PUBLIC_SETTINGS_KEY = 'aquakey_cache_public_settings_v4';
const CACHE_PUBLISHED_PLANS_KEY = 'aquakey_cache_published_plans_v3';
const CACHE_ALL_PLANS_KEY = 'aquakey_cache_all_plans_v3';

function sanitizeVideoButtons(raw: unknown): VideoButtonItem[] {
  if (!Array.isArray(raw)) return [];
  const items: VideoButtonItem[] = [];
  for (let i = 0; i < Math.min(raw.length, 10); i += 1) {
    const entry = raw[i] as Partial<VideoButtonItem> | null;
    if (!entry || typeof entry !== 'object') continue;
    const url = typeof entry.url === 'string' ? entry.url.trim().slice(0, 500) : '';
    const id =
      typeof entry.id === 'string' && entry.id.trim()
        ? entry.id.trim().slice(0, 40).replace(/[^a-zA-Z0-9_-]/g, '')
        : `vid_${i + 1}`;
    const label = typeof entry.label === 'string' ? entry.label.trim().slice(0, 32) : '';
    const enabled = entry.enabled !== false;
    items.push({ id: id || `vid_${i + 1}`, label, url, enabled });
  }
  return items;
}

function readJsonCache<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJsonCache(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function normalizePublicSettings(raw: Partial<PublicSettingsDoc>): PublicSettingsDoc {
  // Detect whether the doc was saved with the new 5-ad schema.
  // Old pre-v2 Firestore docs had empty banner/native strings with enabled:false.
  const hasV2Schema = 'socialBarCode' in raw || 'popunderCode' in raw || 'smartlinkUrl' in raw;

  const topAdSpacerPx =
    typeof raw.topAdSpacerPx === 'number' && Number.isFinite(raw.topAdSpacerPx)
      ? Math.max(0, Math.min(320, Math.round(raw.topAdSpacerPx)))
      : DEFAULT_PUBLIC_SETTINGS.topAdSpacerPx;
  const cardsTopOffsetPx =
    typeof raw.cardsTopOffsetPx === 'number' && Number.isFinite(raw.cardsTopOffsetPx)
      ? Math.max(0, Math.min(240, Math.round(raw.cardsTopOffsetPx)))
      : DEFAULT_PUBLIC_SETTINGS.cardsTopOffsetPx;
  const requiredAdViews =
    typeof raw.requiredAdViews === 'number' && Number.isFinite(raw.requiredAdViews)
      ? Math.max(1, Math.min(20, Math.round(raw.requiredAdViews)))
      : DEFAULT_PUBLIC_SETTINGS.requiredAdViews;
  const minWatchSeconds =
    typeof raw.minWatchSeconds === 'number' && Number.isFinite(raw.minWatchSeconds)
      ? Math.max(20, Math.min(300, Math.round(raw.minWatchSeconds)))
      : DEFAULT_PUBLIC_SETTINGS.minWatchSeconds;

  const hasSavedBanner =
    typeof raw.adsterraBannerCode === 'string' && raw.adsterraBannerCode.trim().length > 0;
  const hasSavedNative =
    typeof raw.adsterraNativeCode === 'string' && raw.adsterraNativeCode.trim().length > 0;

  return {
    siteName: typeof raw.siteName === 'string' && raw.siteName.trim() ? raw.siteName : 'AquaKey',
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : '',
    adsterraBannerEnabled:
      hasV2Schema || hasSavedBanner
        ? Boolean(raw.adsterraBannerEnabled)
        : DEFAULT_PUBLIC_SETTINGS.adsterraBannerEnabled,
    adsterraBannerCode:
      hasV2Schema || hasSavedBanner
        ? typeof raw.adsterraBannerCode === 'string'
          ? raw.adsterraBannerCode
          : DEFAULT_PUBLIC_SETTINGS.adsterraBannerCode
        : DEFAULT_PUBLIC_SETTINGS.adsterraBannerCode,
    adsterraNativeEnabled:
      hasV2Schema || hasSavedNative
        ? Boolean(raw.adsterraNativeEnabled)
        : DEFAULT_PUBLIC_SETTINGS.adsterraNativeEnabled,
    adsterraNativeCode:
      hasV2Schema || hasSavedNative
        ? typeof raw.adsterraNativeCode === 'string'
          ? raw.adsterraNativeCode
          : DEFAULT_PUBLIC_SETTINGS.adsterraNativeCode
        : DEFAULT_PUBLIC_SETTINGS.adsterraNativeCode,
    socialBarEnabled:
      typeof raw.socialBarEnabled === 'boolean'
        ? raw.socialBarEnabled
        : DEFAULT_PUBLIC_SETTINGS.socialBarEnabled,
    socialBarCode:
      typeof raw.socialBarCode === 'string'
        ? raw.socialBarCode
        : DEFAULT_PUBLIC_SETTINGS.socialBarCode,
    popunderEnabled:
      typeof raw.popunderEnabled === 'boolean'
        ? raw.popunderEnabled
        : DEFAULT_PUBLIC_SETTINGS.popunderEnabled,
    popunderCode:
      typeof raw.popunderCode === 'string'
        ? raw.popunderCode
        : DEFAULT_PUBLIC_SETTINGS.popunderCode,
    smartlinkEnabled:
      typeof raw.smartlinkEnabled === 'boolean'
        ? raw.smartlinkEnabled
        : DEFAULT_PUBLIC_SETTINGS.smartlinkEnabled,
    smartlinkUrl:
      typeof raw.smartlinkUrl === 'string'
        ? raw.smartlinkUrl
        : DEFAULT_PUBLIC_SETTINGS.smartlinkUrl,
    topAdSpacerPx,
    cardsTopOffsetPx,
    buttonAlign:
      raw.buttonAlign === 'left' || raw.buttonAlign === 'right' || raw.buttonAlign === 'center'
        ? raw.buttonAlign
        : DEFAULT_PUBLIC_SETTINGS.buttonAlign,
    requiredAdViews,
    minWatchSeconds,
    videoButtonsEnabled:
      typeof raw.videoButtonsEnabled === 'boolean'
        ? raw.videoButtonsEnabled
        : DEFAULT_PUBLIC_SETTINGS.videoButtonsEnabled,
    videoButtonSizePx:
      typeof raw.videoButtonSizePx === 'number' && Number.isFinite(raw.videoButtonSizePx)
        ? Math.max(24, Math.min(64, Math.round(raw.videoButtonSizePx)))
        : DEFAULT_PUBLIC_SETTINGS.videoButtonSizePx,
    videoButtons: sanitizeVideoButtons(raw.videoButtons),
    updatedAt: raw.updatedAt,
    updatedBy: raw.updatedBy,
  };
}

export function readCachedPublicSettings(): PublicSettingsDoc {
  const cached = readJsonCache<Partial<PublicSettingsDoc>>(CACHE_PUBLIC_SETTINGS_KEY);
  if (!cached) return DEFAULT_PUBLIC_SETTINGS;
  return normalizePublicSettings(cached);
}

export function readCachedPublishedPlans(): PlanDoc[] | null {
  const cached = readJsonCache<PlanDoc[]>(CACHE_PUBLISHED_PLANS_KEY);
  return Array.isArray(cached) ? cached : null;
}

export function readCachedAllPlans(): PlanDoc[] | null {
  const cached = readJsonCache<PlanDoc[]>(CACHE_ALL_PLANS_KEY);
  if (Array.isArray(cached)) return cached;
  return readCachedPublishedPlans();
}

function stripTimestampsForCache(plans: PlanDoc[]): PlanDoc[] {
  return plans.map((p) => ({
    id: p.id,
    label: p.label,
    durationValue: p.durationValue,
    durationUnit: p.durationUnit,
    durationSeconds: p.durationSeconds,
    colorVariant: p.colorVariant,
    isPublished: p.isPublished,
    sortOrder: p.sortOrder,
    dailyTotalLimit: p.dailyTotalLimit,
    dailyUserLimit: p.dailyUserLimit,
    vplinkUrl: p.vplinkUrl,
    useVplink: p.useVplink,
    normalAdsEnabled: p.normalAdsEnabled,
    minReturnSeconds: p.minReturnSeconds,
  }));
}

export function durationToSeconds(value: number, unit: DurationUnit): number {
  const safeVal = Math.max(1, Math.floor(Number(value) || 1));
  if (unit === 'minute') return safeVal * 60;
  if (unit === 'day') return safeVal * 86400;
  return safeVal * 3600;
}

export function subscribePublicSettings(
  onData: (settings: PublicSettingsDoc) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'settings/public';
  return onSnapshot(
    doc(db, 'settings', 'public'),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data() as Partial<PublicSettingsDoc>;
        const next = normalizePublicSettings(d);
        writeJsonCache(CACHE_PUBLIC_SETTINGS_KEY, {
          siteName: next.siteName,
          subtitle: next.subtitle,
          adsterraBannerEnabled: next.adsterraBannerEnabled,
          adsterraBannerCode: next.adsterraBannerCode,
          adsterraNativeEnabled: next.adsterraNativeEnabled,
          adsterraNativeCode: next.adsterraNativeCode,
          socialBarEnabled: next.socialBarEnabled,
          socialBarCode: next.socialBarCode,
          popunderEnabled: next.popunderEnabled,
          popunderCode: next.popunderCode,
          smartlinkEnabled: next.smartlinkEnabled,
          smartlinkUrl: next.smartlinkUrl,
          topAdSpacerPx: next.topAdSpacerPx,
          cardsTopOffsetPx: next.cardsTopOffsetPx,
          buttonAlign: next.buttonAlign,
          requiredAdViews: next.requiredAdViews,
          minWatchSeconds: next.minWatchSeconds,
          videoButtonsEnabled: next.videoButtonsEnabled,
          videoButtonSizePx: next.videoButtonSizePx,
          videoButtons: next.videoButtons,
        });
        onData(next);
      } else {
        writeJsonCache(CACHE_PUBLIC_SETTINGS_KEY, DEFAULT_PUBLIC_SETTINGS);
        onData(DEFAULT_PUBLIC_SETTINGS);
      }
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Logged by handleFirestoreError
      }
    }
  );
}

export function subscribePublishedPlans(
  onData: (plans: PlanDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'plans';
  const q = query(
    collection(db, path),
    where('isPublished', '==', true),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: PlanDoc[] = snapshot.docs.map((d) => mapPlanDoc(d.id, d.data()));
      items.sort((a, b) => a.sortOrder - b.sortOrder);
      writeJsonCache(CACHE_PUBLISHED_PLANS_KEY, stripTimestampsForCache(items));
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

export function subscribeAllPlans(
  onData: (plans: PlanDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'plans';
  const q = query(collection(db, path), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: PlanDoc[] = snapshot.docs.map((d) => mapPlanDoc(d.id, d.data()));
      items.sort((a, b) => a.sortOrder - b.sortOrder);
      writeJsonCache(CACHE_ALL_PLANS_KEY, stripTimestampsForCache(items));
      writeJsonCache(
        CACHE_PUBLISHED_PLANS_KEY,
        stripTimestampsForCache(items.filter((p) => p.isPublished))
      );
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

function mapPlanDoc(id: string, raw: Record<string, unknown>): PlanDoc {
  const color: PlanColorVariant =
    raw.colorVariant === 'emerald' || raw.colorVariant === 'ruby' ? raw.colorVariant : 'gold';
  const unit: DurationUnit =
    raw.durationUnit === 'minute' || raw.durationUnit === 'day' ? raw.durationUnit : 'hour';
  const rawVplinkUrl = String(raw.vplinkUrl || '').trim();
  const defaultVplinkUrl = DEFAULT_PLAN_VPLINKS[id] || '';
  const shouldApplyDefaultVplink =
    !rawVplinkUrl && defaultVplinkUrl.length > 0 && raw.useVplink !== false;
  const vplinkUrl = rawVplinkUrl || (shouldApplyDefaultVplink ? defaultVplinkUrl : '');
  const useVplink =
    typeof raw.useVplink === 'boolean' ? raw.useVplink : Boolean(vplinkUrl.trim());
  const normalAdsEnabled = shouldApplyDefaultVplink
    ? false
    : typeof raw.normalAdsEnabled === 'boolean'
      ? raw.normalAdsEnabled
      : !useVplink;
  return {
    id,
    label: String(raw.label || '২ ঘণ্টা'),
    durationValue: Number(raw.durationValue || 2),
    durationUnit: unit,
    durationSeconds: Number(raw.durationSeconds || 7200),
    colorVariant: color,
    isPublished: Boolean(raw.isPublished),
    sortOrder: Number(raw.sortOrder ?? 0),
    dailyTotalLimit: Number(raw.dailyTotalLimit ?? 0),
    dailyUserLimit: Number(raw.dailyUserLimit ?? 0),
    vplinkUrl,
    useVplink,
    normalAdsEnabled,
    minReturnSeconds: Math.max(20, Number(raw.minReturnSeconds ?? 22)),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : '',
  };
}

export function subscribeAdminKeys(
  onData: (keys: IssuedKeyDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'keys';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: IssuedKeyDoc[] = snapshot.docs.map((d) => {
        const raw = d.data();
        const createdMs = raw.createdAt instanceof Timestamp ? raw.createdAt.toMillis() : Date.now();
        const expiresMs = raw.expiresAt instanceof Timestamp ? raw.expiresAt.toMillis() : createdMs;
        return {
          id: d.id,
          keyValue: String(raw.keyValue || ''),
          planId: String(raw.planId || ''),
          planLabel: String(raw.planLabel || ''),
          durationSeconds: Number(raw.durationSeconds || 0),
          status: raw.status === 'revoked' ? 'revoked' : 'active',
          source: 'external',
          isLegacyDemo: raw.source !== 'external',
          method: raw.method === 'vplink' ? 'vplink' : 'rewarded_ad',
          sessionId: String(raw.sessionId || ''),
          claimProof: String(raw.claimProof || ''),
          clientFingerprint: String(raw.clientFingerprint || ''),
          dayKey: String(raw.dayKey || ''),
          createdAtMs: createdMs,
          expiresAtMs: expiresMs,
        };
      });
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

export async function savePublicSettings(settings: {
  siteName: string;
  subtitle: string;
  adsterraBannerEnabled: boolean;
  adsterraBannerCode: string;
  adsterraNativeEnabled: boolean;
  adsterraNativeCode: string;
  socialBarEnabled: boolean;
  socialBarCode: string;
  popunderEnabled: boolean;
  popunderCode: string;
  smartlinkEnabled: boolean;
  smartlinkUrl: string;
  topAdSpacerPx: number;
  cardsTopOffsetPx: number;
  buttonAlign: ButtonAlignMode;
  requiredAdViews: number;
  minWatchSeconds: number;
  videoButtonsEnabled: boolean;
  videoButtonSizePx: number;
  videoButtons: VideoButtonItem[];
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('অ্যাডমিন লগইন প্রয়োজন।');
  const path = 'settings/public';
  const cleanSmartlink = settings.smartlinkUrl.trim().slice(0, 500);
  if (cleanSmartlink && !/^https?:\/\//i.test(cleanSmartlink)) {
    throw new Error('Smartlink অবশ্যই http:// বা https:// দিয়ে শুরু হতে হবে।');
  }
  const cleanVideoButtons = sanitizeVideoButtons(settings.videoButtons).filter((btn) => {
    if (!btn.url) return true;
    return /^https?:\/\//i.test(btn.url);
  });
  for (const btn of settings.videoButtons) {
    if (btn.url.trim() && !/^https?:\/\//i.test(btn.url.trim())) {
      throw new Error('ভিডিও বাটনের লিংক অবশ্যই http:// বা https:// দিয়ে শুরু হতে হবে।');
    }
  }
  const safeAlign: ButtonAlignMode =
    settings.buttonAlign === 'left' || settings.buttonAlign === 'right'
      ? settings.buttonAlign
      : 'center';
  try {
    await setDoc(doc(db, 'settings', 'public'), {
      siteName: settings.siteName.trim().slice(0, 60) || 'AquaKey',
      subtitle: settings.subtitle.trim().slice(0, 140),
      adsterraBannerEnabled: Boolean(settings.adsterraBannerEnabled),
      adsterraBannerCode: settings.adsterraBannerCode.slice(0, 8000),
      adsterraNativeEnabled: Boolean(settings.adsterraNativeEnabled),
      adsterraNativeCode: settings.adsterraNativeCode.slice(0, 8000),
      socialBarEnabled: Boolean(settings.socialBarEnabled),
      socialBarCode: settings.socialBarCode.slice(0, 8000),
      popunderEnabled: Boolean(settings.popunderEnabled),
      popunderCode: settings.popunderCode.slice(0, 8000),
      smartlinkEnabled: Boolean(settings.smartlinkEnabled),
      smartlinkUrl: cleanSmartlink,
      topAdSpacerPx: Math.max(0, Math.min(320, Math.round(Number(settings.topAdSpacerPx) || 0))),
      cardsTopOffsetPx: Math.max(0, Math.min(240, Math.round(Number(settings.cardsTopOffsetPx) || 0))),
      buttonAlign: safeAlign,
      requiredAdViews: Math.max(1, Math.min(20, Math.round(Number(settings.requiredAdViews) || 1))),
      minWatchSeconds: Math.max(20, Math.min(300, Math.round(Number(settings.minWatchSeconds) || 22))),
      videoButtonsEnabled: Boolean(settings.videoButtonsEnabled),
      videoButtonSizePx: Math.max(24, Math.min(64, Math.round(Number(settings.videoButtonSizePx) || 38))),
      videoButtons: cleanVideoButtons,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createPlanInFirestore(input: {
  label: string;
  durationValue: number;
  durationUnit: DurationUnit;
  colorVariant: PlanColorVariant;
  isPublished: boolean;
  sortOrder: number;
  dailyTotalLimit: number;
  dailyUserLimit: number;
  vplinkUrl: string;
  useVplink: boolean;
  normalAdsEnabled: boolean;
  minReturnSeconds: number;
}): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('অ্যাডমিন লগইন প্রয়োজন।');
  const id = `plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `plans/${id}`;
  try {
    await setDoc(doc(db, 'plans', id), {
      id,
      label: input.label.trim().slice(0, 48),
      durationValue: Math.max(1, Math.min(10000, Math.floor(input.durationValue))),
      durationUnit: input.durationUnit,
      durationSeconds: durationToSeconds(input.durationValue, input.durationUnit),
      colorVariant: input.colorVariant,
      isPublished: Boolean(input.isPublished),
      sortOrder: Math.max(0, Math.min(1000, Math.floor(input.sortOrder))),
      dailyTotalLimit: Math.max(0, Math.min(100000, Math.floor(input.dailyTotalLimit))),
      dailyUserLimit: Math.max(0, Math.min(1000, Math.floor(input.dailyUserLimit))),
      vplinkUrl: input.vplinkUrl.trim().slice(0, 500),
      useVplink: Boolean(input.useVplink),
      normalAdsEnabled: Boolean(input.normalAdsEnabled),
      minReturnSeconds: Math.max(20, Math.min(300, Math.floor(input.minReturnSeconds))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePlanInFirestore(
  id: string,
  patch: Partial<{
    label: string;
    durationValue: number;
    durationUnit: DurationUnit;
    colorVariant: PlanColorVariant;
    isPublished: boolean;
    sortOrder: number;
    dailyTotalLimit: number;
    dailyUserLimit: number;
    vplinkUrl: string;
    useVplink: boolean;
    normalAdsEnabled: boolean;
    minReturnSeconds: number;
  }>,
  existing: PlanDoc
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('অ্যাডমিন লগইন প্রয়োজন।');
  const path = `plans/${id}`;
  const durationValue =
    patch.durationValue !== undefined
      ? Math.max(1, Math.min(10000, Math.floor(patch.durationValue)))
      : existing.durationValue;
  const durationUnit = patch.durationUnit ?? existing.durationUnit;

  try {
    await updateDoc(doc(db, 'plans', id), {
      label: (patch.label ?? existing.label).trim().slice(0, 48),
      durationValue,
      durationUnit,
      durationSeconds: durationToSeconds(durationValue, durationUnit),
      colorVariant: patch.colorVariant ?? existing.colorVariant,
      isPublished: patch.isPublished !== undefined ? Boolean(patch.isPublished) : existing.isPublished,
      sortOrder:
        patch.sortOrder !== undefined
          ? Math.max(0, Math.min(1000, Math.floor(patch.sortOrder)))
          : existing.sortOrder,
      dailyTotalLimit:
        patch.dailyTotalLimit !== undefined
          ? Math.max(0, Math.min(100000, Math.floor(patch.dailyTotalLimit)))
          : existing.dailyTotalLimit,
      dailyUserLimit:
        patch.dailyUserLimit !== undefined
          ? Math.max(0, Math.min(1000, Math.floor(patch.dailyUserLimit)))
          : existing.dailyUserLimit,
      vplinkUrl: (patch.vplinkUrl ?? existing.vplinkUrl).trim().slice(0, 500),
      useVplink: patch.useVplink !== undefined ? Boolean(patch.useVplink) : existing.useVplink,
      normalAdsEnabled:
        patch.normalAdsEnabled !== undefined
          ? Boolean(patch.normalAdsEnabled)
          : existing.normalAdsEnabled,
      minReturnSeconds:
        patch.minReturnSeconds !== undefined
          ? Math.max(20, Math.min(300, Math.floor(patch.minReturnSeconds)))
          : Math.max(20, existing.minReturnSeconds),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reorderPlansInFirestore(orderedPlans: PlanDoc[]): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('অ্যাডমিন লগইন প্রয়োজন।');
  try {
    const batch = writeBatch(db);
    orderedPlans.forEach((plan, index) => {
      batch.update(doc(db, 'plans', plan.id), {
        sortOrder: index,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'plans');
  }
}

export async function deletePlanInFirestore(id: string): Promise<void> {
  const path = `plans/${id}`;
  try {
    await deleteDoc(doc(db, 'plans', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordIssuedKeyInFirestore(claimed: ServerClaimedKeyResponse): Promise<void> {
  const path = `keys/${claimed.id}`;
  try {
    const expiresDate = new Date(claimed.expiresAt);
    await setDoc(doc(db, 'keys', claimed.id), {
      id: claimed.id,
      keyValue: claimed.key,
      planId: claimed.planId,
      planLabel: claimed.planLabel,
      durationSeconds: claimed.durationSeconds,
      status: 'active',
      source: claimed.source,
      method: claimed.method,
      sessionId: claimed.sessionId,
      claimProof: claimed.claimProof,
      clientFingerprint: claimed.clientFingerprint,
      dayKey: claimed.dayKey,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromDate(
        Number.isNaN(expiresDate.getTime()) ? new Date(Date.now() + claimed.durationSeconds * 1000) : expiresDate
      ),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateKeyStatusInFirestore(
  id: string,
  status: 'active' | 'revoked'
): Promise<void> {
  const path = `keys/${id}`;
  try {
    await updateDoc(doc(db, 'keys', id), { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteKeyInFirestore(id: string): Promise<void> {
  const path = `keys/${id}`;
  try {
    await deleteDoc(doc(db, 'keys', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedInitialPlansByAdmin(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('অ্যাডমিন লগইন প্রয়োজন।');
  const defaults: Array<{
    id: string;
    label: string;
    durationValue: number;
    durationUnit: DurationUnit;
    colorVariant: PlanColorVariant;
    sortOrder: number;
  }> = [
    { id: 'plan_2h', label: '২ ঘণ্টা', durationValue: 2, durationUnit: 'hour', colorVariant: 'gold', sortOrder: 0 },
    { id: 'plan_5h', label: '৫ ঘণ্টা', durationValue: 5, durationUnit: 'hour', colorVariant: 'emerald', sortOrder: 1 },
    { id: 'plan_12h', label: '১২ ঘণ্টা', durationValue: 12, durationUnit: 'hour', colorVariant: 'ruby', sortOrder: 2 },
  ];

  try {
    const batch = writeBatch(db);
    defaults.forEach((p) => {
      batch.set(doc(db, 'plans', p.id), {
        ...p,
        durationSeconds: durationToSeconds(p.durationValue, p.durationUnit),
        isPublished: true,
        dailyTotalLimit: 0,
        dailyUserLimit: 5,
        vplinkUrl: DEFAULT_PLAN_VPLINKS[p.id] || '',
        useVplink: Boolean(DEFAULT_PLAN_VPLINKS[p.id]),
        normalAdsEnabled: !DEFAULT_PLAN_VPLINKS[p.id],
        minReturnSeconds: 22,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
    });
    batch.set(doc(db, 'settings', 'public'), {
      ...DEFAULT_PUBLIC_SETTINGS,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'plans');
  }
}
