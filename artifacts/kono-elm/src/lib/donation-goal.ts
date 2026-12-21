export const DEFAULT_MONTHLY_GOAL = 200;

export interface DonationSummary {
  goal: number;
  collected: number;
  donors: number;
  currency: string;
  remaining: number;
  progress: number;
  daysLeft: number;
  monthLabel: string;
  note_ar: string;
  note_en: string;
}

export const EMPTY_SUMMARY: DonationSummary = {
  goal: DEFAULT_MONTHLY_GOAL,
  collected: 0,
  donors: 0,
  currency: 'USD',
  remaining: DEFAULT_MONTHLY_GOAL,
  progress: 0,
  daysLeft: 30,
  monthLabel: '',
  note_ar: '',
  note_en: ''
};

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر'
];

export function monthLabel(date: Date, lang: 'ar' | 'en'): string {
  return lang === 'ar'
    ? `${ARABIC_MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`
    : date.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function formatAmount(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

export function progressPercent(summary: DonationSummary): number {
  if (summary.goal <= 0) return 0;
  return Math.min(100, Math.round((summary.collected / summary.goal) * 100));
}

/**
 * The goal and the month's total move whenever the admin saves a setting or
 * records a transfer, so every caller re-reads them instead of trusting a
 * cached body.
 */
export async function fetchDonationSummary(): Promise<DonationSummary | null> {
  try {
    const response = await fetch(`/api/donations/summary?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return null;
    return (await response.json()) as DonationSummary;
  } catch (error) {
    console.error('Error loading donation summary:', error);
    return null;
  }
}
