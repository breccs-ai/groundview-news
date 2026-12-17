import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAdminServerSession } from '@/lib/admin-server';
import { sendEmail } from '@/lib/email';
import { WRITER_EMAIL_FROM } from '@/lib/writer-emails';
import { parseExcludedIds } from '@/lib/writer-pool';
import { CONTRIBUTOR_TERMS_VERSION } from '@/lib/contributor-terms';
import { greetingName, termsAcceptanceFrom, termsNoticeAlreadySent } from '@/lib/writer-terms-notice';
import {
  PUBLISH_NUDGE_AFTER_DAYS,
  PUBLISH_NUDGE_META_KEY,
  PUBLISH_NUDGE_SUBJECT,
  TERMS_REMINDER_META_KEY,
  TERMS_REMINDER_SUBJECT,
  publishNudgeHtml,
  publishNudgeRecentlySent,
  termsReminderHtml,
  termsReminderRecentlySent,
} from '@/lib/writer-reminders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Admin only. Reminders to approved writers.
 *   { kind: "terms" | "publish", dry_run?: boolean, emails?: string[] }
 *
 * terms:   writers who were sent the Contributor Terms notice and have not accepted (one reminder per 7 days).
 *          A writer who has never signed in also gets a pointer to the sign-in page.
 * publish: writers with an article that has been approved for at least 3 days and is not yet published
 *          (one nudge per article per 7 days).
 * A writer is marked only after the email was accepted for delivery, so a failed send can simply be repeated.
 * The staff byline is never emailed. A copy of each send goes to the company inbox as a record.
 */
type Recipient = { id: string; email: string; name: string; meta: Record<string, unknown>; extra: Record<string, unknown> };

export async function POST(req: NextRequest) {
  if (!(await isAdminServerSession())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { kind?: unknown; dry_run?: unknown; emails?: unknown };
  const kind = body.kind === 'terms' || body.kind === 'publish' ? body.kind : null;
  if (!kind) return NextResponse.json({ error: 'kind must be "terms" or "publish".' }, { status: 400 });
  const dryRun = body.dry_run === true;
  const only = Array.isArray(body.emails) ? new Set(body.emails.map((e) => String(e).trim().toLowerCase())) : null;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: 'Server misconfigured.' }, { status: 500 });
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const now = new Date();

  const { data: exRow } = await sb.from('site_settings').select('value').eq('key', 'writer_pool_excluded_profile_ids').maybeSingle();
  const excluded = parseExcludedIds((exRow as { value?: unknown } | null)?.value);

  const { data: writers, error } = await sb
    .from('profiles')
    .select('id, email, full_name, pen_name')
    .eq('subscription_status', 'active')
    .or('role.eq.journalist,roles.cs.{journalist}')
    .order('created_at', { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  type W = { id: string; email: string | null; full_name: string | null; pen_name: string | null };
  const recipients: Recipient[] = [];
  const skipped: string[] = [];

  if (kind === 'terms') {
    for (const w of (writers ?? []) as W[]) {
      if (!w.email || excluded.has(String(w.id).toLowerCase())) continue;
      if (only && !only.has(w.email.toLowerCase())) continue;
      const { data: got } = await sb.auth.admin.getUserById(w.id);
      const meta = (got?.user?.user_metadata || {}) as Record<string, unknown>;
      if (termsAcceptanceFrom(meta) || !termsNoticeAlreadySent(meta) || termsReminderRecentlySent(meta, now)) {
        skipped.push(w.email);
        continue;
      }
      recipients.push({
        id: w.id,
        email: w.email,
        name: greetingName(w.full_name),
        meta,
        extra: { neverSignedIn: !got?.user?.last_sign_in_at },
      });
    }
  } else {
    const cutoff = new Date(now.getTime() - PUBLISH_NUDGE_AFTER_DAYS * 86400000).toISOString();
    const { data: waiting } = await sb
      .from('articles')
      .select('id, title, author_id, updated_at')
      .eq('status', 'approved_pending_publish')
      .lt('updated_at', cutoff);
    const byId = new Map(((writers ?? []) as W[]).map((w) => [w.id, w]));
    for (const a of (waiting ?? []) as Array<{ id: string; title: string; author_id: string | null; updated_at: string }>) {
      const w = a.author_id ? byId.get(a.author_id) : undefined;
      if (!w || !w.email || excluded.has(String(w.id).toLowerCase())) continue;
      if (only && !only.has(w.email.toLowerCase())) continue;
      const { data: got } = await sb.auth.admin.getUserById(w.id);
      const meta = (got?.user?.user_metadata || {}) as Record<string, unknown>;
      if (publishNudgeRecentlySent(meta, a.id, now)) {
        skipped.push(`${w.email}: ${a.title}`);
        continue;
      }
      recipients.push({
        id: w.id,
        email: w.email,
        name: greetingName(w.full_name),
        meta,
        extra: { articleId: a.id, articleTitle: a.title, approvedOn: new Date(a.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) },
      });
    }
  }

  const list = recipients.map((r) => ({
    name: r.name,
    email: r.email,
    detail: kind === 'publish' ? String(r.extra.articleTitle) : r.extra.neverSignedIn ? 'has never signed in' : '',
  }));
  if (dryRun) return NextResponse.json({ ok: true, dry_run: true, kind, would_send: list, skipped });

  const sent: string[] = [];
  const failed: string[] = [];
  let sample: { subject: string; html: string } | null = null;
  for (const r of recipients) {
    const mail =
      kind === 'terms'
        ? { subject: TERMS_REMINDER_SUBJECT, html: termsReminderHtml({ name: r.name, userId: r.id, neverSignedIn: Boolean(r.extra.neverSignedIn) }) }
        : {
            subject: PUBLISH_NUDGE_SUBJECT,
            html: publishNudgeHtml({ name: r.name, articleTitle: String(r.extra.articleTitle), approvedOn: String(r.extra.approvedOn) }),
          };
    const ok = await sendEmail(r.email, mail.subject, mail.html, WRITER_EMAIL_FROM);
    if (!ok) {
      failed.push(r.email);
      continue;
    }
    sample = sample || mail;
    const stamp = now.toISOString();
    const meta =
      kind === 'terms'
        ? { ...r.meta, [TERMS_REMINDER_META_KEY]: { version: CONTRIBUTOR_TERMS_VERSION, sent_at: stamp } }
        : {
            ...r.meta,
            [PUBLISH_NUDGE_META_KEY]: { ...(((r.meta as Record<string, unknown>)[PUBLISH_NUDGE_META_KEY] as Record<string, string>) || {}), [String(r.extra.articleId)]: stamp },
          };
    await sb.auth.admin.updateUserById(r.id, { user_metadata: meta });
    sent.push(r.email);
  }
  if (sent.length > 0 && sample) {
    await sendEmail(
      'info@groundviewnews.com',
      `Copy: ${sample.subject} (sent to ${sent.length} writer${sent.length === 1 ? '' : 's'})`,
      sample.html,
      WRITER_EMAIL_FROM
    );
  }
  return NextResponse.json({ ok: failed.length === 0, kind, sent, failed, skipped });
}
