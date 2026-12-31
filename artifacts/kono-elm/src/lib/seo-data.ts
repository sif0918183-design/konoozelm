import * as React from 'react';
import { supabase, supabaseAdmin } from './supabase';
import { getDeterministicSuffix, getShortSlug } from './slug-utils';

// Next exposes React's request-scoped `cache`; plain Node (scripts, tests) does
// not. Without it a book page reads the same row twice per render, once for
// generateMetadata and once for the page, and both land in Supabase egress.
const cache: <T>(fn: T) => T =
  typeof (React as any).cache === 'function' ? (React as any).cache : (fn) => fn;

/**
 * Every column a book card renders, and nothing else.
 *
 * `description` is the heavy column - a few kilobytes of Arabic per row, twice
 * that in UTF-8 - and only the book page needs it. A section grid asks for
 * sixty rows, the related-books block for ninety-eight and an author page for
 * two hundred: selecting `*` there sent megabytes into a Worker that renders a
 * single page, which is what pushed the free plan past its egress allowance.
 */
const CARD_COLUMNS =
  'archive_id, title, author, slug, new_slug, category, category_slug, seo_title, lang, created_at, parts_count';

export interface SeoBook {
  slug: string;
  created_at?: string;
  new_slug?: string;
  title: string;
  author: string;
  /** Present on the book page query only; the card queries leave it out. */
  description?: string;
  category?: string;
  category_slug?: string;
  archiveId: string;
  seoTitle?: string;
  parts_count?: number;
  lang?: string;
  is_english_verified?: boolean;
  suffix?: string;
}

export interface Category {
  slug: string;
  title: string;
  description: string;
  display_order?: number;
  lang?: string;
  section_type?: 'islamic' | 'general';
}

export interface Author {
  slug: string;
  name: string;
  bio: string;
  lang?: string;
}

/**
 * Use supabaseAdmin (Service Role) for all WRITE operations.
 * Use regular supabase (Anon Key) for READ operations.
 */

/**
 * Cursor page over the catalogue for background jobs. Returns identifiers only:
 * the metadata sweep walks the whole table and has no use for the text.
 */
export async function getSeoBooksAfter(
  after: number,
  limit: number
): Promise<
  { id: number; archiveId: string; lang: string; slug: string; newSlug: string | null; author: string | null; title: string }[]
> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('seo_books')
    .select('id, archive_id, lang, slug, new_slug, author, title')
    .gt('id', after)
    .order('id', { ascending: true })
    .limit(Math.min(Math.max(limit, 1), 500));

  if (error || !data) return [];
  return data.map((row: any) => ({
    id: row.id,
    archiveId: row.archive_id,
    lang: row.lang,
    slug: row.slug,
    newSlug: row.new_slug,
    author: row.author || null,
    title: row.title || ''
  }));
}

export interface SitemapBook {
  archiveId: string;
  title: string;
  slug: string;
  new_slug: string | null;
  created_at?: string;
}

/**
 * The sitemap prints four fields per book. Selecting them alone instead of `*`
 * keeps the whole catalogue under a few hundred kilobytes of egress per build;
 * the description column alone was most of the weight.
 */
export async function getSitemapBooks(lang: string = 'ar'): Promise<SitemapBook[]> {
  if (!supabase) return [];

  const pageSize = 1000;
  const books: SitemapBook[] = [];

  for (let page = 0; ; page++) {
    const { data, error } = await supabase
      .from('seo_books')
      .select('archive_id, title, slug, new_slug, created_at')
      .eq('lang', lang)
      .order('created_at', { ascending: false })
      .range(page * pageSize, page * pageSize + pageSize - 1);

    if (error) {
      console.error('[getSitemapBooks] Supabase error:', error);
      throw error;
    }
    if (!data || data.length === 0) break;

    for (const row of data as any[]) {
      books.push({
        archiveId: row.archive_id,
        title: row.title || '',
        slug: row.slug || '',
        new_slug: row.new_slug || null,
        created_at: row.created_at
      });
    }
    if (data.length < pageSize) break;
  }

  return books;
}

