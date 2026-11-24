import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { constantTimeEqualHex, parseSessionToken, sessionKey } from '@/lib/session-format';

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function verifySessionEdge(token: string | undefined): Promise<boolean> {
  const key = sessionKey();
  if (!key) return false;

  const parsed = parseSessionToken(token);
  if (!parsed) return false;
  if (parsed.expiresAt <= Date.now()) return false;

  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(parsed.payload));

  return constantTimeEqualHex(toHex(signature), parsed.signature);
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Protect /admin routes
  if (pathname.startsWith('/admin') && pathname !== '/admin/login') {
    const session = request.cookies.get('admin_session');

    if (!(await verifySessionEdge(session?.value))) {
      return NextResponse.redirect(new URL('/admin/login', request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*'],
};
