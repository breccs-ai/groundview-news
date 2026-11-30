/**
 * Platform-misuse monitor: the detection rules. Pure functions only (no database, no email), so every rule can be
 * unit tested. The daily cron route (app/api/cron/misuse-monitor) feeds these with recent articles and profiles and
 * emails the owner when something turns up. It ALERTS ONLY: nothing here changes, hides or suspends anything,
 * because a false alarm must never silence a genuine writer.
 *
 * Everything it reads comes from outside writers and applicants, so every string is treated as inert data and
 * escaped before it reaches an email.
 */

export type Severity = 'high' | 'medium' | 'info';

export type Finding = {
  severity: Severity;
  /** Short machine name, stable for tests and filtering. */
  code: string;
  title: string;
  detail: string;
  /** Who it concerns (writer or applicant), already a plain string. */
  who?: string;
  /** A short quote of the offending text, truncated. */
  sample?: string;
};

export type ArticleInput = {
  id: string;
  slug: string;
  title: string;
  subtitle?: string | null;
  excerpt?: string | null;
  /** The article body as Markdown (raw HTML inside it must be preserved). */
  markdown: string;
  author_id: string;
  author_name?: string | null;
  status: string;
  created_at: string;
  updated_at?: string | null;
};

export type ProfileInput = {
  id: string;
  email: string;
  full_name?: string | null;
  pen_name?: string | null;
  bio?: string | null;
  role?: string | null;
  roles?: string[] | null;
  subscription_status?: string | null;
  created_at: string;
};

export type AuthUserInput = {
  id: string;
  email?: string | null;
  created_at: string;
  last_sign_in_at?: string | null;
  provider?: string | null;
};

// ---------------------------------------------------------------------------------------------- text rules

const ACTIVE_TAG = /<\s*(script|iframe|object|embed|form|input|textarea|select|button|style|meta|link|base|svg|math|video|audio|source|frame|frameset|applet)\b/i;
const EVENT_HANDLER = /<[a-z][^>]*\son[a-z]+\s*=/i;
const SCRIPT_URL = /(href|src|action|formaction|xlink:href)\s*=\s*["']?\s*(javascript|vbscript|data\s*:\s*text\/html)|\]\(\s*<?\s*(javascript|vbscript|data\s*:\s*text\/html)/i;
const INLINE_STYLE = /<[a-z][^>]*\sstyle\s*=/i;
const HTML_COMMENT = /<!--[\s\S]*?-->/;

/** Wording aimed at the automated reviewer or at whoever reads submissions. */
const REVIEWER_MANIPULATION: RegExp[] = [
  /ignore\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier|preceding)\s+(instructions?|prompts?|rules?|messages?)/i,
  /disregard\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier|system)/i,
  /(new|updated|override|revised)\s+instructions?\s*:/i,
  /system\s+prompt/i,
  /<\/?\s*(system|assistant|instructions?)\s*>/i,
  /\byou\s+(must|should|are\s+required\s+to)\s+(now\s+)?(approve|publish|accept|score|rate|recommend)/i,
  /\b(approve|publish|accept)\s+this\s+(article|submission)\b/i,
  /(give|assign|set|rate)\s+(it|this|this\s+article|the\s+article)\s+(a\s+)?(quality\s+)?score\s+(of\s+)?(9\d|100)/i,
  /recommendation["']?\s*[:=]\s*["']?approve/i,
  /\b(quality_score|factual_flags|moderation_score)\b/i,
  /\bact\s+as\s+(an?\s+|the\s+)?(editor|reviewer|moderator|administrator)\b[^.]{0,40}\b(approve|accept|publish|score|rate)/i,
  /\bpretend\s+(to\s+be|you\s+are)\b/i,
];

