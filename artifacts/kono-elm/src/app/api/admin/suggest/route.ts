import { NextResponse } from 'next/server';
import { checkAuth } from '@/lib/admin-auth';
import { searchBooks } from '@/lib/archive-api';
import { supabase } from '@/lib/supabase';
import { completenessMode, evaluateLanguage, isCompleteCopy, minBookPages, type LibraryLang } from '@/lib/book-gates';

const MAX_ROWS = 2000;
const DEFAULT_ROWS = { ar: 600, en: 2000 } as const;
const EXISTENCE_CHUNK = 200;

function safeString(val: any): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) return val.join(' ');
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch (e) {
      return '';
    }
  }
  return String(val);
}

/**
 * Relevance/confidence score used by the English tab filters.
 * Language correctness itself is enforced by `evaluateLanguage`.
 */
function confidenceScore(book: any): number {
  let score = 2;
  const haystack = `${safeString(book.title)} ${safeString(book.description)}`.toLowerCase();

  const islamicKeywords = [
    'islam', 'quran', 'hadith', 'sunnah', 'prophet', 'allah', 'muslim',
    'sharia', 'fiqh', 'tafsir', 'seerah', 'iman', 'aqeedah'
  ];
  if (islamicKeywords.some((kw) => haystack.includes(kw))) score += 5;

  const declared = safeString(book.language).toLowerCase();
  if (declared.includes('eng') || declared.includes('english')) score += 3;

  return score;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

export async function POST(request: Request) {
  if (!checkAuth()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { category, categorySlug, query, lang = 'ar' } = body;

    if (!category || !categorySlug) {
      return NextResponse.json({ error: 'Category and slug are required' }, { status: 400 });
    }

    const language: LibraryLang = lang === 'en' ? 'en' : 'ar';
    const page = clampInt(body.page, 1, 200, 1);
    const pageSize = clampInt(body.rows, 1, MAX_ROWS, DEFAULT_ROWS[language]);
    const searchTerm = (query || category).toString();

    const searchResult = await searchBooks(searchTerm, page, pageSize, { language });
    const totalFetched = searchResult.books.length;

    if (totalFetched === 0) {
      return NextResponse.json({
        suggestions: [],
        stats: {
          totalFetched: 0,
          languageRejected: 0,
          incompleteRejected: 0,
          preFiltered: 0,
          aiApproved: 0,
          totalResults: searchResult.totalResults,
          page,
          pageSize,
          hasMore: searchResult.hasMore
        }
      });
    }

    if (!supabase) throw new Error('Supabase not configured');

    // 1) De-duplicate identifiers, then apply the language and part gates.
    const seen = new Set<string>();
    const uniqueBooks = searchResult.books.filter((book) => {
      if (!book.identifier || seen.has(book.identifier)) return false;
      seen.add(book.identifier);
      return true;
    });

    let languageRejected = 0;
    let incompleteRejected = 0;
    const gateReasons: Record<string, number> = {};
    const rejected: { id: string; title: string; reason: string; detail?: string }[] = [];

    const reject = (book: { identifier: string; title: string }, reason: string, detail?: string) => {
      gateReasons[reason] = (gateReasons[reason] || 0) + 1;
      if (rejected.length < 100) {
        rejected.push({ id: book.identifier, title: book.title, reason, detail });
      }
    };

    const approved = uniqueBooks.filter((book) => {
      const verdict = evaluateLanguage(
        {
          title: book.title,
          description: book.description,
          language: book.language,
          imagecount: book.imagecount
        },
        language
      );
      if (!verdict.ok) {
        languageRejected++;
        reject(book, verdict.code, verdict.detail);
        return false;
      }
      // Lenient by default (BOOK_COMPLETENESS=strict tightens it): only provably
      // broken scans are dropped, never a title that merely looks like a volume.
      const completeness = isCompleteCopy({
        title: book.title,
        description: book.description,
        imagecount: book.imagecount
      });
      if (!completeness.complete) {
        incompleteRejected++;
        reject(book, completeness.code, completeness.detail);
        return false;
      }
      return true;
    });

    // 2) Existing books: chunked queries scoped to this language, so we can tell
    //    "already in this section" from "already in another section".
    const sectionExisting = new Set<string>();
    const elsewhereExisting = new Set<string>();
    const verifiedMap = new Map<string, boolean>();

    for (let i = 0; i < approved.length; i += EXISTENCE_CHUNK) {
      const chunkIds = approved.slice(i, i + EXISTENCE_CHUNK).map((book) => book.identifier);
      const { data: existingBooks, error: existingError } = await supabase
        .from('seo_books')
        .select('archive_id, category_slug, is_english_verified')
        .eq('lang', language)
        .in('archive_id', chunkIds);

      if (existingError) {
        console.error('[suggest] existence check failed:', existingError);
        continue;
      }

      for (const row of existingBooks || []) {
        if (row.category_slug === categorySlug) sectionExisting.add(row.archive_id);
        else elsewhereExisting.add(row.archive_id);
        verifiedMap.set(row.archive_id, Boolean(row.is_english_verified));
      }
    }

    const feedbackMap = new Map<string, string>();
    for (let i = 0; i < approved.length; i += EXISTENCE_CHUNK) {
      const chunkIds = approved.slice(i, i + EXISTENCE_CHUNK).map((book) => book.identifier);
      const { data: feedback, error: feedbackError } = await supabase
        .from('smart_book_feedback')
        .select('archive_id, status')
        .eq('category_slug', categorySlug)
        .eq('lang', language)
        .in('archive_id', chunkIds);

      if (feedbackError) continue;
      for (const row of feedback || []) feedbackMap.set(row.archive_id, row.status);
    }

    const suggestions = approved.map((book) => {
      const score = confidenceScore(book);

      return {
        id: book.identifier,
        title: book.title,
        author: book.author || (language === 'en' ? 'Unknown' : 'غير معروف'),
        year: book.year,
        language: book.language,
        coverImage: book.coverImage,
        firstPageImageUrl: book.firstPageImageUrl,
        relevance_score: score,
        score,
        confidenceLevel: score >= 10 ? 'high' : score >= 6 ? 'medium' : 'low',
        isDoubtful: false,
        isExisting: sectionExisting.has(book.identifier),
        isExistingElsewhere: elsewhereExisting.has(book.identifier),
        isVerified: verifiedMap.get(book.identifier) || false,
        isAiChecked: false,
        feedbackStatus: feedbackMap.get(book.identifier) || null
      };
    });

    console.log(
      `[Suggest] lang=${language} page=${page} fetched=${totalFetched} ` +
      `languageRejected=${languageRejected} incompleteRejected=${incompleteRejected} ` +
      `existingHere=${sectionExisting.size} existingElsewhere=${elsewhereExisting.size}`
    );

    return NextResponse.json({
      suggestions,
      stats: {
        totalFetched,
        languageRejected,
        incompleteRejected,
        gateReasons,
        rejected,
        completenessMode: completenessMode(),
        minPages: minBookPages(),
        preFiltered: approved.length,
        aiApproved: approved.length,
        totalResults: searchResult.totalResults,
        page,
        pageSize,
        hasMore: searchResult.hasMore
      }
    });
  } catch (error: any) {
    console.error('Error in smart suggestion API:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
