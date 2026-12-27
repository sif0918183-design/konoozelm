/**
 * Guards the excerpt gate in both editions. The Arabic cases cover what the
 * audit found: a vocalised mushaf that used to be rejected, a hadith isnad and a
 * poem that must not be rejected for being rare-worded, and scanner damage that
 * must lose only the damaged token. The English cases exist because a rule
 * written for Arabic rejected every English page.
 *
 * Run with: node node_modules/tsx/dist/cli.mjs scripts/test-excerpt-quality.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  extractExcerpt, gatePassage, looksReadable, isExcerptSuppressed, withoutSuppressedExcerpt,
  publicStoredMeta, SUPPRESSED_EXCERPTS, excerptIsSettled,
} from '../src/lib/book-excerpt';

let failures = 0;
function check(name: string, condition: boolean, detail = '') {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` - ${detail}` : ''}`);
  }
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
const words = (text: string) => text.split(/\s+/).filter(Boolean);

/** Every word of the output must appear in the source, in order. */
function fromSource(output: string, source: string): boolean {
  const src = words(source);
  let at = 0;
  for (const word of words(output)) {
    while (at < src.length && src[at] !== word) at += 1;
    if (at >= src.length) return false;
    at += 1;
  }
  return true;
}

/** Fatiha and the opening of al-Baqarah, fully vocalised. Public domain. */
const QURAN = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ مَٰلِكِ يَوْمِ ٱلدِّينِ إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ ٱهْدِنَا ٱلصِّرَٰطَ ٱلْمُسْتَقِيمَ صِرَٰطَ ٱلَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ ٱلْمَغْضُوبِ عَلَيْهِمْ وَلَا ٱلضَّآلِّينَ بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ الٓمٓ ذَٰلِكَ ٱلْكِتَٰبُ لَا رَيْبَ فِيهِ هُدًى لِّلْمُتَّقِينَ ٱلَّذِينَ يُؤْمِنُونَ بِٱلْغَيْبِ وَيُقِيمُونَ ٱلصَّلَوٰةَ وَمِمَّا رَزَقْنَٰهُمْ يُنفِقُونَ وَٱلَّذِينَ يُؤْمِنُونَ بِمَا أُنزِلَ إِلَيْكَ وَمَا أُنزِلَ مِن قَبْلِكَ وَبِٱلْءَاخِرَةِ هُمْ يُوقِنُونَ أُو۟لَٰٓئِكَ عَلَىٰ هُدًى مِّن رَّبِّهِمْ وَأُو۟لَٰٓئِكَ هُمُ ٱلْمُفْلِحُونَ';

/** Two hadiths with their isnads. Public domain. */
const HADITH = 'حدثنا الحميدي عبد الله بن الزبير قال حدثنا سفيان قال حدثنا يحيى بن سعيد الأنصاري قال أخبرني محمد بن إبراهيم التيمي أنه سمع علقمة بن وقاص الليثي يقول سمعت عمر بن الخطاب رضي الله عنه على المنبر قال سمعت رسول الله صلى الله عليه وسلم يقول إنما الأعمال بالنيات وإنما لكل امرئ ما نوى فمن كانت هجرته إلى الله ورسوله فهجرته إلى الله ورسوله ومن كانت هجرته لدنيا يصيبها أو امرأة ينكحها فهجرته إلى ما هاجر إليه. حدثنا عبد الله بن يوسف قال أخبرنا مالك عن ابن شهاب عن محمد بن جبير بن مطعم عن أبيه قال سمعت رسول الله صلى الله عليه وسلم قرأ في المغرب بالطور.';

/** Four lines of al-Mutanabbi. Public domain. */
const POETRY = 'الخيل والليل والبيداء تعرفني والسيف والرمح والقرطاس والقلم. على قدر أهل العزم تأتي العزائم وتأتي على قدر الكرام المكارم. وإذا كانت النفوس كبارا تعبت في مرادها الأجسام. أنا الذي نظر الأعمى إلى أدبي وأسمعت كلماتي من به صمم. وما الدهر إلا من رواة قصائدي إذا قلت شعرا أصبح الدهر منشدا.';

/** Classical prose with the short words that used to read as damage. */
const CLASSICAL = 'الحمد لله رب العالمين والصلاة والسلام على أشرف المرسلين سيدنا محمد وعلى آله وصحبه أجمعين. أما بعد فهذا مختصر في الفقه جمعته من كتب الأئمة الأعلام ورتبته على أبواب الفقه ليسهل على الطالب حفظه وفهمه. وقد بدأت بباب الطهارة لأنها مفتاح الصلاة ثم أتبعت ذلك بباب الصلاة ثم الزكاة ثم الصوم. ثم الحج على ما هو المعروف عند أهل العلم وقد تركت الخلاف واقتصرت على ما عليه الجمهور ليكون الكتاب نافعا للمبتدئ.';

/** Clean Arabic carrying three damaged tokens and nothing else. */
const ARABIC_WITH_NOISE = CLASSICAL.replace('ثم الحج', 'ثم Bibliotheca 7 ز الحج');