export async function getSeoBooks(lang: string = 'ar', maxRows?: number): Promise<SeoBook[]> {
  if (!supabase) return [];

  const pageSize = maxRows && maxRows < 1000 ? maxRows : 1000;
  let allBooks: any[] = [];
  let page = 0;
  let hasMore = true;

  while (hasMore) {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    const { data, error } = await supabase
      .from('seo_books')
      .select('*')
      .eq('lang', lang)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      console.error('Supabase error (getSeoBooks):', error);
      throw error;
    }

    if (data && data.length > 0) {
      allBooks = allBooks.concat(data);
      if (data.length < pageSize || (maxRows && allBooks.length >= maxRows)) {
        hasMore = false;
      } else {
        page++;
      }
    } else {
      hasMore = false;
    }
  }

  if (maxRows) allBooks = allBooks.slice(0, maxRows);

  return allBooks.map(b => ({
    ...b,
    archiveId: b.archive_id,
    seoTitle: b.seo_title
  }));
}

/**
 * Newest books only. Used by generateStaticParams: prerendering a handful of
 * paths is what turns a dynamic route into an ISR route, so the rest of the
 * library is rendered on demand and then cached instead of on every request.
 */
export async function getRecentBooks(limit: number = 50, lang: string = 'ar'): Promise<SeoBook[]> {
  if (!supabase) return [];

  const { data, error } = await supabase
    .from('seo_books')
    .select(CARD_COLUMNS)
    .eq('lang', lang)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) return [];

  return data.map(b => ({
    ...b,
    archiveId: b.archive_id,
    seoTitle: b.seo_title
  }));
}

async function getFeaturedBooksImpl(limit: number = 12, lang: string = 'ar'): Promise<SeoBook[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('seo_books')
    .select(CARD_COLUMNS)
    .eq('lang', lang)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  return data.map(b => ({
    ...b,
    archiveId: b.archive_id,
    seoTitle: b.seo_title
  }));
}

export const getFeaturedBooks = cache(getFeaturedBooksImpl);

function isMissingColumnError(error: any): boolean {
  return error?.code === 'PGRST204' || /suffix|column/i.test(error?.message || '');
}

function isConflictTargetError(error: any): boolean {
  return error?.code === '42P10' || /no unique|unique or exclusion constraint/i.test(error?.message || '');
}

/**
 * Upserts a book, tolerating both schema states: the legacy global unique on
 * `archive_id` and the per-language unique on `(archive_id, lang)`.
 */
async function upsertBookRecord(payload: any, preferredTarget: string) {
  if (!supabaseAdmin) throw new Error('Service Role Key missing');

  const alternateTarget = preferredTarget === 'archive_id' ? 'archive_id,lang' : 'archive_id';
  const { suffix, ...withoutSuffix } = payload;

  const candidates = [
    { data: payload, onConflict: preferredTarget },
    { data: withoutSuffix, onConflict: preferredTarget },
    { data: payload, onConflict: alternateTarget },
    { data: withoutSuffix, onConflict: alternateTarget }
  ];

  let lastError: any = null;
  for (const candidate of candidates) {
    const { error } = await supabaseAdmin
      .from('seo_books')
      .upsert(candidate.data, { onConflict: candidate.onConflict });

    if (!error) {
      if (candidate.onConflict !== preferredTarget) {
        console.warn(
          `[seo-data] unique key "${preferredTarget}" is not available in this database; ` +
          `used "${candidate.onConflict}" instead. Run scripts/fix_seo_books_unique_lang.sql to allow ` +
          'the same item in both editions.'
        );
      }
      return;
    }
    lastError = error;

    if (!isMissingColumnError(error) && !isConflictTargetError(error)) break;
  }

  throw new Error(lastError?.message || 'Failed to save book');
}

