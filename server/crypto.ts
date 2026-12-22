import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

// Fallback key kept strictly in process memory if ENCRYPTION_KEY env var is not configured.
// Admin panel shows a clear notice recommending setting ENCRYPTION_KEY in Secrets for restart persistence.
const ephemeralMasterSecret = crypto.randomBytes(32);

export function isEncryptionKeyConfigured(): boolean {
  return Boolean(process.env.ENCRYPTION_KEY && process.env.ENCRYPTION_KEY.trim().length >= 8);
}

function getEncryptionKeyBuffer(): Buffer {
  const envKey = process.env.ENCRYPTION_KEY?.trim();
  if (envKey && envKey.length >= 8) {
    return crypto.createHash('sha256').update(`keyvault-aes-v1:${envKey}`).digest();
  }
  return ephemeralMasterSecret;
}

export interface EncryptedPayload {
  iv: string;
  tag: string;
  data: string;
  hint: string;
}

export function maskSecret(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 4) {
    return '•'.repeat(Math.max(4, trimmed.length));
  }
  return `••••••${trimmed.slice(-4)}`;
}

export function encryptSecret(plaintext: string): EncryptedPayload {
  const key = getEncryptionKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
    hint: maskSecret(plaintext),
  };
}

export function decryptSecret(payload: EncryptedPayload | null | undefined): string | null {
  if (!payload || !payload.iv || !payload.tag || !payload.data) return null;
  try {
    const key = getEncryptionKeyBuffer();
    const iv = Buffer.from(payload.iv, 'base64');
    const tag = Buffer.from(payload.tag, 'base64');
    const data = Buffer.from(payload.data, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPasswordHash(password: string, storedHash: string, storedSalt: string): boolean {
  if (!password || !storedHash || !storedSalt) return false;
  try {
    const derived = crypto.scryptSync(password, storedSalt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare dummy buffer to reduce timing discrepancy
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

const ipHashSalt = process.env.IP_HASH_SALT || 'keyvault-ip-privacy-v1';

export function hashIp(rawIp: string): string {
  const normalized = (rawIp || 'unknown').trim().slice(0, 64);
  return crypto.createHmac('sha256', ipHashSalt).update(normalized).digest('hex').slice(0, 24);
}

export function generateNonce(byteLength = 24): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

function isPrivateIpAddress(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '0.0.0.0' || normalized === '::') return true;
  if (normalized.startsWith('::ffff:')) {
    return isPrivateIpAddress(normalized.slice(7));
  }
  if (net.isIPv4(normalized)) {
    const octets = normalized.split('.').map((n) => Number.parseInt(n, 10));
    const [a, b] = octets;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe80:')) return true;
    return false;
  }
  return true;
}

export async function validateSafeExternalUrl(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'অবৈধ URL ফরম্যাট। সঠিক https:// ঠিকানা দিন।' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'শুধুমাত্র http অথবা https প্রোটোকল অনুমোদিত।' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { ok: false, error: 'নিরাপত্তার কারণে লোকাল বা ইন্টারনাল ঠিকানা ব্যবহার করা যাবে না।' };
  }

  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) {
      return { ok: false, error: 'নিরাপত্তার কারণে প্রাইভেট বা লুপব্যাক IP ঠিকানা অনুমোদিত নয়।' };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length) {
      return { ok: false, error: 'ডোমেইনটি খুঁজে পাওয়া যায়নি।' };
    }
    for (const rec of records) {
      if (isPrivateIpAddress(rec.address)) {
        return { ok: false, error: 'ডোমেইনটি একটি প্রাইভেট/নন-পাবলিক IP-তে নির্দেশ করছে, যা অনুমোদিত নয়।' };
      }
    }
  } catch {
    return { ok: false, error: 'DNS লুকআপে সমস্যা হয়েছে। ডোমেইন নামটি যাচাই করুন।' };
  }

  return { ok: true, url: parsed };
}

export function extractByDotPath(obj: unknown, dotPath: string): unknown {
  if (!obj || typeof obj !== 'object' || !dotPath.trim()) return undefined;
  const segments = dotPath
    .trim()
    .split('.')
    .map((s) => s.trim())
    .filter(Boolean);
  let current: unknown = obj;
  for (const seg of segments) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    if (seg === '__proto__' || seg === 'constructor' || seg === 'prototype') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[seg];
  }
  return current;
}
