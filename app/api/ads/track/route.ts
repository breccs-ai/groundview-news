import { NextRequest, NextResponse } from 'next/server';
import { getServiceSupabase } from '@/lib/supabase-service';
import { articleSlugFromPath, isLikelyBot } from '@/lib/bot-detection';

export const runtime = 'nodejs';

/**
 * Counts an ad view or click. A count is only recorded when:
 *  - the request looks like a person's browser (not a crawler, link preview or script),
 *  - it carries a reader session id, and
 *  - that session has not already been counted for the same ad on the same article.
 * Everything else is answered "ok" and ignored, so a script learns nothing from the response.
 * The write is one database call (record_ad_event) so two requests cannot lose a count.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const adId = typeof body.ad_id === 'string' ? body.ad_id.trim() : '';
  const event = body.event === 'click' ? 'click' : body.event === 'view' ? 'view' : null;
  if (!adId || !event || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(adId)) {
    return NextResponse.json({ error: 'Missing ad_id or event' }, { status: 400 });
  }

  const session = typeof body.session_id === 'string' ? body.session_id.trim() : '';
  if (isLikelyBot(req.headers.get('user-agent')) || session.length < 8 || session.length > 128) {
    return NextResponse.json({ ok: true });
  }

  const supabase = getServiceSupabase();
  if (!supabase) {
    return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
  }

  // Which article was the ad on? Taken from the page path; null for the homepage and other pages.
  let articleId: string | null = null;
  const slug = articleSlugFromPath(body.page);
  if (slug) {
    const { data: article } = await supabase.from('articles').select('id').eq('slug', slug).maybeSingle();
    articleId = (article as { id?: string } | null)?.id ?? null;
  }

  const zone = typeof body.zone === 'string' ? body.zone.trim().slice(0, 64) : null;
  const { error } = await supabase.rpc('record_ad_event', {
    p_ad_id: adId,
    p_article_id: articleId,
    p_zone: zone,
    p_session: session,
    p_event: event,
  });
  if (error) console.error('[ads/track] record_ad_event', error.message);

  return NextResponse.json({ ok: true });
}