export async function saveSeoBook(book: SeoBook) {
  if (!supabaseAdmin) {
    console.error('❌ Cannot save book: SUPABASE_SERVICE_ROLE_KEY is missing');
    throw new Error('Service Role Key missing');
  }

  const generatedSuffix = getDeterministicSuffix(book.archiveId);
  const generatedSlug = getShortSlug(book.title, book.archiveId, (book.lang as 'ar' | 'en') || 'ar');

  const payload: any = {
    slug: book.slug || generatedSlug,
    new_slug: book.new_slug || generatedSlug,
    title: book.title,
    author: book.author,
    description: book.description,
    category: book.category,
    category_slug: book.category_slug,
    archive_id: book.archiveId,
    seo_title: book.seoTitle,
    parts_count: book.parts_count || 1,
    lang: book.lang || 'ar',
    is_english_verified: book.is_english_verified || false,
    suffix: book.suffix || generatedSuffix
  };

  // Prefer the per-language key (the migrated schema); upsertBookRecord falls
  // back to the legacy archive_id key when the migration has not been applied,
  // so no environment variable is needed either way.
  const uniqueTarget = process.env.SEO_BOOKS_UNIQUE_SCOPE === 'archive_id'
    ? 'archive_id'
    : 'archive_id,lang';

  try {
    await upsertBookRecord(payload, uniqueTarget);
  } catch (err: any) {
    console.error('Supabase Save Error:', err);
    throw err;
  }
}

export async function deleteSeoBook(archiveId: string, lang?: string) {
  if (!supabaseAdmin) {
    console.error('❌ Cannot delete book: SUPABASE_SERVICE_ROLE_KEY is missing');
    throw new Error('Service Role Key missing');
  }

  let query = supabaseAdmin.from('seo_books').delete().eq('archive_id', archiveId);
  if (lang) query = query.eq('lang', lang);

  const { error } = await query;

  if (error) {
    console.error('Supabase Delete Error (Book):', error);
    throw error;
  }
}

async function getTotalBookCountImpl(lang: string = 'ar'): Promise<number> {
  if (!supabase) return 0;
  const { count, error } = await supabase
    .from('seo_books')
    .select('*', { count: 'exact', head: true })
    .eq('lang', lang);

  if (error) {
    console.error('Supabase error (getTotalBookCount):', error);
    return 0;
  }
  return count || 0;
}

export const getTotalBookCount = cache(getTotalBookCountImpl);

const COUNT_CACHE_TTL_MS = 60_000;
const countCache = new Map<string, { at: number; counts: Record<string, number> }>();

/**
 * Books per section. The sweep asks for this before and after every section,
 * so a row-by-row count of the whole catalogue was the biggest single consumer
 * of Supabase egress on the free plan (about 220 KB a call, hundreds of calls a
 * day). Three ways down, tried in order:
 *
 * 1. `category_book_counts()` - one request, about a kilobyte, needs
 *    supabase/category-counts.sql;
 * 2. a 60 second memory cache, so the second call inside a section is free;
 * 3. the old paging loop, kept for databases without the function.
 */
export async function getCategoryBookCounts(lang: string = 'ar'): Promise<Record<string, number>> {
  if (!supabase) return {};

  const cached = countCache.get(lang);
  if (cached && Date.now() - cached.at < COUNT_CACHE_TTL_MS) return cached.counts;

  const remember = (counts: Record<string, number>) => {
    countCache.set(lang, { at: Date.now(), counts });
    return counts;
  };

  try {
    const { data, error } = await supabase.rpc('category_book_counts', { p_lang: lang });
    if (!error && data) {
      const counts: Record<string, number> = {};
      (data as { category_slug: string; book_count: number }[]).forEach((row) => {
        counts[row.category_slug || 'عام'] = Number(row.book_count) || 0;
      });
      return remember(counts);
    }
  } catch {}

  // PostgREST caps a response at 1000 rows, and both editions are past that, so
  // the counts have to be read page by page or the later sections report zero.
  const pageSize = 1000;
  const counts: Record<string, number> = {};

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('seo_books')
      .select('category_slug')
      .eq('lang', lang)
      .order('archive_id', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) {
      console.error('Supabase error (getCategoryBookCounts):', error);
      return cached ? cached.counts : {};
    }

    (data || []).forEach((book) => {
      const slug = book.category_slug || 'عام';
      counts[slug] = (counts[slug] || 0) + 1;
    });

    if (!data || data.length < pageSize) break;
  }

  return remember(counts);
}

async function getCategoriesImpl(lang: string = 'ar'): Promise<Category[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('seo_categories')
    .select('*')
    .eq('lang', lang)
    .order('display_order', { ascending: true })
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Supabase error (getCategories):', error);
    return [];
  }
  return data;
}

export const getCategories = cache(getCategoriesImpl);

