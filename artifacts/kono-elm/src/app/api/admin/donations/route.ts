import { NextResponse } from 'next/server';
import { checkAuth } from '@/lib/admin-auth';
import { supabaseAdmin, supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!checkAuth()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const client = supabaseAdmin || supabase;
  if (!client) {
    return NextResponse.json({
      donations: [],
      stats: { totalCount: 0, pendingCount: 0, verifiedCount: 0, totalAmountVerified: 0 }
    });
  }

  try {
    const { data: donations, error } = await client
      .from('donations')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching donations list:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const items = donations || [];
    const totalCount = items.length;
    const pendingCount = items.filter(d => d.status === 'pending').length;
    const verifiedCount = items.filter(d => d.status === 'verified').length;
    const totalAmountVerified = items
      .filter(d => d.status === 'verified')
      .reduce((acc, d) => acc + (parseFloat(d.amount) || 0), 0);

    return NextResponse.json({
      donations: items,
      stats: {
        totalCount,
        pendingCount,
        verifiedCount,
        totalAmountVerified
      }
    });
  } catch (err: any) {
    console.error('Error in GET /api/admin/donations:', err);
    return NextResponse.json({ error: err.message || 'Server error' }, { status: 500 });
  }
}

/**
 * A transfer that arrived outside the site: the admin records it and it counts
 * toward the month straight away, so the progress bar reflects real money.
 */
export async function POST(req: Request) {
  if (!checkAuth()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const client = supabaseAdmin || supabase;
  if (!client) {
    return NextResponse.json({ error: 'Database connection not available' }, { status: 500 });
  }

  try {
    const body = await req.json();
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'A positive amount is required' }, { status: 400 });
    }

    const row: Record<string, unknown> = {
      transaction_hash: body.transaction_hash?.trim() || `manual-${Date.now()}`,
      currency: body.currency?.trim() || 'USD',
      network: body.method?.trim() || 'manual',
      amount,
      donor_name: body.donor_name?.trim() || null,
      donor_email: body.donor_email?.trim() || null,
      donor_message: body.donor_message?.trim() || null,
      status: 'verified'
    };

    if (body.received_at) {
      const received = new Date(body.received_at);
      if (!Number.isNaN(received.getTime())) row.created_at = received.toISOString();
    }

    const { data, error } = await client.from('donations').insert(row).select().single();
    if (error) {
      console.error('Error recording manual donation:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, data });
  } catch (err: any) {
    console.error('Error in POST /api/admin/donations:', err);
    return NextResponse.json({ error: err.message || 'Server error' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  if (!checkAuth()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const client = supabaseAdmin || supabase;
  if (!client) {
    return NextResponse.json({ error: 'Database client not available' }, { status: 500 });
  }

  try {
    const { id, status } = await req.json();

    if (!id || !['verified', 'rejected', 'pending'].includes(status)) {
      return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 });
    }

    const { data, error } = await client
      .from('donations')
      .update({ status })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      console.error('Error updating donation status:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, data });
  } catch (err: any) {
    console.error('Error in PATCH /api/admin/donations:', err);
    return NextResponse.json({ error: err.message || 'Server error' }, { status: 500 });
  }
}
