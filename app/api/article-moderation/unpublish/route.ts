import { NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { verifyArticleUnpublishToken } from '@/lib/article-action-tokens';
import { NEWSLETTER_BUTTON_STYLE, newsletterHtmlPage } from '@/lib/newsletter-pages';
import { escapeHtml } from '@/lib/email-branding';
import { revalidateSite } from '@/lib/revalidate-site';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const INVALID = 'This unpublish link is invalid. Use the admin dashboard to unpublish an article.';
const FAILED = 'Something went wrong. Please try again, or use the admin dashboard.';

function getServiceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

// Opened from the owner's daily digest of auto-published articles. Shows the title and a
// button only: mail scanners open every link in an email, and unpublishing on GET would
// take articles down that nobody asked to remove.
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') || '';
  const token = req.nextUrl.searchParams.get('token') || '';
  if (!id || !verifyArticleUnpublishToken(id, token)) return newsletterHtmlPage(INVALID);

  const supabase = getServiceSupabase();
  if (!supabase) return newsletterHtmlPage(FAILED);
  const { data: article } = await supabase.from('articles').select('title, status').eq('id', id).maybeSingle();
  if (!article) return newsletterHtmlPage('This article no longer exists.');
  if (article.status !== 'published') return newsletterHtmlPage('This article is not published, so there is nothing to unpublish.');

  const action = `/api/article-moderation/unpublish?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`;
  return newsletterHtmlPage(
    `Unpublish <strong>${escapeHtml(String(article.title || 'this article'))}</strong>? It will move back to draft and disappear from the site.
    <form method="post" action="${escapeHtml(action)}" style="margin-top:24px;">
      <button type="submit" style="${NEWSLETTER_BUTTON_STYLE}">Unpublish</button>
    </form>
    <p style="font-size:13px;color:#666;margin-top:20px;">If you opened this by mistake, close this page and nothing will change.</p>`
  );
}

export async function POST(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') || '';
  const token = req.nextUrl.searchParams.get('token') || '';
  if (!id || !verifyArticleUnpublishToken(id, token)) return newsletterHtmlPage(INVALID);

  const supabase = getServiceSupabase();
  if (!supabase) return newsletterHtmlPage(FAILED);

  const { data, error } = await supabase
    .from('articles')
    .update({ status: 'draft' })
    .eq('id', id)
    .eq('status', 'published')
    .select('slug');
  if (error) return newsletterHtmlPage(FAILED);
  if (!data || data.length === 0) return newsletterHtmlPage('This article was not published, so nothing was changed.');

  revalidateSite(String((data[0] as { slug?: string }).slug || '') || undefined);
  return newsletterHtmlPage('The article has been unpublished and moved back to draft.');
}
