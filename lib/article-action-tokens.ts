import { createHmac, timingSafeEqual } from 'crypto';
import { siteUrl } from '@/lib/email-branding';

// One-click "unpublish this article" links in the owner's daily digest of auto-published articles.
// A link carries a signature for one article id only, signed with the admin secret and
// domain-separated so it cannot be reused for anything else. Like the newsletter links,
// opening it only asks to confirm; the unpublish itself happens on POST.

function secret(): string | null {
  const s = process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD;
  return s && s.length >= 8 ? s : null;
}

function sign(articleId: string): string | null {
  const key = secret();
  if (!key) return null;
  return createHmac('sha256', key).update(`article-unpublish:${articleId}`).digest('hex');
}

export function verifyArticleUnpublishToken(articleId: string, token: string): boolean {
  const expected = sign(articleId);
  if (!expected || !token || token.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}

export function articleUnpublishLink(articleId: string): string {
  const token = sign(articleId) || '';
  return `${siteUrl()}/api/article-moderation/unpublish?id=${encodeURIComponent(articleId)}&token=${token}`;
}
