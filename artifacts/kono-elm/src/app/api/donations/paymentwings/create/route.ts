import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { getSiteUrl } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      amount,
      donor_name = '',
      donor_email = '',
      donor_message = '',
      lang = 'ar'
    } = body;

    const parsedAmount = typeof amount === 'number' ? amount : parseFloat(amount);

    // 1. Minimum amount validation ($5.00 USD)
    if (isNaN(parsedAmount) || parsedAmount < 5.0) {
      return NextResponse.json(
        {
          error:
            lang === 'ar'
              ? 'الحد الأدنى للتبرع بالبطاقة البنكية هو 5 دولارات أمريكية'
              : 'Minimum card donation amount is 5.00 USD'
        },
        { status: 400 }
      );
    }

    // 2. Mandatory email validation for card checkout
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const cleanEmail = (donor_email || '').trim();
    if (!cleanEmail || !emailRegex.test(cleanEmail)) {
      return NextResponse.json(
        {
          error:
            lang === 'ar'
              ? 'يرجى إدخال بريد إلكتروني صالح لإتمام عملية الدفع بالبطاقة'
              : 'A valid email address is required for card payment'
        },
        { status: 400 }
      );
    }

    const publicKey = process.env.PAYMENTWINGS_PUBLIC_KEY;
    const privateKey = process.env.PAYMENTWINGS_PRIVATE_KEY;
    const siteUrl = getSiteUrl();

    // 3. Fallback / Mock mode when environment credentials are not configured or in mock test mode
    if (!publicKey || !privateKey) {
      console.warn('PaymentWings API keys not configured. Simulating checkout session creation.');
      const mockTxnId = `mock_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      const mockCheckoutUrl = `https://pay.paymentwings.com/${mockTxnId}`;

      if (supabase) {
        try {
          await supabase.from('donations').insert({
            transaction_hash: null,
            currency: 'USD',
            network: 'Visa / Mastercard',
            amount: parsedAmount,
            donor_name: (donor_name || '').trim() || null,
            donor_email: cleanEmail,
            donor_message: (donor_message || '').trim() || null,
            status: 'pending',
            payment_method: 'paymentwings_card',
            gateway_txn_id: mockTxnId,
            gateway_reported_status: 'INITIALIZED'
          });
        } catch (dbErr) {
          console.error('Error inserting initial donation record (mock mode):', dbErr);
        }
      }

      return NextResponse.json({
        success: true,
        transaction_id: mockTxnId,
        checkout_url: mockCheckoutUrl,
        mode: 'mock'
      });
    }

    // 4. Server-to-server call to PaymentWings API v2
    const successUrl = `${siteUrl}/${lang === 'en' ? 'en/' : ''}donate?status=success&session_id={id}`;
    const cancelUrl = `${siteUrl}/${lang === 'en' ? 'en/' : ''}donate?status=cancelled`;
    const webhookUrl = `${siteUrl}/api/donations/paymentwings/webhook`;

    const pwPayload = {
      amount: parsedAmount.toFixed(2),
      currency: 'USD',
      customer_email: cleanEmail,
      success_url: successUrl,
      cancel_url: cancelUrl,
      webhook_url: webhookUrl,
      buyer_pays_fees: true,
      metadata: `donor:${(donor_name || 'Anonymous').trim()}|email:${cleanEmail}`
    };

    const authHeader = `Bearer ${publicKey}:${privateKey}`;

    const pwResponse = await fetch('https://api.paymentwings.com/api/v2/payment/create', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader
      },
      body: JSON.stringify(pwPayload)
    });

    const pwData = await pwResponse.json();

    if (!pwResponse.ok || !pwData.ok) {
      console.error('PaymentWings API v2 create error:', pwData);
      return NextResponse.json(
        {
          error:
            pwData.message ||
            (lang === 'ar'
              ? 'حدث خطأ أثناء إنشاء جلسة الدفع'
              : 'Failed to create payment session')
        },
        { status: 502 }
      );
    }

    const transactionId = pwData.data?.transaction_id;
    const checkoutUrl = pwData.data?.url;

    if (!transactionId || !checkoutUrl) {
      return NextResponse.json(
        { error: 'Invalid response from payment gateway' },
        { status: 502 }
      );
    }

    // 5. Record pending donation in Supabase
    if (supabase) {
      const { error: dbError } = await supabase.from('donations').insert({
        transaction_hash: null,
        currency: 'USD',
        network: 'Visa / Mastercard',
        amount: parsedAmount,
        donor_name: (donor_name || '').trim() || null,
        donor_email: cleanEmail,
        donor_message: (donor_message || '').trim() || null,
        status: 'pending',
        payment_method: 'paymentwings_card',
        gateway_txn_id: transactionId,
        gateway_reported_status: 'INITIALIZED'
      });

      if (dbError) {
        console.error('Error saving pending card donation to database:', dbError);
      }
    }

    return NextResponse.json({
      success: true,
      transaction_id: transactionId,
      checkout_url: checkoutUrl,
      mode: pwData.data?.mode || 'live'
    });
  } catch (err: any) {
    console.error('PaymentWings create route exception:', err);
    return NextResponse.json(
      { error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
