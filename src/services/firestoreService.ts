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
  DurationUnit,
  IssuedKeyDoc,
  PlanColorVariant,
  PlanDoc,
  PublicSettingsDoc,
  ServerClaimedKeyResponse,
} from '../types/app.ts';

export const DEFAULT_PUBLIC_SETTINGS: PublicSettingsDoc = {
  siteName: 'AquaKey',
  subtitle: '',
  adsterraBannerEnabled: false,
  adsterraBannerCode: '',
  adsterraNativeEnabled: false,
  adsterraNativeCode: '',
};

const CACHE_PUBLIC_SETTINGS_KEY = 'aquakey_cache_public_settings_v1';
const CACHE_PUBLISHED_PLANS_KEY = 'aquakey_cache_published_plans_v1';
const CACHE_ALL_PLANS_KEY = 'aquakey_cache_all_plans_v1';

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

export function readCachedPublicSettings(): PublicSettingsDoc {
  const cached = readJsonCache<Partial<PublicSettingsDoc>>(CACHE_PUBLIC_SETTINGS_KEY);
  if (!cached) return DEFAULT_PUBLIC_SETTINGS;
  return {
    siteName: typeof cached.siteName === 'string' && cached.siteName.trim() ? cached.siteName : 'AquaKey',
    subtitle: typeof cached.subtitle === 'string' ? cached.subtitle : '',
    adsterraBannerEnabled: Boolean(cached.adsterraBannerEnabled),
    adsterraBannerCode: typeof cached.adsterraBannerCode === 'string' ? cached.adsterraBannerCode : '',
    adsterraNativeEnabled: Boolean(cached.adsterraNativeEnabled),
    adsterraNativeCode: typeof cached.adsterraNativeCode === 'string' ? cached.adsterraNativeCode : '',
  };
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
        const next: PublicSettingsDoc = {
          siteName: typeof d.siteName === 'string' && d.siteName.trim() ? d.siteName : 'AquaKey',
          subtitle: typeof d.subtitle === 'string' ? d.subtitle : '',
          adsterraBannerEnabled: Boolean(d.adsterraBannerEnabled),
          adsterraBannerCode: typeof d.adsterraBannerCode === 'string' ? d.adsterraBannerCode : '',
          adsterraNativeEnabled: Boolean(d.adsterraNativeEnabled),
          adsterraNativeCode: typeof d.adsterraNativeCode === 'string' ? d.adsterraNativeCode : '',
          updatedAt: d.updatedAt,
          updatedBy: d.updatedBy,
        };
        writeJsonCache(CACHE_PUBLIC_SETTINGS_KEY, {
          siteName: next.siteName,
          subtitle: next.subtitle,
          adsterraBannerEnabled: next.adsterraBannerEnabled,
          adsterraBannerCode: next.adsterraBannerCode,
          adsterraNativeEnabled: next.adsterraNativeEnabled,
          adsterraNativeCode: next.adsterraNativeCode,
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
    vplinkUrl: String(raw.vplinkUrl || ''),
    minReturnSeconds: Number(raw.minReturnSeconds ?? 8),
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
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('অ্যাডমিন লগইন প্রয়োজন।');
  const path = 'settings/public';
  try {
    await setDoc(doc(db, 'settings', 'public'), {
      siteName: settings.siteName.trim().slice(0, 60) || 'AquaKey',
      subtitle: settings.subtitle.trim().slice(0, 140),
      adsterraBannerEnabled: Boolean(settings.adsterraBannerEnabled),
      adsterraBannerCode: settings.adsterraBannerCode.slice(0, 8000),
      adsterraNativeEnabled: Boolean(settings.adsterraNativeEnabled),
      adsterraNativeCode: settings.adsterraNativeCode.slice(0, 8000),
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
      minReturnSeconds: Math.max(3, Math.min(300, Math.floor(input.minReturnSeconds))),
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
      minReturnSeconds:
        patch.minReturnSeconds !== undefined
          ? Math.max(3, Math.min(300, Math.floor(patch.minReturnSeconds)))
          : existing.minReturnSeconds,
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
        vplinkUrl: '',
        minReturnSeconds: 8,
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
