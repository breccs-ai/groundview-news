import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { CONTRIBUTOR_TERMS_VERSION } from '@/lib/contributor-terms';
import { TERMS_ACCEPT_META_KEY, verifyTermsAcceptToken } from '@/lib/writer-terms-notice';
import { siteUrl } from '@/lib/email-branding';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * A writer pressing "I accept" on the page their email links to. It is a POST on purpose: mail scanners open every
 * link in an email, and must not be able to record an acceptance just by looking. The token is tied to the writer
 * and to this version of the terms, and only writer accounts can be recorded.
 */
function back(result: string) {
  return NextResponse.redirect(`${siteUrl()}/contributor-terms/accept?done=${encodeURIComponent(result)}`, 303);
}

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const userId = String(form?.get('u') || '');
  const token = String(form?.get('t') || '');
  if (!userId || !verifyTermsAcceptToken(userId, token)) return back('invalid');

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return back('error');
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: profile } = await sb
    .from('profiles')
    .select('id')
    .eq('id', userId)
    .or('role.eq.journalist,roles.cs.{journalist}')
    .maybeSingle();
  if (!profile) return back('invalid');

  const { data: got } = await sb.auth.admin.getUserById(userId);
  if (!got?.user) return back('invalid');
  const meta = (got.user.user_metadata || {}) as Record<string, unknown>;
  const { error } = await sb.auth.admin.updateUserById(userId, {
    user_metadata: {
      ...meta,
      [TERMS_ACCEPT_META_KEY]: { version: CONTRIBUTOR_TERMS_VERSION, accepted_at: new Date().toISOString(), via: 'email' },
    },
  });
  return back(error ? 'error' : 'accepted');
}
