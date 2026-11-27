/**
 * Fixture tests for the language/completeness gates.
 * Run with: pnpm --filter kono-elm test:gates
 *
 * The fixtures are real Archive.org shapes observed in production searches.
 */

import {
  completenessMode,
  evaluateSectionFit,
  confidenceLevel,
  englishConfidence,
  englishTextVerdict,
  evaluateLanguage,
  isCompleteCopy,
  isIslamicTopic,
  isLikelyPart,
  minBookPages,
  VERIFIED_BONUS
} from '../src/lib/book-gates';
import { cleanBookTitle } from '../src/lib/utils';
import { categorySearchTerm, categorySearchTerms, sectionRequirementMatches } from '../src/lib/category-queries';

let failures = 0;
let checks = 0;

function check(label: string, actual: unknown, expected: unknown) {
  checks++;
  if (actual !== expected) {
    failures++;
    console.error(`✗ ${label}: expected ${expected}, got ${actual}`);
  } else {
    console.log(`✓ ${label}`);
  }
}

// --- Arabic edition -------------------------------------------------------
check(
  'Arabic edition rejects Urdu metadata',
  evaluateLanguage({ title: 'رسائل ابن عابدين', language: 'Urdu' }, 'ar').ok,
  false
);
check(
  'Arabic edition rejects Dutch metadata',
  evaluateLanguage({ title: 'كتاب نادر', language: 'Dutch' }, 'ar').ok,
  false
);
check(
  'Arabic edition accepts Arabic metadata',
  evaluateLanguage(
    { title: 'النشر في القراءات العشر - الإمام ابن الجزري', language: 'Arabic' },
    'ar'
  ).ok,
  true
);
check(
  'Arabic edition accepts "ara" code',
  evaluateLanguage({ title: 'تفسير ابن جزي', language: 'ara' }, 'ar').ok,
  true
);
check(
  'Arabic edition accepts bilingual ara+fre metadata',
  evaluateLanguage({ title: 'رسائل ابن عابدين', language: "['ara', 'fre']" }, 'ar').ok,
  true
);
check(
  'Arabic edition accepts Arabic title with no language metadata',
  evaluateLanguage({ title: 'الادوات النحوية في كتب التفسير', language: '' }, 'ar').ok,
  true
);
check(
  'Arabic edition rejects English-only title',
  evaluateLanguage({ title: 'The Invasions Of The Prophet', language: 'English' }, 'ar').ok,
  false
);
check(
  'Arabic edition rejects "باللغة الإنجليزية" titles',
  evaluateLanguage({ title: 'مختصر الصلاة باللغة الإنجليزية', language: 'Arabic' }, 'ar').ok,
  false
);

// --- English edition ------------------------------------------------------
check(
  'English edition accepts English metadata',
  evaluateLanguage({ title: 'The Seerah of the Prophet', language: 'eng' }, 'en').ok,
  true
);
check(
  'English edition accepts English + Arabic mixed title',
  evaluateLanguage({ title: 'Tafsir ibn Kathir — تفسير ابن كثير', language: 'English' }, 'en').ok,
  true
);
check(
  'English edition rejects Urdu book mislabelled as English',
  evaluateLanguage(
    { title: 'Translation Of The Meaning Of The Holy Quran In Urdu Urdu', language: 'English' },
    'en'
  ).ok,
  false
);
check(
  'English edition rejects Arabic-script title',
  evaluateLanguage({ title: 'تفسير القرآن الكريم', language: 'ara' }, 'en').ok,
  false
);
check(
  'English edition rejects Bengali metadata (no "eng" substring trap)',
  evaluateLanguage({ title: 'Quran in Bengali', language: 'Bengali' }, 'en').ok,
  false
);
check(
  'English edition accepts "Arabic and English" metadata',
  evaluateLanguage({ title: 'The Noble Quran', language: 'Arabic and English' }, 'en').ok,
  true
);
check(
  'English edition rejects Greek item tagged "English,grc"',
  evaluateLanguage({ title: 'el_To_iepo_Kopanio quran translation greek', language: 'English,grc' }, 'en').ok,
  false
);
check(
  'English edition rejects Sinhalese translation',
  evaluateLanguage(
    { title: 'Holy Quran In Sinhalese Incomplete Koran Pdf', language: 'English' },
    'en'
  ).ok,
  false
);
check(
  'English edition rejects Slovak translation',
  evaluateLanguage(
    { title: 'Holy Quran In Slovak Koran Pdf Translated', language: 'English' },
    'en'
  ).ok,
  false
);

