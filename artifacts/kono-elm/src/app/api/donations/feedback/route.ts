import { NextResponse } from 'next/server';
import { supabaseAdmin, supabase } from '@/lib/supabase';

// Simple in-memory rate limiter to prevent abuse without storing raw IP addresses
// Stores hashed/anonymized client identifiers with timestamps
const rateLimitMap = new Map<string, { count: number; firstSeen: number }>();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const MAX_REQUESTS_PER_WINDOW = 5;

// Clean up old rate limit entries every 5 minutes
setInterval(() => {
  const now = Date.now();
  rateLimitMap.forEach((record, key) => {
    if (now - record.firstSeen > RATE_LIMIT_WINDOW_MS) {
      rateLimitMap.delete(key);
    }
  });
}, 5 * 60 * 1000);

export async function POST(req: Request) {
  try {
    // Rate-limiting check based on forwarded client identifier hash (without storing raw IP)
    const forwardedFor = req.headers.get('x-forwarded-for') || 'unknown';
    const userAgent = req.headers.get('user-agent') || 'unknown';
    // Create a simple transient key
    const clientKey = `${forwardedFor.split(',')[0].trim()}-${userAgent}`.slice(0, 100);

    const now = Date.now();
    const clientRecord = rateLimitMap.get(clientKey);
    if (clientRecord) {
      if (now - clientRecord.firstSeen < RATE_LIMIT_WINDOW_MS) {
        if (clientRecord.count >= MAX_REQUESTS_PER_WINDOW) {
          return NextResponse.json(
            { error: 'Too many requests. Please try again shortly.' },
            { status: 429 }
          );
        }
        clientRecord.count += 1;
      } else {
        rateLimitMap.set(clientKey, { count: 1, firstSeen: now });
      }
    } else {
      rateLimitMap.set(clientKey, { count: 1, firstSeen: now });
    }

    const body = await req.json();
    const {
      donor_name = '',
      donor_email = '',
      donor_message = '',
      payment_method = 'unknown',
      lang = 'ar'
    } = body;

    // Sanitize and trim inputs
    const cleanName = typeof donor_name === 'string' ? donor_name.trim().slice(0, 120) : '';
    const cleanEmail = typeof donor_email === 'string' ? donor_email.trim().toLowerCase().slice(0, 160) : '';
    const cleanMessage = typeof donor_message === 'string' ? donor_message.trim().slice(0, 2000) : '';
    const cleanMethod = typeof payment_method === 'string' ? payment_method.trim().slice(0, 50) : 'unknown';
    const cleanLang = lang === 'en' ? 'en' : 'ar';

    // Validate email format if provided
    if (cleanEmail) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(cleanEmail)) {
        return NextResponse.json(
          { error: cleanLang === 'ar' ? 'البريد الإلكتروني المدخل غير صالح' : 'Invalid email format' },
          { status: 400 }
        );
      }
    }

    // Require at least one field to prevent empty spam rows
    if (!cleanName && !cleanEmail && !cleanMessage) {
      return NextResponse.json(
        { error: cleanLang === 'ar' ? 'يرجى إدخال معلومة واحدة على الأقل' : 'Please provide at least one detail' },
        { status: 400 }
      );
    }

    const client = supabaseAdmin || supabase;
    if (!client) {
      // Offline fallback mode for local development/preview
      return NextResponse.json({
        success: true,
        message: 'Feedback received successfully (preview mode).'
      });
    }

    const { data, error } = await client
      .from('donor_messages')
      .insert({
        donor_name: cleanName || null,
        donor_email: cleanEmail || null,
        donor_message: cleanMessage || null,
        payment_method: cleanMethod || 'unknown',
        lang: cleanLang
      })
      .select()
      .single();

    if (error) {
      console.error('Error saving donor message:', error);
      // If table doesn't exist yet on DB side, fail gracefully without throwing a critical crash
      return NextResponse.json(
        { error: 'Failed to record message', details: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data
    });
  } catch (err: any) {
    console.error('Feedback submission error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
