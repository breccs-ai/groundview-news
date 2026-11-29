import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendEmail } from '@/lib/email';
import { revalidateSite } from '@/lib/revalidate-site';
import { resolveArticlesActor } from '@/lib/articles-api-auth';
import { markdownPlainTextForApis, wordCountMarkdownExcludingSyntax } from '@/lib/article-markdown';
import { CATEGORIES } from '@/lib/supabase';
import { normalizeEditorialCategory, requiresHumanEditorialReview } from '@/lib/editorial-category';
import { articleCanonicalUrl, articlePublicPath } from '@/lib/article-public-url';
import { WRITER_EMAIL_FROM } from '@/lib/writer-emails';
import { emailShell, escapeHtml } from '@/lib/email-branding';
import { ARTICLE_REVIEW_MODEL, runClaudeQualityReview, type QualityReviewResult } from '@/lib/article-review-ai';
import { REVIEW_POLICY, decideReviewOutcome } from '@/lib/article-review-policy';

type ReviewOutcome = 'published' | 'pending' | 'pending_editorial' | 'rejected';

function getServiceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

async function triggerRevalidate(_req: NextRequest, slug?: string) {
  revalidateSite(slug);
}

// Only articles waiting for review can be reviewed. Anything else (published,
// approved, quarantined) must not be re-processed, or this endpoint could be
// used to knock a live article back into the review queue.
const REVIEWABLE_STATUSES = ['pending', 'pending_editorial'];