// --- Completeness (lenient by default) ------------------------------------
delete process.env.BOOK_COMPLETENESS;
delete process.env.MIN_BOOK_PAGES;

check('default mode is lenient', completenessMode() === 'lenient', true);
check('default page floor is 5', minBookPages() === 5, true);

check(
  'lenient keeps a single-juz title (title alone is not proof)',
  isCompleteCopy({ title: 'الجزء الأول من تفسير الطبري', imagecount: 320 }).complete,
  true
);
check(
  'lenient keeps a numbered volume',
  isCompleteCopy({ title: 'Fath al-Bari, Vol. 3', imagecount: 480 }).complete,
  true
);
check(
  'lenient keeps a single-surah PDF',
  isCompleteCopy({ title: 'Tafsir Surah Al-Baqarah', imagecount: 90 }).complete,
  true
);
check(
  'explicitly incomplete copy rejected',
  isCompleteCopy({ title: 'Holy Quran In Sinhalese Incomplete Koran Pdf', imagecount: 900 }).code,
  'explicitly-incomplete'
);
check(
  'Arabic "نسخة ناقصة" rejected',
  isCompleteCopy({ title: 'تفسير الطبري - نسخة ناقصة', imagecount: 900 }).code,
  'explicitly-incomplete'
);
check(
  'empty scan rejected',
  isCompleteCopy({ title: 'رسالة', imagecount: 0 }).code,
  'empty-file'
);
check(
  'very small scan rejected (below the page floor)',
  isCompleteCopy({ title: 'رسالة صغيرة', imagecount: 3 }).code,
  'too-few-pages'
);
check(
  'item without a downloadable file rejected',
  isCompleteCopy({ title: 'كتاب', imagecount: 200, description: '' }, { fileCount: 0 }).code,
  'no-readable-file'
);
check(
  'unknown imagecount is not treated as empty',
  isCompleteCopy({ title: 'كتاب' }).complete,
  true
);
check(
  'MIN_BOOK_PAGES=0 disables the page floor',
  (() => {
    process.env.MIN_BOOK_PAGES = '0';
    const verdict = isCompleteCopy({ title: 'رسالة صغيرة', imagecount: 3 });
    delete process.env.MIN_BOOK_PAGES;
    return verdict.complete;
  })(),
  true
);
check(
  'MIN_BOOK_PAGES=40 raises the floor',
  (() => {
    process.env.MIN_BOOK_PAGES = '40';
    const verdict = isCompleteCopy({ title: 'رسالة', imagecount: 30 });
    delete process.env.MIN_BOOK_PAGES;
    return verdict.code;
  })(),
  'too-few-pages'
);
check(
  'BOOK_COMPLETENESS=strict restores the structural heuristic',
  (() => {
    process.env.BOOK_COMPLETENESS = 'strict';
    const mode = completenessMode();
    const verdict = isCompleteCopy({ title: 'Fath al-Bari, Vol. 3', imagecount: 480 });
    delete process.env.BOOK_COMPLETENESS;
    return mode === 'strict' && verdict.code === 'looks-like-part';
  })(),
  true
);

// isLikelyPart remains available for the admin badge / strict mode.
check(
  'isLikelyPart still detects a juz',
  Boolean(isLikelyPart('الجزء الأول من تفسير الطبري', '')),
  true
);
check(
  'isLikelyPart ignores a complete set',
  Boolean(isLikelyPart('تفسير الطبري - المجموعة الكاملة', '')),
  false
);

