/**
 * harvest-pool — build the candidate queue the daily sweep draws from.
 *
 * The daily sweep adds three books per section. Searching archive.org every
 * morning gives it only what one page of results happens to hold, and measured
 * with the gates applied that was six books for "Adhkar & Supplications" and
 * none at all for "كتب الحاسوب والبرمجة". This script runs the same gates over
 * several queries per section, a few pages deep, and writes the survivors to
 * automation/queue.json. The sweep drains that file first and only searches
 * live when a section's queue is empty.
 *
 * Usage:
 *   ADMIN_PASSWORD=... pnpm --filter kono-elm auto:harvest
 *   ADMIN_PASSWORD=... pnpm --filter kono-elm auto:harvest -- --lang=ar --category=الرقائق-والمواعظ
 *   ADMIN_PASSWORD=... pnpm --filter kono-elm auto:harvest -- --dry-run --max-per-section=20
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { searchBooks } from '../src/lib/archive-api';
import {
  evaluateLanguage,
  isCompleteCopy,
  isIslamicTopic,
  type LibraryLang
} from '../src/lib/book-gates';
import { categorySearchTerms, sectionRequirementMatches } from '../src/lib/category-queries';

const WORK_DIR = path.resolve(process.cwd(), 'automation');
const QUEUE_FILE = process.env.QUEUE_FILE || path.join(WORK_DIR, 'queue.json');
const ROWS_PER_PAGE = 100;

interface QueueItem {
  id: string;
  title: string;
  language?: string;
  imagecount?: number;
}

interface QueueSection {
  lang: LibraryLang;
  categorySlug: string;
  categoryTitle: string;
  harvestedAt: string;
  queries: string[];
  totalResults: number;
  items: QueueItem[];
}

interface QueueFile {
  version: 1;
  harvestedAt: string;
  sections: Record<string, QueueSection>;
}

function argValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : undefined;
}

const config = {
  baseUrl: (process.env.BASE_URL || 'https://hudalibrary.com').replace(/\/+$/, ''),
  password: process.env.ADMIN_PASSWORD || '',
  langs: (argValue('lang') || 'ar,en').split(',').map((lang) => lang.trim()) as LibraryLang[],
  categories: (argValue('category') || '')
    .split(',')
    .map((slug) => slug.trim())
    .filter(Boolean),
  pages: Number(argValue('pages') || 3),
  maxPerSection: Number(argValue('max-per-section') || 120),
  dryRun: process.argv.includes('--dry-run')
};

let cookie = '';

async function login(): Promise<void> {
  const response = await fetch(`${config.baseUrl}/api/admin/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: config.password })
  });
  if (!response.ok) throw new Error(`login failed (${response.status})`);
  const raw = response.headers.getSetCookie?.() || [];
  cookie = raw.map((entry) => entry.split(';')[0]).join('; ');
  if (!cookie) throw new Error('login returned no session cookie');
}

async function request<T>(pathname: string, body?: unknown): Promise<T> {
  const response = await fetch(`${config.baseUrl}${pathname}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`${pathname} -> ${response.status}`);
  return (await response.json()) as T;
}

async function fetchCategories(lang: LibraryLang) {
  const rows = await request<Array<{ slug: string; title: string; display_order?: number }>>(
    `/api/admin/categories?lang=${lang}`
  );
  return [...rows].sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
}

/**
 * One call for the whole list: which of these ids are already stored? A
 * deployment that predates /api/admin/books/exists answers 404, and the queue is
 * then built without the filter — the daily sweep re-checks every id anyway.
 */
let existsEndpointMissing = false;

async function existingIds(ids: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  if (existsEndpointMissing) return found;

  for (let offset = 0; offset < ids.length; offset += 500) {
    const slice = ids.slice(offset, offset + 500);
    try {
      const data = await request<{ found: Array<{ archive_id: string }> }>('/api/admin/books/exists', {
        ids: slice
      });
      for (const row of data.found || []) found.add(row.archive_id);
    } catch (error: any) {
      existsEndpointMissing = true;
      console.log('  ! /api/admin/books/exists unavailable; queue keeps stored ids (the sweep filters them)');
      break;
    }
  }
  return found;
}

