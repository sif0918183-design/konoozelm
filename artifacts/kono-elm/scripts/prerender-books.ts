/**
 * Renders book pages to R2 so a request costs one object read instead of a
 * render.
 *
 * The Worker runs on a ten-millisecond CPU budget and a cold book page exceeds
 * it, which is what Cloudflare reports as error 1102. This script runs in GitHub
 * Actions where no such budget exists: it starts the Next server locally, walks
 * the catalogue, renders only the pages that are not stored yet, and hands each
 * finished page to the Worker for storage.
 *
 * Reads the catalogue in three narrow columns and never touches Supabase from
 * the request path, so the free plan's egress allowance stays intact.
 */

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ngguypbttfbgragcldxo.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const ORIGIN = (process.env.PRERENDER_ORIGIN || 'http://127.0.0.1:3000').replace(/\/$/, '');
const SITE = (process.env.SITE_URL || 'https://hudalibrary.com').replace(/\/$/, '');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const LIMIT = Number(process.env.PRERENDER_LIMIT || 300);
const CONCURRENCY = Math.max(1, Number(process.env.PRERENDER_CONCURRENCY || 6));
const PAGE_SIZE = 1000;

interface BookRef {
  lang: string;
  slug: string;
  newSlug: string | null;
}

function fail(message: string): never {
  console.error(`prerender: ${message}`);
  process.exit(1);
}

async function catalogue(): Promise<BookRef[]> {
  const books: BookRef[] = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/seo_books?select=lang,slug,new_slug&order=id.asc&limit=${PAGE_SIZE}&offset=${offset}`,
      { headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${SUPABASE_KEY}` } }
    );
    if (!response.ok) fail(`catalogue read failed: ${response.status} ${await response.text()}`);

    const rows = (await response.json()) as { lang: string; slug: string; new_slug: string | null }[];
    if (rows.length === 0) break;

    for (const row of rows) {
      const slug = row.new_slug || row.slug;
      if (slug) books.push({ lang: row.lang === 'en' ? 'en' : 'ar', slug, newSlug: row.new_slug });
    }
    if (rows.length < PAGE_SIZE) break;
  }

  return books;
}

async function storedKeys(): Promise<Set<string>> {
  const keys = new Set<string>();
  let cursor: string | null = null;

  do {
    const url = new URL(`${SITE}/__meta/prerender`);
    url.searchParams.set('prefix', 'prerender/');
    if (cursor) url.searchParams.set('cursor', cursor);

    const response = await fetch(url, { headers: { 'x-admin-token': ADMIN_PASSWORD } });
    if (!response.ok) fail(`key listing failed: ${response.status} ${await response.text()}`);

    const body = (await response.json()) as { keys: string[]; cursor: string | null };
    body.keys.forEach((key) => keys.add(key));
    cursor = body.cursor;
  } while (cursor);

  return keys;
}

function pagePath(book: BookRef): string {
  const prefix = book.lang === 'en' ? '/en/book/' : '/book/';
  return prefix + encodeURIComponent(book.slug);
}

function storageKey(book: BookRef): string {
  return `prerender/${book.lang}/${book.slug}.html`;
}

async function store(key: string, html: string): Promise<boolean> {
  const response = await fetch(
    `${SITE}/__meta/prerender?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'x-admin-token': ADMIN_PASSWORD, 'content-type': 'text/html; charset=utf-8' },
      body: html
    }
  );
  if (response.ok) return true;

  console.warn(`  store failed ${response.status} for ${key}: ${(await response.text()).slice(0, 200)}`);
  return false;
}

/**
 * A rejected token and a Worker that predates the endpoint look the same from
 * the render loop, and both waste a full run. Ask once, up front, and say which
 * one it is.
 */
async function preflight(): Promise<void> {
  const response = await fetch(`${SITE}/__meta/prerender`, {
    headers: { 'x-admin-token': ADMIN_PASSWORD }
  });
  if (response.status === 401) fail('the Worker rejected ADMIN_PASSWORD');
  if (response.status === 404) fail('the deployed Worker has no /__meta/prerender endpoint yet');
  if (!response.ok) fail(`preflight failed: ${response.status} ${await response.text()}`);
}

async function main(): Promise<void> {
  if (!SUPABASE_KEY) fail('SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY is required');
  if (!ADMIN_PASSWORD) fail('ADMIN_PASSWORD is required');

  await preflight();

  const books = await catalogue();
  const existing = await storedKeys();
  const missing = books.filter((book) => !existing.has(storageKey(book)));

  console.log(
    `prerender: ${books.length} books, ${existing.size} stored, ${missing.length} missing, rendering up to ${LIMIT}`
  );

  let rendered = 0;
  let failed = 0;
  let storeFailures = 0;
  const failureSamples: string[] = [];
  const note = (message: string) => {
    if (failureSamples.length < 10) failureSamples.push(message);
  };
  const started = Date.now();

  const queue = missing.slice(0, LIMIT);
  let next = 0;

  // A render spends most of its wall time waiting on Supabase and on the stored
  // metadata, not on the CPU, so a handful of pages in flight costs little and
  // turns a seven-hour pass into one.
  const runners = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    while (next < queue.length) {
      const book = queue[next++];
      try {
        const response = await fetch(ORIGIN + pagePath(book), { headers: { accept: 'text/html' } });
        if (!response.ok) {
          failed += 1;
          note(`${response.status} ${book.slug}`);
          console.warn(`  skip ${response.status} ${book.slug}`);
          continue;
        }

        const html = await response.text();
        if (!html.includes('</html>')) {
          failed += 1;
          note(`incomplete ${book.slug}`);
          console.warn(`  skip incomplete ${book.slug}`);
          continue;
        }

        if (!(await store(storageKey(book), html))) {
          storeFailures += 1;
          continue;
        }

        rendered += 1;
        if (rendered % 50 === 0) {
          const minutes = (Date.now() - started) / 60_000;
          console.log(`  rendered ${rendered} (${(rendered / Math.max(minutes, 0.1)).toFixed(0)}/min)`);
        }
      } catch (error) {
        failed += 1;
        note(`error ${book.slug}: ${error instanceof Error ? error.message : String(error)}`);
        console.warn(`  error ${book.slug}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  });

  await Promise.all(runners);

  console.log(
    `prerender: done, ${rendered} stored, ${failed} render failures, ${storeFailures} store failures, ` +
      `${Math.max(0, missing.length - rendered - storeFailures)} left for later`
  );
  const summary = {
    finishedAt: new Date().toISOString(),
    catalogue: books.length,
    storedBefore: existing.size,
    missing: missing.length,
    rendered,
    renderFailures: failed,
    storeFailures,
    minutes: Math.round((Date.now() - started) / 600),
    concurrency: CONCURRENCY,
    samples: failureSamples
  };
  await store('prerender/last-run.json', JSON.stringify(summary, null, 2));
  console.log(`prerender: summary ${JSON.stringify(summary)}`);

  if (missing.length > 0 && rendered === 0) fail('no page could be rendered or stored');
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));

export {};
