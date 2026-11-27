/**
 * Language and completeness gates for Archive.org candidates.
 *
 * These are the single source of truth used by the admin suggestion API, the
 * bulk-add API and the automation script, so a book can never reach the
 * database without passing the same checks.
 */

import { isGeneralSection, sectionRequirementMatches } from './category-queries';

export type LibraryLang = 'ar' | 'en';

export interface GateInput {
  title?: string | null;
  description?: string | null;
  language?: string | null;
  imagecount?: number | null;
}

/** Archive.org fields arrive as string | string[] | null, so normalise first. */
function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.filter(Boolean).map(String).join(' ');
  return String(value);
}

export interface LanguageVerdict {
  ok: boolean;
  code: 'ok' | 'language-mismatch' | 'foreign-language-title' | 'unknown-language';
  detail?: string;
}

const ARABIC_TOKENS = new Set(['ara', 'arabic', 'ar', 'العربية', 'عربي']);
const ENGLISH_TOKENS = new Set(['eng', 'english', 'en']);

// ISO 639 codes / names that must never pass as Arabic or English content.
// Compared as whole tokens: substring matching would make "Bengali" match "eng".
const FOREIGN_LANGUAGE_TOKENS = new Set([
  'urd', 'urdu', 'per', 'fas', 'persian', 'farsi', 'fre', 'fra', 'french',
  'tur', 'turkish', 'ind', 'indonesian', 'bahasa', 'melayu', 'malay',
  'ben', 'bengali', 'malayalam', 'tamil', 'telugu', 'punjabi', 'pashto', 'pushto',
  'dut', 'nld', 'dutch', 'ger', 'deu', 'german', 'spa', 'spanish', 'rus', 'russian',
  'chi', 'zho', 'chinese', 'jpn', 'japanese', 'kor', 'korean', 'heb', 'hebrew',
  'ita', 'italian', 'por', 'portuguese', 'som', 'somali', 'swa', 'swahili', 'amh',
  'amharic', 'kur', 'kurdish', 'aze', 'azerbaijani', 'uzb', 'uzbek', 'kaz', 'tatar',
  'alb', 'albanian', 'bos', 'bosnian', 'swe', 'swedish', 'nor', 'norwegian',
  'dan', 'danish', 'fin', 'finnish', 'pol', 'polish', 'ukr', 'ukrainian', 'hin',
  'hindi', 'sin', 'sinhala', 'tha', 'thai', 'vie', 'vietnamese', 'may',
  'grc', 'gre', 'ell', 'el', 'slk', 'slo', 'ces', 'cze', 'hun', 'ron', 'bul',
  'hrv', 'srp', 'mkd', 'lav', 'lit', 'est', 'glg', 'cat', 'eus', 'baq',
  // Languages that used to slip through the English gate: archive.org metadata
  // often declares "English" for a translation into one of these.
  'dv', 'div', 'dhivehi', 'divehi', 'hau', 'hausa', 'dzo', 'dzongkha', 'nep', 'nepali',
  'guj', 'gujarati', 'kan', 'kannada', 'mar', 'marathi', 'ori', 'oriya', 'snd', 'sindhi',
]);

const ARABIC_SCRIPT = /[\u0600-\u06FF]/;
const LATIN_SCRIPT = /[A-Za-z]/;

