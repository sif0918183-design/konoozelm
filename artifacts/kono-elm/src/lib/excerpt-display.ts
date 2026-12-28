/**
 * The passage as a visitor reads it.
 *
 * The sweep stores one line of text: it joins the lines of the scan before it
 * writes them, so the front matter has to be recognised by what a segment says,
 * not by where the line breaks were.
 *
 * Two defects are common enough to handle here rather than in the sweep:
 *
 * - the passage opens in the front matter (a contents list, a footnote block, a
 *   list of the author's other works), which reads like prose segment by
 *   segment;
 * - the scan's words are not words at all, and the page is better without them.
 *
 * Nothing here writes. The stored object keeps its passage, so a rule change
 * re-shows it without a re-sweep, and a passage hidden by mistake comes back by
 * changing one threshold.
 */

import { WITHHELD_EXCERPTS } from '../data/withheld-excerpts';

const ARABIC_LETTER = /[\u0600-\u06FF]/;
const LATIN_LETTER = /[A-Za-z]/;

/**
 * A contents entry opens with a part name. OCR doubles letters in those words
 * often enough ("المببحث") that the pattern tolerates a letter or two.
 */
const TOC_HEADING = /^ال\S{0,4}(?:بحث|فصل|باب|قسم|مطلب|مقدمة|تمهيد|خاتمة|فهرس)(?=\s|$|:|\d)/;
/** A contents entry ends in a folio: a bare number, or a run of dots. */
const TOC_TAIL = /(?:\.{3,}|…{2,}|[\s.][\u0660-\u0669\u06F0-\u06F9\d]{1,4})\s*$/;
/** A footnote opens with its number, in brackets or with the Arabic reversed pair. */
const FOOTNOTE = /^\s*(?:[(\[][\u0660-\u0669\u06F0-\u06F9\d]{1,3}[)\]]|\)[\u0660-\u0669\u06F0-\u06F9\d]{1,3}\()\s/;
/** A bibliography marks its entries with a dash. */
const LIST_ENTRY = /^\s*(?:[-–—•*]\s*|[\u0660-\u0669\u06F0-\u06F9\d]{1,3}\s*[-–]\s*)/;
/** Front matter says so in words, and says it unambiguously. */
const FRONT_STRONG =
  /فهرس(ة)?\s+مكتبة|أثناء النشر|جميع الحقوق|حقوق الطبع|قائمة المختصرات|بأسمى آيات الشكر|أتقدم بالشكر|أتقدم بـ?أسمى|الطبعة (الأولى|الثانية|الثالثة|الرابعة|الخامسة)|نشرة إرشادية/;
/** Weaker markers, trusted only in a short sentence: a real page says "بقلم". */
const FRONT_WEAK = /بقلم(?:\s|$)/;

const PROSE_MIN_WORDS = 5;
const PROSE_MIN_CHARS = 40;
/** A front-matter sentence is short; a page of the book is not. */
const FRONT_MAX_CHARS = 220;
/** How many leading segments a passage may lose before the trim gives up. */
const MAX_TRIM = 8;
/** Below this the passage is a fragment, not an opening. */
const MIN_DISPLAY = 200;

const GLUE = ['من', 'في', 'على', 'إلى', 'أن', 'الذي', 'التي', 'هذا', 'هذه', 'عن', 'بن', 'مع', 'ما', 'لا', 'و'];

export interface ExcerptDefects {
  /** Share of letters that are Arabic. */
  arabic: number;
  /** Glue words per thousand characters. */
  glue: number;
  /** Average word length; a garbled scan splits words into fragments. */
  averageWord: number;
  /** Words longer than a word, which only OCR produces. */
  longWords: number;
  /** Words that carry both Arabic and Latin letters. */
  mixedScript: number;
  /** Runs of the same letter three times or more. */
  repeats: number;
}

/** Bidi marks are invisible to a reader and only confuse a pattern. */
const BIDI = /[\u200e\u200f\u061c\u202a-\u202e]/g;

function bare(text: string): string {
  return text.replace(BIDI, '').replace(/[\u064B-\u0652\u0670\u0640]/g, '');
}

