import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { checkAuth } from '@/lib/admin-auth';
import {
  getSeoBooks,
  getSeoBookIds,
  getCategoryBookSummaries,
  saveSeoBook,
  getBookByArchiveId,
  deleteSeoBook,
  getTotalBookCount,
  getCategoryBookCounts,
  getSeoBooksAfter
} from '@/lib/seo-data';

export const dynamic = 'force-dynamic';

// Hard ceiling for the unbounded list; the Worker cannot serialise the whole
// table inside its memory budget.
const ADMIN_LIST_LIMIT = 200;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const archiveId = searchParams.get('archiveId');

  if (archiveId) {
    try {
      const book = await getBookByArchiveId(archiveId);
      return NextResponse.json(book || null);
    } catch (error: any) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  if (!checkAuth()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const lang = searchParams.get('lang') || 'ar';
  const categorySlug = searchParams.get('categorySlug');
  const counts = searchParams.get('counts');
  const idsOnly = searchParams.get('ids');
  const after = searchParams.get('after');

  try {
    // Cursor page for the metadata sweep: identifiers only, ordered by id.
    if (after !== null) {
      const limit = Number(searchParams.get('limit') || 200);
      return NextResponse.json(await getSeoBooksAfter(Number(after) || 0, limit));
    }

    if (counts) {
      const [total, catCounts] = await Promise.all([
        getTotalBookCount(lang),
        getCategoryBookCounts(lang)
      ]);
      return NextResponse.json({ total, categoryCounts: catCounts });
    }

    // The panel only needs the set of identifiers that already exist; sending
    // every row with its description built a multi-megabyte response per visit.
    if (idsOnly) {
      return NextResponse.json({ ids: await getSeoBookIds(lang) });
    }

    if (categorySlug) {
      const books = await getCategoryBookSummaries(categorySlug, lang, 500);
      return NextResponse.json(books);
    }

    const books = await getSeoBooks(lang, ADMIN_LIST_LIMIT);
    return NextResponse.json(books || []);
  } catch (error: any) {
    console.error('Error in GET /api/admin/books:', error);
    return NextResponse.json({ error: error.message || 'حدث خطأ أثناء جلب الكتب' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  if (!checkAuth()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const archiveId = searchParams.get('archiveId');
  const lang = searchParams.get('lang') || undefined;

  if (!archiveId) return NextResponse.json({ error: 'Archive ID required' }, { status: 400 });

  try {
    // Get book info before deletion for revalidation
    const book = await getBookByArchiveId(archiveId, lang);

    await deleteSeoBook(archiveId, lang);

    // Revalidate paths if book existed
    if (book) {
        if (book.category_slug) {
            revalidatePath(`/${book.category_slug}`);
            revalidatePath(`/en/${book.category_slug}`);
        }
        if (book.slug) {
            revalidatePath(`/book/${book.slug}`);
            revalidatePath(`/en/book/${book.slug}`);
        }
        revalidatePath('/sitemap.xml');
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Error in DELETE /api/admin/books:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!checkAuth()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const book = await request.json();
    await saveSeoBook(book);

    // On-demand revalidation
    if (book.category_slug) {
      revalidatePath(`/${book.category_slug}`);
      revalidatePath(`/en/${book.category_slug}`);
    }
    if (book.slug) {
      revalidatePath(`/book/${book.slug}`);
      revalidatePath(`/en/book/${book.slug}`);
    }
    revalidatePath('/sitemap.xml');

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Error in POST /api/admin/books:', error);
    return NextResponse.json({ error: error.message || 'فشل حفظ الكتاب - تأكد من إعداد Supabase' }, { status: 500 });
  }
}
