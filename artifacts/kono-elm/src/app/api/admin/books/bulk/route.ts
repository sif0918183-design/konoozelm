import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { checkAuth } from '@/lib/admin-auth';
import { fetchOcrSample, getBookMetadata } from '@/lib/archive-api';
import { resolveSeoContent } from '@/lib/seo-content';
import { saveSeoBook } from '@/lib/seo-data';
import { supabaseAdmin } from '@/lib/supabase';
import {
  completenessMode,
  englishTextVerdict,
  evaluateLanguage,
  isCompleteCopy,
  minBookPages,
  type LibraryLang,
  type TextVerdict
} from '@/lib/book-gates';
import { cleanBookTitle, slugify } from '@/lib/utils';

// Wall-clock budget: the old 50s cap used to drop the last book of every
// 3-book batch. Books are gated before any expensive work, so this is only a
// safety net for pathological items.
const MAX_RUNTIME = Number(process.env.BULK_MAX_RUNTIME_MS || 240000);
const PACE_MS = Number(process.env.BULK_PACE_MS || 4500);
const ALLOW_SECTION_MOVE = process.env.ALLOW_SECTION_MOVE === 'true';
// The per-language unique key is the intended schema (scripts/fix_seo_books_unique_lang.sql);
// saveSeoBook falls back to the legacy key on its own if the migration is missing.
const MULTILANG_UNIQUE = process.env.SEO_BOOKS_UNIQUE_SCOPE !== 'archive_id';

type BookStatus = 'success' | 'skipped' | 'error';

interface BookResult {
  id: string;
  status: BookStatus;
  reason?: string;
  message?: string;
  /** True when the AI could not write the description and fallback copy was used. */
  usedFallback?: boolean;
  fallbackReason?: string;
}

function hasLatinDominance(title: string): boolean {
  const latin = (title.match(/[A-Za-z]/g) || []).length;
  const arabic = (title.match(/[\u0600-\u06FF]/g) || []).length;
  return latin > 0 && arabic <= latin;
}

