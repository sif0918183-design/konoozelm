/**
 * Publication facts a book page can state without inventing anything. archive.org
 * carries them unevenly - a third of the catalogue has a publisher, half has a
 * date - so every field is optional and the page only shows what exists.
 */
export interface BookDetails {
  // null, not undefined: JSON drops undefined keys and the merge on the Worker
  // would then keep whatever junk an earlier pass stored.
  publisher: string | null;
  publishedDate: string | null;
  volume: string | null;
}

function text(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (Array.isArray(value)) {
    const joined = value
      .filter((entry) => typeof entry === 'string')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .join(', ');
    return joined || undefined;
  }
  return undefined;
}

/** Values that look like data but say nothing. */
const JUNK = new Set([
  'none', 'null', 'n/a', 'na', '-', '--', '?', 'unknown', 'n.p.', 'np', 's.n.', 'sn',
  'د.ن', 'د . ن', 'دون ناشر', 'بدون ناشر', 'لا يوجد'
]);

function clean(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return JUNK.has(trimmed.toLowerCase()) ? undefined : trimmed;
}

function yearOf(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const match = raw.match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
  return match ? match[1] : undefined;
}

export function extractBookDetails(metadata: any): BookDetails {
  const publisher = clean(text(metadata?.publisher));
  const volume = clean(text(metadata?.volume));

  // A user upload carries its upload date in `date`, and printing 2026 as the
  // year of a tenth-century text is worse than printing nothing. When the year
  // matches the day the item was added, and nothing else vouches for it, drop it.
  const rawDate = text(metadata?.date) || text(metadata?.year);
  const addedYear = yearOf(text(metadata?.addeddate) || text(metadata?.publicdate));
  const publishedYear = yearOf(rawDate);
  const looksLikeUpload = Boolean(publishedYear && addedYear && publishedYear === addedYear && !publisher);
  // "[19--]" and "[199-?]" are cataloguer shorthand for "we do not know".
  const uncertain = Boolean(rawDate && /\[[^\]]*[-?][^\]]*\]/.test(rawDate));
  const publishedDate = looksLikeUpload || uncertain
    ? null
    : publishedYear || (rawDate ? rawDate.slice(0, 32) : null);

  return {
    publisher: publisher ? publisher.slice(0, 80) : null,
    publishedDate,
    volume: volume ? volume.slice(0, 24) : null
  };
}

export function formatFileSize(size: string | number | undefined): string | undefined {
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes <= 0) return undefined;
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * `subject` on archive.org is typed by whoever uploaded the scan, so it holds
 * real shelf labels next to emoji, bare numbers, the uploader's own name and
 * keyboard mash ("صثقصث"). A label is kept only when it reads like a subject:
 * several letters, and either a phrase, the Arabic article, a common Arabic
 * word ending, or a single Latin word of reasonable length.
 */
function isPlausibleSubject(label: string): boolean {
  const letters = label.match(/[\u0600-\u06FFA-Za-z]/g) || [];
  if (letters.length < 3) return false;

  const hasSpace = /\s/.test(label.trim());
  if (hasSpace) return true;
  if (/^ال/.test(label)) return true;
  if (/(ة|ات|ون|ين|اء)$/.test(label)) return true;
  return /^[A-Za-z]{4,}$/.test(label);
}

export function cleanSubjects(subjects: string[] | undefined, limit = 3): string[] {
  if (!subjects || !subjects.length) return [];

  const cleaned = subjects
    .map((entry) =>
      String(entry)
        .replace(/[.\-–—\s]*bibalex/gi, '')
        .replace(/^#+\s*/, '')
        .replace(/--+/g, ' - ')
        .replace(/[،,]\s*[-–]\s*/g, '، ')
        .replace(/\s+/g, ' ')
        .replace(/[.،,\s]+$/, '')
        .trim()
    )
    // "د. صالح العلي" is the uploader's name, not a shelf label.
    .filter((label) => !/^د\.\s/.test(label))
    .filter((label) => label.length >= 3 && label.length <= 60)
    .filter((label) => !/bibalex/i.test(label))
    .filter(isPlausibleSubject);

  // Shorter labels first, then drop any that merely repeat a longer one, so a
  // book shows "صحيح البخارى" instead of that plus the catalogue's sentence.
  const seen: string[] = [];
  cleaned
    .slice()
    .sort((a, b) => a.length - b.length)
    .forEach((label) => {
      const overlap = seen.some((kept) => label.indexOf(kept) !== -1 || kept.indexOf(label) !== -1);
      if (!overlap) seen.push(label);
    });
  return seen.slice(0, limit);
}

/**
 * The same field that carries a real blurb carries keyboard mash ("ثصقصث").
 * A description needs words, not letters, before it is worth rendering.
 */
export function isPlausibleDescription(text: string | undefined | null): boolean {
  if (!text) return false;
  const trimmed = String(text).trim();
  if (trimmed.length < 15) return false;
  return trimmed.split(/\s+/).length >= 3;
}
