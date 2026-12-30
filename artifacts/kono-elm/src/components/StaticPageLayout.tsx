'use client';

import React from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { translations } from '@/lib/translations';
import SiteHeader from '@/components/SiteHeader';
import Footer from '@/components/Footer';
import AdSlot from '@/components/ads/AdSlot';

interface StaticPageLayoutProps {
  children: React.ReactNode;
  title: string;
  lang: 'ar' | 'en';
}

export default function StaticPageLayout({ children, title, lang }: StaticPageLayoutProps) {
  const t = translations[lang];
  const isRtl = lang === 'ar';
  const Chevron = isRtl ? ChevronRight : ChevronLeft;

  return (
    <div className="flex min-h-screen flex-col bg-[#fcfcf8] font-tajawal" dir={isRtl ? 'rtl' : 'ltr'}>
      <SiteHeader lang={lang} />

      <header className="relative overflow-hidden bg-primary-900 px-4 pb-9 pt-6 text-white">
        <div className="pointer-events-none absolute inset-0 opacity-10">
          <div className="absolute -left-32 -top-32 h-72 w-72 rounded-full border-4 border-white/20" />
          <div className="absolute -bottom-40 -right-24 h-96 w-96 rounded-full border-4 border-white/20" />
        </div>

        <div className="relative z-10 mx-auto max-w-4xl">
          <nav className="mb-4 flex items-center gap-2 text-xs text-primary-100/70 md:text-sm" aria-label="Breadcrumb">
            <Link href={lang === 'ar' ? '/' : '/en'} className="transition-colors hover:text-gold-200">
              {t.home}
            </Link>
            <Chevron className="h-3.5 w-3.5" />
            <span className="truncate font-medium text-gold-200" aria-current="page">
              {title}
            </span>
          </nav>

          <h1 className="font-amiri text-3xl font-bold leading-tight md:text-4xl">{title}</h1>
          <div className="mt-3 h-px w-16 bg-gold-500/60" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-grow space-y-6 px-4 py-8">
        <AdSlot slot="static-top" priority={40} variant="wide" maxPerRow={1} className="my-0" />

        <article className="rounded-3xl border border-primary-900/10 bg-white p-6 shadow-[0_4px_24px_rgba(15,46,34,0.06)] md:p-10">
          <div className="space-y-5 text-[15px] leading-8 text-gray-700 md:text-base [&_h2]:mt-2 [&_h2]:font-amiri [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-primary-900 md:[&_h2]:text-2xl [&_strong]:font-bold [&_strong]:text-gray-900 [&_p_a]:font-medium [&_p_a]:text-primary-700 [&_p_a]:underline [&_p_a]:decoration-gold-400 [&_p_a]:underline-offset-4 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pr-6 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pr-6">
            {children}
          </div>
        </article>

        <AdSlot slot="static-bottom" priority={20} variant="wide" maxPerRow={1} className="my-0" />
      </main>

      <Footer lang={lang} />
    </div>
  );
}