export async function saveCategory(category: Category) {
  if (!supabaseAdmin) {
    console.error('❌ Cannot save category: SUPABASE_SERVICE_ROLE_KEY is missing');
    throw new Error('Service Role Key missing - checks Vercel Env Vars');
  }

  const payload = {
    ...category,
    lang: category.lang || 'ar',
    section_type: category.section_type || 'islamic'
  };

  try {
    const { error } = await supabaseAdmin
      .from('seo_categories')
      .upsert(payload, { onConflict: 'slug' });

    if (error) {
      const isMissingColumn = error.code === 'PGRST204' ||
                             error.message?.toLowerCase().includes('section_type') ||
                             error.message?.toLowerCase().includes('column');

      if (isMissingColumn) {
        console.warn('⚠️ [Supabase] Column "section_type" not found. Retrying update without it...');
        const { section_type, ...fallbackPayload } = payload;
        const { error: retryError } = await supabaseAdmin
          .from('seo_categories')
          .upsert(fallbackPayload, { onConflict: 'slug' });

        if (retryError) {
          console.error('[Supabase] Category retry failed:', retryError);
          throw new Error(retryError.message);
        }
        return;
      }
      throw new Error(error.message);
    }
  } catch (err: any) {
    console.error('Supabase Save Error (Category):', err);
    throw err;
  }
}

async function getAuthorsImpl(lang: string = 'ar'): Promise<Author[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('seo_authors')
    .select('*')
    .eq('lang', lang)
    .order('created_at', { ascending: false });

  if (error) return [];
  return data;
}

export const getAuthors = cache(getAuthorsImpl);

async function getAuthorBySlugImpl(slug: string, lang: string = 'ar'): Promise<Author | undefined> {
  if (!supabase) return undefined;
  const { data, error } = await supabase
    .from('seo_authors')
    .select('*')
    .eq('slug', slug)
    .eq('lang', lang)
    .maybeSingle();

  if (error) return undefined;
  return data;
}

export const getAuthorBySlug = cache(getAuthorBySlugImpl);

export async function saveAuthor(author: Author) {
  if (!supabaseAdmin) {
    console.error('❌ Cannot save author: SUPABASE_SERVICE_ROLE_KEY is missing');
    throw new Error('Service Role Key missing - checks Vercel Env Vars');
  }

  const payload = {
    ...author,
    lang: author.lang || 'ar'
  };

  const { error } = await supabaseAdmin
    .from('seo_authors')
    .upsert(payload, { onConflict: 'slug' });

  if (error) {
    console.error('Supabase Save Error (Author):', error);
    throw error;
  }
}

async function getBookByArchiveIdImpl(
  id: string,
  lang?: string,
  columns: string = '*'
): Promise<SeoBook | undefined> {
  if (!supabase) return undefined;
  let query = supabase.from('seo_books').select(columns).eq('archive_id', id);
  if (lang) query = query.eq('lang', lang);

  // The same Archive.org item can now exist once per language, so this must not
  // assume a single row.
  const { data, error } = await query.order('id', { ascending: true }).limit(1);

  if (error || !data || data.length === 0) return undefined;

  const row = data[0] as any;
  return {
    ...row,
    archiveId: row.archive_id,
    seoTitle: row.seo_title
  };
}

export const getBookByArchiveId = cache(getBookByArchiveIdImpl);

/**
 * Finds a book by its deterministic 6-character suffix.
 */
