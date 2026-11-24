/**
 * Per-section archive.org queries.
 *
 * One query per section caps the pool. Measured with the language, completeness,
 * relevance and section gates applied, the whole of archive.org offered
 * "Adhkar & Supplications" 6 usable books and "Tajweed & Qira'at" 15 — three a
 * day empties those sections in a week. Five short queries per section, merged
 * by identifier, found 157 and 98. The lists are the measured sets, primary
 * first; the same terms are what the admin UI offers as the default search.
 *
 * Measured union sizes (one page of 100 per query):
 *   adhkar-supplications       6 -> 157
 *   spirituality-reminders    13 ->  62
 *   tajweed-qiraat            15 ->  98
 *   hadith-commentaries       26 -> 196
 *   general-fiqh              55 -> 364
 *   الرقائق-والمواعظ            3 -> 347
 *   تراجم-العلماء-والأعلام       2 -> 333
 *   كتب-الحاسوب-والبرمجة         0 -> 127
 *
 * Sections that are not listed keep their title: islamic-ethics,
 * women-in-islam, islamic-history, hadith-books and most fiqh sections already
 * return thousands of items for the title itself.
 */
const SECTION_QUERIES: Record<string, string[]> = {
  // English edition
  'quran-translation': ['Quran translation', 'translation of the Quran', 'Quran English'],
  'tajweed-qiraat': ['tajweed', 'tajwid', 'qiraat', 'Quran recitation'],
  'tafsir-books': ['tafsir', 'Quran commentary', 'tafsir Quran'],
  'hadith-commentaries': ['hadith commentary', 'sharh hadith', 'sahih commentary', 'hadith explained'],
  'aqeedah-tawheed': ['aqeedah', 'tawheed', 'Islamic creed', 'belief in Allah'],
  'hadith-methodology': ['mustalah hadith', 'hadith terminology', 'uloom al hadith'],
  'general-fiqh': ['fiqh', 'Islamic jurisprudence', 'fiqh sunnah', 'Islamic law'],
  'hanafi-fiqh': ['Hanafi fiqh', 'Hanafi school', 'madhhab hanafi'],
  'maliki-fiqh': ['Maliki fiqh', 'Maliki school', 'madhhab malik'],
  'shafii-fiqh': ['Shafi fiqh', 'Shafii school', 'madhhab shafii'],
  'hanbali-fiqh': ['Hanbali fiqh', 'Hanbali school', 'madhhab hanbali'],
  'seerah-prophetic-biography': ['biography of Prophet Muhammad', 'seerah', 'life of Muhammad'],
  'scholars-biographies': ['Muslim scholars biography', 'ulama biography', 'tabaqat'],
  'dawah-islamic-education': ['dawah Islam', 'Islamic education', 'calling to Islam'],
  'spirituality-reminders': ['tazkiyah', 'heart purification', 'softening hearts', 'spirituality Islam'],
  'adhkar-supplications': ['adhkar', 'dua', 'supplications', 'azkar', 'hisnul muslim'],
  'islamic-finance': ['Islamic finance', 'Islamic banking', 'riba interest Islam'],
  'comparative-religion': ['Islam Christianity Judaism', 'comparative religion Islam', 'Islam and other faiths'],
  'new-muslim-guides': ['Islam for beginners', 'new Muslim', 'convert to Islam', 'learning Islam'],
  'arabic-language': ['Arabic grammar Quran', 'Arabic grammar', 'Quranic grammar', 'Arabic language learning'],
  'children-islamic-books': ['Islamic studies children', 'Islamic books for kids', 'Islam for children'],
  'ibn-taymiyyah-books': ['Ibn Taymiyyah', 'Taqi al-Din Ibn Taymiyyah'],
  'ibn-alqayyim-books': ['Ibn al-Qayyim', 'Ibn Qayyim al-Jawziyya'],

  // Arabic edition
  'القرآن-الكريم-وعلومه': ['علوم القرآن', 'القرآن الكريم', 'المصاحف'],
  'التجويد-والقراءات': ['التجويد', 'القراءات', 'أحكام التجويد'],
  'كتب-التفسير-': ['التفسير', 'تفسير القرآن', 'المحرر الوجيز'],
  'شروح-الأحاديث': ['شرح الحديث', 'شروح الأحاديث', 'فتح الباري'],
  'العقيدة-والتوحيد': ['العقيدة', 'التوحيد', 'أصول الدين'],
  'مصطلح-الحديث-وعلومه': ['مصطلح الحديث', 'علوم الحديث', 'الحديث'],
  'الفقه-العام': ['الفقه', 'الفقه الإسلامي', 'المعاملات'],
  'كتب-المذهب-الحنفي': ['الفقه الحنفي', 'المذهب الحنفي', 'الهداية'],
  'كتب-المذهب-المالكي': ['الفقه المالكي', 'المذهب المالكي', 'المدونة'],
  'كتب-المذهب-الشافعي': ['الفقه الشافعي', 'المذهب الشافعي', 'الأم الشافعي'],
  'كتب-المذهب-الحنبلي': ['الفقه الحنبلي', 'المذهب الحنبلي', 'المغني ابن قدامة'],
  'السيرة-النبوية-والشمائل': ['السيرة النبوية', 'الشمائل المحمدية', 'الرحيق المختوم'],
  'تراجم-العلماء-والأعلام': ['تراجم', 'سير أعلام النبلاء', 'طبقات', 'الأعلام', 'وفيات الأعيان'],
  'الفكر-الإسلامي-وقضايا-معاصرة': ['الفكر الإسلامي', 'قضايا معاصرة', 'الاجتهاد', 'التجديد'],
  'الدعوة-والتربية-الإسلامية': ['الدعوة', 'التربية الإسلامية', 'الأمر بالمعروف'],
  'الرقائق-والمواعظ': ['الرقائق', 'المواعظ', 'الزهد', 'الخطب'],
  'الأذكار-والدعوات': ['الأذكار', 'الدعاء', 'الذكر', 'حصن المسلم'],
  'كتب-شيخ-الإسلام-ابن-تيمية': ['ابن تيمية', 'مجموع الفتاوى', 'شيخ الإسلام'],
  'كتب-الإمام-ابن-القيم': ['ابن القيم', 'مدارج السالكين', 'زاد المعاد'],
  'كتب-الأطفال': ['كتب الأطفال', 'التربية', 'حكايات'],
  'كتب-التنمية-البشرية': ['التنمية البشرية', 'تطوير الذات', 'مهارات الحياة'],
  'كتب-الحاسوب-والبرمجة': ['الحاسوب', 'البرمجة', 'computer', 'برامج'],
  'كتب-الذكاء-الاصطناعي': ['الذكاء الاصطناعي', 'الحاسوب', 'البرمجة'],
  'كتب-الصيدلة': ['الصيدلة', 'الأدوية', 'علم الأدوية'],
  'كتب-الهندسة': ['الهندسة', 'الميكانيكا', 'الكهرباء'],
  'كتب-الزراعة': ['الزراعة', 'النبات', 'المحاصيل'],
  'كتب-الفنون': ['الفنون', 'الخط العربي', 'الرسم']
};

/**
 * The UI and the automation both default to the category title, so the route
 * falls back to this whenever the admin did not type a query of their own.
 */
export function categorySearchTerm(categorySlug: string | undefined, fallback: string): string {
  if (!categorySlug) return fallback;
  return SECTION_QUERIES[categorySlug]?.[0] || fallback;
}

/** Every query for a section, merged by identifier so the pool is much wider. */
export function categorySearchTerms(categorySlug: string | undefined, fallback: string): string[] {
  if (!categorySlug) return [fallback];
  const terms = SECTION_QUERIES[categorySlug];
  return terms && terms.length > 0 ? terms : [fallback];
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
