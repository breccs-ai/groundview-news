import { emailShell, escapeHtml, siteUrl } from '@/lib/email-branding';
import { signUnsubscribeToken, verifyUnsubscribeToken } from '@/lib/unsubscribe-token';
import { CONTRIBUTOR_MINIMUM_PAYMENT_GBP, CONTRIBUTOR_TERMS_VERSION } from '@/lib/contributor-terms';

/**
 * The one-off email asking writers who joined BEFORE the Contributor Terms existed to read and confirm them.
 * New applicants accept the terms in the application form; existing writers are asked by email and reply
 * "I accept". Sent from the admin Journalists page (POST /api/admin/writers/terms-notice).
 *
 * The state lives in the writer's sign-in account (user_metadata.contributor_terms_notice) so nobody is emailed twice
 * for the same version of the terms.
 */
export const TERMS_NOTICE_META_KEY = 'contributor_terms_notice';

export type TermsNoticeMeta = { version?: string; sent_at?: string };

export function termsNoticeAlreadySent(meta: Record<string, unknown> | null | undefined): boolean {
  const n = (meta && (meta as Record<string, unknown>)[TERMS_NOTICE_META_KEY]) as TermsNoticeMeta | undefined;
  return Boolean(n && n.version === CONTRIBUTOR_TERMS_VERSION && n.sent_at);
}

const TITLES = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'prof', 'professor', 'sir', 'rev']);

/** "Takudzwa" -> "Takudzwa"; "Michael Maburutse" -> "Michael"; "DR WAODE" -> "Dr Waode"; empty -> "there". */
export function greetingName(fullName: string | null | undefined): string {
  const raw = String(fullName || '').trim();
  if (!raw) return 'there';
  const tidy = (w: string) => (w === w.toUpperCase() && w.length > 1 ? w[0] + w.slice(1).toLowerCase() : w);
  const words = raw.split(/\s+/).map(tidy);
  return TITLES.has(words[0].toLowerCase().replace(/\.$/, '')) && words.length > 1 ? words.slice(0, 2).join(' ') : words[0];
}

/**
 * Where a writer's acceptance of the Contributor Terms is kept: user_metadata.contributor_terms.
 * New applicants get it automatically from the application form; for writers who joined earlier the admin ticks the box
 * on the Journalists page after their "I accept" reply.
 */
export const TERMS_ACCEPT_META_KEY = 'contributor_terms';

export type TermsAcceptance = { version: string; accepted_at: string; via: 'application' | 'admin' | 'email' };

export function termsAcceptanceFrom(meta: Record<string, unknown> | null | undefined): TermsAcceptance | null {
  const raw = (meta && (meta as Record<string, unknown>)[TERMS_ACCEPT_META_KEY]) as Partial<TermsAcceptance> | undefined;
  if (!raw || typeof raw !== 'object' || !raw.accepted_at) return null;
  return { version: String(raw.version || ''), accepted_at: String(raw.accepted_at), via: raw.via === 'admin' ? 'admin' : raw.via === 'email' ? 'email' : 'application' };
}

/** The "I accept" button in the email: a link tied to this writer and this version of the terms. */
export function termsAcceptToken(userId: string): string {
  return signUnsubscribeToken(`terms-accept:${CONTRIBUTOR_TERMS_VERSION}:${userId}`);
}
export function verifyTermsAcceptToken(userId: string, token: string): boolean {
  return verifyUnsubscribeToken(`terms-accept:${CONTRIBUTOR_TERMS_VERSION}:${userId}`, token);
}
export function termsAcceptLink(userId: string): string {
  return `${siteUrl()}/contributor-terms/accept?u=${encodeURIComponent(userId)}&t=${termsAcceptToken(userId)}`;
}

export const TERMS_NOTICE_SUBJECT = 'Ground View News: our Contributor Terms (please confirm)';

export function termsNoticeHtml(name: string, userId: string | null = null): string {
  const link = `${siteUrl()}/contributor-terms`;
  const acceptHref = userId ? termsAcceptLink(userId) : link;
  return emailShell(
    `<p>Hi ${escapeHtml(name)},</p>
<p>Thank you for writing for Ground View News. We have now put the terms for writers into plain English: who owns the work, how editorial review works, how you are paid, and the rules. You can read them here:</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;background:#0f1f3d;color:#ffffff;text-decoration:none;border-radius:3px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;">Read the Contributor Terms</a></p>
<p>The main points:</p>
<ul>
<li><strong>Your work stays yours.</strong> You keep the copyright. You give us a non-exclusive licence to publish it, so you can publish it elsewhere too.</li>
<li><strong>AI tools are allowed,</strong> but you stay fully responsible for every fact and quotation.</li>
<li><strong>How you are paid.</strong> Writers share 30% of the advertising revenue we actually receive, divided by how much each writer&rsquo;s articles are read. If there is no advertising revenue, nothing is paid, and we do not promise any income.</li>
<li><strong>Payment requests.</strong> A month&rsquo;s earnings can be requested 30 days after that month ends. Payment is by bank transfer in pounds sterling. The minimum balance for a request is now <strong>&pound;${CONTRIBUTOR_MINIMUM_PAYMENT_GBP}</strong> (it was &pound;25).</li>
<li><strong>Editorial review.</strong> Every article is checked before it is published, as set out in our Editorial Policy.</li>
</ul>
<p><strong>What we ask:</strong> please read the terms, then press the button below to confirm that you accept them. It opens a page with one more button to press, so nothing is recorded by accident.</p>
<p><a href="${escapeHtml(acceptHref)}" style="display:inline-block;padding:10px 18px;background:#1f6f3f;color:#ffffff;text-decoration:none;border-radius:3px;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;">I accept the Contributor Terms</a></p>
<p>If you have a question, or anything in them does not work for you, just reply to this email. We would rather talk it through.</p>
<p>The new terms apply to every new writer from the application stage. Because you joined before they existed, we are asking you to confirm them.</p>`,
    { footerExtra: 'You are receiving this because you are an approved writer for Ground View News. It is a notice about your account, not marketing.' }
  );
}
