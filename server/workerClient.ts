import { validateSafeExternalUrl } from './crypto.ts';

export const API_NOT_CONFIGURED_MSG = 'কি সিস্টেম এখনো চালু হয়নি';
export const API_FAILED_MSG = 'কি তৈরি করা যায়নি, আবার চেষ্টা করুন';

export interface WorkerConfigStatus {
  hasUrl: boolean;
  hasSiteSecret: boolean;
  hasAdminToken: boolean;
  siteReady: boolean;
  adminReady: boolean;
  connected: boolean;
}

function normalizeEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  let val = raw.trim();
  if (
    val.length >= 2 &&
    ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

export function getWorkerUrl(): string {
  return normalizeEnvValue(process.env.WORKER_URL).replace(/\/+$/, '');
}

export function getSiteSecret(): string {
  return normalizeEnvValue(process.env.SITE_SECRET);
}

export function getAdminToken(): string {
  return normalizeEnvValue(process.env.ADMIN_TOKEN);
}

export function getWorkerConfigStatus(): WorkerConfigStatus {
  const rawUrl = getWorkerUrl();
  let hasUrl = false;
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      hasUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      hasUrl = false;
    }
  }
  const hasSiteSecret = getSiteSecret().length > 0;
  const hasAdminToken = getAdminToken().length > 0;
  const siteReady = hasUrl && hasSiteSecret;
  const adminReady = hasUrl && hasAdminToken;
  return {
    hasUrl,
    hasSiteSecret,
    hasAdminToken,
    siteReady,
    adminReady,
    connected: siteReady && adminReady,
  };
}

function extractSafeErrorCode(rawError: string): string {
  const cleaned = (rawError || '').trim();
  if (!cleaned || cleaned.length > 48) return '';
  if (!/^[a-zA-Z0-9_.:-]+$/.test(cleaned)) return '';
  // Never echo anything that looks like a long token/secret
  if (cleaned.length > 28 && !cleaned.includes('_') && !cleaned.includes('-')) return '';
  return cleaned;
}

