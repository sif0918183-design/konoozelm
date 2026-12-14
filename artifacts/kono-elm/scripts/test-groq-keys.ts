/**
 * Proves the Groq key rotation against a real local HTTP server: the first key
 * is used, a failing key is parked and the next one takes over, and after the
 * last key the rotation wraps back to the first.
 *
 * Run with: pnpm --filter kono-elm test:keys
 */

import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { generateBookDescription } from '../src/lib/groq';
import {
  getGroqKeys,
  groqKeyStatus,
  resetGroqKeyRotation
} from '../src/lib/groq-keys';

let failures = 0;
let checks = 0;

function check(label: string, actual: unknown, expected: unknown) {
  checks++;
  if (actual !== expected) {
    failures++;
    console.error(`✗ ${label}: expected ${expected}, got ${actual}`);
  } else {
    console.log(`✓ ${label}`);
  }
}

const LONG_DESCRIPTION = 'وصف أصلي طويل بما يكفي لتجاوز حد البحث في الويب أثناء الاختبار، ويصف محتوى الكتاب.';

/** Per-key queue of statuses; once a queue is empty the server answers 200. */
let statusByKey: Record<string, number[]> = {};
let requestLog: string[] = [];

function startServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const auth = req.headers.authorization || '';
    const key = auth.replace(/^Bearer\s+/i, '');
    requestLog.push(key);

    const queue = statusByKey[key] || [];
    const status = queue.length > 0 ? queue.shift() as number : 200;

    if (status === 200) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        choices: [{
          message: {
            content: JSON.stringify({
              seoTitle: `عنوان من ${key}`,
              description: `وصف مولد بواسطة ${key} من الخادم المحلي للتجربة.`
            })
          }
        }]
      }));
      return;
    }

    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      error: { message: `failure for ${key}: rate limit reached on tokens per minute (TPM). Please try again in 0.1s.` }
    }));
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((done) => server.close(() => done()))
      });
    });
  });
}

function reset(keys: string) {
  process.env.GROQ_API_KEYS = keys;
  process.env.GROQ_MAX_ATTEMPTS = '4';
  process.env.GROQ_MAX_COOLDOWN_WAIT_MS = '5000';
  process.env.GROQ_INVALID_KEY_COOLDOWN_MS = '3600000';
  process.env.OPENAI_API_KEY = '';
  resetGroqKeyRotation();
  statusByKey = {};
  requestLog = [];
}

async function generate() {
  return generateBookDescription(
    'كتاب تجريبي',
    'مؤلف',
    'ar',
    'قسم',
    undefined,
    LONG_DESCRIPTION
  );
}

async function main() {
  const server = await startServer();
  process.env.GROQ_API_URL = `${server.url}/v1/chat/completions`;

  // --- 0. the pool comes from the environment, never from the source -------
  delete process.env.GROQ_API_KEYS;
  delete process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY_1;
  delete process.env.GROQ_API_KEY_2;
  delete process.env.GROQ_API_KEY_3;
  check('no secrets means an empty pool', getGroqKeys().length, 0);

  process.env.GROQ_API_KEY_1 = 'gsk_one';
  process.env.GROQ_API_KEY_3 = 'gsk_three';
  check('numbered secrets are read in order', getGroqKeys().join(','), 'gsk_one,gsk_three');

  process.env.GROQ_API_KEY = 'gsk_legacy';
  check('numbered secrets win over the single one', getGroqKeys().join(','), 'gsk_one,gsk_three');

  delete process.env.GROQ_API_KEY_1;
  delete process.env.GROQ_API_KEY_3;
  check('the single secret is the fallback', getGroqKeys().join(','), 'gsk_legacy');

  delete process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEYS = 'k1,k2';
  check('the comma list wins over everything', getGroqKeys().join(','), 'k1,k2');

  // --- 1. first key fails → second key takes over ---------------------------
  reset('key-one,key-two,key-three');
  statusByKey = { 'key-one': [429], 'key-two': [], 'key-three': [] };

  const first = await generate();
  check('request order starts with key 1 then key 2', requestLog.slice(0, 2).join(','), 'key-one,key-two');
  check('key 3 was not needed', requestLog.includes('key-three'), false);
  check('content comes from the second key', first.description.includes('key-two'), true);
  check('the working key stays active', groqKeyStatus().activeIndex, 1);

  // --- 2. all keys fail → the rotation wraps back to the first -------------
  reset('key-one,key-two,key-three');
  statusByKey = { 'key-one': [429, 200], 'key-two': [429], 'key-three': [429] };
  const startedAt = Date.now();

  const wrapped = await generate();
  const elapsed = Date.now() - startedAt;

  check('rotation walks key 1 → 2 → 3 → 1', requestLog.join(','), 'key-one,key-two,key-three,key-one');
  check('it waited for the reported cooldown before reusing key 1', elapsed >= 450, true);
  check('content comes from the re-used first key', wrapped.description.includes('key-one'), true);
  console.log(`  (wrapped around in ${elapsed}ms)`);

  // --- 3. an invalid key is parked, the next key is used --------------------
  reset('key-one,key-two,key-three');
  statusByKey = { 'key-one': [401], 'key-two': [] };

  const afterInvalid = await generate();
  check('a rejected key is skipped', requestLog.slice(0, 2).join(','), 'key-one,key-two');
  check('content comes from the healthy key', afterInvalid.description.includes('key-two'), true);
  check('the rejected key is parked for the long cooldown', groqKeyStatus().keys[0].coolingMs > 55 * 60 * 1000, true);

  // --- 4. a single key still retries after its cooldown --------------------
  reset('solo-key');
  process.env.GROQ_MAX_ATTEMPTS = '3';
  statusByKey = { 'solo-key': [429, 429] };

  const single = await generate();
  check('a single key is retried until it works', requestLog.join(','), 'solo-key,solo-key,solo-key');
  check('single-key content returned', single.description.includes('solo-key'), true);

  // --- 5. total failure is raised without leaking any key -----------------
  reset('key-one,key-two,key-three');
  process.env.GROQ_MAX_ATTEMPTS = '1';
  statusByKey = { 'key-one': [500], 'key-two': [500], 'key-three': [500] };

  const captured: string[] = [];
  const originalWarn = console.warn;
  const originalLog = console.log;
  console.warn = (...args: any[]) => { captured.push(args.map(String).join(' ')); };
  console.log = (...args: any[]) => { captured.push(args.map(String).join(' ')); };

  let thrown: string | null = null;
  try {
    await generate();
  } catch (error: any) {
    thrown = String(error?.message || error);
  } finally {
    console.warn = originalWarn;
    console.log = originalLog;
  }

  check('every key was tried before giving up', requestLog.length, 3);
  check('the failure is surfaced', thrown !== null, true);
  check('no key appears in the logs', captured.join('\n').includes('key-one'), false);
  check('no key appears in the error', (thrown || '').includes('key-one'), false);
  check('the logs name the key index instead', captured.join('\n').includes('key 1/3'), true);

  await server.close();

  console.log(`\n${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
