import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { UNCLAIMED_META_KEY, noticeMeta, verifyNoticeToken } from '@/lib/unclaimed-accounts';
import { siteUrl } from '@/lib/email-branding';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * The answer to the one-off notice about an account that never got a profile.
 *
 * It is a POST on purpose. The email links open a page with a button; only pressing the button sends this request.
 * Corporate mail scanners open every link in an email automatically, and they must not be able to delete or
 * "keep" anything just by looking.
 *
 * The token is tied to the account and the action. An account that has a profile is never changed here.
 */
function back(result: string, status = 303) {
  return NextResponse.redirect(`${siteUrl()}/account-notice?done=${encodeURIComponent(result)}`, status);
}

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const userId = String(form?.get('u') || '');
  const action = String(form?.get('a') || '');
  const token = String(form?.get('t') || '');
  if (!userId || !verifyNoticeToken(userId, action, token)) return back('invalid');

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return back('error');
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: got } = await sb.auth.admin.getUserById(userId);
  const user = got?.user;
  if (!user) return back(action === 'delete' ? 'deleted' : 'gone');

  const { data: profile } = await sb.from('profiles').select('id').eq('id', userId).maybeSingle();
  if (profile) return back('in-use');

  if (action === 'delete') {
    const { error } = await sb.auth.admin.deleteUser(userId);
    return back(error ? 'error' : 'deleted');
  }

  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const { error } = await sb.auth.admin.updateUserById(userId, {
    user_metadata: {
      ...meta,
      [UNCLAIMED_META_KEY]: { ...noticeMeta(meta), responded_at: new Date().toISOString(), responded_via: 'keep-link' },
    },
  });
  return back(error ? 'error' : 'kept');
}
