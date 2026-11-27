import { supabaseAdmin } from './supabase';

/**
 * Dashboard-controlled settings for the daily book pipeline.
 *
 * One row (`id = 1`). The dashboard writes it, the GitHub Actions workflow reads
 * it through /api/admin/automation before touching anything, so the switch works
 * without a deploy and without a database connection in the runner.
 */

/** Where the next sweep should start; lets a multi-day sweep advance instead of restarting. */
export interface AutomationCursor {
  lang: string;
  slug: string;
}

export interface AutomationSettings {
  /** false when the table has not been created yet (scripts/automation_settings.sql). */
  configured: boolean;
  enabled: boolean;
  booksPerCategory: number;
  maxBooksPerRun: number;
  minBookPages: number;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  lastRunSummary: Record<string, unknown> | null;
  /** Stored inside last_run_summary so no schema change is needed. */
  cursor: AutomationCursor | null;
  updatedAt: string | null;
}

export const DEFAULT_AUTOMATION_SETTINGS: AutomationSettings = {
  configured: false,
  enabled: false,
  booksPerCategory: 1,
  maxBooksPerRun: 0,
  minBookPages: 5,
  lastRunAt: null,
  lastRunStatus: null,
  lastRunSummary: null,
  cursor: null,
  updatedAt: null
};

export interface AutomationSettingsPatch {
  enabled?: boolean;
  booksPerCategory?: number;
  maxBooksPerRun?: number;
  minBookPages?: number;
}

function isMissingTableError(error: any): boolean {
  const code = error?.code || '';
  const message = String(error?.message || '');
  return code === '42P01' || code === 'PGRST205' || /relation .* does not exist|could not find the table/i.test(message);
}

// The table exists but the service role cannot reach it (missing GRANT): the
// migration instructions say "run the SQL", which would not help here.
function isPermissionError(error: any): boolean {
  const code = error?.code || '';
  const message = String(error?.message || '');
  return code === '42501' || /permission denied/i.test(message);
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function parseCursor(raw: unknown): AutomationCursor | null {
  if (!raw || typeof raw !== 'object') return null;
  const { lang, slug } = raw as Record<string, unknown>;
  if (typeof lang !== 'string' || typeof slug !== 'string') return null;
  return { lang, slug };
}

function fromRow(row: any): AutomationSettings {
  return {
    configured: true,
    enabled: Boolean(row?.enabled),
    booksPerCategory: clampInt(row?.books_per_category, 0, 50, 1),
    maxBooksPerRun: clampInt(row?.max_books_per_run, 0, 100000, 0),
    minBookPages: clampInt(row?.min_book_pages, 0, 100000, 5),
    lastRunAt: row?.last_run_at || null,
    lastRunStatus: row?.last_run_status || null,
    lastRunSummary: (row?.last_run_summary as Record<string, unknown>) || null,
    cursor: parseCursor((row?.last_run_summary as Record<string, unknown>)?.cursor),
    updatedAt: row?.updated_at || null
  };
}

export async function getAutomationSettings(): Promise<AutomationSettings> {
  if (!supabaseAdmin) return { ...DEFAULT_AUTOMATION_SETTINGS };

  const { data, error } = await supabaseAdmin
    .from('automation_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (error) {
    if (isPermissionError(error)) {
      console.error(
        '[automation-settings] the service role cannot read automation_settings; run the GRANT statements at the end of scripts/automation_settings.sql'
      );
    } else if (!isMissingTableError(error)) {
      console.warn('[automation-settings] read failed:', error.message);
    }
    return { ...DEFAULT_AUTOMATION_SETTINGS };
  }

  if (!data) return { ...DEFAULT_AUTOMATION_SETTINGS, configured: true };
  return fromRow(data);
}

async function requireAdminClient() {
  if (!supabaseAdmin) throw new Error('Service Role Key missing');

  const { error } = await supabaseAdmin.from('automation_settings').select('id').limit(1);
  if (!error) return supabaseAdmin;

  if (isPermissionError(error)) {
    throw new Error(
      'the service role has no access to automation_settings; run the GRANT statements at the end of scripts/automation_settings.sql'
    );
  }
  if (isMissingTableError(error)) {
    throw new Error('automation_settings table is missing; run scripts/automation_settings.sql first');
  }
  throw new Error(error.message);
}

export async function updateAutomationSettings(
  patch: AutomationSettingsPatch,
  updatedBy: string
): Promise<AutomationSettings> {
  const db = await requireAdminClient();

  const current = await getAutomationSettings();

  const row = {
    id: 1,
    enabled: patch.enabled === undefined ? current.enabled : Boolean(patch.enabled),
    books_per_category: patch.booksPerCategory === undefined
      ? current.booksPerCategory
      : clampInt(patch.booksPerCategory, 0, 50, current.booksPerCategory),
    max_books_per_run: patch.maxBooksPerRun === undefined
      ? current.maxBooksPerRun
      : clampInt(patch.maxBooksPerRun, 0, 100000, current.maxBooksPerRun),
    min_book_pages: patch.minBookPages === undefined
      ? current.minBookPages
      : clampInt(patch.minBookPages, 0, 100000, current.minBookPages),
    updated_at: new Date().toISOString(),
    updated_by: updatedBy
  };

  const { data, error } = await db
    .from('automation_settings')
    .upsert(row, { onConflict: 'id' })
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return fromRow(data);
}

/**
 * Moves the sweep cursor without touching the run report fields, so the next
 * run resumes at this section even when today's sweep ends early.
 */
export async function updateAutomationCursor(cursor: AutomationCursor | null): Promise<AutomationSettings> {
  const db = await requireAdminClient();
  const current = await getAutomationSettings();

  const summary = { ...(current.lastRunSummary || {}) };
  if (cursor) summary.cursor = cursor;
  else delete summary.cursor;

  const { data, error } = await db
    .from('automation_settings')
    .update({ last_run_summary: summary, updated_at: new Date().toISOString() })
    .eq('id', 1)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return fromRow(data);
}

export interface AutomationRunReport {
  status: 'completed' | 'stopped' | 'failed' | 'disabled';
  day?: string;
  added?: number;
  fallback?: number;
  skipped?: number;
  failed?: number;
  sections?: number;
  exhausted?: string[];
  stopReason?: string | null;
}

export async function recordAutomationRun(report: AutomationRunReport): Promise<AutomationSettings> {
  const db = await requireAdminClient();

  const current = await getAutomationSettings();

  // The report replaces the whole summary column, so the cursor has to ride
  // along or the next sweep would restart from the first section.
  const summary = { ...report, cursor: current.cursor };

  const { data, error } = await db
    .from('automation_settings')
    .update({
      last_run_at: new Date().toISOString(),
      last_run_status: report.status,
      last_run_summary: summary
    })
    .eq('id', 1)
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return fromRow(data);
}