/** English prose. */
const ENGLISH_PROSE = 'The library keeps a copy of every edition it has catalogued, and each record names the collection it came from, the year it was printed and the shelf it once stood on. Readers who open a record expect to find the title, the author and a short account of what the book contains before they decide whether to read it. A catalogue that answers those questions in a sentence or two is more useful than one that repeats the same paragraph on a thousand pages.';

/** Academic English: years, page references, citation numbers. */
const ENGLISH_ACADEMIC = 'The argument was first advanced in 1950 and defended again in 1965, when the author returned to the question in a long appendix (pp. 114-131). Later work, notably the study published in 1987 (see note 42), accepted the chronology but rejected the conclusion, and the debate has continued in the pages of the journal ever since. A careful reader will notice that the evidence for the earlier date rests on a single document, which is reproduced in full at p. 19 of the second edition.';

/** English with Islamic terms and place names in Arabic script. */
const ENGLISH_WITH_ARABIC = 'The author argues that the term السنة acquired a technical sense only after the second century, and that the reports collected by al-Bukhari and Muslim were arranged with a chain of transmission (إسناد) that later scholars treated as a science in its own right. He compares this development with the growth of legal reasoning in the schools of الكوفة and المدينة, and with the gradual acceptance of the four schools of law among the wider community of believers.';

/** A scanned contents page. */
const ENGLISH_TOC = 'CONTENTS\nPreface ix\n1. Introduction 1\n2. The Early Years 17\n3. Law and Community 44\n4. The School of Baghdad 79\n5. Dissent and Reform 118\n6. Conclusion 154\nBibliography 171\nIndex 203';

/** English OCR damage: digits inside words, broken words. */
const ENGLISH_NOISY = ENGLISH_PROSE
  .replace('library keeps', 'l1brary k33ps')
  .replace('catalogued', 'cata1ogued')
  .replace('record names', 'r ecord nam es');

/**
 * A title page followed by a body of several lines: the passage must start at
 * the body, and it must start at the same line it started at before the
 * measurement was normalised.
 */
/**
 * A copyright page as the scanner leaves it: the prohibition paragraph broken
 * into two-word lines, the English and French notices beside it.
 */
const COPYRIGHT_PAGE = 'دار الكتب العلمية\nبيروت - لبنان\n' +
  'ويحظر طبع أو تصوي\nر أوترجمة أوإعادة\nتنضيد الكتاب كاملا أو مجزأ أو تسجيله على\n' +
  'أشرطة كاسيت أو ادخاله على\nالكمبيوتر أو برمجته على أسطوانات\n' +
  'Copyright ©\nAll rights reserved\nTous droits réservés\n' +
  'No part of this publication may be\ntranslated, reproduced, distributed in any\n' +
  'form or by any means, or stored in a data\nbase or retrieval system, without the\n' +
  'prior written permission of the publisher.';

/** A children's page: short sentences, the case the average length used to reject. */
const SHORT_SENTENCES = 'تعيش سندريلا حياة سعيدة هانئة مع والديها. تحظى بالرعاية من أمها والعطف والحنان من والدها. ' +
  'ولكن سعادتها لم تدم طويلا. مرضت والدتها مرضا شديدا. وبكت سندريلا الصغيرة بكاء مريرا. ' +
  'وعجز الأطباء عن علاجها. وماتت الأم الحنونة. ورغم حزن الأب وألمه لفراق رفيقة عمره حاول أن يعوض ابنته. ' +
  'ولكنه عجز عن رعايتها. فقد انشغل بعمله وأسفاره. وراح يفكر في حيرة.';

const TITLE_THEN_BODY = 'دار الكتب العلمية\nبيروت - لبنان\nالطبعة الأولى ١٤١٨ هـ\nحقوق الطبع محفوظة للمؤلف\n' +
  CLASSICAL.replace(/\. /g, '.\n');

console.log('Arabic: vocalised mushaf');
const quran = extractExcerpt(QURAN, 'ar');
check('accepted', Boolean(quran));
check('returns the source text unchanged (an exact prefix)', Boolean(quran) && squash(QURAN).startsWith(quran as string));
check('the marks do not change the verdict', Boolean(extractExcerpt(QURAN.replace(/[\u064B-\u0652]/g, ''), 'ar')) === Boolean(quran));

console.log('Arabic: hadith isnad');
const hadith = extractExcerpt(HADITH, 'ar');
check('accepted', Boolean(hadith));
check('not rewritten', Boolean(hadith) && squash(HADITH).startsWith(hadith as string));

console.log('Arabic: poetry');
check('accepted', Boolean(extractExcerpt(POETRY, 'ar')));

console.log('Arabic: classical prose');
const classical = extractExcerpt(CLASSICAL, 'ar');
check('accepted', Boolean(classical));
check('short words are not counted as fragments', Boolean(classical) && (classical as string).includes('به'));

