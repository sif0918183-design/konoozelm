'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Loader2, ShieldCheck } from 'lucide-react';

interface Quote {
  wallet: string;
  chainId: number;
  asset: { symbol: string; address: string; decimals: number };
  amount: number;
  days: number;
}

interface ClaimResult {
  license?: string;
  expiresAt?: string;
  error?: string;
  message?: string;
}

const TEXT = {
  ar: {
    price: 'السعر',
    per: 'لمدة',
    day: 'يومًا',
    wallet: 'محفظة الاستلام',
    network: 'الشبكة',
    asset: 'العملة',
    copy: 'نسخ',
    copied: 'نُسخ',
    claimTitle: 'أصدر ترخيصك',
    claimHint: 'أرسل المبلغ إلى المحفظة أعلاه، ثم الصق رقم المعاملة (tx hash) هنا.',
    placeholder: '0x…',
    submit: 'تحقّق وأصدر الترخيص',
    checking: 'جارٍ التحقّق من الشبكة…',
    done: 'تمّ. أرسل هذا المفتاح في ترويسة x-ai-license مع كل طلب:',
    expires: 'ينتهي في',
    failed: 'تعذّر إصدار الترخيص'
  },
  en: {
    price: 'Price',
    per: 'for',
    day: 'days',
    wallet: 'Pay to',
    network: 'Network',
    asset: 'Asset',
    copy: 'Copy',
    copied: 'Copied',
    claimTitle: 'Claim your licence',
    claimHint: 'Send the amount to the wallet above, then paste the transaction hash here.',
    placeholder: '0x…',
    submit: 'Verify and issue the licence',
    checking: 'Checking the chain…',
    done: 'Done. Send this key in an x-ai-license header on every request:',
    expires: 'Expires',
    failed: 'Could not issue the licence'
  }
} as const;

function CopyField({ value, label, copyLabel, copiedLabel }: { value: string; label: string; copyLabel: string; copiedLabel: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">{label}</span>
      <div className="flex items-center gap-2">
        <code dir="ltr" className="flex-1 overflow-x-auto rounded-lg bg-gray-100 px-3 py-2 text-xs text-gray-800">
          {value}
        </code>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded-lg border border-primary-900/15 px-2.5 py-2 text-[11px] font-bold text-primary-900 transition hover:bg-primary-50"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? copiedLabel : copyLabel}
        </button>
      </div>
    </div>
  );
}

export default function LicensePanel({ lang }: { lang: 'ar' | 'en' }) {
  const t = TEXT[lang];
  const [quote, setQuote] = useState<Quote | null>(null);
  const [txHash, setTxHash] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ClaimResult | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/ai-license/request', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data: Quote) => {
        if (alive) setQuote(data);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const claim = useCallback(async () => {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch('/api/ai-license/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ txHash: txHash.trim() })
      });
      setResult((await response.json()) as ClaimResult);
    } catch (error) {
      setResult({ error: 'network', message: String(error) });
    } finally {
      setBusy(false);
    }
  }, [txHash]);

  return (
    <div className="not-prose my-8 space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-primary-900/10 bg-[#fcfcf8] p-4">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-gray-400">{t.price}</div>
          <div className="text-2xl font-extrabold text-primary-900">
            {quote ? `${quote.amount} ${quote.asset.symbol}` : '—'}
          </div>
          <div className="mt-1 text-xs text-gray-500">
            {t.per} {quote ? quote.days : '—'} {t.day}
          </div>
        </div>
        <div className="rounded-2xl border border-primary-900/10 bg-[#fcfcf8] p-4">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-gray-400">{t.network}</div>
          <div className="text-lg font-bold text-primary-900">Base ({quote ? quote.chainId : 8453})</div>
          <div className="mt-1 text-xs text-gray-500">
            {t.asset}: {quote ? quote.asset.symbol : 'USDC'}
          </div>
        </div>
      </div>

      {quote ? (
        <CopyField value={quote.wallet} label={t.wallet} copyLabel={t.copy} copiedLabel={t.copied} />
      ) : null}

      <div className="rounded-2xl border border-primary-900/10 p-4">
        <h3 className="mb-1 flex items-center gap-2 text-sm font-bold text-primary-900">
          <ShieldCheck className="h-4 w-4" />
          {t.claimTitle}
        </h3>
        <p className="mb-3 text-xs text-gray-600">{t.claimHint}</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            dir="ltr"
            value={txHash}
            onChange={(event) => setTxHash(event.target.value)}
            placeholder={t.placeholder}
            className="flex-1 rounded-lg border border-primary-900/15 px-3 py-2 font-mono text-xs text-gray-800 outline-none focus:border-primary-900/40"
          />
          <button
            type="button"
            onClick={claim}
            disabled={busy || txHash.trim().length < 10}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary-900 px-4 py-2 text-xs font-bold text-gold-100 transition hover:bg-primary-800 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {busy ? t.checking : t.submit}
          </button>
        </div>

        {result?.license ? (
          <div className="mt-4 space-y-2">
            <p className="text-xs font-bold text-primary-900">{t.done}</p>
            <CopyField value={result.license} label="x-ai-license" copyLabel={t.copy} copiedLabel={t.copied} />
            <p className="text-[11px] text-gray-500">
              {t.expires}: {result.expiresAt}
            </p>
          </div>
        ) : null}

        {result && !result.license ? (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            {t.failed}: {result.message || result.error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
