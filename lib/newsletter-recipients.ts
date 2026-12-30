import type { SupabaseClient } from '@supabase/supabase-js';

type Row = { email?: string | null; first_name?: string | null };
type Page = PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;

// Reads every row, a page at a time, so the lists are not silently cut at 1000.
async function fetchAll(label: string, page: (from: number, to: number) => Page): Promise<Row[]> {
  const rows: Row[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) throw new Error(`${label}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

export type NewsletterRecipient = { email: string; firstName: string };

/**
 * Everyone who may be sent the newsletter: confirmed free subscribers plus paid members, de-duplicated by lowercased
 * address, minus everyone on the suppression list. Needs a service-role client.
 *
 * subscription_status 'active' alone is NOT enough: it also marks approved writers, who never signed up for this. A
 * paid member has a plan and an expiry date in the future as well.
 */
export async function newsletterRecipients(
  supabase: SupabaseClient
): Promise<{ recipients: NewsletterRecipient[]; skippedSuppressed: number }> {
  const now = new Date().toISOString();
  const [free, paid, suppressed] = await Promise.all([
    fetchAll('subscribers', (f, t) => supabase.from('subscribers').select('email, first_name').eq('confirmed', true).order('id').range(f, t)),
    fetchAll('profiles', (f, t) => supabase.from('profiles').select('email').eq('subscription_status', 'active').in('subscription_plan', ['monthly', 'annual']).gt('subscription_expires_at', now).order('id').range(f, t)),
    fetchAll('email_suppressions', (f, t) => supabase.from('email_suppressions').select('email').order('id').range(f, t)),
  ]);

  const norm = (e?: string | null) => (e || '').trim().toLowerCase();
  const blocked = new Set(suppressed.map((r) => norm(r.email)).filter(Boolean));
  const allowed = new Map<string, NewsletterRecipient>();
  const skipped = new Set<string>();
  for (const r of [...free, ...paid]) {
    const email = norm(r.email);
    if (!email) continue;
    if (blocked.has(email)) skipped.add(email);
    else if (!allowed.has(email)) allowed.set(email, { email, firstName: (r.first_name || '').trim() });
  }
  return { recipients: Array.from(allowed.values()), skippedSuppressed: skipped.size };
}
