/**
 * The scanned text archive.org keeps beside every item is megabytes of OCR, and
 * its quality swings wildly: some scans read cleanly, others come out as
 * visual-order letter soup or Latin noise. A page that shows soup is worse than
 * a page that shows nothing, so an excerpt has to earn its place.
 */
// The Arabic block U+0600-U+06FF also carries punctuation ("،" "؛" "؟"), marks
// and digits. Counting those as letters made a lone "؛" look like a one-letter
// word, and the punctuation was deleted from the passage as if it were damage.
const ARABIC_LETTERS = '\u0621-\u063A\u0641-\u064A\u066E-\u06D3\u06FA-\u06FC';
const LETTERS = new RegExp(`[A-Za-z${ARABIC_LETTERS}]`, 'g');
const ARABIC_ONLY = new RegExp(`[${ARABIC_LETTERS}]`, 'g');
const countLetters = (text: string) => (text.match(LETTERS) || []).length;

/**
 * Six books whose scans are damaged at the word level: the letters are Arabic
 * and the statistics of the passage look like prose, so no rule separated them
 * from sound hadith or poetry - a rule that tried rejected the hadith first.
 * They are named here by identifier instead, and only their passage is withheld:
 * the book, its row, its OCR, its description and its files are untouched.
 * Adding an id here is a review decision, not a quality rule.
 */
export const SUPPRESSED_EXCERPTS = new Set([
  'AAlexandrina-000008',
  '000036_201807',
  '01083-pdf',
  'AAlexandrina-011097',
  'AAlexandrina-012624',
  'alfirdwsiy1433_gmail_004_20180212_0642',
]);

export function isExcerptSuppressed(identifier: string | null | undefined): boolean {
  return Boolean(identifier && SUPPRESSED_EXCERPTS.has(identifier));
}

/**
 * The stored object keeps its passage; the page that renders it gets a copy
 * without one. Nothing else on the object changes, so the metadata, the OCR
 * link and the description stay exactly as the sweep wrote them.
 */
export function withoutSuppressedExcerpt<T extends { excerpt?: string | null }>(
  identifier: string | null | undefined,
  meta: T | null,
): T | null {
  if (!meta || !isExcerptSuppressed(identifier)) return meta;
  return { ...meta, excerpt: null };
}

/**
 * The public copy of a stored object, as `/book-meta/<id>` answers it. The
 * withheld field is removed from this copy only: the object in R2 keeps its
 * passage and the admin read path keeps serving it, so the decision stays
 * reversible and nothing is lost.
 */
export function publicStoredMeta<T extends { excerpt?: unknown }>(
  identifier: string | null | undefined,
  meta: T | null,
): T | null {
  if (!meta || !isExcerptSuppressed(identifier)) return meta;
  const copy: Record<string, unknown> = { ...meta };
  delete copy.excerpt;
  return copy as T;
}

/**
 * Whether the stored passage of a book is final. A withheld book is final even
 * when its passage looks repairable or carries an old version, because nothing
 * may write a passage for it - not a repair, not a refill, not a version bump.
 * The decision is pure so a run can be verified without touching any storage.
 */
export function excerptIsSettled(state: {
  identifier: string | null | undefined;
  storedVersion: number | undefined;
  suspect: boolean;
  missing: boolean;
}): boolean {
  if (isExcerptSuppressed(state.identifier)) return true;
  return state.storedVersion === EXCERPT_VERSION && !state.suspect && !state.missing;
}

const MIN_EXCERPT = 250;
/** Lines a front-matter block may span between two markers and still be one page. */
const FRONT_MATTER_GAP = 25;
/** How much text makes a paragraph, counted across the lines it was wrapped on. */
const PARAGRAPH_LINE = { ar: 110, en: 150 } as const;
/** The lines a wrapped paragraph may span. */
const PARAGRAPH_LINES = 8;
const MAX_EXCERPT = 1400;
const SENTENCE_ENDS = ['. ', '؟ ', '! ', '۔ ', ': '];

