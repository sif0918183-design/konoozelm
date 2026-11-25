/**
 * Proves the AI failure paths with a real HTTP server (no module mocks):
 *  1. a Groq 429 "tokens per minute" response is waited out and retried,
 *  2. an exhausted/failed provider still yields a usable fallback description,
 *  3. ALLOW_FALLBACK_CONTENT=false keeps the failure visible instead.
 *
 * Run with: pnpm --filter kono-elm test:fallback
 */

import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { generateBookDescription, parseRetryDelayMs } from '../src/lib/groq';
import { resetGroqKeyRotation } from '../src/lib/groq-keys';
import { resolveSeoContent } from '../src/lib/seo-content';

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

let requests = 0;
let throttleHits = 0;

function startServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    requests++;
    const path = req.url || '';

    if (path.includes('throttle') && throttleHits < 2) {
      throttleHits++;
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        error: { message: 'Rate limit reached for model on tokens per minute (TPM). Please try again in 0.2s.' }
      }));
      return;
    }

    if (path.includes('down')) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'upstream unavailable' } }));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            seoTitle: 'عنوان تجريبي',
            description: 'وصف تجريبي مولد من الخادم المحلي ويحاكي استجابة النموذج بنجاح كامل.'
          })
        }
      }]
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

async function main() {
  const server = await startServer();

  // Never let this test reach the production keys: it must only talk to the
  // local server below.
  process.env.GROQ_API_KEYS = 'test-key';
  process.env.OPENAI_API_KEY = '';
  process.env.GROQ_MAX_ATTEMPTS = '4';
  // Phase 1 must be allowed to wait out the reported TPM cooldown.
  process.env.GROQ_MAX_COOLDOWN_WAIT_MS = '5000';
  resetGroqKeyRotation();

  // --- 1. TPM wait + retry --------------------------------------------------
  process.env.GROQ_API_URL = `${server.url}/throttle`;
  const startedAt = Date.now();
  const generated = await generateBookDescription('كتاب تجريبي', 'مؤلف', 'ar', 'قسم', undefined, LONG_DESCRIPTION);
  const elapsed = Date.now() - startedAt;

  check('429 responses were retried twice', throttleHits, 2);
  check('generation succeeded after the TPM waits', Boolean(generated?.description), true);
  check('it actually waited for the reported cooldown (>=1200ms)', elapsed >= 1200, true);
  console.log(`  (waited ${elapsed}ms across ${requests} request(s))`);

  check('parseRetryDelayMs honours "3.9375s"', parseRetryDelayMs('Please try again in 3.9375s.'), 4438);
  check('parseRetryDelayMs honours milliseconds', parseRetryDelayMs('Please try again in 120ms.'), 370);
  check('parseRetryDelayMs falls back when absent', parseRetryDelayMs('something else'), 4000);

  // --- 2. Provider down → deterministic fallback ----------------------------
  process.env.GROQ_API_URL = `${server.url}/down`;
  process.env.GROQ_MAX_ATTEMPTS = '2';
  process.env.ALLOW_FALLBACK_CONTENT = 'true';
  // Failing phases must not wait for long cooldowns: give up and fall back.
  process.env.GROQ_MAX_COOLDOWN_WAIT_MS = '0';
  resetGroqKeyRotation();

  const arabic = await resolveSeoContent({
    title: 'تفسير الطبري',
    author: 'ابن جرير الطبري',
    category: 'التفسير',
    lang: 'ar'
  });
  check('fallback used when the provider fails', arabic.usedFallback, true);
  check('fallback carries a reason', Boolean(arabic.fallbackReason), true);
  check('Arabic fallback mentions the archive source', arabic.content.description.includes('Archive.org'), true);
  check('Arabic fallback names the book', arabic.content.description.includes('تفسير الطبري'), true);
  check('Arabic fallback names the section', arabic.content.description.includes('التفسير'), true);
  check('Arabic fallback is long enough for SEO', arabic.content.description.length > 80, true);
  check('Arabic fallback title is an SEO title', arabic.content.seoTitle.includes('تحميل كتاب'), true);

  const english = await resolveSeoContent({
    title: 'Tafsir Ibn Kathir',
    author: 'Ibn Kathir',
    category: 'Tafsir',
    lang: 'en'
  });
  check('English fallback used when the provider fails', english.usedFallback, true);
  check('English fallback mentions the section', english.content.description.includes('Tafsir'), true);
  check('English fallback names the book', english.content.description.includes('Tafsir Ibn Kathir'), true);

  // --- 3. Real network failure (connection refused) -------------------------
  process.env.GROQ_API_URL = 'http://127.0.0.1:1/v1/chat/completions';
  resetGroqKeyRotation();
  const offline = await resolveSeoContent({
    title: 'كتاب',
    author: '',
    category: 'عام',
    lang: 'ar'
  });
  check('fallback also covers a dead endpoint', offline.usedFallback, true);

  // --- 4. Fallback disabled keeps the failure visible -----------------------
  process.env.ALLOW_FALLBACK_CONTENT = 'false';
  resetGroqKeyRotation();
  let threw = false;
  try {
    await resolveSeoContent({ title: 'كتاب', author: '', category: 'عام', lang: 'ar' });
  } catch {
    threw = true;
  }
  check('ALLOW_FALLBACK_CONTENT=false surfaces the error', threw, true);

  await server.close();

  console.log(`\n${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
