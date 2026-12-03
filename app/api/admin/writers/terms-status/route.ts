import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAdminServerSession } from '@/lib/admin-server';
import { parseExcludedIds } from '@/lib/writer-pool';
import { TERMS_NOTICE_META_KEY, termsAcceptanceFrom, type TermsNoticeMeta } from '@/lib/writer-terms-notice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Admin only. Approved writers with whether the Contributor Terms notice was sent and whether they accepted. */
export async function GET() {
  if (!(await isAdminServerSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: 'Server misconfigured.' }, { status: 500 });
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: exRow } = await sb.from('site_settings').select('value').eq('key', 'writer_pool_excluded_profile_ids').maybeSingle();
  const excluded = parseExcludedIds((exRow as { value?: unknown } | null)?.value);

  const { data, error } = await sb
    .from('profiles')
    .select('id, email, full_name, pen_name')
    .eq('subscription_status', 'active')
    .or('role.eq.journalist,roles.cs.{journalist}')
    .order('created_at', { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const rows = [];
  for (const w of (data ?? []) as Array<{ id: string; email: string | null; full_name: string | null; pen_name: string | null }>) {
    if (excluded.has(String(w.id).toLowerCase())) continue;
    const { data: got } = await sb.auth.admin.getUserById(w.id);
    const meta = (got?.user?.user_metadata || {}) as Record<string, unknown>;
    const notice = meta[TERMS_NOTICE_META_KEY] as TermsNoticeMeta | undefined;
    rows.push({
      id: w.id,
      name: w.pen_name || w.full_name || w.email,
      email: w.email,
      notice_sent_at: notice?.sent_at ?? null,
      acceptance: termsAcceptanceFrom(meta),
    });
  }
  return NextResponse.json({ rows });
}
