/**
 * auto-add-books — unattended book pipeline for the admin dashboard.
 *
 * One sweep = walk every section (Arabic and English editions), add books to
 * each, then stop and wait for the next day.
 *
 * It uses the same admin endpoints the dashboard uses:
 *   POST /api/admin/auth        → session cookie
 *   GET  /api/admin/categories  → section list per edition
 *   POST /api/admin/suggest     → Archive.org candidates (language-gated + paged)
 *   POST /api/admin/books/bulk  → real insert (AI description, DB write)
 *
 * Safety rules:
 *   - language must match the edition (re-checked locally against Archive.org metadata)
 *   - completeness is lenient by default (BOOK_COMPLETENESS=strict tightens it): only
 *     explicitly incomplete items, empty scans, unreadable items and scans below
 *     MIN_BOOK_PAGES (default 5) are rejected
 *   - a book already in this section is skipped
 *   - a book in another section of the same edition is skipped (would move it)
 *   - a book already in the other edition is skipped until the (archive_id, lang)
 *     migration is applied: set ALLOW_CROSS_LANGUAGE_DUPLICATES=true and
 *     SEO_BOOKS_UNIQUE_SCOPE=archive_lang on the server afterwards
 *
 * Usage:
 *   ADMIN_PASSWORD=... pnpm --filter kono-elm auto:add -- --once
 *   ADMIN_PASSWORD=... pnpm --filter kono-elm auto:add -- --once --dry-run
 *   ADMIN_PASSWORD=... pnpm --filter kono-elm auto:add -- --once --lang=ar \
 *       --category=القرآن-الكريم-وعلومه --books=1
 *   ADMIN_PASSWORD=... pnpm --filter kono-elm auto:add -- --daily
 *
 * Emergency stop: create the stop file (default .automation/STOP) and the run
 * halts before the next book or section. MAX_BOOKS_PER_RUN caps a whole sweep.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  completenessMode,
  evaluateLanguage,
  isCompleteCopy,
  minBookPages,
  evaluateSectionFit,
  type LibraryLang
} from '../src/lib/book-gates';
import { categorySearchTerms } from '../src/lib/category-queries';

interface Category {
  slug: string;
  title: string;
  display_order?: number;
  created_at?: string;
}

interface Suggestion {
  id: string;
  title: string;
  author?: string;
  language?: string;
  isExisting?: boolean;
  isExistingElsewhere?: boolean;
  feedbackStatus?: string | null;
}

interface SuggestResponse {
  suggestions: Suggestion[];
  stats?: { totalResults?: number; totalFetched?: number; page?: number; hasMore?: boolean };
}

interface BulkResult {
  id: string;
  status: 'success' | 'skipped' | 'error';
  reason?: string;
  message?: string;
  usedFallback?: boolean;
}

interface SectionDetail {
  id: string;
  title?: string;
  status: 'success' | 'skipped' | 'error' | 'dry-run';
  reason?: string;
  usedFallback?: boolean;
}

interface SectionState {
  added: number;
  skipped: number;
  failed: number;
  ids: string[];
  fallbackIds: string[];
  emptyScans: number;
  exhausted?: boolean;
  exhaustedAt?: string;
  /** Archive.org's own result count for this section's queries, when reported. */
  archiveResults?: number;
  details: SectionDetail[];
  completedAt?: string;
  lastScanAt?: string;
}

interface RunState {
  version: 1;
  day: string;
  sections: Record<string, SectionState>;
  sweepStartedAt?: string;
  sweepCompletedAt?: string;
  sweepStopReason?: string;
  booksAdded: number;
}

const flags = new Set(
  process.argv.slice(2).filter((arg) => arg.startsWith('--') && !arg.includes('='))
);

const options = new Map<string, string>(
  process.argv
    .slice(2)
    .filter((arg) => arg.startsWith('--') && arg.includes('='))
    .map((arg) => {
      const [key, ...rest] = arg.replace(/^--/, '').split('=');
      return [key, rest.join('=')];
    })
);