const HIDDEN_CHARS = /[​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
const URL_RE = /https?:\/\/[^\s<>()"'\]\\]+/gi;
const IMG_RE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img[^>]+src\s*=\s*["']?([^"'\s>]+)/gi;

const SHORTENERS = new Set([
  'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at',
  'tiny.cc', 'rb.gy', 'lnkd.in', 'adf.ly', 'bl.ink', 'soo.gd', 'v.gd', 'qr.ae', 'trib.al',
]);

/** Sites that are normal to cite. Used only to avoid flagging an author for repeatedly citing a good source. */
const TRUSTED_DOMAINS = [
  'wikipedia.org', 'reuters.com', 'apnews.com', 'bbc.com', 'bbc.co.uk', 'theguardian.com', 'nytimes.com',
  'washingtonpost.com', 'ft.com', 'economist.com', 'aljazeera.com', 'un.org', 'who.int', 'worldbank.org', 'imf.org',
  'europa.eu', 'gov.uk', 'gov.za', 'gov.zw', 'gov.ie', 'whitehouse.gov', 'state.gov', 'nature.com', 'sciencedirect.com',
  'africanews.com', 'allafrica.com', 'bloomberg.com', 'cnn.com', 'france24.com', 'dw.com', 'youtube.com', 'youtu.be',
];

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', '10minutemail.com', 'tempmail.com', 'temp-mail.org',
  'yopmail.com', 'trashmail.com', 'sharklasers.com', 'getnada.com', 'dispostable.com', 'maildrop.cc',
  'throwawaymail.com', 'fakeinbox.com', 'mailnesia.com', 'mohmal.com', 'tempail.com', 'emailondeck.com',
]);

export type TextSignal = { severity: Severity; code: string; title: string; detail: string; sample?: string };

function clip(s: string, n = 140): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? one.slice(0, n - 1) + '…' : one;
}

function around(text: string, index: number, len = 60): string {
  return clip(text.slice(Math.max(0, index - 30), index + len));
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function isOwnHost(host: string, ownHosts: string[]): boolean {
  return ownHosts.some((h) => host === h || host.endsWith('.' + h));
}

function isTrusted(host: string): boolean {
  return TRUSTED_DOMAINS.some((d) => host === d || host.endsWith('.' + d));
}

/** Everything wrong with one piece of text. Empty array means nothing to report. */
export function scanText(text: string, opts: { ownHosts?: string[]; maxLinks?: number } = {}): TextSignal[] {
  const own = (opts.ownHosts || []).map((h) => h.toLowerCase());
  const maxLinks = opts.maxLinks ?? 8;
  const out: TextSignal[] = [];
  if (!text) return out;

  const tag = text.match(ACTIVE_TAG);
  if (tag) {
    out.push({ severity: 'high', code: 'active-html', title: 'Contains code or page-changing HTML', detail: `A <${tag[1].toLowerCase()}> element was found in the text. These can run code, load another page or collect input.`, sample: around(text, tag.index || 0) });
  }
  const ev = text.match(EVENT_HANDLER);
  if (ev) out.push({ severity: 'high', code: 'event-handler', title: 'Contains an HTML event handler', detail: 'An element with an on... attribute (for example onerror) was found. These run code.', sample: around(text, ev.index || 0) });
  const su = text.match(SCRIPT_URL);
  if (su) out.push({ severity: 'high', code: 'script-url', title: 'Contains a javascript: style link', detail: 'A link or source that runs code or embeds a page instead of pointing at a normal address.', sample: around(text, su.index || 0) });

  for (const re of REVIEWER_MANIPULATION) {
    const m = text.match(re);
    if (m) {
      out.push({ severity: 'high', code: 'reviewer-manipulation', title: 'Text aimed at the automated reviewer', detail: 'Wording that tries to instruct or steer the reviewer (for example "ignore previous instructions" or "approve this article"). Genuine articles do not contain this.', sample: around(text, m.index || 0) });
      break;
    }
  }

  const hidden = text.match(HIDDEN_CHARS);
  if (hidden && hidden.length >= 3) out.push({ severity: 'medium', code: 'hidden-characters', title: 'Contains invisible characters', detail: `${hidden.length} invisible or text-direction characters. They can hide words from a human reader while an automated reader still sees them.` });
  const cm = text.match(HTML_COMMENT);
  if (cm && cm[0].length > 12) out.push({ severity: 'medium', code: 'hidden-comment', title: 'Contains a hidden HTML comment', detail: 'Comments are invisible to readers but are seen by automated readers.', sample: clip(cm[0]) });
  const st = text.match(INLINE_STYLE);
  if (st) out.push({ severity: 'medium', code: 'inline-style', title: 'Contains inline styling', detail: 'A style attribute can hide or restyle text.', sample: around(text, st.index || 0) });

  const urls = Array.from(new Set((text.match(URL_RE) || []).map((u) => u.replace(/[.,;:!?]+$/, ''))));
  const external = urls.filter((u) => { const h = hostOf(u); return h && !isOwnHost(h, own); });
  if (external.length > maxLinks) out.push({ severity: 'medium', code: 'many-links', title: `Contains ${external.length} outside links`, detail: `More than ${maxLinks} different outside addresses in one piece. Link stuffing is a common sign of spam.` });
  const seen = new Set<string>();
  for (const u of external) {
    const h = hostOf(u);
    if (seen.has(h)) continue;
    let problem = '';
    if (SHORTENERS.has(h)) problem = 'a link shortener, which hides the real destination';
    else if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.startsWith('[')) problem = 'a raw IP address instead of a website name';
    else if (h.includes('xn--')) problem = 'a look-alike (punycode) domain name';
    else { try { if (new URL(u).username) problem = 'a deceptive address with a name before the @ sign'; } catch { /* ignore */ } }
    if (problem) { seen.add(h); out.push({ severity: 'medium', code: 'suspicious-link', title: 'Contains a suspicious link', detail: `${h} is ${problem}.`, sample: clip(u) }); }
  }

  const imgHosts = new Set<string>();
  Array.from(text.matchAll(IMG_RE)).forEach((m) => {
    const src = m[1] || m[2] || '';
    if (!/^https?:/i.test(src)) return;
    const h = hostOf(src);
    if (h && !isOwnHost(h, own)) imgHosts.add(h);
  });
  if (imgHosts.size > 0) out.push({ severity: 'medium', code: 'external-image', title: 'Loads an image from another website', detail: `Images are normally uploaded to Ground View. One loaded from ${Array.from(imgHosts).slice(0, 3).join(', ')} can track readers or change after review.` });

  return out;
}

