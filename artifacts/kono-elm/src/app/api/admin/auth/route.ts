import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createSessionToken, verifySessionToken } from '@/lib/session';
import { SESSION_COOKIE, sessionTtlMs } from '@/lib/session-format';
import { authClientKey, checkAuthRateLimit, clearAuthFailures, recordAuthFailure } from '@/lib/rate-limit';

export async function POST(request: Request) {
  const rateKey = authClientKey(request.headers);
  const limit = checkAuthRateLimit(rateKey);

  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many attempts. Try again later.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } }
    );
  }

  const { password } = await request.json().catch(() => ({ password: '' }));
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (!adminPassword && !process.env.ADMIN_SESSION_SECRET) {
    return NextResponse.json({ error: 'ADMIN_PASSWORD not configured' }, { status: 500 });
  }

  const token = password === adminPassword ? createSessionToken() : null;

  if (!token) {
    recordAuthFailure(rateKey);
    return NextResponse.json({ error: 'Invalid password' }, { status: 401 });
  }

  clearAuthFailures(rateKey);

  cookies().set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: Math.floor(sessionTtlMs() / 1000),
    path: '/',
  });
  return NextResponse.json({ success: true });
}

export async function GET() {
  const session = cookies().get(SESSION_COOKIE);

  if (verifySessionToken(session?.value)) {
    return NextResponse.json({ authenticated: true });
  }
  return NextResponse.json({ authenticated: false }, { status: 401 });
}