console.log('Arabic: only the damaged tokens are removed');
const cleaned = extractExcerpt(ARABIC_WITH_NOISE, 'ar');
check('accepted', Boolean(cleaned));
check('the Latin word is gone', Boolean(cleaned) && !(cleaned as string).includes('Bibliotheca'));
check('the stray digit is gone', Boolean(cleaned) && !/\s7\s/.test(cleaned as string));
check('every clean word survives', Boolean(cleaned) &&
  words(classical as string).every((w) => words(cleaned as string).includes(w)));
check('the lone letter is gone, its neighbours stay', Boolean(cleaned) &&
  !words(cleaned as string).includes('ز') && (cleaned as string).includes('الزكاة'));

console.log('Arabic: the passage starts where the title page ends');
const titled = extractExcerpt(TITLE_THEN_BODY, 'ar');
check('starts at the body', Boolean(titled) && (titled as string).startsWith('الحمد لله رب العالمين'), titled ? (titled as string).slice(0, 30) : '');

console.log('Arabic: a copyright page is a page type, not a bad passage');
check('no passage is taken from it', extractExcerpt(COPYRIGHT_PAGE, 'ar') === undefined);
const afterCopyright = extractExcerpt(COPYRIGHT_PAGE + '\n' + CLASSICAL.replace(/\. /g, '.\n'), 'ar');
check('a body after it is still found', Boolean(afterCopyright) && (afterCopyright as string).startsWith('الحمد لله'));

console.log('Arabic: a children\'s page of short sentences');
const shortSentences = extractExcerpt(SHORT_SENTENCES, 'ar');
check('accepted', Boolean(shortSentences));
check('not rewritten', Boolean(shortSentences) && squash(SHORT_SENTENCES).startsWith(shortSentences as string));

console.log('short passages are a length policy, not a language one');
const takeTokens = (text: string, n: number) => text.split(' ').slice(0, n).join(' ');
const shortVocalised = extractExcerpt(takeTokens(QURAN, 40), 'ar');
const shortPlain = extractExcerpt(takeTokens(QURAN.replace(/[\u064B-\u0652]/g, ''), 40), 'ar');
check('both are treated the same', Boolean(shortVocalised) === Boolean(shortPlain));
check('a short passage is refused, as a length policy', shortVocalised === undefined && shortPlain === undefined);

console.log('dates are not damage');
const englishDates = extractExcerpt(ENGLISH_ACADEMIC, 'en') as string;
check('years survive', ['1950', '1965', '1987'].every((year) => englishDates.includes(year)));
check('a page range and a page reference survive',
  englishDates.includes('114-131') && englishDates.includes('p. 19'));
const decadesText =
  'The union grew through the 1920s and the 1930s, and the strike of 1926 changed how the federation ' +
  'negotiated with the owners, who had organised themselves in the 1910s. Membership rose again in the ' +
  '1940s, fell in the 1950s, and the pattern repeated in the 1960s and the 1970s across the same trades.';
const decades = extractExcerpt(decadesText, 'en') as string;
check('a page of decades is accepted', Boolean(decades));
check('every decade survives', ['1910s', '1920s', '1930s', '1940s', '1950s', '1960s', '1970s']
  .every((decade) => Boolean(decades) && decades.includes(decade)));
const arabicDate = extractExcerpt(CLASSICAL.replace('ثم الحج', 'سنة ١٤١٨هـ ثم الحج'), 'ar');
check('a hijri date survives', Boolean(arabicDate) && (arabicDate as string).includes('١٤١٨هـ'));
const gregorianDate = extractExcerpt(CLASSICAL.replace('ثم الحج', 'سنة ١٩٨٩م ثم الحج'), 'ar');
check('a gregorian date survives', Boolean(gregorianDate) && (gregorianDate as string).includes('١٩٨٩م'));

console.log('the copyright gate reads five languages');
const copyrightPages: Array<[string, string]> = [
  ['ar', COPYRIGHT_PAGE],
  ['en', 'Dar Al-Kotob Al-Ilmiyah\nBeirut - Lebanon\nCopyright © 1998\nAll rights reserved\n' +
    'No part of this publication may be translated, reproduced or\ndistributed in any form or by any means, ' +
    'or stored in a data\nbase or retrieval system, without the prior written\npermission of the publisher.'],
  ['fr', 'Dar Al-Kotob Al-Ilmiyah\nBeyrouth - Liban\nTous droits réservés\n' +
    'Il est interdit à toute personne d\'éditer, de traduire, de\nphotocopier, d\'enregistrer sur cassette\n' +
    'ou de saisir sur ordinateur, sans l\'autorisation écrite\nde l\'éditeur.'],
  ['de', 'Dar Al-Kotob Al-Ilmiyah\nBeirut - Libanon\nAlle Rechte vorbehalten\n' +
    'Kein Teil dieses Buches darf ohne schriftliche\nGenehmigung des Verlages in irgendeiner Form\n' +
    'reproduziert oder unter Verwendung elektronischer\nSysteme verarbeitet werden.'],
  ['es', 'Dar Al-Kotob Al-Ilmiyah\nBeirut - Líbano\nTodos los derechos reservados\n' +
    'Queda prohibida la reproducción total o parcial de esta\nobra por cualquier medio sin la autorización\n' +
    'escrita del editor.'],
];
for (const [name, page] of copyrightPages) {
  check(`${name}: no passage is taken from it`, extractExcerpt(page, 'ar') === undefined);
}
check('a body that merely mentions copyright is not cut',
  Boolean(extractExcerpt(CLASSICAL.replace('ثم الحج', 'في باب حقوق النشر ثم الحج'), 'ar')) &&
  (extractExcerpt(CLASSICAL.replace('ثم الحج', 'في باب حقوق النشر ثم الحج'), 'ar') as string).includes('حقوق النشر'));

