/**
 * report-authors — shows how many books each curated author actually owns.
 *
 *   BASE_URL=https://hudalibrary.com ADMIN_PASSWORD=… pnpm exec tsx scripts/report-authors.ts
 *
 * Curated entries name exact catalogue strings, so a rename on archive.org
 * silently drops a book from its author page. Run this after a sweep to see the
 * counts, and add the new spelling to the entry when a count falls.
 */
import { CURATED_AUTHORS } from '../src/data/curated-authors';

const BASE_URL = (process.env.BASE_URL || 'https://hudalibrary.com').replace(/\/$/, '');
const PASSWORD = process.env.ADMIN_PASSWORD || '';
const USER_AGENT = 'HudaLibrary-Authors/1.0 (+https://hudalibrary.com)';

type Row = { id: number; archiveId: string; lang: string; author: string | null };

async function get(url: string, init: RequestInit, attempts = 4): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, init);
    if (response.ok || attempt >= attempts) return response;
    await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
  }
}

async function main() {
  if (!PASSWORD) throw new Error('ADMIN_PASSWORD is required');
  const login = await get(`${BASE_URL}/api/admin/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
    body: JSON.stringify({ password: PASSWORD })
  });
  if (!login.ok) throw new Error(`login failed: HTTP ${login.status}`);
  const session = (login.headers.get('set-cookie') || '').split(',').find((part) => part.includes('admin_session'));
  if (!session) throw new Error('login succeeded without a session cookie');
  const cookie = session.split(';')[0];

  const rows: Row[] = [];
  let after = 0;
  for (;;) {
    const response = await get(`${BASE_URL}/api/admin/books?after=${after}&limit=500`, {
      headers: { cookie, 'User-Agent': USER_AGENT }
    });
    if (!response.ok) throw new Error(`catalogue read failed: HTTP ${response.status}`);
    const page = (await response.json()) as Row[];
    if (!page.length) break;
    rows.push(...page);
    after = page[page.length - 1].id;
  }

  const counts = new Map<string, number>();
  for (const row of rows) {
    const author = (row.author || '').trim();
    if (author) counts.set(author, (counts.get(author) || 0) + 1);
  }

  let total = 0;
  for (const entry of CURATED_AUTHORS) {
    const books = entry.authors.reduce((sum, name) => sum + (counts.get(name) || 0), 0);
    total += books;
    const missing = entry.authors.filter((name) => !counts.has(name));
    console.log(`${String(books).padStart(4)} ${entry.name}`);
    if (missing.length) console.log(`      unmatched strings: ${missing.length}`);
  }
  console.log(`\n${CURATED_AUTHORS.length} authors, ${total} books linked out of ${rows.length}`);
}

main().catch((error) => {
  console.error('author report failed:', error);
  process.exit(1);
});