function accepts(book: any, lang: LibraryLang, categorySlug: string): boolean {
  const candidate = {
    title: book.title,
    description: book.description,
    language: book.language,
    imagecount: book.imagecount
  };
  if (!evaluateLanguage(candidate, lang).ok) return false;
  if (!isCompleteCopy(candidate).complete) return false;
  if (!isIslamicTopic({ title: book.title, description: book.description, subjects: book.subjects }).relevant) {
    return false;
  }
  return sectionRequirementMatches(categorySlug, {
    title: book.title,
    author: book.author,
    subjects: book.subjects
  });
}

async function harvestSection(
  lang: LibraryLang,
  category: { slug: string; title: string }
): Promise<QueueSection> {
  const queries = categorySearchTerms(category.slug, category.title);
  const items = new Map<string, QueueItem>();
  let totalResults = 0;

  for (const query of queries) {
    for (let page = 1; page <= config.pages; page++) {
      if (items.size >= config.maxPerSection) break;
      let result;
      try {
        result = await searchBooks(query, page, ROWS_PER_PAGE, { language: lang });
      } catch {
        break;
      }
      if (page === 1) totalResults += result.totalResults || 0;
      for (const book of result.books) {
        if (items.size >= config.maxPerSection) break;
        if (!accepts(book, lang, category.slug)) continue;
        if (items.has(book.identifier)) continue;
        items.set(book.identifier, {
          id: book.identifier,
          title: book.title,
          language: book.language,
          imagecount: book.imagecount
        });
      }
      if (!result.hasMore) break;
    }
  }

  const ids = Array.from(items.keys());
  const stored = ids.length ? await existingIds(ids) : new Set<string>();
  const fresh = ids.filter((id) => !stored.has(id)).map((id) => items.get(id)!);

  console.log(
    `  ${lang}:${category.slug.padEnd(30)} ${queries.length} query/queries, ` +
      `${totalResults} on archive.org, ${ids.length} vetted, ${fresh.length} new`
  );

  return {
    lang,
    categorySlug: category.slug,
    categoryTitle: category.title,
    harvestedAt: new Date().toISOString(),
    queries,
    totalResults,
    items: fresh
  };
}

async function main(): Promise<void> {
  if (!config.password) throw new Error('ADMIN_PASSWORD is required');
  await login();
  console.log(`Harvesting from ${config.baseUrl} (pages=${config.pages}, cap=${config.maxPerSection})`);

  const queue: QueueFile = { version: 1, harvestedAt: new Date().toISOString(), sections: {} };

  for (const lang of config.langs) {
    const categories = (await fetchCategories(lang)).filter(
      (category) => config.categories.length === 0 || config.categories.includes(category.slug)
    );
    console.log(`\n${lang}: ${categories.length} section(s)`);
    for (const category of categories) {
      try {
        queue.sections[`${lang}:${category.slug}`] = await harvestSection(lang, category);
      } catch (error: any) {
        console.log(`  ${lang}:${category.slug} FAILED ${error?.message}`);
      }
    }
  }

  const total = Object.values(queue.sections).reduce((sum, section) => sum + section.items.length, 0);
  const thin = Object.entries(queue.sections).filter(([, section]) => section.items.length < 30);
  console.log(`\nQueued ${total} book(s) across ${Object.keys(queue.sections).length} section(s)`);
  if (thin.length) {
    console.log(`Thin sections (<30): ${thin.map(([key, section]) => `${key}=${section.items.length}`).join(', ')}`);
  }

  if (config.dryRun) {
    console.log('Dry run: queue not written.');
    return;
  }

  await fs.mkdir(WORK_DIR, { recursive: true });
  await fs.writeFile(QUEUE_FILE, `${JSON.stringify(queue, null, 2)}\n`);
  console.log(`Queue written to ${QUEUE_FILE}`);
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