/**
 * Measured on a de-diacritised copy: a fully vocalised passage never contains
 * the bare " من " this list looks for, which is why a mushaf read as unreadable.
 * The list carries connectors that classical and modern prose both use, so a
 * passage is not punished for preferring one register.
 */
const ARABIC_STOP = [' من ', ' في ', ' على ', ' أن ', ' الذي ', ' هذا ', ' عن ', ' بن ',
  ' إلى ', ' ما ', ' لا ', ' إن ', ' مع ', ' كان ', ' بين ', ' بعد ', ' قبل ', ' كما ',
  ' حتى ', ' أو ', ' ثم ', ' كل ', ' غير ', ' منذ ', ' هو ', ' هي ', ' قال ', ' وقد '];
const LATIN_STOP = [' the ', ' of ', ' and ', ' to ', ' in ', ' that ', ' is ', ' for '];

/**
 * One-letter and two-letter words that are words, not fragments. Without these
 * lists every "و" and "به" - and every "a", "of" and "to" - counts as damage and
 * a clean page looks broken. Kept per language: the two sets share no members.
 */
const ARABIC_SHORT = new Set(('و ب ل ف ك أ ا ما لا من في هو هي قد بل عن أن إن أو ثم كل لم لن هل يا إذ أم أي ' +
  'ذو ذي به له هم هن أنا أنت نحن إلا ألا ولا فلا وما ولم فما لما إنه أنه كذا هكذا على إلى مع هذا هذه ذلك ' +
  'تلك التي الذي الذين كان كانت ' +
  // two-letter words that carry the sense of a sentence: رب العالمين, كما, لو,
  // عند, بين, بعد, قبل. Dropping them would leave the passage missing its words.
  'رب كم ذا كي لو كي كأي بلى نعم سوف حيث عند بعد قبل بين دون فوق تحت نحو حول ضمن عبر خلال ضد ' +
  'مع لما كلا كأن لكن ليت لعل عسى حال غير سوى لدى منذ لدى هنا هناك').split(/\s+/));
const ENGLISH_SHORT = new Set(('a an the of to in is it as at be by do go he if me my no on or so up us we i ' +
  'am are was were has had his her its our out off day get got him how man new now old one see two way who ' +
  'boy did let put say she too use all and but for not you can may per via etc vs ie eg id de la el al ' +
  'du le et da di do ex sub non pre pro co re un il lo ' +
  // single letters and abbreviations that carry meaning in a reference: p. 19,
  // pp. 114-131, vol. 2, cf. above, ed. cit., ibid.
  'p pp v c n l r f vol vols no nos cf ed eds tr trans fig figs chap ch sec pt ser col cols ms mss ibid op ' +
  'art arts supp app append').split(/\s+/));

/**
 * The first pages of a scan are the title page and the copyright page: publisher,
 * edition, phone numbers, sometimes a hand-written note the OCR mangled. They
 * pass a readability test on their own, so they are removed by what they say.
 */
