/**
 * The scanned text archive.org keeps beside every item is megabytes of OCR, and
 * its quality swings wildly: some scans read cleanly, others come out as
 * visual-order letter soup or Latin noise. A page that shows soup is worse than
 * a page that shows nothing, so an excerpt has to earn its place.
 */
const MIN_EXCERPT = 250;
const MAX_EXCERPT = 1400;
const SENTENCE_ENDS = ['. ', '؟ ', '! ', '۔ ', ': '];

const ARABIC_STOP = [' من ', ' في ', ' على ', ' أن ', ' الذي ', ' هذا ', ' عن ', ' بن '];
const LATIN_STOP = [' the ', ' of ', ' and ', ' to ', ' in ', ' that ', ' is ', ' for '];

/**
 * The first pages of a scan are the title page and the copyright page: publisher,
 * edition, phone numbers, sometimes a hand-written note the OCR mangled. They
 * pass a readability test on their own, so they are removed by what they say.
 */
const FRONT_MATTER = [
  /حقوق (الطبع|النشر|المؤلف|المؤسسة)/,
  /جميع الحقوق/,
  /^الطبعة(?:\s|$)/,
  /^\s*(?:ISBN|ردمك)/i,
  /^(?:دار|مؤسسة|مكتبة|مطبعة|شركة)(?:\s|$)/,
  /(?:هاتف|تليفون|فاكس|ص\.?\s*ب\b|البريد الإلكتروني|www\.|@)/i,
  /الناشر(?:\s|$)/,
  /©/,
  /(?:^|\s)(?:table of contents|contents)(?:\s|$)/i,
  /copyright|all rights reserved|permission|reserved|reproduced|retrieval system|published by|printed by|printed in/i,
  /library of congress|isbn|catalog(?:ue|ing) card/i,
  /^(?:فهرس|المحتويات)(?:\s|$)/
];

function isFrontMatter(line: string): boolean {
  return FRONT_MATTER.some((pattern) => pattern.test(line));
}

/** Page numbers, running heads and scanner artefacts carry no meaning. */
function isNoise(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 12) return true;
  const letters = trimmed.replace(/[^A-Za-z\u0600-\u06FF]/g, '').length;
  return letters / trimmed.length < 0.6;
}

/**
 * Real prose repeats its language's glue words several times per thousand
 * characters and settles at a stable word length. Garbled OCR does neither:
 * the words arrive reversed, or with the spaces in the wrong places.
 */
function stopDensity(text: string, lang: 'ar' | 'en'): number {
  const padded = ` ${text.toLowerCase()} `;
  const stops = lang === 'ar' ? ARABIC_STOP : LATIN_STOP;
  const hits = stops.reduce((total, word) => total + padded.split(word).length - 1, 0);
  return (hits * 1000) / Math.max(text.length, 1);
}

export function looksReadable(text: string, lang: 'ar' | 'en'): boolean {
  const letters = text.replace(/[^A-Za-z\u0600-\u06FF]/g, '').length;
  if (letters < MIN_EXCERPT * 0.6) return false;

  const arabic = text.replace(/[^\u0600-\u06FF]/g, '').length;
  const arabicShare = arabic / letters;
  if (lang === 'ar' ? arabicShare < 0.9 : arabicShare > 0.2) return false;

  if (stopDensity(text, lang) < 10) return false;

  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length < 20) return false;
  const average = tokens.reduce((total, token) => total + token.length, 0) / tokens.length;
  return average >= 3.8 && average <= 8;
}

/**
 * A line of real prose has enough words to be a sentence and words long enough
 * to be words. The title page, the copyright page and the scanner's mangling of
 * both fail on one count or the other.
 */
function isProseLine(line: string, lang: 'ar' | 'en'): boolean {
  const tokens = line.split(/\s+/).filter(Boolean);
  if (tokens.length < 6) return false;
  const average = tokens.reduce((total, token) => total + token.length, 0) / tokens.length;
  if (average < 4.2 || average > 9) return false;
  return stopDensity(line, lang) >= 10;
}

/** The body starts at the first line followed by more prose, not at line one. */
function findBodyStart(lines: string[], lang: 'ar' | 'en'): number {
  for (let index = 0; index < lines.length; index++) {
    if (!isProseLine(lines[index], lang)) continue;
    let prose = 0;
    for (let ahead = index; ahead < Math.min(lines.length, index + 6); ahead++) {
      if (isProseLine(lines[ahead], lang)) prose += 1;
    }
    if (prose >= 3) return index;
  }
  return 0;
}

export function extractExcerpt(raw: string, lang: 'ar' | 'en' = 'ar', limit = MAX_EXCERPT): string | undefined {
  const lines = raw
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => !isNoise(line) && !isFrontMatter(line));

  const cleaned = lines
    .slice(findBodyStart(lines, lang))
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

  return looksReadable(excerpt, lang) ? excerpt : undefined;
}

export const EXCERPT_BYTES = 16000;
/** Bump when the extraction rules change, so stored passages are re-examined. */
export const EXCERPT_VERSION = 2;
