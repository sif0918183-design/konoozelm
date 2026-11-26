const PERSIAN_LETTERS: Record<string, string> = {
  'ی': 'ي',
  'ک': 'ك',
  'ۀ': 'ة'
};

/**
 * Titles imported from archive.org carry the item identifier: `117183 - صحيح
 * البخاري`, `صحیح _090778_ البخاري`, `book-صحیح مسلم`. The identifier is noise
 * for a reader and it leaked into page headings, so strip it at render time.
 * Only 3+ digit tokens are treated as identifiers, which keeps volume ranges
 * such as "1-10" intact.
 */
export function cleanBookTitle(raw: string | null | undefined): string {
  if (!raw) return '';

  let title = raw.trim();
  title = title.replace(/^book[-_\s]+/i, '');
  title = title.replace(/^[-_\s]*\d{3,}[-_\s]*/, '');
  title = title.replace(/[-_\s]+\d{3,}[-_\s]*$/, '');
  title = title.replace(/_\d{3,}_/g, ' ');
  title = title.replace(/^(\d{4,})([\u0600-\u06FFa-zA-Z])/, '$2');
  title = title.replace(/\s+\d{4,}\s+/g, ' ');
  title = title.replace(/\s[-–—_]\s*\d{3,}\s+(?=\S)/g, ' ');
  for (let pass = 0; pass < 2; pass += 1) {
    title = title.replace(/([\u0600-\u06FFa-zA-Z])_([\u0600-\u06FFa-zA-Z])/g, '$1 $2');
  }
  title = title.replace(/[-_]{2,}/g, ' ');
  title = title.replace(/\s{2,}/g, ' ').trim();
  title = title.replace(/[یۀک]/g, (letter) => PERSIAN_LETTERS[letter] || letter);
  title = title.replace(/^[\s\-–—_,.:]+|[\s\-–—_,.:]+$/g, '').trim();

  return title || raw.trim();
}
