/**
 * End-to-end harness for scripts/auto-add-books.ts.
 *
 * Runs the real script as a child process against a local stand-in for the
 * admin API, while Archive.org metadata is fetched for real. This exercises
 * state handling, the per-run budget, the stop file, section exhaustion and the
 * daily report format without touching the production database.
 *
 * Run with: pnpm --filter kono-elm test:automation
 */

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARABIC_BOOK = 'olom-quran_2';
const ARABIC_BOOK_3 = 'ihyaod';
const ARABIC_BOOK_2 = 'olom-quran_Ibn_Juzayy';
const ENGLISH_BOOK = 'QuranTranslationInEnglish';
const GREEK_BOOK = 'el_To_3568655685656863568anio';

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

interface Store {
  added: { id: string; lang: string; category: string }[];
  counts: Record<string, number>;
}

const store: Store = { added: [], counts: {} };

interface DashboardSettings {
  configured: boolean;
  enabled: boolean;
  booksPerCategory: number;
  maxBooksPerRun: number;
  minBookPages: number;
  cursor?: { lang: string; slug: string } | null;
}

const dashboard: DashboardSettings = {
  configured: true,
  enabled: true,
  booksPerCategory: 2,
  maxBooksPerRun: 0,
  minBookPages: 5
};
const runReports: any[] = [];
// Simulates a deployment that predates /api/admin/automation.
let dashboardEndpointMissing = false;
// When set, the server switches the dashboard automation off after this many
// suggest calls, which must stop a run that is already in progress.
let disableAfterSuggestCalls = -1;
// Simulates a broken write path (missing column, revoked grant): every bulk
// write fails, so the run must not report itself as completed.
let bulkFailsWithDbError = false;
let suggestPoolOverride: string[] | null = null;
let suggestCalls = 0;
// Section lists and candidate pools for the cursor scenario.
let categoryOverride: Record<string, any[]> | null = null;
let poolByCategory: Record<string, string[]> = {};
// Simulates a deployment whose PATCH accepts the request but drops the cursor.
let dashboardIgnoresCursor = false;
const cursorPatches: any[] = [];
// Read through a helper: TS narrows the literal's `cursor` to null after the
// scenario assigns null to it.
const cursorSlug = () => (dashboard.cursor as { slug?: string } | null | undefined)?.slug;

function categoriesFor(lang: string) {
  if (categoryOverride) return categoryOverride[lang] || [];
  return lang === 'en'
    ? [{ slug: 'quran-translation', title: 'Quran Translation', display_order: 1, created_at: '2024-01-01' }]
    : [{ slug: 'ulum-al-quran', title: 'القرآن الكريم وعلومه', display_order: 1, created_at: '2024-01-01' }];
}

function suggestFor(lang: string, categorySlug: string) {
  if (poolByCategory[categorySlug]) {
    return poolByCategory[categorySlug].map((id) => ({
      id,
      title: id,
      language: lang === 'en' ? 'English' : 'Arabic',
      isExisting: store.added.some((row) => row.id === id && row.category === categorySlug && row.lang === lang),
      isExistingElsewhere: false,
      feedbackStatus: null
    }));
  }

  const pool = suggestPoolOverride ?? (lang === 'en'
    ? [GREEK_BOOK, ENGLISH_BOOK]
    : [ARABIC_BOOK, ARABIC_BOOK_2]);

  return pool.map((id) => ({
    id,
    title: id,
    language: lang === 'en' ? 'English' : 'Arabic',
    isExisting: store.added.some((row) => row.id === id && row.category === categorySlug && row.lang === lang),
    isExistingElsewhere: false,
    feedbackStatus: null
  }));
}

function startServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const send = (status: number, payload: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      res.end(JSON.stringify(payload));
    };

    if (url.pathname === '/api/admin/auth') {
      return send(200, { success: true }, { 'Set-Cookie': 'admin_session=test-token; Path=/; HttpOnly' });
    }

    if (url.pathname === '/api/admin/categories') {
      return send(200, categoriesFor(url.searchParams.get('lang') || 'ar'));
    }

    if (url.pathname === '/api/admin/suggest') {
      suggestCalls++;
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        const parsed = JSON.parse(body || '{}');
        const suggestions = suggestFor(parsed.lang, parsed.categorySlug);
        if (disableAfterSuggestCalls > 0) {
          disableAfterSuggestCalls--;
          if (disableAfterSuggestCalls === 0) dashboard.enabled = false;
        }
        send(200, { suggestions, stats: { hasMore: false } });
      });
      return;
    }

    if (url.pathname === '/api/admin/automation' && dashboardEndpointMissing) {
      return send(404, { error: 'Not found' });
    }

    if (url.pathname === '/api/admin/automation' && req.method === 'GET') {
      return send(200, { settings: dashboard });
    }

    if (url.pathname === '/api/admin/automation' && req.method === 'PATCH') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        const parsed = JSON.parse(body || '{}');
        if ('cursor' in parsed) {
          cursorPatches.push(parsed.cursor);
          if (!dashboardIgnoresCursor) dashboard.cursor = parsed.cursor;
        }
        send(200, { settings: dashboardIgnoresCursor ? { ...dashboard, cursor: null } : dashboard });
      });
      return;
    }

    if (url.pathname === '/api/admin/automation' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        runReports.push(JSON.parse(body || '{}'));
        send(200, { settings: dashboard });
      });
      return;
    }

    if (url.pathname === '/api/admin/books/exists') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        const ids: string[] = JSON.parse(body || '{}').ids || [];
        const found = store.added
          .filter((row) => ids.includes(row.id))
          .map((row) => ({ archive_id: row.id, lang: row.lang, category_slug: row.category }));
        send(200, { found });
      });
      return;
    }

    if (url.pathname === '/api/admin/books' && url.searchParams.get('counts') === 'true') {
      return send(200, { total: 0, categoryCounts: store.counts });
    }

    if (url.pathname === '/api/admin/books' && url.searchParams.get('archiveId')) {
      return send(200, null);
    }

    if (url.pathname === '/api/admin/books/bulk') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        const parsed = JSON.parse(body || '{}');
        const results = (parsed.books || []).map((book: any) => {
          if (bulkFailsWithDbError) {
            return { id: book.id, status: 'failed', reason: 'db-write-failed', message: 'simulated write failure' };
          }
          store.added.push({ id: book.id, lang: parsed.lang, category: parsed.categorySlug });
          const key = parsed.categorySlug;
          store.counts[key] = (store.counts[key] || 0) + 1;
          return { id: book.id, status: 'success', usedFallback: book.id === ENGLISH_BOOK };
        });
        send(200, { results });
      });
      return;
    }

    send(404, { error: 'not found' });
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

interface RunResult {
  code: number;
  output: string;
}

function runScript(cwd: string, args: string[], env: Record<string, string>): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(
      path.resolve(__dirname, '../node_modules/.bin/tsx'),
      [path.resolve(__dirname, 'auto-add-books.ts'), ...args],
      { cwd, env: { ...process.env, ...env } }
    );

    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk.toString(); });
    child.stderr.on('data', (chunk) => { output += chunk.toString(); });
    child.on('close', (code) => resolve({ code: code ?? -1, output }));
  });
}

function readReport(cwd: string): string {
  const dir = path.join(cwd, '.automation', 'reports');
  const files = fs.readdirSync(dir).filter((file) => file.endsWith('.md')).sort();
  return files.map((file) => fs.readFileSync(path.join(dir, file), 'utf8')).join('\n');
}

