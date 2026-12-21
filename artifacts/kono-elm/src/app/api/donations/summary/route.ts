import { NextResponse } from 'next/server';
import { supabaseAdmin, supabase } from '@/lib/supabase';
import { DEFAULT_MONTHLY_GOAL, monthLabel, type DonationSummary } from '@/lib/donation-goal';

export const dynamic = 'force-dynamic';

/**
 * One month of verified donations against the goal the admin set. Nothing here
 * is stored: the goal lives in donation_settings and the total is a sum over
 * donations, so a manual entry from the admin counts the same as a site payment.
 */
export async function GET() {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const daysLeft = Math.max(
    1,
    Math.ceil((nextMonth.getTime() - now.getTime()) / (24 * 60 * 60 * 1000))
  );

  const summary: DonationSummary = {
    goal: DEFAULT_MONTHLY_GOAL,
    collected: 0,
    donors: 0,
    currency: 'USD',
    remaining: DEFAULT_MONTHLY_GOAL,
    progress: 0,
    daysLeft,
    monthLabel: monthLabel(now, 'ar'),
    note_ar: '',
    note_en: ''
  };

  const client = supabaseAdmin || supabase;
  if (client) {
    try {
      const { data: settings } = await client
        .from('donation_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();

      if (settings) {
        const goal = Number(settings.monthly_goal);
        if (Number.isFinite(goal) && goal > 0) summary.goal = goal;
        if (settings.goal_currency) summary.currency = String(settings.goal_currency);
        summary.note_ar = settings.goal_note_ar || '';
        summary.note_en = settings.goal_note_en || '';
      }

      // The month is cut here rather than in the query: a timestamp column that
      // is text, or a client that trims range filters, silently returns nothing.
      const { data: rows, error } = await client
        .from('donations')
        .select('amount, status, created_at')
        .eq('status', 'verified');

      if (error) {
        console.error('Error reading verified donations:', error.message);
      } else if (rows) {
        const from = monthStart.getTime();
        const until = nextMonth.getTime();
        const thisMonth = rows.filter((row) => {
          const at = Date.parse(String(row.created_at));
          return Number.isFinite(at) && at >= from && at < until;
        });

        summary.collected = thisMonth.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
        summary.donors = thisMonth.length;
      }
    } catch (err) {
      console.error('Error building donation summary:', err);
    }
  }

  summary.collected = Math.round(summary.collected * 100) / 100;
  summary.remaining = Math.max(0, Math.round((summary.goal - summary.collected) * 100) / 100);
  summary.progress = summary.goal > 0 ? Math.min(1, summary.collected / summary.goal) : 0;

  return NextResponse.json(summary, {
    headers: { 'cache-control': 'no-store' }
  });
}
