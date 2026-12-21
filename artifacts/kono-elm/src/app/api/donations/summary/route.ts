import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { checkAuth } from '@/lib/admin-auth';
import { supabaseAdmin, supabase } from '@/lib/supabase';
import { DEFAULT_MONTHLY_GOAL, monthLabel, type DonationSummary } from '@/lib/donation-goal';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

/**
 * One month of verified donations against the goal the admin set. Nothing here
 * is stored: the goal lives in donation_settings and the total is a sum over
 * donations, so a manual entry from the admin counts the same as a site payment.
 */
export async function GET(request: Request) {
  // Reading a request-scoped API is what tells the platform this answer may not
  // be reused: without it the first render of the day was served for hours.
  cookies();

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

  const debug = new URL(request.url).searchParams.get('debug') === '1' && checkAuth();
  const report: Record<string, unknown> = {};

  const client = supabaseAdmin || supabase;
  report.client = supabaseAdmin ? 'service' : supabase ? 'read' : 'none';

  if (client) {
    // Each read stands alone: a table the project has not migrated yet must not
    // take the month's total down with it.
    try {
      const { data: settings, error } = await client
        .from('donation_settings')
        .select('*')
        .eq('id', 1)
        .limit(1);

      report.settingsError = error?.message ?? null;
      const row = settings?.[0];

      if (row) {
        const goal = Number(row.monthly_goal);
        if (Number.isFinite(goal) && goal > 0) summary.goal = goal;
        if (row.goal_currency) summary.currency = String(row.goal_currency);
        summary.note_ar = row.goal_note_ar || '';
        summary.note_en = row.goal_note_en || '';
      }
    } catch (err) {
      report.settingsThrown = err instanceof Error ? err.message : String(err);
    }

    try {
      // The month is cut here rather than in the query: a timestamp column that
      // is text, or a client that trims range filters, silently returns nothing.
      const { data: rows, error } = await client
        .from('donations')
        .select('amount, status, created_at')
        .eq('status', 'verified');

      report.donationsError = error?.message ?? null;
      report.verifiedRows = rows?.length ?? null;

      if (rows) {
        const from = monthStart.getTime();
        const until = nextMonth.getTime();
        const thisMonth = rows.filter((row) => {
          const at = Date.parse(String(row.created_at));
          return Number.isFinite(at) && at >= from && at < until;
        });

        summary.collected = thisMonth.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
        summary.donors = thisMonth.length;
        report.thisMonthRows = thisMonth.length;
      }
    } catch (err) {
      report.donationsThrown = err instanceof Error ? err.message : String(err);
    }
  }

  summary.collected = Math.round(summary.collected * 100) / 100;
  summary.remaining = Math.max(0, Math.round((summary.goal - summary.collected) * 100) / 100);
  summary.progress = summary.goal > 0 ? Math.min(1, summary.collected / summary.goal) : 0;

  const body = debug ? { ...summary, debug: report } : summary;

  return NextResponse.json(body, { headers: { 'cache-control': 'no-store' } });
}
