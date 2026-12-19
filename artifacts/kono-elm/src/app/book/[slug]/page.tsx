import { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import Link from 'next/link';
import { BookOpen, Download, User, Tag, ChevronRight, Book as BookIcon, Sparkles, Globe, HelpCircle } from 'lucide-react';
import { findCuratedAuthor } from '@/data/curated-authors';
import { getCategories, getBookByArchiveId, getRelatedBooks, getBooksByAuthor, getAuthorBySlug, getBookBySlug, getBookBySuffix, getRecentBooks, saveSeoBook, saveCategory } from '@/lib/seo-data';
import type { StoredBookMeta } from '@/lib/book-meta';
import { cleanSubjects, formatFileSize } from '@/lib/book-details';
import { getBookDetails, getBookFiles, getStoredBookMeta, bookFromStoredMeta } from '@/lib/archive-api';

export const revalidate = 604800; // a stored book does not change
import BookCard from '@/components/BookCard';
import { slugify, getSiteUrl, isAuthorUnknown } from '@/lib/utils';
import { getShortSlug, isNewDeterministicSlug, extractSuffix } from '@/lib/slug-utils';
import { cleanBookTitle } from '@/lib/book-title';
import { languageAlternates } from '@/lib/alternates';
import { translations } from '@/lib/translations';
import SiteHeader from '@/components/SiteHeader';
import { generateBookDescription } from '@/lib/groq';
import BookSchema from '@/components/BookSchema';
import Footer from '@/components/Footer';
import AdverticaAd from '@/components/AdverticaAd';

interface Props {
  params: { slug: string };
}

// A dynamic segment with no generateStaticParams is a fully dynamic route:
// Next answers every request with `no-store` and never stores the page, which
// cost 2.6s per crawl. Prerendering the newest books turns the route into ISR,
// so the remaining ~2800 are rendered once on demand and then served from cache.
// Prerendered at build: the newest books are the ones the crawler meets first.
const PRERENDERED_BOOKS = 120;

export async function generateStaticParams() {
  const books = await getRecentBooks(PRERENDERED_BOOKS, 'ar');
  return books.map((book) => ({
    slug: book.new_slug || getShortSlug(book.title, book.archiveId, 'ar')
  }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  let archiveId: string | undefined;

  // 1. Try to find book by exact slug or suffix
  const decodedSlug = decodeURIComponent(params.slug);
  let seoBook = await getBookBySlug(decodedSlug, 'ar');

  if (!seoBook) {
    const suffix = extractSuffix(decodedSlug);
    if (suffix) {
      seoBook = await getBookBySuffix(suffix, 'ar');
    }
  }

  if (seoBook) {
    archiveId = seoBook.archiveId;
  } else if (decodedSlug.includes('--')) {
    archiveId = decodedSlug.split('--').pop();
  }

  if (!archiveId) return { title: 'Book Not Found' };

  const archiveDetails = await getBookDetails(archiveId);
  if (!seoBook && !archiveDetails) return { title: 'Book Not Found' };

  let title = seoBook?.seoTitle;
  let description = seoBook?.description;

  // If not in database, try to generate using Groq for better SEO metadata
  if (!description && archiveDetails) {
    try {
      // Rendering must not wait on an LLM: two Groq calls per page pushed the
      // render past the Worker CPU budget and Google recorded 503s. Books get
      // their description when the automation adds them; this is the net.
      if (process.env.ON_DEMAND_AI !== '1') throw new Error('on-demand generation disabled');
      const generated = await generateBookDescription(archiveDetails.title, archiveDetails.author || 'غير معروف', 'ar', seoBook?.category, undefined, archiveDetails.description, archiveId);
      title = title || generated.seoTitle;
      description = generated.description;
    } catch (e) {
      title = title || `تحميل كتاب ${archiveDetails.title} PDF وقراءته أونلاين - مكتبة الهدى`;
      description = archiveDetails.description || `قراءة وتحميل كتاب ${archiveDetails.title} للمؤلف ${archiveDetails.author || 'غير معروف'} بصيغة PDF مجاناً.`;
    }
  }

  title = title || `تحميل كتاب ${archiveDetails?.title || 'كتاب'} PDF وقراءته أونلاين - مكتبة الهدى`;

  const authorName = archiveDetails?.author;
  const hasAuthor = !isAuthorUnknown(authorName);

  description = description || (hasAuthor
    ? `قراءة وتحميل كتاب ${archiveDetails?.title} للمؤلف ${authorName} بصيغة PDF مجاناً.`
    : `قراءة وتحميل كتاب ${archiveDetails?.title} بصيغة PDF مجاناً أونلاين.`);

  const siteUrl = getSiteUrl();

  const arIdeal = getShortSlug(title || archiveDetails?.title || '', archiveId, 'ar');
  const canonicalPath = `/book/${encodeURIComponent(seoBook?.new_slug || arIdeal)}`;
  // The English edition has its own slug and may not exist at all, so the
  // alternate is only published when that row is really there.
  const englishEdition = archiveId ? await getBookByArchiveId(archiveId, 'en') : undefined;
  const englishPath = englishEdition
    ? `/en/book/${encodeURIComponent(
        englishEdition.new_slug || getShortSlug(englishEdition.title, englishEdition.archiveId, 'en')
      )}`
    : undefined;

  return {
    title,
    description: description.substring(0, 160),
    alternates: {
      canonical: `${siteUrl}${canonicalPath}`,
      languages: languageAlternates({
        siteUrl,
        lang: 'ar',
        paths: { ar: canonicalPath, en: englishPath }
      }),
    },
    openGraph: {
      title: seoBook?.title || archiveDetails?.title,
      description: description.substring(0, 160),
      type: 'book',
      images: [archiveDetails?.coverImage || ''],
    },
  };
}

export default async function BookPage({ params }: Props) {
  const lang = 'ar';
  const t = translations[lang];
  const decodedSlug = decodeURIComponent(params.slug);

  let seoBook;
  let archiveId: string | null = null;

  // 1. PRIMARY LOOKUP: Precise & Fast
  try {
    seoBook = await getBookBySlug(decodedSlug, lang);

    if (!seoBook) {
      const suffix = extractSuffix(decodedSlug);
      if (suffix) {
        seoBook = await getBookBySuffix(suffix, lang);
      }
    }

    if (seoBook) {
      archiveId = seoBook.archiveId;
    } else if (decodedSlug.includes('--')) {
      // 2. LEGACY FALLBACK: Extract from title--id
      archiveId = decodedSlug.split('--').pop() || null;
      if (archiveId) {
        seoBook = await getBookByArchiveId(archiveId, lang);
      }
    }
  } catch (error) {
    console.error('Lookup Error:', error);
  }

  // 3. REDIRECT CHECK FOR EXISTING BOOKS IN DB
  if (seoBook) {
    const idealSlug = getShortSlug(seoBook.title, seoBook.archiveId, lang);
    const isLegacy = decodedSlug.includes('--') || (seoBook.slug === decodedSlug && seoBook.new_slug && seoBook.new_slug !== decodedSlug);

    // If it's a legacy URL or matches old slug but new exists, migrate and redirect
    if (isLegacy || (decodedSlug !== idealSlug && !isNewDeterministicSlug(decodedSlug))) {
       try {
         console.log(`[JIT] Migrating to new_slug: ${decodedSlug} -> ${idealSlug}`);
         await saveSeoBook({
           ...seoBook,
           new_slug: idealSlug,
           suffix: extractSuffix(idealSlug) || undefined
         });
       } catch (e) {
         console.error('JIT Migration failed:', e);
       }
       permanentRedirect(`/book/${encodeURIComponent(idealSlug)}`);
    }
  } else if (decodedSlug.includes('--')) {
    // Ephemeral on-the-fly generation for books from search results not in DB
    archiveId = decodedSlug.split('--').pop() || null;
  }

  // 5. DATA FETCHING (for normal display or JIT fallback)
  let archiveBook;
  let storedMeta: StoredBookMeta | null = null;
  if (archiveId) {
    // The sweep stores the fields this page renders, so the common path reads a
    // two-kilobyte object instead of parsing the whole archive.org document.
    const stored = await getStoredBookMeta(archiveId);
    storedMeta = stored;
    if (stored) {
      archiveBook = bookFromStoredMeta(stored);
    } else {
      try {
        archiveBook = await getBookDetails(archiveId);
      } catch (error) {
        console.error('Archive Error:', error);
      }
    }
  }

  if (!archiveBook && !seoBook) notFound();

  const rawTitle = seoBook?.title || archiveBook?.title || 'Untitled';
  // Slugs keep the stored title so existing URLs stay stable; only the visible
  // heading drops the archive.org identifier.
  const displayTitle = cleanBookTitle(rawTitle) || rawTitle;
  const finalArchiveId = (seoBook?.archiveId || archiveBook?.identifier || archiveId) as string;

  // Final redirect check for legacy slugs
  const idealSlug = getShortSlug(rawTitle, finalArchiveId, lang);
  if (decodedSlug !== idealSlug && (decodedSlug.includes('--') || !isNewDeterministicSlug(decodedSlug))) {
     permanentRedirect(`/book/${encodeURIComponent(idealSlug)}`);
  }
  const displayAuthor = seoBook?.author || archiveBook?.author || 'غير معروف';
  const hasAuthor = !isAuthorUnknown(displayAuthor);
  const authorSlug = slugify(displayAuthor);
  // Most archive.org "authors" are uploader accounts, and a link to a page that
  // does not exist is worse than no link, so only curated authors get one.
  const curatedAuthor = hasAuthor ? findCuratedAuthor(displayAuthor) : undefined;
  const authorPageExists = Boolean(curatedAuthor);
  const displayCategory = seoBook?.category || '';
  const categorySlug = seoBook?.category_slug || (displayCategory ? slugify(displayCategory) : '');

  // Mandatory content logic (Fallback)
  let displayDescription = seoBook?.description;
  let dynamicSeoTitle = seoBook?.seoTitle;

  if (!displayDescription && archiveBook) {
    try {
      // Rendering must not wait on an LLM: two Groq calls per page pushed the
      // render past the Worker CPU budget and Google recorded 503s. Books get
      // their description when the automation adds them; this is the net.
      if (process.env.ON_DEMAND_AI !== '1') throw new Error('on-demand generation disabled');
      const generated = await generateBookDescription(displayTitle, displayAuthor, 'ar', displayCategory, undefined, archiveBook.description, finalArchiveId);
      displayDescription = generated.description;
      dynamicSeoTitle = generated.seoTitle;
    } catch (e) {
      displayDescription = hasAuthor
        ? `يعتبر كتاب ${displayTitle} من الكتب القيمة والمهمة في بابه، حيث يقدم المؤلف ${displayAuthor} رؤية علمية ومنهجية متميزة. يهدف هذا الكتاب إلى تيسير الوصول للمعلومات الدقيقة لطلبة العلم والباحثين. يمكنك الآن تحميل نسخة PDF عالية الجودة أو القراءة مباشرة عبر متصفحك من خلال مكتبتنا الإلكترونية الشاملة.`
        : `يعتبر كتاب ${displayTitle} من الكتب القيمة والمهمة في بابه، حيث يقدم رؤية علمية ومنهجية متميزة. يهدف هذا الكتاب إلى تيسير الوصول للمعلومات الدقيقة لطلبة العلم والباحثين. يمكنك الآن تحميل نسخة PDF عالية الجودة أو القراءة مباشرة عبر متصفحك من خلال مكتبتنا الإلكترونية الشاملة.`;
    }
  }

  // Internal Links - Restricted to same category as requested
  // Ranked, not "the first twelve in the category": same author, then shared
  // subject words, then the rest of the section.
  const relatedBooks = await getRelatedBooks(
    { archiveId: finalArchiveId, title: displayTitle, author: displayAuthor, categorySlug },
    6,
    'ar'
  );

  const bookFiles = archiveBook?.files?.length ? archiveBook.files : await getBookFiles(finalArchiveId);
  const primaryFile =
    (bookFiles || []).find((file) => /\.pdf$/i.test(String(file.name || ''))) || (bookFiles || [])[0];
  const fileSize = formatFileSize(primaryFile?.size);
  const subjectLabels = cleanSubjects(storedMeta?.subjects);
  // Only the facts the archive actually carries: a third of the catalogue has a
  // publisher and half a date, so rows appear per book rather than as blanks.
  const detailRows = [
    storedMeta?.publisher
      ? { label: 'الناشر', value: storedMeta.publisher }
      : null,
    storedMeta?.publishedDate
      ? { label: 'سنة النشر', value: storedMeta.publishedDate }
      : null,
    storedMeta?.pageCount
      ? { label: 'عدد الصفحات', value: String(storedMeta.pageCount) }
      : null,
    storedMeta?.volume
      ? { label: 'الأجزاء', value: storedMeta.volume }
      : null,
    primaryFile
      ? { label: 'الصيغة والحجم', value: fileSize ? `PDF · ${fileSize}` : 'PDF' }
      : null,
    subjectLabels.length
      ? { label: 'الموضوعات', value: subjectLabels.join(' · ') }
      : null
  ].filter(Boolean) as { label: string; value: string }[];

  const headerCategories = await getCategories(lang).catch(() => []);

  // Generate FAQ items
  const faqItems = [
    {
      question: `ما هو كتاب ${displayTitle}؟`,
      answer: hasAuthor
        ? `كتاب ${displayTitle} هو من مؤلفات ${displayAuthor} في تصنيف ${displayCategory}. يعتبر من الكتب القيمة التي توفر معرفة عميقة في مجاله.`
        : `كتاب ${displayTitle} هو كتاب قيم في تصنيف ${displayCategory}. يوفر الكتاب معرفة عميقة في مجاله ويسهل الوصول للمعلومات للباحثين.`
    },
    {
      question: `كيف يمكنني تحميل كتاب ${displayTitle} PDF؟`,
      answer: `يمكنك تحميل كتاب ${displayTitle} بصيغة PDF مباشرة من خلال هذه الصفحة عبر الضغط على زر التحميل، كما يمكنك قراءته أونلاين مجاناً.`
    },
    {
      question: `هل قراءة كتاب ${displayTitle} مجانية؟`,
      answer: `نعم، مكتبة الهدى توفر إمكانية قراءة وتحميل كتاب ${displayTitle} وجميع كتبها ومخطوطاتها الإسلامية مجاناً لجميع الباحثين وطلاب العلم.`
    }
  ];

  const siteUrl = getSiteUrl();

  const breadcrumbs = [
    { name: t.home, item: `${siteUrl}/` },
    ...(displayCategory ? [{ name: displayCategory, item: `${siteUrl}/${categorySlug}` }] : []),
    { name: displayTitle, item: `${siteUrl}/book/${encodeURIComponent(idealSlug)}` }
  ];

  return (
    <div className="min-h-screen bg-[#fcfcf8] font-tajawal" dir="rtl">
      <BookSchema
        book={{
          title: dynamicSeoTitle || displayTitle,
          author: displayAuthor,
          description: displayDescription || '',
          image: archiveBook?.coverImage,
          url: `${siteUrl}/book/${encodeURIComponent(idealSlug)}`,
          category: displayCategory,
          categoryUrl: `${siteUrl}/${categorySlug}`
        }}
        breadcrumbs={breadcrumbs}
        faq={faqItems}
        lang="ar"
      />
      <SiteHeader lang="ar" categories={headerCategories} />

      <header className="relative overflow-hidden bg-primary-900 px-4 pb-10 pt-6 text-white">
        <div className="pointer-events-none absolute inset-0 opacity-10">
          <div className="absolute -left-32 -top-32 h-72 w-72 rounded-full border-4 border-white/20" />
          <div className="absolute -bottom-40 -right-24 h-96 w-96 rounded-full border-4 border-white/20" />
        </div>

        <div className="relative z-10 mx-auto max-w-5xl">
          <nav className="mb-4 flex flex-wrap items-center gap-2 text-xs text-primary-100/70 md:text-sm" aria-label="Breadcrumb">
            <Link href="/" className="transition-colors hover:text-gold-200">{t.home}</Link>
            <ChevronRight className="h-3.5 w-3.5" />
            {displayCategory && (
              <>
                <Link href={`/${categorySlug}`} className="transition-colors hover:text-gold-200">{displayCategory}</Link>
                <ChevronRight className="h-3.5 w-3.5" />
              </>
            )}
            <span className="truncate font-medium text-gold-200" aria-current="page">{displayTitle}</span>
          </nav>

          <h1 className="font-amiri text-2xl font-bold leading-tight text-white md:text-4xl">
            {displayTitle}
          </h1>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs md:text-sm">
            {hasAuthor && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-gold-100 ring-1 ring-white/10">
                <User className="h-3.5 w-3.5" />
                {displayAuthor}
              </span>
            )}
            {displayCategory && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-gold-100 ring-1 ring-white/10">
                <Tag className="h-3.5 w-3.5" />
                {displayCategory}
              </span>
            )}
            {seoBook?.parts_count && seoBook.parts_count > 1 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-gold-100 ring-1 ring-white/10">
                <BookIcon className="h-3.5 w-3.5" />
                {seoBook.parts_count} {lang === 'ar' ? 'أجزاء' : 'parts'}
              </span>
            ) : null}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8">
        <article className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 p-8">

            {/* Right: Book Cover & Quick Info */}
            <aside className="md:col-span-1 space-y-6">
              <div className="aspect-[3/4] bg-gray-100 rounded-2xl overflow-hidden relative shadow-md border border-gray-100">
                {finalArchiveId ? (
                  <img
                    src={`/thumb/${finalArchiveId}?w=800`}
                    alt={displayTitle}
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-primary-50">
                    <BookIcon className="w-20 h-20 text-primary-200" />
                  </div>
                )}
              </div>

              {archiveBook && (
                <BookCard
                  book={archiveBook}
                  initialFiles={bookFiles}
                  initialSeoSlug={seoBook?.slug}
                  compact
                />
              )}

              <div className="space-y-4">
                {hasAuthor && authorPageExists && (
                  <Link href={`/author/${encodeURIComponent(curatedAuthor?.slug || authorSlug)}`} className="flex items-center gap-3 p-4 bg-gray-50 rounded-xl hover:bg-gold-50 transition-colors">
                    <User className="w-5 h-5 text-gold-600" />
                    <div>
                      <p className="text-xs text-gray-400">{t.author}</p>
                      <p className="font-bold text-gray-900">{displayAuthor}</p>
                    </div>
                  </Link>
                )}
                {hasAuthor && !authorPageExists && (
                  <div className="flex items-center gap-3 p-4 bg-gray-50 rounded-xl">
                    <User className="w-5 h-5 text-gold-600" />
                    <div>
                      <p className="text-xs text-gray-400">{t.author}</p>
                      <p className="font-bold text-gray-900">{displayAuthor}</p>
                    </div>
                  </div>
                )}
                <Link href={`/${categorySlug}`} className="flex items-center gap-3 p-4 bg-gray-50 rounded-xl hover:bg-gold-50 transition-colors">
                  <Tag className="w-5 h-5 text-gold-600" />
                  <div>
                    <p className="text-xs text-gray-400">{t.category}</p>
                    <p className="font-bold text-gray-900">{displayCategory}</p>
                  </div>
                </Link>
                {seoBook?.parts_count && seoBook.parts_count > 1 && (
                  <div className="flex items-center gap-3 p-4 bg-gray-50 rounded-xl">
                    <BookIcon className="w-5 h-5 text-gold-600" />
                    <div>
                      <p className="text-xs text-gray-400">{t.parts}</p>
                      <p className="font-bold text-gray-900">{seoBook.parts_count}</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Desktop-only sidebar ad slot placed directly under category info */}
              <AdverticaAd className="hidden md:flex my-4" />

              {/* Vertical Stacked Sidebar Ad Placement */}
              <div className="space-y-4 mt-6">
                <AdverticaAd />
                <AdverticaAd />
              </div>
            </aside>

            {/* Left: Description & Actions */}
            <div className="md:col-span-2 space-y-8">
              <section className="prose prose-lg max-w-none">
                <h2 className="text-2xl font-bold text-gray-900 mb-4 border-r-4 border-gold-500 pr-4">{lang === 'ar' ? 'نبذة عن الكتاب' : 'About the Book'}</h2>
                <div className="text-gray-700 leading-relaxed whitespace-pre-wrap">
                  {displayDescription}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-6">
                  <AdverticaAd className="my-0" />
                  <AdverticaAd className="my-0 hidden sm:flex" />
                </div>
              </section>

              {detailRows.length >= 2 && (
                <section className="pt-8 border-t border-gray-100">
                  <h2 className="text-2xl font-bold text-gray-900 mb-4">{'بطاقة الكتاب'}</h2>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {detailRows.map((row) => (
                      <div
                        key={row.label}
                        className="flex items-baseline justify-between gap-3 rounded-xl bg-gray-50 px-4 py-3"
                      >
                        <dt className="text-sm text-gray-500">{row.label}</dt>
                        <dd className="font-semibold text-gray-900 text-right break-words">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}

              {/* The scanned opening: unique text, and the only part of this page
                  a search engine cannot find on a thousand sibling pages. */}
              {storedMeta?.excerpt ? (
                <section className="pt-8 border-t border-gray-100">
                  <h2 className="text-2xl font-bold text-gray-900 mb-4">{'من نص الكتاب'}</h2>
                  <blockquote className="rounded-xl bg-primary-50/40 py-5 px-5 text-lg leading-loose text-gray-800 border-r-4 border-gold-500">
                    {storedMeta.excerpt}
                    <span className="text-gray-400"> …</span>
                  </blockquote>
                  <p className="mt-3 text-sm text-gray-500">
                    {'مقتطف من النسخة الممسوحة ضوئيًا'}
                    {' · '}
                    <a
                      href={`https://archive.org/details/${finalArchiveId}`}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="text-primary-800 underline decoration-primary-300 underline-offset-2 hover:text-primary-900"
                    >
                      {'تابع القراءة على archive.org'}
                    </a>
                  </p>
                </section>
              ) : null}

              {/* FAQ Section */}
              <section className="pt-12 border-t border-gray-100">
                <h2 className="text-2xl font-bold text-gray-900 mb-6 flex items-center gap-2">
                  <HelpCircle className="w-6 h-6 text-gold-500" />
                  {lang === 'ar' ? 'الأسئلة الشائعة حول الكتاب' : 'Frequently Asked Questions'}
                </h2>
                <div className="space-y-4">
                  {faqItems.map((item, idx) => (
                    <div key={idx} className="bg-gray-50 rounded-2xl p-6 border border-gray-100">
                      <h3 className="text-lg font-bold text-primary-900 mb-2">{item.question}</h3>
                      <p className="text-gray-700 leading-relaxed">{item.answer}</p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Mid-content Multi Ad Placement */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-8">
                <AdverticaAd className="my-0" />
                <AdverticaAd className="my-0 hidden sm:flex" />
              </div>

              {/* Internal Linking: Related Content */}
              {relatedBooks.length > 0 && (
                <section className="pt-12 border-t border-gray-100">
                  <h3 className="text-xl font-bold text-gray-900 mb-6 flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-gold-500" />
                    {lang === 'ar' ? 'كتب ذات صلة' : 'You May Also Like'}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {relatedBooks.map(book => (
                      <Link
                        key={book.archiveId}
                        href={`/book/${encodeURIComponent(getShortSlug(book.title, book.archiveId, lang))}`}
                        className="group p-4 bg-gray-50 rounded-2xl hover:bg-white hover:shadow-md border border-transparent hover:border-gold-200 transition-all flex items-center gap-4"
                      >
                        <div className="w-12 h-16 bg-white rounded-lg overflow-hidden border border-gray-100 flex-shrink-0">
                          <img
                            src={`/thumb/${book.archiveId}?w=160`}
                            alt={book.title}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="font-bold text-gray-900 group-hover:text-primary-900 transition-colors line-clamp-4 break-words leading-snug" title={book.title}>
                            {book.title}
                          </h4>
                          {!isAuthorUnknown(book.author) && (
                            <p className="text-xs text-gray-500 truncate">{book.author}</p>
                          )}
                        </div>
                      </Link>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-8">
                    <AdverticaAd className="my-0" />
                    <AdverticaAd className="my-0 hidden sm:flex" />
                  </div>
                </section>
              )}
            </div>

          </div>
        </article>
      </main>
      <Footer lang="ar" />
    </div>
  );
}