async function getBookBySuffixImpl(suffix: string, lang?: string): Promise<SeoBook | undefined> {
  if (!supabase || !suffix) return undefined;

  // 1. Try to find by dedicated suffix column (O(1) indexed)
  try {
    const { data, error } = await supabase
      .from('seo_books')
      .select('*')
      .eq('suffix', suffix)
      .eq('lang', lang || 'ar')
      .maybeSingle();

    if (data) {
      return {
        ...data,
        archiveId: data.archive_id,
        seoTitle: data.seo_title
      };
    }

    if (error && (error.code === 'PGRST204' || error.message?.toLowerCase().includes('suffix'))) {
       // Silent skip to fallback
    } else if (error) {
       console.error('Suffix lookup error:', error);
    }
  } catch (e) {}

  // 2. Try matching against new_slug column
  try {
    const { data } = await supabase
      .from('seo_books')
      .select('*')
      .ilike('new_slug', `%-${suffix}`)
      .eq('lang', lang || 'ar')
      .maybeSingle();

    if (data) {
       return {
         ...data,
         archiveId: data.archive_id,
         seoTitle: data.seo_title
       };
    }
  } catch (e) {}

  // 3. Fallback: Search by end of old slug
  try {
    const { data: fallbackData } = await supabase
      .from('seo_books')
      .select('*')
      .ilike('slug', `%-${suffix}`)
      .eq('lang', lang || 'ar')
      .maybeSingle();

    if (fallbackData) {
       return {
         ...fallbackData,
         archiveId: fallbackData.archive_id,
         seoTitle: fallbackData.seo_title
       };
    }
  } catch (e) {}

  // 3. Last Ditch: Try to match the suffix with the end of archive_id
  // This is a safety net for books that were added with messy archive IDs
  // that haven't been properly slugified yet.
  try {
    const { data: idData } = await supabase
      .from('seo_books')
      .select('*')
      .ilike('archive_id', `%${suffix}%`)
      .eq('lang', lang || 'ar')
      .limit(5); // Take a few to find the best match

    if (idData && idData.length > 0) {
      // Find the one where getDeterministicSuffix(archive_id) actually matches our suffix
      const match = idData.find(b => getDeterministicSuffix(b.archive_id) === suffix);
      if (match) {
        return {
          ...match,
          archiveId: match.archive_id,
          seoTitle: match.seo_title
        };
      }
    }
  } catch (e) {}

  return undefined;
}

export const getBookBySuffix = cache(getBookBySuffixImpl);

async function getBookBySlugImpl(slug: string, lang?: string): Promise<SeoBook | undefined> {
  if (!supabase) return undefined;

  // 1. Search by new_slug first
  try {
    const { data } = await supabase
      .from('seo_books')
      .select('*')
      .eq('new_slug', slug)
      .eq('lang', lang || 'ar')
      .maybeSingle();

    if (data) {
      return {
        ...data,
        archiveId: data.archive_id,
        seoTitle: data.seo_title
      };
    }
  } catch (e) {}

  // 2. Fallback to old slug
  let query = supabase.from('seo_books').select('*').eq('slug', slug);
  if (lang) query = query.eq('lang', lang);

  const { data, error } = await query.maybeSingle();

  if (error || !data) return undefined;
  return {
    ...data,
    archiveId: data.archive_id,
    seoTitle: data.seo_title
  };
}

export const getBookBySlug = cache(getBookBySlugImpl);

async function getCategoryBySlugImpl(slug: string, lang: string = 'ar'): Promise<Category | undefined> {
  if (!supabase) return undefined;
  const { data, error } = await supabase
    .from('seo_categories')
    .select('*')
    .eq('slug', slug)
    .eq('lang', lang)
    .maybeSingle();

  if (error) {
    console.error('Supabase error (getCategoryBySlug):', error);
    return undefined;
  }
  return data;
}

export const getCategoryBySlug = cache(getCategoryBySlugImpl);

/**
 * Archive identifiers only. The admin panel needs the set of ids that already
 * exist, and pulling every row with its description made the Worker build a
 * multi-megabyte response on each visit (Cloudflare error 1102).
 */
export async function getSeoBookIds(lang: string = 'ar'): Promise<string[]> {
  if (!supabase) return [];

  const pageSize = 1000;
  const ids: string[] = [];

  for (let page = 0; ; page++) {
    const { data, error } = await supabase
      .from('seo_books')
      .select('archive_id')
      .eq('lang', lang)
      .order('created_at', { ascending: false })
      .range(page * pageSize, page * pageSize + pageSize - 1);

    if (error) {
      console.error('Supabase error (getSeoBookIds):', error);
      throw error;
    }

    const rows = data || [];
    for (const row of rows as { archive_id: string | null }[]) {
      if (row.archive_id) ids.push(row.archive_id);
    }
    if (rows.length < pageSize) break;
  }

  return ids;
}

/**
 * Category listing for the admin panel: title and author are all it renders.
 */
