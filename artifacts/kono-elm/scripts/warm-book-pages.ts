/**
 * warm-book-pages — renders book pages ahead of the crawler so the first visit
 * is a cache hit instead of a render. Only books whose metadata is already in
 * the edge store are warmed: those are the cheap renders.
 *
 *   BASE_URL=https://hudalibrary.com ADMIN_PASSWORD=… pnpm exec tsx scripts/warm-book-pages.ts
 *
 * Resumes from a cursor in KV and stops after WARM_BATCH pages, so the whole
 * catalogue is covered in a few days and refreshed continuously afterwards.
 */
const BASE_URL = (process.env.BASE_URL || 'https://hudalibrary.com').replace(/\/$/, '');
const PASSWORD = process.env.ADMIN_PASSWORD || '';
const BATCH = Math.max(1, Number(process.env.WARM_BATCH || 150));
const CONCURRENCY = 3;
const USER_AGENT = 'HudaLibrary-Warmup/1.0 (+https://hudalibrary.com)';

let cookie = '';

interface BookRow {
  id: number;
  archiveId: string;
  lang: string;
  slug: string;
  newSlug: string | null;
}

function log(message: string) {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

async function login(): Promise<void> {
  if (!PASSWORD) throw new Error('ADMIN_PASSWORD is required');
  const response = await fetch(`${BASE_URL}/api/admin/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
    body: JSON.stringify({ password: PASSWORD })
  });
  if (!response.ok) throw new Error(`login failed: HTTP ${response.status}`);
  const raw = response.headers.get('set-cookie') || '';
  const session = raw.split(',').find((part) => part.includes('admin_session'));
  if (!session) throw new Error('login succeeded without a session cookie');
  cookie = session.split(';')[0];
}

async function getCursor(name?: string): Promise<number> {
  const query = name ? `?name=${name}` : '';
  const response = await fetch(`${BASE_URL}/__meta/cursor${query}`, { headers: { 'User-Agent': USER_AGENT } });
  if (!response.ok) return 0;
  const body = (await response.json().catch(() => ({}))) as { after?: number };
  return Number(body.after) || 0;
}

async function setCursor(after: number): Promise<void> {
  await fetch(`${BASE_URL}/__meta/cursor?name=warm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-token': PASSWORD, 'User-Agent': USER_AGENT },
    body: JSON.stringify({ after })
  });
}

async function fetchBatch(after: number): Promise<BookRow[]> {
  const response = await fetch(`${BASE_URL}/api/admin/books?after=${after}&limit=${BATCH}`, {
    headers: { cookie, 'User-Agent': USER_AGENT }
  });
  if (!response.ok) throw new Error(`book batch failed: HTTP ${response.status}`);
  return (await response.json()) as BookRow[];
}

async function hasMeta(archiveId: string): Promise<boolean> {
  const response = await fetch(`${BASE_URL}/book-meta/${encodeURIComponent(archiveId)}`, {
    headers: { 'User-Agent': USER_AGENT }
  });
  return response.ok;
}

function pageUrl(book: BookRow): string {
  const slug = encodeURIComponent(book.newSlug || book.slug);
  return book.lang === 'en' ? `${BASE_URL}/en/book/${slug}` : `${BASE_URL}/book/${slug}`;
}

async function warmOne(book: BookRow): Promise<'warm' | 'skipped' | 'error'> {
  try {
    if (!(await hasMeta(book.archiveId))) return 'skipped';
    const response = await fetch(pageUrl(book), {
      headers: { accept: 'text/html', 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(60000)
    });
    return response.ok ? 'warm' : 'error';
  } catch {
    return 'error';
  }
}

async function main() {
  await login();
  const start = await getCursor('warm');
  const metaCursor = await getCursor();

  // Only books the metadata sweep has already reached can be warmed cheaply;
  // anything beyond that cursor would render through archive.org again.
  const rows = (await fetchBatch(start)).filter((row) => row.id <= metaCursor);
  log(`cursor ${start}, metadata at ${metaCursor}, ${rows.length} to warm`);

  if (rows.length === 0) {
    await setCursor(0);
    log('caught up with the metadata sweep; cursor reset to 0');
    return;
  }

  const counts = { warm: 0, skipped: 0, error: 0 };
  let index = 0;

  const worker = async () => {
    while (index < rows.length) {
      const row = rows[index++];
      const result = await warmOne(row);
      counts[result]++;
      if (counts.warm && counts.warm % 25 === 0) log(`warmed ${counts.warm}`);
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const next = rows[rows.length - 1].id;
  await setCursor(next);

  log(
    `done: ${counts.warm} warmed, ${counts.skipped} awaiting metadata, ` +
      `${counts.error} errors; cursor ${next}`
  );
}

main().catch((error) => {
  console.error('warmup failed:', error);
  process.exit(1);
});

export {};
