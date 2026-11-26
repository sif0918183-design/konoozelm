import React, { Fragment } from 'react';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { BookOpen, ChevronLeft } from 'lucide-react';
import { getCategories, getCategoryBySlug, getBooksByCategory } from '@/lib/seo-data';
import { languageAlternates } from '@/lib/alternates';
import SearchStateCleaner from '@/components/SearchStateCleaner';
import BookCard from '@/components/BookCard';
import { translations } from '@/lib/translations';
import SiteHeader from '@/components/SiteHeader';
import ExpandableText from '@/components/ExpandableText';
import { getSiteUrl } from '@/lib/utils';
import { getShortSlug } from '@/lib/slug-utils';
import Footer from '@/components/Footer';
import AdverticaAd from '@/components/AdverticaAd';

export const revalidate = 1800;

interface Props {
  params: { categorySlug: string };
}

// Without this the section pages are dynamic: every crawl re-rendered them and
// answered `no-store`. Listing the sections makes the route ISR, and a section
// added later is rendered on demand and then cached.
export async function generateStaticParams() {
  const categories = await getCategories('en');
  return categories.map((category) => ({ categorySlug: category.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = decodeURIComponent(params.categorySlug);
  const category = await getCategoryBySlug(slug, 'en');
  if (!category) return { title: 'Category not found' };

  const siteUrl = getSiteUrl();

  return {
    title: `${category.title} - Download & Read PDF Books`,
    description: category.description.substring(0, 160),
    alternates: {
      canonical: `${siteUrl}/en/${params.categorySlug}`,
      // Sections are separate rows per edition with unrelated slugs, so there is
      // no alternate to point at: /<english-slug> answered 404 for all of them.
      languages: languageAlternates({
        siteUrl,
        lang: 'en',
        paths: { en: `/en/${params.categorySlug}` }
      }),
    },
  };
}

export default async function EnglishCategoryPage({ params }: Props) {
  const lang = 'en';
  const t = translations[lang];
  const slug = decodeURIComponent(params.categorySlug);
  const category = await getCategoryBySlug(slug, lang);

  if (!category) notFound();

  // Fetch up to 500 books to ensure all books in category are displayed
  const books = await getBooksByCategory(category.slug, category.title, 500, lang);
  const headerCategories = await getCategories(lang).catch(() => []);

  return (
    <div className="min-h-screen bg-transparent font-tajawal" dir="ltr">
      <SearchStateCleaner />
      <SiteHeader lang="en" categories={headerCategories} />

      <header className="relative overflow-hidden bg-primary-900 px-4 pb-10 pt-6 text-white">
        <div className="pointer-events-none absolute inset-0 opacity-10">
          <div className="absolute -left-32 -top-32 h-72 w-72 rounded-full border-4 border-white/20" />
          <div className="absolute -bottom-40 -right-24 h-96 w-96 rounded-full border-4 border-white/20" />
        </div>

        <div className="relative z-10 mx-auto max-w-5xl">
          <nav className="mb-5 flex items-center gap-2 text-xs text-primary-100/70 md:text-sm" aria-label="Breadcrumb">
            <Link href="/en" className="transition-colors hover:text-gold-200">{t.home}</Link>
            <ChevronLeft className="h-3.5 w-3.5" />
            <span className="truncate font-medium text-gold-200">{category.title}</span>
          </nav>

          <div className="flex flex-col items-start gap-3 md:items-center md:text-center">
            <h1 className="font-playfair text-3xl font-bold leading-tight text-white md:text-5xl">
              {category.title}
            </h1>
            <div className="h-px w-16 bg-gold-500/60" />
            <ExpandableText text={category.description} lang="en" className="w-full md:text-center" />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8">
        {/* Top Ad Placement - 3 Ads Row for Desktop */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          <AdverticaAd className="my-0" />
          <AdverticaAd className="my-0 hidden md:flex" />
          <AdverticaAd className="my-0 hidden md:flex" />
        </div>

        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="font-amiri text-lg font-bold text-primary-900 md:text-xl">Books in this section</h2>
          <span className="rounded-full bg-primary-900/5 px-3 py-1 text-xs font-bold text-primary-800">
            {books.length} books
          </span>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4 xl:grid-cols-5">
          {books.map((book, index) => {
            const deterministicSlug = book.new_slug || getShortSlug(book.title, book.archiveId, lang);
            return (
              <Fragment key={book.archiveId}>
                <div className="h-full">
                  <BookCard
                    lang="en"
                    book={{
                      identifier: book.archiveId,
                      title: book.title,
                      author: book.author,
                      previewLink: `https://archive.org/details/${book.archiveId}`,
                      coverImage: `https://archive.org/services/img/${book.archiveId}`,
                    }}
                    initialSeoSlug={deterministicSlug}
                    initialFiles={[
                      {
                        name: book.title,
                        url: `https://archive.org/download/${book.archiveId}/${book.archiveId}.pdf`
                      }
                    ]}
                  />
                </div>
                {(index + 1) % 6 === 0 && (
                  <div className="col-span-full my-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 w-full">
                      <AdverticaAd className="my-0" />
                      <AdverticaAd className="my-0 hidden md:flex" />
                      <AdverticaAd className="my-0 hidden md:flex" />
                    </div>
                  </div>
                )}
              </Fragment>
            );
          })}
        </div>

        {books.length === 0 && (
          <div className="text-center py-20 bg-white rounded-3xl border border-gray-100">
            <BookOpen className="w-16 h-16 text-gray-200 mx-auto mb-4" />
            <p className="text-gray-500 font-bold mb-2">{t.no_books_in_category}</p>
          </div>
        )}

        {/* Bottom Ad Placement - 3 Ads Row for Desktop */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-12">
          <AdverticaAd className="my-0" />
          <AdverticaAd className="my-0 hidden md:flex" />
          <AdverticaAd className="my-0 hidden md:flex" />
        </div>
      </main>
      <Footer lang="en" />
    </div>
  );
}
