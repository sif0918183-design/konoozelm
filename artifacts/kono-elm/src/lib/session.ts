import { createHmac, randomBytes } from 'node:crypto';
import {
  buildSessionPayload,
  constantTimeEqualHex,
  parseSessionToken,
  sessionKey,
  sessionTtlMs
} from './session-format';

/**
 * Issues an HMAC-signed session token: stateless to verify, bound to an expiry,
 * and unique per login thanks to the nonce.
 */
export function createSessionToken(): string | null {
  const key = sessionKey();
  if (!key) return null;

  const expiresAt = Date.now() + sessionTtlMs();
  const nonce = randomBytes(16).toString('hex');
  const payload = buildSessionPayload(expiresAt, nonce);
  const signature = createHmac('sha256', key).update(payload).digest('hex');

  return `${payload}.${signature}`;
}

export function verifySessionToken(token: string | null | undefined): boolean {
  const key = sessionKey();
  if (!key) return false;

  const parsed = parseSessionToken(token);
  if (!parsed) return false;

  const expected = createHmac('sha256', key).update(parsed.payload).digest('hex');
  if (!constantTimeEqualHex(expected, parsed.signature)) return false;

  return parsed.expiresAt > Date.now();
}