export function excerptDefects(text: string): ExcerptDefects {
  const flat = bare(text);
  const letters = flat.match(/[\u0600-\u06FF]|[A-Za-z]/g) || [];
  const arabic = flat.match(/[\u0600-\u06FF]/g) || [];
  const words = flat.split(/\s+/).filter(Boolean);
  const glue = GLUE.reduce(
    (total, word) => total + (flat.match(new RegExp(`(?:^|\\s)${word}(?:\\s|$)`, 'g')) || []).length,
    0
  );
  return {
    arabic: letters.length ? arabic.length / letters.length : 0,
    glue: (glue * 1000) / Math.max(flat.length, 1),
    averageWord: words.length ? words.reduce((total, word) => total + word.length, 0) / words.length : 0,
    longWords: words.filter((word) => word.length > 18).length,
    mixedScript: words.filter((word) => ARABIC_LETTER.test(word) && LATIN_LETTER.test(word)).length,
    repeats: (flat.match(/([\u0600-\u06FF])\1{2,}/g) || []).length
  };
}

/**
 * Whether the passage carries the debris of a bad scan. The test is deliberately
 * narrow: it fires on evidence a reader would call corruption, never on a
 * translated book whose citations are in Latin script.
 */
export function hasScanDebris(text: string): boolean {
  const d = excerptDefects(text);
  if (d.arabic < 0.85) return true;
  if (d.longWords > 2) return true;
  if (d.repeats > 2) return true;
  if (d.glue < 6) return true;
  if (d.mixedScript > 4) return true;
  return false;
}

/** A segment of the front matter rather than a sentence of the book. */
export function isFrontSegment(segment: string): boolean {
  const text = segment.replace(BIDI, '').trim();
  if (!text) return true;
  if (TOC_HEADING.test(text) || TOC_TAIL.test(text) || FOOTNOTE.test(text) || LIST_ENTRY.test(text)) return true;
  if (FRONT_STRONG.test(text)) return true;
  return text.length <= FRONT_MAX_CHARS && FRONT_WEAK.test(text);
}

function isProseSegment(segment: string): boolean {
  const text = segment.trim();
  if (text.length < PROSE_MIN_CHARS && text.split(/\s+/).length < PROSE_MIN_WORDS) return false;
  const letters = text.match(/[\u0600-\u06FF]|[A-Za-z]/g) || [];
  if (!letters.length) return false;
  const arabic = text.match(/[\u0600-\u06FF]/g) || [];
  if (arabic.length / letters.length < 0.8) return false;
  return GLUE.some((word) => new RegExp(`(?:^|\\s)${word}(?:\\s|$)`).test(text));
}

/** Tatweel and stray whitespace are typography, not content. */
export function tidyExcerpt(text: string): string {
  return text
    .replace(BIDI, '')
    .replace(/\u0640/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

/**
 * Where the book's own text starts, counted in sentences. A passage that opens
 * in a contents list or a footnote block is trimmed to its first sentence of
 * prose; one that already opens on prose loses nothing.
 */
export function trimFrontMatter(text: string): { text: string; dropped: number } {
  const segments = text.split(/(?<=[.؟!۔])\s+/);
  let at = 0;
  while (at < segments.length - 1 && at < MAX_TRIM) {
    const segment = segments[at];
    if (isFrontSegment(segment) || !isProseSegment(segment)) {
      at += 1;
      continue;
    }
    break;
  }
  return { text: segments.slice(at).join(' '), dropped: at };
}

/**
 * The passage to render, or null when the scan's text is too damaged to show or
 * a reader has withheld this book. The stored object is never touched.
 */
export function displayExcerpt(raw: string | null | undefined, identifier?: string | null): string | null {
  if (!raw) return null;
  if (identifier && WITHHELD_EXCERPTS[identifier]) return null;
  const tidied = tidyExcerpt(raw);
  if (!tidied) return null;
  const { text } = trimFrontMatter(tidied);
  const passage = text.replace(/\s{2,}/g, ' ').trim();
  if (passage.length < MIN_DISPLAY) return null;
  if (hasScanDebris(passage)) return null;
  return passage;
}