export async function getCategoryBookSummaries(
  categorySlug: string,
  lang: string = 'ar',
  limit: number = 500
): Promise<{ archiveId: string; title: string; author: string }[]> {
  if (!supabase) return [];

  const { data, error } = await supabase
    .from('seo_books')
    .select('archive_id, title, author')
    .eq('category_slug', categorySlug)
    .eq('lang', lang)
    .order('created_at', { ascending: true })
    .limit(limit);

  if (error) {
    console.error('Supabase error (getCategoryBookSummaries):', error);
    throw error;
  }

  return ((data || []) as { archive_id: string; title: string; author: string | null }[]).map((row) => ({
    archiveId: row.archive_id,
    title: row.title,
    author: row.author || ''
  }));
}

/**
 * One page of a section, plus the total so the caller can build pagination.
 * A section can hold several hundred books, and rendering all of them made a
 * single page almost a megabyte of HTML and five thousand DOM nodes.
 */
async function getBooksByCategoryPageImpl(
  categorySlug: string,
  limit: number,
  offset: number,
  lang: string = 'ar'
): Promise<{ books: SeoBook[]; total: number }> {
  if (!supabase) return { books: [], total: 0 };

  const { data, error, count } = await supabase
    .from('seo_books')
    .select('archive_id, title, author, slug, new_slug, category_slug, lang, created_at', { count: 'exact' })
    .eq('category_slug', categorySlug)
    .eq('lang', lang)
    .order('created_at', { ascending: true })
    .range(offset, offset + limit - 1);

  if (error) {
    console.error('[getBooksByCategoryPage] Supabase error:', error);
    return { books: [], total: 0 };
  }

  const books = ((data || []) as any[]).map((b) => ({ ...b, archiveId: b.archive_id })) as SeoBook[];
  return { books, total: count ?? books.length };
}

export const getBooksByCategoryPage = cache(getBooksByCategoryPageImpl);

/**
 * Simplified and direct fetch for books in a category.
 * Prioritizes category_slug for absolute matching as requested.
 */
export async function getBooksByCategory(categorySlug: string, categoryTitle?: string, limit: number = 500, lang: string = 'ar'): Promise<SeoBook[]> {
  if (!supabase) return [];

  console.log(`[getBooksByCategory] Querying: slug=${categorySlug}, lang=${lang}, limit=${limit}`);

  try {
    // Direct query by category_slug and lang
    const { data, error, count } = await supabase
        .from('seo_books')
        .select(CARD_COLUMNS, { count: 'exact' })
        .eq('category_slug', categorySlug)
        .eq('lang', lang)
        .order('created_at', { ascending: true })
        .limit(limit);

    if (error) {
        console.error('[getBooksByCategory] Supabase error:', error);
        return [];
    }

    console.log(`[getBooksByCategory] Results found: ${data?.length} (Total in DB for this query: ${count})`);

    if (data && data.length > 0) {
        return data.map(b => ({
            ...b,
            archiveId: b.archive_id,
            seoTitle: b.seo_title
        }));
    }

    // Secondary fallback: only if slug doesn't match, try matching by title
    if (categoryTitle) {
        console.log(`[getBooksByCategory] No results for slug, trying title match: ${categoryTitle}`);
        const { data: titleData } = await supabase
            .from('seo_books')
            .select(CARD_COLUMNS)
            .eq('category', categoryTitle)
            .eq('lang', lang)
            .order('created_at', { ascending: true })
            .limit(limit);

        if (titleData && titleData.length > 0) {
            console.log(`[getBooksByCategory] Results found by title: ${titleData.length}`);
            return titleData.map(b => ({
                ...b,
                archiveId: b.archive_id,
                seoTitle: b.seo_title
            }));
        }
    }

    return [];
  } catch (err) {
    console.error('[getBooksByCategory] Critical failure:', err);
    return [];
  }
}

export async function getBooksByAuthor(author: string, limit: number = 10, lang: string = 'ar'): Promise<SeoBook[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('seo_books')
    .select(CARD_COLUMNS)
    .eq('author', author)
    .eq('lang', lang)
    .order('created_at', { ascending: true })
    .limit(limit);

  if (error) return [];
  return data.map(b => ({
    ...b,
    archiveId: b.archive_id,
    seoTitle: b.seo_title
  }));
}

