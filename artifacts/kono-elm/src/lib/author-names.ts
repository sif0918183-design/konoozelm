/**
 * archive.org stores whoever uploaded the scan in `creator`, so the catalogue's
 * author column mixes real authors with uploader accounts ("Yedali",
 * "Free_Islamic_Books"), publishers ("مكتبة طريق الإسلام") and subjects. An
 * author page built from that column unfiltered would publish hundreds of pages
 * named after uploaders, so names are screened before they earn a page.
 */
const INSTITUTION = new RegExp(
  [
    'library',
    'librar',
    'books?\\b',
    'house',
    'academy',
    'foundation',
    'institute',
    'centre',
    'center',
    'society',
    'press',
    'publish',
    'distribution',
    'network',
    'www\\.',
    '\\.com',
    '\\.org',
    'http',
    '@',
    '_',
    '\\d{3,}',
    'servant',
    'unknown',
    'anonymous',
    'admin',
    'team',
    'group',
    'store',
    'shop',
    'quran',
    'archive',
    'scanner',
    'pdf',
    'مكتبة',
    'مؤسسة',
    'مركز',
    'جمعية',
    'شبكة',
    'موقع',
    'شركة',
    'مجمع',
    'لجنة',
    'دار ',
    'نشر',
    'توزيع',
    'مجهول',
    'غير معروف',
    'إسلام',
    'اسلام',
    'مصورات',
    'مجلة',
    'صحيفة',
    'قناة',
    'رابطة',
    'هيئة',
    'وزارة',
    'جامعة',
    'كلية',
    'معهد'
  ].join('|'),
  'i'
);

const PERSON_HINT = /^(ابن|ابو|أبو|الإمام|الامام|شيخ|الشيخ|د\.|الدكتور|العلامة)/;

export function looksLikePersonName(raw: string): boolean {
  const name = (raw || '').replace(/["'«»]/g, ' ').replace(/\s+/g, ' ').trim();
  if (name.length < 6 || name.length > 70) return false;
  if (INSTITUTION.test(name)) return false;

  const words = name.split(' ').filter((word) => word.length > 1);
  if (words.length < 2) return false;

  if (/[\u0600-\u06FF]/.test(name)) {
    return PERSON_HINT.test(name) || words.length >= 2;
  }

  if (!/^[A-Za-z0-9 .'-]+$/.test(name)) return false;
  return words.every((word) => /^[A-Z]/.test(word) || word.includes('-'));
}

/** Diacritics, alef forms and ta-marbuta differ between scans of one name. */
export function normalizeAuthorName(raw: string): string {
  return (raw || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/["'«».,،:;()[\]\-_/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
