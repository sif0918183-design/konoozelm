/**
 * The slice of an archive.org item that a book page actually renders, kept so
 * the page never has to parse the whole metadata document. A large scan lists
 * thousands of files and the document runs to megabytes; parsing it inside a
 * request costs more CPU than the Worker is given.
 */
export interface StoredBookMeta {
  identifier: string;
  title?: string;
  author?: string;
  description?: string;
  language?: string;
  pageCount?: number;
  subjects?: string[];
  ocrUrl?: string;
  /** First readable passage of the scan; null once a sweep found none. */
  excerpt?: string | null;
  publisher?: string;
  publishedDate?: string;
  volume?: string;
  /** Extraction rules version; the sweep revisits objects below the current one. */
  detailsVersion?: number;
  /** Rules version that produced the passage; bumping it forces re-extraction. */
  excerptVersion?: number;
  files: { name: string; url: string; format?: string; size?: string }[];
  syncedAt: string;
}

function asText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (Array.isArray(value)) return value.filter((v) => typeof v === 'string').join(', ') || undefined;
  return undefined;
}

function pdfFiles(identifier: string, files: any[]) {
  return (files || [])
    .filter((file: any) => {
      const name = String(file?.name || '').toLowerCase();
      return name.endsWith('.pdf') && !name.endsWith('_text.pdf');
    })
    .map((file: any) => ({
      name: file.title || String(file.name).replace('.pdf', '').replace(/_/g, ' '),
      url: `https://archive.org/download/${identifier}/${encodeURIComponent(file.name)}`,
      format: file.format,
      size: file.size
    }));
}

export function extractBookMeta(identifier: string, data: any): StoredBookMeta {
  const files = data?.files || [];
  const ocr = files.find((f: any) => String(f?.name || '').toLowerCase().endsWith('_djvu.txt'));
  const pageCount = Number(data?.metadata?.imagecount || data?.item_last_updated ? data?.metadata?.imagecount : 0);

  return {
    identifier,
    title: asText(data?.metadata?.title),
    author: asText(data?.metadata?.creator || data?.metadata?.author),
    description: asText(data?.metadata?.description),
    language: asText(data?.metadata?.language),
    pageCount: Number.isFinite(pageCount) && pageCount > 0 ? pageCount : undefined,
    subjects: Array.isArray(data?.metadata?.subject)
      ? data.metadata.subject
      : asText(data?.metadata?.subject)?.split(/[;,]/).map((s) => s.trim()).filter(Boolean),
    ocrUrl: ocr ? `https://archive.org/download/${identifier}/${encodeURIComponent(ocr.name)}` : undefined,
    files: pdfFiles(identifier, files),
    syncedAt: new Date().toISOString()
  };
}
