import type { UserRole } from '../../shared/types.ts';

const te = new TextEncoder();
const td = new TextDecoder();

export function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(str: string): Uint8Array {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  return fromBase64(s + pad);
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', te.encode(text));
  return toHex(digest);
}

export async function hmacSha256Hex(secret: string, message: Uint8Array | string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    te.encode(secret.trim()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const data = typeof message === 'string' ? te.encode(message) : message;
  const sig = await crypto.subtle.sign('HMAC', key, data as BufferSource);
  return toHex(sig);
}

export async function hashPassword(password: string, iterations = 100000): Promise<string> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = toHex(saltBytes);
  const baseKey = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(salt), iterations },
    baseKey,
    256,
  );
  return `pbkdf2_sha256:${iterations}:${salt}:${toHex(derived)}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.trim().split(':');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
    return false;
  }
  const iterations = Number(parts[1]);
  const salt = parts[2];
  const expectedHex = parts[3];
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 600000) return false;

  const baseKey = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(salt), iterations },
    baseKey,
    256,
  );
  return timingSafeEqualStr(toHex(derived), expectedHex.toLowerCase());
}

export async function encryptPayloadAesGcm(obj: unknown, secretB64: string): Promise<string> {
  const keyBytes = fromBase64(secretB64);
  if (keyBytes.length !== 32) {
    throw new Error('PAYLOAD_SECRET must be 32 bytes base64');
  }
  const key = await crypto.subtle.importKey('raw', keyBytes as BufferSource, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const pt = te.encode(JSON.stringify(obj));
  const ctBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, pt);
  const ct = new Uint8Array(ctBuf);
  const combined = new Uint8Array(12 + ct.length);
  combined.set(iv, 0);
  combined.set(ct, 12);
  return toBase64Url(combined);
}

export async function decryptPayloadAesGcm<T = Record<string, unknown>>(token: string, secretB64: string): Promise<T> {
  const keyBytes = fromBase64(secretB64);
  if (keyBytes.length !== 32) {
    throw new Error('PAYLOAD_SECRET must be 32 bytes base64');
  }
  const combined = fromBase64Url(token);
  if (combined.length < 28) {
    throw new Error('Encrypted payload truncated');
  }
  const iv = combined.slice(0, 12);
  const ct = combined.slice(12);
  const key = await crypto.subtle.importKey('raw', keyBytes as BufferSource, { name: 'AES-GCM' }, false, ['decrypt']);
  const ptBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  return JSON.parse(td.decode(new Uint8Array(ptBuf))) as T;
}

// Persistent session token (400-day Chromium cookie max-age, sliding-renewed on every request)
export const SESSION_COOKIE_NAME = 'squash_session';
export const COOKIE_MAX_AGE_SEC = 400 * 24 * 60 * 60; // 34,560,000s (Chromium max)
const TOKEN_TTL_SEC = 10 * 365 * 24 * 60 * 60; // 10y inner TTL (re-issued on sliding refresh)

interface SessionPayload {
  v: number; // role session_version from D1
  r?: UserRole; // omitted on legacy tokens -> treated as 'shared'
  iat: number;
  exp: number;
}

export async function createSessionToken(
  sessionVersion: number,
  secret: string,
  role: UserRole = 'shared',
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = { v: sessionVersion, r: role, iat: now, exp: now + TOKEN_TTL_SEC };
  const body = toBase64Url(te.encode(JSON.stringify(payload)));
  const sig = await hmacSha256Hex(secret, body);
  return `${body}.${sig}`;
}

export async function verifySessionToken(
  token: string | null | undefined,
  expectedVersion: number | { owner: number; shared: number },
  secret: string,
): Promise<{ valid: boolean; needsRefresh: boolean; role: UserRole }> {
  if (!token || !token.includes('.')) return { valid: false, needsRefresh: false, role: 'shared' };
  const [body, sig] = token.split('.', 2);
  if (!body || !sig) return { valid: false, needsRefresh: false, role: 'shared' };
  const expectedSig = await hmacSha256Hex(secret, body);
  if (!timingSafeEqualStr(sig, expectedSig)) return { valid: false, needsRefresh: false, role: 'shared' };
  try {
    const parsed = JSON.parse(td.decode(fromBase64Url(body))) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    const role: UserRole = parsed.r === 'owner' ? 'owner' : 'shared';
    const targetVer = typeof expectedVersion === 'number' ? expectedVersion : expectedVersion[role];
    if (parsed.v !== targetVer) return { valid: false, needsRefresh: false, role: 'shared' };
    if (typeof parsed.exp !== 'number' || parsed.exp < now) return { valid: false, needsRefresh: false, role: 'shared' };
    // Refresh sliding cookie if older than 24 hours so every active day resets the 400-day timer!
    const needsRefresh = now - (parsed.iat || 0) >= 86400;
    return { valid: true, needsRefresh, role };
  } catch {
    return { valid: false, needsRefresh: false, role: 'shared' };
  }
}

export function buildSessionCookieHeader(token: string, requestUrl: string): string {
  const isHttps = requestUrl.startsWith('https://');
  const parts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${COOKIE_MAX_AGE_SEC}`,
    `Expires=${new Date(Date.now() + COOKIE_MAX_AGE_SEC * 1000).toUTCString()}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearCookieHeader(requestUrl: string): string {
  const isHttps = requestUrl.startsWith('https://');
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) return part.slice(eq + 1).trim();
  }
  return null;
}

export async function verifyWebhookRequest(
  request: Request,
  secret: string,
): Promise<{ valid: boolean; bodyBytes: Uint8Array }> {
  const ts = request.headers.get('X-Squash-Timestamp') || '';
  const sig = request.headers.get('X-Squash-Signature') || '';
  if (!ts || !sig || !/^\d+$/.test(ts)) {
    return { valid: false, bodyBytes: new Uint8Array() };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - Number(ts)) > 600) {
    return { valid: false, bodyBytes: new Uint8Array() };
  }
  const url = new URL(request.url);
  const bodyBuf = await request.arrayBuffer();
  const bodyBytes = new Uint8Array(bodyBuf);
  const prefix = te.encode(`${ts}.${request.method.toUpperCase()}.${url.pathname}.`);
  const combined = new Uint8Array(prefix.length + bodyBytes.length);
  combined.set(prefix, 0);
  combined.set(bodyBytes, prefix.length);
  const expected = await hmacSha256Hex(secret, combined);
  return { valid: timingSafeEqualStr(sig.toLowerCase(), expected.toLowerCase()), bodyBytes };
}
