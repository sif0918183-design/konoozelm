import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { supabaseAdmin, supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    let body: any;

    try {
      body = JSON.parse(rawBody);
    } catch (parseErr) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const { status, txn, timestamp, signature, metadata } = body;

    if (!txn || !timestamp || !signature) {
      return NextResponse.json(
        { error: 'Missing required webhook fields (txn, timestamp, signature)' },
        { status: 400 }
      );
    }

    const webhookKey = process.env.PAYMENTWINGS_WEBHOOK_KEY;
    if (!webhookKey) {
      console.warn('PAYMENTWINGS_WEBHOOK_KEY is not configured in server environment');
      return NextResponse.json(
        { error: 'Webhook signature verification key unconfigured' },
        { status: 500 }
      );
    }

    // 1. Verify MD5 signature using timingSafeEqual to prevent timing attacks
    // Expected formula: md5(txn + "|" + timestamp + "|" + webhook_key)
    const expectedHash = crypto
      .createHash('md5')
      .update(`${txn}|${timestamp}|${webhookKey}`)
      .digest('hex');

    const expectedBuf = Buffer.from(expectedHash.toLowerCase());
    const signatureBuf = Buffer.from(String(signature).toLowerCase());

    if (
      expectedBuf.length !== signatureBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, signatureBuf)
    ) {
      console.error('PaymentWings webhook signature verification failed');
      return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 400 });
    }

    // 2. Validate timestamp freshness within 300 seconds (5 minutes) to prevent Replay Attacks
    const currentUnixTime = Math.floor(Date.now() / 1000);
    const parsedTimestamp = Number(timestamp);
    if (isNaN(parsedTimestamp) || Math.abs(currentUnixTime - parsedTimestamp) > 300) {
      console.error('PaymentWings webhook timestamp outside acceptable window (replay rejected)');
      return NextResponse.json({ error: 'Webhook timestamp expired or invalid' }, { status: 400 });
    }

    const client = supabaseAdmin || supabase;
    if (!client) {
      console.warn('Database client unavailable to process webhook notification');
      return NextResponse.json({ success: true, message: 'Notification received (offline mode)' });
    }

    // 3. Find existing donation record by unique gateway_txn_id
    const { data: existingDonation, error: fetchError } = await client
      .from('donations')
      .select('id, status, payment_method, gateway_txn_id, gateway_reported_status')
      .eq('gateway_txn_id', txn)
      .maybeSingle();

    if (fetchError) {
      console.error('Error fetching donation record by gateway_txn_id:', fetchError);
      return NextResponse.json({ error: 'Database fetch error' }, { status: 500 });
    }

    if (!existingDonation) {
      console.warn(`PaymentWings webhook received for unknown txn: ${txn}`);
      // Return 200 to acknowledge gateway without creating unknown orphaned records
      return NextResponse.json({ success: true, message: 'Transaction not found in local system' });
    }

    // 4. Enforce STRICT Manual Admin Verification Model:
    // Under NO circumstance does a webhook update the financial status to 'verified' automatically!
    // Status in webhook is treated strictly as untrusted notification data.
    const reportedGatewayStatus = String(status || '').toUpperCase();

    // Idempotency: if already processed or already has the same reported status, avoid redundant DB writes
    if (existingDonation.gateway_reported_status === reportedGatewayStatus) {
      return NextResponse.json({
        success: true,
        message: 'Notification already recorded previously (idempotent)'
      });
    }

    // 5. Update untrusted gateway_reported_status ONLY.
    // Financial status remains 'pending' (or whatever state was already set).
    // We DO NOT alter financial status to 'rejected' solely based on unverified FAILED, EXPIRED, or REFUNDED webhooks.
    const { error: updateError } = await client
      .from('donations')
      .update({
        gateway_reported_status: reportedGatewayStatus
      })
      .eq('id', existingDonation.id);

    if (updateError) {
      console.error('Error updating gateway_reported_status:', updateError);
      return NextResponse.json({ error: 'Database update failed' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      message: 'Gateway notification recorded. Pending manual admin verification.'
    });
  } catch (err: any) {
    console.error('PaymentWings webhook processing exception:', err);
    return NextResponse.json({ error: err?.message || 'Server error' }, { status: 500 });
  }
}
