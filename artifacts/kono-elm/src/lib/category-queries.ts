/**
 * Per-section archive.org queries.
 *
 * archive.org answers a category title with loose matches, so a few sections
 * came back almost empty or full of the wrong material. Each override below was
 * measured on the live site by counting the candidates that survive the language,
 * completeness and relevance gates out of 100 fetched:
 *
 *   section                      title   override
 *   arabic-language                2      5   "Arabic grammar Quran"
 *   comparative-religion          95    398   "Islam Christianity Judaism"
 *   new-muslim-guides             16     26   "Islam for beginners"
 *   scholars-biographies          10     32   "Muslim scholars biography"
 *   spirituality-reminders         2     11   "heart purification Islam"
 *   dawah-islamic-education        6    401   "dawah Islam"
 *   seerah-prophetic-biography     8    200   "biography of Prophet Muhammad"
 *   tajweed-qiraat                 0      8   "tajweed Quran recitation"
 *   ibn-taymiyyah-books           29    197   "Ibn Taymiyyah"
 *   ibn-alqayyim-books            22    115   "Ibn al-Qayyim"
 *
 * Sections that are not listed keep their title: for islamic-ethics,
 * children-islamic-books, hadith-methodology, women-in-islam and the fiqh
 * sections the title was already the better query.
 */
const QUERY_OVERRIDES: Record<string, string> = {
  'arabic-language': 'Arabic grammar Quran',
  'comparative-religion': 'Islam Christianity Judaism',
  'new-muslim-guides': 'Islam for beginners',
  'scholars-biographies': 'Muslim scholars biography',
  'spirituality-reminders': 'heart purification Islam',
  'dawah-islamic-education': 'dawah Islam',
  'seerah-prophetic-biography': 'biography of Prophet Muhammad',
  'tajweed-qiraat': 'tajweed Quran recitation',
  'ibn-taymiyyah-books': 'Ibn Taymiyyah',
  'ibn-alqayyim-books': 'Ibn al-Qayyim'
};

export function categorySearchTerm(categorySlug: string | undefined, fallback: string): string {
  if (!categorySlug) return fallback;
  return QUERY_OVERRIDES[categorySlug] || fallback;
}

/**
 * A broad query still ranks the wrong things first: "Ibn Taymiyyah" returns
 * "Dajjal The False Messiah", and the Arabic-language section fills with Quran
 * books because the relevance gate accepts any Islamic item. Sections that name
 * a person, a discipline or a genre therefore require that word to appear.
 */
const SECTION_REQUIREMENTS: Record<string, RegExp> = {
  'arabic-language': /\bgrammar\b|\bnahw\b|\bi'?rab\b|\bsarf\b|\bbalagh|\balfiyya\b|\bajurrumiyya\b|\bmorpholog|\bsyntax\b/i,
  'ibn-taymiyyah-books': /\btaymiyyah\b|\btaqi al-din\b/i,
  'ibn-alqayyim-books': /\bqayyim\b|\bjawziyyah\b/i,
  'tajweed-qiraat': /\btajweed\b|\btajwid\b|\bqira'?at\b|\brecitation\b/i,
  'seerah-prophetic-biography': /\bseerah?\b|\bsirah?\b|\bbiograph|\bprophet\b|\bmuhammad\b/i
};

/**
 * The description is deliberately excluded: almost every Islamic book quotes Ibn
 * Taymiyyah somewhere, so testing it let "Dajjal The False Messiah" into the
 * Ibn Taymiyyah section. Title, author and subject tags describe the book itself.
 */
export function sectionRequirementMatches(
  categorySlug: string | undefined,
  item: { title?: string | null; author?: string | null; subjects?: string[] | string | null }
): boolean {
  if (!categorySlug) return true;
  const requirement = SECTION_REQUIREMENTS[categorySlug];
  if (!requirement) return true;
  const subjects = Array.isArray(item.subjects) ? item.subjects.join(' ') : item.subjects || '';
  const haystack = [item.title, item.author, subjects].filter(Boolean).join(' ');
  return requirement.test(haystack);
}
