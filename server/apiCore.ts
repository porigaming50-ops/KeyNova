import crypto from 'node:crypto';
import firebaseAppletConfig from '../firebase-applet-config.json' with { type: 'json' };
import { hashIp, timingSafeEqualStrings } from './crypto.ts';
import {
  API_FAILED_MSG,
  API_NOT_CONFIGURED_MSG,
  callWorkerAdmin,
  callWorkerPublic,
  extractWorkerKey,
  extractWorkerList,
  extractWorkerSession,
  getSiteSecret,
  getWorkerConfigStatus,
} from './workerClient.ts';

interface SignedSessionPayload {
  sessionId: string;
  workerSession: string;
  deviceId: string;
  planId: string;
  planLabel: string;
  durationSeconds: number;
  method: 'vplink' | 'rewarded_ad';
  requiredSec: number;
  startedAtMs: number;
  expiresAtMs: number;
}

interface AdConfigResponse {
  provider: 'verified_preview' | 'google_gpt' | 'unity_rewarded' | 'applovin_max' | 'custom_s2s';
  providerLabel: string;
  appId: string;
  unitId: string;
  minWatchSeconds: number;
  requireS2sWebhook: boolean;
  rateLimitMaxPerHour: number;
  rateLimitCooldownSeconds: number;
  simulateFailureOnceForTest: boolean;
}

// Runtime secret used for stateless HMAC-signed sessions & claim proofs.
// On Netlify, set SESSION_SECRET (or SITE_SECRET / ENCRYPTION_KEY) in Environment Variables.
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return (
    process.env.SESSION_SECRET?.trim() ||
    process.env.ENCRYPTION_KEY?.trim() ||
    getSiteSecret() ||
    EPHEMERAL_FALLBACK_KEY
  );
}

function getAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || 'porigaming50@gmail.com').trim().toLowerCase();
}

function isPlaceholder(val: string): boolean {
  if (!val) return true;
  const lower = val.toLowerCase();
  return (
    lower.startsWith('missing') ||
    lower.startsWith('my_') ||
    lower.startsWith('your_') ||
    lower.startsWith('your-') ||
    lower.startsWith('placeholder') ||
    lower.startsWith('replace') ||
    lower.startsWith('example') ||
    val.startsWith('<') ||
    val === 'undefined' ||
    val === 'null'
  );
}

function getFirebaseProjectId(): string {
  const candidates = [
    (process.env.FIREBASE_PROJECT_ID || '').trim(),
    (process.env.VITE_FIREBASE_PROJECT_ID || '').trim(),
    (firebaseAppletConfig.projectId || '').trim(),
  ];
  for (const c of candidates) {
    if (c && !isPlaceholder(c) && /^[a-z][a-z0-9-]{4,61}$/.test(c)) {
      return c;
    }
  }
  return '';
}

function getFirestoreDatabaseId(): string {
  const candidates = [
    (process.env.FIREBASE_DATABASE_ID || '').trim(),
    (process.env.VITE_FIREBASE_DATABASE_ID || '').trim(),
    (firebaseAppletConfig.firestoreDatabaseId || '').trim(),
  ];
  for (const c of candidates) {
    if (c && !isPlaceholder(c) && /^[a-zA-Z0-9_-]{4,80}$/.test(c)) {
      return c;
    }
  }
  return '(default)';
}

interface AuthoritativeFirestorePlan {
  id: string;
  durationSeconds: number;
  dailyTotalLimit: number;
  dailyUserLimit: number;
  isPublished: boolean;
}

function readFirestoreInt(field: Record<string, unknown> | undefined, fallback: number): number {
  if (!field) return fallback;
  const raw = field.integerValue ?? field.doubleValue;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
}

const autoSyncCooldownByPlan = new Map<string, number>();
const AUTO_SYNC_COOLDOWN_MS = 15_000;

