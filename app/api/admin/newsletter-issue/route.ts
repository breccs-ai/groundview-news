import { createHash } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isAdminServerSession } from '@/lib/admin-server';
import { EmailBatchRefused, RESEND_BATCH_LIMIT, sendEmailBatch } from '@/lib/email';
import { ISSUE_ID, issueLinks, ukTechRoboticsBrief } from '@/lib/newsletter-issue-uk-tech-robotics';
import { newsletterRecipients } from '@/lib/newsletter-recipients';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Sends the one-off "UK Tech & Robotics Brief" newsletter issue. It runs on the live site because unsubscribe links
 * are signed with a secret only the live site holds.
 *
 * Admin only. SAFE BY DEFAULT: nothing is sent unless the body asks for it.
 *  - { }                         -> dry run: recipient counts and anything that blocks a send
 *  - { "test": "you@example.com" } -> one copy to that address
 *  - { "send": true }            -> every confirmed subscriber who has not had this issue
 *
 * A full send is refused while any linked page is not live. Readers are recorded in newsletter_issue_sends BEFORE
 * each batch goes out, so two sends at once, or a repeat, can never deliver twice.
 */
const TABLE = 'newsletter_issue_sends';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

async function deadLinks(): Promise<string[]> {
  const checks = issueLinks().map(async (url) => {
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15_000) }).catch(() => null);
    return res?.ok ? null : `Not live (${res?.status ?? 'no answer'}): ${url}`;
  });
  return (await Promise.all(checks)).filter((p): p is string => Boolean(p));
}

export async function POST(req: NextRequest) {
  if (!(await isAdminServerSession())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });

  const body = ((await req.json().catch(() => null)) || {}) as { send?: unknown; test?: unknown };
  const send = body.send === true;
  const isTest = body.test !== undefined;
  const testTo = typeof body.test === 'string' ? body.test.trim().toLowerCase() : '';
  if (isTest && (send || !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(testTo))) {
    return NextResponse.json({ error: 'Give one valid test address, and not together with "send".' }, { status: 400 });
  }
  // Previews and local copies use the live subscriber list but may sign links with another secret.
  if ((send || isTest) && process.env.VERCEL_ENV !== 'production') {
    return NextResponse.json({ error: 'Emails can only be sent from the live site. Nothing was sent.' }, { status: 409 });
  }

  const blockers = await deadLinks();

  if (isTest) {
    try {
      await sendEmailBatch([ukTechRoboticsBrief(testTo, '')], `${ISSUE_ID}/test/${Date.now()}`);
    } catch (e) {
      console.error('[admin/newsletter-issue] test', e);
      return NextResponse.json({ error: 'The email service did not accept the test. See the server log.' }, { status: 502 });
    }
    return NextResponse.json({ ok: true, test_sent_to: testTo, blockers });
  }

  const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  let sent = 0;
  try {
    const { recipients, skippedSuppressed } = await newsletterRecipients(supabase);

    const already = new Set<string>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from(TABLE)
        .select('email_hash')
        .eq('issue_id', ISSUE_ID)
        .order('email_hash')
        .range(from, from + 999);
      if (error) {
        blockers.push(`The ${TABLE} table is not available (${error.message}). Apply its migration first.`);
        break;
      }
      for (const r of data) already.add(String(r.email_hash));
      if (data.length < 1000) break;
    }

    const todo = recipients.filter((r) => !already.has(hash(r.email)));
    const summary = { to_send: todo.length, already_sent: recipients.length - todo.length, skipped_suppressed: skippedSuppressed, blockers };
    if (!send) return NextResponse.json({ ok: true, dry_run: true, ...summary });
    if (blockers.length > 0) return NextResponse.json({ error: 'Blocked. Nothing was sent.', ...summary }, { status: 409 });

    for (let i = 0; i < todo.length; i += RESEND_BATCH_LIMIT) {
      const batch = todo.slice(i, i + RESEND_BATCH_LIMIT);
      const hashes = batch.map((r) => hash(r.email));
      const messages = batch.map((r) => ukTechRoboticsBrief(r.email, r.firstName));

      // All or nothing: if another run already claimed any of these readers, the insert fails and we stop.
      const { error: claimError } = await supabase.from(TABLE).insert(hashes.map((email_hash) => ({ issue_id: ISSUE_ID, email_hash })));
      if (claimError) throw new Error(`Could not record the batch before sending: ${claimError.message}`);
      try {
        await sendEmailBatch(messages, `${ISSUE_ID}/${hash(JSON.stringify(messages))}`);
      } catch (e) {
        // Refused means nobody got it, so let a later run retry. After anything less certain (a dropped
        // connection, a server error) the claim stays: missing one issue is better than getting it twice.
        if (e instanceof EmailBatchRefused) {
          const { error } = await supabase.from(TABLE).delete().eq('issue_id', ISSUE_ID).in('email_hash', hashes);
          if (error) console.error('[admin/newsletter-issue] could not release a refused batch', error.message);
        }
        throw e;
      }
      sent += batch.length;
      if (sent < todo.length) await new Promise((resolve) => setTimeout(resolve, 600)); // stay under Resend's rate limit
    }
    return NextResponse.json({ ok: true, sent, already_sent: summary.already_sent, skipped_suppressed: skippedSuppressed });
  } catch (e) {
    console.error('[admin/newsletter-issue]', e);
    return NextResponse.json(
      { error: send ? 'Stopped by an error. Check the server log and the Resend dashboard before trying again.' : 'Could not check the issue. See the server log.', sent },
      { status: 500 }
    );
  }
}