console.log('a cataloguing record is not a book');
const ERIC_RECORD = 'ED 070 803\nAUTHOR\nTITLE\nINSTITUTION\nSPONS AGENCY\nREPORT NO\nPUB DATE\nNOTE\nEDRS PRICE\nDESCRIPTORS\n' +
  'DOCUMENT RESUME\nHE 003 636\nBlandford, Barbara A.; Trexler, Joan C.\nExpected First-Year Graduate Enrollment in Science and Engineering.\n' +
  'MF-$0.65 HC-$3.29\nEngineering Education; *Enrollment Projections; *Graduate Students\n' +
  'This survey concerned first-year graduate enrollments in science and engineering for the fall of 1971 and expected enrollments for the fall of 1972.';
check('rejected', extractExcerpt(ERIC_RECORD, 'en') === undefined);

console.log('a title page, its CIP block and its contents page are skipped, not shown');
const TITLE_CIP_TOC = 'BRILL\nWorkers, Unions and Politics\nIndonesia in the 1920s and 1930s\nJOHN INGLESON\nLEIDEN - BOSTON\n2014\n' +
  'The titles published in this series are listed at brill.com/seal\n' +
  'Title: Workers, unions and politics : Indonesia in the 1920s and 1930s / by John Ingleson.\n' +
  'Names: Ingleson, John, author.\nDescription: Leiden ; Boston : Brill, [2014]\nISBN 978-90-04-26446-5\n' +
  'Includes bibliographical references and index.\nCONTENTS\nPreface ix\n1. The Colonial State 1\n2. Urban Workers 17\n' +
  '3. Policing the City 44\n4. Labour and the Law 79\n5. The Depression 118\nBibliography 171\nIndex 203\n' +
  ENGLISH_PROSE.replace(/\. /g, '.\n');
const fromTitlePage = extractExcerpt(TITLE_CIP_TOC, 'en') as string;
check('the passage starts at the body', fromTitlePage.startsWith('The library keeps'));
check('no title-page line survives', !/BRILL|LEIDEN|ISBN|Names:|Preface ix/.test(fromTitlePage));
check('a contents page alone is refused',
  extractExcerpt('CONTENTS\nPreface ix\n1. The Colonial State 1\n2. Urban Workers 17\n3. Policing the City 44\nBibliography 171\nIndex 203', 'en') === undefined);

console.log('the six reviewed identifiers are withheld, and only their passage');
const WITHHELD = [
  'AAlexandrina-000008',
  '000036_201807',
  '01083-pdf',
  'AAlexandrina-011097',
  'AAlexandrina-012624',
  'alfirdwsiy1433_gmail_004_20180212_0642',
];
for (const id of WITHHELD) {
  check(`${id} is listed`, isExcerptSuppressed(id));
  check(`${id} yields no passage`, extractExcerpt(CLASSICAL, 'ar', 1400, id) === undefined);
  check(`${id} keeps the rest of the record`, JSON.stringify(withoutSuppressedExcerpt(id, {
    identifier: id, title: 'عنوان', author: 'مؤلف', subjects: ['الفقه'], pageCount: 300,
    ocrLink: `https://archive.org/download/${id}/${id}_djvu.txt`, pdfFiles: ['a.pdf'],
    description: 'وصف', excerpt: CLASSICAL,
  })) === JSON.stringify({
    identifier: id, title: 'عنوان', author: 'مؤلف', subjects: ['الفقه'], pageCount: 300,
    ocrLink: `https://archive.org/download/${id}/${id}_djvu.txt`, pdfFiles: ['a.pdf'],
    description: 'وصف', excerpt: null,
  }));
}
check('a look-alike id is not caught', !isExcerptSuppressed('AAlexandrina-0000080') && !isExcerptSuppressed('000008') && !isExcerptSuppressed(''));
check('a sound record keeps its passage', (withoutSuppressedExcerpt('hadith-isnad', { identifier: 'hadith-isnad', excerpt: 'نص' }) as any).excerpt === 'نص');
check('a missing record stays missing', withoutSuppressedExcerpt('hadith-isnad', null) === null);
check('the rules still accept the same text without an id', Boolean(extractExcerpt(CLASSICAL, 'ar', 1400)));
check('a list id does not leak into another book', Boolean(extractExcerpt(CLASSICAL, 'ar', 1400, 'hadith-isnad')) &&
  Boolean(extractExcerpt(CLASSICAL, 'ar', 1400, 'poetry-mutanabbi')) && Boolean(extractExcerpt(CLASSICAL, 'ar', 1400, 'quran-verses')));

