import { NextResponse } from 'next/server';
import { checkAuth } from '@/lib/admin-auth';
import { searchBooks } from '@/lib/archive-api';
import { categorySearchTerm, sectionRequirementMatches } from '@/lib/category-queries';
import { supabase } from '@/lib/supabase';
import {
  completenessMode,
  confidenceLevel,
  englishConfidence,
  evaluateLanguage,
  isCompleteCopy,
  isIslamicTopic,
  minBookPages,
  VERIFIED_BONUS,
  type LibraryLang
} from '@/lib/book-gates';

const MAX_ROWS = 2000;
const DEFAULT_ROWS = { ar: 600, en: 2000 } as const;
const EXISTENCE_CHUNK = 200;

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
    // Both clients send the category title as a default, so an incoming query
    // only counts when the admin actually typed something else.
    const typedQuery = typeof query === 'string' && query.trim() && query.trim() !== String(category).trim()
      ? query.trim()
      : '';
    const searchTerm = (typedQuery || categorySearchTerm(categorySlug, category)).toString();

    const searchResult = await searchBooks(searchTerm, page, pageSize, { language });
    const totalFetched = searchResult.books.length;

    if (totalFetched === 0) {
      return NextResponse.json({
        suggestions: [],
        stats: {
          totalFetched: 0,
          languageRejected: 0,
          incompleteRejected: 0,
          topicRejected: 0,
          offSectionRejected: 0,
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
    let topicRejected = 0;
    let offSectionRejected = 0;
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
      // Archive.org matches category words loosely, so a report on U.S. sanctions
      // reaches "Islamic Finance" and a fleet register reaches "New Muslim Guides".
      const topic = isIslamicTopic({
        title: book.title,
        description: book.description,
        subjects: book.subjects
      });
      if (!topic.relevant) {
        topicRejected++;
        reject(book, 'irrelevant-topic');
        return false;
      }
      // A section that names a person or a discipline only takes matching items.
      if (!sectionRequirementMatches(categorySlug, { title: book.title, author: book.author, subjects: book.subjects })) {
        offSectionRejected++;
        reject(book, 'off-section');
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

    const scoreOf = (book: any) =>
      englishConfidence(book) + (verifiedMap.get(book.identifier) ? VERIFIED_BONUS : 0);

    // English candidates are ranked best-first so verified and high-signal items
    // come before archive.org's own order.
    const ordered = language === 'en'
      ? [...approved].sort((a, b) => scoreOf(b) - scoreOf(a))
      : approved;

    const suggestions = ordered.map((book) => {
      const score = scoreOf(book);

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
        confidenceLevel: confidenceLevel(score),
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
        topicRejected,
        offSectionRejected,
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