async function fetchPublishedPlanFromFirestore(
  planId: string
): Promise<AuthoritativeFirestorePlan | null> {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(planId)) return null;
  const projectId = getFirebaseProjectId();
  const databaseId = getFirestoreDatabaseId();
  if (!projectId || !databaseId) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/plans/${encodeURIComponent(planId)}`;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const doc = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
    const fields = doc.fields;
    if (!fields) return null;
    const isPublished = fields.isPublished?.booleanValue === true;
    if (!isPublished) return null;
    const durationSeconds = Math.max(
      60,
      Math.min(864_000_000, readFirestoreInt(fields.durationSeconds, 0))
    );
    if (!durationSeconds) return null;
    const dailyTotalLimit = Math.max(
      0,
      Math.min(100_000, readFirestoreInt(fields.dailyTotalLimit, 0))
    );
    const dailyUserLimit = Math.max(
      0,
      Math.min(1_000, readFirestoreInt(fields.dailyUserLimit, 5))
    );
    return {
      id: planId,
      durationSeconds,
      dailyTotalLimit,
      dailyUserLimit,
      isPublished: true,
    };
  } catch {
    return null;
  }
}

function isWorkerNoButtonError(rawError?: string): boolean {
  if (!rawError) return false;
  const text = rawError.toLowerCase().replace(/[_-]+/g, ' ');
  return (
    text.includes('no button') ||
    text.includes('button not found') ||
    text.includes('unknown button') ||
    text.includes('no such button') ||
    text.includes('invalid button') ||
    text.includes('bad button')
  );
}

const GOOGLE_FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CachedCerts {
  certs: Record<string, string>;
  fetchedAtMs: number;
  expiresAtMs: number;
}

let cachedGoogleCerts: CachedCerts | null = null;

async function fetchGoogleFirebaseCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedGoogleCerts && now < cachedGoogleCerts.expiresAtMs) {
    return cachedGoogleCerts.certs;
  }
  const res = await fetch(GOOGLE_FIREBASE_CERTS_URL, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    if (cachedGoogleCerts) return cachedGoogleCerts.certs;
    throw new Error(`certs_fetch_${res.status}`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
  cachedGoogleCerts = {
    certs,
    fetchedAtMs: now,
    expiresAtMs: now + maxAgeSec * 1000,
  };
  return certs;
}

interface VerifiedFirebaseClaims {
  sub: string;
  email?: string;
  email_verified?: boolean;
  aud: string;
  iss: string;
  iat: number;
  exp: number;
  auth_time?: number;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<VerifiedFirebaseClaims> {
  if (!expectedProjectId) {
    throw new Error('missing_project_id');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('invalid_jwt_format');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) {
    throw new Error('invalid_jwt_parts');
  }

  const header = decodeBase64UrlJson<{ alg?: unknown; kid?: unknown }>(headerB64);
  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('invalid_jwt_header');
  }

  const payload = decodeBase64UrlJson<Partial<VerifiedFirebaseClaims>>(payloadB64);
  if (!payload || typeof payload !== 'object') {
    throw new Error('invalid_jwt_payload');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;
  if (payload.aud !== expectedProjectId) {
    throw new Error('invalid_audience');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('invalid_issuer');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('invalid_subject');
  }
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSec) {
    throw new Error('token_expired');
  }
  if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || payload.iat > nowSec + 60) {
    throw new Error('invalid_iat');
  }
  if (
    payload.auth_time !== undefined &&
    (typeof payload.auth_time !== 'number' || !Number.isFinite(payload.auth_time) || payload.auth_time > nowSec + 60)
  ) {
    throw new Error('invalid_auth_time');
  }

  let certs = await fetchGoogleFirebaseCerts(false);
  let pemCert = certs[header.kid];
  // If key rotated recently, refresh once (max once per minute)
  if (!pemCert && (!cachedGoogleCerts || Date.now() - cachedGoogleCerts.fetchedAtMs > 60_000)) {
    certs = await fetchGoogleFirebaseCerts(true);
    pemCert = certs[header.kid];
  }
  if (!pemCert) {
    throw new Error('unknown_kid');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValidSig = verifier.verify(pemCert, Buffer.from(sigB64, 'base64url'));
  if (!isValidSig) {
    throw new Error('invalid_signature');
  }

  return payload as VerifiedFirebaseClaims;
}

function getDefaultAdConfig(): AdConfigResponse {
  const providerRaw = (process.env.AD_PROVIDER || 'verified_preview').trim();
  const allowed: AdConfigResponse['provider'][] = [
    'verified_preview',
    'google_gpt',
    'unity_rewarded',
    'applovin_max',
    'custom_s2s',
  ];
  const provider = allowed.includes(providerRaw as AdConfigResponse['provider'])
    ? (providerRaw as AdConfigResponse['provider'])
    : 'verified_preview';

  return {
    provider,
    providerLabel: (process.env.AD_PROVIDER_LABEL || 'সুরক্ষিত রিওয়ার্ডেড অ্যাড (সার্ভার যাচাইকৃত)').trim(),
    appId: (process.env.AD_APP_ID || '').trim(),
    unitId: (process.env.AD_UNIT_ID || '').trim(),
    minWatchSeconds: Math.max(20, Math.min(300, Number(process.env.AD_MIN_WATCH_SECONDS) || 22)),
    requireS2sWebhook: process.env.AD_REQUIRE_S2S === 'true',
    rateLimitMaxPerHour: Math.max(1, Math.min(200, Number(process.env.AD_RATE_LIMIT_MAX_PER_HOUR) || 12)),
    rateLimitCooldownSeconds: Math.max(0, Math.min(3600, Number(process.env.AD_RATE_LIMIT_COOLDOWN_SECONDS) || 20)),
    simulateFailureOnceForTest: false,
  };
}

// Keep in-memory overrides only for current warm instance when admin saves ad settings locally
let runtimeAdConfig: AdConfigResponse | null = null;
function getAdConfig(): AdConfigResponse {
  return runtimeAdConfig ?? getDefaultAdConfig();
}

function signSessionToken(payload: SignedSessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySessionToken(token: string): SignedSessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(body).digest('base64url');
  if (!timingSafeEqualStrings(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SignedSessionPayload;
    if (!parsed.sessionId || !parsed.workerSession || !parsed.planId || !parsed.deviceId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function signClaimProof(payload: {
  keyId: string;
  keyValue: string;
  planId: string;
  sessionId: string;
  method: string;
}): string {
  const msg = `${payload.keyId}|${payload.keyValue}|${payload.planId}|${payload.sessionId}|${payload.method}`;
  return crypto.createHmac('sha256', getSigningSecret()).update(msg).digest('hex');
}

function sanitizeString(input: unknown, maxLen: number, fallback = ''): string {
  if (typeof input !== 'string') return fallback;
  return input.trim().slice(0, maxLen);
}

function sanitizeId(input: unknown, maxLen = 80): string {
  return sanitizeString(input, maxLen).replace(/[^a-zA-Z0-9_-]/g, '');
}

function getClientIp(req: Request): string {
  const nf = req.headers.get('x-nf-client-connection-ip');
  if (nf) return nf.trim();
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

function getClientIpHash(req: Request): string {
  return hashIp(getClientIp(req));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': 'no-store',
    },
  });
}

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = (await req.json()) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

async function verifyGoogleAdmin(req: Request): Promise<{ ok: true } | { ok: false; response: Response }> {
  const header = req.headers.get('authorization') || '';
  if (!header.startsWith('Bearer ')) {
    return {
      ok: false,
      response: jsonResponse({ error: 'অ্যাডমিন Google লগইন প্রয়োজন।' }, 401),
    };
  }
  const idToken = header.slice(7).trim();
  if (!idToken || idToken.length < 20) {
    return {
      ok: false,
      response: jsonResponse({ error: 'অবৈধ লগইন টোকেন।' }, 401),
    };
  }

  try {
    const projectId = getFirebaseProjectId();
    const decoded = await verifyFirebaseIdToken(idToken, projectId);
    const email = (decoded.email || '').toLowerCase();
    if (!decoded.email_verified || email !== getAdminEmail()) {
      return {
        ok: false,
        response: jsonResponse({ error: 'এই Google অ্যাকাউন্টটি অ্যাডমিন হিসেবে অনুমোদিত নয়।' }, 403),
      };
    }
    return { ok: true };
  } catch (err) {
    const code = err instanceof Error ? err.message : 'unknown';
    console.warn('Admin ID token verification failed:', code);
    return {
      ok: false,
      response: jsonResponse({ error: 'লগইন সেশনের মেয়াদ শেষ হয়েছে। আবার Google দিয়ে লগইন করুন।' }, 401),
    };
  }
}

export async function handleApiRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);
  let pathname = url.pathname;
  // Normalize Netlify redirect path prefix if invoked directly
  pathname = pathname.replace(/^\/\.netlify\/functions\/api/, '/api');
  if (!pathname.startsWith('/api')) {
    pathname = `/api${pathname.startsWith('/') ? '' : '/'}${pathname}`;
  }
  const method = req.method.toUpperCase();

  // 1. Public ad & Worker readiness config
  if (pathname === '/api/ads/public-config' && method === 'GET') {
    const ads = getAdConfig();
    const workerStatus = getWorkerConfigStatus();
    return jsonResponse({
      provider: ads.provider,
      providerLabel: ads.providerLabel,
      appId: ads.appId,
      unitId: ads.unitId,
      minWatchSeconds: ads.minWatchSeconds,
      requireS2sWebhook: ads.requireS2sWebhook,
      rateLimitMaxPerHour: ads.rateLimitMaxPerHour,
      rateLimitCooldownSeconds: ads.rateLimitCooldownSeconds,
      apiConnected: workerStatus.siteReady,
    });
  }

  // 2. Start single-use session via Cloudflare Worker POST /start
  if (pathname === '/api/sessions/start' && method === 'POST') {
    const body = await readJsonBody(req);
    const ads = getAdConfig();
    const workerStatus = getWorkerConfigStatus();

    const deviceId = sanitizeString(body.deviceId, 128);
    if (!deviceId) {
      return jsonResponse({ error: 'ডিভাইস আইডি পাওয়া যায়নি।', code: 'DEVICE_REQUIRED' }, 400);
    }

    if (!workerStatus.siteReady) {
      return jsonResponse({ error: API_NOT_CONFIGURED_MSG, code: 'API_NOT_CONFIGURED' }, 503);
    }

    const planId = sanitizeId(body.planId);
    if (!planId) {
      return jsonResponse({ error: 'অবৈধ বাটন তথ্য।' }, 400);
    }

    const planLabel = sanitizeString(body.label, 48) || 'অ্যাক্সেস কি';
    const durationSeconds = Math.max(60, Math.min(864000000, Math.floor(Number(body.durationSeconds) || 7200)));
    const minReturnSeconds = Math.max(20, Math.min(300, Math.floor(Number(body.minReturnSeconds) || 22)));
    const requestedMinWatch = Math.max(20, Math.min(300, Math.floor(Number(body.minWatchSeconds) || ads.minWatchSeconds || 22)));
    const requiredAdViews = Math.max(1, Math.min(20, Math.floor(Number(body.requiredAdViews) || 1)));
    const normalAdsEnabled = body.normalAdsEnabled !== false;
    const rawVplink = body.useVplink === false ? '' : sanitizeString(body.vplinkUrl, 500);
    const rawSmartlink = normalAdsEnabled ? sanitizeString(body.smartlinkUrl, 500) : '';
    let validatedSmartlink = '';
    if (rawSmartlink) {
      try {
        const parsedSl = new URL(rawSmartlink);
        if (parsedSl.protocol === 'https:' || parsedSl.protocol === 'http:') {
          validatedSmartlink = parsedSl.toString();
        }
      } catch {
        validatedSmartlink = '';
      }
    }

    const isVplink = rawVplink.length > 0;
    let validatedVplinkUrl = '';
    if (isVplink) {
      try {
        const parsed = new URL(rawVplink);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          return jsonResponse({ error: 'VPLink অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।' }, 400);
        }
        validatedVplinkUrl = parsed.toString();
      } catch {
        return jsonResponse({ error: 'VPLink ঠিকানাটি বৈধ নয়।' }, 400);
      }
    }

    let workerRes = await callWorkerPublic('/start', { buttonId: planId, deviceId });

    // Self-heal missing Worker button using the authoritative published Firestore plan.
    // Never trusts duration/limits from the client request body.
    if (
      !workerRes.ok &&
      isWorkerNoButtonError(workerRes.rawError) &&
      workerStatus.adminReady
    ) {
      const lastAttempt = autoSyncCooldownByPlan.get(planId) ?? 0;
      const nowTry = Date.now();
      if (nowTry - lastAttempt >= AUTO_SYNC_COOLDOWN_MS) {
        autoSyncCooldownByPlan.set(planId, nowTry);
        const authoritativePlan = await fetchPublishedPlanFromFirestore(planId);
        if (authoritativePlan) {
          let syncRes = await callWorkerAdmin('/admin/button', {
            id: authoritativePlan.id,
            seconds: authoritativePlan.durationSeconds,
            dailyTotal: authoritativePlan.dailyTotalLimit,
            dailyDevice: authoritativePlan.dailyUserLimit,
            active: true,
          });
          if (syncRes.ok) {
            workerRes = await callWorkerPublic('/start', { buttonId: planId, deviceId });
          }

          // Fallback: if Worker rejects or ignores dailyTotal: 0 (treats 0 as missing/disabled),
          // retry registering with a high numeric cap (100000) to match "unlimited" intent.
          if (
            authoritativePlan.dailyTotalLimit === 0 &&
            (!syncRes.ok || (!workerRes.ok && isWorkerNoButtonError(workerRes.rawError)))
          ) {
            const fallbackSync = await callWorkerAdmin('/admin/button', {
              id: authoritativePlan.id,
              seconds: authoritativePlan.durationSeconds,
              dailyTotal: 100000,
              dailyDevice: Math.max(1, authoritativePlan.dailyUserLimit || 5),
              active: true,
            });
            if (fallbackSync.ok) {
              syncRes = fallbackSync;
              workerRes = await callWorkerPublic('/start', { buttonId: planId, deviceId });
            } else {
              syncRes = fallbackSync;
            }
          }

          if (!syncRes.ok) {
            console.warn('Auto-sync /admin/button failed for plan:', planId, syncRes.rawError);
            return jsonResponse(
              {
                error: `Worker-এ বাটন অটো-সিঙ্ক ব্যর্থ হয়েছে: ${syncRes.error}`,
                code: 'WORKER_SYNC_FAILED',
              },
              syncRes.status
            );
          }
        }
      }
    }

    if (!workerRes.ok) {
      return jsonResponse(
        { error: workerRes.error, code: workerRes.code },
        workerRes.code === 'API_NOT_CONFIGURED' ? 503 : workerRes.status
      );
    }

    const workerSession = extractWorkerSession(workerRes.data);
    if (!workerSession) {
      return jsonResponse({ error: API_FAILED_MSG, code: 'WORKER_ERROR' }, 502);
    }

    // Matches Cloudflare worker.js: 20s minimum wait, 30m session expiry
    const nowMs = Date.now();
    const expiresAtMs = nowMs + 30 * 60 * 1000;
    const sessionId = `ses-${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const requiredSec = isVplink ? minReturnSeconds : requestedMinWatch;
    const flowMethod: 'vplink' | 'rewarded_ad' = isVplink ? 'vplink' : 'rewarded_ad';

    const signedNonce = signSessionToken({
      sessionId,
      workerSession,
      deviceId,
      planId,
      planLabel,
      durationSeconds,
      method: flowMethod,
      requiredSec,
      startedAtMs: nowMs,
      expiresAtMs,
    });

    return jsonResponse(
      {
        mode: flowMethod,
        sessionId,
        workerSession,
        nonce: signedNonce,
        deviceId,
        planId,
        planLabel,
        durationSeconds,
        redirectUrl: isVplink ? validatedVplinkUrl : null,
        requiredSeconds: requiredSec,
        requiredAdViews: isVplink ? 1 : requiredAdViews,
        smartlinkUrl: isVplink ? '' : validatedSmartlink,
        normalAdsEnabled,
        provider: ads.provider,
        providerLabel: ads.providerLabel,
        unitId: ads.unitId,
        appId: ads.appId,
        requireS2sWebhook: !isVplink && ads.requireS2sWebhook,
        startedAt: new Date(nowMs).toISOString(),
        expiresAt: new Date(expiresAtMs).toISOString(),
      },
      201
    );
  }

  // 3. Verify VPLink return & claim real key from Worker POST /claim { session }
  if (pathname === '/api/sessions/verify-return' && method === 'POST') {
    const body = await readJsonBody(req);
    const sessionId = sanitizeId(body.sessionId, 120);
    const nonce = sanitizeString(body.nonce, 2000);
    const planId = sanitizeId(body.planId, 80);
    const deviceId = sanitizeString(body.deviceId, 128);
    const providedWorkerSession = sanitizeString(body.session, 500);

    if (!sessionId || !nonce || !planId) {
      return jsonResponse(
        {
          error: 'সরাসরি লিংক খুলে কি নেওয়া যাবে না। অনুগ্রহ করে মেইন পেজ থেকে বাটনে ক্লিক করে শুরু করুন।',
          code: 'NO_ACTIVE_SESSION',
        },
        403
      );
    }

    const verified = verifySessionToken(nonce);
    if (!verified || verified.sessionId !== sessionId) {
      return jsonResponse(
        {
          error: 'কোনো বৈধ সেশন পাওয়া যায়নি। মেইন পেজ থেকে আবার চেষ্টা করুন।',
          code: 'SESSION_NOT_FOUND',
        },
        403
      );
    }
    if (!deviceId || !timingSafeEqualStrings(verified.deviceId, deviceId)) {
      return jsonResponse(
        { error: 'এই সেশনটি আপনার ডিভাইসের সাথে মেলে না।', code: 'DEVICE_MISMATCH' },
        403
      );
    }
    if (verified.planId !== planId) {
      return jsonResponse(
        { error: 'গন্তব্য লিংকটি নির্বাচিত বাটনের সাথে মেলে না।', code: 'PLAN_MISMATCH' },
        403
      );
    }
    if (Date.now() > verified.expiresAtMs) {
      return jsonResponse(
        { error: '৩০ মিনিটের বেশি সময় পার হওয়ায় সেশনের মেয়াদ শেষ হয়েছে। মেইন পেজ থেকে আবার চেষ্টা করুন।', code: 'SESSION_EXPIRED' },
        410
      );
    }

    const elapsedSec = (Date.now() - verified.startedAtMs) / 1000;
    const requiredSec = Math.max(20, verified.requiredSec);
    if (elapsedSec < requiredSec) {
      return jsonResponse(
        {
          error: `কমপক্ষে ${requiredSec} সেকেন্ড অপেক্ষা করতে হবে (আরও ${Math.ceil(requiredSec - elapsedSec)} সেকেন্ড)। অনুগ্রহ করে মেইন পেজ থেকে সঠিকভাবে সম্পন্ন করুন।`,
          code: 'RETURN_TOO_FAST',
        },
        403
      );
    }

    const workerSession = providedWorkerSession || verified.workerSession;
    if (!timingSafeEqualStrings(workerSession, verified.workerSession)) {
      return jsonResponse({ error: 'বৈধ Worker সেশন পাওয়া যায়নি।' }, 403);
    }

    const claimRes = await callWorkerPublic('/claim', { session: workerSession });
    if (!claimRes.ok) {
      return jsonResponse(
        { error: claimRes.error, code: claimRes.code },
        claimRes.code === 'API_NOT_CONFIGURED' ? 503 : claimRes.status
      );
    }

    const extracted = extractWorkerKey(claimRes.data);
    if (!extracted.key) {
      return jsonResponse({ error: API_FAILED_MSG, code: 'WORKER_ERROR' }, 502);
    }

    const nowIso = new Date().toISOString();
    const finalExpiresAt =
      extracted.expiresAt || new Date(Date.now() + verified.durationSeconds * 1000).toISOString();
    const keyId = `key-${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const dayKey = nowIso.slice(0, 10);
    const claimProof = signClaimProof({
      keyId,
      keyValue: extracted.key,
      planId: verified.planId,
      sessionId: verified.sessionId,
      method: 'vplink',
    });

    return jsonResponse(
      {
        id: keyId,
        key: extracted.key,
        planId: verified.planId,
        planLabel: verified.planLabel,
        durationSeconds: verified.durationSeconds,
        createdAt: nowIso,
        expiresAt: finalExpiresAt,
        source: 'external',
        method: 'vplink',
        sessionId: verified.sessionId,
        claimProof,
        clientFingerprint: hashIp(`dev:${verified.deviceId}`),
        dayKey,
        serverNow: nowIso,
      },
      201
    );
  }

  // 4. Verify Rewarded Ad elapsed completion
  if (pathname === '/api/ads/verify-completion' && method === 'POST') {
    const body = await readJsonBody(req);
    const ads = getAdConfig();
    const sessionId = sanitizeId(body.sessionId, 120);
    const nonce = sanitizeString(body.nonce, 2000);
    const planId = sanitizeId(body.planId, 80);
    const deviceId = sanitizeString(body.deviceId, 128);

    if (!sessionId || !nonce) {
      return jsonResponse({ error: 'অবৈধ বিজ্ঞাপন সেশন তথ্য।' }, 400);
    }
    const verified = verifySessionToken(nonce);
    if (!verified || verified.sessionId !== sessionId) {
      return jsonResponse({ error: 'কোনো বৈধ সেশন পাওয়া যায়নি। আবার চেষ্টা করুন।', code: 'SESSION_NOT_FOUND' }, 403);
    }
    if (!deviceId || !timingSafeEqualStrings(verified.deviceId, deviceId)) {
      return jsonResponse({ error: 'এই সেশনটি আপনার ডিভাইসের সাথে মেলে না।', code: 'DEVICE_MISMATCH' }, 403);
    }
    if (planId && verified.planId !== planId) {
      return jsonResponse({ error: 'সেশনটি নির্বাচিত বাটনের সাথে মেলে না।', code: 'PLAN_MISMATCH' }, 403);
    }
    if (Date.now() > verified.expiresAtMs) {
      return jsonResponse({ error: '৩০ মিনিটের বেশি সময় পার হওয়ায় সেশনের মেয়াদ শেষ হয়েছে।' }, 410);
    }
    if (ads.requireS2sWebhook) {
      return jsonResponse(
        {
          verified: false,
          waitingForWebhook: true,
          message: 'বিজ্ঞাপন নেটওয়ার্ক সার্ভারের নিশ্চিতকরণের অপেক্ষায় আছে...',
        },
        202
      );
    }
    const elapsedSec = (Date.now() - verified.startedAtMs) / 1000;
    const requiredSec = Math.max(20, verified.requiredSec);
    if (elapsedSec < requiredSec - 0.5) {
      return jsonResponse(
        {
          verified: false,
          error: `বিজ্ঞাপন সম্পূর্ণ হয়নি। আরও ${Math.ceil(requiredSec - elapsedSec)} সেকেন্ড অপেক্ষা করুন।`,
        },
        400
      );
    }

    return jsonResponse({
      verified: true,
      sessionId: verified.sessionId,
      method: 'rewarded_elapsed_verified',
    });
  }

  // 5. Claim key after Rewarded Ad completion
  if (pathname === '/api/keys/claim' && method === 'POST') {
    const body = await readJsonBody(req);
    const sessionId = sanitizeId(body.sessionId, 120);
    const nonce = sanitizeString(body.nonce, 2000);
    const planId = sanitizeId(body.planId, 80);
    const deviceId = sanitizeString(body.deviceId, 128);
    const providedWorkerSession = sanitizeString(body.session, 500);

    if (!sessionId || !nonce) {
      return jsonResponse({ error: 'সেশন তথ্য অনুপস্থিত।' }, 400);
    }
    const verified = verifySessionToken(nonce);
    if (!verified || verified.sessionId !== sessionId) {
      return jsonResponse({ error: 'অবৈধ সেশন যাচাই।', code: 'SESSION_NOT_FOUND' }, 403);
    }
    if (!deviceId || !timingSafeEqualStrings(verified.deviceId, deviceId)) {
      return jsonResponse({ error: 'এই সেশনটি আপনার ডিভাইসের সাথে মেলে না।', code: 'DEVICE_MISMATCH' }, 403);
    }
    if (planId && verified.planId !== planId) {
      return jsonResponse({ error: 'সেশনটি নির্বাচিত বাটনের সাথে মেলে না।', code: 'PLAN_MISMATCH' }, 403);
    }
    if (Date.now() > verified.expiresAtMs) {
      return jsonResponse({ error: '৩০ মিনিটের বেশি সময় পার হওয়ায় সেশনের মেয়াদ শেষ হয়েছে।' }, 410);
    }

    const elapsedSec = (Date.now() - verified.startedAtMs) / 1000;
    const requiredSec = Math.max(20, verified.requiredSec);
    if (elapsedSec < requiredSec - 0.5) {
      return jsonResponse({ error: `কমপক্ষে ${requiredSec} সেকেন্ড অপেক্ষা না করা পর্যন্ত কি তৈরি হবে না।` }, 403);
    }

    const workerSession = providedWorkerSession || verified.workerSession;
    if (!timingSafeEqualStrings(workerSession, verified.workerSession)) {
      return jsonResponse({ error: 'বৈধ Worker সেশন পাওয়া যায়নি।' }, 403);
    }

    const claimRes = await callWorkerPublic('/claim', { session: workerSession });
    if (!claimRes.ok) {
      return jsonResponse(
        { error: claimRes.error, code: claimRes.code },
        claimRes.code === 'API_NOT_CONFIGURED' ? 503 : claimRes.status
      );
    }

    const extracted = extractWorkerKey(claimRes.data);
    if (!extracted.key) {
      return jsonResponse({ error: API_FAILED_MSG, code: 'WORKER_ERROR' }, 502);
    }

    const nowIso = new Date().toISOString();
    const finalExpiresAt =
      extracted.expiresAt || new Date(Date.now() + verified.durationSeconds * 1000).toISOString();
    const keyId = `key-${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const dayKey = nowIso.slice(0, 10);
    const claimProof = signClaimProof({
      keyId,
      keyValue: extracted.key,
      planId: verified.planId,
      sessionId: verified.sessionId,
      method: 'rewarded_ad',
    });

    return jsonResponse(
      {
        id: keyId,
        key: extracted.key,
        planId: verified.planId,
        planLabel: verified.planLabel,
        durationSeconds: verified.durationSeconds,
        createdAt: nowIso,
        expiresAt: finalExpiresAt,
        source: 'external',
        method: 'rewarded_ad',
        sessionId: verified.sessionId,
        claimProof,
        clientFingerprint: hashIp(`dev:${verified.deviceId}`),
        dayKey,
        serverNow: nowIso,
      },
      201
    );
  }

  // 6. S2S Rewarded Ad webhook placeholder (uses AD_WEBHOOK_SECRET from env)
  if (pathname === '/api/ads/webhook' && method === 'POST') {
    const storedSecret = (process.env.AD_WEBHOOK_SECRET || '').trim();
    if (!storedSecret) {
      return jsonResponse({ error: 'Webhook secret is not configured.' }, 503);
    }
    const body = await readJsonBody(req);
    const providedSecret =
      req.headers.get('x-ad-webhook-secret') || (typeof body.secret === 'string' ? body.secret : '');
    if (!timingSafeEqualStrings(providedSecret, storedSecret)) {
      return jsonResponse({ error: 'Invalid webhook signature.' }, 401);
    }
    return jsonResponse({ ok: true, status: 'verified' });
  }

  // 7. Public /api/verify info endpoint
  if (pathname === '/api/verify' && (method === 'GET' || method === 'POST')) {
    return jsonResponse(
      {
        valid: false,
        status: 'worker_managed',
        message: 'কি যাচাই সরাসরি Cloudflare Worker সিস্টেমে পরিচালিত হয়।',
      },
      501
    );
  }

  // ==========================================
  // Protected Admin Routes (Firebase Google ID Token required)
  // ==========================================
  if (pathname.startsWith('/api/admin/')) {
    const authCheck = await verifyGoogleAdmin(req);
    if (!authCheck.ok) return authCheck.response;

    if (pathname === '/api/admin/worker/status' && method === 'GET') {
      return jsonResponse(getWorkerConfigStatus());
    }

    if (pathname === '/api/admin/worker/test' && method === 'POST') {
      const result = await callWorkerAdmin('/admin/list', {});
      if (!result.ok) {
        return jsonResponse(
          { ok: false, connected: false, error: result.error, rawError: result.rawError },
          result.status
        );
      }
      const items = extractWorkerList(result.data);
      return jsonResponse({ ok: true, connected: true, count: items.length, items });
    }

    if (pathname === '/api/admin/worker/button' && method === 'POST') {
      const body = await readJsonBody(req);
      const id = sanitizeId(body.id);
      const seconds = Math.max(60, Math.floor(Number(body.seconds) || 7200));
      const dailyTotal = Math.max(0, Math.floor(Number(body.dailyTotal) || 0));
      const dailyDevice = Math.max(0, Math.floor(Number(body.dailyDevice) || 0));
      const active = Boolean(body.active);
      if (!id) {
        return jsonResponse({ ok: false, error: 'বাটন আইডি প্রয়োজন।' }, 400);
      }
      let result = await callWorkerAdmin('/admin/button', {
        id,
        seconds,
        dailyTotal,
        dailyDevice,
        active,
      });
      if (!result.ok && dailyTotal === 0) {
        const retry = await callWorkerAdmin('/admin/button', {
          id,
          seconds,
          dailyTotal: 100000,
          dailyDevice: Math.max(1, dailyDevice || 5),
          active,
        });
        if (retry.ok) result = retry;
      }
      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.error, rawError: result.rawError }, result.status);
      }
      return jsonResponse({ ok: true, data: result.data });
    }

    if (pathname === '/api/admin/worker/buttons/sync-all' && method === 'POST') {
      const body = await readJsonBody(req);
      const rawButtons = Array.isArray(body.buttons) ? body.buttons : [];
      if (rawButtons.length === 0) {
        return jsonResponse({ ok: true, synced: 0, failed: 0, errors: [] });
      }
      let synced = 0;
      let failed = 0;
      const errors: string[] = [];
      for (const raw of rawButtons.slice(0, 100)) {
        const item = raw as Record<string, unknown>;
        const id = sanitizeId(item?.id);
        if (!id) continue;
        const seconds = Math.max(60, Math.floor(Number(item?.seconds) || 7200));
        const dailyTotal = Math.max(0, Math.floor(Number(item?.dailyTotal) || 0));
        const dailyDevice = Math.max(0, Math.floor(Number(item?.dailyDevice) || 0));
        const active = Boolean(item?.active);
        let r = await callWorkerAdmin('/admin/button', {
          id,
          seconds,
          dailyTotal,
          dailyDevice,
          active,
        });
        if (!r.ok && dailyTotal === 0) {
          const retry = await callWorkerAdmin('/admin/button', {
            id,
            seconds,
            dailyTotal: 100000,
            dailyDevice: Math.max(1, dailyDevice || 5),
            active,
          });
          if (retry.ok) r = retry;
        }
        if (r.ok) synced += 1;
        else {
          failed += 1;
          const extra = r.rawError ? ` [${r.rawError.slice(0, 60)}]` : '';
          errors.push(`${id}: ${r.error}${extra}`);
        }
      }
      return jsonResponse(
        { ok: failed === 0, synced, failed, errors },
        failed > 0 && synced === 0 ? 502 : 200
      );
    }

    if (pathname === '/api/admin/worker/key' && method === 'POST') {
      const body = await readJsonBody(req);
      const seconds = Math.max(60, Math.min(864000000, Math.floor(Number(body.seconds) || 3600)));
      const result = await callWorkerAdmin('/admin/key', { seconds });
      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.error }, result.status);
      }
      const extracted = extractWorkerKey(result.data);
      if (!extracted.key) {
        return jsonResponse({ ok: false, error: API_FAILED_MSG }, 502);
      }
      return jsonResponse(
        {
          ok: true,
          key: extracted.key,
          hint: extracted.hint,
          expiresAt: extracted.expiresAt || new Date(Date.now() + seconds * 1000).toISOString(),
          seconds,
          raw: result.data,
        },
        201
      );
    }

    if (pathname === '/api/admin/worker/list' && method === 'POST') {
      const result = await callWorkerAdmin('/admin/list', {});
      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.error, items: [] }, result.status);
      }
      return jsonResponse({
        ok: true,
        items: extractWorkerList(result.data),
        raw: result.data,
      });
    }

    if (pathname === '/api/admin/worker/revoke' && method === 'POST') {
      const body = await readJsonBody(req);
      const hint = sanitizeString(body.hint, 120);
      if (!hint) {
        return jsonResponse({ ok: false, error: 'বাতিল করার জন্য কি-এর hint প্রয়োজন।' }, 400);
      }
      const result = await callWorkerAdmin('/admin/revoke', { hint });
      if (!result.ok) {
        return jsonResponse({ ok: false, error: result.error }, result.status);
      }
      return jsonResponse({ ok: true, data: result.data });
    }

    if (pathname === '/api/admin/settings/ads' && method === 'GET') {
      const ads = getAdConfig();
      return jsonResponse({
        ads: {
          ...ads,
          hasWebhookSecret: Boolean(process.env.AD_WEBHOOK_SECRET?.trim()),
          webhookSecretHint: process.env.AD_WEBHOOK_SECRET?.trim() ? 'ENV থেকে সেট' : '',
        },
      });
    }

    if (pathname === '/api/admin/settings/ads' && method === 'PUT') {
      const body = await readJsonBody(req);
      const current = getAdConfig();
      const allowed: AdConfigResponse['provider'][] = [
        'verified_preview',
        'google_gpt',
        'unity_rewarded',
        'applovin_max',
        'custom_s2s',
      ];
      const provider = allowed.includes(body.provider as AdConfigResponse['provider'])
        ? (body.provider as AdConfigResponse['provider'])
        : current.provider;
      runtimeAdConfig = {
        provider,
        providerLabel: sanitizeString(body.providerLabel, 100, current.providerLabel),
        appId: sanitizeString(body.appId, 160),
        unitId: sanitizeString(body.unitId, 200),
        minWatchSeconds: Math.max(20, Math.min(300, Math.floor(Number(body.minWatchSeconds) || current.minWatchSeconds))),
        requireS2sWebhook: Boolean(body.requireS2sWebhook),
        rateLimitMaxPerHour: Math.max(1, Math.min(200, Math.floor(Number(body.rateLimitMaxPerHour) || current.rateLimitMaxPerHour))),
        rateLimitCooldownSeconds: Math.max(0, Math.min(3600, Math.floor(Number(body.rateLimitCooldownSeconds ?? current.rateLimitCooldownSeconds)))),
        simulateFailureOnceForTest: Boolean(body.simulateFailureOnceForTest),
      };
      return jsonResponse({
        ads: {
          ...runtimeAdConfig,
          hasWebhookSecret: Boolean(process.env.AD_WEBHOOK_SECRET?.trim()),
          webhookSecretHint: process.env.AD_WEBHOOK_SECRET?.trim() ? 'ENV থেকে সেট' : '',
        },
      });
    }

    if (pathname === '/api/admin/keys/sync-status' && method === 'POST') {
      return jsonResponse({ ok: true });
    }
  }

  return jsonResponse({ error: 'API endpoint পাওয়া যায়নি।' }, 404);
}
