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
/**
 * Sections whose subject is not religion. The Islamic-topic gate is meaningless
 * here: applied to "Pharmacy" it rejected real pharmacy books and accepted an
 * Islamic history title that archive.org matched to the query word by accident.
 * These sections are gated by their own requirement instead.
 */
export const GENERAL_SECTIONS = new Set([
  // Arabic edition
  'كتب-الصيدلة',
  'كتب-الهندسة',
  'كتب-الزراعة',
  'كتب-الحاسوب-والبرمجة',
  'كتب-الذكاء-الاصطناعي',
  'كتب-الفنون',
  'كتب-الأطفال',
  'كتب-التنمية-البشرية',
  'كتب-الأدب-العربي',
  'كتب-الشعر-والدواوين',
  'كتب-اللغة-العربية-والنحو',
  'كتب-التاريخ-العام',
  'كتب-الفلسفة-والمنطق',
  'كتب-الطب-والصحة',
  'كتب-العلوم-الطبيعية',
  'كتب-الاقتصاد-وإدارة-الأعمال',
  'كتب-علم-النفس',
  'كتب-الموسوعات-والمعاجم',

  // English edition
  'childrens-books',
  'engineering',
  'arts-calligraphy',
  'self-development',
  'pharmacy-pharmacology',
  'computers-programming',
  'agriculture',
  'artificial-intelligence',
  'arabic-literature',
  'arabic-poetry',
  'world-history',
  'philosophy-logic',
  'medicine-health',
  'natural-sciences',
  'economics-business',
  'psychology',
  'encyclopedias-dictionaries',
  'mathematics'
]);

