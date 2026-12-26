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

import { CURATED_AUTHORS } from '../src/data/curated-authors';

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ngguypbttfbgragcldxo.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const ORIGIN = (process.env.PRERENDER_ORIGIN || 'http://127.0.0.1:3000').replace(/\/$/, '');
const SITE = (process.env.SITE_URL || 'https://hudalibrary.com').replace(/\/$/, '');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const LIMIT = Number(process.env.PRERENDER_LIMIT || 300);
const CONCURRENCY = Math.max(1, Number(process.env.PRERENDER_CONCURRENCY || 6));
// Stored pages keep the markup they were rendered with, so a layout change only
// reaches them when they are rendered again. A positive value re-renders that
// many already-stored targets, spread over the catalogue.
const REFRESH = Math.max(0, Number(process.env.PRERENDER_REFRESH || 0));
/**
 * The stored page is only as good as the metadata behind it, and a run that
 * cannot read `/book-meta` would overwrite good pages with excerpt-less ones
 * while reporting success. One book that carries an excerpt proves the whole
 * path before anything is stored, and the probe repeats during the run.
 */
const CANARY_IDS = [
  '20240601_20240601_0057',
  'salafiyah-mn-ftawa-alaqydh-b23',
  'TajweedRulesByMahaRashed',
  'ERIC_EJ1137186'
];
const META_CHECK_EVERY = Math.max(0, Number(process.env.PRERENDER_META_CHECK_EVERY || 250));
const META_FAILURE_LIMIT = Math.max(1, Number(process.env.PRERENDER_META_FAILURE_LIMIT || 2));
/** Mirrors PAGE_SIZE in the section pages: sixty books per page. */
const SECTION_PAGE_SIZE = 60;
const PAGE_SIZE = 1000;

interface BookRef {
  lang: string;
  slug: string;
  newSlug: string | null;
  archiveId: string;
  categorySlug: string;
  legacySlug: string | null;
}

function fail(message: string): never {
  console.error(`prerender: ${message}`);
  process.exit(1);
}

interface StoredMeta {
  identifier?: string;
  title?: string;
  excerpt?: string | null;
  [key: string]: unknown;
}

/**
 * Set once and read by every runner. A page already rendered is dropped rather
 * than stored, so an aborted run stops writing instead of finishing the batch it
 * had in flight.
 */
const state = { aborted: false, reason: '' };

function abort(reason: string): void {
  if (state.aborted) return;
  state.aborted = true;
  state.reason = reason;
  console.error(`prerender: aborting - ${reason}`);
}

/** 404 means the book was never enriched; anything else must be a working source. */
async function readMeta(archiveId: string): Promise<StoredMeta | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(
      `${SITE}/book-meta/${encodeURIComponent(archiveId)}?probe=${Date.now()}`,
      { headers: { accept: 'application/json' }, signal: controller.signal, cache: 'no-store' }
    );
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`source answered ${response.status}`);

    let payload: StoredMeta;
    try {
      payload = (await response.json()) as StoredMeta;
    } catch {
      throw new Error('source answered with invalid JSON');
    }
    if (!payload || typeof payload.title !== 'string' || !payload.title) {
      throw new Error('payload has no title');
    }
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A book without an excerpt is normal, so the canary must be one that has it:
 * its absence from the rendered HTML is then a real failure.
 */
async function metaCanary(books: BookRef[]): Promise<{ archiveId: string; excerpt: string }> {
  const override = process.env.PRERENDER_META_CANARY_ID;
  const candidates = override ? [override, ...CANARY_IDS] : CANARY_IDS;
  const inCatalogue = new Set(books.map((book) => book.archiveId).filter(Boolean));
  let lastMiss = 'no candidate is in the catalogue';

  for (const archiveId of candidates) {
    if (!inCatalogue.has(archiveId)) continue;
    const meta = await readMeta(archiveId).catch((error) => {
      fail(`book-meta preflight failed for ${archiveId}: ${error instanceof Error ? error.message : String(error)}`);
    });
    if (!meta) {
      lastMiss = `${archiveId} has no stored metadata`;
      continue;
    }
    if (typeof meta.excerpt === 'string' && meta.excerpt.trim()) {
      return { archiveId, excerpt: meta.excerpt };
    }
    lastMiss = `${archiveId} carries no excerpt`;
  }

  fail(`no canary book with an excerpt could be verified (${lastMiss})`);
}

/** The same check the runner repeats; a cached answer would defeat it. */
async function probeMeta(canary: { archiveId: string; excerpt: string }): Promise<void> {
  const meta = await readMeta(canary.archiveId);
  if (!meta) throw new Error(`canary ${canary.archiveId} disappeared from the source`);
  if (typeof meta.excerpt !== 'string' || !meta.excerpt.trim()) {
    throw new Error(`canary ${canary.archiveId} lost its excerpt`);
  }
}

