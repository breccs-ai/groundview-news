import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import Anthropic from '@anthropic-ai/sdk';
import { sendEmail } from '@/lib/email';
import { emailShell, escapeHtml, siteUrl } from '@/lib/email-branding';
import { ARTICLE_REVIEW_MODEL } from '@/lib/article-review-ai';
import { articleUnpublishLink } from '@/lib/article-action-tokens';
import { articleCanonicalUrl } from '@/lib/article-public-url';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Daily, 06:00 UTC (vercel.json). Two jobs for the owner:
 *
 * 1. Health check: asks Anthropic whether the configured review model still exists and the
 *    key still works, and emails an alert if not. This catches a retired model or a revoked
 *    key before any writer submits, instead of months later. The Models API call is free.
 * 2. Digest of articles the automation published on its own in the last 26 hours, each with a
 *    one-click unpublish link, so the owner can spot-check without being in the approval loop.
 *
 * Auth: Bearer CRON_SECRET, as for the other cron routes. ?dry_run=1 returns the result
 * without sending any email.
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}` && process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const dryRun = req.nextUrl.searchParams.get('dry_run') === '1';
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim() || 'info@groundviewnews.com';

  // ---- 1. Health check
  const problems: string[] = [];
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    problems.push('ANTHROPIC_API_KEY is not set, so no article can be reviewed automatically.');
  } else {
    try {
      await new Anthropic({ apiKey, timeout: 30_000 }).models.retrieve(ARTICLE_REVIEW_MODEL);
    } catch (e) {
      if (e instanceof Anthropic.NotFoundError) {
        problems.push(`The review model "${ARTICLE_REVIEW_MODEL}" no longer exists (retired or misspelled). Set ANTHROPIC_REVIEW_MODEL in Vercel to a current model.`);
      } else if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
        problems.push('The Anthropic API key was rejected. Create a new key and update ANTHROPIC_API_KEY in Vercel.');
      } else {
        problems.push(`Could not check the review model: ${String(e instanceof Anthropic.APIError ? `HTTP ${e.status}` : e).slice(0, 200)}`);
      }
    }
  }
  if (!process.env.OPENAI_API_KEY) problems.push('OPENAI_API_KEY is not set, so content moderation does not run.');

  if (problems.length > 0 && !dryRun) {
    await sendEmail(
      adminEmail,
      'Automated article review needs attention',
      emailShell(`<p>The daily check of the automated article review found a problem:</p><ul>${problems
        .map((p) => `<li>${escapeHtml(p)}</li>`)
        .join('')}</ul><p>Until it is fixed, new articles are sent to your editor queue for a full human read instead of being reviewed automatically.</p>`),
    );
  }

  // ---- 2. Digest of articles published automatically
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let autoPublished: { id: string; title: string; slug: string; author_name: string | null; score: number | null }[] = [];
  if (url && key) {
    const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
    const since = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
    const { data, error } = await supabase
      .from('articles')
      .select('id, title, slug, author_name, moderation_score, published_at')
      .eq('status', 'published')
      .gte('published_at', since);
    if (error) {
      console.error('[cron/ai-review-daily] digest query failed:', error.message);
      problems.push(`Could not list auto-published articles: ${error.message}`);
    } else {
      autoPublished = (data || [])
        .filter((a) => (a.moderation_score as { auto_published?: unknown } | null)?.auto_published === true)
        .map((a) => ({
          id: String(a.id),
          title: String(a.title || 'Untitled'),
          slug: String(a.slug || ''),
          author_name: (a.author_name as string | null) ?? null,
          score: Number((a.moderation_score as { quality_score?: unknown } | null)?.quality_score) || null,
        }));
    }
  }

  if (autoPublished.length > 0 && !dryRun) {
    const rows = autoPublished
      .map(
        (a) => `<li style="margin-bottom:14px;">
<a href="${escapeHtml(articleCanonicalUrl(a.slug))}"><strong>${escapeHtml(a.title)}</strong></a><br>
${escapeHtml(a.author_name || 'Unknown writer')}${a.score ? `, automated score ${a.score}` : ''}<br>
<a href="${escapeHtml(articleUnpublishLink(a.id))}">Unpublish this article</a>
</li>`,
      )
      .join('');
    await sendEmail(
      adminEmail,
      `${autoPublished.length} article${autoPublished.length === 1 ? '' : 's'} published automatically`,
      emailShell(`<p>These articles passed the automated review and were published without waiting for you. Each came from a writer you have already approved articles from.</p><ul style="padding-left:18px;">${rows}</ul><p>The unpublish links ask you to confirm first. You can also manage everything from the <a href="${escapeHtml(siteUrl())}/admin">admin dashboard</a>.</p>`),
    );
  }

  return NextResponse.json({
    ok: problems.length === 0,
    dry_run: dryRun,
    model: ARTICLE_REVIEW_MODEL,
    problems,
    auto_published_last_26h: autoPublished.length,
  });
}
