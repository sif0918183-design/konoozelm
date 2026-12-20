'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Download, Info, Heart, Sparkles, ArrowLeft, ArrowRight } from 'lucide-react';
import { cn, optimizeArchiveUrl, formatBytes } from '@/lib/utils';
import { translations } from '@/lib/translations';
import { usePathname } from 'next/navigation';
import AdverticaAd from '@/components/AdverticaAd';
import DonationModal from '@/components/DonationModal';

interface DownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  fileUrl: string;
  fileName: string;
  bookTitle: string;
  fileSize?: string | number;
}

export default function DownloadModal({
  isOpen,
  onClose,
  fileUrl,
  fileName,
  bookTitle,
  fileSize,
}: DownloadModalProps) {
  const pathname = usePathname();
  const isEnglish = pathname?.startsWith('/en');
  const lang = isEnglish ? 'en' : 'ar';
  const t = translations[lang];

  const [progress, setProgress] = useState(0);
  const [isComplete, setIsComplete] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [donationOpen, setDonationOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // The card that opens this modal animates a translate on hover, and a
  // transformed ancestor turns position:fixed into a box inside the card, so
  // the overlay is rendered into <body> instead of in place.
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!isOpen) {
      setProgress(0);
      setIsComplete(false);
      setDonationOpen(false);
      return;
    }

    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setProgress(0);
      setIsComplete(false);
      return;
    }

    // Scroll container to top immediately when opened
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }

    // Preconnect to ad CDN for fast resource loading
    const preconnect1 = document.createElement('link');
    preconnect1.rel = 'preconnect';
    preconnect1.href = 'https://fond-appointment.com';
    preconnect1.crossOrigin = 'anonymous';

    const dnsPrefetch = document.createElement('link');
    dnsPrefetch.rel = 'dns-prefetch';
    dnsPrefetch.href = 'https://fond-appointment.com';

    document.head.appendChild(preconnect1);
    document.head.appendChild(dnsPrefetch);

    const duration = 3000; // 3 seconds
    const interval = 100;
    const increment = (interval / duration) * 100;

    const timer = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          clearInterval(timer);
          setIsComplete(true);
          return 100;
        }
        return prev + increment;
      });
    }, interval);

    return () => {
      clearInterval(timer);
      if (document.head.contains(preconnect1)) document.head.removeChild(preconnect1);
      if (document.head.contains(dnsPrefetch)) document.head.removeChild(dnsPrefetch);
    };
  }, [isOpen]);

  const getDownloadUrl = useCallback((isFallbackRoute: boolean) => {
    const optimizedUrl = optimizeArchiveUrl(fileUrl);
    const downloadName = bookTitle.endsWith('.pdf') ? bookTitle : `${bookTitle}.pdf`;
    return `/api/download?url=${encodeURIComponent(optimizedUrl)}&filename=${encodeURIComponent(downloadName)}${isFallbackRoute ? '&fallback=true' : ''}`;
  }, [fileUrl, bookTitle]);

  const handleStartDownload = useCallback((isFallbackRoute = false) => {
    const downloadName = bookTitle.endsWith('.pdf') ? bookTitle : `${bookTitle}.pdf`;
    const proxyUrl = getDownloadUrl(isFallbackRoute);

    const link = document.createElement('a');
    link.href = proxyUrl;
    link.setAttribute('download', downloadName);
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    // The visitor just took something valuable for free: the moment to ask.
    window.dispatchEvent(
      new CustomEvent('huda:donation-trigger', { detail: { reason: 'download' } })
    );
  }, [bookTitle, getDownloadUrl]);

  // Trigger automatic download when complete, but do NOT close the window automatically
  useEffect(() => {
    if (isComplete && isOpen) {
      handleStartDownload();
    }
  }, [isComplete, isOpen, handleStartDownload]);

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div
      ref={containerRef}
      className="fixed inset-0 z-[100] bg-[#fcfcf8] overflow-y-auto animate-in fade-in duration-300"
      dir={isEnglish ? 'ltr' : 'rtl'}
    >
      <div className="min-h-screen flex flex-col justify-between p-3 sm:p-4 md:p-8 max-w-7xl mx-auto relative">

        {/* Top Header Bar */}
        <div className="flex items-center justify-between pb-4 border-b border-gold-200/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-primary-900 text-gold-200 flex items-center justify-center font-bold shadow-md">
              <Download className="w-5 h-5 animate-bounce" />
            </div>
            <div>
              <h1 className="text-lg md:text-2xl font-bold text-primary-900">
                {t.preparing_book}
              </h1>
              <p className="text-xs text-gray-500 font-medium line-clamp-1 max-w-xs sm:max-w-md md:max-w-xl">
                {bookTitle}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2.5 sm:p-3 bg-white hover:bg-gray-100 border border-gray-200 rounded-2xl text-gray-500 hover:text-gray-800 transition-colors shadow-sm flex items-center gap-2 text-xs md:text-sm font-bold"
          >
            <X className="w-5 h-5" />
            <span className="hidden sm:inline">{t.cancel_and_return}</span>
          </button>
        </div>

        {/* Center Content: Download Progress + Ads Grid + Compact Notice Box */}
        <div className="my-6 space-y-6">

          {/* Main Download Progress Banner */}
          <div className="bg-gradient-to-br from-primary-900 via-primary-800 to-primary-950 text-white rounded-3xl p-5 md:p-8 shadow-xl border border-gold-400/20 relative overflow-hidden">
            <div className="absolute -top-24 -right-24 w-72 h-72 bg-gold-500/10 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-24 -left-24 w-72 h-72 bg-primary-400/10 rounded-full blur-3xl pointer-events-none" />

            <div className="relative z-10 flex flex-col lg:flex-row items-center justify-between gap-6">

              {/* Progress Indicator */}
              <div className="w-full bg-white/10 backdrop-blur-md rounded-2xl p-4 sm:p-6 border border-white/15 flex flex-col items-center">
                <div className="flex justify-between items-center w-full mb-3 text-sm">
                  <span className="font-bold text-gold-200">{t.preparation_progress}</span>
                  <span className="text-2xl font-black text-white">{Math.round(progress)}%</span>
                </div>

                <div className="w-full bg-black/20 h-5 rounded-2xl overflow-hidden p-1 relative shadow-inner">
                  <div
                    className="h-full bg-gradient-to-r from-gold-500 via-gold-400 to-amber-300 rounded-xl transition-all duration-300 ease-out relative"
                    style={{ width: `${progress}%` }}
                  >
                    <div className="absolute inset-0 bg-[linear-gradient(45deg,rgba(255,255,255,0.2)_25%,transparent_25%,transparent_50%,rgba(255,255,255,0.2)_50%,rgba(255,255,255,0.2)_75%,transparent_75%,transparent)] bg-[length:1.5rem_1.5rem] animate-[progress-stripe_2s_linear_infinite]" />
                  </div>
                </div>

                <div className="mt-3 text-xs text-primary-200 text-center font-medium w-full">
                  {fileSize && (
                    <span className="block mb-1 opacity-80" dir={isEnglish ? 'ltr' : 'rtl'}>
                      {formatBytes((Number(fileSize) * progress) / 100)} {t.of_label} {formatBytes(fileSize)}
                    </span>
                  )}
                  <span>{isComplete ? (isEnglish ? 'Download starting automatically...' : 'جاري بدء التحميل تلقائياً...') : t.dont_close_page}</span>
                  {isComplete && (
                    <div className="mt-3 pt-3 border-t border-white/10 flex flex-col items-center gap-1.5 w-full">
                      <button
                        onClick={() => handleStartDownload(true)}
                        className="text-gold-300 hover:text-amber-200 text-xs font-bold underline transition-colors"
                      >
                        {isEnglish ? 'If download does not start, click here for direct download' : 'إذا لم يبدأ التحميل، اضغط هنا للتحميل المباشر من السيرفر البديل'}
                      </button>
                    </div>
                  )}
                </div>
              </div>

            </div>
          </div>

          {/* Donation Appeal */}
          <button
            type="button"
            onClick={() => setDonationOpen(true)}
            aria-label={t.support_ad_cta}
            className="group relative block w-full overflow-hidden rounded-3xl p-[2px] text-start transition-transform duration-300 hover:-translate-y-0.5 focus:outline-none focus-visible:ring-4 focus-visible:ring-gold-400/40"
          >
            <span className="absolute inset-0 animate-[donation-sheen_6s_linear_infinite] bg-[linear-gradient(110deg,#7c2d12,#b45309,#fbbf24,#b45309,#7c2d12)] bg-[length:300%_100%]" />
            <span className="absolute inset-[2px] rounded-[22px] bg-gradient-to-br from-primary-950 via-primary-900 to-primary-950" />

            <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_85%_-20%,rgba(251,191,36,0.18),transparent_55%)]" />
            <span className="pointer-events-none absolute top-4 end-1/4 text-gold-200/20 animate-[donation-float_8s_ease-in-out_infinite]">
              <Sparkles className="h-5 w-5" />
            </span>
            <span className="pointer-events-none absolute bottom-4 start-1/4 text-gold-300/20 animate-[donation-float_9s_ease-in-out_infinite_1.5s]">
              <Sparkles className="h-7 w-7" />
            </span>

            <span className="relative z-10 flex flex-col gap-5 p-5 sm:p-6 md:flex-row md:items-center md:justify-between md:gap-8">
              <span className="flex flex-1 items-start gap-4">
                <span className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gold-500/15 ring-1 ring-gold-400/40">
                  <span className="absolute inset-0 animate-ping rounded-2xl bg-gold-500/20" />
                  <Heart className="relative h-6 w-6 fill-gold-400 text-gold-400" />
                </span>

                <span className="block min-w-0">
                  <span className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-gold-400/30 bg-gold-500/10 px-2.5 py-0.5 text-[11px] font-bold text-gold-200">
                    <Sparkles className="h-3 w-3" />
                    {t.support_ad_badge}
                  </span>
                  <span className="block text-base font-black leading-snug text-white sm:text-lg">
                    {t.support_ad_title}
                  </span>
                  <span className="mt-1 block max-w-2xl text-xs leading-relaxed text-primary-100/85 sm:text-sm">
                    {t.support_ad_body}
                  </span>
                </span>
              </span>

              <span className="flex shrink-0 flex-col items-center gap-2 md:items-end">
                <span className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-gold-500 to-amber-400 px-6 py-3 text-sm font-black text-primary-950 shadow-lg shadow-gold-900/30 transition-all duration-300 group-hover:from-gold-400 group-hover:to-amber-300 group-hover:shadow-gold-700/40">
                  <Heart className="h-4 w-4 fill-primary-950" />
                  {t.support_ad_cta}
                  {isEnglish ? (
                    <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
                  ) : (
                    <ArrowLeft className="h-4 w-4 transition-transform duration-300 group-hover:-translate-x-1" />
                  )}
                </span>
                <span className="max-w-[15rem] text-center text-[11px] font-medium leading-snug text-gold-200/70 md:text-end">
                  {t.support_ad_note}
                </span>
              </span>
            </span>
          </button>

          {/* 6 Advertisements Grid Section (Placed Above Educational Notice on Mobile & Desktop) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-2">
              <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                {lang === 'ar' ? 'إعلانات راعية' : 'Sponsored Ads'}
              </span>
              <span className="text-xs font-medium text-gold-700 bg-gold-50 px-3 py-1 rounded-full border border-gold-200">
                {lang === 'ar' ? 'يدعم استمرار المكتبة المجانية' : 'Supports free access'}
              </span>
            </div>

            {/* Grid displaying 6 Ad Slots */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              <div className="p-2 bg-white rounded-3xl border border-gray-200 shadow-sm flex items-center justify-center w-full overflow-hidden transition-all hover:shadow-md">
                <AdverticaAd className="my-0" />
              </div>
              <div className="p-2 bg-white rounded-3xl border border-gray-200 shadow-sm flex items-center justify-center w-full overflow-hidden transition-all hover:shadow-md">
                <AdverticaAd className="my-0" />
              </div>
              <div className="p-2 bg-white rounded-3xl border border-gray-200 shadow-sm flex items-center justify-center w-full overflow-hidden transition-all hover:shadow-md">
                <AdverticaAd className="my-0" />
              </div>
              <div className="p-2 bg-white rounded-3xl border border-gray-200 shadow-sm flex items-center justify-center w-full overflow-hidden transition-all hover:shadow-md">
                <AdverticaAd className="my-0" />
              </div>
              <div className="p-2 bg-white rounded-3xl border border-gray-200 shadow-sm flex items-center justify-center w-full overflow-hidden transition-all hover:shadow-md">
                <AdverticaAd className="my-0" />
              </div>
              <div className="p-2 bg-white rounded-3xl border border-gray-200 shadow-sm flex items-center justify-center w-full overflow-hidden transition-all hover:shadow-md">
                <AdverticaAd className="my-0" />
              </div>
            </div>
          </div>

          {/* Compact Educational Notice Box */}
          <div className="bg-gradient-to-r from-primary-950 via-primary-900 to-primary-950 text-white rounded-2xl p-4 sm:p-6 border border-gold-400/20 shadow-md">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-gold-500/20 border border-gold-500/30 text-gold-200 text-xs font-bold">
                  <Info className="w-3.5 h-3.5" />
                  {t.edu_notice}
                </div>
                <h2 className="text-base sm:text-lg font-bold text-gold-100">
                  {t.edu_title}
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-primary-100/90 italic leading-relaxed max-w-xl">
                &ldquo;{t.edu_quote}&rdquo;
              </p>
            </div>
          </div>

        </div>

        {/* Bottom Footer Action */}
        <div className="pt-4 border-t border-gray-200/60 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-xs text-gray-500 font-medium">
            {t.edu_desc}
          </p>
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-8 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-2xl text-xs sm:text-sm transition-colors"
          >
            {t.cancel_and_return}
          </button>
        </div>

      </div>

      <style jsx>{`
        @keyframes progress-stripe {
          from { background-position: 1rem 0; }
          to { background-position: 0 0; }
        }
        @keyframes donation-sheen {
          from { background-position: 0% 50%; }
          to { background-position: 300% 50%; }
        }
        @keyframes donation-float {
          0%, 100% { transform: translateY(0) rotate(0deg); }
          50% { transform: translateY(-10px) rotate(6deg); }
        }
      `}</style>

      <DonationModal
        isOpen={donationOpen}
        onClose={() => setDonationOpen(false)}
        lang={lang}
      />
    </div>,
    document.body
  );
}
