/**
 * Worker entry: the OpenNext handler plus a cron trigger for the book
 * automation.
 *
 * GitHub never delivered a `schedule` event for this repository, so the cron
 * lives on Cloudflare. A Worker cannot call its own hostname (the loop-back
 * times out with 522), so the tick does not run the sweep itself: it reads the
 * dashboard's automation settings straight from Supabase and, when today's
 * sweep has not completed yet, dispatches the GitHub workflow that owns the
 * sweep logic.
 */

import handler from './.open-next/worker.js';
import { isExcerptSuppressed, publicStoredMeta } from './src/lib/book-excerpt';

interface WorkerKV {
  get(key: string, type?: 'json'): Promise<any>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

interface ExecutionContext {
  waitUntil(promise: Promise<any>): void;
}

interface ScheduledController {
  cron: string;
  scheduledTime: number;
}

interface Env {
  NEXT_INC_CACHE_KV: WorkerKV;
  NEXT_INC_CACHE_R2_BUCKET: R2Bucket;
  ADMIN_PASSWORD?: string;
  NEXT_PUBLIC_SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  CRON_DEBUG_TOKEN?: string;
}

const REPO = 'sif0918183-design/konoozelm';
const DISPATCH_KEY = 'automation:last-dispatch';
const TICK_KEY = 'automation:last-tick';
const ERROR_KEY = 'automation:last-error';
const DISPATCH_COOLDOWN_MS = 45 * 60 * 1000;

function log(message: string): void {
  console.log(`[automation-cron] ${message}`);
}

function utcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

async function settings(env: Env): Promise<any | null> {
  const url = `${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/automation_settings?id=eq.1&select=enabled,last_run_at,last_run_status`;
  const response = await fetch(url, {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY || '',
      authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY || ''}`
    }
  });
  if (!response.ok) throw new Error(`settings read failed: ${response.status}`);
  const rows = await response.json();
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function dispatchSweep(env: Env, force = false): Promise<void> {
  const response = await fetch(`https://api.github.com/repos/${REPO}/dispatches`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'konoozelm-cron',
      'content-type': 'application/json'
    },
    // A forced dispatch carries the flag through to the workflow, which would
    // otherwise turn it away at its own gate.
    body: JSON.stringify({ event_type: 'daily-sweep', client_payload: { force } })
  });

  if (!response.ok) throw new Error(`dispatch failed: ${response.status} ${await response.text()}`);
  await env.NEXT_INC_CACHE_KV.put(DISPATCH_KEY, new Date().toISOString());
}

async function tick(env: Env, force = false): Promise<string> {
  if (!env.GITHUB_DISPATCH_TOKEN) return 'GITHUB_DISPATCH_TOKEN is missing';

  const row = await settings(env);
  if (!row) return 'no automation settings row';
  if (!row.enabled) return 'automation is off in the dashboard';

  // The script enforces a 110-minute gap itself, so a tick inside that window
  // would only start a run that exits straight away.
  const lastRunMs = row.last_run_at ? Date.parse(row.last_run_at) : NaN;
  if (!force && Number.isFinite(lastRunMs) && Date.now() - lastRunMs < 100 * 60 * 1000) {
    return `last run finished ${Math.round((Date.now() - lastRunMs) / 60000)} min ago; waiting`;
  }

  const handledToday =
    row.last_run_at &&
    String(row.last_run_at).slice(0, 10) === utcDay() &&
    (row.last_run_status === 'completed' || row.last_run_status === 'disabled');
  if (!force && handledToday) return `already handled today at ${row.last_run_at} (${row.last_run_status})`;

  const lastDispatch = await env.NEXT_INC_CACHE_KV.get(DISPATCH_KEY);
  if (lastDispatch && Date.now() - Date.parse(lastDispatch) < DISPATCH_COOLDOWN_MS) {
    return `a sweep was dispatched at ${lastDispatch}; waiting for it to finish`;
  }

  try {
    await dispatchSweep(env, force);
    await env.NEXT_INC_CACHE_KV.delete(ERROR_KEY);
    return 'dispatched daily-sweep';
  } catch (error: any) {
    // A dead token here is silent otherwise: the dashboard only shows the last
    // run, and a run that never starts leaves the previous one in place.
    const message = String(error?.message || error).slice(0, 300);
    await env.NEXT_INC_CACHE_KV.put(ERROR_KEY, `${new Date().toISOString()} ${message}`).catch(() => undefined);
    throw error;
  }
}

