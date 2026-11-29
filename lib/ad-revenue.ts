import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Advertising revenue, as the writers' pool sees it.
 *
 * Source of truth: the ad_payments ledger (one row per payment received or refunded). A payment is
 * counted evenly over its recognised_months starting in the month it was paid, so an annual payment
 * counts one twelfth each month for twelve months, and every monthly renewal counts in its own month.
 * A refund is a negative row counted in the month it happened.
 *
 * Fallback: until any ledger row exists, or if the ledger cannot be read, the old rule is used (the
 * price on each active or expired advertisement, counted in the month it was paid), so nothing breaks
 * while the ledger is introduced.
 */

export type AdPaymentRow = { amount_gbp: number | string; paid_at: string; recognised_months?: number | string | null };

function monthIndex(d: Date): number {
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

/** Revenue recognised in the calendar month starting at monthStart (UTC), from a list of ledger rows. */
export function recognisedRevenueForMonth(rows: AdPaymentRow[], monthStart: Date): number {
  const target = monthIndex(monthStart);
  let total = 0;
  for (const r of rows) {
    const amount = Number(r.amount_gbp);
    const paid = new Date(r.paid_at);
    if (!Number.isFinite(amount) || Number.isNaN(paid.getTime())) continue;
    const months = Math.max(1, Math.min(24, Math.trunc(Number(r.recognised_months) || 1)));
    const offset = target - monthIndex(paid);
    if (offset >= 0 && offset < months) total += amount / months;
  }
  return Math.round(total * 100) / 100;
}

export type MonthlyAdRevenue = { amount: number; source: 'ledger' | 'legacy' };

export async function adRevenueForMonth(
  supabase: SupabaseClient,
  monthStart: Date,
  monthEnd: Date,
): Promise<MonthlyAdRevenue> {
  // Payments up to 23 months before the month can still be spreading into it.
  const earliest = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() - 23, 1));
  const { data, error } = await supabase
    .from('ad_payments')
    .select('amount_gbp, paid_at, recognised_months')
    .gte('paid_at', earliest.toISOString())
    .lt('paid_at', monthEnd.toISOString());

  if (!error) {
    const { count } = await supabase.from('ad_payments').select('id', { count: 'exact', head: true });
    if ((count || 0) > 0) {
      return { amount: Math.max(0, recognisedRevenueForMonth((data || []) as AdPaymentRow[], monthStart)), source: 'ledger' };
    }
  } else {
    console.warn('[ad-revenue] ledger not available, using the legacy calculation:', error.message);
  }

  const { data: ads } = await supabase
    .from('advertisements')
    .select('price_gbp, price_paid')
    .in('status', ['active', 'expired'])
    .gte('paid_at', monthStart.toISOString())
    .lt('paid_at', monthEnd.toISOString());
  const amount = (ads || []).reduce((sum, a) => {
    const v = Number((a as { price_paid?: unknown; price_gbp?: unknown }).price_paid ?? (a as { price_gbp?: unknown }).price_gbp);
    return sum + (Number.isFinite(v) ? v : 0);
  }, 0);
  return { amount, source: 'legacy' };
}

/** Records one payment (or refund) in the ledger. Never throws: a ledger problem must not break payments. */
export async function recordAdPayment(
  supabase: SupabaseClient,
  p: {
    advertisementId: string;
    amountGbp: number;
    kind: 'payment' | 'renewal' | 'refund';
    paidAt?: Date;
    months?: number;
    stripeRef: string;
  },
): Promise<void> {
  try {
    if (!Number.isFinite(p.amountGbp) || p.amountGbp === 0) return;
    const { error } = await supabase.from('ad_payments').upsert(
      {
        advertisement_id: p.advertisementId,
        amount_gbp: Math.round(p.amountGbp * 100) / 100,
        kind: p.kind,
        paid_at: (p.paidAt ?? new Date()).toISOString(),
        recognised_months: p.months && p.months > 1 ? p.months : 1,
        stripe_ref: p.stripeRef,
      },
      { onConflict: 'stripe_ref', ignoreDuplicates: true },
    );
    if (error) console.error('[ad-ledger] could not record payment:', p.stripeRef, error.message);
  } catch (e) {
    console.error('[ad-ledger] could not record payment:', p.stripeRef, e);
  }
}
