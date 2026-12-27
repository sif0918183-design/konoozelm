/**
 * backfill-enrichment — gives every book the two things its page cannot derive
 * on its own: the opening passage of the scan, and the publication facts that
 * archive.org holds in its metadata (publisher, date, volume).
 *
 *   BASE_URL=https://hudalibrary.com ADMIN_PASSWORD=… pnpm exec tsx scripts/backfill-enrichment.ts
 *
 * Both come from small responses - a 16 KB range request for the text and the
 * /metadata/<id>/metadata endpoint for the facts - so a full pass over the
 * catalogue costs a couple of gigabytes of bandwidth, not tens.
 */
import { extractExcerpt, needsRepair, excerptIsSettled, EXCERPT_BYTES, EXCERPT_VERSION } from '../src/lib/book-excerpt';
import { extractBookDetails, BookDetails } from '../src/lib/book-details';

const BASE_URL = (process.env.BASE_URL || 'https://hudalibrary.com').replace(/\/$/, '');
const PASSWORD = process.env.ADMIN_PASSWORD || '';
const BATCH = Math.max(1, Number(process.env.ENRICH_BATCH || process.env.EXCERPT_BATCH || 300));
const CONCURRENCY = Number(process.env.ENRICH_CONCURRENCY || 4);
const USER_AGENT = 'HudaLibrary-Enrichment/1.0 (+https://hudalibrary.com)';
// Bump when the extraction rules change, so stored objects are revisited.
const DETAILS_VERSION = 3;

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
  const response = await fetch(`${BASE_URL}/__meta/cursor?name=excerpt`, {
    headers: { 'User-Agent': USER_AGENT }
  });
  if (!response.ok) return 0;
  const body = (await response.json().catch(() => ({}))) as { after?: number };
  return Number(body.after) || 0;
}

