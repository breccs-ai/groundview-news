/**
 * The writers' share pool, in one place. The monthly statements, the writer's live estimate and the
 * admin overview all use this, so they can never disagree.
 *
 * Rules (decided by the owner, 29 Nov 2026):
 *  - The pool is a percentage of advertising revenue received. Nothing is deducted first: there is
 *    no fixed "platform cost". If there is no advertising revenue, the pool is zero and nobody is paid.
 *  - It is shared between OUTSIDE writers only, in proportion to their engagement-weighted readership.
 *    The owner's and staff's own accounts (the editor byline) are listed in the setting
 *    writer_pool_excluded_profile_ids and take no part: their readership is left out of the split
 *    entirely, and so is readership with no writer account attached.
 */

export type PoolView = { journalist_id?: string | null; engagement_score?: unknown };

/** Weight of one view: its engagement score, with very low-engagement views counting a fifth. */
export function engagementWeight(score: unknown): number {
  const n = Number(score);
  const normalised = Number.isFinite(n) ? n : 1;
  return normalised < 0.5 ? 0.2 : normalised;
}

/** Reads the comma-separated list of account ids from the setting value. */
export function parseExcludedIds(raw: unknown): Set<string> {
  return new Set(
    String(raw ?? '')
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export type WriterShare = { views: number; weight: number; viewShare: number; amount: number };

export type WriterPool = {
  adRevenue: number;
  sharePercent: number;
  pool: number;
  totalWeight: number;
  byWriter: Map<string, WriterShare>;
};

export function computeWriterPool(args: {
  adRevenue: number;
  sharePercent: number;
  views: PoolView[];
  excludedIds?: Set<string>;
}): WriterPool {
  const excluded = args.excludedIds ?? new Set<string>();
  const adRevenue = Number.isFinite(args.adRevenue) ? Math.max(0, args.adRevenue) : 0;
  const sharePercent = Number.isFinite(args.sharePercent) ? Math.max(0, Math.min(100, args.sharePercent)) : 0;
  const pool = adRevenue * (sharePercent / 100);

  const raw = new Map<string, { views: number; weight: number }>();
  let totalWeight = 0;
  for (const v of args.views) {
    const id = String(v.journalist_id || '').trim().toLowerCase();
    if (!id || excluded.has(id)) continue;
    const w = engagementWeight(v.engagement_score);
    const prev = raw.get(id) || { views: 0, weight: 0 };
    prev.views += 1;
    prev.weight += w;
    raw.set(id, prev);
    totalWeight += w;
  }

  const byWriter = new Map<string, WriterShare>();
  for (const [id, r] of Array.from(raw.entries())) {
    const viewShare = totalWeight > 0 ? r.weight / totalWeight : 0;
    byWriter.set(id, { views: r.views, weight: r.weight, viewShare, amount: pool * viewShare });
  }
  return { adRevenue, sharePercent, pool, totalWeight, byWriter };
}
