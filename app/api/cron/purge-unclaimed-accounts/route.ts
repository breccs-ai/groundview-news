import { NextRequest, NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { sendEmail } from '@/lib/email';
import {
  UNCLAIMED_META_KEY,
  UNCLAIMED_NOTICE_SUBJECT,
  decideUnclaimed,
  noticeMeta,
  unclaimedNoticeHtml,
  unclaimedRunSummaryHtml,
} from '@/lib/unclaimed-accounts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Daily clean-up of sign-in accounts that never got a profile (rules in lib/unclaimed-accounts.ts).
 *
 *   - older than 7 days with no profile: ONE plain notice goes to the address (delete / keep / do nothing)
 *   - no response within 30 days of the notice: the account is deleted
 *   - signing in again or pressing "keep" counts as a response
 *   - an account WITH a profile is never touched
 *
 * Auth: Bearer CRON_SECRET, as for the other cron routes.
 *   ?dry_run=1   report what would happen, send and delete nothing
 */
const MAX_NOTICES_PER_RUN = 60;
const MAX_DELETES_PER_RUN = 60;

type AdminUser = {
  id: string;
  email?: string;
  created_at: string;
  last_sign_in_at?: string;
  user_metadata?: Record<string, unknown>;
};

async function allUsers(sb: SupabaseClient): Promise<AdminUser[]> {
  const out: AdminUser[] = [];
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    out.push(...(data.users as unknown as AdminUser[]));
    if (data.users.length < 1000) break;
  }
  return out;
}

async function profileIds(sb: SupabaseClient): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await sb.from('profiles').select('id').range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data || []) ids.add(String((r as { id: string }).id));
    if (!data || data.length < 1000) break;
  }
  return ids;
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}` && process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
  const sb = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const dryRun = req.nextUrl.searchParams.get('dry_run') === '1';
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim() || 'info@groundviewnews.com';
  const now = new Date();

  try {
    const [users, withProfile] = await Promise.all([allUsers(sb), profileIds(sb)]);
    const notified: string[] = [];
    const deleted: string[] = [];
    const responded: string[] = [];
    let waiting = 0;
    let wouldNotify = 0;
    let wouldDelete = 0;

    for (const u of users) {
      const decision = decideUnclaimed(
        { hasProfile: withProfile.has(u.id), createdAt: u.created_at, lastSignInAt: u.last_sign_in_at, meta: u.user_metadata },
        now
      );
      const label = u.email || u.id;
      const meta = (u.user_metadata || {}) as Record<string, unknown>;

      if (decision === 'wait') {
        if (!withProfile.has(u.id)) waiting++;
        continue;
      }
      if (decision === 'skip') continue;

      if (decision === 'responded') {
        responded.push(label);
        if (!dryRun) {
          await sb.auth.admin.updateUserById(u.id, {
            user_metadata: { ...meta, [UNCLAIMED_META_KEY]: { ...noticeMeta(meta), responded_at: now.toISOString(), responded_via: 'sign-in' } },
          });
        }
        continue;
      }

      if (decision === 'notify') {
        wouldNotify++;
        if (dryRun || notified.length >= MAX_NOTICES_PER_RUN || !u.email) continue;
        const ok = await sendEmail(u.email, UNCLAIMED_NOTICE_SUBJECT, unclaimedNoticeHtml({ userId: u.id, email: u.email, createdAt: u.created_at, sentAt: now }));
        if (!ok) continue; // not stamped, so tomorrow's run tries again
        await sb.auth.admin.updateUserById(u.id, {
          user_metadata: { ...meta, [UNCLAIMED_META_KEY]: { ...noticeMeta(meta), sent_at: now.toISOString() } },
        });
        notified.push(label);
        continue;
      }

      if (decision === 'delete') {
        wouldDelete++;
        if (dryRun || deleted.length >= MAX_DELETES_PER_RUN) continue;
        // Last look before an irreversible step: the account must still have no profile.
        const { data: prof } = await sb.from('profiles').select('id').eq('id', u.id).maybeSingle();
        if (prof) continue;
        const { error } = await sb.auth.admin.deleteUser(u.id);
        if (error) console.error('[purge-unclaimed-accounts] delete failed', u.id, error.message);
        else deleted.push(label);
      }
    }

    const summary = { ok: true, dry_run: dryRun, accounts: users.length, notified: notified.length, deleted: deleted.length, responded: responded.length, waiting, would_notify: wouldNotify, would_delete: wouldDelete };
    if (!dryRun && (notified.length || deleted.length || responded.length)) {
      await sendEmail(adminEmail, `Unclaimed accounts: ${notified.length} notified, ${deleted.length} deleted`, unclaimedRunSummaryHtml({ notified, deleted, responded, waiting }));
    }
    console.log('[purge-unclaimed-accounts]', JSON.stringify(summary));
    return NextResponse.json(summary);
  } catch (e) {
    console.error('[purge-unclaimed-accounts] failed', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'Clean-up failed' }, { status: 500 });
  }
}
