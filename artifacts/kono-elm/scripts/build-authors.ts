/**
 * build-authors — turns the catalogue's author column into author pages.
 *
 *   BASE_URL=https://hudalibrary.com ADMIN_PASSWORD=… pnpm exec tsx scripts/build-authors.ts [--dry-run]
 *
 * The column is mostly uploader accounts, so a name earns a page only when it
 * looks like a person and appears on at least MIN_BOOKS books. The page itself
 * lists books by exact author string, which is why the record name is the
 * catalogue's own spelling rather than a cleaned one.
 */
import { looksLikePersonName, normalizeAuthorName } from '../src/lib/author-names';
import { slugify, generateEnglishSlug } from '../src/lib/utils';

const BASE_URL = (process.env.BASE_URL || 'https://hudalibrary.com').replace(/\/$/, '');
const PASSWORD = process.env.ADMIN_PASSWORD || '';
const MIN_BOOKS = Number(process.env.MIN_BOOKS || 3);
const DRY_RUN = process.argv.includes('--dry-run');

type Row = { id: number; archiveId: string; lang: string; author: string | null; title: string };

async function login(): Promise<string> {
  const response = await fetch(`${BASE_URL}/api/admin/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: PASSWORD })
  });
  if (!response.ok) throw new Error(`login failed: HTTP ${response.status}`);
  const session = (response.headers.get('set-cookie') || '').split(',').find((part) => part.includes('admin_session'));
  if (!session) throw new Error('login succeeded without a session cookie');
  return session.split(';')[0];
}

async function fetchCatalogue(cookie: string): Promise<Row[]> {
  const rows: Row[] = [];
  let after = 0;
  for (;;) {
    const response = await fetch(`${BASE_URL}/api/admin/books?after=${after}&limit=500`, {
      headers: { cookie }
    });
    if (!response.ok) throw new Error(`catalogue read failed: HTTP ${response.status}`);
    const page = (await response.json()) as Row[];
    if (!page.length) break;
    rows.push(...page);
    after = page[page.length - 1].id;
  }
  return rows;
}

async function main() {
  if (!PASSWORD) throw new Error('ADMIN_PASSWORD is required');
  const cookie = await login();
  const rows = await fetchCatalogue(cookie);
  console.log(`catalogue: ${rows.length} books`);

  const groups = new Map<string, { spelling: Map<string, number>; books: number; lang: string }>();
  for (const row of rows) {
    const author = (row.author || '').trim();
    if (!author || !looksLikePersonName(author)) continue;
    const key = normalizeAuthorName(author);
    const group = groups.get(key) || { spelling: new Map(), books: 0, lang: row.lang === 'en' ? 'en' : 'ar' };
    group.spelling.set(author, (group.spelling.get(author) || 0) + 1);
    group.books++;
    groups.set(key, group);
  }

  const candidates = Array.from(groups.values())
    .filter((group) => group.books >= MIN_BOOKS)
    .map((group) => {
      const [name] = Array.from(group.spelling.entries()).sort((a, b) => b[1] - a[1])[0];
      const slug = group.lang === 'en' ? generateEnglishSlug(name) : slugify(name);
      return { name, slug, lang: group.lang, books: group.books };
    })
    .filter((author) => author.slug)
    .sort((a, b) => b.books - a.books);

  console.log(`authors with ${MIN_BOOKS}+ books: ${candidates.length}`);
  for (const author of candidates.slice(0, 15)) {
    console.log(`  ${String(author.books).padStart(4)} ${author.lang} ${author.name.slice(0, 50)} -> ${author.slug}`);
  }

  if (DRY_RUN) return;

  let created = 0;
  for (const author of candidates) {
    const bio =
      author.lang === 'ar'
        ? `${author.name}: ${author.books} كتابًا متاحًا للقراءة والتحميل في مكتبة الهدى.`
        : `${author.name}: ${author.books} books available to read and download at Huda Library.`;
    const response = await fetch(`${BASE_URL}/api/admin/authors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ slug: author.slug, name: author.name, bio, lang: author.lang })
    });
    if (!response.ok) {
      console.error(`  failed ${author.slug}: HTTP ${response.status}`);
      continue;
    }
    created++;
  }
  console.log(`saved ${created} author records`);
}

main().catch((error) => {
  console.error('author build failed:', error);
  process.exit(1);
});