/**
 * `/__cron/status` and `/__cron/run` exist because a cron trigger gives no
 * visible signal when it is misconfigured; both need CRON_DEBUG_TOKEN.
 */
const COVER_PREFIX = '/cover/';
const THUMB_PREFIX = '/thumb/';

/**
 * Book covers live on archive.org, which speaks HTTP/1.1 only: a grid of twelve
 * covers queues six at a time behind separate TLS handshakes and the hero image
 * waits behind them. Serving them from our own origin over HTTP/2, cached at the
 * edge, removes both problems.
 *
 * The width is picked by the caller so a grid card asks for 240-320 px and a
 * detail page for 640 px: IIIF renders the exact size instead of shipping the
 * 638 px scan to every slot.
 */
const THUMB_WIDTHS = [160, 240, 320, 400, 640, 800, 1200];

async function imageProxy(request: Request, url: URL, ctx: ExecutionContext, thumb: boolean): Promise<Response> {
  const prefix = thumb ? THUMB_PREFIX : COVER_PREFIX;
  const id = decodeURIComponent(url.pathname.slice(prefix.length));
  if (!id || id.includes('/')) return new Response('bad cover id', { status: 400 });

  const requested = Number(url.searchParams.get('w') || 0);
  const width = thumb && THUMB_WIDTHS.includes(requested) ? requested : 0;

  const cache = (caches as any).default;
  const cacheKey = new Request(
    `${url.origin}${prefix}${encodeURIComponent(id)}${width ? `?w=${width}` : ''}`,
    { method: 'GET' }
  );
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const encoded = encodeURIComponent(id);
  // Archive.org keeps pre-rendered derivatives at 319 px and 638 px. Asking for
  // a wide slot and then handing back the 319 px one is what made covers look
  // soft, so the fallback list follows the requested width.
  const derivatives = width >= 640
    ? ['n0_w400.jpg', 'n0_w300.jpg', 'n0_thumb.jpg']
    : width >= 400
      ? ['n0_w400.jpg', 'n0_w300.jpg', 'n0_thumb.jpg']
      : ['n0_w300.jpg', 'n0_thumb.jpg'];

  const sources = thumb
    ? [
        ...(width ? [`https://iiif.archive.org/image/iiif/2/${encoded}%2Fpage%2Fn0/full/${width},/0/default.jpg`] : []),
        ...derivatives.map((name) => `https://archive.org/download/${encoded}/page/${name}`),
        `https://archive.org/services/img/${encoded}`
      ]
    : [`https://archive.org/services/img/${encoded}`];

  let upstream: Response | undefined;
  for (const source of sources) {
    const attempt = await fetch(source, {
      headers: { accept: 'image/*' },
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 2592000, '404': 86400, '500-599': 60 } }
    } as any);
    if (attempt.ok) {
      upstream = attempt;
      break;
    }
    upstream = attempt;
  }

  if (!upstream || !upstream.ok) {
    return new Response('cover not found', {
      status: upstream?.status === 404 ? 404 : 502,
      headers: { 'cache-control': 'public, max-age=300' }
    });
  }

  const response = new Response(upstream.body, {
    status: 200,
    headers: {
      'content-type': upstream.headers.get('content-type') || 'image/jpeg',
      'cache-control': 'public, max-age=31536000, immutable'
    }
  });
  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}


const PRERENDER_PATH = '/__meta/prerender';
const PRERENDER_KEY_PREFIX = 'prerender/';

/**
 * A book page renders past the plan's ten-millisecond CPU budget on a cold
 * cache, and Cloudflare answers 1102 instead of the page. The build workflow
 * renders each page outside the Worker and parks the finished HTML here, so a
 * request is one object read instead of a render.
 */