console.log('a notice inside the text does not cut the text');
// The notice sits two lines after the last front-matter marker, well inside
// FRONT_MATTER_GAP, so the gap rule alone would extend the skip through it.
// Every paragraph is unique: a repeated body would let a test pass even if the
// skip had jumped past the first copy.
const noticeIndex = (lines: string[], marker: string) => lines.findIndex((line) => line === marker);
// Comparison only: the passage is normalised for the test, never for the reader.
const normalise = (text: string) => text
  .replace(/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED]/g, '')
  .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/[«»"”“\u060C,.;:!?…]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();
/** Every paragraph appears whole, and in the order the book printed them. */
const ordered = (passage: string, paragraphs: string[]) => {
  const hay = normalise(passage);
  let cursor = 0;
  for (const paragraph of paragraphs) {
    const needle = normalise(paragraph);
    const at = hay.indexOf(needle, cursor);
    if (at < 0) return false;
    cursor = at + needle.length;
  }
  return true;
};

const enParagraphs = [
  'The trade between the two ports grew steadily through the middle years of the century, and the records of the customs house show a pattern that the older accounts did not notice at all.',
  'Merchants who had once shipped through the straits began to deal directly with the agents in the capital, and the change left its mark on the contracts that survive in the archive today.',
  'A second group of documents, kept by the family of a shipping agent, records the same years from the other side of the counter, and the two sets rarely agree on the figures they report.',
  'The disagreement matters because the historians who have written about the period relied on one set of records only, and their conclusions rest on that single and narrow foundation.',
  'When the two sets are read together the picture is of a trade that contracted for a decade and then recovered in a form that the older writers would not have recognised as growth.',
  'The port officials described the traffic in annual returns copied by clerks who had no reason to be exact, which is why the public record of the period is thinner than the trade itself.',
];
const EN_NOTICE = 'Copyright 2014 by Koninklijke Brill NV, Leiden, The Netherlands.';
const enLines = [
  'BRILL', 'A History of the Straits Trade', 'JANE DOE', 'LEIDEN - BOSTON', '2014',
  'ISBN 978-90-04-11111-1', 'Typeset in the multilingual Brill typeface',
  enParagraphs[0], EN_NOTICE, ...enParagraphs.slice(1),
];
const enText = enLines.join('\n');
const enNoticeAt = noticeIndex(enLines, EN_NOTICE);
// The window is measured from the last front-matter marker, which is where the
// skip starts, not from the line that happens to precede the notice.
const enLastMarker = enLines.lastIndexOf('LEIDEN - BOSTON');
check('the notice is inside the gap window', enNoticeAt - enLastMarker <= 25);
check('a paragraph sits between the marker and the notice', enLines[enNoticeAt - 1] === enParagraphs[0]);
const enNotice = extractExcerpt(enText, 'en', 4000) as string;
check('the English passage opens on the first paragraph',
  Boolean(enNotice) && enNotice.startsWith(enParagraphs[0].slice(0, 40)));
check('the English passage keeps every paragraph, in order',
  Boolean(enNotice) && ordered(enNotice, enParagraphs));
check('the English passage does not open on the notice',
  Boolean(enNotice) && !enNotice.startsWith('Copyright'));

const arParagraphs = [
  'وقد ذكر المحققون في هذا الباب أن النظر في المسائل الأصولية يفتقر إلى معرفة أصول الفقه ومعاني اللغة العربية التي نزل بها الكتاب الكريم على النبي محمد',
  'ومن تأمل كلام المتقدمين في هذا الباب وجد أنهم يفرقون بين الأحكام الثابتة بالنصوص والأحكام الثابتة بالقياس فرقا ظاهرا في كثير من المسائل العملية',
  'وقد اعترض بعض المتأخرين على هذا التفريق وقالوا إن القياس الصحيح إذا كان دليله واضحا كان في القوة كالنص المنقول في كتب الأصول المعتمدة عند الجمهور',
  'والجواب عن ذلك من وجهين أن النصوص قطعية الثبوت في الجملة وأن القياس ظني الدلالة عند كثير من المحققين من أصحاب المذاهب المشهورة في الأمصار',
  'وقد بسط القول في هذه المسألة كثير من العلماء في مصنفاتهم الأصولية من أصحاب المذاهب الأربعة وغيرهم من المتقدمين والمتأخرين في القرون الماضية',
  'والذي يظهر من مجموع كلامهم أن المسألة اجتهادية لا قطعية وأن الخلاف فيها معتبر عند المحققين من العلماء في القديم والحديث بلا نكير',
];
// The front matter of an Arabic edition: the reservation notice printed on the
// verso of the title page, then the publisher. Both lines are page markers, so
// the skip starts here; the notice inside the body below is a marker too, and
// it must not move the start past the first paragraph.
const AR_NOTICE = 'يحظر إعادة نشر هذا الفصل أو اقتباسه دون إذن مكتوب من المؤلف';
const arLines = [
  'يحظر نسخ أو تصوير أو إعادة نشر هذا الكتاب بأي وسيلة دون إذن كتابي من الناشر',
  'ولا يجوز اقتباس شيء من هذا الكتاب إلا بموافقة المؤلف',
  'دار النشر العلمية - بيروت',
  arParagraphs[0], AR_NOTICE, ...arParagraphs.slice(1),
];
const arText = arLines.join('\n');
const arNoticeAt = noticeIndex(arLines, AR_NOTICE);
const arLastMarker = arLines.lastIndexOf('ولا يجوز اقتباس شيء من هذا الكتاب إلا بموافقة المؤلف');
check('the Arabic notice is inside the gap window', arLastMarker > 0 && arNoticeAt - arLastMarker <= 25);
check('a paragraph sits between the front matter and the notice', arLines[arNoticeAt - 1] === arParagraphs[0]);
const arNotice = extractExcerpt(arText, 'ar', 4000) as string;
check('the Arabic passage opens on the first paragraph',
  Boolean(arNotice) && arNotice.startsWith(arParagraphs[0].slice(0, 40)));
check('the Arabic passage keeps every paragraph, in order',
  Boolean(arNotice) && ordered(arNotice, arParagraphs));
check('the Arabic passage does not open on the notice',
  Boolean(arNotice) && !arNotice.startsWith('يحظر'));

console.log('the audit samples, replayed from the fixture');
type FixtureCase = {
  id: string; lang: 'ar' | 'en'; withheld: boolean; complete: boolean; fullDocumentChars: number;
  showsWithoutId: boolean; fullDocumentShows: boolean; fullExcerptHead: string | null; text: string;
};
const fixture: { cases: FixtureCase[] } = JSON.parse(
  readFileSync(join(process.cwd(), 'scripts', 'fixtures', 'excerpt-cases.json'), 'utf8')
);
const bare = (text: string) => text
  .replace(/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED]/g, '')
  .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
