/**
 * hreflang alternates.
 *
 * Every book emitted both languages unconditionally, using the Arabic slug for
 * the English URL and vice versa. Neither URL exists: /en/book/<arabic-slug>
 * answered 404 and /book/<english-slug> answered 404, on every one of the ~2000
 * book pages, and the same held for all 56 sections. Google drops an alternate
 * cluster whose members do not resolve, so the only correct thing to publish is
 * a language entry for editions that actually exist.
 */
export type LibraryLang = 'ar' | 'en';

export interface AlternatesInput {
  siteUrl: string;
  lang: LibraryLang;
  /** Canonical path per language. Omit a language when that edition is absent. */
  paths: Partial<Record<LibraryLang, string | undefined>>;
}

export function languageAlternates({ siteUrl, lang, paths }: AlternatesInput): Record<string, string> {
  const languages: Record<string, string> = {};

  for (const code of ['ar', 'en'] as const) {
    const path = paths[code];
    if (path) languages[code] = `${siteUrl}${path}`;
  }

  const fallback = languages[lang] || languages.ar || languages.en;
  if (fallback) languages['x-default'] = fallback;

  return languages;
}