function normalize(value: string): string {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Renders one known book and requires its passage in the HTML. This is the only
 * check that proves the render reads the stored object rather than merely that
 * the endpoint answers.
 */
async function verifyCanary(
  canary: { archiveId: string; excerpt: string },
  books: BookRef[]
): Promise<void> {
  const book = books.find((entry) => entry.archiveId === canary.archiveId);
  if (!book) fail(`canary ${canary.archiveId} is not in the catalogue`);

  const path = pagePath(book);
  const response = await fetch(ORIGIN + path, { headers: { accept: 'text/html' } });
  if (!response.ok) fail(`canary page ${path} answered ${response.status}`);

  const html = await response.text();
  if (!html.includes('</html>')) fail(`canary page ${path} came back incomplete`);
  if (!normalize(html).includes(normalize(canary.excerpt).slice(0, 60))) {
    fail(`canary page ${path} has no excerpt: the render is not reading /book-meta`);
  }
  console.log(`prerender: canary ok (${canary.archiveId}, ${canary.excerpt.length} chars)`);
}

async function catalogue(): Promise<BookRef[]> {
  const books: BookRef[] = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/seo_books?select=lang,slug,new_slug,archive_id,category_slug&order=id.asc&limit=${PAGE_SIZE}&offset=${offset}`,
      { headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${SUPABASE_KEY}` } }
    );
    if (!response.ok) fail(`catalogue read failed: ${response.status} ${await response.text()}`);

    const rows = (await response.json()) as
      { lang: string; slug: string; new_slug: string | null; archive_id: string | null; category_slug: string | null }[];
    if (rows.length === 0) break;

    for (const row of rows) {
      const slug = row.new_slug || row.slug;
      if (!slug) continue;
      books.push({
        lang: row.lang === 'en' ? 'en' : 'ar',
        slug,
        newSlug: row.new_slug,
        archiveId: row.archive_id || '',
        categorySlug: row.category_slug || '',
        legacySlug: row.new_slug && row.slug !== row.new_slug && row.slug.includes('--') ? row.slug : null
      });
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

interface Target {
  url: string;
  key: string;
  label: string;
  /** Listing pages change whenever a book is added, so they are never left to the random refresh. */
  listing?: boolean;
}

async function categoryList(): Promise<{ slug: string; lang: string }[]> {
  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/seo_categories?select=slug,lang&order=display_order.asc`,
    { headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${SUPABASE_KEY}` } }
  );
  if (!response.ok) {
    console.warn(`prerender: category read failed: ${response.status}`);
    return [];
  }
  return (await response.json()) as { slug: string; lang: string }[];
}

/**
 * Book pages are not the only ones that outrun the CPU budget: the sitemap, the
 * author pages and the category pages render on request too, and a crawler that
 * meets 1102 there stops walking the site.
 */