check('the fixture covers both editions',
  fixture.cases.some((c) => c.lang === 'ar') && fixture.cases.some((c) => c.lang === 'en'));
check('the fixture holds whole documents and heads',
  fixture.cases.some((c) => c.complete) && fixture.cases.some((c) => !c.complete));
// `complete` is a claim about the stored text, so it is checked against the
// length of the document it came from, not taken on trust.
for (const entry of fixture.cases) {
  check(`${entry.id}: complete means the text is the whole document`,
    entry.complete === (entry.text.length === entry.fullDocumentChars));
}
for (const entry of fixture.cases) {
  const withoutId = extractExcerpt(entry.text, entry.lang);
  check(`${entry.id}: text judgement unchanged`, Boolean(withoutId) === entry.showsWithoutId);
  // `fullDocumentShows` and `fullExcerptHead` are the recorded result of the
  // whole document, not a re-extraction: for the six complete cases the two
  // texts are the same file, so the comparison is exact; for the ten heads the
  // head must still yield the same verdict and the same opening.
  check(`${entry.id}: the text agrees with the whole document`,
    Boolean(withoutId) === entry.fullDocumentShows);
  if (entry.fullExcerptHead) {
    check(`${entry.id}: it opens where the whole document opens`,
      Boolean(withoutId) && (withoutId as string).startsWith(entry.fullExcerptHead));
  }
  const withId = extractExcerpt(entry.text, entry.lang, 1400, entry.id);
  check(`${entry.id}: the identifier decides on top of it`,
    entry.withheld ? withId === undefined : Boolean(withId) === entry.showsWithoutId);
  if (!withoutId) continue;
  const source = new Set(bare(entry.text).split(/\s+/));
  const invented = bare(withoutId).split(/\s+/).filter((word) => !source.has(word));
  check(`${entry.id}: no word is invented`, invented.length === 0);
  check(`${entry.id}: the passage does not open on a front-matter line`,
    !/^(brill|leiden|boston|isbn|copyright|library of congress|cover illustration|contents)/i.test(withoutId));
}

console.log('no path can put a withheld passage back');
check('a REPAIR run cannot rebuild one',
  extractExcerpt(CLASSICAL, 'ar', 1400, 'AAlexandrina-012624') === undefined);
check('a version bump cannot rebuild any of them',
  SUPPRESSED_EXCERPTS.size === 6 &&
  Array.from(SUPPRESSED_EXCERPTS).every((id) => extractExcerpt(CLASSICAL, 'ar', 1400, id) === undefined));
const scripts = (name: string) => readFileSync(join(process.cwd(), 'scripts', name), 'utf8');
const enrichment = scripts('backfill-enrichment.ts');
check('the sweep hands the identifier to the extractor',
  /extractExcerpt\(await readHead\(response\), lang, undefined, identifier\)/.test(enrichment) &&
  /fetchExcerptOnce\(url: string, lang: 'ar' \| 'en', identifier: string\)/.test(enrichment) &&
  (enrichment.match(/fetchExcerpt\([^)]*row\.archiveId\)/g) || []).length === 3);