export async function POST(request: Request) {
  if (!checkAuth()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const startTime = Date.now();

  try {
    const { books, category, categorySlug, lang = 'ar' } = await request.json();

    if (!books || !Array.isArray(books) || !categorySlug || !category) {
      return NextResponse.json({ error: 'Books, category title, and category slug are required' }, { status: 400 });
    }

    if (!supabaseAdmin) {
      return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not configured' }, { status: 500 });
    }

    const language: LibraryLang = lang === 'en' ? 'en' : 'ar';
    const mode = completenessMode();
    const maxBookPages = minBookPages();
    const results: BookResult[] = [];

    // Category must belong to this language, otherwise books become unreachable
    // from every category page.
    const { data: categoryRow, error: categoryError } = await supabaseAdmin
      .from('seo_categories')
      .select('slug, title, lang')
      .eq('slug', categorySlug)
      .eq('lang', language)
      .maybeSingle();

    if (!categoryError && !categoryRow) {
      return NextResponse.json({ error: `Category ${categorySlug} does not exist for lang=${language}` }, { status: 400 });
    }

    const categoryTitle = categoryRow?.title || category;

    for (const rawBook of books) {
      const id = typeof rawBook?.id === 'string' ? rawBook.id : '';
      const declaredTitle = typeof rawBook?.title === 'string' ? rawBook.title : '';

      if (!id) {
        results.push({ id: '', status: 'error', reason: 'missing-id', message: 'Book identifier is required' });
        continue;
      }

      if (Date.now() - startTime > MAX_RUNTIME) {
        results.push({ id, status: 'error', reason: 'timeout', message: 'Request budget exhausted, retry this book' });
        continue;
      }

      try {
        const meta = await getBookMetadata(id);
        if (!meta) {
          results.push({ id, status: 'skipped', reason: 'metadata-unavailable', message: 'Archive.org metadata unavailable' });
          continue;
        }

        // "[PDF] Daily Azkar" would reach the AI prompt and the stored title.
        const bookTitle = cleanBookTitle(declaredTitle || meta.title) || meta.title;
        const candidate = {
          title: bookTitle,
          description: meta.description,
          language: meta.language,
          imagecount: meta.imagecount
        };

        const languageVerdict = evaluateLanguage(candidate, language);
        if (!languageVerdict.ok) {
          results.push({
            id,
            status: 'skipped',
            reason: languageVerdict.code,
            message: `Language mismatch (${languageVerdict.detail || meta.language || 'unknown'})`
          });
          continue;
        }

        const completeness = isCompleteCopy(candidate, {
          mode,
          minPages: maxBookPages,
          fileCount: meta.files.length
        });
        if (!completeness.complete) {
          results.push({
            id,
            status: 'skipped',
            reason: completeness.code,
            message: `Not a complete copy (${completeness.detail || 'n/a'})`
          });
          continue;
        }

        // Metadata alone cannot prove the language: a Dhivehi or Urdu
        // translation often declares "English". Reject only on clear evidence.
        let ocrVerdict: TextVerdict | null = null;
        if (language === 'en' && meta.ocrUrl) {
          const sample = await fetchOcrSample(meta.ocrUrl);
          if (sample) {
            ocrVerdict = englishTextVerdict(sample);
            if (!ocrVerdict.english) {
              results.push({
                id,
                status: 'skipped',
                reason: 'language-mismatch-ocr',
                message: `OCR text is not English (${Math.round(ocrVerdict.latinRatio * 100)}% Latin letters)`
              });
              continue;
            }
          }
        }

        const { data: existingRows } = await supabaseAdmin
          .from('seo_books')
          .select('archive_id, lang, category_slug')
          .eq('archive_id', id);

        const rows = existingRows || [];
        const existsInOtherLanguage = rows.some((row) => (row.lang || 'ar') !== language);
        const existsInOtherSection = rows.some(
          (row) => (row.lang || 'ar') === language && row.category_slug !== categorySlug
        );

        if (existsInOtherLanguage && !MULTILANG_UNIQUE) {
          results.push({
            id,
            status: 'skipped',
            reason: 'exists-in-other-language',
            message: 'Book already exists in the other language edition'
          });
          continue;
        }

        if (existsInOtherSection && !ALLOW_SECTION_MOVE) {
          results.push({
            id,
            status: 'skipped',
            reason: 'exists-in-other-section',
            message: 'Book already exists in another section of this language'
          });
          continue;
        }

        let resolution;
        try {
          resolution = await resolveSeoContent({
            title: bookTitle,
            author: meta.author || rawBook?.author || '',
            category: categoryTitle,
            lang: language,
            description: meta.description,
            archiveId: id
          });
        } catch (aiError: any) {
          console.warn(`[Bulk Add] Content generation failed for ${id}:`, aiError?.message);
          results.push({
            id,
            status: 'error',
            reason: 'ai-unavailable',
            message: 'Content generation failed and fallback content is disabled'
          });
          continue;
        }

        const seoContent = resolution.content;
        if (resolution.usedFallback) {
          console.warn(`[Bulk Add] Fallback description used for ${id}: ${resolution.fallbackReason}`);
        }

        const partsCount = Math.max(1, meta.files.length);
        const bookPayload = {
          slug: `${slugify(seoContent.title)}--${id}`,
          title: seoContent.title,
          author: seoContent.author || meta.author || '',
          description: seoContent.description,
          category: categoryTitle,
          category_slug: categorySlug,
          archiveId: id,
          seoTitle: seoContent.seoTitle,
          parts_count: partsCount,
          lang: language,
          is_english_verified:
            language === 'en' &&
            /eng|english/i.test(meta.language) &&
            hasLatinDominance(seoContent.title) &&
            ocrVerdict?.verified === true
        };

        let saveError: any = null;
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            await saveSeoBook(bookPayload as any);
            saveError = null;
            break;
          } catch (err: any) {
            saveError = err;
            if (attempt === 1) await new Promise((r) => setTimeout(r, 1500));
          }
        }

        if (saveError) {
          results.push({ id, status: 'error', reason: 'db-write-failed', message: saveError.message || 'Write failed' });
          continue;
        }

        revalidatePath(`/${categorySlug}`);
        revalidatePath(`/en/${categorySlug}`);
        revalidatePath(`/book/${bookPayload.slug}`);
        revalidatePath(`/en/book/${bookPayload.slug}`);

        await supabaseAdmin
          .from('smart_book_feedback')
          .upsert({
            archive_id: id,
            category_slug: categorySlug,
            status: 'selected',
            lang: language,
            metadata: { original_title: bookTitle }
          }, { onConflict: 'archive_id,category_slug,lang' });

        results.push({
          id,
          status: 'success',
          message: resolution.usedFallback ? 'Added with fallback description' : 'Added',
          usedFallback: resolution.usedFallback,
          fallbackReason: resolution.fallbackReason
        });

        // Pacing keeps Groq's rolling TPM window healthy between sequential adds.
        await new Promise((r) => setTimeout(r, PACE_MS));
      } catch (err: any) {
        console.error(`[Bulk Add Error] Failed adding book ${id}:`, err);
        results.push({ id, status: 'error', reason: 'unexpected', message: err?.message || 'Error processing book' });
      }
    }

    revalidatePath('/sitemap.xml');

    const successCount = results.filter((r) => r.status === 'success').length;
    const skippedCount = results.filter((r) => r.status === 'skipped').length;
    const failedCount = results.filter((r) => r.status === 'error').length;
    const fallbackCount = results.filter((r) => r.usedFallback).length;

    console.log(
      `Bulk Add Complete: Success: ${successCount}, Skipped: ${skippedCount}, Failed: ${failedCount}, ` +
      `Fallback descriptions: ${fallbackCount} (${Date.now() - startTime}ms)`
    );

    return NextResponse.json({ results, successCount, skippedCount, failedCount, fallbackCount });
  } catch (error: any) {
    console.error('Error in bulk book addition API:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
