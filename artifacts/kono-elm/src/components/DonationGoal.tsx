'use client';

import React from 'react';
import { CalendarClock, Heart, Target, Users } from 'lucide-react';
import {
  EMPTY_SUMMARY,
  formatAmount,
  progressPercent,
  type DonationSummary
} from '@/lib/donation-goal';

interface DonationGoalProps {
  summary?: DonationSummary | null;
  lang?: 'ar' | 'en';
  compact?: boolean;
  tone?: 'light' | 'dark';
}

export default function DonationGoal({
  summary = null,
  lang = 'ar',
  compact = false,
  tone = 'dark'
}: DonationGoalProps) {
  const data = summary || EMPTY_SUMMARY;
  const percent = progressPercent(data);
  const done = data.collected >= data.goal;
  const dark = tone === 'dark';

  const label = {
    title: lang === 'ar' ? 'هدف هذا الشهر' : "This month's goal",
    raised: lang === 'ar' ? 'تم جمع' : 'Raised',
    of: lang === 'ar' ? 'من' : 'of',
    remaining: lang === 'ar' ? 'المتبقي' : 'Remaining',
    days: lang === 'ar' ? 'يوم متبقٍ' : 'days left',
    donors: lang === 'ar' ? 'متبرع' : 'donors',
    done: lang === 'ar' ? 'اكتمل الهدف، جزاكم الله خيرًا' : 'Goal reached, thank you',
    fallbackNote:
      lang === 'ar'
        ? 'دعمك يغطي تكاليف الاستضافة والتخزين وتطوير المكتبة.'
        : 'Your support covers hosting, storage and development.'
  };

  const note = (lang === 'ar' ? data.note_ar : data.note_en) || label.fallbackNote;

  return (
    <div
      className={`rounded-2xl border p-4 sm:p-5 ${
        dark
          ? 'bg-white/10 border-white/15 text-white backdrop-blur-sm'
          : 'bg-white border-gray-200 text-primary-950 shadow-sm'
      }`}
    >
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <span
            className={`w-8 h-8 rounded-xl flex items-center justify-center ${
              dark ? 'bg-gold-500/20 text-gold-300' : 'bg-gold-50 text-gold-600'
            }`}
          >
            <Target className="w-4 h-4" />
          </span>
          <div>
            <p className={`text-xs font-bold ${dark ? 'text-gold-200' : 'text-primary-900'}`}>
              {label.title}
            </p>
            {data.monthLabel && (
              <p className={`text-[10px] ${dark ? 'text-primary-200/80' : 'text-gray-500'}`}>
                {data.monthLabel}
              </p>
            )}
          </div>
        </div>
        <div className="text-end">
          <p className={`text-lg font-extrabold leading-none ${dark ? 'text-white' : 'text-primary-950'}`}>
            {formatAmount(data.collected)}
            <span className={`text-xs font-bold ${dark ? 'text-primary-200/80' : 'text-gray-500'}`}>
              {' / '}
              {formatAmount(data.goal)} {data.currency}
            </span>
          </p>
        </div>
      </div>

      <div
        className={`h-2.5 w-full rounded-full overflow-hidden ${dark ? 'bg-white/15' : 'bg-gray-100'}`}
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-full transition-all duration-700 ${
            done
              ? 'bg-gradient-to-r from-emerald-400 to-emerald-500'
              : 'bg-gradient-to-r from-gold-400 to-gold-500'
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className={`flex items-center justify-between gap-2 mt-2 text-[10px] font-semibold ${dark ? 'text-primary-100/80' : 'text-gray-500'}`}>
        <span className="inline-flex items-center gap-1">
          <Heart className="w-3 h-3" />
          {done
            ? label.done
            : `${label.remaining} ${formatAmount(data.remaining)} ${data.currency}`}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <Users className="w-3 h-3" />
            {data.donors} {label.donors}
          </span>
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="w-3 h-3" />
            {data.daysLeft} {label.days}
          </span>
        </span>
      </div>

      {!compact && (
        <p className={`mt-3 text-[11px] leading-relaxed ${dark ? 'text-primary-100/80' : 'text-gray-600'}`}>
          {note}
        </p>
      )}
    </div>
  );
}
