import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Returns the site base URL
 */
export function getSiteUrl(): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) {
    return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, '');
  }
  return 'https://hudalibrary.com';
}

/**
 * Ensures an Archive.org URL uses the direct download domain
 */
export function optimizeArchiveUrl(url: string): string {
  if (!url.includes('archive.org')) return url;

  try {
    const urlObj = new URL(url);
    const pathParts = urlObj.pathname.split('/').filter(Boolean);

    const itemsIndex = pathParts.findIndex(p => p === 'items' || p === 'details' || p === 'download');

    if (itemsIndex !== -1 && pathParts.length > itemsIndex + 1) {
      const identifier = pathParts[itemsIndex + 1];
      if (pathParts.length > itemsIndex + 2) {
        const fileName = pathParts.slice(itemsIndex + 2).join('/');
        return `https://archive.org/download/${identifier}/${fileName}`;
      }
      return `https://archive.org/download/${identifier}`;
    }

    if (url.includes('/download/')) {
      urlObj.hostname = 'archive.org';
      return urlObj.toString();
    }
  } catch (e) {
    console.error('Error optimizing Archive URL:', e);
  }

  return url;
}

/**
 * Formats bytes to human readable string in Arabic
 */
export function formatBytes(bytes: number | string | undefined, decimals = 2) {
  if (!bytes) return 'غير معروف';

  const b = typeof bytes === 'string' ? parseInt(bytes, 10) : bytes;
  if (isNaN(b) || b === 0) return '0 بايت';

  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['بايت', 'كيلوبايت', 'ميجابايت', 'جيجابايت', 'تيرابايت'];

  const i = Math.floor(Math.log(b) / Math.log(k));

  return parseFloat((b / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

/**
 * Professional Category Slug Generator
 * Conforming to: Title (Arabic) -> Title-With-Hyphens
 */
export function generateCategorySlug(title: string): string {
  return title
    .trim()
    .replace(/\s+/g, '-') // Replace spaces with hyphens
    .replace(/-+/g, '-'); // Remove duplicate hyphens
}

/**
 * Robust Arabic slug normalization for items (Books/Authors)
 * Handles tashkeel and variant normalization
 */
export function slugify(text: string): string {
  if (!text) return '';

  return text
    .toString()
    .toLowerCase()
    .replace(/[^\u0600-\u06FFa-z0-9\s-]/g, '') // Keep Arabic chars, letters, numbers, spaces, hyphens
    .replace(/[\u064B-\u065F]/g, '') // Remove Arabic tashkeel
    // Normalize Arabic letters
    .replace(/[أإآ]/g, 'ا')
    .replace(/[ة]/g, 'ه')
    .replace(/[ى]/g, 'ي')
    .replace(/[ؤ]/g, 'و')
    .replace(/[ئ]/g, 'ي')
    .trim()
    .replace(/\s+/g, '-') // Replace spaces with hyphens
    .replace(/-+/g, '-') // Remove duplicate hyphens
    .replace(/^-+|-+$/g, ''); // Trim hyphens
}

/**
 * Professional English Slug Generator
 */
export function generateEnglishSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .trim()
    .replace(/^-+|-+$/g, '');
}

/**
 * Checks if the author's name is "Unknown" or similar variants.
 */
export const isAuthorUnknown = (author?: string) => {
  if (!author) return true;
  const unknownValues = ['غير معروف', 'unknown', 'n/a', 'none', '...', 'مؤلف غير معروف'];
  return unknownValues.includes(author.toLowerCase().trim());
};

/**
 * Safely extracts the year from various formats (string, array, number)
 */
export function normalizeYear(date: any): string | undefined {
  if (!date) return undefined;

  try {
    let dateStr = '';
    if (Array.isArray(date)) {
      dateStr = String(date[0]);
    } else {
      dateStr = String(date);
    }

    const year = dateStr.substring(0, 4);
    return /^\d{4}$/.test(year) ? year : undefined;
  } catch (e) {
    return undefined;
  }
}

/**
 * Fetch with timeout and error handling
 */
export async function safeFetch(url: string, options: RequestInit = {}, timeout = 12000): Promise<Response | null> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    clearTimeout(id);
    return response;
  } catch (error) {
    clearTimeout(id);
    console.error(`Fetch failed for ${url}:`, error);
    return null;
  }
}

/**
 * Archive.org titles often carry a format tag: "[PDF] Daily Azkar & Duas
 * Booklet". It leaks into the AI prompt and the stored title, so it is stripped
 * before anything else looks at the title.
 */
export function cleanBookTitle(title: string): string {
  return title
    .replace(/^\s*[\[(\u3010]\s*(pdf|epub|mobi|djvu|ocr|scan|scanned|audiobook|audio)\s*[\])\u3011]\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}
