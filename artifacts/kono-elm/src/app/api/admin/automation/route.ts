import { NextRequest, NextResponse } from 'next/server';
import { checkAuth } from '@/lib/admin-auth';
import {
  getAutomationSettings,
  recordAutomationRun,
  updateAutomationCursor,
  updateAutomationSettings,
  type AutomationCursor,
  type AutomationRunReport
} from '@/lib/automation-settings';

export const dynamic = 'force-dynamic';

function unauthorized() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}

export async function GET() {
  if (!checkAuth()) return unauthorized();

  const settings = await getAutomationSettings();
  return NextResponse.json({ settings });
}

export async function PATCH(request: NextRequest) {
  if (!checkAuth()) return unauthorized();

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') {
    return NextResponse.json({ error: 'enabled must be a boolean' }, { status: 400 });
  }

  const numericFields = ['booksPerCategory', 'maxBooksPerRun', 'minBookPages'] as const;
  for (const field of numericFields) {
    const value = body[field];
    if (value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
      return NextResponse.json({ error: `${field} must be a non-negative number` }, { status: 400 });
    }
  }

  let cursor: AutomationCursor | null | undefined;
  if (body.cursor !== undefined) {
    if (body.cursor === null) {
      cursor = null;
    } else if (
      body.cursor && typeof body.cursor.lang === 'string' && typeof body.cursor.slug === 'string' &&
      body.cursor.lang.length <= 8 && body.cursor.slug.length <= 200
    ) {
      cursor = { lang: body.cursor.lang, slug: body.cursor.slug };
    } else {
      return NextResponse.json({ error: 'cursor must be null or { lang, slug }' }, { status: 400 });
    }
  }

  try {
    if (cursor !== undefined && body.enabled === undefined && body.booksPerCategory === undefined &&
        body.maxBooksPerRun === undefined && body.minBookPages === undefined) {
      return NextResponse.json({ settings: await updateAutomationCursor(cursor) });
    }

    const settings = await updateAutomationSettings(
      {
        enabled: body.enabled,
        booksPerCategory: body.booksPerCategory,
        maxBooksPerRun: body.maxBooksPerRun,
        minBookPages: body.minBookPages
      },
      'admin-dashboard'
    );
    if (cursor !== undefined) await updateAutomationCursor(cursor);
    return NextResponse.json({ settings: await getAutomationSettings() });
  } catch (error: any) {
    const needsMigration = /automation_settings table is missing/i.test(String(error?.message || ''));
    return NextResponse.json(
      { error: error?.message || 'Failed to save settings', needsMigration },
      { status: needsMigration ? 409 : 500 }
    );
  }
}

const RUN_STATUSES: AutomationRunReport['status'][] = ['completed', 'stopped', 'failed', 'disabled'];

export async function POST(request: NextRequest) {
  if (!checkAuth()) return unauthorized();

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!RUN_STATUSES.includes(body.status)) {
    return NextResponse.json({ error: 'status must be completed, stopped, failed or disabled' }, { status: 400 });
  }

  const number = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

  const report: AutomationRunReport = {
    status: body.status,
    day: typeof body.day === 'string' ? body.day : undefined,
    added: number(body.added),
    fallback: number(body.fallback),
    skipped: number(body.skipped),
    failed: number(body.failed),
    sections: number(body.sections),
    exhausted: Array.isArray(body.exhausted) ? body.exhausted.slice(0, 100).map(String) : [],
    stopReason: typeof body.stopReason === 'string' ? body.stopReason.slice(0, 500) : null
  };

  try {
    const settings = await recordAutomationRun(report);
    return NextResponse.json({ settings });
  } catch (error: any) {
    const needsMigration = /automation_settings table is missing/i.test(String(error?.message || ''));
    return NextResponse.json(
      { error: error?.message || 'Failed to record the run', needsMigration },
      { status: needsMigration ? 409 : 500 }
    );
  }
}