const PRERENDER_ROOT_STATIC = new Set([
  'about-us',
  'contact-us',
  'continue-reading',
  'copyright-policy',
  'donate',
  'privacy-policy',
  'terms-of-use',
  'reader',
  'admin',
  'api',
  'book',
  'author',
  'en',
  'sitemap.xml',
  'robots.txt',
  'manifest.json'
]);

function decodeSlug(value: string): string | null {
  try {
    const slug = decodeURIComponent(value);
    return slug && !slug.includes('/') ? slug : null;
  } catch {
    return null;
  }
}

/**
 * A book page renders past the plan's ten-millisecond CPU budget on a cold
 * cache, and Cloudflare answers 1102 instead of the page. The sitemap, the
 * author pages and the category pages do the same, and a crawler that meets
 * 1102 there stops walking the site. The build workflow renders all of them
 * outside the Worker and parks the finished response here, so a request is one
 * object read instead of a render.
 */
function prerenderKey(pathname: string, page = 1): string | null {
  if (pathname === '/sitemap.xml') return `${PRERENDER_KEY_PREFIX}sitemap.xml`;
  if (pathname === '/') return `${PRERENDER_KEY_PREFIX}home.html`;
  if (pathname === '/en' || pathname === '/en/') return `${PRERENDER_KEY_PREFIX}en-home.html`;

  const book = pathname.match(/^\/(en\/)?book\/(.+)$/);
  if (book) {
    const slug = decodeSlug(book[2]);
    return slug ? `${PRERENDER_KEY_PREFIX}${book[1] ? 'en' : 'ar'}/${slug}.html` : null;
  }

  const author = pathname.match(/^\/(en\/)?author\/(.+)$/);
  if (author) {
    const slug = decodeSlug(author[2]);
    return slug ? `${PRERENDER_KEY_PREFIX}${author[1] ? 'en-author' : 'author'}/${slug}.html` : null;
  }

  // A section past its first sixty books is a separate page, so the query is
  // part of the key; without it every page number answered with page one.
  const pageSuffix = page > 1 ? `-p${page}` : '';

  const english = pathname.match(/^\/en\/([^/]+)\/?$/);
  if (english) {
    const slug = decodeSlug(english[1]);
    return slug && !PRERENDER_ROOT_STATIC.has(slug)
      ? `${PRERENDER_KEY_PREFIX}en-category/${slug}${pageSuffix}.html`
      : null;
  }

  const root = pathname.match(/^\/([^/]+)\/?$/);
  if (root) {
    const slug = decodeSlug(root[1]);
    return slug && !PRERENDER_ROOT_STATIC.has(slug)
      ? `${PRERENDER_KEY_PREFIX}category/${slug}${pageSuffix}.html`
      : null;
  }

  return null;
}

const ALIAS_KEY_PREFIX = `${PRERENDER_KEY_PREFIX}alias/`;

/**
 * A legacy book URL carries the archive id after `--`. Rendering one costs a
 * catalogue lookup and, for an id that is not in the catalogue, an archive.org
 * fetch that then writes a row: a crawler walking the old URLs is enough to
 * spend the plan's CPU and to fill the table with books nobody asked for. The
 * alias object answers the redirect with a single read instead.
 */
async function legacyBookRedirect(url: URL, env: Env): Promise<Response | null> {
  const match = url.pathname.match(/^\/(en\/)?book\/(.+)$/);
  if (!match) return null;
  const slug = decodeSlug(match[2]);
  if (!slug || !slug.includes('--')) return null;
  const id = slug.split('--').pop()?.trim();
  if (!id) return null;

  const lang = match[1] ? 'en' : 'ar';
  const object = await env.NEXT_INC_CACHE_R2_BUCKET
    .get(`${ALIAS_KEY_PREFIX}${lang}/${id}`)
    .catch(() => null);
  if (!object) {
    // A book the panel has just added has no alias yet: it is stored under its
    // own `title--id` slug, and the page redirects to the canonical one, so a
    // stored page still wins and anything else falls through to the renderer.
    return (await servePrerendered(url, env)) || null;
  }

  const target = (await object.text()).trim();
  if (!target) return staticNotFound();

  return new Response(null, {
    status: 308,
    headers: {
      location: `${url.origin}/${lang === 'en' ? 'en/' : ''}book/${encodeURIComponent(target)}`,
      'cache-control': 'public, max-age=0, s-maxage=86400',
      'x-huda-source': 'alias'
    }
  });
}