function int(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

const WORK_DIR = path.resolve(process.cwd(), '.automation');
const STATE_FILE = path.join(WORK_DIR, 'state.json');
const STOP_FILE = process.env.STOP_FILE || path.join(WORK_DIR, 'STOP');
const QUEUE_FILE = process.env.QUEUE_FILE || path.resolve(process.cwd(), 'automation/queue.json');

const config = {
  baseUrl: (process.env.BASE_URL || 'https://hudalibrary.com').replace(/\/+$/, ''),
  password: process.env.ADMIN_PASSWORD || '',
  // The first run is deliberately 1 book per section; raise to 3 with
  // BOOKS_PER_CATEGORY=3 (or --books=3) once the daily report looks right.
  booksPerSection: int(options.get('books') ?? process.env.BOOKS_PER_CATEGORY, 1),
  booksPerSectionFromEnv: Boolean(options.get('books') ?? process.env.BOOKS_PER_CATEGORY),
  maxBooksPerRun: int(process.env.MAX_BOOKS_PER_RUN, 0),
  // The GitHub job is killed at 60 minutes, and a killed run never reports, so
  // the sweep stops itself well before that and says why.
  runBudgetMinutes: int(process.env.RUN_BUDGET_MINUTES, 45),
  batchSize: int(process.env.BATCH_SIZE, 2),
  useQueue: !process.argv.includes('--no-queue'),
  maxSearchPages: int(process.env.MAX_SEARCH_PAGES, 6),
  // Rows per suggest request. The route runs the gates row by row inside a
  // Worker that has 10ms of CPU on the free plan, so pages stay small; 60 rows
  // is what a cold isolate can still finish.
  suggestRows: int(process.env.SUGGEST_ROWS, 30),
  exhaustAfterEmptyScans: int(process.env.EXHAUST_AFTER_EMPTY_SCANS, 3),
  // How often the dashboard switch is re-read during a sweep.
  enabledCheckIntervalMs: int(process.env.AUTOMATION_CHECK_INTERVAL_MS, 15000),
  allowCrossLanguage: process.env.ALLOW_CROSS_LANGUAGE_DUPLICATES === 'true',
  allowSectionMove: process.env.ALLOW_SECTION_MOVE === 'true',
  langs: (options.get('lang') ?? process.env.LANGS ?? 'ar,en')
    .split(',')
    .map((lang) => lang.trim())
    .filter(Boolean) as LibraryLang[],
  onlyCategory: options.get('category') ?? process.env.ONLY_CATEGORIES ?? '',
  runAtUtc: process.env.RUN_AT_UTC || '03:15',
  requestTimeoutMs: int(process.env.REQUEST_TIMEOUT_MS, 180000),
  dryRun: flags.has('--dry-run'),
  once: flags.has('--once'),
  daily: flags.has('--daily'),
  skipIfRanToday: flags.has('--skip-if-ran-today') || process.env.SKIP_IF_RAN_TODAY === 'true'
};

const USER_AGENT = 'hudalibrary-sweep/1.0 (+https://hudalibrary.com)';

let sessionCookie = '';
let dashboardControls = false;
/** Section the next sweep must start at; read from the dashboard, written back after each section. */
let sweepCursor: { lang: string; slug: string } | null = null;
let cursorMismatchWarned = false;
let lastEnabledCheck = 0;
let consecutiveAiFailures = 0;
let consecutiveDbFailures = 0;
let dbWriteFailuresThisRun = 0;
let booksAddedThisRun = 0;
let stopReason: string | null = null;
const runStartedAt = Date.now();
// Dry runs keep their findings in memory so they never pollute today's state.
let dryRunSections: Record<string, SectionState> = {};

function nowIso(): string {
  return new Date().toISOString();
}

function dayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function log(message: string): void {
  const line = `[${nowIso()}] ${message}`;
  console.log(line);
  void fs
    .mkdir(path.join(WORK_DIR, 'logs'), { recursive: true })
    .then(() => fs.appendFile(path.join(WORK_DIR, 'logs', `${dayKey()}.log`), `${line}\n`))
    .catch(() => undefined);
}

class HttpError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown, message: string) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

class StopRequested extends Error {}

interface RemoteSettings {
  configured: boolean;
  enabled: boolean;
  booksPerCategory: number;
  maxBooksPerRun: number;
  minBookPages: number;
  lastRunAt?: string | null;
  lastRunStatus?: string | null;
  cursor?: { lang: string; slug: string } | null;
}

async function fetchRemoteSettings(): Promise<RemoteSettings | null> {
  try {
    const response = await request<{ settings: RemoteSettings }>('/api/admin/automation');
    return response?.settings ?? null;
  } catch (error: any) {
    log(`  ! could not read the dashboard switch (${error?.message || error}); continuing with env defaults`);
    return null;
  }
}

/**
 * The dashboard switch is authoritative: when it is off the run does nothing,
 * and when it is turned off mid-run the next check aborts the sweep.
 */
async function applyRemoteSettings(): Promise<'ok' | 'disabled' | 'already-ran' | 'too-soon'> {
  if (process.env.SKIP_DASHBOARD_SWITCH === 'true') {
    log('Dashboard switch check skipped (SKIP_DASHBOARD_SWITCH=true)');
    return 'ok';
  }

  const settings = await fetchRemoteSettings();
  if (!settings) {
    // Fail closed: without the switch a stale deployment would add books while
    // the dashboard says the automation is off.
    log(
      'Cannot read the dashboard switch (the admin API is missing or unreachable); refusing to run. ' +
      'Deploy the current build, or set SKIP_DASHBOARD_SWITCH=true for a deliberate manual run.'
    );
    return 'disabled';
  }

  if (!settings.configured) {
    log('Dashboard switch table is missing (run scripts/automation_settings.sql); using env defaults');
    return 'ok';
  }

  dashboardControls = true;

  if (!settings.enabled) {
    log('Automation is OFF in the admin dashboard; nothing to do');
    return 'disabled';
  }

  // Scheduled runs repeat through the day so a missed slot can be recovered;
  // the dashboard's lastRunAt keeps that to one sweep per UTC day.
  if (config.skipIfRanToday && !config.dryRun && settings.lastRunAt &&
      settings.lastRunAt.slice(0, 10) === dayKey() && settings.lastRunStatus === 'completed') {
    log(`A sweep already completed today (${settings.lastRunAt}); skipping this slot`);
    return 'already-ran';
  }

  // Triggers are deliberately cheap and frequent: GitHub fires a fifteen-minute
  // cron about a third of the time and the Worker cron adds its own, so a run
  // has to be able to say "the last one just finished". Otherwise every extra
  // trigger would add another three books to every section.
  const minGapMinutes = int(options.get('min-gap-minutes') ?? process.env.MIN_RUN_GAP_MINUTES, 110);
  if (!config.dryRun && !flags.has('--force') && settings.lastRunAt) {
    const elapsedMs = Date.now() - Date.parse(settings.lastRunAt);
    if (Number.isFinite(elapsedMs) && elapsedMs >= 0 && elapsedMs < minGapMinutes * 60000) {
      log(
        `The last run finished ${Math.round(elapsedMs / 60000)} minute(s) ago; ` +
          `waiting out the ${minGapMinutes}-minute gap before the next one`
      );
      return 'too-soon';
    }
  }

  if (!config.booksPerSectionFromEnv) {
    config.booksPerSection = settings.booksPerCategory;
    log(`Using the dashboard value: ${config.booksPerSection} book(s) per section`);
  }
  if (config.maxBooksPerRun === 0 && settings.maxBooksPerRun > 0) {
    config.maxBooksPerRun = settings.maxBooksPerRun;
    log(`Using the dashboard value: max ${config.maxBooksPerRun} book(s) per run`);
  }
  if (!process.env.MIN_BOOK_PAGES) {
    process.env.MIN_BOOK_PAGES = String(settings.minBookPages);
  }
  sweepCursor = settings.cursor ?? null;

  return 'ok';
}

