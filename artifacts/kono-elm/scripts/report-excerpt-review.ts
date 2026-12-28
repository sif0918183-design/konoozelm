/**
 * The review queue for stored passages.
 *
 * Letter-level statistics cannot tell a wrong word from a rare one: the Phase 0
 * audit measured bigram coverage and lexicon coverage over forty hand-graded
 * passages and both overlap between the readable and the garbled ones. So the
 * decision stays with a reader, and this script puts the passages in front of
 * one: it samples stored excerpts and prints them with the id to withhold.
 *
 * Read only. It never writes to R2, to Supabase or to the site.
 *
 *   pnpm exec tsx scripts/report-excerpt-review.ts --sample 40 > review.md
 *   pnpm exec tsx scripts/report-excerpt-review.ts --ids-file ids.txt
 *
 * To withhold a passage, add its id to SUPPRESSED_EXCERPTS in
 * src/lib/book-excerpt.ts (or the equivalent list on the branch that carries it)
 * and deploy. The stored object keeps the passage, so the decision is reversible.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { displayExcerpt } from '../src/lib/excerpt-display';

const BASE = process.env.BASE_URL || 'https://hudalibrary.com';
const UA = { 'user-agent': 'huda-excerpt-review/1.0 (read-only)' };

function arg(name: string, fallback = ''): string {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 && process.argv[at + 1] ? process.argv[at + 1] : fallback;
}

async function get(url: string): Promise<string> {
  const response = await fetch(url, { headers: UA });
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response.text();
}

/** The archive.org id of a book page, read from its download link. */
function archiveId(html: string): string | null {
  const match = html.match(/archive\.org\/download\/([^/"&?]+)/);
  return match ? match[1] : null;
}

async function sampleIds(count: number): Promise<string[]> {
  const sitemap = await get(`${BASE}/sitemap.xml`);
  const books = Array.from(sitemap.matchAll(/<loc>([^<]*\/book\/[^<]+)<\/loc>/g))
    .map((match) => match[1])
    .filter((url) => !url.includes('/en/'));
  for (let i = books.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [books[i], books[j]] = [books[j], books[i]];
  }
  const ids: string[] = [];
  for (const url of books.slice(0, count * 3)) {
    if (ids.length >= count) break;
    try {
      const id = archiveId(await get(url));
      if (id) ids.push(id);
    } catch (error) {
      console.warn(`skip ${url}: ${(error as Error).message}`);
    }
  }
  return ids;
}

async function main() {
  const idsFile = arg('ids-file');
  const count = Number(arg('sample', '40'));
  const out = arg('out');
  const ids = idsFile
    ? readFileSync(idsFile, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean)
    : await sampleIds(count);

  const rows: string[] = ['| # | المعرّف | الطول | يُعرض؟ | أول المقتطف |', '|---|---|---|---|---|'];
  let shown = 0;
  let hidden = 0;
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    try {
      const body = await get(`${BASE}/book-meta/${encodeURIComponent(id)}`);
      const meta = JSON.parse(body) as { excerpt?: string | null };
      const view = displayExcerpt(meta.excerpt);
      if (view) shown += 1;
      else hidden += 1;
      const text = (view || meta.excerpt || '').replace(/\|/g, '/').slice(0, 120);
      rows.push(`| ${i + 1} | ${id} | ${view ? view.length : 0} | ${view ? 'نعم' : 'لا'} | ${text} |`);
    } catch (error) {
      rows.push(`| ${i + 1} | ${id} | — | — | ${(error as Error).message} |`);
    }
  }

  const report = [
    `# مراجعة المقتطفات — ${new Date().toISOString().slice(0, 10)}`,
    '',
    `العيّنة: ${ids.length} · يُعرض: ${shown} · محجوب: ${hidden}`,
    '',
    'اقرأ كل مقتطف وأضف معرّف ما لا يصلح للعرض إلى قائمة الحجب.',
    '',
    ...rows
  ].join('\n');
  if (out) writeFileSync(out, report);
  else console.log(report);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
