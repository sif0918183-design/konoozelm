import { getSeoBooks, getCategories, getAuthors } from '@/lib/seo-data';
import { getShortSlug } from '@/lib/slug-utils';
import { getSiteUrl } from '@/lib/utils';
import { CURATED_AUTHORS } from '@/data/curated-authors';

export const revalidate = 21600;

/**
 * A book never changes once it is stored, so its creation date is an honest
 * <lastmod>. Without it Google has no way to tell the three books added this
 * morning from the two thousand that have been listed for months.
 */
function lastmod(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : `\n    <lastmod>${date.toISOString()}</lastmod>`;
}

export async function GET() {
  const BASE_URL = getSiteUrl();

  const [arBooks, arCategories, arAuthors, enBooks, enCategories, enAuthors] = await Promise.all([
    getSeoBooks('ar'),
    getCategories('ar'),
    getAuthors('ar'),
    getSeoBooks('en'),
    getCategories('en'),
    getAuthors('en')
  ]);

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <!-- Arabic Pages -->
  <url>
    <loc>${BASE_URL}</loc>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${BASE_URL}/continue-reading</loc>
    <changefreq>daily</changefreq>
    <priority>0.5</priority>
  </url>
  ${arCategories.map(cat => `
  <url>
    <loc>${BASE_URL}/${cat.slug}</loc>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`).join('')}
  ${Array.from(new Set(CURATED_AUTHORS.map(a => a.slug).concat(arAuthors.map(a => a.slug)))).map(slug => `
  <url>
    <loc>${BASE_URL}/author/${encodeURIComponent(slug)}</loc>
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>`).join('')}
  ${arBooks.map(book => `
  <url>
    <loc>${BASE_URL}/book/${encodeURIComponent(book.new_slug || getShortSlug(book.title, book.archiveId, 'ar'))}</loc>${lastmod(book.created_at)}
    <changefreq>monthly</changefreq>
    <priority>0.6</priority>
  </url>`).join('')}

  <!-- English Pages -->
  <url>
    <loc>${BASE_URL}/en</loc>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${BASE_URL}/en/continue-reading</loc>
    <changefreq>daily</changefreq>
    <priority>0.5</priority>
  </url>
  ${enCategories.map(cat => `
  <url>
    <loc>${BASE_URL}/en/${cat.slug}</loc>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`).join('')}
  ${Array.from(new Set(CURATED_AUTHORS.map(a => a.slug).concat(enAuthors.map(a => a.slug)))).map(slug => `
  <url>
    <loc>${BASE_URL}/en/author/${encodeURIComponent(slug)}</loc>
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>`).join('')}
  ${enBooks.map(book => `
  <url>
    <loc>${BASE_URL}/en/book/${encodeURIComponent(book.new_slug || getShortSlug(book.title, book.archiveId, 'en'))}</loc>${lastmod(book.created_at)}
    <changefreq>monthly</changefreq>
    <priority>0.6</priority>
  </url>`).join('')}
</urlset>`;

  return new Response(sitemap, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
