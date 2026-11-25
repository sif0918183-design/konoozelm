import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
// Service role key for admin operations (must be set in Vercel environment variables)
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

// Public client for searching and reading. On the server the service key stands
// in when the anon key is absent: a Worker deployment that only carries the
// service key otherwise loses every database route ("Supabase not configured"),
// which is how the sitemap went empty once. The fallback never reaches the
// browser, where the service key is undefined.
const readKey = supabaseAnonKey || (typeof window === 'undefined' ? supabaseServiceKey : '');

export const supabase = supabaseUrl && readKey
  ? createClient(supabaseUrl, readKey)
  : null;

/**
 * Admin client with service role for DDL/Bypass RLS.
 * This should ONLY be used in server-side routes (API routes or Server Actions).
 */
export const supabaseAdmin = supabaseUrl && supabaseServiceKey
  ? createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    })
  : null;

if (process.env.NODE_ENV === 'production' && !supabaseServiceKey && typeof window === 'undefined') {
  console.warn('⚠️ SUPABASE_SERVICE_ROLE_KEY is missing! Admin operations will fail.');
}

// Log search to Supabase
export async function logSearch(
  query: string, 
  resultsCount: number, 
  searchDurationMs?: number
) {
  if (!supabase) {
    console.log('Supabase not configured, skipping log');
    return;
  }

  try {
    const { error } = await supabase
      .from('search_logs')
      .insert({
        query,
        results_count: resultsCount,
        search_duration_ms: searchDurationMs,
        user_agent: typeof window !== 'undefined' ? navigator.userAgent : null,
        created_at: new Date().toISOString(),
      });

    if (error) {
      console.error('Error logging search:', error);
    }
  } catch (error) {
    console.error('Error logging search:', error);
  }
}

// Get search statistics from Supabase
export async function getSearchStats(days: number = 7) {
  if (!supabase) {
    console.log('Supabase not configured');
    return null;
  }

  try {
    const { data, error } = await supabase
      .rpc('get_search_stats', { days });

    if (error) {
      console.error('Error getting search stats:', error);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Error getting search stats:', error);
    return null;
  }
}