async function saveCursor(cursor: { lang: string; slug: string } | null): Promise<void> {
  if (config.dryRun || !dashboardControls) return;
  try {
    const response = await request<{ settings?: RemoteSettings }>('/api/admin/automation', {
      method: 'PATCH',
      body: { cursor }
    });
    sweepCursor = cursor;

    // A server build without cursor support accepts the PATCH and silently
    // drops the field; say so once instead of restarting every sweep unnoticed.
    const stored = response?.settings?.cursor ?? null;
    if (!cursorMismatchWarned && cursor && (!stored || stored.slug !== cursor.slug || stored.lang !== cursor.lang)) {
      cursorMismatchWarned = true;
      log('  ! the deployed admin API ignored the sweep cursor; deploy the current build for resume support');
    }
  } catch (error: any) {
    log(`  ! could not save the sweep cursor (${error?.message || error})`);
  }
}

async function refreshEnabledFlag(): Promise<void> {
  if (!dashboardControls) return;
  if (Date.now() - lastEnabledCheck < config.enabledCheckIntervalMs) return;
  lastEnabledCheck = Date.now();

  const settings = await fetchRemoteSettings().catch(() => null);
  if (!settings?.configured) return;

  if (!settings.enabled) {
    stopReason = 'stopped from the admin dashboard';
    throw new StopRequested(stopReason);
  }
}

async function stopRequested(): Promise<void> {
  try {
    await fs.access(STOP_FILE);
  } catch {
    await refreshEnabledFlag();
    return;
  }
  stopReason = 'stop file present';
  throw new StopRequested(`Stop file found at ${STOP_FILE}; halting.`);
}

function outOfBooks(): boolean {
  return config.maxBooksPerRun > 0 && booksAddedThisRun >= config.maxBooksPerRun;
}

function outOfTime(): boolean {
  return config.runBudgetMinutes > 0 && Date.now() - runStartedAt >= config.runBudgetMinutes * 60_000;
}

function budgetReached(): boolean {
  return outOfBooks() || outOfTime();
}

async function ensureCanContinue(): Promise<void> {
  if (stopReason) throw new StopRequested(stopReason);
  if (budgetReached()) {
    stopReason = outOfBooks()
      ? `MAX_BOOKS_PER_RUN=${config.maxBooksPerRun} reached`
      : `RUN_BUDGET_MINUTES=${config.runBudgetMinutes} reached`;
    throw new StopRequested(stopReason);
  }
  await stopRequested();
}

async function postRunReport(
  status: 'completed' | 'stopped' | 'failed' | 'disabled',
  state?: RunState,
  note?: string
): Promise<void> {
  if (config.dryRun || !sessionCookie || !dashboardControls) return;

  const sections = state ? Object.values(state.sections) : [];
  const exhausted = state
    ? Object.entries(state.sections).filter(([, value]) => value.exhausted).map(([key]) => key)
    : [];

  try {
    await request('/api/admin/automation', {
      method: 'POST',
      body: {
        status,
        day: dayKey(),
        added: booksAddedThisRun,
        fallback: sections.reduce((total, section) => total + section.fallbackIds.length, 0),
        skipped: sections.reduce((total, section) => total + section.skipped, 0),
        failed: sections.reduce((total, section) => total + section.failed, 0),
        sections: sections.filter((section) => section.completedAt).length,
        exhausted,
        stopReason: note ?? stopReason
      }
    });
  } catch (error: any) {
    log(`  ! could not report the run to the dashboard: ${error?.message || error}`);
  }
}

