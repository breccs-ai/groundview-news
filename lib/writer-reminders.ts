import { emailShell, escapeHtml, siteUrl } from '@/lib/email-branding';
import { CONTRIBUTOR_TERMS_VERSION } from '@/lib/contributor-terms';
import { termsAcceptLink } from '@/lib/writer-terms-notice';

/**
 * One-off, admin-triggered reminders to approved writers (POST /api/admin/writers/reminders):
 *   - "terms":   the Contributor Terms were sent but not yet accepted
 *   - "publish": an article was approved but its writer has not pressed Publish
 * Each is account mail about the writer's own work and money, not marketing. The state (so nobody is chased twice
 * in a week) lives in the writer's sign-in account user_metadata.
 */
export const TERMS_REMINDER_META_KEY = 'contributor_terms_reminder';
export const PUBLISH_NUDGE_META_KEY = 'publish_nudges';

/** A reminder is not repeated within this many days. */
export const REMINDER_COOLDOWN_DAYS = 7;
/** An approved article must have waited at least this long before its writer is nudged. */
export const PUBLISH_NUDGE_AFTER_DAYS = 3;

const DAY = 24 * 60 * 60 * 1000;

export function sentRecently(iso: unknown, now: Date, days = REMINDER_COOLDOWN_DAYS): boolean {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  return Number.isFinite(t) && now.getTime() - t < days * DAY;
}

export function termsReminderRecentlySent(meta: Record<string, unknown> | null | undefined, now: Date): boolean {
  const r = (meta && (meta as Record<string, unknown>)[TERMS_REMINDER_META_KEY]) as { version?: string; sent_at?: string } | undefined;
  return Boolean(r && r.version === CONTRIBUTOR_TERMS_VERSION && sentRecently(r.sent_at, now));
}

export function publishNudgeRecentlySent(meta: Record<string, unknown> | null | undefined, articleId: string, now: Date): boolean {
  const all = (meta && (meta as Record<string, unknown>)[PUBLISH_NUDGE_META_KEY]) as Record<string, string> | undefined;
  return Boolean(all && sentRecently(all[articleId], now));
}

export const TERMS_REMINDER_SUBJECT = 'Reminder: please confirm the Ground View News Contributor Terms';

export function termsReminderHtml(args: { name: string; userId: string | null; neverSignedIn: boolean }): string {
  const termsLink = `${siteUrl()}/contributor-terms`;
  const acceptHref = args.userId ? termsAcceptLink(args.userId) : termsLink;
  const signIn = `${siteUrl()}/journalists/login`;
  return emailShell(
    `<p>Hi ${escapeHtml(args.name)},</p>
<p>A short reminder. We asked writers to confirm our Contributor Terms, which set out who owns your work, how you are paid, and the rules. It is now one click: read the terms, press the green button, then confirm on the next page.</p>
<p><a href="${escapeHtml(termsLink)}" style="display:inline-block;padding:10px 18px;background:#0f1f3d;color:#ffffff;text-decoration:none;border-radius:3px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;margin:0 8px 8px 0;">Read the Contributor Terms</a>
<a href="${escapeHtml(acceptHref)}" style="display:inline-block;padding:10px 18px;background:#1f6f3f;color:#ffffff;text-decoration:none;border-radius:3px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;">I accept the Contributor Terms</a></p>
${
  args.neverSignedIn
    ? `<p>We also noticed that you have not signed in to your writer dashboard yet. It is where you submit articles and see your readership and earnings. You can sign in with Google or with your email address: <a href="${escapeHtml(signIn)}">${escapeHtml(signIn)}</a>.</p>`
    : ''
}
<p>If you have a question, or anything in the terms does not work for you, just reply to this email. We would rather talk it through.</p>`,
    { footerExtra: 'You are receiving this because you are an approved writer for Ground View News. It is a reminder about your account, not marketing.' }
  );
}

export const PUBLISH_NUDGE_SUBJECT = 'Your approved article is still waiting for you to publish';

export function publishNudgeHtml(args: { name: string; articleTitle: string; approvedOn: string }): string {
  const dashboard = `${siteUrl()}/journalists/dashboard`;
  return emailShell(
    `<p>Hi ${escapeHtml(args.name)},</p>
<p>Your article <strong>${escapeHtml(args.articleTitle)}</strong> was approved by our editorial team on ${escapeHtml(args.approvedOn)} and is still waiting for you. It goes live the moment you press <strong>Publish Now</strong> in your writer dashboard.</p>
<p><a href="${escapeHtml(dashboard)}" style="display:inline-block;background:#15803d;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:4px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;">Open the dashboard</a></p>
<p>If you would like anything changed first, or you would rather we publish it for you, just reply to this email.</p>`,
    { footerExtra: 'You are receiving this because an article of yours is approved and waiting. It is a reminder about your own work, not marketing.' }
  );
}