async function servePrerendered(url: URL, env: Env): Promise<Response | null> {
  const requested = Number(url.searchParams.get('page') || '1');
  const page = Number.isFinite(requested) && requested > 1 ? Math.floor(requested) : 1;
  const key = prerenderKey(url.pathname, page);
  if (!key) return null;

  const object = await env.NEXT_INC_CACHE_R2_BUCKET.get(key).catch(() => null);
  if (!object) return null;

  return new Response(object.body, {
    status: 200,
    headers: {
      'content-type': key.endsWith('.xml') ? 'application/xml; charset=utf-8' : 'text/html; charset=utf-8',
      ...(object.httpMetadata?.contentEncoding ? { 'content-encoding': object.httpMetadata.contentEncoding } : {}),
      // A listing changes as soon as a book is added, and the store only
      // learns about it at the nightly render, so the edge keeps those copies
      // for half an hour instead of six hours. Book pages never change.
      'cache-control': listingKey(key)
        ? 'public, max-age=0, s-maxage=1800, stale-while-revalidate=3600'
        : 'public, max-age=0, s-maxage=21600, stale-while-revalidate=86400',
      'x-huda-source': 'r2'
    }
  });
}

function listingKey(key: string): boolean {
  return (
    key.startsWith('prerender/category/') ||
    key.startsWith('prerender/en-category/') ||
    key.startsWith('prerender/author/') ||
    key === 'prerender/home.html' ||
    key === 'prerender/en-home.html' ||
    key === 'prerender/sitemap.xml'
  );
}

async function prerenderStoreHandler(request: Request, url: URL, env: Env): Promise<Response> {
  if (!env.ADMIN_PASSWORD || request.headers.get('x-admin-token') !== env.ADMIN_PASSWORD) {
    return new Response('unauthorized', { status: 401 });
  }

  if (request.method === 'GET') {
    const single = url.searchParams.get('key');
    if (single) {
      const object = await env.NEXT_INC_CACHE_R2_BUCKET.get(single);
      if (!object) return new Response('not found', { status: 404 });
      return new Response(object.body, {
        headers: { 'content-type': object.httpMetadata?.contentType || 'application/octet-stream' }
      });
    }

    const prefix = url.searchParams.get('prefix') || PRERENDER_KEY_PREFIX;
    const listed = await env.NEXT_INC_CACHE_R2_BUCKET.list({
      prefix,
      limit: 1000,
      cursor: url.searchParams.get('cursor') || undefined
    });
    return Response.json({
      keys: listed.objects.map((object) => object.key),
      cursor: listed.truncated ? listed.cursor : null
    });
  }

  if (request.method === 'POST') {
    const key = url.searchParams.get('key');
    const allowed = key.startsWith(PRERENDER_KEY_PREFIX) || key.startsWith(`${ASSET_FALLBACK_PREFIX}/`);
    if (!key || !allowed || key.includes('..')) {
      return new Response('bad key', { status: 400 });
    }
    const body = await request.arrayBuffer();
    if (!body.byteLength || body.byteLength > 8_000_000) {
      return new Response('bad payload', { status: 413 });
    }
    // Cloudflare decodes or drops a request's content-encoding before the Worker
    // sees it, so the stored bytes are checked for the gzip magic instead.
    const bytes = new Uint8Array(body, 0, 2);
    const gzipped = bytes.length === 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    const encoding = gzipped ? 'gzip' : undefined;
    await env.NEXT_INC_CACHE_R2_BUCKET.put(key, body, {
      httpMetadata: {
        contentType: key.startsWith(`${ASSET_FALLBACK_PREFIX}/`)
          ? assetContentType(key)
          : key.endsWith('.xml')
            ? 'application/xml; charset=utf-8'
            : 'text/html; charset=utf-8',
        ...(encoding ? { contentEncoding: encoding } : {})
      }
    });
    return new Response('ok');
  }

  if (request.method === 'DELETE') {
    const key = url.searchParams.get('key');
    if (!key || !key.startsWith(PRERENDER_KEY_PREFIX) || key.includes('..')) {
      return new Response('bad key', { status: 400 });
    }
    // Dropping an object makes the next request render the page again, which is
    // how a listing is brought up to date between prerender runs.
    await env.NEXT_INC_CACHE_R2_BUCKET.delete(key);
    return new Response('ok');
  }

  return new Response('method not allowed', { status: 405 });
}