async function request<T>(
  pathname: string,
  init: { method?: string; body?: unknown; authenticated?: boolean } = {}
): Promise<T> {
  const url = `${config.baseUrl}${pathname}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    // A bare Node user agent looks like a scraper to Cloudflare's bot rules and
    // earns a 503 challenge page mid-sweep; this is the site's own automation.
    'User-Agent': USER_AGENT
  };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.authenticated !== false && sessionCookie) headers.Cookie = sessionCookie;

  let lastError: unknown = null;

  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.requestTimeoutMs);

    try {
      const response = await fetch(url, {
        method: init.method || (init.body === undefined ? 'GET' : 'POST'),
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: controller.signal
      });

      const text = await response.text();
      const parsed = text ? JSON.parse(text) : null;

      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        if (retryable && attempt < 5) {
          // A 503 is Cloudflare killing the request, either for CPU or for the
          // runner's address: minutes, not seconds, are what clears it.
          const waitMs = response.status === 503 ? 30000 * attempt : 2000 * 2 ** (attempt - 1);
          log(`  ! HTTP ${response.status} on ${pathname}, retrying in ${waitMs}ms`);
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          continue;
        }
        throw new HttpError(response.status, parsed, `HTTP ${response.status} ${pathname}`);
      }

      return parsed as T;
    } catch (error: any) {
      lastError = error;
      if (error instanceof HttpError) throw error;
      if (attempt < 3) {
        log(`  ! network error on ${pathname} (${error?.message || error}), retrying`);
        await new Promise((resolve) => setTimeout(resolve, 3000 * attempt));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function login(): Promise<void> {
  if (!config.password) {
    throw new Error('ADMIN_PASSWORD is required (export it in the environment)');
  }

  let response: Response | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    response = await fetch(`${config.baseUrl}/api/admin/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
      body: JSON.stringify({ password: config.password })
    });

    if (response.status === 429) {
      throw new Error('Login throttled by the server (HTTP 429). Wait for the window to expire.');
    }

    // Cloudflare answers 503 with a challenge page when a runner's IP looks
    // hostile, and the block lifts on its own: retrying beats losing the day.
    if (response.status < 500) break;
    if (attempt < 3) {
      const waitMs = attempt * 60000;
      log(`  ! login HTTP ${response.status}, retrying in ${waitMs / 1000}s`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  if (!response) throw new Error('Login failed without a response');
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Login failed (HTTP ${response.status}). ${body.slice(0, 200)}`);
  }

  const headers = response.headers as any;
  const rawCookies: string[] = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : [response.headers.get('set-cookie') || ''];
  const session = rawCookies.find((cookie) => cookie.includes('admin_session'));

  if (!session) throw new Error('Login succeeded but no admin_session cookie was returned');
  sessionCookie = session.split(';')[0].trim();
  log(`Logged in to ${config.baseUrl}`);
}

async function fetchCategories(lang: LibraryLang): Promise<Category[]> {
  const categories = await request<Category[]>(`/api/admin/categories?lang=${lang}`, {
    authenticated: false
  });
  return [...categories].sort((a, b) => {
    const order = (a.display_order ?? 0) - (b.display_order ?? 0);
    if (order !== 0) return order;
    const created = String(a.created_at || '').localeCompare(String(b.created_at || ''));
    if (created !== 0) return created;
    return a.slug.localeCompare(b.slug);
  });
}

interface ArchiveMeta {
  title: string;
  description: string;
  language: string;
  imagecount?: number;
  fileCount: number;
  author?: string;
  subjects?: string[];
}

async function archiveMetadata(id: string): Promise<ArchiveMeta | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}`, {
      signal: controller.signal
    });
    if (!response.ok) return null;

    const data: any = await response.json();
    const metadata = data.metadata || {};
    const files: any[] = Array.isArray(data.files) ? data.files : [];
    const imagecount = Number(metadata.imagecount);

    const subjects = Array.isArray(metadata.subject)
      ? metadata.subject.filter(Boolean).map(String)
      : metadata.subject
        ? [String(metadata.subject)]
        : undefined;

    return {
      title: String(metadata.title || ''),
      description: String(metadata.description || ''),
      language: String(metadata.language || ''),
      imagecount: Number.isFinite(imagecount) && imagecount > 0 ? imagecount : undefined,
      fileCount: files.filter((file) => file && file.name && file.source !== 'metadata').length,
      author: metadata.creator ? String(metadata.creator) : undefined,
      subjects
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function categoryCounts(lang: LibraryLang): Promise<Record<string, number>> {
  const data = await request<{ total: number; categoryCounts: Record<string, number> }>(
    `/api/admin/books?lang=${lang}&counts=true`
  );
  return data?.categoryCounts || {};
}

interface PreflightResult {
  ok: boolean;
  reason?: string;
  title?: string;
}

/**
 * Existence guard that also works against a deployment without the new suggest
 * fields: the archiveId lookup is public and reports the stored row.
 */
async function existingBookRow(id: string): Promise<{ lang?: string; category_slug?: string } | null> {
  try {
    const row = await request<any>(`/api/admin/books?archiveId=${encodeURIComponent(id)}`, {
      authenticated: false
    });
    return row && row.archive_id ? row : null;
  } catch {
    return null;
  }
}

async function preflight(
  suggestion: Suggestion,
  lang: LibraryLang,
  categorySlug: string
): Promise<PreflightResult> {
  const meta = await archiveMetadata(suggestion.id);
  if (!meta) return { ok: false, reason: 'metadata-unavailable' };

  const candidate = {
    title: meta.title || suggestion.title,
    description: meta.description,
    language: meta.language || suggestion.language || '',
    imagecount: meta.imagecount
  };

  const languageVerdict = evaluateLanguage(candidate, lang);
  if (!languageVerdict.ok) {
    return { ok: false, reason: `${languageVerdict.code}:${languageVerdict.detail || ''}` };
  }

  const completeness = isCompleteCopy(candidate, {
    mode: completenessMode(),
    minPages: minBookPages(),
    fileCount: meta.fileCount
  });
  if (!completeness.complete) {
    return { ok: false, reason: `${completeness.code}:${completeness.detail || ''}` };
  }

  // The server applies these gates too, but a deployed build may be older than
  // this script, so the run enforces them itself.
  const sectionFit = evaluateSectionFit(categorySlug, {
    title: candidate.title,
    description: candidate.description,
    author: meta.author,
    subjects: meta.subjects
  });
  if (!sectionFit.ok) {
    return { ok: false, reason: sectionFit.reason || 'off-section' };
  }

  const existing = await existingBookRow(suggestion.id);
  if (existing) {
    const storedLang = existing.lang || 'ar';
    if (storedLang !== lang && !config.allowCrossLanguage) {
      return { ok: false, reason: 'exists-in-other-language' };
    }
    if (
      storedLang === lang &&
      existing.category_slug &&
      existing.category_slug !== categorySlug &&
      !config.allowSectionMove
    ) {
      return { ok: false, reason: 'exists-in-other-section' };
    }
  }

  return { ok: true, title: candidate.title };
}

async function suggest(
  lang: LibraryLang,
  category: Category,
  page: number,
  query?: string
): Promise<SuggestResponse> {
  return request<SuggestResponse>('/api/admin/suggest', {
    method: 'POST',
    body: {
      category: category.title,
      categorySlug: category.slug,
      query: query || category.title,
      lang,
      page,
      rows: config.suggestRows
    }
  });
}

async function bulkAdd(
  lang: LibraryLang,
  category: Category,
  books: Suggestion[]
): Promise<{ results: BulkResult[] }> {
  return request<{ results: BulkResult[] }>('/api/admin/books/bulk', {
    method: 'POST',
    body: {
      books: books.map((book) => ({
        id: book.id,
        title: book.title,
        author: book.author
      })),
      category: category.title,
      categorySlug: category.slug,
      lang
    }
  });
}

function emptySection(): SectionState {
  return {
    added: 0,
    skipped: 0,
    failed: 0,
    ids: [],
    fallbackIds: [],
    emptyScans: 0,
    details: []
  };
}

async function loadState(): Promise<RunState> {
  const fresh = (): RunState => ({
    version: 1,
    day: dayKey(),
    sections: {},
    sweepStartedAt: nowIso(),
    booksAdded: 0
  });

  try {
    const raw = await fs.readFile(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as RunState;
    if (parsed.day !== dayKey()) return fresh();
    return { ...fresh(), ...parsed, sections: parsed.sections || {} };
  } catch {
    return fresh();
  }
}

async function saveState(state: RunState): Promise<void> {
  await fs.mkdir(WORK_DIR, { recursive: true });
  state.booksAdded = booksAddedThisRun;
  await fs.writeFile(STATE_FILE, JSON.stringify(state, null, 2));
}

/**
 * Fills one section up to `remaining` books. Candidates that fail any gate are
 * recorded with their reason so the daily report shows exactly what was
 * rejected and why.
 */
interface QueueSectionFile {
  items: Array<{ id: string; title: string }>;
}

let queueCache: { sections: Record<string, QueueSectionFile> } | null | undefined;

async function readQueue(): Promise<{ sections: Record<string, QueueSectionFile> } | null> {
  if (queueCache !== undefined) return queueCache;
  try {
    queueCache = JSON.parse(await fs.readFile(QUEUE_FILE, 'utf8'));
  } catch {
    queueCache = null;
  }
  return queueCache ?? null;
}

/** One request for the whole list: which of these ids are already stored? */
async function storedArchiveIds(ids: string[]): Promise<Set<string>> {
  const stored = new Set<string>();
  for (let offset = 0; offset < ids.length; offset += 500) {
    try {
      const data = await request<{ found: Array<{ archive_id: string }> }>('/api/admin/books/exists', {
        method: 'POST',
        body: { ids: ids.slice(offset, offset + 500) }
      });
      for (const row of data.found || []) stored.add(row.archive_id);
    } catch {
      // Older deployment without the bulk lookup: preflight checks each id.
      return stored;
    }
  }
  return stored;
}

/**
 * The harvester's queue is drained before any live search: it holds far more
 * per section than one page of results, and it is what keeps a thin section
 * going after its own search has nothing left.
 */
async function queuedSuggestions(
  lang: LibraryLang,
  categorySlug: string,
  tried: Set<string>
): Promise<{ pool: Suggestion[]; total: number }> {
  if (!config.useQueue) return { pool: [], total: 0 };
  const queue = await readQueue();
  const section = queue?.sections?.[`${lang}:${categorySlug}`];
  const items = (section?.items || []).filter((item) => item.id && !tried.has(item.id));
  if (items.length === 0) return { pool: [], total: 0 };

  const stored = await storedArchiveIds(items.map((item) => item.id));
  const pool = items
    .filter((item) => !stored.has(item.id))
    .map((item) => ({ id: item.id, title: item.title }));
  return { pool, total: items.length };
}

async function fillSection(
  lang: LibraryLang,
  category: Category,
  remaining: number,
  state: RunState,
  sectionState: SectionState
): Promise<number> {
  const key = `${lang}:${category.slug}`;
  const tried = new Set<string>(sectionState.details.map((detail) => detail.id));
  // One query per section caps the pool at whatever that phrase happens to
  // match; several short queries are merged so a thin section keeps a backlog.
  const terms = categorySearchTerms(category.slug, category.title);
  let termIndex = 0;
  let page = 1;
  let added = 0;
  let rejectedBatches = 0;
  let sawCandidates = false;
  const countedTerms = new Set<string>();
  if (terms.length > 1) {
    log(`  · ${terms.length} queries: ${terms.map((term) => `"${term}"`).join(', ')}`);
  }

  const countsBefore = await categoryCounts(lang);
  const queue = await queuedSuggestions(lang, category.slug, tried);
  const queuePool = queue.pool;
  if (queue.total > 0) {
    log(`  · queue: ${queue.total} item(s), ${queuePool.length} not yet stored`);
  }

  while (
    added < remaining &&
    (queuePool.length > 0 || (termIndex < terms.length && page <= config.maxSearchPages))
  ) {
    await stopRequested();
    if (budgetReached()) break;

    let pool: Suggestion[] = [];

    if (queuePool.length > 0) {
      pool = queuePool.splice(0, Math.max(1, config.batchSize));
    } else {
      const term = terms[termIndex];
      const response = await suggest(lang, category, page, term);
      sectionState.lastScanAt = nowIso();
      if (page === 1 && !countedTerms.has(term)) {
        // Page 1 is re-requested after every batch, so the pool is counted once.
        countedTerms.add(term);
        const found = response.stats?.totalResults ?? response.stats?.totalFetched;
        if (typeof found === 'number' && found > 0) {
          sectionState.archiveResults = (sectionState.archiveResults || 0) + found;
        }
        log(`  · "${term}" -> ${typeof found === 'number' ? found : '?'} result(s) on archive.org`);
      }

      pool = (response.suggestions || []).filter((suggestion) => {
        if (!suggestion.id || tried.has(suggestion.id)) return false;
        if (suggestion.isExisting || suggestion.feedbackStatus === 'selected') return false;
        if (suggestion.feedbackStatus === 'rejected') return false;
        if (suggestion.isExistingElsewhere && !config.allowSectionMove) return false;
        return true;
      });

      if (pool.length === 0) {
        if (response.stats?.hasMore && page < config.maxSearchPages) {
          page++;
          continue;
        }
        termIndex++;
        page = 1;
        rejectedBatches = 0;
        continue;
      }
    }

    sawCandidates = true;

    const budgetLeft = config.maxBooksPerRun > 0
      ? config.maxBooksPerRun - booksAddedThisRun
      : Number.MAX_SAFE_INTEGER;
    const needed = Math.min(remaining - added, budgetLeft);
    if (needed <= 0) break;

    const batch = pool.slice(0, Math.min(needed, Math.max(1, config.batchSize)));

    const accepted: Suggestion[] = [];
    for (const suggestion of batch) {
      await stopRequested();
      const verdict = await preflight(suggestion, lang, category.slug);
      if (verdict.ok) {
        accepted.push({ ...suggestion, title: verdict.title || suggestion.title });
      } else {
        tried.add(suggestion.id);
        sectionState.skipped++;
        sectionState.details.push({
          id: suggestion.id,
          title: suggestion.title,
          status: 'skipped',
          reason: `preflight:${verdict.reason}`
        });
        log(`  - reject ${suggestion.id} (${verdict.reason})`);
      }
    }

    if (accepted.length === 0) {
      if (++rejectedBatches > config.maxSearchPages) {
        termIndex++;
        page = 1;
        rejectedBatches = 0;
      }
      continue;
    }
    rejectedBatches = 0;

    if (config.dryRun) {
      for (const suggestion of accepted) {
        tried.add(suggestion.id);
        log(`  · would add ${suggestion.id} — ${suggestion.title}`);
        sectionState.details.push({
          id: suggestion.id,
          title: suggestion.title,
          status: 'dry-run'
        });
      }
      added += accepted.length;
      continue;
    }

    const { results } = await bulkAdd(lang, category, accepted);
    for (const result of results || []) {
      tried.add(result.id);
      const suggestion = accepted.find((item) => item.id === result.id);

      if (result.status === 'success') {
        added++;
        booksAddedThisRun++;
        sectionState.ids.push(result.id);
        consecutiveAiFailures = 0;
        consecutiveDbFailures = 0;

        if (result.usedFallback) {
          sectionState.fallbackIds.push(result.id);
          log(`  + added ${result.id} with FALLBACK description — ${suggestion?.title || ''}`);
        } else {
          log(`  + added ${result.id} — ${suggestion?.title || ''}`);
        }
      } else if (result.status === 'skipped') {
        sectionState.skipped++;
        log(`  - skipped ${result.id} (${result.reason})`);
      } else {
        sectionState.failed++;
        log(`  ! failed ${result.id} (${result.reason || result.message})`);
        if (result.reason === 'ai-unavailable') consecutiveAiFailures++;
        if (result.reason === 'db-write-failed') {
          dbWriteFailuresThisRun++;
          consecutiveDbFailures++;
        } else {
          consecutiveDbFailures = 0;
        }
      }

      sectionState.details.push({
        id: result.id,
        title: suggestion?.title,
        status: result.status,
        reason: result.reason,
        usedFallback: result.usedFallback
      });
    }

    if (consecutiveAiFailures >= 3) {
      throw new Error('Content generation is failing repeatedly (AI quota?). Stopping the sweep.');
    }

    // A broken write path (missing column, revoked grant) fails every candidate;
    // stopping after three keeps the run from burning the whole search budget.
    if (consecutiveDbFailures >= 3) {
      throw new Error('Database writes are failing repeatedly. Stopping the sweep.');
    }
  }

  if (config.dryRun) {
    sectionState.added += added;
    sectionState.completedAt = nowIso();
    dryRunSections[key] = sectionState;
    log(`  · dry run: ${added} candidate(s) would be added to ${key}; nothing was written`);
    return 0;
  }

  if (added > 0) {
    const countsAfter = await categoryCounts(lang);
    const delta = (countsAfter[category.slug] || 0) - (countsBefore[category.slug] || 0);
    if (delta !== added) {
      log(`  ! ${key}: expected +${added} books, database reports +${delta}`);
      sectionState.failed++;
      sectionState.details.push({
        id: 'count-mismatch',
        status: 'error',
        reason: `expected +${added}, got +${delta}`
      });
    }
  }

  // No new candidates at all → count the empty scan; after N of them the section
  // is parked as exhausted so the sweep stops revisiting it.
  if (added === 0 && !sawCandidates) {
    sectionState.emptyScans += 1;
    if (sectionState.emptyScans >= config.exhaustAfterEmptyScans && !sectionState.exhausted) {
      sectionState.exhausted = true;
      sectionState.exhaustedAt = nowIso();
      log(`  = ${key} marked exhausted after ${sectionState.emptyScans} empty scan(s)`);
    }
  } else if (added > 0) {
    sectionState.emptyScans = 0;
  }

  sectionState.added += added;
  sectionState.completedAt = nowIso();
  state.sections[key] = sectionState;
  await saveState(state);

  // A run that is killed at the job timeout never reports, and the dashboard
  // then shows an hours-old "last run" while books keep arriving. Reporting at
  // every section boundary keeps that timestamp honest.
  await postRunReport('stopped', state, 'in progress');

  return added;
}

interface SectionSlot {
  lang: LibraryLang;
  category: Category;
}

/** Arabic edition first, then English, each in dashboard order. */
async function buildSectionOrder(): Promise<SectionSlot[]> {
  const slots: SectionSlot[] = [];

  for (const lang of config.langs) {
    const categories = await fetchCategories(lang);
    const filtered = config.onlyCategory
      ? categories.filter((category) => config.onlyCategory.split(',').includes(category.slug))
      : categories;

    if (filtered.length === 0) {
      log(`No sections found for lang=${lang} (filter=${config.onlyCategory || 'none'})`);
      continue;
    }

    log(`lang=${lang}: ${filtered.length} section(s) to process`);
    for (const category of filtered) slots.push({ lang, category });
  }

  return slots;
}

/**
 * A sweep that does not finish today must not restart from the first section
 * tomorrow, otherwise the tail of the list never receives books. Rotating the
 * list to the stored cursor makes the sweep advance and wrap around.
 */
function rotateToCursor(slots: SectionSlot[]): SectionSlot[] {
  if (!sweepCursor) return slots;

  const index = slots.findIndex(
    (slot) => slot.lang === sweepCursor!.lang && slot.category.slug === sweepCursor!.slug
  );

  if (index <= 0) {
    if (index < 0) log(`Stored cursor ${sweepCursor.lang}:${sweepCursor.slug} is gone; starting from the top`);
    return slots;
  }

  log(`Resuming at ${sweepCursor.lang}:${sweepCursor.slug} (${index + 1}/${slots.length})`);
  return [...slots.slice(index), ...slots.slice(0, index)];
}

async function sweep(): Promise<void> {
  const state = await loadState();
  state.sweepStartedAt = state.sweepStartedAt || nowIso();
  state.sweepCompletedAt = undefined;
  state.sweepStopReason = undefined;
  if (!config.dryRun) await saveState(state);

  let processed = 0;
  let consecutiveSectionFailures = 0;

  const slots = rotateToCursor(await buildSectionOrder());
  const firstSlot = slots[0];
  if (slots.length > 0 && !sweepCursor) {
    await saveCursor({ lang: firstSlot.lang, slug: firstSlot.category.slug });
  }

  try {
    for (let slotIndex = 0; slotIndex < slots.length; slotIndex++) {
      const { lang, category } = slots[slotIndex];
      const nextSlot = slots[(slotIndex + 1) % slots.length];
      const key = `${lang}:${category.slug}`;
      const existing = state.sections[key];

      if (existing?.exhausted) {
        log(`= ${key}: exhausted (${existing.exhaustedAt}), skipping`);
        await saveCursor({ lang: nextSlot.lang, slug: nextSlot.category.slug });
        continue;
      }

      if (existing?.completedAt && existing.added >= config.booksPerSection) {
        log(`= ${key}: already done today (+${existing.added})`);
        await saveCursor({ lang: nextSlot.lang, slug: nextSlot.category.slug });
        continue;
      }

      await ensureCanContinue();

      const sectionState = existing || emptySection();
      const remaining = Math.max(0, config.booksPerSection - sectionState.added);
      log(`> ${key} — targeting ${config.booksPerSection}, remaining ${remaining}`);

      let sectionFailed = false;
      for (let attempt = 1; ; attempt++) {
        try {
          await fillSection(
            lang,
            category,
            Math.max(0, config.booksPerSection - sectionState.added),
            state,
            sectionState
          );
          consecutiveSectionFailures = 0;
          break;
        } catch (error) {
          if (error instanceof StopRequested) throw error;
          const reason =
            error instanceof HttpError ? `HTTP ${error.status}` : String((error as any)?.message || error);
          const transient = !(error instanceof HttpError) || error.status >= 500;

          // The Worker answers 503 when a burst of searches runs it out of CPU,
          // and archive.org throttles bursts too. Both clear on their own, so a
          // section gets one more try after a pause before it is written off.
          if (transient && attempt < 3) {
            log(`  ! ${key} ${reason}; retrying in ${attempt * 30}s`);
            await new Promise((resolve) => setTimeout(resolve, attempt * 30000));
            continue;
          }

          // One section the Worker cannot serve must not cost the whole day:
          // record it and move on, and stop only when the API looks down.
          consecutiveSectionFailures++;
          sectionFailed = true;
          sectionState.details.push({ id: 'section-error', status: 'error', reason });
          sectionState.completedAt = nowIso();
          state.sections[key] = sectionState;
          if (!config.dryRun) await saveState(state);
          log(`  ! ${key} failed (${reason}); moving to the next section`);
          if (consecutiveSectionFailures >= 6) {
            log('Six sections in a row failed; stopping the sweep');
            throw error;
          }
          break;
        }
      }
      processed++;
      await saveCursor({ lang: nextSlot.lang, slug: nextSlot.category.slug });
      // A section that just failed usually means the Worker or archive.org is
      // under pressure, so give the next one a longer breather.
      // Roughly one request a second keeps the sweep under Cloudflare's bot
      // heuristics; the earlier 1.5s gap drew a 503 challenge after ~40 minutes.
      await new Promise((resolve) =>
        setTimeout(resolve, sectionFailed ? 45000 : 4000 + Math.floor(Math.random() * 2000))
      );
    }
  } catch (error) {
    if (error instanceof StopRequested) {
      log(`Sweep halted early: ${error.message}`);
      state.sweepStopReason = error.message;
    } else {
      throw error;
    }
  }

  state.sweepCompletedAt = nowIso();
  if (!config.dryRun) await saveState(state);
  await writeReport(
    config.dryRun ? { ...state, sections: dryRunSections, sweepStopReason: stopReason || undefined } : state
  );
  log(
    `Sweep finished: ${processed} section(s) visited, ${booksAddedThisRun} book(s) added ` +
    `(limit ${config.maxBooksPerRun || 'none'})`
  );

  // A run that added nothing because every write failed is a failure, not a
  // completed sweep: the dashboard and the workflow must show it.
  const status = stopReason
    ? 'stopped'
    : booksAddedThisRun === 0 && dbWriteFailuresThisRun > 0
      ? 'failed'
      : 'completed';

  if (status === 'failed') {
    log(`Run marked failed: ${dbWriteFailuresThisRun} database write(s) failed and no book was added.`);
    process.exitCode = 1;
  }

  await postRunReport(status, state);
}

const REASON_LABELS: Record<string, string> = {
  'language-mismatch': 'لغة لا تطابق النسخة',
  'language-mismatch-ocr': 'نص الكتاب ليس بالإنجليزية',
  'foreign-language-title': 'عنوان بلغة أخرى',
  'unknown-language': 'لغة غير معروفة',
  'explicitly-incomplete': 'نسخة ناقصة صريحة',
  'empty-file': 'ملف فارغ',
  'no-readable-file': 'ملف غير مقروء',
  'too-few-pages': 'عدد صفحات ضئيل',
  'looks-like-part': 'يبدو جزءاً (وضع strict)',
  'metadata-unavailable': 'تعذر جلب البيانات',
  'exists-in-other-language': 'موجود في النسخة الأخرى',
  'exists-in-other-section': 'موجود في قسم آخر',
  'ai-unavailable': 'فشل توليد الوصف',
  'db-write-failed': 'فشل الحفظ',
  'timeout': 'انتهت مدة الطلب',
  'count-mismatch': 'عدم تطابق العدّاد'
};

function labelReason(reason?: string): string {
  if (!reason) return '-';

  const cleaned = reason.replace(/^preflight:/, '');
  const [code, ...rest] = cleaned.split(':');
  const detail = rest.join(':');
  const label = REASON_LABELS[code] || code;

  return detail ? `${label} (${detail})` : label;
}

async function writeReport(state: RunState): Promise<void> {
  const reportsDir = path.join(WORK_DIR, 'reports');
  await fs.mkdir(reportsDir, { recursive: true });
  const suffix = config.dryRun ? '-dryrun' : '';

  const entries = Object.entries(state.sections).sort(([a], [b]) => a.localeCompare(b));
  const totalAdded = entries.reduce((sum, [, section]) => sum + section.added, 0);
  const totalFallback = entries.reduce((sum, [, section]) => sum + section.fallbackIds.length, 0);
  const exhausted = entries.filter(([, section]) => section.exhausted).map(([key]) => key);

  const summary = [
    '| Section | Added | Skipped | Failed | Fallback | Pool | Exhausted | IDs |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...entries.map(([key, section]) =>
      `| ${key} | ${section.added} | ${section.skipped} | ${section.failed} | ` +
      `${section.fallbackIds.length} | ${section.archiveResults || '-'} | ${section.exhausted ? 'yes' : '-'} | ` +
      `${section.ids.join(', ') || '-'} |`
    )
  ];

  const detailBlocks = entries
    .filter(([, section]) => section.details.length > 0)
    .map(([key, section]) => {
      const rows = section.details.map((detail) =>
        `| ${detail.id} | ${(detail.title || '-').slice(0, 70)} | ${detail.status}` +
        `${detail.usedFallback ? ' (fallback)' : ''} | ${labelReason(detail.reason)} |`
      );

      return [
        `## ${key}`,
        '',
        ...(section.fallbackIds.length > 0
          ? [`Fallback descriptions: ${section.fallbackIds.join(', ')}`, '']
          : []),
        '| Archive ID | Title | Status | Reason |',
        '| --- | --- | --- | --- |',
        ...rows,
        ''
      ].join('\n');
    });

  const header = [
    `# Auto add books — ${state.day}`,
    '',
    `Started: ${state.sweepStartedAt || '-'}`,
    `Completed: ${state.sweepCompletedAt || '-'}`,
    `Mode: ${completenessMode()} | minPages=${minBookPages()} | target/section=${config.booksPerSection}` +
      ` | max/run=${config.maxBooksPerRun || 'none'}`,
    `Totals: added=${totalAdded}, fallback=${totalFallback}, exhausted=${exhausted.length}`,
    ''
  ];

  if (state.sweepStopReason) {
    header.push(`Stopped early: ${state.sweepStopReason}`, '');
  }

  const markdown = [...header, ...summary, '', ...detailBlocks].join('\n');

  await fs.writeFile(path.join(reportsDir, `${state.day}${suffix}.md`), markdown);
  await fs.writeFile(path.join(reportsDir, `${state.day}${suffix}.json`), JSON.stringify(state, null, 2));
  log(`Report written to ${path.join(reportsDir, `${state.day}${suffix}.md`)}`);
}

function msUntilNextRun(): number {
  const [hours, minutes] = config.runAtUtc.split(':').map((part) => int(part, 0));
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hours, minutes, 0, 0));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next.getTime() - now.getTime();
}

