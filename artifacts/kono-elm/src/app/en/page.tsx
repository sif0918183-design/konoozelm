import { Metadata } from 'next';
import EnglishHomePage from '@/components/home/EnglishHomePage';
import JsonLd from '@/components/JsonLd';
import { getSiteUrl } from '@/lib/utils';
import { getCategories, getFeaturedBooks } from '@/lib/seo-data';

export const revalidate = 1800;

const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  title: 'Huda Library - Comprehensive Encyclopedia of Islamic Books',
  description: 'A comprehensive encyclopedia of Islamic books, allowing you to read and download thousands of books in PDF format for free with direct links from Archive.org.',
  alternates: {
    canonical: `${siteUrl}/en`,
    languages: {
      'ar': siteUrl,
      'en': `${siteUrl}/en`,
      'x-default': `${siteUrl}/en`,
    },
  },
};

const siteSchema = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'Huda Library',
  alternateName: 'مكتبة الهدى',
  url: `${siteUrl}/en`,
  inLanguage: ['en', 'ar'],
  publisher: {
    '@type': 'Organization',
    name: 'Huda Library',
    url: `${siteUrl}/en`,
    logo: `${siteUrl}/logo-mark.webp`
  }
};

export default async function Home() {
  const [categories, featuredBooks] = await Promise.all([
    getCategories('en'),
    getFeaturedBooks(12, 'en')
  ]);
  return (
    <>
      <JsonLd data={siteSchema} />
      <EnglishHomePage initialCategories={categories} initialFeaturedBooks={featuredBooks} />
    </>
  );
}