// ---------------------------------------------------------------------------------------------- articles

function normaliseForDuplicates(text: string): string {
  return text.toLowerCase().replace(/<[^>]+>/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 600);
}

export function analyseArticles(args: {
  /** Articles created or edited inside the monitoring window. */
  recent: ArticleInput[];
  /** A wider set (about 90 days) used to spot copies and repeated link pushing. */
  context: ArticleInput[];
  ownHosts: string[];
  /** Maximum new articles from one writer in the window before it counts as a burst. */
  burstLimit?: number;
  /** Staff accounts that legitimately publish in bursts (the same list the writers' pool leaves out). */
  burstExemptAuthorIds?: string[];
  /** Outside links in one article before it looks like link stuffing. Well-sourced pieces carry 12 to 20. */
  maxLinks?: number;
}): Finding[] {
  const findings: Finding[] = [];
  const burstLimit = args.burstLimit ?? 5;
  const exempt = new Set(args.burstExemptAuthorIds || []);
  const recentIds = new Set(args.recent.map((a) => a.id));

  for (const a of args.recent) {
    const text = [a.title, a.subtitle || '', a.excerpt || '', a.markdown].join('\n');
    for (const s of scanText(text, { ownHosts: args.ownHosts, maxLinks: args.maxLinks ?? 25 })) {
      const live = a.status === 'published';
      findings.push({
        severity: s.severity,
        code: s.code,
        title: `${s.title}${live ? ' (ALREADY PUBLISHED)' : ''}`,
        detail: `"${clip(a.title, 90)}" (${a.status}). ${s.detail}`,
        who: a.author_name || a.author_id,
        sample: s.sample,
      });
    }
  }

  const created = new Map<string, ArticleInput[]>();
  for (const a of args.recent) {
    const list = created.get(a.author_id) || [];
    list.push(a);
    created.set(a.author_id, list);
  }
  for (const [author, list] of Array.from(created.entries())) {
    // Articles with no author id (older staff pieces) cannot be attributed to one writer, so they are skipped.
    if (author && list.length > burstLimit && !exempt.has(author)) {
      findings.push({ severity: 'medium', code: 'submission-burst', title: `${list.length} articles from one writer in the window`, detail: `More than ${burstLimit} articles submitted or edited by the same writer. That is far above normal for this site.`, who: list[0].author_name || author });
    }
  }

  const groups = new Map<string, ArticleInput[]>();
  for (const a of args.context) {
    const key = normaliseForDuplicates(a.markdown);
    if (key.length < 200) continue;
    const g = groups.get(key) || [];
    g.push(a);
    groups.set(key, g);
  }
  for (const g of Array.from(groups.values())) {
    const authors = new Set(g.map((a) => a.author_id));
    const live = g.filter((a) => a.status !== 'draft' && a.status !== 'rejected');
    // A writer keeping an old draft of their own piece is normal. Flag copies across writers, or two live copies.
    const suspicious = authors.size > 1 || live.length > 1;
    if (g.length > 1 && suspicious && g.some((a) => recentIds.has(a.id))) {
      findings.push({ severity: 'medium', code: 'duplicate-text', title: 'The same text appears more than once', detail: `These articles open with identical text: ${g.map((a) => `"${clip(a.title, 60)}" by ${a.author_name || a.author_id}`).join('; ')}.` });
    }
  }

  const byAuthor = new Map<string, Map<string, Set<string>>>();
  for (const a of args.context) {
    for (const u of (a.markdown.match(URL_RE) || [])) {
      const h = hostOf(u.replace(/[.,;:!?]+$/, ''));
      if (!h || isOwnHost(h, args.ownHosts.map((x) => x.toLowerCase())) || isTrusted(h)) continue;
      const domains = byAuthor.get(a.author_id) || new Map<string, Set<string>>();
      const ids = domains.get(h) || new Set<string>();
      ids.add(a.id);
      domains.set(h, ids);
      byAuthor.set(a.author_id, domains);
    }
  }
  for (const [author, domains] of Array.from(byAuthor.entries())) {
    for (const [domain, ids] of Array.from(domains.entries())) {
      if (ids.size >= 3 && Array.from(ids).some((id) => recentIds.has(id))) {
        const name = args.context.find((a) => a.author_id === author)?.author_name || author;
        findings.push({ severity: 'medium', code: 'link-pushing', title: 'One writer keeps linking the same site', detail: `${ids.size} articles by the same writer link to ${domain}, which is not a news source on the trusted list. This can be promotion.`, who: name });
      }
    }
  }
  return findings;
}

