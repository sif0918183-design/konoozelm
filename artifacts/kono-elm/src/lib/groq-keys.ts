/**
 * Groq key pool with failover rotation.
 *
 * Requests start on the first key; when a key fails the next one takes over and
 * after the last key the rotation wraps back to the first. A failing key is
 * parked for a cooldown (the TPM window Groq reports, or a fixed penalty for
 * invalid/unknown errors), so a rate-limited key is skipped instead of retried
 * in a tight loop and the three quotas are used in turn.
 *
 * The keys are Worker secrets, never source: `GROQ_API_KEY_1` through
 * `GROQ_API_KEY_3`, or `GROQ_API_KEYS="k1,k2,k3"` for a one-line rotation and
 * for the tests, which must never touch the production keys.
 */

const NUMBERED_SECRETS = ['GROQ_API_KEY_1', 'GROQ_API_KEY_2', 'GROQ_API_KEY_3'];

const KEY_PREFIX = 'gsk_';
const MIN_REDACTABLE_LENGTH = 4;

const coolingUntil = new Map<string, number>();
let activeIndex = 0;

export function getGroqKeys(): string[] {
  const override = process.env.GROQ_API_KEYS;
  if (override) {
    return override
      .split(',')
      .map((key) => key.trim())
      .filter(Boolean);
  }

  const numbered = NUMBERED_SECRETS.map((name) => (process.env[name] || '').trim()).filter(Boolean);
  if (numbered.length > 0) return numbered;

  const single = (process.env.GROQ_API_KEY || '').trim();
  return single ? [single] : [];
}

export function groqKeyCount(): number {
  return getGroqKeys().length;
}

/** Test hook: forget every cooldown and start again from the first key. */
export function resetGroqKeyRotation(): void {
  coolingUntil.clear();
  activeIndex = 0;
}

export interface GroqKeyLease {
  key: string;
  index: number;
  /** > 0 only when every key is cooling down: how long to wait before retrying. */
  waitMs: number;
}

/**
 * Picks the key to use now. Stays on the working key as long as it is healthy;
 * after a failure `markGroqKeyFailed` moves the cursor forward.
 */
export function acquireGroqKey(now = Date.now()): GroqKeyLease {
  const keys = getGroqKeys();
  if (keys.length === 0) {
    throw new Error('No Groq API keys are configured (set the GROQ_API_KEY_1..3 secrets)');
  }

  if (activeIndex >= keys.length) activeIndex = 0;

  const isAvailable = (index: number): boolean => (coolingUntil.get(keys[index]) ?? 0) <= now;

  for (let step = 0; step < keys.length; step++) {
    const index = (activeIndex + step) % keys.length;
    if (isAvailable(index)) {
      activeIndex = index;
      return { key: keys[index], index, waitMs: 0 };
    }
  }

  const earliest = keys
    .map((key) => coolingUntil.get(key) ?? 0)
    .reduce((min, value) => (value < min ? value : min), Number.MAX_SAFE_INTEGER);

  return { key: keys[activeIndex], index: activeIndex, waitMs: Math.max(0, earliest - now) };
}

export function markGroqKeyFailed(index: number, cooldownMs: number, now = Date.now()): void {
  const keys = getGroqKeys();
  const key = keys[index];
  if (!key) return;

  coolingUntil.set(key, now + Math.max(0, cooldownMs));
  activeIndex = (index + 1) % keys.length;
}

export function markGroqKeySucceeded(index: number): void {
  const keys = getGroqKeys();
  const key = keys[index];
  if (!key) return;

  coolingUntil.delete(key);
  activeIndex = index;
}

/** Diagnostics for the admin/CLI: no key material, only indices and cooldowns. */
export function groqKeyStatus(now = Date.now()): {
  total: number;
  activeIndex: number;
  keys: { index: number; coolingMs: number }[];
} {
  const keys = getGroqKeys();
  return {
    total: keys.length,
    activeIndex,
    keys: keys.map((key, index) => ({
      index,
      coolingMs: Math.max(0, (coolingUntil.get(key) ?? 0) - now)
    }))
  };
}

/** Strips any configured key from a string before it reaches a log or an error. */
export function redactGroqKeys(text: string): string {
  if (!text) return text;

  return getGroqKeys().reduce(
    (safe, key) => (key.length >= MIN_REDACTABLE_LENGTH ? safe.split(key).join(`${KEY_PREFIX}***`) : safe),
    text
  );
}
