import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAdminServerSession } from '@/lib/admin-server';
import { CONTRIBUTOR_TERMS_VERSION } from '@/lib/contributor-terms';
import { TERMS_ACCEPT_META_KEY } from '@/lib/writer-terms-notice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Admin only. Records (or removes) that a writer accepted the Contributor Terms, for writers who confirmed by
 * replying "I accept" to the email. Body: { journalist_id, accepted: boolean }.
 */
export async function POST(req: NextRequest) {
  if (!(await isAdminServerSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { journalist_id?: unknown; accepted?: unknown };
  const id = typeof body.journalist_id === 'string' ? body.journalist_id : '';
  if (!id || typeof body.accepted !== 'boolean') return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: 'Server misconfigured.' }, { status: 500 });
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  // Only writers: this must not become a way to edit any account's metadata.
  const { data: profile } = await sb
    .from('profiles')
    .select('id')
    .eq('id', id)
    .or('role.eq.journalist,roles.cs.{journalist}')
    .maybeSingle();
  if (!profile) return NextResponse.json({ error: 'Writer not found.' }, { status: 404 });

  const { data: got } = await sb.auth.admin.getUserById(id);
  if (!got?.user) return NextResponse.json({ error: 'Writer not found.' }, { status: 404 });
  const meta = { ...((got.user.user_metadata || {}) as Record<string, unknown>) };
  if (body.accepted) {
    meta[TERMS_ACCEPT_META_KEY] = { version: CONTRIBUTOR_TERMS_VERSION, accepted_at: new Date().toISOString(), via: 'admin' };
  } else {
    delete meta[TERMS_ACCEPT_META_KEY];
  }
  // Setting a key to null removes it from user_metadata.
  const update = body.accepted ? meta : { ...meta, [TERMS_ACCEPT_META_KEY]: null };
  const { error } = await sb.auth.admin.updateUserById(id, { user_metadata: update });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true, accepted: body.accepted });
}
