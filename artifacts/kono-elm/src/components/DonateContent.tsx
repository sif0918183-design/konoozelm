'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Heart,
  Copy,
  Check,
  ExternalLink,
  ShieldAlert,
  Share2,
  Send,
  Loader2,
  Server,
  BookOpen,
  Zap,
  Globe,
  Award,
  CreditCard,
  Coins,
  ShieldCheck,
  ArrowUpRight
} from 'lucide-react';
import { translations, type Language } from '@/lib/translations';
import QRCodeDisplay from './QRCodeDisplay';
import DonationGoal from './DonationGoal';
import type { DonationSummary } from '@/lib/donation-goal';
import { DonationSettings } from './DonationModal';

interface DonateContentProps {
  lang: Language;
  initialSettings?: DonationSettings | null;
}

const NARDOPAY_CHECKOUT_URL = 'https://hudalibrary.nardopay.com/p/hudalibrary';

export default function DonateContent({ lang, initialSettings = null }: DonateContentProps) {
  const t = translations[lang];
  const [settings, setSettings] = useState<DonationSettings | null>(initialSettings);
  const [summary, setSummary] = useState<DonationSummary | null>(null);
  const [isLoading, setIsLoading] = useState(!initialSettings);
  // Default donation method: Bank Card (Visa/Mastercard)
  const [selectedMethod, setSelectedMethod] = useState<'card' | 'crypto'>('card');

  // Crypto USDT amount states
  const [selectedAmount, setSelectedAmount] = useState<number | 'custom'>(25);
  const [customAmount, setCustomAmount] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Confirmation Form State for USDT
  const [txHash, setTxHash] = useState('');
  const [donorName, setDonorName] = useState('');
  const [donorEmail, setDonorEmail] = useState('');
  const [donorMessage, setDonorMessage] = useState('');
  const [isSubmittingConfirm, setIsSubmittingConfirm] = useState(false);
  const [confirmSuccess, setConfirmSuccess] = useState(false);
  const [confirmError, setConfirmError] = useState('');

  useEffect(() => {
    if (!settings) {
      setIsLoading(true);
      fetch('/api/donations/settings')
        .then((res) => res.json())
        .then((data) => setSettings(data))
        .catch((err) => console.error('Error loading donation settings:', err))
        .finally(() => setIsLoading(false));
    }
  }, [settings]);

  useEffect(() => {
    fetch('/api/donations/summary')
      .then((res) => res.json())
      .then((data: DonationSummary) => setSummary(data))
      .catch((err) => console.error('Error loading donation summary:', err));
  }, []);

  const currency = settings?.currency || 'USDT';
  const network = settings?.network || 'TRON (TRC-20)';
  const walletAddress = settings?.wallet_address || 'TSC67u84nbzYSiKoDLBnVB3csFXLBFYUy6';
  const presetAmounts = settings?.preset_amounts || [5, 10, 25, 50, 100];
  const explorerUrlTemplate = settings?.explorer_url_template || 'https://tronscan.org/#/address/{address}';
  const explorerUrl = explorerUrlTemplate.replace('{address}', walletAddress);

  const displayAmount =
    selectedAmount === 'custom'
      ? customAmount
        ? `${customAmount} ${currency}`
        : `${currency}`
      : `${selectedAmount} ${currency}`;

  const handleCopyAddress = useCallback(() => {
    if (!walletAddress) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(walletAddress).then(() => {
        setCopied(true);
        setShowToast(true);
        setTimeout(() => setCopied(false), 2000);
        setTimeout(() => setShowToast(false), 3000);
      });
    }
  }, [walletAddress]);

  const handleShare = (platform: string) => {
    const pageUrl = typeof window !== 'undefined' ? window.location.href : 'https://hudalibrary.com/donate';
    const shareText = encodeURIComponent(t.donate_share_text);
    const shareUrlEncoded = encodeURIComponent(pageUrl);

    let url = '';
    switch (platform) {
      case 'facebook':
        url = `https://www.facebook.com/sharer/sharer.php?u=${shareUrlEncoded}`;
        break;
      case 'whatsapp':
        url = `https://api.whatsapp.com/send?text=${shareText}%20${shareUrlEncoded}`;
        break;
      case 'telegram':
        url = `https://t.me/share/url?url=${shareUrlEncoded}&text=${shareText}`;
        break;
      case 'email':
        url = `mailto:?subject=${encodeURIComponent(t.donate_share_title)}&body=${shareText}%20${shareUrlEncoded}`;
        break;
      case 'copy':
        if (navigator.clipboard) {
          navigator.clipboard.writeText(pageUrl);
          setCopiedLink(true);
          setTimeout(() => setCopiedLink(false), 2000);
        }
        return;
    }
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleSubmitConfirmation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txHash.trim()) {
      setConfirmError(
        lang === 'ar' ? 'يرجى إدخال رقم العملية (Transaction Hash)' : 'Please enter Transaction Hash'
      );
      return;
    }

    setIsSubmittingConfirm(true);
    setConfirmError('');

    const finalAmount = selectedAmount === 'custom' ? parseFloat(customAmount) || 0 : selectedAmount;

    try {
      const res = await fetch('/api/donations/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transaction_hash: txHash,
          amount: finalAmount,
          currency,
          network,
          donor_name: donorName,
          donor_email: donorEmail,
          donor_message: donorMessage
        })
      });

      if (res.ok) {
        setConfirmSuccess(true);
      } else {
        const err = await res.json();
        setConfirmError(err.error || (lang === 'ar' ? 'حدث خطأ في إرسال البيانات' : 'Failed to submit info'));
      }
    } catch (err) {
      setConfirmError(lang === 'ar' ? 'خطأ في الاتصال بالشبكة' : 'Network connection error');
    } finally {
      setIsSubmittingConfirm(false);
    }
  };

  return (
    <div className="space-y-10" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {/* Toast Notification */}
      {showToast && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[300] bg-primary-900 text-gold-300 px-6 py-3 rounded-2xl shadow-2xl border border-gold-400/30 flex items-center gap-2 font-bold text-sm animate-bounce">
          <Check className="w-5 h-5 text-gold-400" />
          <span>{t.donate_address_copied}</span>
        </div>
      )}

      {/* Hero Card */}
      <div className="p-6 sm:p-10 rounded-3xl bg-gradient-to-br from-primary-950 via-primary-900 to-primary-950 text-white shadow-xl relative overflow-hidden">
        <div className="flex items-center gap-4 mb-4">
          <div className="w-14 h-14 rounded-2xl bg-gold-500/20 border border-gold-400/40 flex items-center justify-center text-gold-400 shadow-inner flex-shrink-0">
            <Heart className="w-7 h-7 fill-gold-400 text-gold-400 animate-pulse" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold font-amiri text-gold-300">
              {t.donate_title}
            </h1>
            <p className="text-xs sm:text-sm text-gold-200/90 font-medium mt-1">
              {t.donate_any_amount}
            </p>
          </div>
        </div>

        <p className="text-sm sm:text-base text-primary-100/90 leading-relaxed max-w-3xl">
          {t.donate_subtitle}
        </p>

        <div className="mt-6 max-w-xl">
          <DonationGoal summary={summary} lang={lang} tone="dark" />
        </div>

        {/* Share Buttons */}
        <div className="mt-8 pt-6 border-t border-white/10 flex flex-wrap items-center gap-3">
          <span className="text-xs font-bold text-gold-300 flex items-center gap-1.5 me-2">
            <Share2 className="w-4 h-4" />
            {lang === 'ar' ? 'شارك الصفحة:' : 'Share Page:'}
          </span>
          <button
            onClick={() => handleShare('facebook')}
            className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition-all"
          >
            Facebook
          </button>
          <button
            onClick={() => handleShare('whatsapp')}
            className="px-3.5 py-1.5 rounded-xl bg-emerald-600/80 hover:bg-emerald-600 text-xs font-bold transition-all text-white"
          >
            WhatsApp
          </button>
          <button
            onClick={() => handleShare('telegram')}
            className="px-3.5 py-1.5 rounded-xl bg-sky-600/80 hover:bg-sky-600 text-xs font-bold transition-all text-white"
          >
            Telegram
          </button>
          <button
            onClick={() => handleShare('email')}
            className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition-all"
          >
            Email
          </button>
          <button
            onClick={() => handleShare('copy')}
            className="px-3.5 py-1.5 rounded-xl bg-gold-500/20 hover:bg-gold-500/30 text-gold-300 text-xs font-bold transition-all flex items-center gap-1"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedLink ? (lang === 'ar' ? 'تم نسخ الرابط' : 'Link Copied') : (lang === 'ar' ? 'نسخ الرابط' : 'Copy Link')}
          </button>
        </div>
      </div>

      {/* Main Donation Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Side: Payment Method Selection & Flow */}
        <div className="lg:col-span-7 space-y-6">
          {/* Method Selection Tabs */}
          <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-sm border border-gray-200/80 space-y-6">
            <div>
              <h2 className="text-lg font-bold text-primary-950 flex items-center gap-2 mb-1">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                {t.donate_select_method}
              </h2>
              <p className="text-xs text-gray-500">
                {lang === 'ar'
                  ? 'اختر وسيلة التبرع التي تناسبك لإتمام العملية بأمان وسهولة.'
                  : 'Choose the payment method that suits you best.'}
              </p>
            </div>

            {/* Payment Method Switcher: Card (Default) vs USDT */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Option 1: Card (Default) */}
              <button
                type="button"
                onClick={() => setSelectedMethod('card')}
                className={`p-4 rounded-2xl border text-right rtl:text-right ltr:text-left transition-all flex items-start gap-3.5 ${
                  selectedMethod === 'card'
                    ? 'border-primary-900 bg-primary-900 text-white shadow-md ring-2 ring-gold-400/50'
                    : 'border-gray-200 bg-white hover:border-gold-400 text-gray-800 hover:bg-gold-50/20'
                }`}
              >
                <div
                  className={`p-2.5 rounded-xl flex-shrink-0 ${
                    selectedMethod === 'card'
                      ? 'bg-gold-400 text-primary-950'
                      : 'bg-primary-50 text-primary-900 border border-primary-200'
                  }`}
                >
                  <CreditCard className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-xs sm:text-sm flex items-center gap-1.5">
                    <span>{t.donate_method_card}</span>
                  </div>
                  <p
                    className={`text-[11px] mt-0.5 line-clamp-2 ${
                      selectedMethod === 'card' ? 'text-primary-100' : 'text-gray-500'
                    }`}
                  >
                    {t.donate_method_card_desc}
                  </p>
                </div>
              </button>

              {/* Option 2: Crypto USDT */}
              <button
                type="button"
                onClick={() => setSelectedMethod('crypto')}
                className={`p-4 rounded-2xl border text-right rtl:text-right ltr:text-left transition-all flex items-start gap-3.5 ${
                  selectedMethod === 'crypto'
                    ? 'border-primary-900 bg-primary-900 text-white shadow-md ring-2 ring-gold-400/50'
                    : 'border-gray-200 bg-white hover:border-gold-400 text-gray-800 hover:bg-gold-50/20'
                }`}
              >
                <div
                  className={`p-2.5 rounded-xl flex-shrink-0 ${
                    selectedMethod === 'crypto'
                      ? 'bg-gold-400 text-primary-950'
                      : 'bg-primary-50 text-primary-900 border border-primary-200'
                  }`}
                >
                  <Coins className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-xs sm:text-sm flex items-center gap-1.5">
                    <span>{t.donate_method_crypto}</span>
                  </div>
                  <p
                    className={`text-[11px] mt-0.5 line-clamp-2 ${
                      selectedMethod === 'crypto' ? 'text-primary-100' : 'text-gray-500'
                    }`}
                  >
                    {t.donate_method_crypto_desc}
                  </p>
                </div>
              </button>
            </div>

            {/* View 1: Card Flow (NardoPay) */}
            {selectedMethod === 'card' && (
              <div className="space-y-6 pt-2 animate-fadeIn">
                <div className="p-6 rounded-3xl bg-gradient-to-br from-gray-50 via-white to-gray-50 border border-gray-200 text-center space-y-4">
                  <div className="w-14 h-14 rounded-2xl bg-primary-900 text-gold-400 mx-auto flex items-center justify-center shadow-md">
                    <CreditCard className="w-7 h-7" />
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-base sm:text-lg font-bold text-primary-950">
                      {t.donate_card_title}
                    </h3>
                    <p className="text-xs text-primary-950 font-medium">
                      Visa / Mastercard / Apple Pay
                    </p>
                  </div>

                  <p className="text-xs sm:text-sm text-gray-600 max-w-md mx-auto leading-relaxed">
                    {t.donate_card_info}
                  </p>

                  <div className="pt-2">
                    <a
                      href={NARDOPAY_CHECKOUT_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-8 py-3.5 bg-primary-900 hover:bg-primary-800 text-white rounded-2xl font-bold text-sm shadow-xl hover:shadow-primary-900/20 transition-all transform hover:scale-[1.02] active:scale-95"
                    >
                      <span>{t.donate_card_button}</span>
                      <ArrowUpRight className="w-4 h-4 text-gold-400" />
                    </a>
                  </div>

                  <div className="pt-3 border-t border-gray-200/60 flex items-center justify-center gap-2 text-[11px] text-gray-500">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>
                      {lang === 'ar'
                        ? 'معاملة آمنة ومحمية بتشفير مصرفي كامل عبر NardoPay'
                        : 'Secure encrypted banking transaction powered by NardoPay'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* View 2: Crypto USDT Flow (Original, intact) */}
            {selectedMethod === 'crypto' && (
              <div className="space-y-6 pt-2 animate-fadeIn">
                <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                  <span className="text-xs font-bold text-primary-950">
                    {currency} Transfer
                  </span>
                  <span className="text-xs font-bold px-3 py-1 bg-primary-50 text-primary-900 rounded-full border border-primary-200">
                    {network}
                  </span>
                </div>

                {/* Preset Amount Selector */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-2">
                    {t.donate_amount_preset}
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {presetAmounts.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setSelectedAmount(amt)}
                        className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all border ${
                          selectedAmount === amt
                            ? 'bg-primary-900 text-white border-primary-900 shadow-md scale-105'
                            : 'bg-white text-gray-700 border-gray-200 hover:border-gold-400'
                        }`}
                      >
                        ${amt}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setSelectedAmount('custom')}
                      className={`py-2.5 px-2 rounded-xl text-[11px] font-bold transition-all border ${
                        selectedAmount === 'custom'
                          ? 'bg-primary-900 text-white border-primary-900 shadow-md scale-105'
                          : 'bg-white text-gray-700 border-gray-200 hover:border-gold-400'
                      }`}
                    >
                      {t.donate_custom_amount}
                    </button>
                  </div>

                  {selectedAmount === 'custom' && (
                    <div className="mt-3">
                      <input
                        type="number"
                        min="1"
                        step="any"
                        placeholder={lang === 'ar' ? 'أدخل المبلغ بالدولار ($)' : 'Enter amount in USD ($)'}
                        value={customAmount}
                        onChange={(e) => setCustomAmount(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm focus:ring-2 focus:ring-primary-500 outline-none bg-white"
                      />
                    </div>
                  )}
                </div>

                {/* Transfer Instruction */}
                <div className="p-3.5 bg-gold-50 rounded-2xl border border-gold-200 text-center">
                  <p className="text-xs sm:text-sm font-bold text-primary-950">
                    {t.donate_transfer_instruction
                      .replace('{amount}', displayAmount)
                      .replace('{currency}', '')}
                  </p>
                </div>

                {/* QR Code and Wallet Box */}
                <div className="flex flex-col sm:flex-row items-center gap-6 p-5 bg-gray-50/80 rounded-2xl border border-gray-200">
                  <QRCodeDisplay
                    value={walletAddress}
                    size={140}
                    qrImageUrl={settings?.qr_code}
                    className="flex-shrink-0"
                  />

                  <div className="flex-1 w-full space-y-3 min-w-0">
                    <span className="text-[10px] font-bold uppercase text-gray-400 tracking-wider block">
                      {t.donate_wallet_address} ({network})
                    </span>

                    <div className="p-3 bg-white rounded-xl border border-gray-300 font-mono text-xs text-primary-950 font-bold break-all dir-ltr text-left shadow-inner">
                      {walletAddress}
                    </div>

                    <button
                      type="button"
                      onClick={handleCopyAddress}
                      className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 shadow-sm ${
                        copied
                          ? 'bg-emerald-600 text-white'
                          : 'bg-primary-900 text-white hover:bg-primary-800'
                      }`}
                    >
                      {copied ? (
                        <>
                          <Check className="w-4 h-4" />
                          <span>{t.donate_address_copied}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4 text-gold-400" />
                          <span>{t.donate_copy_address}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Blockchain Explorer Link */}
                <div className="text-center pt-2">
                  <a
                    href={explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs text-primary-800 hover:text-gold-700 font-bold transition-colors"
                  >
                    <span>{t.donate_explorer_link}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                {/* Warning Box */}
                <div className="p-4 bg-amber-50 rounded-2xl border border-amber-200 flex items-start gap-3">
                  <ShieldAlert className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                  <div className="text-xs space-y-1">
                    <p className="font-bold text-amber-900">
                      {t.donate_warning_title
                        .replace('{currency}', currency)
                        .replace('{network}', network)}
                    </p>
                    <p className="text-amber-800/90 leading-relaxed">
                      {t.donate_warning_desc}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Optional USDT Confirmation Section */}
          <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-sm border border-gray-200/80 space-y-4">
            <div className="flex items-center gap-2">
              <Send className="w-5 h-5 text-gold-600" />
              <h3 className="text-base font-bold text-primary-950">
                {t.donate_confirm_prompt}
              </h3>
            </div>
            <p className="text-xs text-gray-600">{t.donate_confirm_desc}</p>

            {confirmSuccess ? (
              <div className="p-6 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-3">
                <div className="w-10 h-10 bg-emerald-500 text-white rounded-full flex items-center justify-center mx-auto shadow-md">
                  <Check className="w-5 h-5" />
                </div>
                <p className="text-xs font-bold text-emerald-900">
                  {t.donate_confirm_success}
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmitConfirmation} className="space-y-3 pt-2">
                {confirmError && (
                  <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl">
                    {confirmError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    {t.donate_tx_hash} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 7f8a9b..."
                    value={txHash}
                    onChange={(e) => setTxHash(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-xs font-mono focus:ring-2 focus:ring-primary-500 outline-none dir-ltr text-left bg-white"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      {t.donate_donor_name}
                    </label>
                    <input
                      type="text"
                      value={donorName}
                      onChange={(e) => setDonorName(e.target.value)}
                      className="w-full px-4 py-2 rounded-xl border border-gray-300 text-xs focus:ring-2 focus:ring-primary-500 outline-none bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      {t.donate_donor_email}
                    </label>
                    <input
                      type="email"
                      value={donorEmail}
                      onChange={(e) => setDonorEmail(e.target.value)}
                      className="w-full px-4 py-2 rounded-xl border border-gray-300 text-xs focus:ring-2 focus:ring-primary-500 outline-none bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    {t.donate_donor_message}
                  </label>
                  <textarea
                    rows={2}
                    value={donorMessage}
                    onChange={(e) => setDonorMessage(e.target.value)}
                    className="w-full px-4 py-2 rounded-xl border border-gray-300 text-xs focus:ring-2 focus:ring-primary-500 outline-none bg-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingConfirm}
                  className="w-full py-3 bg-primary-900 text-white rounded-xl font-bold text-xs hover:bg-primary-800 transition-all flex items-center justify-center gap-2 shadow-md disabled:opacity-50"
                >
                  {isSubmittingConfirm ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4 text-gold-400" />
                  )}
                  <span>{t.donate_submit_confirm}</span>
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Right Side: Why Support Matters */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-sm border border-gray-200/80 space-y-6 sticky top-24">
            <h3 className="text-xl font-bold text-primary-950 border-b border-gray-100 pb-4 font-amiri">
              {t.donate_why_support}
            </h3>

            <div className="space-y-5">
              <div className="flex gap-4 items-start">
                <div className="p-3 bg-primary-50 text-primary-900 rounded-2xl flex-shrink-0 border border-primary-100">
                  <Server className="w-5 h-5 text-gold-600" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-gray-900 mb-1">
                    {t.donate_reason_1}
                  </h4>
                  <p className="text-xs text-gray-500 leading-relaxed">
                    {lang === 'ar'
                      ? 'مخصصات الاستضافة والخوادم والبنية التحتية لتوفير الخدمة على مدار الساعة بدون انقطاع.'
                      : 'Hosting and cloud infrastructure ensuring 24/7 uninterrupted availability.'}
                  </p>
                </div>
              </div>

              <div className="flex gap-4 items-start">
                <div className="p-3 bg-primary-50 text-primary-900 rounded-2xl flex-shrink-0 border border-primary-100">
                  <BookOpen className="w-5 h-5 text-gold-600" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-gray-900 mb-1">
                    {t.donate_reason_2}
                  </h4>
                  <p className="text-xs text-gray-500 leading-relaxed">
                    {lang === 'ar'
                      ? 'تأمين أرشيف المخطوطات والكتب النادرة وحفظها من الضياع والتلف الرقمي.'
                      : 'Securing rare manuscripts and valuable archives against digital loss.'}
                  </p>
                </div>
              </div>

              <div className="flex gap-4 items-start">
                <div className="p-3 bg-primary-50 text-primary-900 rounded-2xl flex-shrink-0 border border-primary-100">
                  <Globe className="w-5 h-5 text-gold-600" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-gray-900 mb-1">
                    {t.donate_reason_3}
                  </h4>
                  <p className="text-xs text-gray-500 leading-relaxed">
                    {lang === 'ar'
                      ? 'استمرار إتاحة المحتوى مجانًا لطلاب العلم والباحثين والقراء دون أي قيود أو اشتراكات.'
                      : 'Keeping Islamic resources free for students and scholars without paywalls.'}
                  </p>
                </div>
              </div>

              <div className="flex gap-4 items-start">
                <div className="p-3 bg-primary-50 text-primary-900 rounded-2xl flex-shrink-0 border border-primary-100">
                  <Zap className="w-5 h-5 text-gold-600" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-gray-900 mb-1">
                    {t.donate_reason_4}
                  </h4>
                  <p className="text-xs text-gray-500 leading-relaxed">
                    {lang === 'ar'
                      ? 'تطوير تقنيات محركات البحث السريعة والتصفح المباشر دون الحاجة لتحميل ملفات ضخمة.'
                      : 'Developing fast in-browser reading engines and instant full-text search.'}
                  </p>
                </div>
              </div>

              <div className="flex gap-4 items-start">
                <div className="p-3 bg-primary-50 text-primary-900 rounded-2xl flex-shrink-0 border border-primary-100">
                  <Award className="w-5 h-5 text-gold-600" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-gray-900 mb-1">
                    {t.donate_reason_5}
                  </h4>
                  <p className="text-xs text-gray-500 leading-relaxed">
                    {lang === 'ar'
                      ? 'إضافة خدمات حديثة وتسهيل حفظ علامات القراءة وتطبيق القراءة السريعة والأوفلاين.'
                      : 'Adding offline viewing, scholarly citations, and reading bookmark tools.'}
                  </p>
                </div>
              </div>
            </div>

            <div className="p-4 bg-primary-950 text-white rounded-2xl border border-gold-400/30 text-center space-y-2">
              <p className="text-xs font-bold text-gold-300">
                🌱 {lang === 'ar' ? 'صدقة جارية ونفع متعدٍّ' : 'Ongoing Charity & Knowledge'}
              </p>
              <p className="text-[11px] text-primary-100/80 leading-relaxed">
                {lang === 'ar'
                  ? 'قال رسول الله ﷺ: «إِذَا مَاتَ الإِنْسَانُ انْقَطَعَ عَنْهُ عَمَلُهُ إِلا مِنْ ثَلاثٍ: إِلا مِنْ صَدَقَةٍ جَارِيَةٍ، أَوْ عِلْمٍ يُنْتَفَعُ بِهِ...»'
                  : 'The Prophet ﷺ said: "When a human dies, his deeds come to an end except for three: ongoing charity, beneficial knowledge..."'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
