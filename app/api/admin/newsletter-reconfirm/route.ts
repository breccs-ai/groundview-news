import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAdminServerSession } from '@/lib/admin-server';
import { sendEmail } from '@/lib/email';
import { NEWSLETTER_FROM, legacyReconfirmationEmail, unsubscribeHeaders } from '@/lib/newsletter-emails';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * One-off "please confirm" email to readers who signed up before the confirmation step existed
 * (rows created before LEGACY_BEFORE that are still unconfirmed).
 *
 * Admin only. SAFE BY DEFAULT: nothing is sent unless the body says { "send": true }.
 *  - { }                          -> dry run, lists who would be emailed
 *  - { "send": true, "emails": [..] } -> sends only to those addresses
 *  - { "send": true }             -> sends to every eligible address
 *
 * Eligible = unconfirmed, created before LEGACY_BEFORE, not on the suppression list, and not
 * already sent this email (reconfirmation_sent_at is null). A send is recorded only when the
 * email service accepts it, so a failure can be retried and a success can never repeat.
 */
const LEGACY_BEFORE = '2026-11-26T00:00:00Z';
const MAX_PER_CALL = 50;

function getServiceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

export async function POST(req: NextRequest) {
  if (!(await isAdminServerSession())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const supabase = getServiceSupabase();
  if (!supabase) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });

  const body = (await req.json().catch(() => ({}))) as { send?: unknown; emails?: unknown };
  const send = body.send === true;
  const only = Array.isArray(body.emails)
    ? new Set(body.emails.filter((e): e is string => typeof e === 'string').map((e) => e.trim().toLowerCase()))
    : null;

  const { data: rows, error } = await supabase
    .from('subscribers')
    .select('id, email, first_name, subscribed_at, reconfirmation_sent_at')
    .eq('confirmed', false)
    .lt('subscribed_at', LEGACY_BEFORE)
    .order('subscribed_at', { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const { data: suppressed, error: suppErr } = await supabase.from('email_suppressions').select('email');
  if (suppErr) return NextResponse.json({ error: suppErr.message }, { status: 400 });
  const blocked = new Set((suppressed || []).map((r) => String(r.email || '').trim().toLowerCase()));

  const results: { email: string; status: string }[] = [];
  let attempted = 0;
  for (const row of rows || []) {
    const email = String(row.email || '').trim().toLowerCase();
    if (!email) continue;
    if (only && !only.has(email)) continue;
    if (blocked.has(email)) {
      results.push({ email, status: 'skipped: on the suppression list' });
      continue;
    }
    if (row.reconfirmation_sent_at) {
      results.push({ email, status: 'skipped: already sent' });
      continue;
    }
    if (!send) {
      results.push({ email, status: 'would send (dry run)' });
      continue;
    }
    if (attempted >= MAX_PER_CALL) {
      results.push({ email, status: 'not attempted: call limit reached' });
      continue;
    }
    attempted++;
    const mail = legacyReconfirmationEmail(email, String(row.first_name || ''), new Date(row.subscribed_at));
    const ok = await sendEmail(email, mail.subject, mail.html, NEWSLETTER_FROM, unsubscribeHeaders(email));
    if (ok) {
      const { error: markErr } = await supabase
        .from('subscribers')
        .update({ reconfirmation_sent_at: new Date().toISOString() })
        .eq('id', row.id);
      results.push({ email, status: markErr ? `sent, but could not record it: ${markErr.message}` : 'sent' });
    } else {
      results.push({ email, status: 'FAILED: the email service did not accept it' });
    }
  }

  return NextResponse.json({
    ok: true,
    dry_run: !send,
    eligible_or_listed: results.length,
    sent: results.filter((r) => r.status === 'sent').length,
    results,
  });
}