/**
 * A curated author owns several spellings of their name, so the page asks for
 * all of them at once instead of one exact string.
 */
export async function getBooksByAuthors(
  authors: string[],
  limit: number = 200,
  lang: string = 'ar'
): Promise<SeoBook[]> {
  if (!supabase || authors.length === 0) return [];
  const { data, error } = await supabase
    .from('seo_books')
    .select(CARD_COLUMNS)
    .in('author', authors)
    .eq('lang', lang)
    .order('title', { ascending: true })
    .limit(limit);

  if (error) return [];
  return data.map((b: any) => ({
    ...b,
    archiveId: b.archive_id,
    seoTitle: b.seo_title
  }));
}

/**
 * Related books, ranked so a page links to the books a reader would actually
 * want next: same author first, then titles that share subject words, then the
 * rest of the category. Ties break on identifier so the same page always links
 * to the same six books - a crawler that sees the list change every visit
 * cannot tell which links matter.
 */
const TITLE_STOPWORDS = new Set([
  'في', 'من', 'على', 'عن', 'إلى', 'الى', 'ال', 'أو', 'او', 'ثم', 'هذا', 'هذه', 'ذلك',
  'التي', 'الذي', 'كتاب', 'كتب', 'شرح', 'تحقيق', 'مجلد', 'جزء', 'الجزء', 'دار',
  'the', 'of', 'and', 'a', 'an', 'to', 'in', 'on', 'for', 'with', 'vol', 'book', 'books'
]);

function titleTokens(title: string): Set<string> {
  const tokens = (title || '')
    .toLowerCase()
    .replace(/[^\u0600-\u06FFA-Za-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 2 && !TITLE_STOPWORDS.has(token));
  return new Set(tokens);
}

function normalizeAuthor(value: string): string {
  return (value || '')
    .replace(/["'«».,،:;()[\]\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

async function getRelatedBooksImpl(
  book: { archiveId: string; title: string; author?: string; categorySlug?: string; category?: string },
  limit: number = 6,
  lang: string = 'ar'
): Promise<SeoBook[]> {
  if (!supabase) return [];

  const toBook = (b: any): SeoBook => ({ ...b, archiveId: b.archive_id, seoTitle: b.seo_title });
  const candidates = new Map<string, SeoBook>();
  const collect = (rows: any[]) =>
    (rows || []).forEach((row) => {
      const mapped = toBook(row);
      if (mapped.archiveId && mapped.archiveId !== book.archiveId && !candidates.has(mapped.archiveId)) {
        candidates.set(mapped.archiveId, mapped);
      }
    });

  try {
    const byAuthor = book.author
      ? await supabase
          .from('seo_books')
          .select(CARD_COLUMNS)
          .eq('lang', lang)
          .eq('author', book.author)
          .neq('archive_id', book.archiveId)
          .order('created_at', { ascending: true })
          .limit(limit * 3)
      : { data: [] as any[] };

    collect((byAuthor as any).data || []);

    if (book.categorySlug) {
      const byCategory = await supabase
        .from('seo_books')
        .select(CARD_COLUMNS)
        .eq('lang', lang)
        .eq('category_slug', book.categorySlug)
        .neq('archive_id', book.archiveId)
        .order('created_at', { ascending: true })
        .limit(80);
      collect(byCategory.data || []);
    }
  } catch {
    return [];
  }

  const wantedAuthor = normalizeAuthor(book.author || '');
  const wantedTokens = titleTokens(book.title);

  const ranked = Array.from(candidates.values()).map((row) => {
    let score = 0;
    if (wantedAuthor && normalizeAuthor(row.author || '') === wantedAuthor) score += 10;

    const tokens = titleTokens(row.title);
    let shared = 0;
    wantedTokens.forEach((token) => {
      if (tokens.has(token)) shared += 1;
    });
    score += Math.min(shared, 4) * 3;

    if (book.categorySlug && row.category_slug === book.categorySlug) score += 1;
    return { row, score };
  });

  ranked.sort((a, b) => b.score - a.score || (a.row.archiveId < b.row.archiveId ? -1 : 1));
  return ranked.slice(0, limit).map((entry) => entry.row);
}

export const getRelatedBooks = cache(getRelatedBooksImpl);
