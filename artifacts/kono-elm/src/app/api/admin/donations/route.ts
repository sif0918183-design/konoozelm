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

export async function PATCH(req: Request) {
  if (!checkAuth()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const client = supabaseAdmin || supabase;
  if (!client) {
    return NextResponse.json({ error: 'Database client not available' }, { status: 500 });
  }

  try {
    const { id, status, admin_notes, admin_name } = await req.json();

    if (!id || !['verified', 'rejected', 'pending'].includes(status)) {
      return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 });
    }

    // 1. Fetch current record to verify payment method and prevent multiple verifications
    const { data: existingDonation, error: fetchErr } = await client
      .from('donations')
      .select('id, status, payment_method, amount, currency, gateway_txn_id')
      .eq('id', id)
      .single();

    if (fetchErr || !existingDonation) {
      return NextResponse.json({ error: 'Donation not found' }, { status: 404 });
    }

    // 2. Prevent re-verifying an already verified transaction
    if (status === 'verified' && existingDonation.status === 'verified') {
      return NextResponse.json(
        { error: 'Donation transaction has already been verified previously' },
        { status: 400 }
      );
    }

    // 3. Prepare atomic update fields
    const updatePayload: Record<string, any> = {
      status
    };

    // If verifying a card donation manually, audit the administrator's action
    if (status === 'verified') {
      updatePayload.admin_verified_by = admin_name ? String(admin_name).trim() : 'Authorized Administrator';
      updatePayload.admin_verified_at = new Date().toISOString();
      if (admin_notes) {
        updatePayload.admin_notes = String(admin_notes).trim();
      }
    } else if (admin_notes) {
      updatePayload.admin_notes = String(admin_notes).trim();
    }

    // 4. Atomic conditional update to prevent race conditions (only transition from non-verified state if verifying)
    let query = client.from('donations').update(updatePayload).eq('id', id);

    if (status === 'verified') {
      query = query.neq('status', 'verified');
    }

    const { data, error } = await query.select().single();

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
