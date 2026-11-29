import { NextRequest, NextResponse } from 'next/server';
import { getServiceSupabase } from '@/lib/supabase-service';
import { getApprovedWriter } from '@/lib/writer-server-auth';
import { computeWriterPool, parseExcludedIds, engagementWeight } from '@/lib/writer-pool';
import { adRevenueForMonth } from '@/lib/ad-revenue';

const PAYMENT_METHODS = new Set([
  'bank_transfer',
  'wise',
  'paypal',
  'mobile_money',
  'remittance_service',
  'other',
]);

async function settingNumber(key: string, fallback: number): Promise<number> {
  const service = getServiceSupabase();
  if (!service) return fallback;
  const { data } = await service.from('site_settings').select('value').eq('key', key).maybeSingle();
  const n = Number((data as { value?: unknown } | null)?.value);
  return Number.isFinite(n) ? n : fallback;
}

export async function GET(req: NextRequest) {
  const writer = await getApprovedWriter(req);
  if (!writer) return NextResponse.json({ error: 'Approved writer access required.' }, { status: 403 });
  const service = getServiceSupabase();
  if (!service) return NextResponse.json({ error: 'Server misconfigured.' }, { status: 500 });

  const [profileResult, sharesResult, requestsResult, sharePercent, minimum, holdDays] = await Promise.all([
    service.from('writer_payout_profiles').select('*').eq('journalist_id', writer.id).maybeSingle(),
    service
      .from('journalist_revenue_shares')
      .select('id, month_start, month_end, total_ad_revenue, journalist_pool, weighted_views, view_share, amount_earned, status, paid_at')
      .eq('journalist_id', writer.id)
      .order('month_start', { ascending: false }),
    service
      .from('writer_payment_requests')
      .select('id, amount, currency, status, writer_note, admin_note, transaction_reference, requested_at, processing_at, paid_at, resolved_at')
      .eq('journalist_id', writer.id)
      .order('requested_at', { ascending: false }),
    settingNumber('journalist_revenue_share_percent', 30),
    settingNumber('writer_payment_minimum_gbp', 25),
    settingNumber('writer_payout_hold_days', 30),
  ]);

  if (sharesResult.error || requestsResult.error) {
    return NextResponse.json(
      { error: sharesResult.error?.message || requestsResult.error?.message || 'Could not load earnings.' },
      { status: 400 }
    );
  }

  const shares = sharesResult.data || [];
  const requests = requestsResult.data || [];
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
  const [viewsResult, revenueNow, excludedRaw] = await Promise.all([
    service
      .from('article_views')
      .select('article_id, journalist_id, engagement_score')
      .gte('created_at', monthStart)
      .lt('created_at', monthEnd),
    adRevenueForMonth(service, new Date(monthStart), new Date(monthEnd)),
    service.from('site_settings').select('value').eq('key', 'writer_pool_excluded_profile_ids').maybeSingle(),
  ]);
  const weight = engagementWeight;
  const currentViews = viewsResult.data || [];
  const excludedIds = parseExcludedIds((excludedRaw.data as { value?: unknown } | null)?.value);
  const writerViews = currentViews.filter((row) => row.journalist_id === writer.id);
  const adRevenue = revenueNow.amount;
  // Same calculation as the monthly statements: no deduction, outside writers only.
  const poolNow = computeWriterPool({ adRevenue, sharePercent, views: currentViews, excludedIds });
  const currentPool = poolNow.pool;
  const writerWeight = poolNow.byWriter.get(String(writer.id).toLowerCase())?.weight ?? 0;
  const accruingEstimate = poolNow.byWriter.get(String(writer.id).toLowerCase())?.amount ?? 0;

  const articleWeights = new Map<string, number>();
  for (const row of writerViews) {
    const articleId = String(row.article_id || '');
    if (articleId) articleWeights.set(articleId, (articleWeights.get(articleId) || 0) + weight(row.engagement_score));
  }
  const articleIds = Array.from(articleWeights.keys());
  const { data: articleRows } = articleIds.length
    ? await service.from('articles').select('id, title, slug').in('id', articleIds)
    : { data: [] as { id: string; title: string; slug: string }[] };
  const articlePerformance = (articleRows || []).map((article) => {
    const articleWeight = articleWeights.get(String(article.id)) || 0;
    const writerShare = writerWeight > 0 ? articleWeight / writerWeight : 0;
    return {
      id: article.id,
      title: article.title,
      slug: article.slug,
      weighted_views: articleWeight,
      share_of_writer_engagement: writerShare,
      estimated_earnings: accruingEstimate * writerShare,
    };
  }).sort((a, b) => b.estimated_earnings - a.estimated_earnings);
  const totalEarned = shares.reduce((sum, row) => sum + (Number(row.amount_earned) || 0), 0);
  // A month's earnings can be requested once the month ended at least holdDays ago, so refunds have settled.
  const releaseBefore = Date.now() - Math.max(0, holdDays) * 24 * 60 * 60 * 1000;
  const releasedEarned = shares
    .filter((row) => new Date(String(row.month_end)).getTime() <= releaseBefore)
    .reduce((sum, row) => sum + (Number(row.amount_earned) || 0), 0);
  const committed = requests
    .filter((row) => ['requested', 'processing', 'paid'].includes(String(row.status)))
    .reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const paid = requests
    .filter((row) => row.status === 'paid')
    .reduce((sum, row) => sum + (Number(row.amount) || 0), 0);

  return NextResponse.json({
    payout_profile: profileResult.data || null,
    shares,
    requests,
    summary: {
      total_earned: totalEarned,
      available: Math.max(0, releasedEarned - committed),
      in_hold: Math.max(0, totalEarned - releasedEarned),
      hold_days: holdDays,
      pending_payment: committed - paid,
      paid,
      share_percent: sharePercent,
      minimum_request: minimum,
      accruing_estimate: accruingEstimate,
      current_pool: currentPool,
    },
    article_performance: articlePerformance,
  });
}

export async function PUT(req: NextRequest) {
  const writer = await getApprovedWriter(req);
  if (!writer) return NextResponse.json({ error: 'Approved writer access required.' }, { status: 403 });
  const service = getServiceSupabase();
  if (!service) return NextResponse.json({ error: 'Server misconfigured.' }, { status: 500 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const paymentMethod = String(body.payment_method || '').trim();
  const recipientName = String(body.recipient_name || '').trim();
  const country = String(body.country || '').trim();
  const currency = String(body.currency || '').trim().toUpperCase();
  const serviceName = String(body.service_name || '').trim();
  const paymentDetails = String(body.payment_details || '').trim();

  if (!PAYMENT_METHODS.has(paymentMethod) || !recipientName || !country || !/^[A-Z]{3}$/.test(currency) || !paymentDetails) {
    return NextResponse.json({ error: 'Please complete all payout fields.' }, { status: 400 });
  }
  if (recipientName.length > 120 || country.length > 80 || serviceName.length > 120 || paymentDetails.length > 1200) {
    return NextResponse.json({ error: 'One or more payout fields are too long.' }, { status: 400 });
  }

  const { error } = await service.from('writer_payout_profiles').upsert({
    journalist_id: writer.id,
    payment_method: paymentMethod,
    recipient_name: recipientName,
    country,
    currency,
    service_name: serviceName || null,
    payment_details: paymentDetails,
    updated_at: new Date().toISOString(),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
