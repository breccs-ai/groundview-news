import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAdminServerSession } from '@/lib/admin-server';
import { sendEmail } from '@/lib/email';
import { WRITER_EMAIL_FROM } from '@/lib/writer-emails';
import { parseExcludedIds } from '@/lib/writer-pool';
import { CONTRIBUTOR_TERMS_VERSION } from '@/lib/contributor-terms';
import {
  TERMS_NOTICE_META_KEY,
  TERMS_NOTICE_SUBJECT,
  greetingName,
  termsNoticeAlreadySent,
  termsNoticeHtml,
} from '@/lib/writer-terms-notice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Admin only. Emails the Contributor Terms notice to approved writers who joined before the terms existed.
 *
 *   { dry_run: true }          list who would receive it, send nothing
 *   { emails: ["a@b.com"] }    limit to these addresses (still only approved writers)
 *
 * Skips anyone already sent this version of the terms, and the staff byline listed in writer_pool_excluded_profile_ids.
 * A writer is marked as sent only after the email was accepted for delivery, so a failed send can simply be repeated.
 * One copy goes to the company inbox as a record.
 */
export async function POST(req: NextRequest) {
  if (!(await isAdminServerSession())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = (await req.json().catch(() => ({}))) as { dry_run?: unknown; emails?: unknown };
  const dryRun = body.dry_run === true;
  const only = Array.isArray(body.emails) ? new Set(body.emails.map((e) => String(e).trim().toLowerCase())) : null;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: 'Server misconfigured.' }, { status: 500 });
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: exRow } = await sb.from('site_settings').select('value').eq('key', 'writer_pool_excluded_profile_ids').maybeSingle();
  const excluded = parseExcludedIds((exRow as { value?: unknown } | null)?.value);

  const { data: writers, error } = await sb
    .from('profiles')
    .select('id, email, full_name, pen_name')
    .eq('subscription_status', 'active')
    .or('role.eq.journalist,roles.cs.{journalist}')
    .order('created_at', { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  type Row = { id: string; email: string | null; full_name: string | null; pen_name: string | null };
  const recipients: Array<Row & { meta: Record<string, unknown> }> = [];
  const alreadySent: string[] = [];
  for (const w of (writers ?? []) as Row[]) {
    if (!w.email || excluded.has(String(w.id).toLowerCase())) continue;
    if (only && !only.has(w.email.toLowerCase())) continue;
    const { data: got } = await sb.auth.admin.getUserById(w.id);
    const meta = ((got?.user?.user_metadata || {}) as Record<string, unknown>);
    if (termsNoticeAlreadySent(meta)) {
      alreadySent.push(w.email);
      continue;
    }
    recipients.push({ ...w, meta });
  }

  const list = recipients.map((r) => ({ name: r.pen_name || r.full_name || r.email, email: r.email }));
  if (dryRun) return NextResponse.json({ ok: true, dry_run: true, would_send: list, already_sent: alreadySent });

  const sent: string[] = [];
  const failed: string[] = [];
  for (const r of recipients) {
    const ok = await sendEmail(r.email as string, TERMS_NOTICE_SUBJECT, termsNoticeHtml(greetingName(r.full_name), r.id), WRITER_EMAIL_FROM);
    if (!ok) {
      failed.push(r.email as string);
      continue;
    }
    await sb.auth.admin.updateUserById(r.id, {
      user_metadata: { ...r.meta, [TERMS_NOTICE_META_KEY]: { version: CONTRIBUTOR_TERMS_VERSION, sent_at: new Date().toISOString() } },
    });
    sent.push(r.email as string);
  }

  if (sent.length > 0) {
    await sendEmail(
      'info@groundviewnews.com',
      `Copy: ${TERMS_NOTICE_SUBJECT} (sent to ${sent.length} writer${sent.length === 1 ? '' : 's'})`,
      termsNoticeHtml('(writer)'),
      WRITER_EMAIL_FROM
    );
  }
  return NextResponse.json({ ok: failed.length === 0, sent, failed, already_sent: alreadySent });
}