async function main() {
  const server = await startServer();
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-add-'));

  const env = {
    BASE_URL: server.url,
    ADMIN_PASSWORD: 'test-password',
    BOOKS_PER_CATEGORY: '2',
    BATCH_SIZE: '1',
    MAX_SEARCH_PAGES: '1',
    EXHAUST_AFTER_EMPTY_SCANS: '2',
    MAX_BOOKS_PER_RUN: '0'
  };

  // --- 1. dry run: nothing is written, rejects are reported ----------------
  const dry = await runScript(cwd, ['--once', '--dry-run'], env);
  if (process.env.DEBUG_HARNESS) console.log(dry.output);
  check('dry run exits cleanly', dry.code, 0);
  const dryReport = readReport(cwd);
  check('dry report lists the Arabic section', dryReport.includes('ar:ulum-al-quran'), true);
  check('dry report lists the English section', dryReport.includes('en:quran-translation'), true);
  check('dry report shows a language rejection', dryReport.includes('عنوان بلغة أخرى') || dryReport.includes('foreign-language-title'), true);
  check('dry run wrote nothing to the store', store.added.length, 0);
  check('dry report shows candidates that would be added', dryReport.includes('would') || dryReport.includes('dry-run'), true);

  // --- 2. budget cap ------------------------------------------------------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  const budgeted = await runScript(cwd, ['--once'], { ...env, MAX_BOOKS_PER_RUN: '2' });
  check('budgeted run exits cleanly', budgeted.code, 0);
  check('budget capped the run at 2 books', store.added.length, 2);
  const budgetReport = readReport(cwd);
  check('report explains the early stop', budgetReport.includes('MAX_BOOKS_PER_RUN'), true);

  // --- 2b. fallback description is reported --------------------------------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  store.added.length = 0;
  store.counts = {};

  const fallbackRun = await runScript(cwd, ['--once', '--lang=en'], {
    ...env,
    BOOKS_PER_CATEGORY: '2',
    MAX_BOOKS_PER_RUN: '0'
  });
  check('fallback run exits cleanly', fallbackRun.code, 0);
  const fallbackReport = readReport(cwd);
  check('report shows the fallback book', fallbackReport.includes('Fallback descriptions'), true);
  check('report marks the fallback row', fallbackReport.includes('(fallback)'), true);

  // --- 2c. a run whose writes all fail is reported as failed --------------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  store.added.length = 0;
  store.counts = {};
  runReports.length = 0;

  bulkFailsWithDbError = true;
  suggestPoolOverride = [ENGLISH_BOOK, GREEK_BOOK];
  const failingWrites = await runScript(cwd, ['--once', '--lang=en'], {
    ...env,
    BOOKS_PER_CATEGORY: '1'
  });
  if (process.env.DEBUG_HARNESS) console.log(failingWrites.output);

  check('a run whose writes all fail exits with an error', failingWrites.code !== 0, true);
  check('a run whose writes all fail is reported as failed', runReports[runReports.length - 1]?.status, 'failed');
  check('the log says why the run failed', /Run marked failed/.test(failingWrites.output), true);
  check('the failed writes wrote nothing', store.added.length, 0);

  // --- 2d. repeated write failures abort the sweep ------------------------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  // Three real, gate-passing English items: the breaker needs three consecutive
  // failed writes, and skipped candidates do not count towards it.
  suggestPoolOverride = [
    'holy-quran-english-by-muhammad-taqo-ud-din_20221229',
    'in.ernet.dli.2015.174290',
    'in.ernet.dli.2015.233822'
  ];
  const writeBreaker = await runScript(cwd, ['--once', '--lang=en'], {
    ...env,
    BOOKS_PER_CATEGORY: '3',
    MAX_SEARCH_PAGES: '5'
  });
  if (process.env.DEBUG_HARNESS) console.log(writeBreaker.output);
  check('repeated write failures abort the sweep', /Database writes are failing repeatedly/.test(writeBreaker.output), true);
  check('the aborted run reports a failure', runReports[runReports.length - 1]?.status, 'failed');

  bulkFailsWithDbError = false;
  suggestPoolOverride = null;

  // --- 2e. the harvested queue is drained before any live search ----------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  store.added.length = 0;
  store.counts = {};
  runReports.length = 0;
  suggestCalls = 0;

  // ARABIC_BOOK_2 is already stored, so only ARABIC_BOOK may be written.
  store.added.push({ id: ARABIC_BOOK_2, lang: 'ar', category: 'ulum-al-quran' });
  const queuePath = path.join(cwd, 'queue.json');
  fs.writeFileSync(
    queuePath,
    JSON.stringify({
      version: 1,
      sections: {
        'ar:ulum-al-quran': {
          items: [
            { id: ARABIC_BOOK_2, title: 'already stored' },
            { id: ARABIC_BOOK, title: 'from the queue' }
          ]
        }
      }
    })
  );

  const queued = await runScript(cwd, ['--once', '--lang=ar'], {
    ...env,
    QUEUE_FILE: queuePath,
    BOOKS_PER_CATEGORY: '2',
    MAX_BOOKS_PER_RUN: '0'
  });
  if (process.env.DEBUG_HARNESS) console.log(queued.output);

  check(
    'the sweep reports the queue it loaded',
    /queue: 2 item\(s\), 1 not yet stored/.test(queued.output),
    true
  );
  check('the queue supplied the added book', store.added.some((row) => row.id === ARABIC_BOOK), true);
  check(
    'a queued book already stored is not written twice',
    store.added.filter((row) => row.id === ARABIC_BOOK_2).length,
    1
  );
  check('the sweep falls back to live search once the queue is empty', suggestCalls > 0, true);

  // --- 2f. a queue that covers the target means no search at all ----------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  store.added.length = 0;
  store.counts = {};
  suggestCalls = 0;

  fs.writeFileSync(
    queuePath,
    JSON.stringify({
      version: 1,
      sections: {
        'ar:ulum-al-quran': {
          items: [
            { id: ARABIC_BOOK, title: 'one' },
            { id: ARABIC_BOOK_2, title: 'two' },
            { id: ARABIC_BOOK_3, title: 'three' }
          ]
        }
      }
    })
  );

  const queueOnly = await runScript(cwd, ['--once', '--lang=ar'], {
    ...env,
    QUEUE_FILE: queuePath,
    BOOKS_PER_CATEGORY: '2',
    MAX_BOOKS_PER_RUN: '0'
  });
  if (process.env.DEBUG_HARNESS) console.log(queueOnly.output);

  check('a full queue needs no archive.org search', suggestCalls, 0);
  check('a full queue fills the section', store.added.length, 2);

  // --- 2g. --no-queue ignores the file ------------------------------------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  store.added.length = 0;
  store.counts = {};
  suggestCalls = 0;

  const noQueue = await runScript(cwd, ['--once', '--lang=ar', '--no-queue'], {
    ...env,
    QUEUE_FILE: queuePath,
    BOOKS_PER_CATEGORY: '1'
  });
  check('--no-queue goes back to live search', suggestCalls > 0, true);
  check('--no-queue never mentions a queue', /queue:/.test(noQueue.output), false);

  fs.rmSync(queuePath, { force: true });

  // --- 3. stop file -------------------------------------------------------
  fs.writeFileSync(path.join(cwd, '.automation', 'STOP'), 'stop');
  const stopped = await runScript(cwd, ['--once'], env);
  check('stop file halts the run', stopped.output.includes('Stop file found'), true);
  check('stop file exits with a failure code', stopped.code !== 0, true);
  fs.rmSync(path.join(cwd, '.automation', 'STOP'));

  // --- 4. exhaustion after repeated empty scans ---------------------------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  store.added.length = 0;
  store.counts = {};

  const exhaustEnv = { ...env, BOOKS_PER_CATEGORY: '5', MAX_BOOKS_PER_RUN: '0' };
  for (let run = 0; run < 3; run++) {
    await runScript(cwd, ['--once'], exhaustEnv);
  }

  const state = JSON.parse(fs.readFileSync(path.join(cwd, '.automation', 'state.json'), 'utf8'));
  const arSection = state.sections['ar:ulum-al-quran'];
  check('Arabic section is parked as exhausted', arSection?.exhausted, true);
  check('Arabic section counts its empty scans', arSection?.emptyScans >= 2, true);
  const finalReport = readReport(cwd);
  check('report flags the exhausted section', finalReport.includes('| yes |') || finalReport.includes('exhausted'), true);

  // --- 5. the dashboard switch is authoritative ---------------------------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  store.added.length = 0;
  store.counts = {};
  runReports.length = 0;

  dashboard.enabled = false;
  const offRun = await runScript(cwd, ['--once'], env);
  check('a disabled switch exits cleanly', offRun.code, 0);
  check('a disabled switch adds nothing', store.added.length, 0);
  check('the log says the dashboard switch is off', /OFF in the admin dashboard/.test(offRun.output), true);
  check('the skipped run is reported to the dashboard', runReports[0]?.status, 'disabled');

  // --- 6. dashboard values drive the sweep --------------------------------
  dashboard.enabled = true;
  dashboard.booksPerCategory = 1;
  store.added.length = 0;
  store.counts = {};
  runReports.length = 0;

  const { BOOKS_PER_CATEGORY: _envBooks, ...envWithoutBooks } = env;
  const dashRun = await runScript(cwd, ['--once', '--lang=ar'], envWithoutBooks);
  check('dashboard run exits cleanly', dashRun.code, 0);
  check('the dashboard value caps the section at 1 book', store.added.length, 1);
  check('the run is reported as completed', runReports[0]?.status, 'completed');
  check('the report carries the added count', Number(runReports[0]?.added), 1);

  // --- 7. switching it off mid-run stops the sweep ------------------------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  store.added.length = 0;
  store.counts = {};
  runReports.length = 0;
  dashboard.enabled = true;
  dashboard.booksPerCategory = 2;
  // The switch flips after the second suggestion request: the first book is
  // already stored, the second must never be written.
  disableAfterSuggestCalls = 2;

  const midRun = await runScript(cwd, ['--once', '--lang=ar'], {
    ...envWithoutBooks,
    AUTOMATION_CHECK_INTERVAL_MS: '0'
  });
  disableAfterSuggestCalls = -1;

  check('mid-run stop exits cleanly', midRun.code, 0);
  check('mid-run stop keeps the first book and drops the second', store.added.length, 1);
  check('mid-run stop is reported as stopped', runReports[0]?.status, 'stopped');
  check(
    'mid-run stop names the dashboard as the reason',
    String(runReports[0]?.stopReason).includes('admin dashboard'),
    true
  );

  // --- 8. a stale deployment must not run blind --------------------------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  store.added.length = 0;
  store.counts = {};
  runReports.length = 0;
  dashboardEndpointMissing = true;

  const stale = await runScript(cwd, ['--once'], env);
  check('a missing switch endpoint refuses to run', store.added.length, 0);
  check('the refusal explains itself', /refusing to run/.test(stale.output), true);

  const forced = await runScript(cwd, ['--once', '--lang=ar'], { ...env, SKIP_DASHBOARD_SWITCH: 'true' });
  check('SKIP_DASHBOARD_SWITCH allows a deliberate manual run', forced.code, 0);
  check('the manual run added a book', store.added.length > 0, true);

  dashboardEndpointMissing = false;

  // --- 9. the sweep resumes at the stored cursor --------------------------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  store.added.length = 0;
  store.counts = {};
  runReports.length = 0;
  cursorPatches.length = 0;
  dashboard.enabled = true;
  dashboard.booksPerCategory = 1;
  dashboard.cursor = null;

  categoryOverride = {
    ar: [
      { slug: 'cat-a', title: 'أ', display_order: 1, created_at: '2024-01-01' },
      { slug: 'cat-b', title: 'ب', display_order: 2, created_at: '2024-01-02' },
      { slug: 'cat-c', title: 'ج', display_order: 3, created_at: '2024-01-03' }
    ],
    en: []
  };
  poolByCategory = {
    'cat-a': [ARABIC_BOOK],
    'cat-b': [ARABIC_BOOK_2],
    'cat-c': [ARABIC_BOOK_3]
  };

  const oneBookPerRun = { ...env, BOOKS_PER_CATEGORY: '1', MAX_BOOKS_PER_RUN: '1' };
  const legOne = await runScript(cwd, ['--once', '--lang=ar'], oneBookPerRun);
  if (process.env.DEBUG_HARNESS) console.log(legOne.output);
  check('the first leg stops at the budget', /MAX_BOOKS_PER_RUN/.test(legOne.output), true);
  check('the first leg fills its section', store.added.filter((row) => row.category === 'cat-a').length, 1);
  check('the cursor moves to the next section', cursorSlug(), 'cat-b');
  check('the cursor is written through the API', cursorPatches.length > 0, true);

  // A new day: the per-day state file is gone, only the dashboard cursor is left.
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  const legTwo = await runScript(cwd, ['--once', '--lang=ar'], oneBookPerRun);
  if (process.env.DEBUG_HARNESS) console.log(legTwo.output);
  check('the second leg resumes at the stored section', /Resuming at ar:cat-b/.test(legTwo.output), true);
  check('the resumed section receives its book', store.added.filter((row) => row.category === 'cat-b').length, 1);
  check('the finished section is not filled twice', store.added.filter((row) => row.category === 'cat-a').length, 1);
  check('the cursor advances again', cursorSlug(), 'cat-c');

  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  const legThree = await runScript(cwd, ['--once', '--lang=ar'], oneBookPerRun);
  if (process.env.DEBUG_HARNESS) console.log(legThree.output);
  check('the last section is reached', store.added.filter((row) => row.category === 'cat-c').length, 1);
  check('the cursor wraps back to the first section', cursorSlug(), 'cat-a');

  // --- 10. a server that drops the cursor is reported ---------------------
  fs.rmSync(path.join(cwd, '.automation'), { recursive: true, force: true });
  dashboard.cursor = null;
  dashboardIgnoresCursor = true;

  const legacy = await runScript(cwd, ['--once', '--lang=ar'], { ...env, BOOKS_PER_CATEGORY: '1' });
  check('a deployment that drops the cursor is called out', /ignored the sweep cursor/.test(legacy.output), true);

  dashboardIgnoresCursor = false;
  categoryOverride = null;
  poolByCategory = {};
  dashboard.booksPerCategory = 2;

  await server.close();
  fs.rmSync(cwd, { recursive: true, force: true });

  console.log(`\n${checks - failures}/${checks} checks passed`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