// "In Urdu", "Urdu translation", "باللغة الأوردية", "بالفارسية" ...
const FOREIGN_CONTENT_MARKERS = [
  /\burdu\b/i,
  /\bpersian\b/i,
  /\bfarsi\b/i,
  /\bindonesian\b/i,
  /\bbahasa\b/i,
  /\bbengali\b/i,
  /\bmalayalam\b/i,
  /\btamil\b/i,
  /\bpunjabi\b/i,
  /\bpashto\b/i,
  /\bturkish\b/i,
  /\bfrench\b/i,
  /\bgerman\b/i,
  /\bspanish\b/i,
  /\brussian\b/i,
  /\bdutch\b/i,
  /\bsinhalese\b/i,
  /\bsinhala\b/i,
  /\bslovak\b/i,
  /\bczech\b/i,
  /\bpolish\b/i,
  /\bgreek\b/i,
  /\bhebrew\b/i,
  /\bswahili\b/i,
  /\bsomali\b/i,
  /\balbanian\b/i,
  /\bbosnian\b/i,
  /\bkurdish\b/i,
  /\bazerbaijani\b/i,
  /\buzbek\b/i,
  /\bkazakh\b/i,
  /\btatar\b/i,
  /\bchinese\b/i,
  /\bjapanese\b/i,
  /\bkorean\b/i,
  /\bvietnamese\b/i,
  /\bhindi\b/i,
  /\bmalay\b/i,
  /\bamharic\b/i,
  // Seen live in the English Quran section: "Holy Quran In Italian Version 2".
  /\bitalian\b/i,
  /\bitaliano\b/i,
  /\bportuguese\b/i,
  /\bportugues\b/i,
  /\bromanian\b/i,
  /\bhungarian\b/i,
  /\bczech\b/i,
  /\bslovak\b/i,
  /\bswedish\b/i,
  /\bnorwegian\b/i,
  /\bdanish\b/i,
  /\bfinnish\b/i,
  /\bukrainian\b/i,
  /\bserbian\b/i,
  /\bcroatian\b/i,
  /\bbulgarian\b/i,
  /\bthai\b/i,
  /\btagalog\b/i,
  /\bfilipino\b/i,
  /\bdhivehi\b/i,
  /\bdivehi\b/i,
  /\bmaldivian\b/i,
  /\bthaana\b/i,
  /\bhausa\b/i,
  /\bdzongkha\b/i,
  /\bnepali\b/i,
  /\bgujarati\b/i,
  /\bkannada\b/i,
  /\bmarathi\b/i,
  /\bsindhi\b/i,
  /باللغة\s*(الإنجليزية|الانجليزية|الفرنسية|الألمانية|التركية|الأوردية|الاوردية|الفارسية|الإندونيسية|الاندونيسية|البنجالية|الملايوية|الهندية|الكورية|اليابانية|الصينية|الروسية|الإسبانية|الاسبانية|الإيطالية|الايطالية|البرتغالية)/,
  /ب(الإنجليزية|الانجليزية|الفرنسية|الألمانية|التركية|الأوردية|الاوردية|الفارسية|الإندونيسية|البنجالية|الكورية|اليابانية|الصينية|الروسية|الإسبانية|الاسبانية|الإيطالية|البرتغالية)/,
];

// Explicit incompleteness announcements. Rejected in every mode: these are the
// only title-level signals we trust, because the item itself says it is partial.
const INCOMPLETE_MARKERS = [
  /\bincomplete\b/i,
  /\bunfinished\b/i,
  /\btruncated\b/i,
  /\bmissing pages?\b/i,
  /\bpartial (?:copy|scan)\b/i,
  /(?:^|\s)غير\s*مكتمل/,
  /(?:^|\s)ناقص(?:ة|ه)?(?:\s|$)/,
  /(?:^|\s)مبتور(?:ة)?(?:\s|$)/,
  /(?:^|\s)نسخة\s*(?:ناقصة|مبتورة|غير\s*كاملة)/,
];

