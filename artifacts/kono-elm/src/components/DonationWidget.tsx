'use client';

import React, { useCallback, useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { Heart } from 'lucide-react';
import { translations, type Language } from '@/lib/translations';
import DonationModal, { DonationSettings } from './DonationModal';
import DonationPrompt from './DonationPrompt';
import type { DonationSummary } from '@/lib/donation-goal';

interface DonationWidgetProps {
  lang?: Language;
}

export default function DonationWidget({ lang: layoutLang = 'ar' }: DonationWidgetProps) {
  const pathname = usePathname();
  // /reader?lang=en lives under the Arabic layout, so the path alone is not
  // enough to pick the language: the reader passes it in the query string.
  const [queryLang, setQueryLang] = useState<string | null | undefined>(undefined);
  const [isOpen, setIsOpen] = useState(false);
  const [settings, setSettings] = useState<DonationSettings | null>(null);
  const [summary, setSummary] = useState<DonationSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setQueryLang(new URLSearchParams(window.location.search).get('lang'));
  }, [pathname]);

  const isEnglishPath = Boolean(pathname?.startsWith('/en'));
  const lang: Language = queryLang === 'en' || isEnglishPath ? 'en' : 'ar';
  const t = translations[lang];

  const loadSummary = useCallback(() => {
    fetch('/api/donations/summary')
      .then((res) => res.json())
      .then((data: DonationSummary) => setSummary(data))
      .catch((err) => console.error('Failed to load donation summary:', err));
  }, []);

  useEffect(() => {
    fetch('/api/donations/settings')
      .then((res) => res.json())
      .then((data: DonationSettings) => {
        setSettings(data);
      })
      .catch((err) => {
        console.error('Failed to load donation settings for widget:', err);
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  // undefined means the query string has not been read yet: render nothing for
  // that frame rather than showing the layout's language and flipping after.
  if (queryLang === undefined) return null;

  // Both layouts mount a widget (the English one nests inside the root layout),
  // so only the instance whose language matches the page may render. A page that
  // states its own language in the query string (the reader) overrides that.
  if (!queryLang && layoutLang !== lang) return null;

  if (!isLoading && settings && (!settings.enabled || !settings.show_button)) {
    return null;
  }

  const buttonText = lang === 'ar' ? t.donate_button_text : t.donate_button_text;

  return (
    <>
      {/* Floating Action Button */}
      <div
        className={`fixed z-40 bottom-5 ${
          lang === 'ar' ? 'left-5' : 'right-5'
        } pb-[env(safe-area-inset-bottom)] transition-all duration-300 transform hover:scale-105 active:scale-95`}
      >
        <button
          onClick={() => {
            loadSummary();
            setIsOpen(true);
          }}
          className="group relative flex items-center gap-2.5 bg-gradient-to-r from-primary-950 via-primary-900 to-primary-950 text-white px-4 py-2.5 rounded-full shadow-2xl border border-gold-400/40 hover:border-gold-400 hover:shadow-gold-500/20 transition-all"
          aria-label={buttonText}
        >
          <span className="relative flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-gold-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-3 w-3 bg-gold-500"></span>
          </span>

          <Heart className="w-4 h-4 text-gold-400 fill-gold-400 group-hover:animate-bounce transition-transform" />

          <span className="text-xs sm:text-sm font-bold tracking-wide text-gold-100 group-hover:text-white transition-colors">
            {buttonText}
          </span>
        </button>
      </div>

      <DonationPrompt
        lang={lang}
        summary={summary}
        enabled={!isLoading && Boolean(settings?.enabled && settings?.show_button)}
        onRequestSummary={loadSummary}
        onOpenModal={() => {
          loadSummary();
          setIsOpen(true);
        }}
      />

      {/* Donation Modal */}
      <DonationModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        lang={lang}
        initialSettings={settings}
        summary={summary}
        onSummaryRefresh={loadSummary}
      />
    </>
  );
}
