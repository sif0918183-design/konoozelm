import { NextResponse } from 'next/server';
import { checkAuth } from '@/lib/admin-auth';
import { supabase } from '@/lib/supabase';

/**
 * Bulk existence lookup: the harvester and the daily sweep both hold long lists
 * of archive.org identifiers and need to know which ones are already stored.
 * One query for five hundred ids instead of five hundred requests.
 */
const MAX_IDS = 500;

export async function POST(request: Request) {
  if (!checkAuth()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!supabase) {
    return NextResponse.json({ error: 'Supabase not configured' }, { status: 500 });
  }

  try {
    const { ids } = await request.json();
    if (!Array.isArray(ids)) {
      return NextResponse.json({ error: 'ids must be an array' }, { status: 400 });
    }

    const unique = Array.from(
      new Set(ids.filter((id: unknown) => typeof id === 'string' && id.trim()))
    ).slice(0, MAX_IDS) as string[];

    if (unique.length === 0) {
      return NextResponse.json({ found: [] });
    }

    const { data, error } = await supabase
      .from('seo_books')
      .select('archive_id, lang, category_slug')
      .in('archive_id', unique);

    if (error) throw error;

    return NextResponse.json({ found: data || [] });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'lookup failed' }, { status: 500 });
  }
}