const FRONT_MATTER = [
  // "حقوق النشر" alone is a topic a book can discuss; the notice says "محفوظة".
  /حقوق (?:الطبع|النشر|المؤلف) (?:محفوظة|محمية)/,
  /جميع الحقوق (?:محفوظة|محمية)/,
  /^(?:حقوق|جميع الحقوق)\b/,
  /^الطبعة(?:\s|$)/,
  /^\s*(?:ISBN|ردمك)/i,
  /^(?:دار|مؤسسة|مكتبة|مطبعة|شركة)(?:\s|$)/,
  /(?:هاتف|تليفون|فاكس|ص\.?\s*ب\b|البريد الإلكتروني|www\.|@)/i,
  /الناشر(?:\s|$)/,
  /©/,
  /(?:^|\s)(?:table of contents|contents)(?:\s|$)/i,
  // Anchored to the phrases a copyright page uses: a bare "permission" or
  // "reproduced" also appears in ordinary prose ("reproduced in full at p. 19")
  // and used to delete the whole line that carried it.
  /copyright|all rights reserved|no part of this|without (?:the )?(?:prior )?permission|permission of the publisher|retrieval system|published by|printed by|printed in/i,
  // The Arabic prohibition paragraph that sits under "حقوق الطبع محفوظة", and
  // the French/German/Spanish line that is printed with it on imported editions.
  /(?:ويحظر|يحظر|يمنع) (?:طبع|نسخ|تصوير|نشر|إعادة)/,
  /إعادة (?:تنضيد|طبع|تصوير|نشر) الكتاب/,
  /أشرطة كاسيت|إدخاله على (?:الكمبيوتر|الحاسوب)|برمجته على أسطوانات/,
  /(?:دون|بدون) إذن (?:مكتوب|خطي|مسبق|صريح)/,
  /tous droits réservés|alle rechte vorbehalten|todos los derechos|tutti i diritti|reservados todos/i,
  /library of congress|british library|isbn|catalog(?:ue|ing) (?:card|record)/i,
  /^(?:فهرس|المحتويات)(?:\s|$)/,
  // Author biographies sit on the back cover and read like prose, so they are
  // recognised by the sentences that only a biography contains.
  /^و?[ُ]?لد (?:في|سنة|عام|بمدينة)/,
  /^تلقى (?:تعليمه|دراسته|علومه)/,
  /^حصل على (?:الشهادة|الماجستير|الدكتوراه|الإجازة|البكالوريوس|دبلوم)/,
  /^عمل (?:أستاذ|مدرس|محاضر|مفتش|قاض|إمام|خطيب)/,
  /^(?:عضو|رئيس|نائب رئيس|أمين|أمين عام|مقرر) (?:المجلس|مجلس|اللجنة|لجنة|مجمع|رابطة|الجمعية|جمعية|المعهد|معهد|الهيئة|هيئة)/,
  /^(?:الرئيس|الأمين العام|الوكيل) (?:الحالي|السابق|العام)/,
  /^له (?:عدة|العديد|من|أكثر من) (?:مؤلفات|كتب|أبحاث|دراسات)/,
  /^من (?:مؤلفاته|كتبه|أعماله|آثاره)/,
  /^حقق (?:كتاب|كتب)/,
  /^(?:شارك|أسهم|ساهم) (?:بتأسيس|في تأسيس)/,
  /^(?:language editing|translated by|translation|edited by|revised by|proofread by)\b/i,
  /^(?:نشرت الطبعة الأصلية|هذه الترجمة|ترجمة:|مراجعة:|تحرير:)/,
  /^(?:he was born|born in|he received|he obtained|he studied|he graduated|he worked as|he is the author|author of|professor of|dr\.)/i
];

/**
 * The same letters with the marks removed and the variants folded together.
 * Used only to compare and to count. The stored passage keeps its own letters,
 * because normalising what the visitor reads would rewrite the book.
 */
function measured(text: string): string {
  return text
    .replace(/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
}

function isFrontMatter(line: string): boolean {
  return FRONT_MATTER.some((pattern) => pattern.test(line));
}

/**
 * Page numbers, running heads and scanner artefacts carry no meaning. Measured
 * on the line as printed: normalising here would change which line opens the
 * passage, and the passage must not move because a measurement changed.
 */
function isNoise(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 12) {
    // A short line is a page number or a running head, not text, unless it
    // carries letters: OCR wraps the last word of a paragraph onto a line of its
    // own, and dropping it cost the paragraph its final word. A Latin running
    // head is upper case throughout, which tells it from a wrapped word.
    const letters = /[A-Za-z\u0600-\u06FF]/.test(trimmed);
    const runningHead = /^[^a-z]*$/.test(trimmed) && /[A-Z]/.test(trimmed);
    return !letters || runningHead;
  }
  // Divided by the line without its marks: a vocalised page is half marks, and
  // counting them as noise characters threw the whole mushaf line away.
  const bare = measured(trimmed);
  return countLetters(bare) / bare.length < 0.6;
}

/**
 * Real prose repeats its language's glue words several times per thousand
 * characters and settles at a stable word length. Garbled OCR does neither:
 * the words arrive reversed, or with the spaces in the wrong places.
 */
