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
 * Subject strings come from library cataloguing, complete with the vendor tag
 * ("--bibalex") and trailing punctuation. They read like a shelf label, which is
 * exactly what they are, so they are trimmed rather than rewritten.
 */
export function cleanSubjects(subjects: string[] | undefined, limit = 3): string[] {
  if (!subjects || !subjects.length) return [];
  const cleaned = subjects
    .map((entry) =>
      String(entry)
        .replace(/[.\-–—\s]*bibalex/gi, '')
        .replace(/--+/g, ' - ')
        .replace(/\s+/g, ' ')
        .replace(/[.،,\s]+$/, '')
        .trim()
    )
    .filter((label) => label.length >= 3 && label.length <= 60 && !/bibalex/i.test(label));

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