// --- relevance gate: real titles archive.org returned for English sections ---
const offTopic = [
  'U.S. Sanctions on Iran: Background and Political Context',
  'The Naval Institute guide to the ships and aircraft of the U.S. fleet',
  'Intercommunication among nations and peoples',
  'ImageAudio: A Post-Digital Event Score Anthology',
  'My life in Doha : between dream and reality'
];
for (const title of offTopic) {
  check(`relevance gate rejects "${title.slice(0, 42)}"`, isIslamicTopic({ title }).relevant, false);
}

const onTopic = [
  'Religious attitude and life in Islam',
  'Al Fiqh Al Akbar An Accurate Translation',
  'Dajjal The False Messiah',
  'Riyad us-Saliheen',
  'The Noble Quran: Arabic text with English translation',
  'الشفا بتعريف حقوق المصطفى - القاضي عياض',
  'إحياء علوم الدين الغزالي',
  'كتب المذهب المالكي'
];
for (const title of onTopic) {
  check(`relevance gate keeps "${title.slice(0, 42)}"`, isIslamicTopic({ title }).relevant, true);
}

check(
  'relevance gate reads archive.org subjects when the title is opaque',
  isIslamicTopic({ title: 'Kitab al-majmu', subjects: ['Islamic law', 'Shafiites'] }).relevant,
  true
);
check(
  'relevance gate rejects an item with no text at all',
  isIslamicTopic({ title: '', description: '' }).relevant,
  false
);

// --- title cleanup: archive.org format tags must not reach the AI prompt ---
check('cleanBookTitle strips a leading [PDF] tag', cleanBookTitle('[PDF] Daily Azkar & Duas Booklet'), 'Daily Azkar & Duas Booklet');
check('cleanBookTitle strips a parenthesised tag', cleanBookTitle('(PDF) Kitab al-Tawhid'), 'Kitab al-Tawhid');
check('cleanBookTitle collapses the leftover spaces', cleanBookTitle('  [EPUB]   Al-Fiqh   Al-Akbar '), 'Al-Fiqh Al-Akbar');
check('cleanBookTitle keeps an Arabic title untouched', cleanBookTitle('الشفا بتعريف حقوق المصطفى - القاضي عياض'), 'الشفا بتعريف حقوق المصطفى - القاضي عياض');
check('cleanBookTitle can return empty so the caller falls back', cleanBookTitle('[PDF]'), '');

// --- per-section queries: only the measured sections are overridden ---
check('a measured section uses its override', categorySearchTerm('arabic-language', 'Arabic Language'), 'Arabic grammar Quran');
check('an unmeasured section keeps its title', categorySearchTerm('islamic-ethics', 'Islamic Ethics'), 'Islamic Ethics');
check(
  'a hymn for a Baha\'i temple is not an Islamic book',
  isIslamicTopic({
    title: "For the celebration of my praise : commemorating the 50th anniversary of the dedication of the First Mashriqu'l-Adhkar",
    description: 'A service held in Wilmette, Illinois, attended by visitors from Muslim countries.'
  }).relevant,
  false
);
check(
  'a comparative book that names Islam in the title survives',
  isIslamicTopic({ title: 'Islam and Christianity: a comparative study', description: 'A Christian reply.' }).relevant,
  true
);
check('a missing slug falls back to the title', categorySearchTerm(undefined, 'Quran Translation'), 'Quran Translation');
check(
  'a thin section gets several queries, primary first',
  categorySearchTerms('adhkar-supplications', 'Adhkar & Supplications').join('|'),
  'adhkar|dua|supplications|azkar|hisnul muslim'
);
check(
  'the first query matches the single-query helper',
  categorySearchTerms('general-fiqh', 'General Fiqh')[0],
  categorySearchTerm('general-fiqh', 'General Fiqh')
);
check(
  'an unlisted section searches its title once',
  categorySearchTerms('islamic-history', 'Islamic History').join('|'),
  'Islamic History'
);