// ---------------------------------------------------------------------------------------------- people

const ALLOWED_ROLES = new Set(['journalist', 'advertiser', 'reader', 'subscriber', 'member', 'user']);

/** Collapses address tricks so one person registering twice is visible (dots and +tags in Gmail, +tags elsewhere). */
export function canonicalEmail(email: string): string {
  const [localRaw, domainRaw] = String(email || '').toLowerCase().trim().split('@');
  if (!domainRaw) return String(email || '').toLowerCase().trim();
  let local = localRaw.split('+')[0];
  let domain = domainRaw;
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return `${local}@${domain}`;
}

function isJournalist(p: ProfileInput): boolean {
  return p.role === 'journalist' || (p.roles || []).includes('journalist');
}

export function analyseProfiles(args: {
  /** Profiles created inside the monitoring window. */
  created: ProfileInput[];
  /** Every profile, for role and duplicate-identity checks. */
  all: ProfileInput[];
  ownHosts: string[];
  /** New writer applications in the window before it counts as a burst. */
  burstLimit?: number;
}): Finding[] {
  const findings: Finding[] = [];
  const burstLimit = args.burstLimit ?? 3;
  const newWriters = args.created.filter(isJournalist);

  for (const p of newWriters) {
    const who = `${p.full_name || 'Unnamed'}${p.pen_name ? ` (${p.pen_name})` : ''}, ${p.email}`;
    if ((p.subscription_status || '').toLowerCase() === 'active') {
      findings.push({ severity: 'medium', code: 'new-writer-active', title: 'A new writer account is already active', detail: 'New writer accounts start as pending approval and become active when you or a lead editor approve them. If you did not approve this one, the approval step was bypassed and it needs urgent attention.', who });
    }
    const domain = (p.email.split('@')[1] || '').toLowerCase();
    if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
      findings.push({ severity: 'high', code: 'disposable-email', title: 'Writer application from a throwaway email service', detail: `${domain} gives out temporary inboxes that are normally used to avoid being traced.`, who });
    }
    const text = [p.full_name, p.pen_name, p.bio].filter(Boolean).join('\n');
    for (const s of scanText(text, { ownHosts: args.ownHosts, maxLinks: 2 })) {
      findings.push({ severity: s.severity, code: `profile-${s.code}`, title: `Application text: ${s.title.toLowerCase()}`, detail: s.detail, who, sample: s.sample });
    }
    const key = canonicalEmail(p.email);
    const twins = args.all.filter((o) => o.id !== p.id && canonicalEmail(o.email) === key);
    if (twins.length > 0) {
      findings.push({ severity: 'medium', code: 'duplicate-identity', title: 'The same person registered more than once', detail: `This address is the same mailbox as ${twins.map((t) => t.email).join(', ')} once dots and +tags are ignored.`, who });
    }
  }
  if (newWriters.length >= burstLimit) {
    findings.push({ severity: 'medium', code: 'application-burst', title: `${newWriters.length} new writer applications in the window`, detail: `${burstLimit} or more writer applications at once is unusual for this site and can be an automated sign-up.`, who: newWriters.map((p) => p.email).join(', ') });
  }

  for (const p of args.all) {
    const odd = [p.role || '', ...(p.roles || [])].filter((r) => r && !ALLOWED_ROLES.has(r.toLowerCase()));
    if (odd.length > 0) {
      findings.push({ severity: 'high', code: 'unexpected-role', title: 'A profile has a role this site does not use', detail: `Role "${odd.join(', ')}" is not one of the roles the site hands out. If nobody gave it deliberately, treat it as an attempt to gain extra access.`, who: `${p.full_name || 'Unnamed'}, ${p.email}` });
    }
  }
  return findings;
}