async function extraTargets(books: BookRef[]): Promise<Target[]> {
  const targets: Target[] = [
    { url: '/sitemap.xml', key: 'prerender/sitemap.xml', label: 'sitemap', listing: true },
    { url: '/', key: 'prerender/home.html', label: 'home', listing: true },
    { url: '/en', key: 'prerender/en-home.html', label: 'en home', listing: true }
  ];

  for (const author of CURATED_AUTHORS) {
    const slug = encodeURIComponent(author.slug);
    targets.push({
      url: `/author/${slug}`,
      key: `prerender/author/${author.slug}.html`,
      label: `author ${author.slug}`,
      listing: true
    });
  }

  const counts = new Map<string, number>();
  for (const book of books) {
    if (!book.categorySlug) continue;
    const key = `${book.lang}:${book.categorySlug}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  for (const category of await categoryList()) {
    const slug = encodeURIComponent(category.slug);
    const english = category.lang === 'en';
    targets.push({
      url: english ? `/en/${slug}` : `/${slug}`,
      key: `prerender/${english ? 'en-category' : 'category'}/${category.slug}.html`,
      label: `${english ? 'en ' : ''}category ${category.slug}`,
      listing: true
    });

    // The section page shows sixty books; the rest live behind ?page=N, which
    // the Worker keys separately so a page number never answers with page one.
    const pages = Math.ceil((counts.get(`${category.lang}:${category.slug}`) ?? 0) / SECTION_PAGE_SIZE);
    for (let page = 2; page <= pages; page += 1) {
      targets.push({
        url: english ? `/en/${slug}?page=${page}` : `/${slug}?page=${page}`,
        key: `prerender/${english ? 'en-category' : 'category'}/${category.slug}-p${page}.html`,
        label: `${english ? 'en ' : ''}category ${category.slug} page ${page}`,
        listing: true
      });
    }
  }

  return targets;
}

async function store(key: string, html: string): Promise<boolean> {
  const response = await fetch(
    `${SITE}/__meta/prerender?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: {
        'x-admin-token': ADMIN_PASSWORD,
        'content-type': key.endsWith('.xml') ? 'application/xml; charset=utf-8' : 'text/html; charset=utf-8'
      },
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
  // The canary proves the metadata path before the first write: the source
  // answers, and the page built from it actually carries the passage.
  const canary = await metaCanary(books);
  await verifyCanary(canary, books);

  const existing = await storedKeys();
  const targets: Target[] = [
    ...books.map((book) => ({ url: pagePath(book), key: storageKey(book), label: book.slug })),
    ...(await extraTargets(books))
  ];
  const missing = targets.filter((target) => !existing.has(target.key));

  // A book that was added today is invisible until its section is rendered
  // again, and the random refresh below covers too few pages to notice. Every
  // listing page costs one render, so they are re-rendered on each run.
  missing.push(...targets.filter((target) => target.listing && existing.has(target.key)));

  if (REFRESH > 0) {
    const stale = targets.filter((target) => existing.has(target.key) && !target.listing);
    for (let i = stale.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [stale[i], stale[j]] = [stale[j], stale[i]];
    }
    missing.push(...stale.slice(0, REFRESH));
  }

  console.log(
    `prerender: ${targets.length} pages (${books.length} books), ${existing.size} stored, ${missing.length} missing, rendering up to ${LIMIT}`
  );

  let rendered = 0;
  let failed = 0;
  let storeFailures = 0;
  let sinceCheck = 0;
  let metaFailures = 0;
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
    while (!state.aborted && next < queue.length) {
      const target = queue[next++];
      try {
        const response = await fetch(ORIGIN + target.url, { headers: { accept: 'text/html' } });
        if (!response.ok) {
          failed += 1;
          note(`${response.status} ${target.label}`);
          console.warn(`  skip ${response.status} ${target.label}`);
          continue;
        }

        const html = await response.text();
        const complete = html.includes('</html>') || html.includes('</urlset>');
        if (!complete) {
          failed += 1;
          note(`incomplete ${target.label}`);
          console.warn(`  skip incomplete ${target.label}`);
          continue;
        }

        // Read again right before the write: a runner that was already fetching
        // when the source failed must drop its page instead of storing it.
        if (state.aborted) {
          note(`dropped ${target.label}`);
          continue;
        }

        if (!(await store(target.key, html))) {
          storeFailures += 1;
          continue;
        }

        rendered += 1;
        if (rendered % 50 === 0) {
          const minutes = (Date.now() - started) / 60_000;
          console.log(`  rendered ${rendered} (${(rendered / Math.max(minutes, 0.1)).toFixed(0)}/min)`);
        }

        sinceCheck += 1;
        if (META_CHECK_EVERY > 0 && sinceCheck >= META_CHECK_EVERY) {
          sinceCheck = 0;
          try {
            await probeMeta(canary);
            metaFailures = 0;
          } catch (error) {
            metaFailures += 1;
            const message = error instanceof Error ? error.message : String(error);
            console.warn(`  meta probe failed ${metaFailures}/${META_FAILURE_LIMIT}: ${message}`);
            if (metaFailures >= META_FAILURE_LIMIT) {
              abort(`book-meta source stopped responding: ${message}`);
            }
          }
        }
      } catch (error) {
        failed += 1;
        note(`error ${target.label}: ${error instanceof Error ? error.message : String(error)}`);
        console.warn(`  error ${target.label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  });

  await Promise.all(runners);

  if (state.aborted) {
    // Only the run record is written. Pages already stored stay, nothing new is
    // written, and the dashboard must not read this as a successful run.
    const aborted = {
      status: 'aborted',
      reason: state.reason,
      finishedAt: new Date().toISOString(),
      catalogue: books.length,
      targets: targets.length,
      storedBefore: existing.size,
      missing: missing.length,
      rendered,
      renderFailures: failed,
      storeFailures,
      minutes: Math.round((Date.now() - started) / 600),
      concurrency: CONCURRENCY,
      samples: failureSamples
    };
    await store('prerender/last-run.json', JSON.stringify(aborted, null, 2));
    fail(`run aborted: ${state.reason} (${rendered} pages stored before the abort)`);
  }

  console.log(
    `prerender: done, ${rendered} stored, ${failed} render failures, ${storeFailures} store failures, ` +
      `${Math.max(0, missing.length - rendered - storeFailures)} left for later`
  );
  const summary = {
    status: 'completed',
    finishedAt: new Date().toISOString(),
    catalogue: books.length,
    targets: targets.length,
    storedBefore: existing.size,
    missing: missing.length,
    rendered,
    renderFailures: failed,
    storeFailures,
    minutes: Math.round((Date.now() - started) / 600),
    concurrency: CONCURRENCY,
    samples: failureSamples
  };
  // The Worker answers a legacy `title--id` URL from these, so a crawler that
  // still holds one costs a read instead of a render. Only books whose page was
  // missing at the start of the run need one; rewriting the whole catalogue
  // every night would cost more requests than the pages themselves.
  const aliases = books.filter(
    (book) => book.legacySlug && book.archiveId && !existing.has(storageKey(book))
  );
  for (const book of aliases) {
    await store(`prerender/alias/${book.lang}/${book.archiveId}`, book.slug);
  }
  if (aliases.length) console.log(`prerender: ${aliases.length} legacy aliases refreshed`);

  await store('prerender/last-run.json', JSON.stringify(summary, null, 2));
  console.log(`prerender: summary ${JSON.stringify(summary)}`);

  if (missing.length > 0 && rendered === 0) fail('no page could be rendered or stored');
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));

export {};
