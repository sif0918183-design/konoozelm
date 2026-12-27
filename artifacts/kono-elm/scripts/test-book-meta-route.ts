/**
 * The route the browser and the crawler read: `GET /book-meta/<id>`, plus the
 * admin read path behind the token. A plain object stands in for R2, so the
 * response the Worker sends is produced by the same code the Worker runs -
 * not by a copy of it - and the test records writes to prove the read path
 * never changes the stored object.
 *
 * Run with: node node_modules/tsx/dist/cli.mjs scripts/test-book-meta-route.ts
 */
import { authorised, bookMetaResponse, enrichReadResponse, MetaBucket } from '../src/lib/book-meta-route';

let failures = 0;
function check(name: string, ok: boolean): void {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failures += 1;
}

const STORED = {
  identifier: 'AAlexandrina-012624',
  title: 'عنوان الكتاب',
  author: 'المؤلف',
  subjects: ['الفقه', 'الأصول'],
  pageCount: 300,
  volume: '1',
  publisher: 'دار النشر',
  publishedDate: '1998',
  ocrUrl: 'https://archive.org/download/x/x_djvu.txt',
  files: ['a.pdf', 'b.pdf'],
  description: 'وصف الكتاب',
  language: 'ar',
  syncedAt: '2026-01-01',
  excerptVersion: 2,
  excerpt: 'نص المقتطف المخزَّن في R2',
};

const OBJECTS = new Map<string, Record<string, unknown>>([
  [`book-meta/${STORED.identifier}.json`, STORED],
  ['book-meta/hadith-isnad.json', { ...STORED, identifier: 'hadith-isnad', title: 'صحيح الحديث' }],
]);

let writes = 0;
const bucket: MetaBucket & { put?: () => void } = {
  get: async (key: string) => {
    const meta = OBJECTS.get(key);
    if (!meta) return null;
    return { json: async () => meta, body: JSON.stringify(meta) };
  },
  put: () => {
    writes += 1;
  },
};

async function main(): Promise<void> {
  console.log('a withheld book answers without its passage');
  const withheld = await bookMetaResponse(STORED.identifier, bucket);
  const withheldBody = (await withheld.json()) as Record<string, unknown>;
  check('status 200', withheld.status === 200);
  check('no excerpt key', !('excerpt' in withheldBody));
  check('the version stamp stays', withheldBody.excerptVersion === 2);
  check('every other field survives',
    ['identifier', 'title', 'author', 'subjects', 'pageCount', 'volume', 'publisher',
      'publishedDate', 'ocrUrl', 'files', 'description', 'language', 'syncedAt']
      .every((key) => key in withheldBody) &&
    JSON.stringify(withheldBody.files) === JSON.stringify(STORED.files) &&
    withheldBody.title === STORED.title);
  check('a short ttl bounds the edge copy', withheld.headers.get('cache-control') === 'public, max-age=600');

  console.log('an ordinary book answers as stored');
  const normal = await bookMetaResponse('hadith-isnad', bucket);
  const normalBody = (await normal.json()) as Record<string, unknown>;
  check('status 200', normal.status === 200);
  check('the passage is served', normalBody.excerpt === STORED.excerpt);
  check('the long ttl is kept', normal.headers.get('cache-control') === 'public, max-age=86400');

  console.log('an unknown id is a 404');
  const missing = await bookMetaResponse('not-in-the-store', bucket);
  check('status 404', missing.status === 404);

  console.log('the admin read path still serves the passage');
  const items = await enrichReadResponse([STORED.identifier], bucket);
  check('one item back', items.length === 1);
  check('the passage is intact', (items[0].meta as Record<string, unknown> | null)?.excerpt === STORED.excerpt);

  console.log('the token gate');
  const secret = 'admin-secret';
  check('no token is refused', authorised(new Headers(), secret) === false);
  check('a wrong token is refused', authorised(new Headers({ 'x-admin-token': 'nope' }), secret) === false);
  check('the right token passes', authorised(new Headers({ 'x-admin-token': secret }), secret) === true);
  check('no configured secret refuses everyone', authorised(new Headers({ 'x-admin-token': secret }), undefined) === false);

  console.log('reading changes nothing');
  check('no write reached the store', writes === 0);
  check('the stored object keeps its passage', OBJECTS.get(`book-meta/${STORED.identifier}.json`)?.excerpt === STORED.excerpt);

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nall book-meta route checks passed');
}

main();