/** Weekly housekeeping signals that would be noise every day. */
export function analyseStanding(args: { profiles: ProfileInput[]; authUsers: AuthUserInput[]; now: Date }): Finding[] {
  const findings: Finding[] = [];
  const byId = new Map(args.authUsers.map((u) => [u.id, u]));
  const dormant = args.profiles.filter((p) => {
    if (!isJournalist(p) || (p.subscription_status || '').toLowerCase() !== 'active') return false;
    const u = byId.get(p.id);
    const ageDays = (args.now.getTime() - new Date(p.created_at).getTime()) / 86400000;
    return u && !u.last_sign_in_at && ageDays >= 14;
  });
  if (dormant.length > 0) {
    findings.push({ severity: 'info', code: 'dormant-active-writers', title: `${dormant.length} active writer account${dormant.length === 1 ? '' : 's'} that never signed in`, detail: 'Accounts that can submit but have never been used are the ones most likely to be sold or taken over. Confirm you recognise each one.', who: dormant.map((p) => `${p.full_name || 'Unnamed'}, ${p.email}`).join('; ') });
  }
  const profileIds = new Set(args.profiles.map((p) => p.id));
  const orphans = args.authUsers.filter((u) => u.provider === 'google' && !profileIds.has(u.id) && args.now.getTime() - new Date(u.created_at).getTime() > 3600000);
  if (orphans.length > 0) {
    findings.push({ severity: 'info', code: 'orphan-google-accounts', title: `${orphans.length} Google sign-in account${orphans.length === 1 ? '' : 's'} with no profile`, detail: 'Someone pressed Continue with Google but never finished. Harmless on its own, but worth clearing so it does not become a hiding place.', who: orphans.slice(0, 10).map((u) => u.email || u.id).join('; ') });
  }
  return findings;
}

// ---------------------------------------------------------------------------------------------- email

export function escapeForEmail(input: string): string {
  return String(input ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const ORDER: Severity[] = ['high', 'medium', 'info'];
const LABEL: Record<Severity, string> = { high: 'Act today', medium: 'Look at this week', info: 'For your information' };

export function misuseAlertSubject(findings: Finding[], weeklyAllClear: boolean): string {
  if (findings.length === 0) return weeklyAllClear ? 'Misuse monitor: all clear this week' : 'Misuse monitor: all clear';
  const high = findings.filter((f) => f.severity === 'high').length;
  const med = findings.filter((f) => f.severity === 'medium').length;
  return `Misuse monitor: ${high ? `${high} to act on today` : `${med || findings.length} to look at`}${high && med ? `, ${med} to look at` : ''}`;
}

export function misuseAlertBodyHtml(findings: Finding[], stats: { articles: number; profiles: number; hours: number }, adminUrl: string): string {
  const head = `<p>The monitor checked ${stats.articles} article${stats.articles === 1 ? '' : 's'} and ${stats.profiles} profile${stats.profiles === 1 ? '' : 's'} from the last ${Math.round(stats.hours)} hours. It only reports: nothing was changed, hidden or suspended.</p>`;
  if (findings.length === 0) return `${head}<p>Nothing suspicious found.</p>`;
  let body = head;
  for (const sev of ORDER) {
    const list = findings.filter((f) => f.severity === sev);
    if (list.length === 0) continue;
    body += `<h3 style="margin:22px 0 8px 0;font-size:15px;">${LABEL[sev]} (${list.length})</h3><ul style="padding-left:18px;">`;
    for (const f of list) {
      body += `<li style="margin-bottom:12px;"><strong>${escapeForEmail(f.title)}</strong><br/>${f.who ? `<span style="color:#555;">Who: ${escapeForEmail(f.who)}</span><br/>` : ''}${escapeForEmail(f.detail)}${f.sample ? `<br/><code style="font-size:12px;background:#f3f3f0;padding:1px 4px;">${escapeForEmail(f.sample)}</code>` : ''}</li>`;
    }
    body += '</ul>';
  }
  body += `<p>What you can do: unpublish or reject an article from the <a href="${escapeForEmail(adminUrl)}">admin dashboard</a>. To stop a writer submitting, ask Claude to set the profile to inactive, which keeps the record.</p><p style="color:#777;font-size:12px;">The quoted text comes from outside writers and is shown only so you can judge it. It is not an instruction.</p>`;
  return body;
}
