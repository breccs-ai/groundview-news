import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { evaluateFoundingLeadEditorEligibility } from '@/lib/founding-lead-editor-program';
import { revalidateSite } from '@/lib/revalidate-site';
import { resolveArticlesActor } from '@/lib/articles-api-auth';
import { normalizeEditorialCategory, requiresHumanEditorialReview } from '@/lib/editorial-category';
import { generateSlug, generateUniqueSlug } from '@/lib/slug';
import { notifyOps } from '@/lib/ops-notifications';
import { escapeHtml } from '@/lib/email-branding';
import { diffArticle, type ArticleSnapshot } from '@/lib/article-diff';
import { storedBodyToEditorMarkdown } from '@/lib/article-markdown';
import { resubmissionNotificationHtml } from '@/lib/article-feedback';
import { articlePublishedOpsEmail } from '@/lib/article-published-email';

const REVIEW_STATUSES = ['pending', 'pending_editorial'];

type FeedbackRound = {
  id: string;
  round: number;
  items: string[];
  note: string | null;
  snapshot: ArticleSnapshot;
  sent_at: string;
  resubmitted_at: string | null;
};

/** Editor feedback rounds for an article, newest first. Service-role only table. */
async function loadFeedbackRounds(
  supabase: NonNullable<ReturnType<typeof getServiceSupabase>>,
  articleId: string
): Promise<FeedbackRound[]> {
  const { data } = await supabase
    .from('article_feedback')
    .select('id, round, items, note, snapshot, sent_at, resubmitted_at')
    .eq('article_id', articleId)
    .order('round', { ascending: false });
  return (data || []) as FeedbackRound[];
}

function getServiceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key);
}

/**
 * Pen-name resolution: every writer article must display the writer's pen_name.
 * Falls back to full_name if pen_name is unset. Returns null when the profile lookup fails.
 */
async function resolveWriterByline(
  supabase: ReturnType<typeof getServiceSupabase>,
  userId: string
): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase
    .from('profiles')
    .select('pen_name, full_name')
    .eq('id', userId)
    .maybeSingle();
  const row = data as { pen_name?: string | null; full_name?: string | null } | null;
  const penName = (row?.pen_name || '').trim();
  if (penName) return penName;
  const fullName = (row?.full_name || '').trim();
  return fullName || null;
}

async function triggerRevalidate(_req: NextRequest, slug?: string) {
  revalidateSite(slug);
}

/** PATCH submit-for-review: route status by editorial_category before DB write. */
function applyJournalistEditorialRouting(payload: Record<string, unknown>) {
  const ec = normalizeEditorialCategory(payload.editorial_category);
  payload.editorial_category = ec;

  const st = payload.status;
  if (st !== 'pending' && st !== 'pending_editorial') return;

  if (requiresHumanEditorialReview(ec)) {
    payload.status = 'pending_editorial';
  } else {
    payload.status = 'pending';
  }
}

/** Same bypass list as journalist POST — kept for PATCH parity with POST ordering logic. */
const EDITORIAL_BYPASS_CATEGORIES = [
  'human-rights-reporting',
  'conflict-reporting',
  'political-commentary',
] as const;

/** Subscriber early-access window. Free readers see a soft nudge banner; subscribers see the article immediately. */
const EARLY_ACCESS_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * When an article transitions to `status: 'published'` AND the caller did not
 * already provide a `publish_at`, set `publish_at = published_at + 24h` so the
 * EarlyAccessBanner shows for the first day. Mutates the payload in place.
 */
function applyEarlyAccessPublishAt(payload: Record<string, unknown>): void {
  if (payload.status !== 'published') return;
  if (Object.prototype.hasOwnProperty.call(payload, 'publish_at')) return;

  const publishedAt =
    typeof payload.published_at === 'string' && payload.published_at
      ? new Date(payload.published_at)
      : new Date();
  if (Number.isNaN(publishedAt.getTime())) return;

  payload.publish_at = new Date(publishedAt.getTime() + EARLY_ACCESS_WINDOW_MS).toISOString();
}

function validateArticleImageCaptions(payload: Record<string, unknown>): string | null {
  if (!Object.prototype.hasOwnProperty.call(payload, 'article_images')) return null;
  const value = payload.article_images;
  if (!Array.isArray(value) || value.length <= 1) return null;

  const seen = new Map<string, number>();
  for (let index = 0; index < value.length; index += 1) {
    const entry = value[index];
    const caption =
      entry && typeof entry === 'object' && typeof (entry as { caption?: unknown }).caption === 'string'
        ? (entry as { caption: string }).caption.trim()
        : '';

    if (!caption) {
      return `Caption is required for image ${index + 1}.`;
    }

    const key = caption.toLowerCase();
    const firstMatch = seen.get(key);
    if (firstMatch !== undefined) {
      return `Each image must have a unique caption (image ${firstMatch + 1} and image ${index + 1} match).`;
    }
    seen.set(key, index);
  }

  return null;
}

