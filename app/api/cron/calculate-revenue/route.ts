import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendEmail } from '@/lib/email';
import { WRITER_EMAIL_FROM } from '@/lib/writer-emails';
import { emailShell } from '@/lib/email-branding';
import { computeWriterPool, parseExcludedIds } from '@/lib/writer-pool';

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

function monthRangeUTC(date = new Date()) {
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0));
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, 1, 0, 0, 0));
  const monthLabel = start.toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { startISO: start.toISOString(), endISO: end.toISOString(), monthLabel };
}

async function getSettingNumber(supabase: ReturnType<typeof getSupabase>, key: string, fallback: number) {
  const { data } = await supabase.from('site_settings').select('value').eq('key', key).maybeSingle();
  const raw = (data as any)?.value;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}` && process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = getSupabase();
  const { startISO, endISO, monthLabel } = monthRangeUTC();

  // 1) Total advertising revenue (previous month)
  const { data: ads, error: adsErr } = await supabase
    .from('advertisements')
    .select('price_gbp, price_paid, status, paid_at, updated_at')
    .in('status', ['active', 'expired'])
    .gte('paid_at', startISO)
    .lt('paid_at', endISO);

  if (adsErr) return NextResponse.json({ error: adsErr.message }, { status: 400 });

  const totalAdRevenue = (ads || []).reduce((sum, a: { price_gbp?: number; price_paid?: number }) => {
    const v = Number(a.price_gbp ?? a.price_paid);
    return sum + (Number.isFinite(v) ? v : 0);
  }, 0);

  // 2) Writers' pool: a percentage of advertising revenue received, nothing deducted first.
  //    Owner and staff accounts take no part (see lib/writer-pool.ts).
  const sharePercent = await getSettingNumber(supabase, 'journalist_revenue_share_percent', 30);
  const { data: excludedRow } = await supabase.from('site_settings').select('value').eq('key', 'writer_pool_excluded_profile_ids').maybeSingle();
  const excludedIds = parseExcludedIds((excludedRow as { value?: unknown } | null)?.value);

  // 3) Engagement-weighted views for the previous month
  const { data: views, error: viewsErr } = await supabase
    .from('article_views')
    .select('article_id, journalist_id, engagement_score, created_at')
    .gte('created_at', startISO)
    .lt('created_at', endISO);

  if (viewsErr) return NextResponse.json({ error: viewsErr.message }, { status: 400 });

  const result = computeWriterPool({ adRevenue: totalAdRevenue, sharePercent, views: views || [], excludedIds });
  const journalistPool = result.pool;
  const totalWeightedViews = result.totalWeight;

  // No advertising revenue means nothing is due: no statements are created and nobody is emailed.
  const inserts: any[] = [];
  if (journalistPool > 0) {
    for (const [journalistId, w] of Array.from(result.byWriter.entries())) {
      inserts.push({
        journalist_id: journalistId,
        month_start: startISO,
        month_end: endISO,
        total_ad_revenue: totalAdRevenue,
        platform_costs: 0,
        net_revenue: totalAdRevenue,
        journalist_pool: journalistPool,
        weighted_views: w.weight,
        total_weighted_views: totalWeightedViews,
        view_share: w.viewShare,
        amount_earned: w.amount,
        status: 'pending',
      });
    }
  }

  // 7) Write shares + email statements
  const { data: shares, error: insertErr } = inserts.length
    ? await supabase
        .from('journalist_revenue_shares')
        .insert(inserts)
        .select('journalist_id, amount_earned, view_share, weighted_views')
    : { data: [] as any[], error: null };

  if (insertErr) return NextResponse.json({ error: insertErr.message }, { status: 400 });

  // Email each journalist (best-effort)
  for (const row of (shares || []) as any[]) {
    const journalistId = row.journalist_id;
    const { data: prof } = await supabase.from('profiles').select('email, pen_name, full_name').eq('id', journalistId).maybeSingle();
    const email = (prof as any)?.email as string | undefined;
    if (!email) continue;

    const pct = `${Math.round((Number(row.view_share) || 0) * 10000) / 100}%`;
    const amount = formatGBP(Number(row.amount_earned) || 0);

    await sendEmail(
      email,
      `Your Ground View News earnings for ${monthLabel}`,
      emailShell(`<p>Here is your monthly statement for <strong>${monthLabel}</strong>.</p>
<p><strong>Weighted views:</strong> ${Number(row.weighted_views || 0).toFixed(2)}</p>
<p><strong>View share:</strong> ${pct}</p>
<p><strong>Amount earned:</strong> ${amount}</p>`),
      WRITER_EMAIL_FROM
    );
  }

  return NextResponse.json({
    ok: true,
    month: monthLabel,
    totalAdRevenue,
    journalistPool,
    totalWeightedViews,
    journalists: inserts.length,
  });
}

function formatGBP(amount: number): string {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(amount);
}