// --- section requirements: a named section only takes matching books ---
check(
  'Ibn Taymiyyah section rejects a book that merely quotes him',
  sectionRequirementMatches('ibn-taymiyyah-books', { title: 'Dajjal The False Messiah' }),
  false
);
check(
  'Ibn Taymiyyah section accepts his own book by author',
  sectionRequirementMatches('ibn-taymiyyah-books', { title: 'Kitab al-Iman', author: 'Ibn Taymiyyah' }),
  true
);
check(
  'Ibn al-Qayyim section accepts a title that names him',
  sectionRequirementMatches('ibn-alqayyim-books', { title: 'The Medicine Of The Prophet - Ibn Al Qayyim' }),
  true
);
check(
  'Arabic language section rejects a plain mushaf',
  sectionRequirementMatches('arabic-language', { title: 'Al-Quran Al-Kareem Mushaf' }),
  false
);
check(
  'Arabic language section accepts a grammar title',
  sectionRequirementMatches('arabic-language', { title: 'Quranic Grammar Terms' }),
  true
);
check(
  'a section without a requirement accepts anything',
  sectionRequirementMatches('islamic-ethics', { title: 'Hilyat al Muttaqeen' }),
  true
);


// --- Section fit ----------------------------------------------------------
// The sweep filled "Pharmacy" with an Islamic history title: the Islamic gate
// ran on every section, and the non-religious sections had no requirement of
// their own, so anything Islamic that archive.org matched to the query passed.
const pharmacyBook = {
  title: 'علم الصيدلة العملي',
  subjects: ['Pharmacy', 'Drugs'],
  description: 'A textbook of pharmacy practice.'
};
const revolutionHistory = {
  title: 'محي الدين سفرجلاني تاريخ الثورة السورية',
  subjects: ['سوريا', 'تاريخ'],
  description: 'تاريخ الثورة السورية'
};
const engineeringBook = {
  title: 'أساسيات الهندسة المدنية',
  subjects: ['الهندسة المدنية', 'Civil engineering'],
  description: 'مقدمة في الهندسة المدنية'
};
const tafsirBook = {
  title: 'تفسير القرآن الكريم',
  subjects: ['التفسير'],
  description: 'تفسير آيات القرآن'
};
const chemistryBook = {
  title: 'الكيمياء العضوية',
  subjects: ['الكيمياء'],
  description: 'مقرر في الكيمياء العضوية'
};

check(
  'Pharmacy section accepts a pharmacy book',
  evaluateSectionFit('كتب-الصيدلة', pharmacyBook).ok,
  true
);
check(
  'Pharmacy section rejects the history title the sweep chose',
  evaluateSectionFit('كتب-الصيدلة', revolutionHistory).reason,
  'off-section'
);
check(
  'Engineering section rejects a pharmacy book',
  evaluateSectionFit('كتب-الهندسة', pharmacyBook).reason,
  'off-section'
);
check(
  'Engineering section accepts an engineering book',
  evaluateSectionFit('كتب-الهندسة', engineeringBook).ok,
  true
);
check(
  'Religious section still needs an Islamic topic',
  evaluateSectionFit('كتب-التفسير-', chemistryBook).reason,
  'irrelevant-topic'
);
check(
  'Religious section without a requirement accepts a matching book',
  evaluateSectionFit('كتب-التفسير-', tafsirBook).ok,
  true
);
check(
  'Tajweed section still rejects a book with no tajweed marker',
  evaluateSectionFit('tajweed-qiraat', tafsirBook).reason,
  'off-section'
);
check(
  'Pharmacy section rejects a general Islamic book',
  evaluateSectionFit('كتب-الصيدلة', tafsirBook).reason,
  'off-section'
);


