import { generateEnhancedSeoContent } from './ai-content';
import type { SeoContent } from './ai-content';

export interface SeoContentRequest {
  title: string;
  author: string;
  category: string;
  lang: 'ar' | 'en';
  description?: string;
  archiveId?: string;
}

export interface SeoContentResolution {
  content: SeoContent;
  usedFallback: boolean;
  fallbackReason?: string;
}

const MIN_DESCRIPTION_LENGTH = 40;

/** Fallback descriptions are enabled unless ALLOW_FALLBACK_CONTENT=false. */
export function fallbackContentEnabled(): boolean {
  return (process.env.ALLOW_FALLBACK_CONTENT || 'true').trim().toLowerCase() !== 'false';
}

/**
 * Deterministic, factual copy used when the AI providers are unavailable.
 * It only states what the catalogue itself knows, so it stays truthful.
 */
export function buildFallbackSeoContent(
  title: string,
  author: string,
  category: string,
  lang: 'ar' | 'en'
): SeoContent {
  if (lang === 'en') {
    return {
      title,
      author,
      seoTitle: `${title}${author ? ` - ${author}` : ''} PDF`,
      description:
        `${title}${author ? ` by ${author}` : ''} is available in the ${category} section of the library. ` +
        `The uploaded copy is a complete Archive.org item, ready to read online or download as PDF.`
    };
  }

  return {
    title,
    author,
    seoTitle: `تحميل كتاب ${title}${author ? ` - ${author}` : ''} PDF`,
    description:
      `كتاب «${title}»${author ? ` للمؤلف ${author}` : ''}، أضيف حديثاً إلى قسم ${category}. ` +
      `النسخة المرفوعة نسخة كاملة من Archive.org، متاحة للقراءة أونلاين أو للتحميل بصيغة PDF.`
  };
}

/**
 * Generates the SEO content for a book and falls back to deterministic copy when
 * every AI provider fails (quota, outage, bad key). The caller learns whether
 * the fallback was used so it can be reported.
 */
export async function resolveSeoContent(request: SeoContentRequest): Promise<SeoContentResolution> {
  const { title, author, category, lang, description, archiveId } = request;

  try {
    const content = await generateEnhancedSeoContent(
      title,
      author,
      category,
      title,
      lang,
      description,
      archiveId
    );

    if (!content?.description || content.description.trim().length < MIN_DESCRIPTION_LENGTH) {
      throw new Error('AI returned an empty description');
    }

    return { content, usedFallback: false };
  } catch (error: any) {
    if (!fallbackContentEnabled()) throw error;

    return {
      content: buildFallbackSeoContent(title, author, category, lang),
      usedFallback: true,
      fallbackReason: error?.message || String(error)
    };
  }
}
