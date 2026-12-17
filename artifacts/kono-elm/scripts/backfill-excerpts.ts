/**
 * backfill-excerpts — stores the opening passage of every book's scanned text
 * next to its metadata, so a book page can show something only that page says.
 * Runs on a GitHub runner; the Worker only receives the finished passage.
 *
 *   BASE_URL=https://hudalibrary.com ADMIN_PASSWORD=… pnpm exec tsx scripts/backfill-excerpts.ts
 *
 * The OCR file runs to megabytes, so the sweep asks for the first sixteen
 * kilobytes with a range request and stops reading once it has them.
 */
import { extractExcerpt, looksReadable, EXCERPT_BYTES } from '../src/lib/book-excerpt';

const BASE_URL = (process.env.BASE_URL || 'https://hudalibrary.com').replace(/\/$/, '');
const PASSWORD = process.env.ADMIN_PASSWORD || '';
const BATCH = Math.max(1, Number(process.env.EXCERPT_BATCH || 300));
const CONCURRENCY = 4;
const USER_AGENT = 'HudaLibrary-Excerpts/1.0 (+https://hudalibrary.com)';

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

async function getCursor(name: string): Promise<number> {
  const response = await fetch(`${BASE_URL}/__meta/cursor?name=${name}`, {
    headers: { 'User-Agent': USER_AGENT }
  });
  if (!response.ok) return 0;
  const body = (await response.json().catch(() => ({}))) as { after?: number };
  return Number(body.after) || 0;
}

async function setCursor(name: string, after: number): Promise<void> {
  await fetch(`${BASE_URL}/__meta/cursor?name=${name}`, {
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

async function readStored(archiveId: string): Promise<Record<string, unknown> | null> {
  const response = await fetch(`${BASE_URL}/book-meta/${encodeURIComponent(archiveId)}`, {
    headers: { 'User-Agent': USER_AGENT }
  });
  if (!response.ok) return null;
  return (await response.json().catch(() => null)) as Record<string, unknown> | null;
}

async function store(archiveId: string, payload: unknown): Promise<void> {
  await fetch(`${BASE_URL}/book-meta/${encodeURIComponent(archiveId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-token': PASSWORD, 'User-Agent': USER_AGENT },
    body: JSON.stringify(payload)
  });
}

/** Reads at most EXCERPT_BYTES, whether or not the server honours the range. */
async function readHead(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '';
  try {
    while (text.length < EXCERPT_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return text;
}

/**
 * The text file rarely carries the item's own name ("FullVol1Al-fatihah..."),
 * so the direct guess only works sometimes. When it misses, the item's file
 * list says what the scan is actually called, and the answer is stored so the
 * next cycle does not have to ask again.
 */
async function findOcrUrl(identifier: string): Promise<string | undefined> {
  const encoded = encodeURIComponent(identifier);
  try {
    const response = await fetch(`https://archive.org/metadata/${encoded}`, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) return undefined;
    const data: any = await response.json();
    const file = (data?.files || []).find((f: any) =>
      String(f?.name || '').toLowerCase().endsWith('_djvu.txt')
    );
    return file ? `https://archive.org/download/${encoded}/${encodeURIComponent(file.name)}` : undefined;
  } catch {
    return undefined;
  }
}

async function fetchExcerpt(url: string, lang: 'ar' | 'en'): Promise<string | null> {
  try {
    const response = await fetch(url, {
      headers: { Range: `bytes=0-${EXCERPT_BYTES - 1}`, 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) return null;
    return extractExcerpt(await readHead(response), lang) || null;
  } catch {
    return null;
  }
}

async function main() {
  await login();
  const start = await getCursor('excerpt');
  const rows = await fetchBatch(start);
  log(`cursor ${start}, ${rows.length} books`);

  if (rows.length === 0) {
    await setCursor('excerpt', 0);
    log('catalogue complete; cursor reset to 0');
    return;
  }

  const counts = { stored: 0, empty: 0, skipped: 0, error: 0 };
  let index = 0;

  const worker = async () => {
    while (index < rows.length) {
      const row = rows[index++];
      try {
        const stored = await readStored(row.archiveId);
        // A stored null means an earlier run looked and found no usable text;
        // retrying it every cycle would waste the whole sweep.
        const previous = typeof stored?.excerpt === 'string' ? (stored.excerpt as string) : null;
        const lang = row.lang === 'en' ? 'en' : 'ar';
        // A passage stored before the readability gate existed is re-examined
        // once, so the bad ones disappear instead of sitting on the pages.
        if (previous && looksReadable(previous, lang)) {
          counts.skipped++;
          continue;
        }
        if (previous === null && stored && 'excerpt' in stored) {
          counts.skipped++;
          continue;
        }
        let ocrUrl = (stored?.ocrUrl as string | undefined) || undefined;
        let excerpt = ocrUrl ? await fetchExcerpt(ocrUrl, lang) : null;
        if (excerpt === null && !ocrUrl) {
          const encoded = encodeURIComponent(row.archiveId);
          ocrUrl = await findOcrUrl(row.archiveId);
          excerpt = ocrUrl
            ? await fetchExcerpt(ocrUrl, lang)
            : await fetchExcerpt(`https://archive.org/download/${encoded}/${encoded}_djvu.txt`, lang);
        }
        await store(row.archiveId, {
          identifier: row.archiveId,
          excerpt,
          ...(ocrUrl && !stored?.ocrUrl ? { ocrUrl } : {})
        });
        if (excerpt) counts.stored++;
        else counts.empty++;
      } catch {
        counts.error++;
      }
      if ((counts.stored + counts.empty) % 50 === 0 && counts.stored + counts.empty > 0) {
        log(`stored ${counts.stored}, no text ${counts.empty}`);
      }
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  await setCursor('excerpt', rows[rows.length - 1].id);
  log(
    `done: ${counts.stored} excerpts, ${counts.empty} without text, ` +
      `${counts.skipped} already done, ${counts.error} errors; cursor ${rows[rows.length - 1].id}`
  );
}

main().catch((error) => {
  console.error('excerpt sweep failed:', error);
  process.exit(1);
});