const NOT_CACHEABLE = /^\/(api\/|admin|_next\/|cover\/|thumb\/)/;

/**
 * Crawlers spend most of the day asking for files this site never had:
 * `/wp-login.php`, `/.env`, a stray archive. Each miss used to reach the
 * renderer, and a render costs more than the free plan's ten milliseconds of
 * CPU, so a burst of them reads as an outage. Answering here spends nothing.
 */
const JUNK_FILE =
  /\.(php\d?|asp|aspx|jsp|cgi|env|sql|git|svn|bak|old|swp|ini|log|zip|tar|gz|tgz|rar|7z|exe|sh|pl|py|rb|yml|yaml|conf|config|json5)$/i;

const JUNK_PREFIXES = [
  '/wp-', '/wordpress', '/xmlrpc', '/phpmyadmin', '/pma', '/cgi-bin', '/vendor/',
  '/solr/', '/manager/', '/actuator', '/console', '/owa/', '/autodiscover', '/hnap',
  '/boaform', '/telescope', '/graphql', '/.git', '/.env', '/.svn', '/.aws', '/.ssh',
  '/setup', '/install', '/shell', '/config'
];

/** Last segment is a slug we publish; the junk rules never second-guess those. */
const CONTENT_PREFIX =
  /^\/(?:book|author|en\/book|en\/author|reader|api\/|admin|__meta|book-meta|cover|thumb|_next)\//;

function isJunkPath(pathname: string): boolean {
  if (CONTENT_PREFIX.test(pathname)) return false;
  if (JUNK_FILE.test(pathname)) return true;
  return JUNK_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

const NOT_FOUND_HTML = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>الصفحة غير موجودة | مكتبة الهدى</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#f8fafc;color:#0f172a}main{text-align:center;padding:2rem}a{color:#0f5132;font-weight:700}</style></head><body><main><h1>الصفحة غير موجودة</h1><p>The page you asked for is not here.</p><p><a href="/">العودة إلى المكتبة</a> · <a href="/en">Back to the library</a></p></main></body></html>`;

function staticNotFound(): Response {
  return new Response(NOT_FOUND_HTML, {
    status: 404,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=86400',
      'x-robots-tag': 'noindex'
    }
  });
}

/** The API prefixes that exist; any other /api/ path is a miss, not a page. */
const KNOWN_API = ['/api/admin/', '/api/automation/', '/api/donations/', '/api/download', '/api/pdf-proxy'];

/** Pages whose query string is read in the browser, so one render serves all. */
const CLIENT_SHELL = /^\/(?:reader|continue-reading|en\/continue-reading)\/?$/;

/**
 * The plan caps a request at ten milliseconds of CPU, and a section page renders
 * sixty cards from the database in one go. Serving the finished HTML from the
 * edge for six hours keeps the crawler and the reader off that budget: the
 * first visitor renders, the rest are handed the stored copy.
 */
