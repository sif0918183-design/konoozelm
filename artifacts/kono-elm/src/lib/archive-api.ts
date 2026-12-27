import * as React from 'react';
import { normalizeYear, safeFetch } from './utils';
import type { StoredBookMeta } from './book-meta';
import { cleanSubjects, isPlausibleDescription } from './book-details';
import { withoutSuppressedExcerpt } from './book-excerpt';

// Next.js exposes React's request-scoped `cache`; plain Node (scripts, tests)
// does not, so fall back to the uncached function there.
const cache: <T>(fn: T) => T =
  typeof (React as any).cache === 'function' ? (React as any).cache : (fn) => fn;

export interface BookFile {
  name: string;
  url: string;
  format?: string;
  size?: string;
}

export interface Book {
  identifier: string;
  title: string;
  author?: string;
  year?: string;
  publisher?: string;
  description?: string;
  language?: string;
  imagecount?: number;
  /** archive.org subject tags; the relevance gate reads them when a title is opaque. */
  subjects?: string[];
  coverImage?: string;
  downloadLink?: string;
  previewLink?: string;
  files?: BookFile[];
  ocrUrl?: string;
  guessedOcrUrl?: string;
  firstPageImageUrl?: string;
}

export interface SearchResult {
  books: Book[];
  totalResults: number;
  page: number;
  hasMore: boolean;
}

/**
 * Sanitizes and extracts a concise, high-value sample from full OCR text.
 * Strips technical noise, email addresses, web URLs, and Archive.org uploader artifacts.
 * Priority: Beginning/Preface (first 1000 chars) + End/Table of Contents (last 1200 chars)
 */
export function extractOcrSample(fullText: string): string | null {
  if (!fullText) return null;

  let cleaned = fullText
    // Remove email addresses
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '')
    // Remove web links & domain noise
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/www\.\S+/gi, '')
    .replace(/(?:archive\.org|marfat\.com|lisanarabs\.com|waqfeya\.net|al-maktaba\.org)\S*/gi, '')
    // Remove uploader / scanner technical lines
    .replace(/(?:Paging|OCR|Scanner|Identifier|Digitizing|Sponsor|Contributor|Bookplate):\s*[^\n]+/gi, '')
    // Remove repeated non-alphanumeric noise symbols
    .replace(/[-_=*#~]{3,}/g, ' ')
    // Normalize whitespace
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();

  if (!cleaned || cleaned.length < 30) return null;

  // Optimized token extraction: focus on high-value headings, TOC, and preface (max ~1400 chars)
  if (cleaned.length <= 1400) {
    return cleaned;
  }

  // Extract first 700 chars (preface/headings) and last 700 chars (table of contents/index)
  const beginning = cleaned.substring(0, 700).trim();
  const ending = cleaned.substring(cleaned.length - 700).trim();
  return `[المقدمة والعناوين]: ${beginning}\n\n[فهرس الموضوعات]: ${ending}`;
}

/**
 * Helper: Local silent fetch with timeout for optional OCR operations.
 * Catches AbortError and network issues silently without logging console.error.
 */
async function silentFetch(url: string, timeout = 3500): Promise<Response | null> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(id);
    return response;
  } catch (e) {
    clearTimeout(id);
    return null;
  }
}

/**
 * Discovers and fetches a limited OCR text sample from Archive.org with a strict 3.5s timeout.
 * Operates purely as a silent enhancement; aborts/errors gracefully return null without interrupting flow or filling logs.
 */
export async function fetchBookOcrSample(identifier: string): Promise<string | null> {
  if (!identifier) return null;

  try {
    const metaUrl = `${ARCHIVE_METADATA_BASE}${identifier}`;
    const metaRes = await silentFetch(metaUrl, 3500);
    if (!metaRes || !metaRes.ok) return null;

    const data = await metaRes.json();
    const files = data.files || [];

    const ocrFile = files.find((f: any) =>
      f.name && (f.name.toLowerCase().endsWith('_djvu.txt') || f.format === 'DjVuTXT')
    );

    if (!ocrFile) return null;

    const ocrUrl = `https://archive.org/download/${identifier}/${encodeURIComponent(ocrFile.name)}`;
    const ocrRes = await silentFetch(ocrUrl, 3500);

    if (!ocrRes || !ocrRes.ok) return null;

    const rawText = await ocrRes.text();
    return extractOcrSample(rawText);
  } catch (error) {
    return null;
  }
}