function stopDensity(text: string, lang: 'ar' | 'en'): number {
  const padded = ` ${measured(text).toLowerCase()} `;
  const stops = lang === 'ar'
    ? ARABIC_STOP.map((word) => ` ${measured(word).trim()} `)
    : LATIN_STOP;
  const hits = stops.reduce((total, word) => total + padded.split(word).length - 1, 0);
  // Divided by the length that was counted, not the raw one: a vocalised page
  // carries as many marks as letters and would otherwise score half as dense.
  return (hits * 1000) / Math.max(measured(text).length, 1);
}

export function looksReadable(text: string, lang: 'ar' | 'en'): boolean {
  const flat = measured(text);
  const letters = countLetters(flat);
  if (letters < MIN_EXCERPT * 0.6) return false;

  const arabicShare = (flat.match(ARABIC_ONLY) || []).length / letters;
  if (lang === 'ar' ? arabicShare < 0.9 : arabicShare > 0.2) return false;

  if (stopDensity(text, lang) < 10) return false;

  const tokens = flat.split(/\s+/).filter(Boolean);
  if (tokens.length < 20) return false;
  const average = tokens.reduce((total, token) => total + token.length, 0) / tokens.length;
  // Measured without the marks, so the floor sits below the printed one: a
  // children's page of short sentences scores 3.75 and is perfectly readable.
  // A contents page is not caught here - it is caught by its length and by the
  // absence of connectors - so the floor is not doing that work.
  return average >= 3.3 && average <= 8;
}

/**
 * The density that decides where the body starts, kept exactly as it was before
 * the measurement was normalised: the opening line of a passage is a published
 * position, not a score to be re-tuned.
 */
const LEGACY_ARABIC_STOP = [' من ', ' في ', ' على ', ' أن ', ' الذي ', ' هذا ', ' عن ', ' بن '];
function legacyDensity(text: string, lang: 'ar' | 'en'): number {
  const padded = ` ${text.toLowerCase()} `;
  const stops = lang === 'ar' ? LEGACY_ARABIC_STOP : LATIN_STOP;
  const hits = stops.reduce((total, word) => total + padded.split(word).length - 1, 0);
  return (hits * 1000) / Math.max(text.length, 1);
}

/**
 * A line of real prose has enough words to be a sentence and words long enough
 * to be words. The title page, the copyright page and the scanner's mangling of
 * both fail on one count or the other.
 */
