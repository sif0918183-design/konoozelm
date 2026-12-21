import { NextResponse } from 'next/server';
import { checkAuth } from '@/lib/admin-auth';
import { supabaseAdmin, supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!checkAuth()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const report: Record<string, unknown> = {
    hasUrl: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
    hasAnon: Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    hasService: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
    adminClient: Boolean(supabaseAdmin),
    readClient: Boolean(supabase),
    now: new Date().toISOString()
  };

  const client = supabaseAdmin || supabase;
  if (!client) return NextResponse.json({ ...report, error: 'no client' });

  const all = await client.from('donations').select('*');
  report.donationsError = all.error?.message ?? null;
  report.donationCount = all.data?.length ?? 0;

  const verified = await client.from('donations').select('amount, status, created_at').eq('status', 'verified');
  report.verifiedError = verified.error?.message ?? null;
  report.verified = verified.data ?? [];

  const settings = await client.from('donation_settings').select('*').eq('id', 1).maybeSingle();
  report.settingsError = settings.error?.message ?? null;
  report.settings = settings.data ?? null;

  return NextResponse.json(report);
}
