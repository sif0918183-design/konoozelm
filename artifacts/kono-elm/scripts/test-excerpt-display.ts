/**
 * What a visitor reads under "من نص الكتاب".
 *
 * The fixture is forty stored passages read and graded by hand. The gate may not
 * hide a passage that reads, and the trim has to move the opening of a passage
 * that starts in a contents list, a footnote block or a bibliography.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  displayExcerpt,
  hasScanDebris,
  isFrontSegment,
  tidyExcerpt,
  trimFrontMatter
} from '../src/lib/excerpt-display';
import { WITHHELD_EXCERPTS } from '../src/data/withheld-excerpts';

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

interface Labeled {
  id: string;
  label: 'A' | 'B' | 'C' | 'D';
  text: string;
}
const fixture = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'excerpt-quality-labels.json'), 'utf8')
) as { note: string; cases: Labeled[] };

console.log('a readable passage is never hidden');
const readable = fixture.cases.filter((c) => c.label === 'A' || c.label === 'B');
check('the fixture carries forty graded passages', fixture.cases.length === 40);
check('fourteen of them read', readable.length === 14);
for (const item of readable) {
  const view = displayExcerpt(item.text);
  check(`${item.id} (${item.label}) still shows`, view !== null, view === null ? 'hidden' : '');
}

console.log('a passage that opens in the front matter is trimmed to its prose');
const trimmedIds = [
  'ozkorallh_20181028_1818',
  'd5_20191210',
  'DyaFaraid',
  'tha-4400',
  'BBib-Alex-17159',
  'content_20260413_1945',
  'manhaj_feqh_shafiei'
];
for (const id of trimmedIds) {
  const item = fixture.cases.find((c) => c.id === id);
  if (!item) {
    check(`${id} is in the fixture`, false);
    continue;
  }
  const { dropped } = trimFrontMatter(tidyExcerpt(item.text));
  check(`${id} loses its front matter`, dropped >= 1, `dropped ${dropped}`);
}

console.log('the trim leaves a passage that already opens on prose alone');
for (const id of ['AAlexandrina-062257', '20260729_20260729_1204']) {
  const item = fixture.cases.find((c) => c.id === id)!;
  const { dropped } = trimFrontMatter(tidyExcerpt(item.text));
  check(`${id} loses nothing`, dropped === 0, `dropped ${dropped}`);
}

console.log('the debris gate fires on evidence, and only on evidence');
const debris: [string, string][] = [
  ['latin inside the words', 'هذا كتاب في العلم وقد كان المؤلف يقول إن الMethod هنا خطأ وإن الKitab طبعة ثانية والFihris في آخره والBab الأول منه'],
  ['words longer than words', 'وقد ذكر المؤلف في هذا الباب أن المسألة تحتاج إلى تأمل والكلمةالمسألةالكبيرةالتيليسلهانظيرفيالكتب وقد قال والمسألةالطويلةالتيلايحصيهاالعدوالثالثةالتيليسوالرابعةالتيليستكذلكفيشيءمنالكتب وقدالمسألةالخامسةالتيلايحصيهاالعدوالسادسةالتيلاتنتهي'],
  ['letters repeated by the scanner', 'قال الشيخ رحمه الله تعالى إن هذا البببباب من أهم الأبواب وقد بينه العلمممماء في كتبهم المشهورة وقد ذككككره غير واحد'],
  ['no glue words at all', 'كتاب علم بحث درس فهم شرح باب فصل أصل فرع حكم دليل نص ظاهر خفي عام خاص']
];
for (const [name, text] of debris) {
  check(`${name} is withheld`, hasScanDebris(text), 'not flagged');
}
for (const item of readable.slice(0, 6)) {
  check(`${item.id} carries no debris`, !hasScanDebris(item.text));
}
check(
  'one mixed word is not evidence',
  !hasScanDebris('وقد قال المؤلف إن الMethod في هذا الموضع خطأ مطبعي وقد صححه المحقق في الطبعة الثانية من الكتاب'),
  'a single mixed token must not hide a passage'
);

console.log('what counts as a front-matter segment');
check('a contents entry with a doubled letter', isFrontSegment('المببحث الخامس : خلاصة أقوال أهل العلم في المسألة .'));
check('a footnote with reversed brackets', isFrontSegment(')٤(\u200f منظومة في العمل بالاسطلاب مخطوطة .'));
check('a footnote with Arabic-Indic digits', isFrontSegment('(۱) جذعاً: الجذع: الصخير من البهائم'));
check('a bibliography entry', isFrontSegment('-الطرق الحكمية في السياسة الشرعية- ط'));
check('a thanks page', isFrontSegment('كما أتقدم بأسمى آيات الشكر والعرفان للأستاذ الدكتور عبد المجيد بن نعمية على تفضله بالإشراف على هذا العمل وما أسداه من تصويب ونصح وإرشاد فكان نعم المعين في إخراج هذا العمل إلى النور'));
check('a catalogue record', isFrontSegment('فهرسة مكتبة الملك فهد الوطنية أثناء النشر'));
check('a sentence of the book is not front matter', !isFrontSegment('وقد ذكر المحققون في هذا الباب أن النظر في المسائل الأصولية يفتقر إلى معرفة أصول الفقه'));
check('a long sentence that says بقلم is not front matter', !isFrontSegment('وقد قال المؤلف في مقدمة كتابه الذي طبع مرات إن هذا الفن يحتاج إلى صبر طويل وأن من كتب فيه بقلمه فقد تكلف ما لا يلزمه'));

console.log('the displayed passage');
check('nothing in gives nothing out', displayExcerpt(null) === null && displayExcerpt('') === null);
check('a fragment is not an opening', displayExcerpt('الحمد لله رب العالمين') === null);
const led = fixture.cases.find((c) => c.id === 'd5_20191210')!;
const shown = displayExcerpt(led.text) as string;
check('a contents-led passage now opens on prose', Boolean(shown) && !/^بعض العوامل المؤثرة/.test(shown), shown ? shown.slice(0, 40) : 'null');
check('the passage is not longer than what was stored', Boolean(shown) && shown.length <= led.text.length);
check('showing it twice changes nothing', displayExcerpt(shown) === shown);
const tidy = tidyExcerpt('كتاب\u0640\u0640العلم\u200f  في   الفن');
check('tatweel and bidi marks are dropped', tidy === 'كتابالعلم في الفن', JSON.stringify(tidy));

console.log('the withheld list is a decision, not a guess');
const withheldIds = Object.keys(WITHHELD_EXCERPTS);
check('it carries the passages read in the audit', withheldIds.length >= 37, `${withheldIds.length} ids`);
check(
  'every entry says what is wrong with it',
  withheldIds.every((id) => id.trim().length > 0 && !/\s/.test(id) && WITHHELD_EXCERPTS[id].length >= 4)
);
const clean = fixture.cases.find((c) => c.label === 'A')!;
check('a withheld id hides a passage that reads', displayExcerpt(clean.text, withheldIds[0]) === null);
check('an id that is not withheld does not', displayExcerpt(clean.text, 'not-on-the-list') !== null);

console.log(`\n${passed}/${passed + failed} checks passed`);
if (failed > 0) process.exit(1);