export function isGeneralSection(categorySlug: string | undefined | null): boolean {
  return Boolean(categorySlug && GENERAL_SECTIONS.has(categorySlug));
}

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

  // English general library
  'childrens-books': ["children's stories", 'books for children', 'children literature', 'fairy tales', 'juvenile fiction'],
  'engineering': ['engineering', 'mechanical engineering', 'civil engineering', 'electrical engineering'],
  'arts-calligraphy': ['art history', 'painting', 'calligraphy', 'sculpture', 'music theory'],
  'self-development': ['self help', 'personal development', 'habits success', 'motivation'],
  'pharmacy-pharmacology': ['pharmacy', 'pharmacology', 'dispensing drugs', 'prescription medicine'],
  'computers-programming': ['computer programming', 'software engineering', 'computer science', 'algorithms data structures'],
  'agriculture': ['agriculture', 'farming', 'crop production', 'soil science', 'irrigation'],
  'artificial-intelligence': ['artificial intelligence', 'machine learning', 'deep learning', 'neural networks'],
  // A bare "Arabic literature" also matches the collection "Language & Literature"
  // and returns tow trucks, so these two are restricted to the title field.
  'arabic-literature': ['title:("Arabic literature")', 'title:("Arabic novel" OR "Arabic fiction")', 'title:("Arabic short stories" OR "Arabic prose")'],
  'arabic-poetry': ['title:("Arabic poetry")', 'title:("Arabic poems")', 'title:("Arabic poets")'],
  'world-history': ['world history', 'history of civilization', 'ancient history', 'medieval history'],
  'philosophy-logic': ['philosophy', 'logic', 'history of philosophy', 'Greek philosophy'],
  'medicine-health': ['medicine', 'history of medicine', 'diseases', 'surgery', 'public health'],
  'natural-sciences': ['physics', 'chemistry', 'biology', 'astronomy', 'natural science'],
  'economics-business': ['economics', 'business management', 'accounting', 'marketing', 'finance'],
  'psychology': ['psychology', 'psychoanalysis', 'cognitive psychology', 'mental health'],
  'encyclopedias-dictionaries': ['encyclopedia', 'dictionary', 'Arabic dictionary', 'lexicon'],
  'mathematics': ['mathematics', 'algebra', 'geometry', 'calculus', 'statistics'],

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
  'كتب-الذكاء-الاصطناعي': ['الذكاء الاصطناعي', 'تعلم الآلة', 'التعلم العميق'],
  'كتب-الصيدلة': ['الصيدلة', 'الأدوية', 'علم الأدوية'],
  'كتب-الهندسة': ['الهندسة', 'الميكانيكا', 'الكهرباء'],
  'كتب-الزراعة': ['الزراعة', 'النبات', 'المحاصيل'],
  'كتب-الفنون': ['الفنون', 'الخط العربي', 'الرسم'],
  'كتب-الأدب-العربي': ['الأدب العربي', 'تاريخ الأدب العربي', 'الروايات العربية', 'القصص العربية', 'النقد الأدبي'],
  'كتب-الشعر-والدواوين': ['الشعر العربي', 'ديوان', 'الدواوين الشعرية', 'القصائد', 'الشعر الجاهلي'],
  'كتب-اللغة-العربية-والنحو': ['النحو', 'الصرف', 'شرح ابن عقيل', 'الآجرومية', 'البلاغة العربية'],
  'كتب-التاريخ-العام': ['التاريخ العام', 'تاريخ الحضارات', 'الحضارة', 'تاريخ الأمم', 'تاريخ العالم'],
  'كتب-الفلسفة-والمنطق': ['الفلسفة', 'المنطق', 'الفلسفة اليونانية', 'ابن رشد', 'الفارابي'],
  'كتب-الطب-والصحة': ['الطب', 'الطب العربي', 'الأمراض', 'الصحة', 'العلاج'],
  'كتب-العلوم-الطبيعية': ['الفيزياء', 'الكيمياء', 'علم الأحياء', 'علم الفلك', 'العلوم الطبيعية'],
  'كتب-الاقتصاد-وإدارة-الأعمال': ['الاقتصاد', 'إدارة الأعمال', 'التجارة', 'المحاسبة', 'التسويق'],
  'كتب-علم-النفس': ['علم النفس', 'التحليل النفسي', 'علم النفس التربوي', 'سيكولوجية'],
  'كتب-الموسوعات-والمعاجم': ['المعجم', 'القاموس', 'الموسوعة', 'لسان العرب', 'معجم اللغة العربية']

  // Sections below are not religious, so the Islamic-topic gate must not apply
  // to them: it used to reject every real pharmacy or engineering book and let
  // an Islamic history title through instead.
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
  'seerah-prophetic-biography': /\bseerah?\b|\bsirah?\b|\bbiograph|\bprophet\b|\bmuhammad\b/i,

  // Non-religious sections. Every one of them needs a requirement, because the
  // Islamic gate no longer filters their candidates. Arabic titles carry the
  // definite article inside the phrase ("التنمية البشرية"), so a two-word term
  // has to allow an optional "ال" on each word or it never matches.
  'كتب-الصيدلة': /صيدل|أدوي|عقاقير|دواء|pharmac|drug|medicament/i,
  'كتب-الهندسة': /هندس|ميكانيك|كهرباء|مدني|إنشاءات|مساحة|engineering|mechanical|electrical|civil/i,
  'كتب-الزراعة': /زراع|محاصيل|تربة|بستنة|نبات|agricultur|farming|crop|soil|horticultur/i,
  'كتب-الحاسوب-والبرمجة': /حاسوب|حاسب|برمج|برنامج|خوارزم|computer|program|software|algorithm|coding/i,
  'كتب-الذكاء-الاصطناعي': /(?:ال)?ذكاء\s*(?:ال)?[اأإ]صطناعي|(?:ال)?تعلم\s*(?:ال)?آلة|(?:ال)?تعلم\s*(?:ال)?عميق|شبكات\s*عصبية|artificial intelligence|machine learning|deep learning|neural/i,
  'كتب-الفنون': /فنون|رسم|تصوير|موسيق|نحت|خط\s*عربي|art\b|painting|music|sculpt|calligraph/i,
  'كتب-الأطفال': /أطفال|طفل|حكايات|قصص|child|kid|stories|story/i,
  'كتب-التنمية-البشرية': /(?:ال)?تنمية\s*(?:ال)?بشرية|(?:ال)?تطوير\s*(?:ال)?ذات|مهارات\s*(?:ال)?حياة|نجاح|self[- ]?help|personal development|life skills/i,

  // Arabic general library, added with the sections themselves. "الطب" needs a
  // lookahead because الطباعة and الطبقات are the same three letters, and a bare
  // "نحو" is the preposition "towards" far more often than the discipline.
  'كتب-الأدب-العربي': /أدب|آداب|روا(?:ية|يات)|قصص|قصة|نقد أدبي|literature|novel|fiction|literary|short stor/i,
  'كتب-الشعر-والدواوين': /شعر|شاعر|ديوان|قصائد|قصيدة|poetry|poem|poet|diwan/i,
  'كتب-اللغة-العربية-والنحو': /النحو|علم النحو|الصرف|إعراب|بلاغ|اللغة العربية|الآجرومية|ابن عقيل|سيبويه|grammar|nahw|sarf|syntax|morpholog/i,
  'كتب-التاريخ-العام': /تاريخ|حضارة|history|civilization/i,
  'كتب-الفلسفة-والمنطق': /فلسف|منطق|أفلاطون|أرسطو|ابن رشد|الفارابي|philosoph|logic|aristotle|plato/i,
  'كتب-الطب-والصحة': /(?:ال)?طب(?!اع|اق|يع|ق)|طبيب|أطباء|الأمراض|الصحة|العلاج|التشريح|الجراحة|medicine|medical|health|disease|anatomy|surgery|physician/i,
  'كتب-العلوم-الطبيعية': /فيزياء|كيمياء|أحياء|علم النبات|علم الحيوان|الجيولوجيا|الفلك|physics|chemistry|biology|botany|zoology|geology|astronomy|natural science/i,
  'كتب-الاقتصاد-وإدارة-الأعمال': /اقتصاد|إدارة|أعمال|تجارة|محاسبة|تسويق|econom|business|management|commerce|accounting|marketing|finance/i,
  'كتب-علم-النفس': /علم النفس|النفس|نفسي|سيكولوج|psycholog|psychoanalys|mental health/i,
  'كتب-الموسوعات-والمعاجم': /معجم|قاموس|موسوعة|dictionary|encyclopedia|lexicon|glossary/i,

  // English general library
  'childrens-books': /child|kid|juvenile|nursery|fairy tale|stories for/i,
  'engineering': /engineer|mechanic|electrical|civil|structural|hydraul/i,
  'arts-calligraphy': /\barts?\b|painting|drawing|calligraph|sculpt|music|design/i,
  'self-development': /self[- ]?help|personal development|success|habit|motivat|productiv|confidence|mindset/i,
  'pharmacy-pharmacology': /pharmac|drug|dispens|prescription|medicament/i,
  'computers-programming': /comput|program|software|coding|algorithm|python|java\b|database|network/i,
  'agriculture': /agricultur|farm|crop|soil|horticultur|livestock|irrigation|plant/i,
  'artificial-intelligence': /artificial intelligence|machine learning|deep learning|neural|data science|robot|algorithm/i,
  // English books about Arabic literature rarely repeat the word in the title,
  'arabic-literature': /arabic|adab|mahfouz/i,
  'arabic-poetry': /arabic|diwan|qasida/i,
  'world-history': /world history|history of the world|civilization|ancient|medieval|empire|global history/i,
  'philosophy-logic': /philosoph|logic|metaphysic|epistemolog|aristotle|plato|kant/i,
  'medicine-health': /medicine|medical|health|disease|surgery|anatomy|physician|clinical|nursing|diagnos/i,
  'natural-sciences': /physics|chemistry|biology|botany|zoology|geology|astronomy|natural science|scientist/i,
  'economics-business': /econom|business|management|commerce|accounting|marketing|finance|entrepreneur/i,
  'psychology': /psycholog|psychoanalys|mental health|behavio|cognitive|freud|personality/i,
  'encyclopedias-dictionaries': /encyclopedia|dictionary|lexicon|glossary|thesaurus/i,
  'mathematics': /mathemat|algebra|geometry|calculus|arithmetic|statistic|number theory|trigonometry/i
};

