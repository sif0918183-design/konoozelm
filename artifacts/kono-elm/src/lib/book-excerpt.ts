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
export function looksReadable(text: string, lang: 'ar' | 'en'): boolean {
  const letters = text.replace(/[^A-Za-z\u0600-\u06FF]/g, '').length;
  if (letters < MIN_EXCERPT * 0.6) return false;

  const arabic = text.replace(/[^\u0600-\u06FF]/g, '').length;
  const arabicShare = arabic / letters;
  if (lang === 'ar' ? arabicShare < 0.9 : arabicShare > 0.2) return false;

  const padded = ` ${text.toLowerCase()} `;
  const stops = lang === 'ar' ? ARABIC_STOP : LATIN_STOP;
  const hits = stops.reduce((total, word) => total + padded.split(word).length - 1, 0);
  if ((hits * 1000) / text.length < 10) return false;

  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length < 20) return false;
  const average = tokens.reduce((total, token) => total + token.length, 0) / tokens.length;
  return average >= 3.8 && average <= 8;
}

export function extractExcerpt(raw: string, lang: 'ar' | 'en' = 'ar', limit = MAX_EXCERPT): string | undefined {
  const cleaned = raw
    .replace(/\r/g, '')
    .split('\n')
    .filter((line) => !isNoise(line))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < MIN_EXCERPT) return undefined;

  let excerpt = cleaned;
  if (cleaned.length > limit) {
    const window = cleaned.slice(0, limit);
    const cut = Math.max.apply(null, SENTENCE_ENDS.map((end) => window.lastIndexOf(end)));
    excerpt = (cut > MIN_EXCERPT ? window.slice(0, cut + 1) : window).trim();
  }

  return looksReadable(excerpt, lang) ? excerpt : undefined;
}

export const EXCERPT_BYTES = 16000;