async function htmlCache(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  // Checked before the cacheable test because the sitemap arrives without an
  // HTML Accept header, and a stored page must be served whatever the client
  // asked for.
  if (request.method === 'GET') {
    const prerendered = await servePrerendered(url, env);
    if (prerendered) return prerendered;
  }

  const cacheable =
    request.method === 'GET' &&
    !NOT_CACHEABLE.test(url.pathname) &&
    !url.searchParams.has('_rsc') &&
    (request.headers.get('accept') || '').includes('text/html');
  if (!cacheable) return (handler as any).fetch(request, env, ctx);

  const cache = (caches as any).default;
  // The reader and the continue-reading list read their query string in the
  // browser, so every `?pdf=…` variant would otherwise pay for its own render.
  const cacheKey = CLIENT_SHELL.test(url.pathname) ? `${url.origin}${url.pathname}` : url.toString();
  const key = new Request(cacheKey, { method: 'GET' });
  const hit = await cache.match(key);
  if (hit) return hit;

  let response: Response;
  try {
    response = await (handler as any).fetch(request, env, ctx);
  } catch (error) {
    // A render that throws leaves the crawler with nothing to index; logging the
    // cause and a Retry-After tells Google the page is temporarily unavailable
    // rather than gone.
    console.error('render failed', url.pathname, error instanceof Error ? error.message : String(error));
    return new Response('temporarily unavailable', { status: 503, headers: { 'retry-after': '60' } });
  }
  if (response.status === 404 && !response.headers.has('set-cookie')) {
    // A miss is a rendered page too; keeping it for an hour stops a crawler
    // walking the same dead links from paying for them again.
    const miss = new Response(response.body, response);
    miss.headers.set('cache-control', 'public, max-age=0, s-maxage=3600');
    ctx.waitUntil(cache.put(key, miss.clone()));
    return miss;
  }
  if (response.status !== 200 || response.headers.has('set-cookie')) return response;

  const stored = new Response(response.body, response);
  stored.headers.set('cache-control', 'public, max-age=0, s-maxage=21600, stale-while-revalidate=86400');
  ctx.waitUntil(cache.put(key, stored.clone()));
  return stored;
}


const BOOK_META_PREFIX = '/book-meta/';
const META_CURSOR_PATH = '/__meta/cursor';
const ENRICH_PATH = '/__meta/enrich';
/**
 * One sweep of the catalogue used to cost two requests per book - a read and a
 * write - which is enough to exhaust the daily request allowance on its own.
 * This endpoint moves a whole batch of objects per request instead.
 */
const ENRICH_BATCH_LIMIT = 60;
const META_CURSOR_KEY = 'meta-backfill:cursor';

/**
 * archive.org metadata documents reach several megabytes for a long scan, and
 * parsing one inside a request is what pushed book pages past the CPU budget.
 * The sweep extracts the handful of fields a page renders and stores them here;
 * the page then reads a two-kilobyte object instead of the whole document.
 */
async function bookMetaHandler(request: Request, url: URL, env: Env): Promise<Response> {
  const id = decodeURIComponent(url.pathname.slice(BOOK_META_PREFIX.length));
  if (!id || id.includes('/')) return new Response('bad id', { status: 400 });

  if (request.method === 'POST' || request.method === 'PUT') {
    if (!env.ADMIN_PASSWORD || request.headers.get('x-admin-token') !== env.ADMIN_PASSWORD) {
      return new Response('unauthorized', { status: 401 });
    }
    const body = await request.text();
    if (!body || body.length > 400_000) return new Response('bad payload', { status: 413 });

    // The excerpt sweep knows only the identifier and the passage, so a POST is
    // merged into whatever the metadata sweep already stored.
    let payload = body;
    const existing = await env.NEXT_INC_CACHE_R2_BUCKET.get(`book-meta/${id}.json`);
    if (existing) {
      try {
        payload = JSON.stringify({ ...(await existing.json()), ...JSON.parse(body) });
      } catch {
        payload = body;
      }
    }

    await env.NEXT_INC_CACHE_R2_BUCKET.put(`book-meta/${id}.json`, payload, {
      httpMetadata: { contentType: 'application/json' }
    });
    return new Response('ok');
  }

  const object = await env.NEXT_INC_CACHE_R2_BUCKET.get(`book-meta/${id}.json`);
  if (!object) {
    return new Response('not found', { status: 404, headers: { 'cache-control': 'public, max-age=60' } });
  }

  // A withheld passage leaves the public copy only. The object in R2 keeps it,
  // and /__meta/enrich still serves it to the admin token, so removing an id
  // from the list brings the passage back without a re-sweep. The shorter TTL
  // bounds how long an edge copy of the stripped answer outlives that change.
  if (isExcerptSuppressed(id)) {
    const meta = await object.json().catch(() => null);
    return Response.json(publicStoredMeta(id, meta as Record<string, unknown> | null) ?? {}, {
      headers: { 'cache-control': 'public, max-age=600' }
    });
  }

  return new Response(object.body, {
    headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=86400' }
  });
}