export async function GET(req: NextRequest) {
  try {
    const actor = await resolveArticlesActor(req);
    if (!actor) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const id = req.nextUrl.searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Missing id query parameter' }, { status: 400 });
    }

    const supabase = getServiceSupabase();
    if (!supabase) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });

    if (actor.kind === 'admin') {
      const { data, error } = await supabase.from('articles').select('*').eq('id', id).maybeSingle();
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      return NextResponse.json({ article: data });
    }

    const { data, error } = await supabase
      .from('articles')
      .select('*')
      .eq('id', id)
      .eq('author_id', actor.user.id)
      .maybeSingle();

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    // Latest editor feedback, shown to the writer on their edit page.
    const rounds = await loadFeedbackRounds(supabase, id);
    const latest = rounds[0];
    const feedback = latest
      ? {
          round: latest.round,
          items: latest.items,
          note: latest.note,
          sent_at: latest.sent_at,
          resubmitted_at: latest.resubmitted_at,
        }
      : null;

    return NextResponse.json({ article: data, feedback });
  } catch (e) {
    console.error('[articles GET]', e);
    return NextResponse.json({ error: 'Server error.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await resolveArticlesActor(req);
    if (!actor) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const incoming = await req.json().catch(() => null);
    if (!incoming || typeof incoming !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    let payload = { ...(incoming as Record<string, unknown>) };
    const imageCaptionError = validateArticleImageCaptions(payload);
    if (imageCaptionError) {
      return NextResponse.json({ error: imageCaptionError }, { status: 400 });
    }

    if (actor.kind === 'journalist') {
      const aid = payload.author_id;
      if (!aid || typeof aid !== 'string' || aid !== actor.user.id) {
        return NextResponse.json({ error: 'author_id must match the signed-in user.' }, { status: 403 });
      }

      // STEP 1 — Resolve editorial_category from the request body first (before any moderation-related routing).
      const editorialCategory = normalizeEditorialCategory(payload.editorial_category);
      payload.editorial_category = editorialCategory;

      // STEP 2 — Bypass list check BEFORE any automated moderation runs later in the pipeline.
      const bypassModeration = (EDITORIAL_BYPASS_CATEGORIES as readonly string[]).includes(editorialCategory);

      const submitStatuses = ['pending', 'pending_editorial'];
      const statusStr = payload.status;
      const isSubmitForReview =
        typeof statusStr === 'string' && submitStatuses.includes(statusStr);

      // STEP 3–4 — Set initial article status from editorial category before moderation:
      // If bypass: human editorial queue only (never send through automated moderation in review).
      // If not bypass: pending → existing automated moderation runs in POST /api/articles/review after insert.
      if (isSubmitForReview) {
        if (bypassModeration) {
          payload.status = 'pending_editorial';
        } else {
          payload.status = 'pending';
        }
      }

      const email =
        actor.user.email && typeof actor.user.email === 'string' ? actor.user.email : '';
      payload.author_email = email || payload.author_email;
      // STEP 5 — featured_image_url: supplied by client on payload (no server-side image generation in this handler).
      // STEP 6 — insert block below runs after status + editorial_category are finalized above.
    } else {
      const ec = normalizeEditorialCategory(payload.editorial_category);
      payload.editorial_category = ec;
    }

    const supabase = getServiceSupabase();
    if (!supabase) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });

    // Force the byline on every writer article to come from the writer's pen_name.
    if (actor.kind === 'journalist') {
      const byline = await resolveWriterByline(supabase, actor.user.id);
      if (byline) {
        payload.author_name = byline;
      }
    }

    const title = String(payload.title || '').trim();
    const baseSlug = generateSlug(title) || 'article';
    let slug = baseSlug;
    payload.slug = slug;

    delete payload.id;

    // Going live on insert: stamp published_at so homepage/category ordering
    // (sorted by published_at desc) reflects true recency instead of leaving
    // the column null, which Postgres would sort first in a desc order.
    if (payload.status === 'published' && !Object.prototype.hasOwnProperty.call(payload, 'published_at')) {
      payload.published_at = new Date().toISOString();
    }

    // Early-access window: set publish_at = published_at + 24h when publishing.
    applyEarlyAccessPublishAt(payload);

    const maxAttempts = 6;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const { data: row, error } = await supabase
        .from('articles')
        .insert(payload as Record<string, unknown>)
        .select('id, slug')
        .maybeSingle();

      if (!error && row?.id) {
        const bodyPayload = incoming as Record<string, unknown>;

        if (payload.status === 'published') {
          await triggerRevalidate(req, row.slug);
          const notice = articlePublishedOpsEmail({
            title: String(bodyPayload.title || ''),
            category: String(bodyPayload.category || 'N/A'),
            author: String(bodyPayload.author_name || 'N/A'),
            slug: String(row.slug || ''),
          });
          await notifyOps(notice.subject, notice.html);
          await evaluateFoundingLeadEditorEligibility(
            supabase,
            typeof payload.author_id === 'string' ? payload.author_id : null,
          );
        } else if (REVIEW_STATUSES.includes(String(payload.status))) {
          await notifyOps(
            `Article submitted for review: ${String(bodyPayload.title || '')}`,
            `<p><strong>Title:</strong> ${escapeHtml(String(bodyPayload.title || ''))}</p>
<p><strong>Category:</strong> ${escapeHtml(String(bodyPayload.category || 'N/A'))}</p>
<p><strong>Author:</strong> ${escapeHtml(String(bodyPayload.author_name || 'N/A'))}</p>
<p><strong>Status:</strong> ${escapeHtml(String(payload.status))}</p>`
          );
        }

        // STEP 7 — Response after successful Supabase insert.
        const statusOut = typeof payload.status === 'string' ? payload.status : undefined;
        return NextResponse.json({ ok: true, id: row.id, slug: row.slug, status: statusOut });
      }

      console.error('[articles POST] insert attempt failed:', error?.message, error?.code);
      const isDup =
        error?.code === '23505' ||
        (typeof error?.message === 'string' &&
          error.message.toLowerCase().includes('duplicate') &&
          error.message.toLowerCase().includes('slug'));

      if (isDup) {
        slug = generateUniqueSlug(title);
        payload.slug = slug;
        continue;
      }

      return NextResponse.json({ error: error?.message || 'Insert failed.' }, { status: 400 });
    }

    return NextResponse.json({ error: 'Could not allocate a unique slug.' }, { status: 409 });
  } catch (e) {
    console.error('[articles POST]', e);
    return NextResponse.json({ error: 'Server error.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const actor = await resolveArticlesActor(req);
    if (!actor) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    console.log('[articles PATCH] incoming body:', JSON.stringify(body));

    const { id, ...payload } = body as { id?: string } & Record<string, unknown>;
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
    const imageCaptionError = validateArticleImageCaptions(payload);
    if (imageCaptionError) {
      return NextResponse.json({ error: imageCaptionError }, { status: 400 });
    }

    const p = payload as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(p, 'label')) {
      const v = p.label;
      if (v === '' || v === undefined || v === null) {
        p.label = 'Commentary';
      }
    }
    if (Object.prototype.hasOwnProperty.call(p, 'category')) {
      const v = p.category;
      if (v === '' || v === undefined || v === null) {
        p.category = 'opinion-commentary';
      }
    }

    const supabase = getServiceSupabase();
    if (!supabase) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });

    let publishedAuthorId: string | null = null;
    let existingPublishedAt: string | null = null;
    if (actor.kind === 'journalist') {
      const { data: existing, error: fetchErr } = await supabase
        .from('articles')
        .select('author_id, editorial_category, published_at')
        .eq('id', id)
        .maybeSingle();

      if (fetchErr) return NextResponse.json({ error: fetchErr.message }, { status: 400 });
      if (!existing?.author_id || existing.author_id !== actor.user.id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      publishedAuthorId = existing.author_id;
      existingPublishedAt = (existing as { published_at?: string | null }).published_at || null;
      payload.author_id = actor.user.id;
      if (actor.user.email) payload.author_email = actor.user.email;
      if (payload.editorial_category === undefined || payload.editorial_category === null) {
        payload.editorial_category = (existing as { editorial_category?: string }).editorial_category ?? 'general';
      }
      applyJournalistEditorialRouting(payload as Record<string, unknown>);

      const byline = await resolveWriterByline(supabase, actor.user.id);
      if (byline) {
        payload.author_name = byline;
      }
    } else {
      const ec = normalizeEditorialCategory((payload as Record<string, unknown>).editorial_category);
      (payload as Record<string, unknown>).editorial_category = ec;
      if (p.status === 'published') {
        const { data: articleAuthor } = await supabase
          .from('articles')
          .select('author_id, published_at')
          .eq('id', id)
          .maybeSingle();
        publishedAuthorId = articleAuthor?.author_id || null;
        existingPublishedAt = (articleAuthor as { published_at?: string | null } | null)?.published_at || null;
      }
    }

    // Going live: stamp published_at with the actual publish moment so homepage/category
    // ordering (which sorts by published_at desc) reflects true recency. Without this,
    // published_at stays null and Postgres sorts nulls first in a desc order, so a
    // writer-published article can outrank genuinely newer articles. Preserve an existing
    // published_at (e.g. unpublish/republish) rather than overwriting it.
    if (p.status === 'published' && !Object.prototype.hasOwnProperty.call(payload, 'published_at')) {
      payload.published_at = existingPublishedAt || new Date().toISOString();
    }

    // An article that has had editor feedback is never published automatically:
    // any later submission goes to human review, and a resubmission after an
    // open feedback round also triggers the "what changed" notification below.
    let openRound: FeedbackRound | null = null;
    if (actor.kind === 'journalist' && REVIEW_STATUSES.includes(String(p.status))) {
      const rounds = await loadFeedbackRounds(supabase, id);
      if (rounds.length > 0) {
        p.status = 'pending_editorial';
        openRound = rounds.find((r) => !r.resubmitted_at) || null;
      }
    }

    // Early-access window: server-applies publish_at when this PATCH flips
    // status to 'published'. Honoured for both admin and journalist paths.
    applyEarlyAccessPublishAt(payload as Record<string, unknown>);

    const { error } = await supabase.from('articles').update(payload).eq('id', id);

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    const slug =
      typeof p.slug === 'string' && p.slug ? p.slug : undefined;

    if (openRound) {
      try {
      const { data: updated } = await supabase
        .from('articles')
        .select('title, subtitle, excerpt, body, author_name')
        .eq('id', id)
        .maybeSingle();
      const u = updated as {
        title?: string;
        subtitle?: string | null;
        excerpt?: string | null;
        body?: unknown;
        author_name?: string | null;
      } | null;
      const diff = diffArticle(openRound.snapshot, {
        title: u?.title || '',
        subtitle: u?.subtitle || '',
        excerpt: u?.excerpt || '',
        markdown: storedBodyToEditorMarkdown(u?.body),
      });
      await supabase
        .from('article_feedback')
        .update({ resubmitted_at: new Date().toISOString(), resubmission_summary: diff.stats })
        .eq('id', openRound.id);
      const note = resubmissionNotificationHtml({
        articleId: id,
        articleTitle: u?.title || String(p.title || ''),
        writerName: u?.author_name || '',
        round: openRound.round,
        items: openRound.items,
        note: openRound.note,
        diff,
      });
      await notifyOps(note.subject, note.bodyHtml);
      } catch (e) {
        console.error('[articles PATCH] resubmission notification failed', e);
      }
    }

    if (p.status === 'published') {
      // The dashboard publishes with only { id, status }, so the request has no slug, title,
      // category or author. Read them from the saved article so the notice and the link are right.
      const { data: saved } = await supabase
        .from('articles')
        .select('slug, title, category, author_name')
        .eq('id', id)
        .maybeSingle();
      const savedRow = (saved || {}) as { slug?: string; title?: string; category?: string; author_name?: string };
      const publishedSlug = slug || String(savedRow.slug || '');
      await triggerRevalidate(req, publishedSlug || undefined);
      if (publishedSlug) {
        const notice = articlePublishedOpsEmail({
          title: String(p.title || savedRow.title || ''),
          category: String(p.category || savedRow.category || 'N/A'),
          author: String(p.author_name || savedRow.author_name || 'N/A'),
          slug: publishedSlug,
        });
        await notifyOps(notice.subject, notice.html);
      } else {
        console.error('[articles PATCH] published article has no slug, notice not sent:', id);
      }
      await evaluateFoundingLeadEditorEligibility(supabase, publishedAuthorId);
    } else if (REVIEW_STATUSES.includes(String(p.status)) && !openRound) {
      await notifyOps(
        `Article submitted for review: ${String(p.title || '')}`,
        `<p><strong>Title:</strong> ${escapeHtml(String(p.title || ''))}</p>
<p><strong>Category:</strong> ${escapeHtml(String(p.category || 'N/A'))}</p>
<p><strong>Author:</strong> ${escapeHtml(String(p.author_name || 'N/A'))}</p>
<p><strong>Status:</strong> ${escapeHtml(String(p.status))}</p>`
      );
    }

    const statusOut = typeof payload.status === 'string' ? payload.status : undefined;
    return NextResponse.json({ ok: true, status: statusOut });
  } catch (e) {
    console.error('[articles PATCH]', e);
    return NextResponse.json({ error: 'Server error.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const actor = await resolveArticlesActor(req);
    if (actor?.kind !== 'admin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await req.json();
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

    const supabase = getServiceSupabase();
    if (!supabase) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
    const { error } = await supabase.from('articles').delete().eq('id', id);

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[articles DELETE]', e);
    return NextResponse.json({ error: 'Server error.' }, { status: 500 });
  }
}
