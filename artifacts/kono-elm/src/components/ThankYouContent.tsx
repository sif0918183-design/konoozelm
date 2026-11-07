'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Heart,
  CheckCircle2,
  BookOpen,
  Send,
  Loader2,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  Server,
  Globe
} from 'lucide-react';
import { translations, type Language } from '@/lib/translations';

interface ThankYouContentProps {
  lang: Language;
}

export default function ThankYouContent({ lang }: ThankYouContentProps) {
  const t = translations[lang];
  const isRtl = lang === 'ar';

  // Form states
  const [donorName, setDonorName] = useState('');
  const [donorEmail, setDonorEmail] = useState('');
  const [donorMessage, setDonorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!donorName.trim() && !donorEmail.trim() && !donorMessage.trim()) {
      setErrorMessage(
        isRtl
          ? 'يرجى كتابة كلمة أو إدخال أي معلومة قبل الإرسال'
          : 'Please enter a message or details before submitting'
      );
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');

    try {
      const res = await fetch('/api/donations/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          donor_name: donorName,
          donor_email: donorEmail,
          donor_message: donorMessage,
          payment_method: 'unknown',
          lang
        })
      });

      if (res.ok) {
        setIsSubmitted(true);
      } else {
        const data = await res.json();
        setErrorMessage(
          data.error ||
            (isRtl
              ? 'حدث خطأ أثناء حفظ رسالتكم، نرجو المحاولة مجدداً.'
              : 'Failed to submit message, please try again.')
        );
      }
    } catch (err) {
      setErrorMessage(
        isRtl ? 'تعذر الاتصال بالخادم، يرجى المحاولة لاحقاً.' : 'Connection error, please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;

  return (
    <div className="space-y-8 sm:space-y-12 max-w-4xl mx-auto" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Hero Gratitude Section */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary-950 via-primary-900 to-primary-950 text-white p-8 sm:p-12 shadow-2xl border border-gold-400/30 text-center space-y-6">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-gold-500/20 border border-gold-400/40 text-gold-300 text-xs font-bold shadow-inner">
          <Sparkles className="w-4 h-4 text-gold-400 animate-spin" />
          <span>{t.thank_you_badge}</span>
        </div>

        <div className="w-20 h-20 rounded-3xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400 mx-auto shadow-inner">
          <Heart className="w-10 h-10 fill-emerald-400 text-emerald-400 animate-pulse" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl sm:text-4xl font-bold font-amiri text-gold-200">
            {t.thank_you_title}
          </h1>
          <p className="text-sm sm:text-base text-primary-100/90 max-w-2xl mx-auto leading-relaxed">
            {t.thank_you_subtitle}
          </p>
        </div>

        <div className="max-w-2xl mx-auto p-5 sm:p-6 bg-white/5 rounded-2xl border border-white/10 text-xs sm:text-sm text-primary-100/80 leading-relaxed text-justify sm:text-center">
          <p>{t.thank_you_gratitude_body}</p>
        </div>

        {/* Quick Nav Actions */}
        <div className="pt-4 flex flex-wrap items-center justify-center gap-3">
          <Link
            href={isRtl ? '/' : '/en'}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-gold-500 hover:bg-gold-400 text-primary-950 font-bold text-xs sm:text-sm shadow-lg transition-all transform hover:scale-105 active:scale-95"
          >
            <span>{t.thank_you_return_home}</span>
            <ArrowIcon className="w-4 h-4" />
          </Link>
          <Link
            href={isRtl ? '/#categories' : '/en#categories'}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs sm:text-sm border border-white/20 transition-all"
          >
            <BookOpen className="w-4 h-4 text-gold-400" />
            <span>{t.thank_you_browse_library}</span>
          </Link>
        </div>
      </div>

      {/* Impact Highlights Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-6 bg-white rounded-3xl border border-gray-200 shadow-sm flex flex-col items-center text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-primary-50 text-primary-900 border border-primary-200 flex items-center justify-center">
            <BookOpen className="w-6 h-6 text-gold-600" />
          </div>
          <p className="text-xs sm:text-sm font-bold text-primary-950">
            {t.thank_you_impact_1}
          </p>
        </div>

        <div className="p-6 bg-white rounded-3xl border border-gray-200 shadow-sm flex flex-col items-center text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-primary-50 text-primary-900 border border-primary-200 flex items-center justify-center">
            <Server className="w-6 h-6 text-gold-600" />
          </div>
          <p className="text-xs sm:text-sm font-bold text-primary-950">
            {t.thank_you_impact_2}
          </p>
        </div>

        <div className="p-6 bg-white rounded-3xl border border-gray-200 shadow-sm flex flex-col items-center text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-primary-50 text-primary-900 border border-primary-200 flex items-center justify-center">
            <Globe className="w-6 h-6 text-gold-600" />
          </div>
          <p className="text-xs sm:text-sm font-bold text-primary-950">
            {t.thank_you_impact_3}
          </p>
        </div>
      </div>

      {/* Optional Donor Information & Encouragement Form */}
      <div className="bg-white rounded-3xl border border-gray-200 p-6 sm:p-10 shadow-sm space-y-6">
        <div className="border-b border-gray-100 pb-5">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-gold-50 border border-gold-200 text-gold-700">
              <Send className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-primary-950">
                {t.thank_you_form_title}
              </h2>
              <p className="text-xs text-gray-500 mt-1">
                {t.thank_you_form_subtitle}
              </p>
            </div>
          </div>
        </div>

        {isSubmitted ? (
          <div className="p-8 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-3 animate-fadeIn">
            <div className="w-14 h-14 rounded-full bg-emerald-500 text-white flex items-center justify-center mx-auto shadow-md">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-base font-bold text-emerald-950">
              {t.thank_you_submitted_success}
            </h3>
            <p className="text-xs text-emerald-800/80">
              {isRtl
                ? 'رسالتكم مصدر إلهام وتشجيع لفريق العمل، شكراً لفيض كرمكم.'
                : 'Your message is an inspiration to our team. Thank you for your generosity.'}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMessage && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl">
                {errorMessage}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  {t.thank_you_name_label}
                </label>
                <input
                  type="text"
                  value={donorName}
                  onChange={(e) => setDonorName(e.target.value)}
                  placeholder={t.thank_you_name_placeholder}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-xs focus:ring-2 focus:ring-primary-500 outline-none bg-white transition-all"
                  maxLength={100}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  {t.thank_you_email_label}
                </label>
                <input
                  type="email"
                  value={donorEmail}
                  onChange={(e) => setDonorEmail(e.target.value)}
                  placeholder={t.thank_you_email_placeholder}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-xs focus:ring-2 focus:ring-primary-500 outline-none bg-white transition-all dir-ltr text-left"
                  maxLength={120}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                {t.thank_you_message_label}
              </label>
              <textarea
                rows={3}
                value={donorMessage}
                onChange={(e) => setDonorMessage(e.target.value)}
                placeholder={t.thank_you_message_placeholder}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-xs focus:ring-2 focus:ring-primary-500 outline-none bg-white transition-all leading-relaxed"
                maxLength={1000}
              />
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
              <span className="text-[11px] text-gray-400 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                {isRtl
                  ? 'هذه الحقول اختيارية ولن يتم استخدام بياناتك لأي أغراض دعائية.'
                  : 'These fields are optional and will not be used for advertising.'}
              </span>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full sm:w-auto px-8 py-3 bg-primary-900 hover:bg-primary-800 text-white rounded-xl font-bold text-xs shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4 text-gold-400" />
                )}
                <span>{t.thank_you_submit_btn}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
