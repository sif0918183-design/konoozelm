import { NextResponse } from 'next/server';
import { getAutomationSettings } from '@/lib/automation-settings';

export const dynamic = 'force-dynamic';

/**
 * Read-only automation state for the Cloudflare cron. It exposes nothing but the
 * dashboard switch and the last run: the cron lives in its own Worker (a Worker
 * cannot call its own hostname) and has no credentials of its own.
 */
export async function GET() {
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