function isProseLine(line: string, lang: 'ar' | 'en'): boolean {
  // A contents entry also opens with words, but it ends in a folio and carries
  // no sentence punctuation; counting those as prose put the passage inside a
  // table of contents.
  if (/[\d\u0660-\u0669]{1,4}\s*$/.test(line) && !/[.!?…:;»"”]\s*$/.test(line)) return false;
  const tokens = line.split(/\s+/).filter(Boolean);
  if (tokens.length < 6) return false;
  const average = tokens.reduce((total, token) => total + token.length, 0) / tokens.length;
  if (average < 4.2 || average > 9) return false;
  return legacyDensity(line, lang) >= 10;
}

/**
 * A title page and the copyright page that follows it are the same page type in
 * every language, and on a bad scan they are the worst text in the file. They
 * are recognised by the phrases printed on them, counted across the head rather
 * than per line, because the OCR breaks the paragraph into fragments of two or
 * three words and a per-line test sees none of them whole.
 */
const FRONT_PAGE_MARKERS = [
  // A title page is the same page type as the copyright page: the series list,
  // the city pair of the imprint, the cover note, the CIP block.
  /^brill\b/i, /leiden\s*[-–|·]\s*boston/i, /titles published in this series/i,
  /library of congress cataloging/i, /cover illustration/i, /^volume\s+\d+$/i,
  /^published by\b/i, /typeset in the multilingual/i,
  // The cataloguing-in-publication block printed on the verso of the title page
  // of every Brill and KITLV edition. It is front matter to skip, not a record
  // to refuse: a body may follow it.
  /^names?:\s/i, /^title:\s/i, /^description:\s/i, /^summary:\s/i, /^series:\s/i,
  /includes bibliographical references/i, /provided by publisher/i,
  /^ISBN[\s:]/i, /^ISSN[\s:]/i, /^[A-Z]{1,3}\d{3,}\b/,
  // A contents page: dot leaders that end in a folio number.
  /(?:\.{3,}|·{3,})\s*\d+\s*$/,
  /^(?:contents|table of contents|list of (?:illustrations|tables|abbreviations))\b/i,
  /copyright/i, /all rights reserved/i, /no part of this/i, /retrieval system/i,
  /droits réservés|droits exclusifs/i, /exclusive rights/i, /alle rechte|todos los derechos|tutti i diritti/i,
  /(?:ويحظر|يحظر|يمنع) (?:طبع|نسخ|تصوير|نشر|إعادة)/, /إعادة تنضيد/, /أشرطة كاسيت/,
  /أسطوانات|بموافقة (?:الناشر|المؤلف)/, /(?:دون|بدون) إذن (?:مكتوب|خطي|مسبق|صريح)/,
  /photocopier|d'enregistrer|interdit/i, /may be translated|stored in a data/i,
];

/**
 * A cataloguing record (ERIC, a library card, a metadata export) is not a book:
 * its field labels repeat down the head and everything under them is metadata
 * about the item, including the abstract. It is refused rather than skipped.
 */
const RECORD_MARKERS = [
  /^ED\s?\d{3}/i, /document resume/i, /^descriptors\b/i, /^spons agency\b/i,
  /^report no\b/i, /^pub date\b/i, /^edrs price\b/i, /^available from\b/i,
  /^contract no\b/i, /^personal author\b/i, /^journal citation\b/i, /^clearinghouse\b/i,
];

/** The first line that starts a run of prose: a title page has none. */
function firstProseRun(lines: string[], lang: 'ar' | 'en', from = 0): number {
  for (let index = from; index < lines.length; index++) {
    if (!isProseLine(lines[index], lang)) continue;
    let prose = 0;
    for (let ahead = index; ahead < Math.min(lines.length, index + 6); ahead++) {
      if (isProseLine(lines[ahead], lang)) prose += 1;
    }
    if (prose >= 3) return index;
  }
  return -1;
}

/** The body starts at the first line followed by more prose, not at line one. */
function findBodyStart(lines: string[], lang: 'ar' | 'en', from = 0): number {
  const at = firstProseRun(lines, lang, from);
  return at >= 0 ? at : from > 0 ? -1 : 0;
}

/**
 * What makes one token damaged, and nothing else. Judged on the token alone so
 * that a bad line costs the words it damaged, not the paragraph around it: the
 * whole-chunk rule threw away clean prose that shared a chunk with a stray
 * digit, and it threw away poetry lines whose only fault was being short.
 */
function tokenFault(token: string, lang: 'ar' | 'en'): string | null {
  const latin = /[A-Za-z]/.test(token);
  const arabic = ARABIC_ONLY.test(token);
  ARABIC_ONLY.lastIndex = 0;
  const digit = /[0-9\u0660-\u0669]/.test(token);
  const letters = measured((token.match(LETTERS) || []).join(''));
  // Punctuation is left alone: a lone "ۛ" in a mushaf or a dash between two
  // numbers is part of what the page shows, and dropping it would edit the text.
  if (!letters && !digit) return null;
  // A word that carries both scripts is a scanner artefact in either language.
  if (latin && arabic) return 'two-scripts';
  if (lang === 'ar') {
    if (latin) return 'latin-word';
    if (digit) {
      if (!letters) return 'stray-digit';
      // ١٤١٨هـ and ١٩٨٩م are dates. The marker is a single ه or م, so the token
      // is kept rather than shredded for carrying a digit.
      if (/^[\u0647\u0645\u06BE]$/.test(letters)) return null;
      return 'digit-in-word';
    }
    // Only a lone letter is damage. Two-letter Arabic words are everywhere in
    // this collection - بن in every isnad, رب in every opening - and a rule that
    // counted them as broken words deleted them from the passage.
    if (letters.length === 1 && !ARABIC_SHORT.has(letters)) return 'fragment';
    return null;
  }
  // English: Islamic terms, names and titles arrive in Arabic script and are
  // normal in this collection, so an Arabic token is never a fault on its own.
  // A decade ("1920s") and an ordinal ("19th") are dates, not damage; the
  // boundary keeps "1920s," whole.
  if (digit && /[A-Za-z][0-9]|[0-9][A-Za-z]/.test(token) && !/^\d+(?:st|nd|rd|th|s)\b/i.test(token)) {
    return 'digit-in-word';
  }
  // "1920s" carries one letter, but it is a decade, not a broken word.
  if (!digit && letters.length === 1 && !ENGLISH_SHORT.has(letters.toLowerCase())) return 'fragment';
  return null;
}

/** Removes the damaged tokens and keeps every word that reads. */
export function gatePassage(passage: string, lang: 'ar' | 'en' = 'ar'): { text: string; removed: number; faults: string[] } {
  const tokens = passage.split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  const counts = new Map<string, number>();
  for (const token of tokens) {
    const fault = tokenFault(token, lang);
    if (fault) {
      counts.set(fault, (counts.get(fault) || 0) + 1);
      continue;
    }
    kept.push(token);
  }
  const faults: string[] = [];
  counts.forEach((count, fault) => faults.push(`${fault}:${count}`));
  return { text: kept.join(' '), removed: tokens.length - kept.length, faults };
}

export function extractExcerpt(
  raw: string,
  lang: 'ar' | 'en' = 'ar',
  limit = MAX_EXCERPT,
  identifier?: string,
): string | undefined {
  if (isExcerptSuppressed(identifier)) return undefined;

  const rawLines = raw
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  // Page types are read on the page as printed, before the short lines are
  // dropped: a record's field labels are three words long and never reach the
  // filtered list, and half the lines of a title page are short too.
  if (rawLines.slice(0, 20).filter((line) => RECORD_MARKERS.some((pattern) => pattern.test(line))).length >= 3) {
    return undefined;
  }

  // A title or copyright page is skipped rather than judged: what follows it is
  // the body, and when nothing follows it there is no passage to show.
  // The front matter sits at the top of the file. The window reaches far enough
  // to take in a contents page that follows the title page, and a marker only
  // counts when the first one appears in the opening lines.
  const head = rawLines.slice(0, 140);
  const markedAt = head
    .map((line, at) => (FRONT_PAGE_MARKERS.some((pattern) => pattern.test(line)) ? at : -1))
    .filter((at) => at >= 0);
  // The front matter is one block at the top of the file, so a marker extends
  // the skip only while it sits close to the previous one. A paragraph of the
  // text ends the block: it is read as the run of lines around the marker, not
  // as one long line, because OCR wraps a paragraph over several short ones.
  const frontMatterLine = (line: string) =>
    !line.trim() ||
    isNoise(line) ||
    isFrontMatter(line) ||
    FRONT_PAGE_MARKERS.some((pattern) => pattern.test(line));
  const proseAround = (at: number, step: -1 | 1) => {
    let total = 0;
    for (let line = at + step, seen = 0; line >= 0 && line < rawLines.length && seen < PARAGRAPH_LINES; line += step, seen++) {
      if (frontMatterLine(rawLines[line])) break;
      total += rawLines[line].trim().length;
    }
    return total;
  };
  let skipTo = 0;
  if (markedAt.length >= 2 && markedAt[0] < 30) {
    let last = markedAt[0];
    for (const at of markedAt.slice(1)) {
      if (at - last > FRONT_MATTER_GAP) break;
      // A marker inside running text has a paragraph on each side of it. Front
      // matter does not: a series list or a CIP entry is followed by another
      // marker or by a short line, so the block keeps going through it.
      if (proseAround(at, -1) >= PARAGRAPH_LINE[lang] && proseAround(at, 1) >= PARAGRAPH_LINE[lang]) break;
      last = at;
    }
    skipTo = last + 1;
  }

  // A contents page whose entries carry no dot leaders is read by their shape:
  // a line that ends in a folio and carries no sentence punctuation. Two in a
  // row are needed, so a prose line that happens to end in a date does not move
  // the start.
  const contentsEntry = (line: string) =>
    /[\d\u0660-\u0669]{1,4}\s*$/.test(line) && !/[.!?…:;»"”]\s*$/.test(line) && line.split(/\s+/).length <= 14;
  let skippedContents = 0;
  while (skipTo + skippedContents < rawLines.length && contentsEntry(rawLines[skipTo + skippedContents])) {
    skippedContents += 1;
  }
  const startAt = skippedContents >= 2 ? skipTo + skippedContents : skipTo;

  const kept = rawLines
    .map((line, position) => ({ line, position }))
    .filter((entry) => !isNoise(entry.line) && !isFrontMatter(entry.line));
  const lines = kept.map((entry) => entry.line);
  const firstAfterSkip = kept.findIndex((entry) => entry.position >= startAt);
  const from = startAt === 0 ? 0 : firstAfterSkip < 0 ? lines.length : firstAfterSkip;

  const start = findBodyStart(lines, lang, from);
  if (start < 0) return undefined;

  const cleaned = lines
    .slice(start)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < MIN_EXCERPT) return undefined;

  let excerpt = cleaned;
  if (excerpt.length > limit) {
    const head = excerpt.slice(0, limit);
    const cut = Math.max.apply(null, SENTENCE_ENDS.map((end) => head.lastIndexOf(end)));
    excerpt = (cut > MIN_EXCERPT ? head.slice(0, cut + 1) : head).trim();
  }

  // The scanner's worst output often sits inside an otherwise good passage, so
  // the damaged tokens are removed first and only what remains is judged: a
  // passage is not rejected for a fault that the gate was about to remove.
  const gated = gatePassage(excerpt, lang);
  if (gated.text.length < MIN_EXCERPT) return undefined;

  // A passage can still run off the end of the good pages, so the tail is cut
  // back to the last block that reads - but only when the passage needs it. A
  // passage that already reads is kept whole; trimming it would shorten a good
  // page for no reason. Counting in words keeps the cut out of the middle of
  // one, which used to leave half a word at the end.
  let trimmed = gated.text;
  if (!looksReadable(trimmed, lang)) {
    const words = trimmed.split(' ');
    const blocks: string[] = [];
    for (let at = 0; at < words.length; at += 60) blocks.push(words.slice(at, at + 60).join(' '));
    while (blocks.length > 1 && !readsLoose(blocks[blocks.length - 1], lang)) blocks.pop();
    trimmed = blocks.join(' ').trim();
  }

  // Trimming shortened what was measured, so the result is measured again: a
  // 400-character fragment can fall outside every bound while the full passage
  // that passed no longer exists.
  if (trimmed.length < MIN_EXCERPT || !looksReadable(trimmed, lang)) return undefined;
  return trimmed;
}

/** Looser than looksReadable: judges one chunk, not a whole passage. */
function readsLoose(text: string, lang: 'ar' | 'en'): boolean {
  const tokens = measured(text).split(/\s+/).filter(Boolean);
  if (tokens.length < 15) return true;
  const average = tokens.reduce((total, token) => total + token.length, 0) / tokens.length;
  if (average < 3.6 || average > 9) return false;
  return stopDensity(text, lang) >= 8;
}

export const EXCERPT_BYTES = 16000;
/** Bump when the extraction rules change, so stored passages are re-examined. */
export const EXCERPT_VERSION = 2;

/**
 * A stored passage is worth re-extracting when it opens on front matter or
 * biography, or when it runs off into the scanner's worst pages.
 */
export function needsRepair(excerpt: string, lang: 'ar' | 'en'): boolean {
  if (!excerpt) return false;
  const head = excerpt.slice(0, 90);
  if (FRONT_MATTER.some((pattern) => pattern.test(head))) return true;
  return !readsLoose(excerpt.slice(-250), lang);
}
