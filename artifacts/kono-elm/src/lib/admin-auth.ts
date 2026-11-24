import { cookies } from 'next/headers';
import { SESSION_COOKIE } from './session-format';
import { verifySessionToken } from './session';

export function checkAuth(): boolean {
  if (!process.env.ADMIN_PASSWORD && !process.env.ADMIN_SESSION_SECRET) return false;

  const session = cookies().get(SESSION_COOKIE);
  return verifySessionToken(session?.value);
}
