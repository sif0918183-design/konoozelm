/**
 * Language and completeness gates for Archive.org candidates.
 *
 * These are the single source of truth used by the admin suggestion API, the
 * bulk-add API and the automation script, so a book can never reach the
 * database without passing the same checks.
 */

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
  /باللغة\s*(الإنجليزية|الانجليزية|الفرنسية|الألمانية|التركية|الأوردية|الاوردية|الفارسية|الإندونيسية|الاندونيسية|البنجالية|الملايوية|الهندية)/,
  /ب(الإنجليزية|الانجليزية|الفرنسية|الألمانية|التركية|الأوردية|الاوردية|الفارسية|الإندونيسية|البنجالية)/,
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
  /(?:^|[\s\-_/(])(?:ال)?جزء\s*(?:\d+|[٠-٩]+|الأول|الاول|الثاني|الثالث|الرابع|الخامس|الأخير|الاخير)/,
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
