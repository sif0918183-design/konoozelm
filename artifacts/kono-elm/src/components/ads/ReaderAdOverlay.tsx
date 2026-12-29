'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { X, BookOpen } from 'lucide-react';
import AdSlot from '@/components/ads/AdSlot';
import { adsEnabled, readerAdSeconds } from '@/lib/ads';

const SEEN_KEY = 'huda:reader-ad';
/** Opening another book within this window skips the interstitial again. */
const SEEN_WINDOW_MS = 90_000;
const SKIP_AFTER_SECONDS = 2;

function seenRecently(): boolean {
  try {
    const raw = sessionStorage.getItem(SEEN_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) < SEEN_WINDOW_MS;
  } catch {
    return false;
  }
}

function remember() {
  try {
    sessionStorage.setItem(SEEN_KEY, String(Date.now()));
  } catch {
    /* private mode: the interstitial simply shows on every open */
  }
}

/**
 * Covers the reader for a few seconds when a book opens, then closes itself.
 * It claims the page's ad zone with the highest priority, so the reader shows
 * one sponsored card instead of an ad under the toolbar.
 */
export default function ReaderAdOverlay() {
  const pathname = usePathname();
  const isEnglish = pathname?.startsWith('/en');
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [remaining, setRemaining] = useState(readerAdSeconds);

  const close = useCallback(() => {
    setOpen(false);
    remember();
  }, []);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!adsEnabled || readerAdSeconds <= 0) return;
    if (seenRecently()) return;
    setOpen(true);
    setRemaining(readerAdSeconds);
  }, []);

  useEffect(() => {
    if (!open) return;

    const startedAt = Date.now();
    document.body.style.overflow = 'hidden';

    const tick = window.setInterval(() => {
      const left = readerAdSeconds - (Date.now() - startedAt) / 1000;
      if (left <= 0) {
        window.clearInterval(tick);
        close();
        return;
      }
      setRemaining(left);
    }, 100);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearInterval(tick);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = '';
    };
  }, [open, close]);

  if (!mounted || !open) return null;

  const canSkip = remaining <= readerAdSeconds - SKIP_AFTER_SECONDS;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEnglish ? 'Sponsored message' : 'رسالة إعلانية'}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-primary-950/80 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget && canSkip) close();
      }}
    >
      <div className="relative w-full max-w-lg overflow-hidden rounded-3xl border border-white/10 bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 bg-primary-900 px-5 py-3 text-white">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-gold-300" />
            <span className="text-sm font-bold">
              {isEnglish ? 'Preparing the book…' : 'جارٍ تجهيز الكتاب…'}
            </span>
          </div>
          <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-gold-200">
            {isEnglish ? 'Ad' : 'إعلان'}
          </span>
        </div>

        <div className="px-4 py-3">
          <AdSlot
            slot="reader-interstitial"
            priority={1000}
            variant="inline"
            className="my-0"
            showLabel={false}
            overlay
          />
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-5 py-3">
          <div className="flex items-center gap-2 text-xs font-bold text-gray-500">
            <span className="relative flex h-7 w-7 items-center justify-center">
              <svg className="h-7 w-7 -rotate-90" viewBox="0 0 36 36">
                <circle cx="18" cy="18" r="15" fill="none" stroke="#e5e7eb" strokeWidth="3" />
                <circle
                  cx="18"
                  cy="18"
                  r="15"
                  fill="none"
                  stroke="#b8860b"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={94.2}
                  strokeDashoffset={94.2 * (1 - remaining / (readerAdSeconds || 1))}
                  style={{ transition: 'stroke-dashoffset 150ms linear' }}
                />
              </svg>
            </span>
            <span>
              {isEnglish
                ? `Closes in ${Math.ceil(remaining)}s`
                : `تُغلق تلقائياً بعد ${Math.ceil(remaining)} ثانية`}
            </span>
          </div>

          <button
            type="button"
            onClick={close}
            disabled={!canSkip}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-primary-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <X className="h-3.5 w-3.5" />
            {isEnglish ? 'Continue reading' : 'متابعة القراءة'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