async function enrichBatchHandler(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });
  if (!env.ADMIN_PASSWORD || request.headers.get('x-admin-token') !== env.ADMIN_PASSWORD) {
    return new Response('unauthorized', { status: 401 });
  }
  const body: any = await request.json().catch(() => null);
  const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];
  if (ids.length > ENRICH_BATCH_LIMIT) return new Response('batch too large', { status: 413 });

  if (body?.action === 'read') {
    const items = await Promise.all(
      ids.map(async (id) => {
        const object = await env.NEXT_INC_CACHE_R2_BUCKET.get(`book-meta/${id}.json`);
        if (!object) return { id, meta: null };
        return { id, meta: await object.json().catch(() => null) };
      })
    );
    return Response.json({ items });
  }

  if (body?.action === 'write') {
    const items: { id: string; meta: Record<string, unknown> }[] = Array.isArray(body?.items)
      ? body.items
      : [];
    if (items.length > ENRICH_BATCH_LIMIT) return new Response('batch too large', { status: 413 });
    let written = 0;
    for (const item of items) {
      if (!item?.id || typeof item.meta !== 'object' || item.meta === null) continue;
      const key = `book-meta/${String(item.id)}.json`;
      const existing = await env.NEXT_INC_CACHE_R2_BUCKET.get(key);
      let payload = JSON.stringify(item.meta);
      if (existing) {
        try {
          payload = JSON.stringify({ ...(await existing.json()), ...item.meta });
        } catch {
          /* keep the new payload when the stored object cannot be read */
        }
      }
      await env.NEXT_INC_CACHE_R2_BUCKET.put(key, payload, {
        httpMetadata: { contentType: 'application/json' }
      });
      written++;
    }
    return Response.json({ written });
  }

  return new Response('bad action', { status: 400 });
}

/** Where the backfill stopped, so each sweep continues instead of rescanning. */
async function metaCursorHandler(request: Request, url: URL, env: Env): Promise<Response> {
  const requested = url.searchParams.get('name');
  const name = requested === 'warm' || requested === 'excerpt' ? `${requested}:cursor` : META_CURSOR_KEY;
  if (request.method === 'POST') {
    if (!env.ADMIN_PASSWORD || request.headers.get('x-admin-token') !== env.ADMIN_PASSWORD) {
      return new Response('unauthorized', { status: 401 });
    }
    const body: any = await request.json().catch(() => null);
    const after = Number(body?.after);
    if (!Number.isFinite(after) || after < 0) return new Response('bad cursor', { status: 400 });
    await env.NEXT_INC_CACHE_KV.put(name, String(after));
    return new Response('ok');
  }
  const after = (await env.NEXT_INC_CACHE_KV.get(name)) || '0';
  return new Response(JSON.stringify({ after: Number(after) }), {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  });
}

const ASSET_FALLBACK_PREFIX = 'assets';