export function translateWorkerErrorToBn(
  rawError: string,
  status?: number,
  authType?: 'site' | 'admin'
): string {
  const raw = (rawError || '').trim();
  const text = raw.toLowerCase().replace(/[_-]+/g, ' ');
  const safeCode = extractSafeErrorCode(raw);
  const codeSuffix = safeCode ? ` (${safeCode})` : '';

  if (
    status === 401 ||
    text.includes('unauthorized') ||
    text.includes('invalid secret') ||
    text.includes('bad secret') ||
    text.includes('invalid token') ||
    text.includes('bad token') ||
    text === 'auth'
  ) {
    if (text.includes('secret') || authType === 'site') {
      return 'SITE_SECRET মিলছে না। Cloudflare Worker-এর SITE_SECRET এবং Netlify Environment Variables-এর SITE_SECRET হুবহু একই বসিয়ে নতুন করে ডিপ্লয় করুন।';
    }
    if (text.includes('token') || text.includes('bearer') || authType === 'admin') {
      return 'ADMIN_TOKEN সঠিক নয়। সার্ভার Environment Variables-এ ADMIN_TOKEN যাচাই করুন।';
    }
    return 'অনুমোদন ব্যর্থ হয়েছে। সার্ভার Environment Variables-এ SITE_SECRET ও ADMIN_TOKEN যাচাই করুন।';
  }
  if (text.includes('device limit') || text.includes('per device') || text.includes('dailydevice') || text.includes('daily device')) {
    return 'আজকের জন্য এই ডিভাইসে সর্বোচ্চ কি নেওয়ার সীমা শেষ হয়েছে।';
  }
  if (text.includes('daily limit') || text.includes('total limit') || text.includes('dailytotal') || text.includes('daily total') || text.includes('quota')) {
    return 'এই বাটনের আজকের মোট কি সীমা শেষ হয়ে গেছে। আগামীকাল আবার চেষ্টা করুন।';
  }
  if (text.includes('limit') || text.includes('too many') || status === 429) {
    return `আজকের কি নেওয়ার সীমা শেষ হয়ে গেছে অথবা অনেক বেশি চেষ্টা করা হয়েছে।${codeSuffix}`;
  }
  if (
    text.includes('too fast') ||
    text.includes('too soon') ||
    text.includes('too early') ||
    text.includes('early') ||
    text.includes('wait') ||
    text.includes('not ready') ||
    text.includes('cooldown') ||
    text.includes('min time')
  ) {
    return `খুব দ্রুত অনুরোধ করা হয়েছে। বিজ্ঞাপন/সময় শেষ না হওয়া পর্যন্ত অপেক্ষা করে আবার চেষ্টা করুন।${codeSuffix}`;
  }
  if (
    text.includes('button not found') ||
    text.includes('unknown button') ||
    text.includes('no such button') ||
    text.includes('no button') ||
    text.includes('bad button') ||
    text.includes('invalid button')
  ) {
    return `এই বাটনটি Worker-এ পাওয়া যায়নি। অ্যাডমিন প্যানেল থেকে "সব বাটন Worker-এ সিঙ্ক করুন" চাপুন।${codeSuffix}`;
  }
  if (text.includes('inactive') || text.includes('disabled') || text.includes('button off') || text.includes('closed')) {
    return 'এই বাটনটি বর্তমানে বন্ধ আছে।';
  }
  if (
    text.includes('already claimed') ||
    text.includes('already used') ||
    text.includes('consumed') ||
    text.includes('used session') ||
    text.includes('already')
  ) {
    return 'এই সেশনটি দিয়ে ইতিমধ্যে কি নেওয়া হয়েছে।';
  }
  if (text.includes('session expired') || text.includes('expired')) {
    return 'সেশনের মেয়াদ শেষ হয়ে গেছে। আবার বাটনে ক্লিক করে শুরু করুন।';
  }
  if (
    text.includes('session') &&
    (text.includes('invalid') || text.includes('not found') || text.includes('missing') || text.includes('bad'))
  ) {
    return `বৈধ সেশন পাওয়া যায়নি। মেইন পেজ থেকে আবার চেষ্টা করুন।${codeSuffix}`;
  }
  if (text.includes('device') && (text.includes('invalid') || text.includes('missing') || text.includes('required') || text.includes('bad'))) {
    return 'ডিভাইস আইডি পাওয়া যায়নি। টেলিগ্রাম বট থেকে আবার চেষ্টা করুন।';
  }
  if (text.includes('origin') || text.includes('referer') || text.includes('cors')) {
    return `Worker এই ডোমেইন বা অনুরোধটি আটকে দিয়েছে। Worker-এর নিয়ম যাচাই করুন।${codeSuffix}`;
  }
  if (text.includes('not found') || (text.includes('hint') && text.includes('missing'))) {
    return 'তালিকায় এই কি-টি খুঁজে পাওয়া যায়নি।';
  }
  if (text.includes('already revoked')) {
    return 'এই কি-টি আগেই বাতিল করা হয়েছে।';
  }
  if (text.includes('timeout') || text.includes('aborted')) {
    return 'Worker সার্ভারের সময়সীমা শেষ হয়েছে। আবার চেষ্টা করুন।';
  }
  if (status === 403 || text.includes('forbidden')) {
    return `Worker এই অনুরোধটি বাতিল করেছে।${codeSuffix || ' Worker-এর /claim নিয়ম বা সময়সীমা যাচাই করুন।'}`;
  }
  if (status === 404) {
    return 'Worker-এর ঠিকানা বা এন্ডপয়েন্ট পাওয়া যায়নি। WORKER_URL যাচাই করুন।';
  }
  if (status && status >= 500) {
    return 'Worker সার্ভারে অভ্যন্তরীণ ত্রুটি হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।';
  }
  return `Worker অনুরোধ ব্যর্থ হয়েছে। আবার চেষ্টা করুন।${codeSuffix}`;
}

export type WorkerCallResult<T = Record<string, unknown>> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; code: 'API_NOT_CONFIGURED' | 'WORKER_ERROR'; error: string; rawError?: string };

const safeUrlCache = new Map<string, { url: URL; expiresAt: number }>();
const SAFE_URL_CACHE_TTL_MS = 5 * 60 * 1000;

async function getValidatedWorkerUrl(fullUrl: string): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  const cached = safeUrlCache.get(fullUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return { ok: true, url: cached.url };
  }
  const checked = await validateSafeExternalUrl(fullUrl);
  if (checked.ok) {
    if (safeUrlCache.size > 32) safeUrlCache.clear();
    safeUrlCache.set(fullUrl, { url: checked.url, expiresAt: Date.now() + SAFE_URL_CACHE_TTL_MS });
  }
  return checked;
}

