import { NextResponse } from 'next/server';
import { checkAuth } from '@/lib/admin-auth';
import { supabaseAdmin, supabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!checkAuth()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const client = supabaseAdmin || supabase;
  if (!client) {
    return NextResponse.json({ messages: [] });
  }

  try {
    const { data: messages, error } = await client
      .from('donor_messages')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching donor messages:', error);
      // Graceful fallback if table is not yet created on Supabase
      return NextResponse.json({ messages: [], error: error.message });
    }

    return NextResponse.json({ messages: messages || [] });
  } catch (err: any) {
    console.error('Error in GET /api/admin/donations/messages:', err);
    return NextResponse.json({ messages: [], error: err.message || 'Server error' });
  }
}
