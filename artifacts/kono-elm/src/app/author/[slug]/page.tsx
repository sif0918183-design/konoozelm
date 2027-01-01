import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { User, Book as BookIcon, ChevronRight } from 'lucide-react';
import { getAuthorBySlug, getBooksByAuthor, getBooksByAuthors } from '@/lib/seo-data';
import { findCuratedAuthorBySlug } from '@/data/curated-authors';
import SearchStateCleaner from '@/components/SearchStateCleaner';
import { translations } from '@/lib/translations';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import Logo from '@/components/Logo';
import { getSiteUrl } from '@/lib/utils';
import { getShortSlug } from '@/lib/slug-utils';

export const revalidate = 21600;

interface Props {
  params: { slug: string };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const decodedSlug = decodeURIComponent(params.slug);
  const author = findCuratedAuthorBySlug(decodedSlug) || (await getAuthorBySlug(decodedSlug));
  if (!author) return { title: 'المؤلف غير موجود' };

  const siteUrl = getSiteUrl();

  return {
    title: `كتب ومؤلفات ${author.name} - تحميل وقراءة PDF`,
    description: author.bio?.substring(0, 160) || `جميع كتب ومؤلفات ${author.name} متاحة للتحميل والقراءة مجاناً.`,
    alternates: {
      canonical: `${siteUrl}/author/${params.slug}`,
      languages: findCuratedAuthorBySlug(decodedSlug)
        ? { 'ar': `${siteUrl}/author/${params.slug}`, 'x-default': `${siteUrl}/author/${params.slug}` }
        : {
            'ar': `${siteUrl}/author/${params.slug}`,
            'en': `${siteUrl}/en/author/${params.slug}`,
            'x-default': `${siteUrl}/author/${params.slug}`
          },
    },
  };
}

export default async function AuthorPage({ params }: Props) {
  const lang = 'ar';
  const t = translations[lang];
  const decodedSlug = decodeURIComponent(params.slug);
  const curated = findCuratedAuthorBySlug(decodedSlug);
  const author = curated || (await getAuthorBySlug(decodedSlug, lang));

  if (!author) notFound();

  const books = curated
    ? await getBooksByAuthors(curated.authors, 200, lang)
    : await getBooksByAuthor(author.name, 200);

  const siteUrl = getSiteUrl();
  const authorSchema = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: author.name,
    description: author.bio || undefined,
    url: `${siteUrl}/author/${params.slug}`,
    mainEntityOfPage: { '@type': 'WebPage', '@id': `${siteUrl}/author/${params.slug}` }
  };
  const listSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `كتب ${author.name}`,
    numberOfItems: books.length,
    itemListElement: books.slice(0, 50).map((book, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      url: `${siteUrl}/book/${encodeURIComponent(book.new_slug || getShortSlug(book.title, book.archiveId, 'ar'))}`,
      name: book.title
    }))
  };

  return (
    <div className="min-h-screen bg-[#fcfcf8] font-tajawal" dir="rtl">
      <SearchStateCleaner />
      <header className="bg-primary-900 text-white pt-2 pb-20 px-4 relative overflow-hidden">
        <div className="absolute inset-0 opacity-10 pointer-events-none">
          <div className="absolute top-0 left-0 w-64 h-64 border-4 border-white/20 rounded-full -translate-x-1/2 -translate-y-1/2" />
          <div className="absolute bottom-0 right-0 w-96 h-96 border-4 border-white/20 rounded-full translate-x-1/3 translate-y-1/3" />
        </div>

        <LanguageSwitcher light />

        <div className="max-w-4xl mx-auto text-center relative z-10 mt-8 md:mt-4 flex flex-col items-center">
          <Link href="/" className="w-full mb-8 hover:opacity-90 transition-opacity">
            <Logo lang="ar" />
          </Link>

          <div className="w-24 h-1 bg-gold-500/50 mx-auto mb-8 rounded-full" />

          <div className="inline-flex items-center justify-center w-20 h-20 bg-white/10 rounded-full mb-6 backdrop-blur-sm border border-white/10 shadow-inner">
            <User className="w-10 h-10 text-gold-200" />
          </div>
          <h1 className="text-4xl md:text-5xl font-amiri font-bold mb-6 text-gold-200 drop-shadow-sm">
            {author.name}
          </h1>
          {author.bio && (
            <p className="text-lg text-primary-100/90 leading-relaxed max-w-2xl mx-auto font-medium">
              {author.bio}
            </p>
          )}
        </div>
      </header>

      <nav className="max-w-7xl mx-auto px-4 py-4 flex items-center gap-2 text-sm text-gray-500">
        <Link href="/" className="hover:text-primary-900 transition-colors">{t.home}</Link>
        <ChevronRight className="w-4 h-4" />
        <span className="text-gray-900 font-medium">{author.name}</span>
      </nav>

      <main className="max-w-7xl mx-auto px-4 py-12 -mt-8">
        <h2 className="text-2xl font-bold text-gray-900 mb-8 border-r-4 border-gold-500 pr-4">
          {lang === 'ar' ? `مؤلفات ${author.name}` : `Works by ${author.name}`}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {books.map((book) => {
            const bookSlug = book.new_slug || getShortSlug(book.title, book.archiveId, lang);
            return (
              <Link
                key={book.archiveId}
                href={`/book/${encodeURIComponent(bookSlug)}`}
                prefetch={false}
                className="group bg-white rounded-2xl p-6 shadow-sm hover:shadow-xl transition-all border border-gray-100 hover:border-gold-200 flex flex-col h-full"
              >
                <div className="w-12 h-12 bg-primary-50 rounded-xl flex items-center justify-center mb-4 group-hover:bg-gold-50 transition-colors">
                  <BookIcon className="w-6 h-6 text-primary-900 group-hover:text-gold-600" />
                </div>
                <h3 className="font-bold text-gray-900 mb-2 group-hover:text-primary-900 transition-colors line-clamp-2">
                  {book.title}
                </h3>
                <div className="mt-auto flex items-center text-xs font-bold text-gold-600 group-hover:text-gold-700">
                  {t.read_more}
                  <ChevronRight className="w-4 h-4 mr-1 group-hover:translate-x-[-4px] transition-transform" />
                </div>
              </Link>
            );
          })}
        </div>

        {books.length === 0 && (
          <div className="text-center py-20 bg-white rounded-3xl border border-gray-100">
            <User className="w-16 h-16 text-gray-200 mx-auto mb-4" />
            <p className="text-gray-500">{lang === 'ar' ? 'لا توجد كتب مضافة لهذا المؤلف حالياً' : 'No books found for this author yet.'}</p>
          </div>
        )}
      </main>
    </div>
  );
}