const ARCHIVE_API_BASE = 'https://archive.org/advancedsearch.php';
const ARCHIVE_METADATA_BASE = 'https://archive.org/metadata/';

/**
 * Normalizes metadata fields that could be strings, arrays, or null
 */
function normalizeField(field: any): string {
  if (!field) return '';
  if (Array.isArray(field)) return field.join(' ');
  return String(field);
}

/**
 * Search for books on Archive.org
 */
export async function searchBooks(
  query: string,
  page: number = 1,
  pageSize: number = 20,
  options: { language?: 'ar' | 'en' } = {}
): Promise<SearchResult> {
  const trimmedQuery = query.trim();

  if (!trimmedQuery) {
    return { books: [], totalResults: 0, page, hasMore: false };
  }

  // Archive.org accepts language filters inside the query; applying it here
  // removes Urdu/Persian/French items before we spend any scoring on them.
  const languageClause = options.language === 'ar'
    ? ' AND language:(Arabic OR ara)'
    : options.language === 'en'
      ? ' AND language:(English OR eng)'
      : '';

  // Use Archive.org's native relevance ranking by passing the query directly
  // and restricting to PDF and Texts as required by the application.
  const params = new URLSearchParams({
    q: `(${trimmedQuery}) AND format:pdf AND mediatype:texts${languageClause}`,
    fl: 'identifier,title,creator,date,publisher,description,downloadable,language,format,imagecount,subject',
    rows: pageSize.toString(),
    page: page.toString(),
    output: 'json',
    // We don't specify sort to use Archive.org's default relevance ranking
  });

  const response = await safeFetch(`${ARCHIVE_API_BASE}?${params.toString()}`);

  if (!response || !response.ok) {
    return { books: [], totalResults: 0, page, hasMore: false };
  }

  const data = await response.json();
  const docs = data.response?.docs || [];

  const books: Book[] = docs
    .filter((doc: any) => {
      const formats = Array.isArray(doc.format) ? doc.format : [doc.format];
      return formats.some((f: any) => typeof f === 'string' && f.toLowerCase().includes('pdf'));
    })
    .map((doc: any) => ({
    identifier: doc.identifier,
    title: normalizeField(doc.title) || 'Untitled',
    author: normalizeField(doc.creator),
    language: normalizeField(doc.language),
    year: normalizeYear(doc.date),
    publisher: normalizeField(doc.publisher),
    description: normalizeField(doc.description),
    imagecount: typeof doc.imagecount === 'number' ? doc.imagecount : undefined,
    subjects: Array.isArray(doc.subject) ? doc.subject.filter(Boolean) : doc.subject ? [String(doc.subject)] : undefined,
    coverImage: `/thumb/${doc.identifier}?w=800`,
    previewLink: `https://archive.org/details/${doc.identifier}`,
    firstPageImageUrl: `/thumb/${doc.identifier}`,
    guessedOcrUrl: `https://archive.org/download/${doc.identifier}/${doc.identifier}_djvu.txt`,
  }));

  const totalResults = data.response?.numFound || 0;
  const hasMore = page * pageSize < totalResults;

  return {
    books,
    totalResults,
    page,
    hasMore,
  };
}

const OCR_SAMPLE_BYTES = 60000;

/**
 * First bytes of an item's OCR text. Used to check the actual language of a
 * book: archive.org metadata declares "English" for many translations.
 */