async function callWorker(
  endpoint: string,
  body: Record<string, unknown>,
  auth: { type: 'site' } | { type: 'admin' }
): Promise<WorkerCallResult<Record<string, unknown>>> {
  const baseUrl = getWorkerUrl();
  if (!baseUrl) {
    return {
      ok: false,
      status: 503,
      code: 'API_NOT_CONFIGURED',
      error: API_NOT_CONFIGURED_MSG,
    };
  }

  const secret = auth.type === 'site' ? getSiteSecret() : getAdminToken();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      code: 'API_NOT_CONFIGURED',
      error:
        auth.type === 'site'
          ? API_NOT_CONFIGURED_MSG
          : 'ADMIN_TOKEN সেট করা হয়নি। সার্ভার Environment Variables-এ ADMIN_TOKEN যোগ করুন।',
    };
  }

  const fullUrl = `${baseUrl}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
  const safeCheck = await getValidatedWorkerUrl(fullUrl);
  if (!safeCheck.ok) {
    return {
      ok: false,
      status: 400,
      code: 'WORKER_ERROR',
      error: safeCheck.error,
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (auth.type === 'site') {
    headers['x-site-secret'] = secret;
  } else {
    headers.Authorization = `Bearer ${secret}`;
  }

  try {
    const res = await fetch(safeCheck.url.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    });

    const rawText = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText.trim();
    }

    const obj = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;

    if (!res.ok || (obj && obj.ok === false) || (obj && obj.success === false)) {
      const rawErr =
        (obj && typeof obj.error === 'string' && obj.error) ||
        (obj && typeof obj.message === 'string' && obj.message) ||
        (typeof parsed === 'string' && parsed.slice(0, 200)) ||
        `HTTP ${res.status}`;
      return {
        ok: false,
        status: res.ok ? 400 : res.status,
        code: 'WORKER_ERROR',
        error: translateWorkerErrorToBn(rawErr, res.status, auth.type),
        rawError: rawErr.slice(0, 200),
      };
    }

    return {
      ok: true,
      status: res.status,
      data: obj ?? { value: parsed },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'network error';
    return {
      ok: false,
      status: 502,
      code: 'WORKER_ERROR',
      error: translateWorkerErrorToBn(msg, 502, auth.type),
      rawError: msg.slice(0, 200),
    };
  }
}

export function callWorkerPublic(
  endpoint: '/start' | '/claim',
  body: Record<string, unknown>
): Promise<WorkerCallResult<Record<string, unknown>>> {
  return callWorker(endpoint, body, { type: 'site' });
}

export function callWorkerAdmin(
  endpoint: '/admin/button' | '/admin/key' | '/admin/list' | '/admin/revoke',
  body: Record<string, unknown>
): Promise<WorkerCallResult<Record<string, unknown>>> {
  return callWorker(endpoint, body, { type: 'admin' });
}

export function extractWorkerSession(data: Record<string, unknown>): string | null {
  const nested = data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : null;
  const candidates = [
    data.session,
    data.sessionId,
    data.token,
    nested?.session,
    nested?.sessionId,
    nested?.token,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) {
      return c.trim().slice(0, 500);
    }
  }
  return null;
}

export function extractWorkerKey(data: Record<string, unknown>): {
  key: string | null;
  expiresAt: string | null;
  hint: string | null;
} {
  const nested = data.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>) : null;
  const keyCandidates = [data.key, data.accessKey, data.code, data.token, nested?.key, nested?.accessKey];
  let key: string | null = null;
  for (const c of keyCandidates) {
    if (typeof c === 'string' && c.trim().length >= 3) {
      key = c.trim().slice(0, 256);
      break;
    }
  }

  const expCandidates = [
    data.expiresAt,
    data.expires_at,
    data.exp,
    data.expireAt,
    nested?.expiresAt,
    nested?.expires_at,
    nested?.exp,
  ];
  let expiresAt: string | null = null;
  for (const c of expCandidates) {
    if (typeof c === 'string' && c.trim()) {
      const dt = new Date(c.trim());
      if (!Number.isNaN(dt.getTime())) {
        expiresAt = dt.toISOString();
        break;
      }
    } else if (typeof c === 'number' && Number.isFinite(c)) {
      const ms = c > 1e12 ? c : c * 1000;
      const dt = new Date(ms);
      if (!Number.isNaN(dt.getTime())) {
        expiresAt = dt.toISOString();
        break;
      }
    }
  }

  const hintCandidates = [data.hint, nested?.hint];
  let hint: string | null = null;
  for (const c of hintCandidates) {
    if (typeof c === 'string' && c.trim()) {
      hint = c.trim().slice(0, 120);
      break;
    }
  }

  return { key, expiresAt, hint };
}

export function extractWorkerList(data: Record<string, unknown>): Array<Record<string, unknown>> {
  const candidates = [data.keys, data.items, data.list, data.data, data.results];
  for (const c of candidates) {
    if (Array.isArray(c)) {
      return c.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
    }
  }
  return [];
}
