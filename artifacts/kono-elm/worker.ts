/**
 * Worker entry: the OpenNext handler plus a cron trigger for the book
 * automation.
 *
 * GitHub's scheduler never delivered a single `schedule` event for this
 * repository, so the sweep is driven from Cloudflare instead. Each tick fills
 * one section with the dashboard's books-per-category value and advances a
 * cursor kept in KV; when the last section is done the run is reported to the
 * dashboard, which sets lastRunAt and stops the rest of the day's ticks.
 */

import handler from './.open-next/worker.js';

export default handler;

const ORIGIN = 'https://hudalibrary.com';
const CURSOR_KEY = 'automation:cursor:v1';

type LibraryLang = 'ar' | 'en';

interface Section {
  title: string;
  slug: string;
  lang: LibraryLang;
  displayOrder: number;
}

interface Cursor {
  day: string;
  index: number;
  added: number;
}

interface Suggestion {
  id: string;
  title: string;
  author?: string;
  language?: string;
}

interface WorkerKV {
  get(key: string, type?: 'json'): Promise<any>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

interface ScheduledController {
  cron: string;
  scheduledTime: number;
}

interface ExecutionContext {
  waitUntil(promise: Promise<any>): void;
}

interface Env {
  NEXT_INC_CACHE_KV: WorkerKV;
  ADMIN_PASSWORD?: string;
  AUTOMATION_BASE_URL?: string;
  CRON_DRY_RUN?: string;
}

function log(message: string): void {
  console.log(`[automation-cron] ${message}`);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

async function call(
  env: Env,
  path: string,
  init: { method?: string; body?: unknown; cookie?: string } = {}
): Promise<any> {
  const base = env.AUTOMATION_BASE_URL || ORIGIN;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (init.cookie) headers.cookie = init.cookie;

  const response = await fetch(`${base}${path}`, {
    method: init.method || 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body)
  });

  const text = await response.text();
  if (!response.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${response.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

async function login(env: Env): Promise<string> {
  const response = await fetch(`${env.AUTOMATION_BASE_URL || ORIGIN}/api/admin/auth`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: env.ADMIN_PASSWORD })
  });

  if (!response.ok) throw new Error(`login failed: ${response.status}`);
  const cookie = (response.headers.get('set-cookie') || '')
    .split(',')
    .map((part) => part.split(';')[0].trim())
    .find((part) => part.startsWith('admin_session='));

  if (!cookie) throw new Error('login returned no admin_session cookie');
  return cookie;
}

async function sections(env: Env, cookie: string, lang: LibraryLang): Promise<Section[]> {
  const categories = await call(env, `/api/admin/categories?lang=${lang}`, { cookie });
  return (Array.isArray(categories) ? categories : []).map((category: any) => ({
    title: category.title,
    slug: category.slug,
    lang,
    displayOrder: category.display_order ?? 0
  }));
}

function byDisplayOrder(a: Section, b: Section): number {
  return a.displayOrder - b.displayOrder || a.slug.localeCompare(b.slug);
}

function languageMatches(lang: LibraryLang, value?: string): boolean {
  const code = String(value || '').toLowerCase();
  if (!code) return true;
  return lang === 'ar' ? code.startsWith('ara') || code === 'ar' : code.startsWith('eng') || code === 'en';
}

async function runTick(env: Env): Promise<void> {
  if (!env.ADMIN_PASSWORD) {
    log('ADMIN_PASSWORD secret is missing; nothing to do');
    return;
  }

  const cookie = await login(env);
  const { settings } = await call(env, '/api/admin/automation', { cookie });

  if (!settings?.enabled) {
    log('automation is off in the dashboard');
    return;
  }
  if (
    settings.lastRunAt?.slice(0, 10) === today() &&
    settings.lastRunStatus === 'completed'
  ) {
    log(`sweep already completed today (${settings.lastRunAt})`);
    return;
  }

  const day = today();
  const stored = (await env.NEXT_INC_CACHE_KV.get(CURSOR_KEY, 'json')) as Cursor | null;
  let cursor: Cursor = stored && stored.day === day ? stored : { day, index: 0, added: 0 };

  const all = [...(await sections(env, cookie, 'ar')), ...(await sections(env, cookie, 'en'))];
  if (cursor.index >= all.length) {
    await call(env, '/api/admin/automation', {
      method: 'POST',
      cookie,
      body: {
        status: 'completed',
        day,
        added: cursor.added,
        fallback: 0,
        skipped: 0,
        failed: 0,
        sections: all.length,
        exhausted: [],
        stopReason: 'cloudflare-cron'
      }
    });
    await env.NEXT_INC_CACHE_KV.delete(CURSOR_KEY);
    log(`sweep finished: ${cursor.added} book(s) across ${all.length} section(s)`);
    return;
  }

  const section = all[cursor.index];
  const perSection = Math.max(1, Number(settings.booksPerCategory) || 3);

  if (env.CRON_DRY_RUN === 'true') {
    log(`dry run: would fill ${section.lang}:${section.slug} with ${perSection} book(s)`);
    return;
  }

  const { ids } = await call(env, `/api/admin/books?lang=${section.lang}&ids=true`, { cookie });
  const existing = new Set<string>(Array.isArray(ids) ? ids : []);

  const { suggestions } = await call(env, '/api/admin/suggest', {
    method: 'POST',
    cookie,
    body: {
      category: section.title,
      categorySlug: section.slug,
      query: section.title,
      lang: section.lang,
      page: 1,
      rows: 40
    }
  });

  const picks = (Array.isArray(suggestions) ? suggestions : [])
    .filter((item: Suggestion) => item?.id && !existing.has(item.id) && languageMatches(section.lang, item.language))
    .slice(0, perSection);

  let added = 0;
  if (picks.length > 0) {
    const { results } = await call(env, '/api/admin/books/bulk', {
      method: 'POST',
      cookie,
      body: {
        books: picks.map((book: Suggestion) => ({ id: book.id, title: book.title, author: book.author })),
        category: section.title,
        categorySlug: section.slug,
        lang: section.lang
      }
    });
    added = (Array.isArray(results) ? results : []).filter((result: any) => result?.ok).length;
  }

  cursor = { day, index: cursor.index + 1, added: cursor.added + added };
  await env.NEXT_INC_CACHE_KV.put(CURSOR_KEY, JSON.stringify(cursor));
  log(`${section.lang}:${section.slug} +${added} (section ${cursor.index}/${all.length}, ${cursor.added} today)`);
}

export const scheduled = async (event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> => {
  log(`scheduled event ${event.cron}`);
  ctx.waitUntil(
    runTick(env).catch((error: any) => log(`tick failed: ${error?.message || error}`))
  );
};