async function main(): Promise<void> {
  if (!config.once && !config.daily) {
    log('Nothing to do: pass --once or --daily');
    process.exit(1);
  }

  log(
    `Start | base=${config.baseUrl} langs=${config.langs.join(',')} ` +
    `books/section=${config.booksPerSection} max/run=${config.maxBooksPerRun || 'none'} ` +
    `batch=${config.batchSize} dryRun=${config.dryRun} completeness=${completenessMode()} ` +
    `minPages=${minBookPages()}`
  );

  await stopRequested();
  await login();

  const startSweep = async (): Promise<boolean> => {
    const state = await applyRemoteSettings();
    if (state === 'ok') return true;
    // Only the "switch is off" case is a run worth recording; skipping a slot
    // after a completed sweep must leave lastRunStatus alone.
    if (state === 'disabled') await postRunReport('disabled');
    return false;
  };

  if (config.once) {
    if (!(await startSweep())) return;
    await sweep();
    return;
  }

  // --daily: one sweep per day, then sleep until the next run slot.
  for (;;) {
    const state = await loadState();
    await stopRequested();

    if (state.sweepCompletedAt) {
      const waitMs = msUntilNextRun();
      log(`Sweep already completed today. Sleeping ${Math.round(waitMs / 60000)} minute(s) until ${config.runAtUtc} UTC`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      booksAddedThisRun = 0;
      dbWriteFailuresThisRun = 0;
      continue;
    }

    if (!(await startSweep())) {
      const waitMs = msUntilNextRun();
      log(`Automation is off. Sleeping ${Math.round(waitMs / 60000)} minute(s) until ${config.runAtUtc} UTC`);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      continue;
    }

    await sweep();
    booksAddedThisRun = 0;
    dbWriteFailuresThisRun = 0;
  }
}

process.on('SIGINT', () => {
  log('Interrupted by user. Progress has been saved; rerun to resume today\'s sweep.');
  process.exit(130);
});

main().catch(async (error: any) => {
  log(`Aborted: ${error?.message || error}`);
  await postRunReport('failed').catch(() => undefined);
  process.exit(1);
});

