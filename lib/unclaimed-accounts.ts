import { signUnsubscribeToken, verifyUnsubscribeToken } from '@/lib/unsubscribe-token';
import { emailShell, escapeHtml, siteUrl } from '@/lib/email-branding';

/**
 * Sign-in accounts that never got a profile ("unclaimed" accounts).
 *
 * Why this exists: on 2026-09 scripted sign-ups created over a hundred accounts with other people's email
 * addresses, confirmed instantly and with no email ever sent. Nobody had to prove they owned the address, and
 * none of the accounts ever got a profile. This module is the clean-up rule that keeps them from piling up:
 *
 *   1. An account with no profile that is older than GRACE_DAYS gets ONE plain notice (no marketing): an account
 *      was created with your address; delete it now, keep it, or do nothing.
 *   2. If nothing happens within HOLD_DAYS of the notice, the account is deleted automatically.
 *   3. Signing in again, or pressing "keep", counts as a response and the account is left alone.
 *
 * An account that has a profile is never touched. The state lives in the account's user_metadata
 * (unclaimed_notice) so no database change is needed.
 */

export const UNCLAIMED_GRACE_DAYS = 7;
export const UNCLAIMED_HOLD_DAYS = 30;
export const UNCLAIMED_META_KEY = 'unclaimed_notice';

const DAY = 24 * 60 * 60 * 1000;

export type UnclaimedNoticeMeta = { sent_at?: string; responded_at?: string; responded_via?: string };

export type UnclaimedCandidate = {
  hasProfile: boolean;
  createdAt: string | null | undefined;
  lastSignInAt?: string | null;
  meta?: Record<string, unknown> | null;
};

export type UnclaimedDecision = 'skip' | 'wait' | 'notify' | 'delete' | 'responded';

export function noticeMeta(meta: Record<string, unknown> | null | undefined): UnclaimedNoticeMeta {
  const raw = meta && typeof meta === 'object' ? (meta as Record<string, unknown>)[UNCLAIMED_META_KEY] : null;
  return raw && typeof raw === 'object' ? (raw as UnclaimedNoticeMeta) : {};
}

function ts(value: string | null | undefined): number | null {
  if (!value) return null;
  const n = Date.parse(value);
  return Number.isFinite(n) ? n : null;
}

/** What to do with one sign-in account, given what we know about it. Pure, so it can be tested. */
export function decideUnclaimed(c: UnclaimedCandidate, now: Date): UnclaimedDecision {
  if (c.hasProfile) return 'skip';
  const notice = noticeMeta(c.meta);
  if (ts(notice.responded_at) !== null) return 'skip';

  const sent = ts(notice.sent_at);
  if (sent !== null) {
    const signedIn = ts(c.lastSignInAt);
    if (signedIn !== null && signedIn > sent) return 'responded';
    return now.getTime() - sent >= UNCLAIMED_HOLD_DAYS * DAY ? 'delete' : 'wait';
  }

  const created = ts(c.createdAt);
  if (created === null) return 'wait';
  return now.getTime() - created >= UNCLAIMED_GRACE_DAYS * DAY ? 'notify' : 'wait';
}

export type NoticeAction = 'keep' | 'delete';

/** Tokens are tied to both the account and the action, so a "keep" link can never be used to delete or the reverse. */
export function noticeToken(userId: string, action: NoticeAction): string {
  return signUnsubscribeToken(`unclaimed:${action}:${userId}`);
}

export function verifyNoticeToken(userId: string, action: string, token: string): action is NoticeAction {
  if (action !== 'keep' && action !== 'delete') return false;
  return verifyUnsubscribeToken(`unclaimed:${action}:${userId}`, token);
}

export function noticeLink(userId: string, action: NoticeAction): string {
  return `${siteUrl()}/account-notice?u=${encodeURIComponent(userId)}&a=${action}&t=${noticeToken(userId, action)}`;
}

function formatDate(d: Date): string {
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export const UNCLAIMED_NOTICE_SUBJECT = 'An account was created with this email address on Ground View News';

/**
 * The notice itself. It is a notice about the recipient's own data, not marketing: it asks for nothing, promotes
 * nothing, and carries a one-click way to remove the account.
 */
export function unclaimedNoticeHtml(args: { userId: string; email: string; createdAt: string; sentAt: Date }): string {
  const deleteOn = new Date(args.sentAt.getTime() + UNCLAIMED_HOLD_DAYS * DAY);
  const created = ts(args.createdAt);
  const when = created !== null ? formatDate(new Date(created)) : 'a while ago';
  const button = (href: string, label: string, bg: string, fg: string) =>
    `<a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 18px;margin:4px 8px 4px 0;background:${bg};color:${fg};text-decoration:none;border-radius:3px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;">${label}</a>`;
  return emailShell(
    `<p>Hello,</p>
<p>On <strong>${escapeHtml(when)}</strong>, a sign-in account was created on Ground View News using this email address (<strong>${escapeHtml(args.email)}</strong>). It was never completed: no profile was ever set up, and we did not email you at the time.</p>
<p>We do not know who created it, and it may not have been you. We are writing so that you can decide what happens to it.</p>
<p><strong>If this was not you,</strong> you can remove the account now:</p>
<p>${button(noticeLink(args.userId, 'delete'), 'Delete this account', '#0f1f3d', '#ffffff')}</p>
<p><strong>If it was you and you want to keep it,</strong> let us know:</p>
<p>${button(noticeLink(args.userId, 'keep'), 'Keep this account', '#f1efe8', '#0f1f3d')}</p>
<p>If you do nothing, we will delete the account automatically on <strong>${escapeHtml(formatDate(deleteOn))}</strong>. All we hold for it is your email address and a password you may never have set.</p>
<p style="font-size:13px;color:#666;">This is the only message we will send about this account. It is not a newsletter and you have not been added to any mailing list.</p>`,
    { footerExtra: 'You are receiving this one-off notice because an account was created with your email address.' }
  );
}

/** A short summary for the owner's inbox after a run, so deletions leave a record. */
export function unclaimedRunSummaryHtml(args: { notified: string[]; deleted: string[]; responded: string[]; waiting: number }): string {
  const list = (items: string[]) =>
    items.length ? `<ul>${items.map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>` : '<p>None.</p>';
  return emailShell(
    `<p>The daily clean-up of sign-in accounts that never got a profile ran.</p>
<p><strong>Notices sent (${args.notified.length}):</strong></p>${list(args.notified)}
<p><strong>Deleted after ${UNCLAIMED_HOLD_DAYS} days with no response (${args.deleted.length}):</strong></p>${list(args.deleted)}
<p><strong>Answered by signing in again (${args.responded.length}):</strong></p>${list(args.responded)}
<p>Still waiting for a response: ${args.waiting}.</p>`
  );
}