async function setCursor(after: number): Promise<void> {
  await fetch(`${BASE_URL}/__meta/cursor?name=excerpt`, {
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

const BULK = 60;

/**
 * One request per book exhausted the Worker's daily request allowance in a
 * single afternoon, which took the site down. Everything now travels in
 * batches through /__meta/enrich.
 */
async function readStoredBulk(archiveIds: string[]): Promise<Map<string, Record<string, any>>> {
  const stored = new Map<string, Record<string, any>>();
  for (let at = 0; at < archiveIds.length; at += BULK) {
    const chunk = archiveIds.slice(at, at + BULK);
    const response = await fetch(`${BASE_URL}/__meta/enrich`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': PASSWORD, 'User-Agent': USER_AGENT },
      body: JSON.stringify({ action: 'read', ids: chunk })
    });
    if (!response.ok) throw new Error(`bulk read failed: HTTP ${response.status}`);
    const body = (await response.json()) as { items: { id: string; meta: Record<string, any> | null }[] };
    for (const item of body.items || []) {
      if (item.meta) stored.set(item.id, item.meta);
    }
  }
  return stored;
}

async function storeBulk(items: { id: string; meta: Record<string, unknown> }[]): Promise<void> {
  for (let at = 0; at < items.length; at += BULK) {
    const chunk = items.slice(at, at + BULK);
    const response = await fetch(`${BASE_URL}/__meta/enrich`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': PASSWORD, 'User-Agent': USER_AGENT },
      body: JSON.stringify({ action: 'write', items: chunk })
    });
    if (!response.ok) throw new Error(`bulk write failed: HTTP ${response.status}`);
  }
}


/** The metadata-only endpoint answers in kilobytes; the full document does not. */
const NO_DETAILS: BookDetails = { publisher: null, publishedDate: null, volume: null };

async function fetchDetails(identifier: string): Promise<BookDetails> {
  try {
    const response = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}/metadata`, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) return NO_DETAILS;
    const body: any = await response.json();
    return extractBookDetails(body?.result?.metadata || body?.metadata || body?.result || body);
  } catch {
    return NO_DETAILS;
  }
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

/**
 * `null` means the item has no usable text; `undefined` means the request
 * itself failed. Overwriting a good passage with a transient failure is data
 * loss, so the caller stores nothing when this returns undefined.
 */
async function fetchExcerptOnce(url: string, lang: 'ar' | 'en', identifier: string): Promise<string | null | undefined> {
  try {
    const response = await fetch(url, {
      headers: { Range: `bytes=0-${EXCERPT_BYTES - 1}`, 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(30000)
    });
    if (response.status === 404 || response.status === 403) return null;
    if (!response.ok) return undefined;
    // The identifier travels with the text so a book on the withheld list never
    // gets a passage stored again - by REPAIR, by a refill or by a version bump.
    return extractExcerpt(await readHead(response), lang, undefined, identifier) || null;
  } catch {
    return undefined;
  }
}

/** archive.org throttles bursts; one retry turns most of them into answers. */
async function fetchExcerpt(url: string, lang: 'ar' | 'en', identifier: string): Promise<string | null | undefined> {
  const first = await fetchExcerptOnce(url, lang, identifier);
  if (first !== undefined) return first;
  await new Promise((resolve) => setTimeout(resolve, 700));
  return fetchExcerptOnce(url, lang, identifier);
}

async function main() {
  await login();
  const start = await getCursor();
  const rows = await fetchBatch(start);
  log(`cursor ${start}, ${rows.length} books`);

  if (rows.length === 0) {
    await setCursor(0);
    log('catalogue complete; cursor reset to 0');
    return;
  }

  const counts = { passages: 0, details: 0, empty: 0, skipped: 0, error: 0 };
  const stored = await readStoredBulk(rows.map((row) => row.archiveId));
  const pending: { id: string; meta: Record<string, unknown> }[] = [];
  let index = 0;

  const worker = async () => {
    while (index < rows.length) {
      const row = rows[index++];
      try {
        const current = stored.get(row.archiveId) || null;
        const lang: 'ar' | 'en' = row.lang === 'en' ? 'en' : 'ar';
        const hasDetails = current?.detailsVersion === DETAILS_VERSION;

        // Passages carry the rules version that produced them, so a stricter
        // extraction re-examines what is already stored instead of leaving it.
        // REPAIR=1 re-examines only the passages the rules would now reject,
        // so a stricter gate does not cost a full sweep of the catalogue.
        const repair = process.env.REPAIR === '1';
        const suspect =
          repair && typeof current?.excerpt === 'string' && needsRepair(current.excerpt, lang);
        const refill = process.env.REFILL_MISSING === '1';
        const missing = refill && current?.excerptVersion === EXCERPT_VERSION && !current?.excerpt;
        // A withheld book is settled for good: its stored passage is left exactly
        // as it is - not rebuilt, and not overwritten with null either, so the
        // decision stays reversible.
        const excerptSettled = excerptIsSettled({
          identifier: row.archiveId,
          storedVersion: current?.excerptVersion as number | undefined,
          suspect,
          missing,
        });
        if (excerptSettled && hasDetails) {
          counts.skipped++;
          continue;
        }

        const payload: Record<string, unknown> = { identifier: row.archiveId };

        if (!hasDetails) {
          const details = await fetchDetails(row.archiveId);
          Object.assign(payload, details);
          payload.detailsVersion = DETAILS_VERSION;
          if (details.publisher || details.publishedDate || details.volume) counts.details++;
        }

        if (!excerptSettled) {
          let ocrUrl = (current?.ocrUrl as string | undefined) || undefined;
          let excerpt = ocrUrl ? await fetchExcerpt(ocrUrl, lang, row.archiveId) : null;
          if (excerpt === null && !ocrUrl) {
            const encoded = encodeURIComponent(row.archiveId);
            ocrUrl = await findOcrUrl(row.archiveId);
            excerpt = ocrUrl
              ? await fetchExcerpt(ocrUrl, lang, row.archiveId)
              : await fetchExcerpt(`https://archive.org/download/${encoded}/${encoded}_djvu.txt`, lang, row.archiveId);
          }
          if (excerpt === undefined) {
            // The request failed; leave whatever is stored in place to retry.
            counts.error++;
          } else {
            payload.excerpt = excerpt;
            payload.excerptVersion = EXCERPT_VERSION;
            if (ocrUrl && !current?.ocrUrl) payload.ocrUrl = ocrUrl;
            if (excerpt) counts.passages++;
            else counts.empty++;
          }
        }

        pending.push({ id: row.archiveId, meta: payload });
      } catch {
        counts.error++;
      }
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  await storeBulk(pending);

  await setCursor(rows[rows.length - 1].id);
  log(
    `done: ${counts.passages} passages, ${counts.details} with publication facts, ` +
      `${counts.empty} without text, ${counts.skipped} already done, ${counts.error} errors; ` +
      `cursor ${rows[rows.length - 1].id}`
  );
}

main().catch((error) => {
  console.error('enrichment sweep failed:', error);
  process.exit(1);
});