export async function fetchOcrSample(ocrUrl: string, maxBytes = OCR_SAMPLE_BYTES): Promise<string | null> {
  try {
    const response = await fetch(ocrUrl, {
      headers: { Range: `bytes=0-${maxBytes - 1}` },
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok && response.status !== 206) return null;
    const text = await response.text();
    return text.slice(0, maxBytes);
  } catch (error) {
    console.warn('Error fetching OCR sample:', error);
    return null;
  }
}

/**
 * A single item's metadata document runs to megabytes when the scan holds
 * hundreds of files. The book page read it twice - once for the details, once
 * for the PDF list - and two parses of the same document exhausted the Worker's
 * memory, so the page answered 503 (Cloudflare 1102). Both readers share one.
 */
const fetchMetadata = cache(async (identifier: string): Promise<any | null> => {
  // Six seconds, not the default twelve: when archive.org stalls, a page that
  // has no stored metadata waits this long twice (metadata + body) and the
  // crawler gives up. Failing fast and rendering from the database is better.
  const response = await safeFetch(`${ARCHIVE_METADATA_BASE}${identifier}`, {
    next: { revalidate: 86400 }
  } as any, 6000);
  if (!response || !response.ok) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
});

/**
 * The extracted metadata lives in the R2 bucket the Worker already binds, so
 * Supabase keeps only the searchable text and the page never parses a
 * multi-megabyte archive.org document. A binding that holds no object is a miss
 * too: in Node `getCloudflareContext` resolves through wrangler to an empty
 * local bucket, so the object is read over HTTP from PRERENDER_META_BASE.
 * Anything unreadable returns null and the caller falls back to the live
 * archive.org read.
 */
export async function getStoredBookMeta(identifier: string): Promise<StoredBookMeta | null> {
  if (!identifier) return null;

  try {
    const mod: any = await import('@opennextjs/cloudflare');
    const ctx: any = await mod.getCloudflareContext({ async: true });
    const bucket = ctx?.env?.NEXT_INC_CACHE_R2_BUCKET;
    if (bucket) {
      const object = await bucket.get(`book-meta/${identifier}.json`);
      if (object) {
        return withoutSuppressedExcerpt(identifier, JSON.parse(await object.text()) as StoredBookMeta);
      }
    }
  } catch {
    // No R2 binding in this runtime; the HTTP copy below is the only source.
  }

  return withoutSuppressedExcerpt(identifier, await fetchStoredBookMeta(identifier));
}

type MetaPromise = Promise<StoredBookMeta | null>;

/**
 * The cap is a memory guard, not a tuning knob: a page holds one entry for a few
 * seconds, so a run never comes near it. Over the cap a read still happens, it
 * is just not shared - evicting to make room would drop a promise another render
 * is waiting on.
 */
const PENDING_MAX = 200;

const shared = globalThis as typeof globalThis & { __hudaMetaPending?: Map<string, MetaPromise> };

/** Never rejects: every failure path resolves to null. */
async function readStoredBookMeta(origin: string, identifier: string): Promise<StoredBookMeta | null> {
  try {
    const response = await safeFetch(`${origin}/book-meta/${encodeURIComponent(identifier)}`);
    if (!response || !response.ok) return null;
    return (await response.json()) as StoredBookMeta;
  } catch {
    return null;
  }
}

/**
 * Reads the same object through the Worker's public endpoint. The prerender job
 * runs Next in Node, where the binding exists but is empty, so without this the
 * stored copy is skipped and the excerpt and the details card never reach the
 * HTML that gets stored.
 *
 * Next renders a page twice for the request that generates its stored copy, and
 * both renders reach this function at the same moment. `React.cache` cannot
 * share the result - each render gets its own cache store - so the in-flight
 * promise is kept on `globalThis`, keyed by source and identifier.
 */
function fetchStoredBookMeta(identifier: string): MetaPromise {
  const base = process.env.PRERENDER_META_BASE;
  if (!base) return Promise.resolve(null);
  const origin = base.replace(/\/$/, '');
  const key = `${origin}\u0000${identifier}`;

  if (!shared.__hudaMetaPending) shared.__hudaMetaPending = new Map();
  const pending = shared.__hudaMetaPending;

  const running = pending.get(key);
  if (running) return running;

  const request = readStoredBookMeta(origin, identifier);
  if (pending.size < PENDING_MAX) pending.set(key, request);
  const release = () => {
    setTimeout(() => {
      if (pending.get(key) === request) pending.delete(key);
    }, 5000);
  };
  request.then(release, release);
  return request;
}

export function bookFromStoredMeta(meta: StoredBookMeta): Book {
  return {
    identifier: meta.identifier,
    title: meta.title || 'Untitled',
    author: meta.author,
    description: isPlausibleDescription(meta.description) ? meta.description : undefined,
    language: meta.language,
    imagecount: meta.pageCount,
    subjects: cleanSubjects(meta.subjects, 6),
    coverImage: `/thumb/${meta.identifier}?w=640`,
    firstPageImageUrl: `/thumb/${meta.identifier}`,
    previewLink: `https://archive.org/details/${meta.identifier}`,
    downloadLink: meta.files?.[0]?.url,
    files: meta.files,
    ocrUrl: meta.ocrUrl
  };
}

/**
 * Get all PDF files for a book
 */
async function getBookFilesUncached(identifier: string): Promise<BookFile[]> {
  try {
    const data = await fetchMetadata(identifier);
    if (!data) return [];
    const files = data.files || [];

    return files
      .filter((file: any) =>
        file.name &&
        file.name.toLowerCase().endsWith('.pdf') &&
        !file.name.toLowerCase().endsWith('_text.pdf')
      )
      .map((file: any) => ({
        name: file.title || file.name.replace('.pdf', '').replace(/_/g, ' '),
        url: `https://archive.org/download/${identifier}/${encodeURIComponent(file.name)}`,
        format: file.format,
        size: file.size
      }));
  } catch (error) {
    console.error('Error getting book files:', error);
    return [];
  }
}

export const getBookFiles = cache(getBookFilesUncached);

/**
 * Get book metadata with download links
 */
async function getBookDetailsUncached(identifier: string): Promise<Book | null> {
  try {
    const data = await fetchMetadata(identifier);
    if (!data) return null;

    const title = normalizeField(data.metadata?.title) || 'Untitled';
    const author = normalizeField(data.metadata?.creator || data.metadata?.author);
    const year = normalizeYear(data.metadata?.date);
    const language = normalizeField(data.metadata?.language);
    const publisher = normalizeField(data.metadata?.publisher);
    const description = normalizeField(data.metadata?.description);

    const files = data.files || [];
    const ocrFile = files.find((f: any) => f.name && f.name.toLowerCase().endsWith('_djvu.txt'));
    const ocrUrl = ocrFile ? `https://archive.org/download/${identifier}/${encodeURIComponent(ocrFile.name)}` : undefined;

    const bookFiles: BookFile[] = files
      .filter((file: any) =>
        file.name &&
        file.name.toLowerCase().endsWith('.pdf') &&
        !file.name.toLowerCase().endsWith('_text.pdf')
      )
      .map((file: any) => ({
        name: file.title || file.name.replace('.pdf', '').replace(/_/g, ' '),
        url: `https://archive.org/download/${identifier}/${encodeURIComponent(file.name)}`,
        format: file.format,
        size: file.size
      }));

    return {
      identifier,
      title,
      author,
      year,
      publisher,
      description,
      language,
      coverImage: `/thumb/${identifier}?w=800`,
      previewLink: `https://archive.org/details/${identifier}`,
      firstPageImageUrl: `/thumb/${identifier}`,
      downloadLink: bookFiles.length > 0 ? bookFiles[0].url : undefined,
      files: bookFiles,
      ocrUrl
    };
  } catch (error) {
    console.error('Error getting book details:', error);
    return null;
  }
}

export const getBookDetails = cache(getBookDetailsUncached);

export interface BookMetadata {
  identifier: string;
  title: string;
  author: string;
  description: string;
  language: string;
  imagecount?: number;
  files: BookFile[];
  /** Link to the item's OCR text, when archive.org produced one. */
  ocrUrl?: string;
}

/**
 * Fetches the raw Archive.org metadata needed by the admin gates
 * (language, page count and the real PDF list). Not React-cached: the
 * bulk pipeline fetches each identifier exactly once.
 */
export async function getBookMetadata(identifier: string): Promise<BookMetadata | null> {
  if (!identifier) return null;

  try {
    const response = await safeFetch(`${ARCHIVE_METADATA_BASE}${identifier}`);
    if (!response || !response.ok) return null;

    const data = await response.json();
    const metadata = data.metadata || {};
    const files = data.files || [];

    const pdfFiles: BookFile[] = files
      .filter((file: any) =>
        file.name &&
        file.name.toLowerCase().endsWith('.pdf') &&
        !file.name.toLowerCase().endsWith('_text.pdf')
      )
      .map((file: any) => ({
        name: file.title || file.name.replace('.pdf', '').replace(/_/g, ' '),
        url: `https://archive.org/download/${identifier}/${encodeURIComponent(file.name)}`,
        format: file.format,
        size: file.size
      }));

    const rawImageCount = Number(metadata.imagecount);
    const ocrFile = files.find((file: any) => file.name && file.name.toLowerCase().endsWith('_djvu.txt'));

    return {
      identifier,
      title: normalizeField(metadata.title),
      author: normalizeField(metadata.creator || metadata.author),
      description: normalizeField(metadata.description),
      language: normalizeField(metadata.language),
      imagecount: Number.isFinite(rawImageCount) && rawImageCount > 0 ? rawImageCount : undefined,
      files: pdfFiles,
      ocrUrl: ocrFile
        ? `https://archive.org/download/${identifier}/${encodeURIComponent(ocrFile.name)}`
        : undefined
    };
  } catch (error) {
    console.error('Error getting book metadata:', error);
    return null;
  }
}
