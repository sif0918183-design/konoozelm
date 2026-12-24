'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Heart, X } from 'lucide-react';
import DonationGoal from './DonationGoal';
import type { DonationSummary } from '@/lib/donation-goal';

const DWELL_MS = 40000;
const STORAGE_SESSION = 'huda_donate_prompt_session';

const SKIP_PATHS = ['/donate', '/en/donate', '/admin', '/donate/thank-you', '/en/donate/thank-you'];

/** Survives client-side navigation; reset by a reload, which sessionStorage covers. */
let shownThisLoad = false;

function alreadyAsked(): boolean {
  if (shownThisLoad) return true;
  try {
    return sessionStorage.getItem(STORAGE_SESSION) === '1';
  } catch {
    return false;
  }
}

function rememberAsked() {
  shownThisLoad = true;
  try {
    sessionStorage.setItem(STORAGE_SESSION, '1');
  } catch {
    // storage can be blocked; shownThisLoad still stops repeats in this load
  }
}

interface DonationPromptProps {
  lang: 'ar' | 'en';
  summary: DonationSummary | null;
  onOpenModal: () => void;
  onRequestSummary: () => void;
  enabled: boolean;
}

/**
 * Asks once per visit: after a while on the site, or as soon as the visitor
 * downloads a book or opens the reader. Closing or donating keeps it quiet for
 * the rest of that visit, and the next visit asks again.
 */
export default function DonationPrompt({
  lang,
  summary,
  onOpenModal,
  onRequestSummary,
  enabled
}: DonationPromptProps) {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [reason, setReason] = useState<'time' | 'download' | 'reader'>('time');
  const asked = useRef(false);
  const pathnameRef = useRef(pathname);
  const deadline = useRef<number | null>(null);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const show = useCallback(
    (why: 'time' | 'download' | 'reader') => {
      if (!enabled || asked.current) return;
      if (SKIP_PATHS.some((path) => pathnameRef.current?.startsWith(path))) return;
      asked.current = true;
      rememberAsked();
      setReason(why);
      setVisible(true);
      onRequestSummary();
    },
    [enabled, onRequestSummary]
  );

  useEffect(() => {
    if (!enabled || asked.current || alreadyAsked()) return;

    // The countdown belongs to the visit, not to the page: walking through the
    // site must not push the card back another forty seconds.
    if (deadline.current === null) deadline.current = Date.now() + DWELL_MS;
    const fire = () => {
      if (Date.now() < (deadline.current ?? 0)) return;
      show('time');
    };

    const timer = window.setTimeout(fire, Math.max(0, (deadline.current ?? 0) - Date.now()));
    const onTrigger = (event: Event) => {
      const detail = (event as CustomEvent<{ reason?: string }>).detail;
      show(detail?.reason === 'reader' ? 'reader' : 'download');
    };

    window.addEventListener('huda:donation-trigger', onTrigger as EventListener);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('huda:donation-trigger', onTrigger as EventListener);
    };
  }, [enabled, pathname, show]);

  if (!visible) return null;

  const copy =
    lang === 'ar'
      ? {
          eyebrow: 'لحظة من فضلك',
          title: 'المكتبة تعمل بفضلك',
          body:
            reason === 'download'
              ? 'حمّلت كتابًا مجانًا. تبرع صغير يبقي آلاف الكتب متاحة للجميع.'
              : reason === 'reader'
                ? 'تقرأ الآن مجانًا. تبرع صغير يبقي القارئ مفتوحًا لكل طالب علم.'
                : 'تقضي وقتًا في المكتبة مجانًا. تبرع صغير يغطي تشغيلها هذا الشهر.',
          cta: 'ساهم الآن',
          later: 'ليس الآن'
        }
      : {
          eyebrow: 'One moment',
          title: 'The library runs on support like yours',
          body:
            reason === 'download'
              ? 'You just downloaded a book for free. A small gift keeps thousands available.'
              : reason === 'reader'
                ? 'You are reading for free. A small gift keeps the reader open for every student.'
                : 'You are using the library for free. A small gift covers this month.',
          cta: 'Donate now',
          later: 'Not now'
        };

  return (
    <div className="fixed z-50 bottom-24 sm:bottom-24 inset-x-3 sm:inset-x-auto sm:right-5 sm:left-auto sm:w-[380px] animate-in fade-in slide-in-from-bottom-4 duration-300">
      <div className="bg-primary-950 text-white rounded-3xl shadow-2xl border border-gold-400/30 overflow-hidden">
        <div className="flex items-start justify-between gap-2 px-4 pt-3">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-xl bg-gold-500/20 border border-gold-400/40 flex items-center justify-center">
              <Heart className="w-3.5 h-3.5 text-gold-400 fill-gold-400" />
            </span>
            <p className="text-[10px] font-bold uppercase tracking-wide text-gold-300">
              {copy.eyebrow}
            </p>
          </div>
          <button
            onClick={() => setVisible(false)}
            className="p-1.5 rounded-full text-primary-200 hover:text-white hover:bg-white/10 transition-colors"
            aria-label={copy.later}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 pb-4 space-y-3">
          <div>
            <h3 className="text-sm font-extrabold text-white">{copy.title}</h3>
            <p className="text-[11px] leading-relaxed text-primary-100/85 mt-1">{copy.body}</p>
          </div>

          <DonationGoal summary={summary} lang={lang} compact tone="dark" />

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setVisible(false);
                onOpenModal();
              }}
              className="flex-1 py-2.5 rounded-xl bg-gold-500 hover:bg-gold-400 text-primary-950 text-xs font-extrabold shadow-md transition-colors"
            >
              {copy.cta}
            </button>
            <button
              onClick={() => setVisible(false)}
              className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-primary-100 text-xs font-bold transition-colors"
            >
              {copy.later}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