check(
  'Self-development section accepts a title with the article inside the phrase',
  evaluateSectionFit('كتب-التنمية-البشرية', {
    title: 'التنمية البشرية في الوطن العربي',
    subjects: ['التنمية البشرية'],
    description: 'دراسة'
  }).ok,
  true
);
check(
  'Engineering section rejects genetic engineering',
  evaluateSectionFit('كتب-الهندسة', {
    title: 'الهندسة الوراثية في القرآن وأسرار الخلق',
    subjects: ['الوراثة'],
    description: 'الخلق'
  }).reason,
  'off-section'
);
check(
  'Engineering section rejects the genetics noun form',
  evaluateSectionFit('كتب-الهندسة', {
    title: 'الهندسة_الوراثة_فى_القرآن_و_اسرار_الخلق',
    subjects: [],
    description: 'الخلق'
  }).reason,
  'off-section'
);
check(
  'Arts section rejects a publisher name in the title',
  evaluateSectionFit('كتب-الفنون', {
    title: 'مقدمة ابن خلدون ط بيت الفنون والعلوم والآداب',
    subjects: [],
    description: 'مقدمة'
  }).reason,
  'off-section'
);
check(
  'AI section accepts the misspelled Arabic spelling',
  evaluateSectionFit('كتب-الذكاء-الاصطناعي', {
    title: 'العلم الشرعي والذكاء الأصطناعي',
    subjects: [],
    description: 'بحث'
  }).ok,
  true
);
check(
  'AI section rejects a plain computing book',
  evaluateSectionFit('كتب-الذكاء-الاصطناعي', {
    title: 'المدخل إلى التقنيات الحديثة في الاتصال والتعليم',
    subjects: ['الحاسوب'],
    description: 'تعليم'
  }).reason,
  'off-section'
);
// --- English confidence score (restored dashboard heuristic) ---------------
const quranItem = {
  title: 'The Noble Quran - English Translation',
  description: 'A translation of the meanings of the Quran',
  language: 'eng'
};
check('English score: declared + Islamic + Latin = 7', englishConfidence(quranItem), 7);
check(
  'English score: no Islamic keyword loses 5',
  englishConfidence({ title: 'Arabic Grammar Primer', language: 'eng' }),
  2
);
check(
  'English score: undeclared language loses 1',
  englishConfidence({ title: 'The Quran', description: 'Quran' }),
  6
);
check(
  'English score: verified bonus lifts the item to high',
  confidenceLevel(englishConfidence(quranItem) + VERIFIED_BONUS),
  'high'
);
check('English score: text-only match is medium', confidenceLevel(7), 'medium');
check('English score: weak match is low', confidenceLevel(2), 'low');
check(
  'English score: empty item is low',
  confidenceLevel(englishConfidence({})),
  'low'
);

// --- OCR content verdict ---------------------------------------------------
const englishSample = (
  'In the name of Allah, the Most Gracious, the Most Merciful. All praise is due to Allah, ' +
  'the Lord of the worlds, and it is He who guides us to the straight path. This translation ' +
  'of the meanings of the Quran was prepared for readers who do not know Arabic, and it is ' +
  'accompanied by notes from the scholars of tafsir. The book is divided into chapters, each ' +
  'of which begins with a short introduction that explains the occasion of revelation. '
).repeat(6);
const thaanaSample = 'އިންނަލްޙަމްދު ލިއްލާހި ރައްބިލްޢާލަމީން '.repeat(20);
const mixedSample = ('The Quran is the word of Allah. ' + 'بسم الله الرحمن الرحيم ').repeat(20);

check('OCR: English text is verified', englishTextVerdict(englishSample).verified, true);
check('OCR: English text is not rejected', englishTextVerdict(englishSample).english, true);
check('OCR: Thaana text is rejected', englishTextVerdict(thaanaSample).english, false);
check('OCR: Thaana text is not verified', englishTextVerdict(thaanaSample).verified, false);
check('OCR: mixed English/Arabic is accepted', englishTextVerdict(mixedSample).english, true);
check('OCR: empty sample never verifies', englishTextVerdict('').verified, false);

