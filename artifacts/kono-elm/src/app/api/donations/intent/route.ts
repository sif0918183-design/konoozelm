import { NextResponse } from 'next/server';
import { supabaseAdmin, supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

/**
 * Records that a visitor is heading to the checkout with an amount. The row is
 * pending, so it never counts toward the month until the admin verifies it, but
 * it tells the admin what to expect and lets the thank-you page tie a payment
 * back to a donor.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const amount = Number(body.amount);

    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) {
      return NextResponse.json({ error: 'Invalid amount' }, { status: 400 });
    }

    const client = supabaseAdmin || supabase;
    if (!client) {
      return NextResponse.json({ success: true, stored: false });
    }

    const method = body.method === 'crypto' ? 'crypto' : 'card';
    const { data, error } = await client
      .from('donations')
      .insert({
        transaction_hash: `intent-${method}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        currency: body.currency || 'USD',
        network: method === 'crypto' ? 'TRON (TRC-20)' : 'NardoPay',
        amount,
        donor_name: body.donor_name?.trim() || null,
        donor_email: body.donor_email?.trim() || null,
        donor_message: null,
        status: 'pending'
      })
      .select('id')
      .single();

    if (error) {
      console.error('Error recording donation intent:', error);
      return NextResponse.json({ success: false, stored: false });
    }

    return NextResponse.json({ success: true, stored: true, id: data?.id });
  } catch (err) {
    console.error('Donation intent API error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
