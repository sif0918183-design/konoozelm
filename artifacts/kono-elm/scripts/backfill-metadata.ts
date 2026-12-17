/**
 * backfill-metadata — copies the archive.org fields a book page renders into the
 * R2 bucket the Worker binds, so rendering never parses a multi-megabyte
 * document. Runs on a GitHub runner (free CPU) and writes through the Worker.
 *
 *   BASE_URL=https://hudalibrary.com ADMIN_PASSWORD=… pnpm exec tsx scripts/backfill-metadata.ts
 *
 * Each run continues from the cursor the Worker keeps in KV and stops after
 * META_BATCH books, so the whole catalogue is covered in a few days without
 * hammering archive.org.
 */
import { extractBookMeta } from '../src/lib/book-meta';

const BASE_URL = (process.env.BASE_URL || 'https://hudalibrary.com').replace(/\/$/, '');
const PASSWORD = process.env.ADMIN_PASSWORD || '';
const BATCH = Math.max(1, Number(process.env.META_BATCH || 200));
const CONCURRENCY = 4;
const USER_AGENT = 'HudaLibrary-Metadata/1.0 (+https://hudalibrary.com)';

let cookie = '';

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

async function getCursor(): Promise<number> {
  const response = await fetch(`${BASE_URL}/__meta/cursor`, { headers: { 'User-Agent': USER_AGENT } });
  if (!response.ok) return 0;
  const body = (await response.json().catch(() => ({}))) as { after?: number };
  return Number(body.after) || 0;
}

async function setCursor(after: number): Promise<void> {
  await fetch(`${BASE_URL}/__meta/cursor`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-token': PASSWORD, 'User-Agent': USER_AGENT },
    body: JSON.stringify({ after })
  });
}

async function fetchBatch(after: number): Promise<{ id: number; archiveId: string; lang: string }[]> {
  const response = await fetch(`${BASE_URL}/api/admin/books?after=${after}&limit=${BATCH}`, {
    headers: { cookie, 'User-Agent': USER_AGENT }
  });
  if (!response.ok) throw new Error(`book batch failed: HTTP ${response.status}`);
  return (await response.json()) as { id: number; archiveId: string; lang: string }[];
}

async function alreadyStored(archiveId: string): Promise<boolean> {
  const response = await fetch(`${BASE_URL}/book-meta/${encodeURIComponent(archiveId)}`, {
    headers: { 'User-Agent': USER_AGENT }
  });
  if (!response.ok) return false;
  // The excerpt sweep can reach a book first and leave an object holding only
  // a passage; that is not a stored book, so the metadata sweep still has to
  // fill it in.
  const body: any = await response.json().catch(() => null);
  return Boolean(body && body.syncedAt);
}

async function store(archiveId: string, payload: unknown): Promise<void> {
  const response = await fetch(`${BASE_URL}/book-meta/${encodeURIComponent(archiveId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-token': PASSWORD, 'User-Agent': USER_AGENT },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(`store failed: HTTP ${response.status}`);
}

async function syncOne(archiveId: string): Promise<'stored' | 'present' | 'missing' | 'failed'> {
  try {
    if (await alreadyStored(archiveId)) return 'present';

    const response = await fetch(`https://archive.org/metadata/${encodeURIComponent(archiveId)}`, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(45000)
    });
    if (!response.ok) return 'missing';

    const data = await response.json();
    if (!data?.metadata) return 'missing';

    await store(archiveId, extractBookMeta(archiveId, data));
    return 'stored';
  } catch {
    return 'failed';
  }
}

async function main() {
  await login();
  const start = await getCursor();
  log(`cursor ${start}, batch ${BATCH}`);

  const rows = await fetchBatch(start);
  if (rows.length === 0) {
    await setCursor(0);
    log('catalogue complete; cursor reset to 0');
    return;
  }

  const counts = { stored: 0, present: 0, missing: 0, failed: 0 };
  let index = 0;

  const worker = async () => {
    while (index < rows.length) {
      const row = rows[index++];
      const result = await syncOne(row.archiveId);
      counts[result]++;
      if (result === 'stored' && counts.stored % 25 === 0) log(`stored ${counts.stored}`);
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const lastId = rows[rows.length - 1].id;
  await setCursor(rows.length < BATCH ? 0 : lastId);

  log(
    `done: ${counts.stored} stored, ${counts.present} already present, ` +
      `${counts.missing} missing on archive.org, ${counts.failed} failed; cursor ${rows.length < BATCH ? 0 : lastId}`
  );
}

main().catch((error) => {
  console.error('backfill failed:', error);
  process.exit(1);
});
