/**
 * Fixture tests for the language/completeness gates.
 * Run with: pnpm --filter kono-elm test:gates
 *
 * The fixtures are real Archive.org shapes observed in production searches.
 */

import {
  completenessMode,
  evaluateLanguage,
  isCompleteCopy,
  isLikelyPart,
  minBookPages
} from '../src/lib/book-gates';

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

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures > 0) process.exit(1);