function assetContentType(pathname: string): string {
  if (pathname.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (pathname.endsWith('.css')) return 'text/css; charset=utf-8';
  if (pathname.endsWith('.json')) return 'application/json; charset=utf-8';
  if (pathname.endsWith('.svg')) return 'image/svg+xml';
  if (pathname.endsWith('.woff2')) return 'font/woff2';
  if (pathname.endsWith('.woff')) return 'font/woff';
  if (pathname.endsWith('.png')) return 'image/png';
  if (pathname.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

/**
 * A stored page names the script chunks of the build that rendered it. A new
 * deploy drops the chunks it no longer ships, and the page then hydrates from
 * nothing: every button on it, including the donation modal, stops working
 * until the page is rendered again. Each build copies its static files into R2,
 * so a chunk that the current deployment dropped is still served from there.
 */
async function archivedAsset(url: URL, env: Env): Promise<Response | null> {
  if (!url.pathname.startsWith('/_next/static/')) return null;

  // A route chunk such as app/book/[slug]/page-*.js is stored under whichever
  // spelling the archiving build wrote, and the platform may hand the request
  // over decoded or encoded, so every spelling is tried.
  const names: string[] = [];
  const push = (candidate: string) => {
    const name = `${ASSET_FALLBACK_PREFIX}${candidate}`;
    if (!names.includes(name)) names.push(name);
  };

  push(url.pathname);
  try {
    const decoded = decodeURIComponent(url.pathname);
    push(decoded);
    push(encodeURI(decoded));
  } catch {
    // a malformed escape cannot name a stored file
  }

  let object = null;
  for (const name of names) {
    object = await env.NEXT_INC_CACHE_R2_BUCKET.get(name).catch(() => null);
    if (object) break;
  }
  if (!object) return null;

  return new Response(object.body, {
    status: 200,
    headers: {
      'content-type': assetContentType(url.pathname),
      'cache-control': 'public, max-age=31536000, immutable',
      'x-huda-source': 'r2-asset'
    }
  });
}

async function fetchHandler(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === 'GET' && url.pathname.startsWith('/_next/static/')) {
    const archived = await archivedAsset(url, env);
    if (archived) return archived;
  }
  if (url.pathname.startsWith(COVER_PREFIX)) {
    return imageProxy(request, url, ctx, false);
  }
  if (url.pathname.startsWith(THUMB_PREFIX)) {
    return imageProxy(request, url, ctx, true);
  }
  if (url.pathname.startsWith(PRERENDER_PATH)) {
    return prerenderStoreHandler(request, url, env);
  }
  if (url.pathname.startsWith(BOOK_META_PREFIX)) {
    return bookMetaHandler(request, url, env);
  }
  if (url.pathname === META_CURSOR_PATH) {
    return metaCursorHandler(request, url, env);
  }
  if (url.pathname === ENRICH_PATH) {
    return enrichBatchHandler(request, env);
  }
  if (isJunkPath(url.pathname)) {
    return staticNotFound();
  }
  if (url.pathname.startsWith('/api/') && !KNOWN_API.some((prefix) => url.pathname.startsWith(prefix))) {
    return new Response(JSON.stringify({ error: 'not found' }), {
      status: 404,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600' }
    });
  }
  const legacy = await legacyBookRedirect(url, env);
  if (legacy) return legacy;
  if (url.pathname !== '/__cron/status' && url.pathname !== '/__cron/run') {
    return htmlCache(request, url, env, ctx);
  }

  if (!env.CRON_DEBUG_TOKEN || url.searchParams.get('token') !== env.CRON_DEBUG_TOKEN) {
    return new Response('not found', { status: 404 });
  }

  if (url.pathname === '/__cron/status') {
    const lastTick = (await env.NEXT_INC_CACHE_KV.get(TICK_KEY)) || 'never';
    const lastDispatch = (await env.NEXT_INC_CACHE_KV.get(DISPATCH_KEY)) || 'never';
    const lastError = (await env.NEXT_INC_CACHE_KV.get(ERROR_KEY)) || 'none';
    const row = await settings(env).catch((error: any) => ({ error: String(error?.message || error) }));
    return new Response(
      `last tick: ${lastTick}\nlast dispatch: ${lastDispatch}\nlast error: ${lastError}\nsettings: ${JSON.stringify(row)}`,
      {
      headers: { 'content-type': 'text/plain' }
    });
  }

  const result = await tick(env, url.searchParams.get('force') === '1').catch(
    (error: any) => `tick failed: ${error?.message || error}`
  );
  return new Response(result, { headers: { 'content-type': 'text/plain' } });
}

async function scheduledHandler(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
  ctx.waitUntil(
    env.NEXT_INC_CACHE_KV
      .put(TICK_KEY, `${new Date().toISOString()} cron=${event.cron}`)
      .catch(() => undefined)
  );
  ctx.waitUntil(
    tick(env)
      .then((result) => log(`${event.cron}: ${result}`))
      .catch((error: any) => log(`tick failed: ${error?.message || error}`))
  );
}

export default { fetch: fetchHandler, scheduled: scheduledHandler };
export { scheduledHandler as scheduled };