check('the sweep leaves a withheld passage untouched',
  /excerptIsSettled\(\{[\s\S]{0,160}identifier: row\.archiveId/.test(enrichment));
console.log('the rewrite decision, simulated without any storage');
for (const id of WITHHELD) {
  check(`${id}: a repair pass is settled`, excerptIsSettled({ identifier: id, storedVersion: 2, suspect: true, missing: false }));
  check(`${id}: a refill pass is settled`, excerptIsSettled({ identifier: id, storedVersion: 2, suspect: false, missing: true }));
  check(`${id}: an old version is settled`, excerptIsSettled({ identifier: id, storedVersion: 1, suspect: false, missing: false }));
}
check('an ordinary book is repaired when suspect',
  excerptIsSettled({ identifier: 'hadith-isnad', storedVersion: 2, suspect: true, missing: false }) === false);
check('an ordinary book is refilled when empty',
  excerptIsSettled({ identifier: 'hadith-isnad', storedVersion: 2, suspect: false, missing: true }) === false);
check('an ordinary book is rebuilt after a version bump',
  excerptIsSettled({ identifier: 'hadith-isnad', storedVersion: 1, suspect: false, missing: false }) === false);
check('an ordinary book at the current version is left alone',
  excerptIsSettled({ identifier: 'hadith-isnad', storedVersion: 2, suspect: false, missing: false }) === true);
const prerender = scripts('prerender-books.ts');
check('the prerender excerpt pass skips them',
  /isExcerptSuppressed\(book\.archiveId\)/.test(prerender) && /isExcerptSuppressed\(archiveId\)/.test(prerender));

console.log('the public copy loses the passage, the stored object keeps everything');
const stored = {
  identifier: 'AAlexandrina-012624', title: 'عنوان', author: 'مؤلف', subjects: ['الفقه'],
  pageCount: 300, volume: '1', publisher: 'دار', publishedDate: '1998',
  ocrLink: 'https://archive.org/download/x/x_djvu.txt', files: ['a.pdf', 'b.pdf'],
  description: 'وصف', language: 'ar', syncedAt: '2026-01-01', excerpt: CLASSICAL,
};
const published = publicStoredMeta(stored.identifier, stored) as Record<string, unknown>;
check('no excerpt key in the public answer', !('excerpt' in published));
check('every other field survives', JSON.stringify(Object.keys(published).sort()) ===
  JSON.stringify(Object.keys(stored).filter((key) => key !== 'excerpt').sort()) &&
  published.title === stored.title && published.description === stored.description &&
  JSON.stringify(published.files) === JSON.stringify(stored.files));
check('the stored object still holds its passage', stored.excerpt === CLASSICAL);
check('an unblocked book keeps the field',
  (publicStoredMeta('hadith-isnad', { identifier: 'hadith-isnad', excerpt: 'نص' }) as any).excerpt === 'نص');
check('a withheld page renders none', !(withoutSuppressedExcerpt(stored.identifier, stored) as any).excerpt);
check('an ordinary page still renders one', Boolean((withoutSuppressedExcerpt('hadith-isnad', stored) as any).excerpt));
// The route itself is exercised in scripts/test-book-meta-route.ts; here the
// guard is that the Worker delegates to it and applies no filter of its own.
const worker = readFileSync(join(process.cwd(), 'worker.ts'), 'utf8');
const route = readFileSync(join(process.cwd(), 'src', 'lib', 'book-meta-route.ts'), 'utf8');
check('the Worker delegates the meta route', /bookMetaResponse\(id, env\.NEXT_INC_CACHE_R2_BUCKET\)/.test(worker));
check('the filter lives in one module',
  (route.match(/publicStoredMeta\(/g) || []).length === 1 && !/publicStoredMeta/.test(worker));

console.log('English: prose');
const english = extractExcerpt(ENGLISH_PROSE, 'en');
check('accepted', Boolean(english));
check('not rewritten', Boolean(english) && squash(ENGLISH_PROSE).startsWith(english as string));

console.log('English: academic text with years and page references');
const academic = extractExcerpt(ENGLISH_ACADEMIC, 'en');
check('accepted', Boolean(academic));
check('years and page numbers survive', Boolean(academic) &&
  ['1950', '1965', '114-131', 'p.'].every((token) => (academic as string).includes(token)));

console.log('English: Islamic terms in Arabic script');
const bilingual = extractExcerpt(ENGLISH_WITH_ARABIC, 'en');
check('accepted', Boolean(bilingual));
check('the Arabic terms survive', Boolean(bilingual) &&
  ['السنة', 'إسناد', 'الكوفة'].every((token) => (bilingual as string).includes(token)));

console.log('English: contents page');
check('rejected', extractExcerpt(ENGLISH_TOC, 'en') === undefined);

console.log('English: OCR damage');
const noisy = extractExcerpt(ENGLISH_NOISY, 'en');
check('no token with digits inside a word survives',
  !noisy || !words(noisy).some((w) => /[A-Za-z][0-9]|[0-9][A-Za-z]/.test(w)));
check('if accepted, it still reads', !noisy || looksReadable(noisy, 'en'));

console.log('a wrapped paragraph still ends the front matter');
// OCR breaks a paragraph at whatever column the page had, so a paragraph can be
// five lines of sixty characters and never one line of a hundred and fifty.
const wrap = (paragraphs: string[], width: number): string[] => {
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    const words = paragraph.split(' ');
    let line = '';
    for (const word of words) {
      if (line && (line + ' ' + word).length > width) { lines.push(line); line = word; }
      else line = line ? line + ' ' + word : word;
    }
    if (line) lines.push(line);
  }
  return lines;
};
const EN_WRAPPED = wrap(enParagraphs, 58);
const enWrappedLines = [
  'BRILL', 'A History of the Straits Trade', 'LEIDEN - BOSTON',
  ...EN_WRAPPED.slice(0, wrap([enParagraphs[0]], 58).length),
  EN_NOTICE,
  ...EN_WRAPPED.slice(wrap([enParagraphs[0]], 58).length),
];
const enWrappedText = enWrappedLines.join('\n');
const enWrappedNoticeAt = noticeIndex(enWrappedLines, EN_NOTICE);
const enWrappedLastMarker = 2;
check('no wrapped line is as long as the paragraph threshold',
  EN_WRAPPED.every((line) => line.length < 150));
check('the wrapped notice is inside the gap window', enWrappedNoticeAt - enWrappedLastMarker <= 25);
const enWrapped = extractExcerpt(enWrappedText, 'en', 4000) as string;
check('the wrapped English passage opens on the first paragraph',
  Boolean(enWrapped) && enWrapped.startsWith(enParagraphs[0].slice(0, 40)));
check('the wrapped English passage keeps every paragraph, in order',
  Boolean(enWrapped) && ordered(enWrapped, enParagraphs));

// 70 characters is a realistic OCR column for this collection, and it keeps
// every line well under the 110-character paragraph threshold - which is the
// point: no single line may look like a paragraph.
const AR_WRAPPED = wrap(arParagraphs, 70);
const arWrappedLines = [
  'يحظر نسخ أو تصوير أو إعادة نشر هذا الكتاب بأي وسيلة دون إذن كتابي من الناشر',
  'ولا يجوز اقتباس شيء من هذا الكتاب إلا بموافقة المؤلف',
  ...AR_WRAPPED.slice(0, wrap([arParagraphs[0]], 70).length),
  AR_NOTICE,
  ...AR_WRAPPED.slice(wrap([arParagraphs[0]], 70).length),
];
const arWrappedText = arWrappedLines.join('\n');
const arWrappedNoticeAt = noticeIndex(arWrappedLines, AR_NOTICE);
const arWrappedLastMarker = 1;
check('no wrapped Arabic line reaches the paragraph threshold',
  AR_WRAPPED.every((line) => line.length < 110));
check('the wrapped Arabic notice is inside the gap window', arWrappedNoticeAt - arWrappedLastMarker <= 25);
const arWrapped = extractExcerpt(arWrappedText, 'ar', 4000) as string;
check('the wrapped Arabic passage opens on the first paragraph',
  Boolean(arWrapped) && arWrapped.startsWith(arParagraphs[0].slice(0, 40)));
check('the wrapped Arabic passage keeps every paragraph, in order',
  Boolean(arWrapped) && ordered(arWrapped, arParagraphs));

console.log('the order check notices damage');
const enPassage = enWrapped as string;
check('the checker accepts the passage it was given', Boolean(enPassage) && ordered(enPassage, enParagraphs));
check('the checker rejects a paragraph with a fragment missing',
  !ordered(enPassage.replace(enParagraphs[2].slice(0, 45), ''), enParagraphs));
check('the checker rejects two paragraphs in the wrong order',
  !ordered([enParagraphs[0], enParagraphs[2], enParagraphs[1], ...enParagraphs.slice(3)].join(' '), enParagraphs));
check('the checker rejects a paragraph that is only half there',
  !ordered(enParagraphs[0] + ' ' + enParagraphs[1].slice(0, 60), [enParagraphs[0], enParagraphs[1]]));

console.log('the gate drops the damaged token, not the paragraph');
const gated = gatePassage(ARABIC_WITH_NOISE, 'ar');
check('removes exactly the three damaged tokens', gated.removed === 3, `removed ${gated.removed}`);
check('reports why', gated.faults.join(',').includes('latin-word'), gated.faults.join(','));

console.log('no output is longer or different from its source');
for (const [name, source, lang] of [
  ['quran', QURAN, 'ar'], ['hadith', HADITH, 'ar'], ['poetry', POETRY, 'ar'],
  ['classical', CLASSICAL, 'ar'], ['english', ENGLISH_PROSE, 'en'],
  ['academic', ENGLISH_ACADEMIC, 'en'], ['bilingual', ENGLISH_WITH_ARABIC, 'en'],
] as const) {
  const text = extractExcerpt(source, lang);
  check(`${name}: every word comes from the source`, Boolean(text) && fromSource(text as string, source));
  check(`${name}: looksReadable(output)`, Boolean(text) && looksReadable(text as string, lang));
}

console.log(failures === 0 ? '\nall excerpt quality checks passed' : `\n${failures} check(s) failed`);
if (failures > 0) process.exit(1);