// Structural markers of a single volume / juz' / surah. These are heuristics on
// the title only, so they are used in strict mode and never reject by default.
const PART_MARKERS = [
  /(?:^|[\s\-_/(])(?:ال)?جزء[\s\-_]*(?:\d+|[٠-٩]+|الأول|الاول|الثاني|الثالث|الرابع|الخامس|الأخير|الاخير)/,
  // "مفاتيح الغيب جـ 07": the abbreviated form is how most Arabic scans mark a volume.
  /(?:^|[\s\-_/(])ج[\s.\-\u0640]*(?:\d+|[٠-٩]+)(?=$|[\s,،:)\-_/])/,
  // "الحاوي الكبير (٩)": a bare volume number in brackets closes the title.
  /\(\s*(?:\d{1,2}|[٠-٩]{1,2})\s*\)\s*$/,
  /(?:^|[\s\-_/(])(?:ال)?سورة\s+\S+/,
  /(?:^|\s)القسم\s*(?:الأول|الاول|الثاني|الثالث|[0-9]+|[٠-٩]+)/,
  /\bsurah?\s+\S+/i,
  /\bpart\s*[0-9]+\b/i,
  /\bvol(?:ume)?\.?\s*[0-9]+\b/i,
  /\bbook\s*[0-9]+\s*(?:of|\/)\s*[0-9]+\b/i,
  /\b[0-9]+\s*(?:of|\/)\s*[0-9]+\b/i,
  /[0-9]+\s*\/\s*[0-9]+\s*(?:أجزاء|اجزاء|مجلدات|parts|volumes)/i,
  /\b(?:para|juz|juz'|juzu|juz\u02bc|ajza)\b\s*[0-9]+/i,
  /\bpara\s*[0-9]+\s*(?:to|-|–)\s*[0-9]+/i,
];

const COMPLETE_MARKERS = [
  /(?:^|\s)كامل(?:ة)?(?:\s|$)/,
  /المجموعة\s+الكاملة/,
  /\bcomplete(?:\s+(?:edition|set|work|book))?\b/i,
  /\bfull\s+(?:set|edition|work|book)\b/i,
];

const DEFAULT_MIN_PAGES = 5;

export type CompletenessMode = 'lenient' | 'strict';

export interface CompletenessOptions {
  mode?: CompletenessMode;
  /** imagecount floor; 0 disables the page floor entirely. */
  minPages?: number;
  /** Number of downloadable files in the Archive.org item (0 means unreadable). */
  fileCount?: number;
}

export interface CompletenessVerdict {
  complete: boolean;
  code: 'ok' | 'explicitly-incomplete' | 'empty-file' | 'no-readable-file' | 'too-few-pages' | 'looks-like-part';
  detail?: string;
}

/** `BOOK_COMPLETENESS=strict` opts into the structural (title) heuristics. */
export function completenessMode(): CompletenessMode {
  return (process.env.BOOK_COMPLETENESS || '').trim().toLowerCase() === 'strict' ? 'strict' : 'lenient';
}

/** `MIN_BOOK_PAGES` defaults to 5; set 0 to accept any non-empty scan. */
export function minBookPages(): number {
  const raw = process.env.MIN_BOOK_PAGES;
  if (raw === undefined || raw.trim() === '') return DEFAULT_MIN_PAGES;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_MIN_PAGES;
  return Math.trunc(parsed);
}

function tokensOf(raw?: string | null): string[] {
  const text = asText(raw);
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[[\](){}'"]/g, ' ')
    .split(/[^a-z\u0600-\u06FF]+/)
    .filter(Boolean);
}

function hasForeignContentMarker(text: string): string | null {
  for (const pattern of FOREIGN_CONTENT_MARKERS) {
    const match = text.match(pattern);
    if (match) return match[0];
  }
  return null;
}

/**
 * Structural "this looks like one volume/juz'" heuristic. Used by the strict
 * mode and by the admin UI badge; never a rejection reason on its own.
 */
export function isLikelyPart(title?: string | null, description?: string | null): string | null {
  const haystack = `${asText(title)} ${asText(description)}`.trim();
  if (!haystack) return null;

  for (const marker of COMPLETE_MARKERS) {
    if (marker.test(haystack)) return null;
  }

  for (const pattern of PART_MARKERS) {
    const match = haystack.match(pattern);
    if (match) return match[0];
  }
  return null;
}

function hasIncompleteMarker(text: string): string | null {
  for (const pattern of INCOMPLETE_MARKERS) {
    const match = text.match(pattern);
    if (match) return match[0];
  }
  return null;
}

/**
 * Language gate: unchanged, already covered by fixture tests.
 */
/**
 * Category search on archive.org is loose: "Islamic Finance" returns a report on
 * U.S. sanctions, "New Muslim Guides" returns a naval fleet register, "Arabic
 * Language" returns an art anthology. Everything above filters language and
 * completeness, so those items passed every check while being off-topic.
 *
 * A candidate now needs one Islamic marker in its title, description or subjects.
 * The list is deliberately broad (transliterations, madhhabs, classical authors)
 * so a real book is not dropped for using an unexpected word.
 */
const NON_ISLAMIC_FAITH =
  /mashriqu|bah[áa]['’]?[íi]|baha'?i\b|biblical|\bbible\b|\bchurch\b|\bgospel\b|\bhymn\b|\bsynagogue\b|\btalmud\b|\bmormon|evangel|christian science|\bhindu\b|\bbuddhis|\bsikh\b/i;

const ISLAMIC_TOPIC_MARKERS: RegExp[] = [
  /\bislam/i,
  /\bmuslim/i,
  /\bqur'?an\b/i,
  /\bqur'?anic\b/i,
  /\bkoran\b/i,
  /\bmushaf\b/i,
  /\bhadith\b/i,
  /\bhadîth\b/i,
  /\bsunnah?\b/i,
  /\bfiqh\b/i,
  /\bshari'?ah\b/i,
  /\btawh(eed|id)\b/i,
  /\baqee?dah?\b/i,
  /\btafsir\b/i,
  /\bseerah?\b/i,
  /\bsirah?\b/i,
  /\bprophet\b/i,
  /\bmuhammad\b/i,
  /\bmohammed\b/i,
  /\ballah\b/i,
  /\bimam\b/i,
  /\bmasjid\b/i,
  /\bmosque\b/i,
  /\bdu'?a\b/i,
  /\bdhikr\b/i,
  /\bzikr\b/i,
  /\badhkar\b/i,
  /\bazkar\b/i,
  /\bruqyah\b/i,
  /\bramadan\b/i,
  /\bhajj\b/i,
  /\bumrah\b/i,
  /\bzakat\b/i,
  /\bzakah\b/i,
  /\bsalah\b/i,
  /\bsalat\b/i,
  /\bhalal\b/i,
  /\bharam\b/i,
  /\bsufi(sm)?\b/i,
  /\bsalafi\b/i,
  /\bhanafi\b/i,
  /\bmaliki\b/i,
  /\bshafi'i\b/i,
  /\bhanbali\b/i,
  /\bmadhhab\b/i,
  /\bsahaba\b/i,
  /\bcaliph/i,
  /\bkhilafah\b/i,
  /\bdawah\b/i,
  /\bda'wah\b/i,
  /\bbukhari\b/i,
  /\btirmidhi\b/i,
  /\bnasa'i\b/i,
  /\babu dawud\b/i,
  /\bibn (taymiyyah|qayyim)\b/i,
  /\bghazali\b/i,
  /\bnawawi\b/i,
  /\bdajjal\b/i,
  /\bjannah\b/i,
  /\bjahannam\b/i,
  /\bakhirah?\b/i,
  /\bqiyamah\b/i,
  /\btaqwa\b/i,
  /\bummah\b/i,
  /\bsaliheen\b/i,
  /\briyad\b/i,
  // Arabic-language section: the books that belong there are grammar works.
  /\bnahw\b/i,
  /\bsarf\b/i,
  /\bbalagh/i,
  /\bi'?rab\b/i,
  /\balfiyya\b/i,
  /\bajurrumiyya\b/i,
  // Arabic titles
  /القرآن|القران/,
  /الحديث/,
  /السنة|السنن/,
  /الفقه|الفقهي/,
  /الشريعة|الشريع/,
  /التوحيد|العقيدة|العقائد/,
  /التفسير/,
  /السيرة|الشمائل/,
  /النبي|الرسول|المصطفى/,
  /الإسلام|الاسلام|المسلم/,
  /الصلاة|الزكاة|الصيام|الحج/,
  /الأذكار|الأدعية|الدعاء|الدعوات|الذكر/,
  /الرقائق|المواعظ/,
  /المذهب|الحنفي|المالكي|الشافعي|الحنبلي/,
  /ابن تيمية|ابن القيم/,
  /البخاري|الترمذي|النسائي|أبو داود|مسلم/,
  /الجنة|النار|الآخرة|القيامة|الملائكة/,
  /الصحابة|الخلفاء|التراجم|الأعلام/,
  /الدعوة|العبادات|المعاملات|الفتاوى|الفتوى/,
  /الغزالي|النووي|إحياء علوم|علوم الدين|الدين/,
  /النحو|الصرف|البلاغة|الألفية|الآجرومية|الإعراب|المصحف/
];

export interface TopicVerdict {
  relevant: boolean;
  matched?: string;
}

export function isIslamicTopic(item: {
  title?: string | null;
  description?: string | null;
  subjects?: string[] | string | null;
}): TopicVerdict {
  const subjects = Array.isArray(item.subjects) ? item.subjects.join(' ') : item.subjects || '';
  const haystack = [item.title, item.description, subjects].filter(Boolean).join(' ');
  if (!haystack.trim()) return { relevant: false };

  // "For the celebration of my praise ... First Mashriqu'l-Adhkar" reached the
  // adhkar section twice over: its description mentioned Islam once, and the
  // temple name itself tripped the adhkar marker. A title or subject tag that
  // names another religion decides the question on its own; "Islam and
  // Christianity" still passes because only the other faith's own words are here.
  const evidence = [item.title, subjects].filter(Boolean).join(' ');
  if (NON_ISLAMIC_FAITH.test(evidence)) return { relevant: false };

  for (const marker of ISLAMIC_TOPIC_MARKERS) {
    const match = haystack.match(marker);
    if (match) return { relevant: true, matched: match[0] };
  }
  return { relevant: false };
}

export function evaluateLanguage(book: GateInput, lang: LibraryLang): LanguageVerdict {
  const title = asText(book.title);
  const description = asText(book.description);
  const tokens = tokensOf(book.language);
  const isArabicDeclared = tokens.some((token) => ARABIC_TOKENS.has(token));
  const isEnglishDeclared = tokens.some((token) => ENGLISH_TOKENS.has(token));
  const foreignTokens = tokens.filter((token) => FOREIGN_LANGUAGE_TOKENS.has(token));
  const foreignMarker = hasForeignContentMarker(`${title} ${description}`);

  if (lang === 'ar') {
    if (foreignTokens.length > 0 && !isArabicDeclared) {
      return { ok: false, code: 'language-mismatch', detail: `language=${asText(book.language)}` };
    }
    if (isArabicDeclared) {
      if (foreignMarker) {
        return { ok: false, code: 'foreign-language-title', detail: foreignMarker };
      }
      return { ok: true, code: 'ok' };
    }
    if (foreignMarker) {
      return { ok: false, code: 'foreign-language-title', detail: foreignMarker };
    }
    if (!ARABIC_SCRIPT.test(title)) {
      return {
        ok: false,
        code: tokens.length === 0 ? 'unknown-language' : 'language-mismatch',
        detail: `language=${asText(book.language) || '∅'}`,
      };
    }
    return { ok: true, code: 'ok' };
  }

  if (foreignTokens.length > 0 && !isEnglishDeclared) {
    return { ok: false, code: 'language-mismatch', detail: `language=${asText(book.language)}` };
  }
  if (foreignMarker) {
    return { ok: false, code: 'foreign-language-title', detail: foreignMarker };
  }
  // English titles may quote Arabic phrases; only reject when Arabic dominates.
  const latinChars = (title.match(/[A-Za-z]/g) || []).length;
  const arabicChars = (title.match(/[\u0600-\u06FF]/g) || []).length;
  if (latinChars === 0 || arabicChars > latinChars) {
    return {
      ok: false,
      code: tokens.length === 0 ? 'unknown-language' : 'language-mismatch',
      detail: `language=${asText(book.language) || '∅'}`,
    };
  }
  return { ok: true, code: 'ok' };
}

/**
 * Completeness gate. The default ("lenient") mode only rejects what is provably
 * broken: an explicit "incomplete" label, an empty scan, an item with no
 * downloadable file, or a page count below MIN_BOOK_PAGES (default 5).
 * A title that merely looks like a volume/juz' is NOT a rejection reason unless
 * BOOK_COMPLETENESS=strict is set.
 */
export function isCompleteCopy(book: GateInput, options: CompletenessOptions = {}): CompletenessVerdict {
  const mode = options.mode ?? completenessMode();
  const minPages = options.minPages ?? minBookPages();

  const incompleteMarker = hasIncompleteMarker(`${asText(book.title)} ${asText(book.description)}`);
  if (incompleteMarker) {
    return { complete: false, code: 'explicitly-incomplete', detail: incompleteMarker };
  }

  if (typeof options.fileCount === 'number' && options.fileCount <= 0) {
    return { complete: false, code: 'no-readable-file', detail: 'no downloadable file in the item' };
  }

  const imagecount = typeof book.imagecount === 'number' && Number.isFinite(book.imagecount)
    ? book.imagecount
    : null;

  if (imagecount !== null && imagecount <= 0) {
    return { complete: false, code: 'empty-file', detail: `imagecount=${imagecount}` };
  }

  if (imagecount !== null && minPages > 0 && imagecount < minPages) {
    return { complete: false, code: 'too-few-pages', detail: `imagecount=${imagecount} < ${minPages}` };
  }

  if (mode === 'strict') {
    const partMarker = isLikelyPart(book.title, book.description);
    if (partMarker) {
      return { complete: false, code: 'looks-like-part', detail: partMarker };
    }
  }

  return { complete: true, code: 'ok' };
}

const ISLAMIC_KEYWORDS = [
  'islam', 'quran', 'hadith', 'sunnah', 'prophet', 'allah', 'muslim',
  'sharia', 'fiqh', 'tafsir', 'seerah', 'iman', 'aqeedah'
];

/** Bonus applied when the item is already stored as verified in the database. */
export const VERIFIED_BONUS = 10;

/**
 * Relevance score for English candidates (0..7). This is the dashboard's
 * original English heuristic: declared English +1, Islamic topic +5, Latin
 * title +1. It ranks candidates; it never proves the language — that is
 * `evaluateLanguage` plus `englishTextVerdict`.
 */
export function englishConfidence(book: GateInput): number {
  const haystack = `${asText(book.title)} ${asText(book.description)}`.toLowerCase();
  const declared = asText(book.language).toLowerCase();

  let score = 0;
  if (ENGLISH_TOKENS.has(declared) || declared.includes('eng')) score += 1;
  if (ISLAMIC_KEYWORDS.some((keyword) => haystack.includes(keyword))) score += 5;
  if (LATIN_SCRIPT.test(asText(book.title))) score += 1;
  return score;
}

export function confidenceLevel(score: number): 'high' | 'medium' | 'low' {
  if (score >= VERIFIED_BONUS) return 'high';
  if (score >= 6) return 'medium';
  return 'low';
}

/** Below this Latin-letter share the text is clearly not English. */
export const OCR_REJECT_RATIO = 0.15;
/** At or above this share the text is English enough to mark the book verified. */
export const OCR_VERIFY_RATIO = 0.5;

const LATIN_LETTERS = /[A-Za-z\u00C0-\u024F]/g;
// Greek, Cyrillic, Hebrew, Arabic, Thaana, Indic, Thai, Georgian, CJK, Hangul.
const NON_LATIN_LETTERS =
  /[\u0370-\u052F\u0590-\u08FF\u0900-\u0DFF\u0E00-\u0E7F\u10A0-\u10FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g;

export interface TextVerdict {
  latinRatio: number;
  /** Share of words that are common English function words. */
  stopwordRatio: number;
  letters: number;
  /** False only when the sample is clearly not English. */
  english: boolean;
  /** True when the sample is English enough to store `is_english_verified`. */
  verified: boolean;
}

// OCR of a non-Latin script often comes out as meaningless ASCII, so a Latin
// letter share alone would mark it verified. Real prose is full of these.
const ENGLISH_STOPWORDS = new Set([
  'the', 'and', 'of', 'in', 'to', 'is', 'that', 'for', 'with', 'was', 'this',
  'not', 'are', 'from', 'his', 'by', 'as', 'at', 'be', 'on', 'it', 'which'
]);
const MIN_OCR_WORDS = 50;
const MIN_STOPWORD_RATIO = 0.04;
const MIN_DISTINCT_STOPWORDS = 3;

/**
 * Content check on a sample of the item's OCR text. Metadata says "English" for
 * plenty of translations into other languages, so a verified flag without text
 * evidence is meaningless.
 */
export function englishTextVerdict(sample: string): TextVerdict {
  // Script ranges instead of \p{L}: the project's TS target predates the `u` flag.
  const latin = (sample.match(LATIN_LETTERS) || []).length;
  const other = (sample.match(NON_LATIN_LETTERS) || []).length;
  const letters = latin + other;

  const words = sample.toLowerCase().match(/[a-z]{2,}/g) || [];
  const hits = words.filter((word) => ENGLISH_STOPWORDS.has(word));
  const stopwordRatio = words.length > 0 ? hits.length / words.length : 0;
  const distinctStopwords = new Set(hits).size;

  if (letters < 50) {
    return { latinRatio: 0, stopwordRatio, letters, english: true, verified: false };
  }

  const latinRatio = latin / letters;
  return {
    latinRatio,
    stopwordRatio,
    letters,
    english: latinRatio >= OCR_REJECT_RATIO,
    verified:
      latinRatio >= OCR_VERIFY_RATIO &&
      words.length >= MIN_OCR_WORDS &&
      stopwordRatio >= MIN_STOPWORD_RATIO &&
      distinctStopwords >= MIN_DISTINCT_STOPWORDS
  };
}

export interface SectionVerdict {
  ok: boolean;
  reason?: 'irrelevant-topic' | 'off-section';
}

/**
 * Whether a candidate belongs in a section. Religious sections still need an
 * Islamic topic plus their own requirement; the non-religious sections skip the
 * Islamic check and rely on the requirement alone, because applying both left
 * "Pharmacy" unable to accept a pharmacy book.
 */
export function evaluateSectionFit(
  categorySlug: string | undefined | null,
  item: { title?: string | null; author?: string | null; subjects?: string[] | string | null; description?: string | null }
): SectionVerdict {
  const fitsSection = sectionRequirementMatches(categorySlug || undefined, {
    title: item.title,
    author: item.author,
    subjects: item.subjects
  });

  if (isGeneralSection(categorySlug)) {
    return fitsSection ? { ok: true } : { ok: false, reason: 'off-section' };
  }

  if (!isIslamicTopic({ title: item.title, description: item.description, subjects: item.subjects }).relevant) {
    return { ok: false, reason: 'irrelevant-topic' };
  }
  return fitsSection ? { ok: true } : { ok: false, reason: 'off-section' };
}
