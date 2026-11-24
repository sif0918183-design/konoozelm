/**
 * Tests for the signed admin session token and the login throttle.
 * Run with: pnpm --filter kono-elm test:security
 */

import { createHmac } from 'node:crypto';

process.env.ADMIN_PASSWORD = 'test-secret-value';
process.env.ADMIN_AUTH_MAX_FAILURES = '3';

import { createSessionToken, verifySessionToken } from '../src/lib/session';
import { buildSessionPayload } from '../src/lib/session-format';
import { checkAuthRateLimit, clearAuthFailures, recordAuthFailure } from '../src/lib/rate-limit';

let failures = 0;
let checks = 0;

function check(label: string, actual: boolean, expected: boolean) {
  checks++;
  if (actual !== expected) {
    failures++;
    console.error(`✗ ${label}: expected ${expected}, got ${actual}`);
  } else {
    console.log(`✓ ${label}`);
  }
}

function sign(payload: string, key = process.env.ADMIN_PASSWORD as string): string {
  return createHmac('sha256', key).update(payload).digest('hex');
}

function tokenFor(expiresAt: number, key = process.env.ADMIN_PASSWORD as string): string {
  const payload = buildSessionPayload(expiresAt, 'a'.repeat(32));
  return `${payload}.${sign(payload, key)}`;
}

/** Mirrors the Edge middleware verification, to prove both runtimes agree. */
async function verifyEdge(token: string): Promise<boolean> {
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const payload = parts.slice(0, 3).join('.');
  const signature = parts[3];
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(process.env.ADMIN_PASSWORD as string),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const digest = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(payload));
  const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex === signature && Number(parts[1]) > Date.now();
}

async function main() {
  const token = createSessionToken();

  check('token is created', Boolean(token), true);
  check('token is not the old base64 password', token !== Buffer.from('test-secret-value:test-secret-value').toString('base64'), true);
  check('token has four parts', (token as string).split('.').length === 4, true);
  check('valid token verifies (Node runtime)', verifySessionToken(token), true);

  const [version, expires, nonce] = (token as string).split('.');
  check(
    'tampered expiry is rejected',
    verifySessionToken(`${version}.${Number(expires) + 900000}.${nonce}.${(token as string).split('.')[3]}`),
    false
  );
  check(
    'tampered signature is rejected',
    verifySessionToken(`${version}.${expires}.${nonce}.${'0'.repeat(64)}`),
    false
  );
  check('expired token is rejected', verifySessionToken(tokenFor(Date.now() - 1000)), false);
  check('token signed with another key is rejected', verifySessionToken(tokenFor(Date.now() + 60000, 'wrong-key')), false);
  check('malformed token is rejected', verifySessionToken('not-a-token'), false);

  const edgeValid = await verifyEdge(token as string);
  check('Edge middleware agrees with Node on a valid token', edgeValid, true);
  const edgeTampered = await verifyEdge(tokenFor(Date.now() + 60000, 'wrong-key'));
  check('Edge middleware rejects a forged token', edgeTampered, false);

  // --- throttle -------------------------------------------------------------
  const key = 'test-client';
  clearAuthFailures(key);
  check('first attempt allowed', checkAuthRateLimit(key).allowed, true);
  recordAuthFailure(key);
  recordAuthFailure(key);
  check('third attempt still allowed', checkAuthRateLimit(key).allowed, true);
  recordAuthFailure(key);
  check('attempt after the limit is blocked', checkAuthRateLimit(key).allowed, false);
  check('block reports a retry delay', checkAuthRateLimit(key).retryAfterSeconds > 0, true);
  clearAuthFailures(key);
  check('successful login clears the counter', checkAuthRateLimit(key).allowed, true);

  console.log(`\n${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exit(1);

}

main();
