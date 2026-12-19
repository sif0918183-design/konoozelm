import { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import Link from 'next/link';
import { BookOpen, User, Tag, ChevronLeft, Book as BookIcon, Sparkles, Globe, HelpCircle } from 'lucide-react';
import { findCuratedAuthor } from '@/data/curated-authors';
import { getCategories, getBookByArchiveId, getRelatedBooks, getBooksByAuthor, getBookBySlug, getBookBySuffix, getRecentBooks, saveSeoBook, saveCategory } from '@/lib/seo-data';
import type { StoredBookMeta } from '@/lib/book-meta';
import { cleanSubjects, formatFileSize } from '@/lib/book-details';
import { getBookDetails, getBookFiles, getStoredBookMeta, bookFromStoredMeta } from '@/lib/archive-api';
import BookCard from '@/components/BookCard';

export const revalidate = 604800; // a stored book does not change
import { generateEnglishSlug, getSiteUrl, isAuthorUnknown } from '@/lib/utils';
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

// See the Arabic page: prerendering a few paths is what makes this route ISR
// instead of dynamic, and ISR is what the incremental cache can store.
// Prerendered at build: the newest books are the ones the crawler meets first.
const PRERENDERED_BOOKS = 120;

export async function generateStaticParams() {
  const books = await getRecentBooks(PRERENDERED_BOOKS, 'en');
  return books.map((book) => ({
    slug: book.new_slug || getShortSlug(book.title, book.archiveId, 'en')
  }));
}

const cleanDescription = (description: string) => {
  if (!description) return '';
  // Remove common "Unknown Author" prefixes in English
  const prefixes = [
    /^The book (.*?) is written by Unknown/i,
    /^The book (.*?) is written by غير معروف/i,
    /^The book (.*?) by Unknown/i,
    /^Author Unknown provides/i
  ];

  let cleaned = description;
  // If it starts with "The book [Title] is written by Unknown", try to replace it
  cleaned = cleaned.replace(/^The book (.*?) is written by (Unknown|غير معروف)\.?/i, 'The book $1 is a valuable work.');
  cleaned = cleaned.replace(/^The book (.*?) by (Unknown|غير معروف) is/i, 'The book $1 is');

  return cleaned;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  let archiveId: string | undefined;

  // 1. Try by exact slug or suffix
  const decodedSlug = decodeURIComponent(params.slug);
  let seoBook = await getBookBySlug(decodedSlug, 'en');

  if (!seoBook) {
    const suffix = extractSuffix(decodedSlug);
    if (suffix) {
      seoBook = await getBookBySuffix(suffix, 'en');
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
      const generated = await generateBookDescription(archiveDetails.title, archiveDetails.author || 'Unknown', 'en', seoBook?.category, undefined, archiveDetails.description, archiveId);
      title = title || generated.seoTitle;
      description = generated.description;
    } catch (e) {
      title = title || `Download ${archiveDetails.title} PDF - Read Online - Huda Library`;
      description = archiveDetails.description || `Read and download ${archiveDetails.title} by ${archiveDetails.author || 'Unknown'} in PDF format for free.`;
    }
  }

  title = title || `Download ${archiveDetails?.title || 'Book'} PDF - Read Online - Huda Library`;

  const authorName = archiveDetails?.author;
  const hasAuthor = !isAuthorUnknown(authorName);

  description = description || (hasAuthor
    ? `Read and download ${archiveDetails?.title} by ${authorName} in PDF format for free.`
    : `Read and download ${archiveDetails?.title} in PDF format for free online.`);

  const siteUrl = getSiteUrl();

  const enIdeal = getShortSlug(title || archiveDetails?.title || '', archiveId, 'en');
  const canonicalPath = `/en/book/${encodeURIComponent(seoBook?.new_slug || enIdeal)}`;
  // The Arabic edition has its own slug and may not exist at all, so the
  // alternate is only published when that row is really there.
  const arabicEdition = archiveId ? await getBookByArchiveId(archiveId, 'ar') : undefined;
  const arabicPath = arabicEdition
    ? `/book/${encodeURIComponent(
        arabicEdition.new_slug || getShortSlug(arabicEdition.title, arabicEdition.archiveId, 'ar')
      )}`
    : undefined;

  return {
    title,
    description: description.substring(0, 160),
    alternates: {
      canonical: `${siteUrl}${canonicalPath}`,
      languages: languageAlternates({
        siteUrl,
        lang: 'en',
        paths: { ar: arabicPath, en: canonicalPath }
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

export default async function EnglishBookPage({ params }: Props) {
  const lang = 'en';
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

    if (isLegacy || (decodedSlug !== idealSlug && !isNewDeterministicSlug(decodedSlug))) {
       try {
         console.log(`[JIT-EN] Migrating to new_slug: ${decodedSlug} -> ${idealSlug}`);
         await saveSeoBook({
           ...seoBook,
           new_slug: idealSlug,
           suffix: extractSuffix(idealSlug) || undefined
         });
       } catch (e) {
         console.error('JIT Migration failed:', e);
       }
       permanentRedirect(`/en/book/${encodeURIComponent(idealSlug)}`);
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
  const displayTitle = cleanBookTitle(rawTitle) || rawTitle;
  const finalArchiveId = (seoBook?.archiveId || archiveBook?.identifier || archiveId) as string;

  // Final redirect check for legacy slugs
  const idealSlug = getShortSlug(rawTitle, finalArchiveId, lang);
  if (decodedSlug !== idealSlug && (decodedSlug.includes('--') || !isNewDeterministicSlug(decodedSlug))) {
     permanentRedirect(`/en/book/${encodeURIComponent(idealSlug)}`);
  }
  const displayAuthor = seoBook?.author || archiveBook?.author || 'Unknown';
  const hasAuthor = !isAuthorUnknown(displayAuthor);
  const authorSlug = generateEnglishSlug(displayAuthor);
  const curatedAuthor = hasAuthor ? findCuratedAuthor(displayAuthor) : undefined;
  const authorPageExists = Boolean(curatedAuthor);
  const displayCategory = seoBook?.category || '';
  const categorySlug = seoBook?.category_slug || (displayCategory ? generateEnglishSlug(displayCategory) : '');

  let displayDescription = seoBook?.description ? cleanDescription(seoBook.description) : undefined;
  let dynamicSeoTitle = seoBook?.seoTitle;

  if (!displayDescription && archiveBook) {
    try {
      // Rendering must not wait on an LLM: two Groq calls per page pushed the
      // render past the Worker CPU budget and Google recorded 503s. Books get
      // their description when the automation adds them; this is the net.
      if (process.env.ON_DEMAND_AI !== '1') throw new Error('on-demand generation disabled');
      const generated = await generateBookDescription(displayTitle, displayAuthor, 'en', displayCategory, undefined, archiveBook.description, finalArchiveId);
      displayDescription = generated.description;
      dynamicSeoTitle = generated.seoTitle;
    } catch (e) {
      displayDescription = hasAuthor
        ? `The book ${displayTitle} is one of the valuable and important works in its field. Author ${displayAuthor} provides a distinguished scientific and methodological vision. This book aims to facilitate access to accurate information for students of knowledge and researchers. You can now download a high-quality PDF version or read directly through your browser through our comprehensive electronic library.`
        : `The book ${displayTitle} is one of the valuable and important works in its field. It provides a distinguished scientific and methodological vision. This book aims to facilitate access to accurate information for students of knowledge and researchers. You can now download a high-quality PDF version or read directly through your browser through our comprehensive electronic library.`;
    }
  }

  // Internal Links - Restricted to same category as requested
  // Ranked, not "the first twelve in the category": same author, then shared
  // subject words, then the rest of the section.
  const relatedBooks = await getRelatedBooks(
    { archiveId: finalArchiveId, title: displayTitle, author: displayAuthor, categorySlug },
    6,
    'en'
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
      ? { label: 'Publisher', value: storedMeta.publisher }
      : null,
    storedMeta?.publishedDate
      ? { label: 'Published', value: storedMeta.publishedDate }
      : null,
    storedMeta?.pageCount
      ? { label: 'Pages', value: String(storedMeta.pageCount) }
      : null,
    storedMeta?.volume
      ? { label: 'Volumes', value: storedMeta.volume }
      : null,
    primaryFile
      ? { label: 'Format and size', value: fileSize ? `PDF · ${fileSize}` : 'PDF' }
      : null,
    subjectLabels.length
      ? { label: 'Subjects', value: subjectLabels.join(' · ') }
      : null
  ].filter(Boolean) as { label: string; value: string }[];

  const headerCategories = await getCategories(lang).catch(() => []);

  // Generate FAQ items
  const faqItems = [
    {
      question: `What is the book ${displayTitle}?`,
      answer: hasAuthor
        ? `The book ${displayTitle} is written by ${displayAuthor} and is categorized under ${displayCategory}. It is considered a valuable resource in its field.`
        : `The book ${displayTitle} is categorized under ${displayCategory}. It is considered a valuable resource in its field providing deep knowledge for researchers.`
    },
    {
      question: `How can I download ${displayTitle} PDF?`,
      answer: `You can download ${displayTitle} in PDF format directly from this page by clicking the download button. You can also read it online for free.`
    },
    {
      question: `Is it free to read ${displayTitle}?`,
      answer: `Yes, Huda Library provides free access to read and download ${displayTitle} and all its Islamic books and manuscripts for researchers and students.`
    }
  ];

  const siteUrl = getSiteUrl();

  const breadcrumbs = [
    { name: t.home, item: `${siteUrl}/en` },
    ...(displayCategory ? [{ name: displayCategory, item: `${siteUrl}/en/${categorySlug}` }] : []),
    { name: displayTitle, item: `${siteUrl}/en/book/${encodeURIComponent(idealSlug)}` }
  ];

  return (
    <div className="min-h-screen bg-[#fcfcf8] font-tajawal" dir="ltr">
      <BookSchema
        book={{
          title: dynamicSeoTitle || displayTitle,
          author: displayAuthor,
          description: displayDescription || '',
          image: archiveBook?.coverImage,
          url: `${siteUrl}/en/book/${encodeURIComponent(idealSlug)}`,
          category: displayCategory,
          categoryUrl: `${siteUrl}/en/${categorySlug}`
        }}
        breadcrumbs={breadcrumbs}
        faq={faqItems}
        lang="en"
      />
      <SiteHeader lang="en" categories={headerCategories} />

      <header className="relative overflow-hidden bg-primary-900 px-4 pb-10 pt-6 text-white">
        <div className="pointer-events-none absolute inset-0 opacity-10">
          <div className="absolute -left-32 -top-32 h-72 w-72 rounded-full border-4 border-white/20" />
          <div className="absolute -bottom-40 -right-24 h-96 w-96 rounded-full border-4 border-white/20" />
        </div>

        <div className="relative z-10 mx-auto max-w-5xl">
          <nav className="mb-4 flex flex-wrap items-center gap-2 text-xs text-primary-100/70 md:text-sm" aria-label="Breadcrumb">
            <Link href="/en" className="transition-colors hover:text-gold-200">{t.home}</Link>
            <ChevronLeft className="h-3.5 w-3.5" />
            {displayCategory && (
              <>
                <Link href={`/en/${categorySlug}`} className="transition-colors hover:text-gold-200">{displayCategory}</Link>
                <ChevronLeft className="h-3.5 w-3.5" />
              </>
            )}
            <span className="truncate font-medium text-gold-200" aria-current="page">{displayTitle}</span>
          </nav>

          <h1 className="font-playfair text-2xl font-bold leading-tight text-white md:text-4xl">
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
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8">
        <article className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 p-8">

            {/* Book Cover & Quick Info */}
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
                  lang="en"
                  initialFiles={bookFiles}
                  initialSeoSlug={seoBook?.slug}
                  compact
                />
              )}

              <div className="space-y-4">
                {hasAuthor && authorPageExists && (
                  <Link href={`/en/author/${encodeURIComponent(curatedAuthor?.slug || authorSlug)}`} className="flex items-center gap-3 p-4 bg-gray-50 rounded-xl hover:bg-gold-50 transition-colors">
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
                <Link href={`/en/${categorySlug}`} className="flex items-center gap-3 p-4 bg-gray-50 rounded-xl hover:bg-gold-50 transition-colors">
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

            {/* Description & Actions */}
            <div className="md:col-span-2 space-y-8">
              <section className="prose prose-lg max-w-none">
                <h2 className="text-2xl font-bold text-gray-900 mb-4 border-l-4 border-gold-500 pl-4">{lang === 'en' ? 'About the Book' : 'نبذة عن الكتاب'}</h2>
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
                  <h2 className="text-2xl font-bold text-gray-900 mb-4">{'Book Details'}</h2>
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
                  <h2 className="text-2xl font-bold text-gray-900 mb-4">{'From the Book'}</h2>
                  <blockquote className="rounded-xl bg-primary-50/40 py-5 px-5 text-lg leading-loose text-gray-800 border-l-4 border-gold-500">
                    {storedMeta.excerpt}
                    <span className="text-gray-400"> …</span>
                  </blockquote>
                  <p className="mt-3 text-sm text-gray-500">
                    {'Excerpt from the scanned edition'}
                    {' · '}
                    <a
                      href={`https://archive.org/details/${finalArchiveId}`}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="text-primary-800 underline decoration-primary-300 underline-offset-2 hover:text-primary-900"
                    >
                      {'Continue reading on archive.org'}
                    </a>
                  </p>
                </section>
              ) : null}

              {/* FAQ Section */}
              <section className="pt-12 border-t border-gray-100">
                <h2 className="text-2xl font-bold text-gray-900 mb-6 flex items-center gap-2">
                  <HelpCircle className="w-6 h-6 text-gold-500" />
                  {lang === 'en' ? 'Frequently Asked Questions' : 'الأسئلة الشائعة حول الكتاب'}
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
                    {lang === 'en' ? 'Related Books' : 'قد يعجبك أيضاً'}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {relatedBooks.map(book => (
                      <Link
                        key={book.archiveId}
                        href={`/en/book/${encodeURIComponent(getShortSlug(book.title, book.archiveId, lang))}`}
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
      <Footer lang="en" />
    </div>
  );
}
