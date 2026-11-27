'use client';

import { Mail, Info, MessageCircle, Shield, FileText, Copyright } from 'lucide-react';
import Logo from './Logo';
import { translations } from '@/lib/translations';
import Link from 'next/link';

interface FooterProps {
  lang?: 'ar' | 'en';
}

export default function Footer({ lang = 'ar' }: FooterProps) {
  const t = translations[lang];
  // User requested 2026 specifically
  const year = "2026";

  return (
    <footer className="mt-auto border-t border-gold-500/25 bg-primary-900 py-14 text-primary-50" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <div className="max-w-6xl mx-auto px-4 text-center flex flex-col items-center">
        <div className="mb-6 w-[190px] md:w-[230px]">
          <Logo lang={lang} />
        </div>

        <div className="mb-8">
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('show-pwa-install-prompt'))}
            className="rounded-full border border-gold-500/30 px-4 py-1.5 text-xs font-bold text-gold-200/80 transition-colors hover:border-gold-500/60 hover:text-gold-100"
          >
            {t.pwa_install_title}
          </button>
        </div>

        <p className="mx-auto mb-8 max-w-md text-sm leading-relaxed text-primary-100/70">
          {t.footer_text}
        </p>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 w-full max-w-4xl mb-12">
          <Link
            href={lang === 'ar' ? '/about-us' : '/en/about-us'}
            className="group flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-4 transition-all hover:-translate-y-0.5 hover:border-gold-500/40 hover:bg-white/[0.08]"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-800/80 ring-1 ring-gold-500/20 transition-transform group-hover:scale-110">
              <Info className="h-5 w-5 text-gold-300" />
            </div>
            <span className="text-xs font-bold text-primary-50">{t.about_us}</span>
          </Link>

          <Link
            href={lang === 'ar' ? '/contact-us' : '/en/contact-us'}
            className="group flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-4 transition-all hover:-translate-y-0.5 hover:border-gold-500/40 hover:bg-white/[0.08]"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-800/80 ring-1 ring-gold-500/20 transition-transform group-hover:scale-110">
              <MessageCircle className="h-5 w-5 text-gold-300" />
            </div>
            <span className="text-xs font-bold text-primary-50">{t.contact_us}</span>
          </Link>

          <Link
            href={lang === 'ar' ? '/privacy-policy' : '/en/privacy-policy'}
            className="group flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-4 transition-all hover:-translate-y-0.5 hover:border-gold-500/40 hover:bg-white/[0.08]"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-800/80 ring-1 ring-gold-500/20 transition-transform group-hover:scale-110">
              <Shield className="h-5 w-5 text-gold-300" />
            </div>
            <span className="text-xs font-bold text-primary-50">{t.privacy_policy}</span>
          </Link>

          <Link
            href={lang === 'ar' ? '/terms-of-use' : '/en/terms-of-use'}
            className="group flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-4 transition-all hover:-translate-y-0.5 hover:border-gold-500/40 hover:bg-white/[0.08]"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-800/80 ring-1 ring-gold-500/20 transition-transform group-hover:scale-110">
              <FileText className="h-5 w-5 text-gold-300" />
            </div>
            <span className="text-xs font-bold text-primary-50">{t.terms_of_use}</span>
          </Link>

          <Link
            href={lang === 'ar' ? '/copyright-policy' : '/en/copyright-policy'}
            className="group col-span-2 flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-4 transition-all hover:-translate-y-0.5 hover:border-gold-500/40 hover:bg-white/[0.08] md:col-span-1"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-800/80 ring-1 ring-gold-500/20 transition-transform group-hover:scale-110">
              <Copyright className="h-5 w-5 text-gold-300" />
            </div>
            <span className="text-xs font-bold text-primary-50">{t.copyright_policy}</span>
          </Link>
        </div>

        <a
          href="mailto:info@hudalibrary.com"
          className="group mb-10 flex max-w-full items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-2.5 transition-all hover:border-gold-500/40 hover:bg-white/[0.08] md:gap-3 md:px-6 md:py-3"
        >
          <div className="w-8 h-8 md:w-10 md:h-10 bg-primary-900 rounded-xl flex items-center justify-center group-hover:scale-110 transition-transform shadow-lg shadow-primary-900/20 shrink-0">
            <Mail className="w-4 h-4 md:w-5 md:h-5 text-gold-200" />
          </div>
          <span className="truncate text-xs font-bold text-primary-50 transition-colors group-hover:text-gold-200 sm:text-sm md:text-base">info@hudalibrary.com</span>
        </a>

        <div className="flex w-full flex-col items-center justify-center gap-2 border-t border-white/10 pt-8 text-xs text-primary-100/50 md:flex-row">
          <span>© {year} Huda Library.</span>
          <span>{lang === 'ar' ? 'جميع الحقوق محفوظة.' : 'All Rights Reserved.'}</span>
        </div>

        {/* Zoona Group Card */}
        <div className="mt-6 flex w-full max-w-xs flex-col items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <span className="text-[11px] font-medium text-primary-100/50">
            {lang === 'ar' ? 'تصميم وإدارة' : 'Designed & Managed by'}
          </span>
          <div className="flex flex-col items-center gap-0.5 text-xs font-bold text-primary-50">
            <span>{lang === 'ar' ? 'شركة زونا للحلول الرقمية' : 'Zoona Digital Solutions'}</span>
            <span className="text-[10px] font-semibold tracking-wider text-gold-300/80">Zoona Group</span>
          </div>
          <a
            href="mailto:info@zoonasd.com"
            className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl border border-gold-500/30 bg-primary-800 px-4 py-2 text-xs font-bold text-gold-100 transition-all hover:border-gold-500/60 hover:bg-primary-700 active:scale-95"
          >
            <Mail className="w-3.5 h-3.5 text-gold-200 shrink-0" />
            <span>{lang === 'ar' ? 'راسل شركة زونا' : 'Contact Zoona Group'}</span>
          </a>
        </div>
      </div>
    </footer>
  );
}