// OCR of a Thaana scan came out as meaningless ASCII; a Latin share alone must
// not mark such a book verified.
const junkAsciiSample = "O X J°j o»£ 0*0 o t s t o s s s * y y y s' y s' o s' y \\ c o y s' Si sJO is y 'y*isyi» y< Syt SJ y) S isjoy~is \\s'y<S\\ si <S^y* y S* * y s' 'y".repeat(8);
check('OCR: ASCII junk is not rejected', englishTextVerdict(junkAsciiSample).english, true);
check('OCR: ASCII junk is never verified', englishTextVerdict(junkAsciiSample).verified, false);

// --- Dhivehi regression (found in a live run) ------------------------------
const dhivehiItem = {
  title: 'Quran In Dhivehi Sura 13 Koran Quran Pdf Mushaf Translated Translation Into Language',
  description: '',
  language: 'English'
};
check(
  'English edition rejects a Dhivehi title even when metadata says English',
  evaluateLanguage(dhivehiItem, 'en').ok,
  false
);
check(
  'English edition rejects dv/dhivehi metadata',
  evaluateLanguage({ title: 'Quran 13', language: 'dv' }, 'en').ok,
  false
);
// Found in the production English Quran section: scores 7 there and was stored
// with is_english_verified = true.
check(
  'English edition rejects an Italian Quran title',
  evaluateLanguage(
    {
      title: 'Holy Quran In Italian Version 2 Koran Quran Pdf Mushaf Translated Translation Into Language',
      language: 'eng'
    },
    'en'
  ).ok,
  false
);
check(
  'English edition rejects a Portuguese title',
  evaluateLanguage({ title: 'O Alcorão em Portuguese', language: 'English' }, 'en').ok,
  false
);
check(
  'English edition still accepts a bilingual Quran title',
  evaluateLanguage({ title: 'The Noble Quran: Arabic text with English translation', language: 'eng' }, 'en').ok,
  true
);
check(
  'Arabic edition still rejects Hausa metadata',
  evaluateLanguage({ title: 'Quran Hausa', language: 'Hausa' }, 'ar').ok,
  false
);


if (failures > 0) process.exit(1);

// --- Strict completeness: the volumes the 2026-11-27 sweep let through -----
process.env.BOOK_COMPLETENESS = 'strict';
check('strict mode is picked up from the environment', completenessMode() === 'strict', true);

check(
  'strict rejects "مفاتيح الغيب جـ 07"',
  isCompleteCopy({ title: 'مفاتيح الغيب،التفسير الكبير جـ 07 كتاب صيغة بي دي اف اقرا اونلاين 2583', imagecount: 400 }).code,
  'looks-like-part'
);
check(
  'strict rejects a trailing Arabic-Indic volume number',
  isCompleteCopy({ title: 'الحاوي الكبير (٩)', imagecount: 400 }).code,
  'looks-like-part'
);
check(
  'strict rejects an underscore-separated juz\'',
  isCompleteCopy({ title: 'الجزء_الاول_الثالث_من_كتاب_الجامع_لمفردات_الادوية_والاغذية', imagecount: 400 }).code,
  'looks-like-part'
);
check(
  'strict still keeps a complete multi-volume set',
  isCompleteCopy({ title: 'الجامع لمفردات الأدوية والأغذية - المجموعة الكاملة', imagecount: 1200 }).complete,
  true
);
check(
  'strict keeps an ordinary title with a date in brackets',
  isCompleteCopy({ title: 'تاريخ بغداد (١٩٩٨)', imagecount: 600 }).complete,
  true
);
delete process.env.BOOK_COMPLETENESS;

// --- Arabic edition rejects a declared foreign translation ----------------
check(
  'Arabic edition rejects a Korean translation',
  evaluateLanguage(
    { title: 'الإسلام ومكتشفات العلم الحديث - باللغة الكورية ()', language: 'Arabic' },
    'ar'
  ).ok,
  false
);
check(
  'Arabic edition still accepts an Arabic title with an English subtitle',
  evaluateLanguage({ title: 'The Noble Quran: القرآن الكريم', language: 'Arabic' }, 'ar').ok,
  true
);

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exit(1);