/**
 * Phrases that make a title look like it belongs to a section while naming
 * something else: "الهندسة الوراثية" is genetics and "بيت الفنون" is a
 * publisher. The requirement alone accepted both.
 */
/**
 * Archive.org tags fiction with its subject ("Commitment (Psychology)"), so a
 * topical match alone put a short-story collection in the Psychology section.
 * Non-literature sections reject fiction markers outright.
 */
const FICTION = /\bfiction\b|\bnovel\b|short stor|\bpoems?\b|juvenile fiction|\bstories\b/i;

/**
 * archive.org files court opinions and government reports as texts, and their
 * titles carry the topic word: "Freeland v. Foothills Professional Pharmacy"
 * reached the pharmacy section on the word Pharmacy alone.
 */
const NOT_A_BOOK = /\bv\.\s|\bplaintiff\b|\bdefendant\b|\bcourt\b|subcommittee|congressional|public law|federal register|government order|\breport to\b/i;

const anyOf = (...patterns: RegExp[]) => new RegExp(patterns.map((r) => `(?:${r.source})`).join('|'), 'i');

const FICTION_AND_DOCS = anyOf(FICTION, NOT_A_BOOK);

const SECTION_EXCLUSIONS: Record<string, RegExp> = {
  'كتب-الهندسة': /وراث|جيني|genetic/i,
  'كتب-الفنون': /(?:بيت|دار|مكتبة|مؤسسة|وزارة|كلية|جامعة)\s*(?:ال)?فنون/i,
  'كتب-اللغة-العربية-والنحو': /سعر الصرف|الصرف الصحي|exchange rate/i,
  'كتب-الشعر-والدواوين': /شعرانية|حلاقة|تجميل/i,
  // Islamic history has its own section; without this every سيرة and فتح book
  // lands in the general history section instead.
  'كتب-التاريخ-العام': /إسلامي|islamic/i,
  'world-history': anyOf(/islamic history|history of islam/i, NOT_A_BOOK),
  'engineering': anyOf(/genetic|gene therapy|biomedical/i, NOT_A_BOOK),
  'psychology': FICTION_AND_DOCS,
  'medicine-health': FICTION_AND_DOCS,
  'natural-sciences': FICTION_AND_DOCS,
  'mathematics': FICTION_AND_DOCS,
  'economics-business': FICTION_AND_DOCS,
  'computers-programming': FICTION_AND_DOCS,
  'agriculture': FICTION_AND_DOCS,
  'self-development': FICTION_AND_DOCS,
  'pharmacy-pharmacology': FICTION_AND_DOCS,
  'encyclopedias-dictionaries': FICTION_AND_DOCS,
  'philosophy-logic': FICTION
};

/**
 * The English general sections carry enormous pools, so their subject tags are
 * noise: "Human-animal relationships -- Psychological aspects" put a memoir in
 * Psychology. Those sections therefore trust the title and the author only —
 * a book about psychology names the subject there.
 */
const TITLE_ONLY_SECTIONS = new Set([
  'childrens-books',
  'engineering',
  'arts-calligraphy',
  'self-development',
  'pharmacy-pharmacology',
  'computers-programming',
  'agriculture',
  'artificial-intelligence',
  'arabic-literature',
  'arabic-poetry',
  'world-history',
  'philosophy-logic',
  'medicine-health',
  'natural-sciences',
  'economics-business',
  'psychology',
  'encyclopedias-dictionaries',
  'mathematics'
]);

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
  const haystack = TITLE_ONLY_SECTIONS.has(categorySlug)
    ? [item.title, item.author].filter(Boolean).join(' ')
    : [item.title, item.author, subjects].filter(Boolean).join(' ');
  const exclusion = SECTION_EXCLUSIONS[categorySlug];
  if (exclusion && exclusion.test(haystack)) return false;
  return requirement.test(haystack);
}
