/**
 * Session token format, shared by the Node runtime (session.ts) and the Edge
 * middleware. Keep this file dependency-free: middleware bundles it.
 *
 * Token shape: v1.<expiresAtMs>.<nonceHex>.<hmacSha256Hex>
 * The nonce makes every login token unique even for identical timing.
 */

export const SESSION_COOKIE = 'admin_session';
export const SESSION_VERSION = 'v1';

const NONCE_LENGTH = 32;
const SIGNATURE_LENGTH = 64;

export interface ParsedSession {
  payload: string;
  expiresAt: number;
  signature: string;
}

export function sessionTtlMs(): number {
  const hours = Number(process.env.ADMIN_SESSION_TTL_HOURS || 24);
  const safeHours = Number.isFinite(hours) && hours > 0 ? hours : 24;
  return safeHours * 60 * 60 * 1000;
}

export function sessionKey(): string | null {
  return process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || null;
}

export function buildSessionPayload(expiresAt: number, nonce: string): string {
  return `${SESSION_VERSION}.${expiresAt}.${nonce}`;
}

export function parseSessionToken(token: string | null | undefined): ParsedSession | null {
  if (!token) return null;

  const parts = token.split('.');
  if (parts.length !== 4) return null;

  const [version, expiresRaw, nonce, signature] = parts;
  if (version !== SESSION_VERSION) return null;

  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || expiresAt <= 0) return null;

  if (!/^[0-9a-f]+$/.test(nonce) || nonce.length !== NONCE_LENGTH) return null;
  if (!/^[0-9a-f]+$/.test(signature) || signature.length !== SIGNATURE_LENGTH) return null;

  return {
    payload: `${version}.${expiresRaw}.${nonce}`,
    expiresAt,
    signature
  };
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