export async function POST(req: NextRequest) {
  try {
    // The submitting writer or an admin. This used to be open to anyone who knew
    // an article id (they appear in public page source).
    const actor = await resolveArticlesActor(req);
    if (!actor) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const parsed = await req.json().catch(() => null);
    const article_id =
      parsed && typeof parsed === 'object' && 'article_id' in parsed
        ? String((parsed as { article_id?: unknown }).article_id || '')
        : '';

    if (!article_id) {
      return NextResponse.json({ error: 'Missing article_id' }, { status: 400 });
    }

    const supabase = getServiceSupabase();
    if (!supabase) {
      console.error('[articles/review] Missing Supabase service role configuration');
      return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
    }

    const { data: article, error: articleErr } = await supabase
      .from('articles')
      .select('*')
      .eq('id', article_id)
      .maybeSingle();

    if (articleErr) {
      console.error('[articles/review] Failed to load article:', articleErr.message);
      return NextResponse.json({ error: articleErr.message }, { status: 400 });
    }
    if (!article) {
      return NextResponse.json({ error: 'Article not found' }, { status: 404 });
    }

    if (actor.kind === 'journalist' && article.author_id !== actor.user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (!REVIEWABLE_STATUSES.includes(String(article.status))) {
      return NextResponse.json({ error: 'This article is not awaiting review.' }, { status: 409 });
    }

    const editorialCategory = normalizeEditorialCategory(
      (article as Record<string, unknown>).editorial_category,
    );
    // An article an editor has already commented on never goes through
    // automated review: it always waits for the editor's approval.
    const { count: feedbackRounds } = await supabase
      .from('article_feedback')
      .select('id', { count: 'exact', head: true })
      .eq('article_id', article_id);
    if (requiresHumanEditorialReview(editorialCategory) || (feedbackRounds || 0) > 0) {
      const { error: upErr } = await supabase
        .from('articles')
        .update({ status: 'pending_editorial', editorial_category: editorialCategory })
        .eq('id', article_id);
      if (upErr) {
        console.error('[articles/review] pending_editorial update failed:', upErr.message);
        return NextResponse.json({ error: upErr.message }, { status: 400 });
      }
      return NextResponse.json({
        ok: true,
        outcome: 'pending_editorial' satisfies ReviewOutcome,
        message: 'Your article is queued for human editorial review.',
        slug: String((article as Record<string, unknown>).slug || ''),
      });
    }

    const title = String(article.title || '').trim();
    const slug = String(article.slug || '').trim();
    const category = String(article.category || '').trim();
    const bodyText = markdownPlainTextForApis(article.body);
    const wordCountVal = wordCountMarkdownExcludingSyntax(bodyText);

    if (!title) {
      return await applyRejection({
        supabase,
        articleId: article_id,
        articleTitle: title || '(untitled)',
        slug,
        authorEmail: getAuthorEmail(article),
        reason: 'Missing title.',
        notes: 'Please add a clear title and resubmit.',
        moderationScore: { quality_score: 0, recommendation: 'reject', rejection_reason: 'Missing title.' },
      });
    }

    if (!isValidCategory(category)) {
      return await applyRejection({
        supabase,
        articleId: article_id,
        articleTitle: title,
        slug,
        authorEmail: getAuthorEmail(article),
        reason: 'Invalid category.',
        notes: 'Please select a valid category and resubmit.',
        moderationScore: { quality_score: 0, recommendation: 'reject', rejection_reason: 'Invalid category.' },
      });
    }

    if (wordCountVal < 300) {
      return await applyRejection({
        supabase,
        articleId: article_id,
        articleTitle: title,
        slug,
        authorEmail: getAuthorEmail(article),
        reason: 'Article too short. Minimum 300 words required.',
        notes: 'Please expand your article to at least 300 words and resubmit.',
        moderationScore: {
          quality_score: 0,
          recommendation: 'reject',
          rejection_reason: 'Article too short. Minimum 300 words required.',
        },
      });
    }

    const moderation = await runOpenAiModeration(bodyText);
    if (moderation.flagged) {
      return await applyRejection({
        supabase,
        articleId: article_id,
        articleTitle: title,
        slug,
        authorEmail: getAuthorEmail(article),
        reason: moderation.reason,
        notes: 'Your article triggered our content safety filters. Please revise and resubmit.',
        moderationScore: {
          quality_score: 0,
          recommendation: 'reject',
          rejection_reason: moderation.reason,
          editorial_notes: moderation.reason,
        },
      });
    }

    // Problems the owner must hear about. Nothing here is ever hidden or papered over.
    const problems: string[] = [];
    if (moderation.unavailable) problems.push(`content moderation did not run (${moderation.unavailable})`);

    // Each article gets a limited number of paid reviews, so repeated resubmission cannot run up the bill.
    const priorReviews = Number((article.moderation_score as { review_count?: unknown } | null)?.review_count) || 0;
    const reviewLimitReached = priorReviews >= REVIEW_POLICY.maxAutomatedReviewsPerArticle;
    const review: QualityReviewResult = reviewLimitReached
      ? { status: 'unavailable', reason: `this article has already had ${priorReviews} automated reviews` }
      : await runClaudeQualityReview({ title, category, bodyText });

    let assessment: Record<string, unknown>;
    if (review.status === 'ok') {
      console.log('[articles/review] review ok', { model: review.model, usage: review.usage });
      assessment = { ...review.assessment, automated_review: 'completed', model: review.model };
    } else {
      console.error('[articles/review] automated review unavailable:', review.reason);
      assessment = {
        automated_review: 'unavailable',
        quality_score: null,
        factual_flags: [],
        recommendation: 'review',
        rejection_reason: '',
        editorial_notes: `Automated editorial review was unavailable (${review.reason}). This article has no quality score or fact-check flags and needs a full human read.`,
      };
      // Reaching the review limit is expected, not a fault.
      if (!reviewLimitReached) problems.push(`automated review did not run (${review.reason})`);
    }
    assessment.review_count = priorReviews + (reviewLimitReached ? 0 : 1);

    // Track record: published articles by this writer that a human approved (not auto-published).
    let humanApprovedByWriter = 0;
    if (article.author_id) {
      const { data: published } = await supabase
        .from('articles')
        .select('id, moderation_score')
        .eq('author_id', article.author_id)
        .eq('status', 'published');
      humanApprovedByWriter = (published || []).filter(
        (a) => (a.moderation_score as { auto_published?: unknown } | null)?.auto_published !== true,
      ).length;
    }

    const decision = decideReviewOutcome({
      review,
      moderationPassed: !moderation.unavailable,
      humanApprovedByWriter,
    });
    assessment.decision = decision.action;
    assessment.decision_reason = decision.reason;

    if (problems.length > 0) {
      await notifyAdminReviewProblems({ title, slug, problems });
    }

    if (decision.action === 'auto_publish') {
      const now = new Date();
      assessment.auto_published = true;
      assessment.auto_published_at = now.toISOString();
      const { data: published, error } = await supabase
        .from('articles')
        .update({
          status: 'published',
          published_at: now.toISOString(),
          // Same early-access window the normal publish path applies.
          publish_at: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
          moderation_score: assessment,
        })
        .eq('id', article_id)
        .in('status', REVIEWABLE_STATUSES)
        .select('id');
      if (error || !published || published.length === 0) {
        console.error('[articles/review] auto-publish failed:', error?.message || 'article no longer awaiting review');
        return NextResponse.json({ error: error?.message || 'This article is no longer awaiting review.' }, { status: error ? 400 : 409 });
      }

      await sendOutcomeEmail({ to: getAuthorEmail(article), outcome: 'published', title, slug });
      await triggerRevalidate(req, slug);

      return NextResponse.json({
        ok: true,
        outcome: 'published' satisfies ReviewOutcome,
        message: `Your article "${title}" has been published.`,
        slug,
      });
    }

    // Everything the automation is unsure of, or could not check, waits for the owner.
    if (decision.action === 'to_human') {
      const { error } = await supabase
        .from('articles')
        .update({
          status: 'pending',
          moderation_score: assessment,
        })
        .eq('id', article_id);

      if (error) {
        console.error('[articles/review] Pending update failed:', error.message);
        return NextResponse.json({ error: error.message }, { status: 400 });
      }

      // The assessment, decision and reasons are saved on the article itself (moderation_score).
      // moderation_queue has no article columns, so writing to it here always failed and was ignored.

      await sendOutcomeEmail({
        to: getAuthorEmail(article),
        outcome: 'pending',
        title,
        slug,
      });

      return NextResponse.json({
        ok: true,
        outcome: 'pending' satisfies ReviewOutcome,
        message: `Your article "${title}" is under editorial review.`,
        slug,
      });
    }

    // auto_reject: score below the threshold, with a real review behind it.
    const recommendation = String(assessment.recommendation || '').toLowerCase();
    const rejectionReason =
      typeof assessment.rejection_reason === 'string' && assessment.rejection_reason.trim()
        ? assessment.rejection_reason.trim()
        : recommendation === 'reject'
          ? 'Article did not meet our editorial quality threshold.'
          : 'Article did not meet our editorial quality threshold.';

    return await applyRejection({
      supabase,
      articleId: article_id,
      articleTitle: title,
      slug,
      authorEmail: getAuthorEmail(article),
      reason: rejectionReason,
      notes: String(assessment.editorial_notes || '').trim(),
      moderationScore: assessment,
    });
  } catch (e) {
    console.error('[articles/review] Uncaught error:', e);
    return NextResponse.json({ error: 'Server error.' }, { status: 500 });
  }
}

function isValidCategory(category: string): boolean {
  return CATEGORIES.some((c) => c.slug === category);
}

function clampInt(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function getAuthorEmail(article: Record<string, unknown>): string | undefined {
  const candidates = [
    article.author_email,
    article.email,
    article.authorEmail,
  ].filter(Boolean);
  const found = candidates.find((v) => typeof v === 'string' && String(v).includes('@'));
  return typeof found === 'string' ? found : undefined;
}

async function applyRejection(args: {
  supabase: NonNullable<ReturnType<typeof getServiceSupabase>>;
  articleId: string;
  articleTitle: string;
  slug: string;
  authorEmail?: string;
  reason: string;
  notes?: string;
  moderationScore?: unknown;
}) {
  const { supabase, articleId, articleTitle, slug, authorEmail, reason, notes, moderationScore } =
    args;
  const { error } = await supabase
    .from('articles')
    .update({
      status: 'rejected',
      rejection_reason: reason,
      moderation_score: moderationScore,
    })
    .eq('id', articleId);

  if (error) {
    console.error('[articles/review] Rejection update failed:', error.message);
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await sendOutcomeEmail({
    to: authorEmail,
    outcome: 'rejected',
    title: articleTitle,
    slug,
    reason,
    notes,
  });

  return NextResponse.json({
    ok: true,
    outcome: 'rejected' satisfies ReviewOutcome,
    message: `Your article "${articleTitle}" was not accepted.`,
    reason,
    notes,
    slug,
  });
}

// Tells the owner a check could not run, so an outage (a retired model, a revoked key, a rate
// limit) is noticed on the first affected article instead of months later. The article is
// never lost: it waits in the editor queue and the same reasons are saved with it.
async function notifyAdminReviewProblems(args: { title: string; slug: string; problems: string[] }) {
  try {
    const adminEmail = (process.env.ADMIN_EMAIL || '').trim() || 'info@groundviewnews.com';
    const items = args.problems.map((p) => `<li>${escapeHtml(p)}</li>`).join('');
    await sendEmail(
      adminEmail,
      `An automated check did not run: ${args.title}`,
      emailShell(`<p>The article <strong>${escapeHtml(args.title)}</strong> (${escapeHtml(args.slug)}) was not fully checked automatically:</p>
<ul>${items}</ul>
<p>It is in your editor queue and needs a full human read. It was not auto-published. Review model in use: ${escapeHtml(ARTICLE_REVIEW_MODEL)}.</p>`),
    );
  } catch (e) {
    console.error('[articles/review] admin alert failed:', e);
  }
}

async function sendOutcomeEmail(args: {
  to?: string;
  outcome: ReviewOutcome;
  title: string;
  slug: string;
  reason?: string;
  notes?: string;
}) {
  if (!args.to) return;

  if (args.outcome === 'published') {
    const canonicalUrl = articleCanonicalUrl(args.slug);
    const canonicalPath = articlePublicPath(args.slug);
    await sendEmail(
      args.to,
      `Your article has been published: ${args.title}`,
      emailShell(`<p>Your article '<strong>${escapeHtml(args.title)}</strong>' has been published at <a href="${escapeHtml(canonicalUrl)}">${escapeHtml(canonicalPath.replace(/^\//, 'groundviewnews.com/'))}</a>.</p>`),
      WRITER_EMAIL_FROM
    );
    return;
  }

  if (args.outcome === 'pending') {
    await sendEmail(
      args.to,
      `Your article is under review: ${args.title}`,
      emailShell(`<p>Your article '<strong>${escapeHtml(args.title)}</strong>' is under editorial review. You will hear back within 24 hours.</p>`),
      WRITER_EMAIL_FROM
    );
    return;
  }

  await sendEmail(
    args.to,
    `Your article was not accepted: ${args.title}`,
    emailShell(`<p>Your article '<strong>${escapeHtml(args.title)}</strong>' was not accepted.</p>
<p><strong>Reason:</strong> ${escapeHtml(args.reason || 'Not specified')}</p>
${args.notes ? `<p><strong>Editorial notes:</strong> ${escapeHtml(args.notes)}</p>` : ''}
<p>You may revise and resubmit.</p>`),
    WRITER_EMAIL_FROM
  );
}

async function runOpenAiModeration(text: string): Promise<{ flagged: boolean; reason: string; unavailable?: string }> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error('[articles/review] OPENAI_API_KEY missing — moderation did not run');
    return { flagged: false, reason: '', unavailable: 'OPENAI_API_KEY is not set' };
  }

  try {
    const res = await fetch('https://api.openai.com/v1/moderations', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'omni-moderation-latest',
        input: text,
      }),
    });

    if (!res.ok) {
      const t = await res.text().catch(() => '');
      console.error('[articles/review] OpenAI moderation HTTP error:', res.status, t);
      return { flagged: false, reason: '', unavailable: `OpenAI returned HTTP ${res.status}` };
    }

    const data = (await res.json().catch((e: unknown) => {
      console.error('[articles/review] OpenAI moderation JSON parse failed:', String(e));
      return null;
    })) as { results?: { categories?: Record<string, boolean> }[] } | null;

    const result = data?.results?.[0];
    if (!result) return { flagged: false, reason: '', unavailable: 'OpenAI returned no usable result' };

    const categories = result.categories || {};
    const flagged =
      Boolean(categories['hate']) ||
      Boolean(categories['harassment']) ||
      Boolean(categories['violence']) ||
      Boolean(categories['sexual']) ||
      Boolean(categories['self-harm']);

    if (!flagged) return { flagged: false, reason: '' };

    const triggered = [
      categories['hate'] ? 'hate speech' : null,
      categories['harassment'] ? 'harassment' : null,
      categories['violence'] ? 'violence' : null,
      categories['sexual'] ? 'sexual content' : null,
      categories['self-harm'] ? 'self-harm' : null,
    ].filter(Boolean);

    return { flagged: true, reason: `Content moderation flagged: ${triggered.join(', ')}` };
  } catch (e) {
    console.error('[articles/review] OpenAI moderation request failed:', e);
    return { flagged: false, reason: '', unavailable: 'the request to OpenAI failed' };
  }
}

