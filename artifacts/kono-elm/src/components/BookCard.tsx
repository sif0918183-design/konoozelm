'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Book as BookIcon, Download, Loader2, Layers, BookOpen } from 'lucide-react';
import { getShortSlug } from '@/lib/slug-utils';
import { type Book, type BookFile, getBookFiles } from '@/lib/archive-api';
import { cn, isAuthorUnknown } from '@/lib/utils';
import BookPartsDialog from './BookPartsDialog';
import DownloadModal from './DownloadModal';
import { translations } from '@/lib/translations';
import { cleanBookTitle } from '@/lib/book-title';

interface BookCardProps {
  book: Book;
  lang?: 'ar' | 'en';
  initialFiles?: BookFile[];
  initialSeoSlug?: string | null;
  /** Renders only the read/download actions, for pages that show the cover themselves. */
  compact?: boolean;
  /** The first cards of a grid: load their covers immediately instead of lazily. */
  eager?: boolean;
}

export default function BookCard({ book, lang = 'ar', initialFiles, initialSeoSlug, compact = false, eager = false }: BookCardProps) {
  const t = translations[lang];
  const router = useRouter();
  const [seoSlug, setSeoSlug] = useState<string | null>(initialSeoSlug || null);
  const [files, setFiles] = useState<BookFile[]>(initialFiles || []);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [imageError, setImageError] = useState(false);

  // The card slot is about 220 px wide, so a 240 px source covers a normal
  // screen and 320 px covers a retina one; the 160 px thumbnail this replaced
  // was upscaled to nearly three times its size and looked soft.
  const coverSrc = (book.coverImage || `/thumb/${book.identifier}`).split('?')[0];
  const thumbSrc = coverSrc.startsWith('/cover/')
    ? `/thumb/${coverSrc.slice('/cover/'.length)}`
    : coverSrc;
  const sizedCover = (width: number) => (thumbSrc.startsWith('/thumb/') ? `${thumbSrc}?w=${width}` : thumbSrc);
  const [showPartsDialog, setShowPartsDialog] = useState(false);
  const [dialogMode, setDialogMode] = useState<'read' | 'download'>('read');
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [selectedFile, setSelectedFile] = useState<BookFile | null>(null);

  useEffect(() => {
    const fetchFiles = async () => {
      if (initialFiles !== undefined) return;
      setIsLoadingFiles(true);
      try {
        const bookFiles = await getBookFiles(book.identifier);
        setFiles(bookFiles);
      } catch (error) {
        console.error('Error fetching book files:', error);
      } finally {
        setIsLoadingFiles(false);
      }
    };

    fetchFiles();
  }, [book.identifier, lang, initialFiles]);

  const handleRead = () => {
    if (files.length > 1) {
      setDialogMode('read');
      setShowPartsDialog(true);
    } else if (files.length === 1) {
      const readerUrl = `/reader?pdf=${encodeURIComponent(files[0].url)}&title=${encodeURIComponent(book.title)}&lang=${lang}`;
      router.push(readerUrl);
    } else {
      if (typeof window !== 'undefined' && !navigator.onLine) {
        alert(t.offline_notice);
      } else if (files.length === 0 && !isLoadingFiles) {
        alert(lang === 'ar' ? 'لايمكن فتح الكتاب بسبب ضعف الإنترنت، يرجى تحديث الصفحة المحاولة مرة أخرى' : 'The book cannot be opened due to weak internet, please refresh the page and try again');
      }
    }
  };

  const handleDownload = () => {
    if (files.length > 1) {
      setDialogMode('download');
      setShowPartsDialog(true);
    } else if (files.length === 1) {
      setSelectedFile(files[0]);
      setShowDownloadModal(true);
    }
  };

  const triggerDownload = (file: BookFile) => {
    setSelectedFile(file);
    setShowDownloadModal(true);
  };

  const displayTitle = cleanBookTitle(book.title);
  const idealSlug = getShortSlug(book.title, book.identifier, lang);
  const finalSlug = seoSlug || idealSlug;

  const detailsHref = lang === 'en'
    ? `/en/book/${encodeURIComponent(finalSlug)}`
    : `/book/${encodeURIComponent(finalSlug)}`;

  return (
    <div className={`group relative flex flex-col overflow-hidden ${compact ? '' : 'h-full'} ${
      compact
        ? 'rounded-xl border border-primary-900/10 bg-white p-3'
        : 'rounded-2xl border border-primary-900/10 bg-white shadow-[0_2px_12px_rgba(15,46,34,0.05)] transition-all duration-300 hover:-translate-y-0.5 hover:border-primary-900/20 hover:shadow-[0_16px_36px_rgba(15,46,34,0.12)]'
    } ${lang === 'en' ? 'text-left' : 'text-right'}`} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {/* Detail Link (Internal SEO link) - Only for the card body, excluding buttons */}
      <a
        href={detailsHref}
        className="absolute inset-0 z-0 cursor-pointer"
        aria-label="View Details"
      />

      {/* Main Content Area */}
      {!compact && (
        <>
            <div className="relative aspect-[3/4] w-full overflow-hidden bg-gradient-to-br from-primary-50 to-white">
              {!imageError ? (
                <img
                  src={sizedCover(320)}
                  srcSet={`${sizedCover(240)} 240w, ${sizedCover(320)} 320w`}
                  sizes="(max-width: 640px) 42vw, (max-width: 1024px) 28vw, 220px"
                  alt={displayTitle}
                  loading={eager ? 'eager' : 'lazy'}
                  fetchPriority={eager ? 'high' : 'auto'}
                  decoding="async"
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                  onError={() => setImageError(true)}
                />
              ) : (
                <div className="flex h-full items-center justify-center">
                  <BookIcon className="h-10 w-10 text-primary-200" />
                </div>
              )}

              {book.year && (
                <span className="absolute end-2 top-2 rounded-full bg-primary-900/85 px-2 py-0.5 text-[10px] font-bold text-gold-100 backdrop-blur-sm">
                  {book.year}
                </span>
              )}
              {files.length > 1 && (
                <span className="absolute start-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-primary-900 backdrop-blur-sm">
                  <Layers className="h-3 w-3" />
                  {files.length}
                </span>
              )}
            </div>

            <div className="flex flex-1 flex-col p-3.5">
              <h3
                className="line-clamp-2 min-h-[2.75em] text-sm font-bold leading-snug text-gray-900 transition-colors group-hover:text-primary-800"
                title={displayTitle}
              >
                {displayTitle}
              </h3>

              <div className="mt-1.5 min-h-[1.1rem]">
                {book.author && !isAuthorUnknown(book.author) && (
                  <p className="line-clamp-1 text-xs font-medium text-gray-500" title={book.author}>
                    {book.author}
                  </p>
                )}
              </div>
            </div>
        </>
      )}

        {/* Action Buttons - Always at bottom */}
        <div className={`relative z-10 mt-auto flex flex-row gap-2 border-t border-gray-100 ${compact ? 'pt-2' : 'p-3'}`}>
          <button
            onClick={handleRead}
            disabled={isLoadingFiles}
            className={cn(
              "flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-bold transition-all duration-300 sm:gap-1.5 sm:px-3 sm:text-sm",
              "bg-primary-900 text-white hover:bg-primary-800 active:scale-95 disabled:opacity-50"
            )}
          >
            {isLoadingFiles ? (
              <Loader2 className="h-4 w-4 flex-shrink-0 animate-spin" />
            ) : (
              <BookOpen className="hidden h-4 w-4 flex-shrink-0 sm:block" />
            )}
            <span className="whitespace-nowrap">{t.read_now}</span>
          </button>

          <button
            onClick={handleDownload}
            disabled={isLoadingFiles || files.length === 0}
            className={cn(
              "flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-primary-900/15 px-2 py-2 text-[11px] font-bold transition-all duration-300 sm:gap-1.5 sm:px-3 sm:text-sm",
              "bg-white text-primary-900 hover:border-primary-900/30 hover:bg-primary-50 active:scale-95 disabled:opacity-50"
            )}
            title={t.download}
          >
            {isLoadingFiles ? (
              <Loader2 className="h-4 w-4 flex-shrink-0 animate-spin" />
            ) : (
              <Download className="hidden h-4 w-4 flex-shrink-0 sm:block" />
            )}
            <span className="whitespace-nowrap">{t.download}</span>
          </button>
        </div>

      {showPartsDialog && (
        <BookPartsDialog
          book={book}
          files={files}
          mode={dialogMode}
          onClose={() => setShowPartsDialog(false)}
          onDownload={triggerDownload}
        />
      )}

      {showDownloadModal && selectedFile && (
        <DownloadModal
          isOpen={showDownloadModal}
          onClose={() => {
            setShowDownloadModal(false);
            setSelectedFile(null);
          }}
          fileUrl={selectedFile.url}
          fileName={selectedFile.name}
          bookTitle={book.title}
          fileSize={selectedFile.size}
        />
      )}
    </div>
  );
}
