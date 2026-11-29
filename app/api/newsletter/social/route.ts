import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendEmail } from '@/lib/email';
import { NEWSLETTER_FROM, newsletterWelcomeEmail, unsubscribeHeaders } from '@/lib/newsletter-emails';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * "Continue with Google" for the newsletter. The browser signs the reader in with Google through
 * Supabase and sends us the resulting access token. Google has already verified the email
 * address, so no confirmation email is needed; the reader's click on a button that states they
 * are subscribing is the consent, and we record it (source, time, wording).
 *
 * Google sign-in is used only to prove the address. Once the subscription is recorded, the
 * temporary sign-in record is deleted (unless that person already has a writer or advertiser
 * profile), so readers never accumulate accounts and nothing here can collide with writer or
 * advertiser registration.
 */
const CONSENT_TEXT =
  'google_button_v1: By continuing with Google you agree to receive the Ground View News weekly newsletter. You can unsubscribe at any time.';

export async function POST(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });

  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return NextResponse.json({ error: 'Sign in with Google first.' }, { status: 401 });

  const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error: userErr } = await supabase.auth.getUser(token);
  const user = data?.user;
  if (userErr || !user) return NextResponse.json({ error: 'Your sign-in expired. Please try again.' }, { status: 401 });

  // Only a Google sign-in with a verified address may subscribe this way.
  const provider = String((user.app_metadata as { provider?: unknown } | undefined)?.provider || '');
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const verified = meta.email_verified === true || Boolean(user.email_confirmed_at);
  const email = String(user.email || '').trim().toLowerCase();
  if (provider !== 'google' || !verified || !email) {
    return NextResponse.json({ error: 'This sign-in cannot be used to subscribe.' }, { status: 403 });
  }

  const fullName = String(meta.full_name || meta.name || '').trim();
  const firstName = String(meta.given_name || fullName.split(' ')[0] || '').trim().slice(0, 100);
  const lastName = String(meta.family_name || fullName.split(' ').slice(1).join(' ') || '').trim().slice(0, 100);

  let result: 'subscribed' | 'already_subscribed' | 'cannot_subscribe' = 'subscribed';
  try {
    // An address that bounced or complained is never re-added; an earlier newsletter unsubscribe
    // is lifted, because this is a fresh, explicit opt-in.
    const { data: suppression } = await supabase
      .from('email_suppressions')
      .select('id, reason, source')
      .eq('email', email)
      .maybeSingle();
    if (suppression && suppression.reason !== 'unsubscribed') {
      result = 'cannot_subscribe';
    } else {
      if (suppression && suppression.reason === 'unsubscribed' && suppression.source === 'newsletter') {
        await supabase.from('email_suppressions').delete().eq('id', suppression.id);
      } else if (suppression) {
        // An unsubscribe from something other than this newsletter is not ours to lift.
        result = 'cannot_subscribe';
      }
    }

    if (result === 'subscribed') {
      const { data: existing } = await supabase
        .from('subscribers')
        .select('id, confirmed')
        .eq('email', email)
        .maybeSingle();
      const consent = { consent_source: 'google', consented_at: new Date().toISOString(), consent_text: CONSENT_TEXT };
      if (existing?.confirmed) {
        result = 'already_subscribed';
      } else if (existing) {
        const { error } = await supabase
          .from('subscribers')
          .update({ confirmed: true, unsubscribed_at: null, ...consent })
          .eq('id', existing.id);
        if (error) throw new Error(error.message);
      } else {
        const { error } = await supabase
          .from('subscribers')
          .insert({ email, first_name: firstName, last_name: lastName, confirmed: true, ...consent });
        if (error) throw new Error(error.message);
      }
    }
  } catch (e) {
    console.error('[newsletter/social] could not record subscription:', e);
    return NextResponse.json({ error: 'Something went wrong. Please try again, or use the email form.' }, { status: 500 });
  }

  // Tidy up: the Google sign-in was only a way to prove the address.
  try {
    const { data: profile } = await supabase.from('profiles').select('id').eq('id', user.id).maybeSingle();
    if (!profile) await supabase.auth.admin.deleteUser(user.id);
  } catch (e) {
    console.error('[newsletter/social] could not remove the temporary sign-in record:', e);
  }

  if (result === 'subscribed') {
    const welcome = newsletterWelcomeEmail(email, firstName);
    await sendEmail(email, welcome.subject, welcome.html, NEWSLETTER_FROM, unsubscribeHeaders(email));
  }

  return NextResponse.json({ ok: result !== 'cannot_subscribe', status: result });
}
