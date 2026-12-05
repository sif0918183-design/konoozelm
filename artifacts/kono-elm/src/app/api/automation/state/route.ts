import { headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { getAutomationSettings } from '@/lib/automation-settings';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

/**
 * Read-only automation state for the Cloudflare cron. It exposes nothing but the
 * dashboard switch and the last run: the cron lives in its own Worker (a Worker
 * cannot call its own hostname) and has no credentials of its own.
 */
export async function GET() {
  // Reading a request header pins the route to request time. Without it the
  // build-time render was served from the incremental cache and the cron read a
  // last-run value that never moved, which is why it kept dispatching runs that
  // the sweep immediately rejected.
  headers();
  const settings = await getAutomationSettings();
  return NextResponse.json(
    {
      enabled: settings.enabled,
      configured: settings.configured,
      lastRunAt: settings.lastRunAt,
      lastRunStatus: settings.lastRunStatus
    },
    { headers: { 'cache-control': 'no-store' } }
  );
}
