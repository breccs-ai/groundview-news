import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendEmail } from '@/lib/email';
import { emailShell, siteUrl } from '@/lib/email-branding';
import { storedBodyToEditorMarkdown } from '@/lib/article-markdown';
import { parseExcludedIds } from '@/lib/writer-pool';
import {
  analyseArticles,
  analyseProfiles,
  analyseStanding,
  misuseAlertBodyHtml,
  misuseAlertSubject,
  type ArticleInput,
  type AuthUserInput,
  type Finding,
  type ProfileInput,
} from '@/lib/misuse-monitor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Daily watch for misuse by writers and applicants (rules live in lib/misuse-monitor.ts).
 * ALERT ONLY: it reads, then emails the owner when something is found. It never changes, hides or suspends anything.
 *
 * Emails only when there is something to report, plus a short "all clear" on Mondays so a silent monitor can be told
 * from a broken one. Mondays also add the weekly housekeeping checks (accounts that never signed in, orphan
 * Google accounts).
 *
 * Auth: Bearer CRON_SECRET, as for the other cron routes.
 *   ?dry_run=1   return the findings as JSON and send nothing
 *   ?hours=N     look back N hours instead of 25 (used to test the rules against history)
 *   ?weekly=1    include the weekly checks even when it is not Monday
 */
function getSupabase() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
}

function ownHosts(): string[] {
  const hosts = ['groundviewnews.com'];
  try {
    hosts.push(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || '').hostname.toLowerCase());
  } catch {
    /* ignore */
  }
  return hosts;
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}` && process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(req.url);
  const dryRun = url.searchParams.get('dry_run') === '1';
  const hoursParam = Number(url.searchParams.get('hours'));
  const hours = Number.isFinite(hoursParam) && hoursParam > 0 ? Math.min(hoursParam, 24 * 365) : 25;
  const now = new Date();
  const weekly = url.searchParams.get('weekly') === '1' || now.getUTCDay() === 1;
  const since = new Date(now.getTime() - hours * 3600 * 1000).toISOString();
  const contextSince = new Date(now.getTime() - 90 * 86400 * 1000).toISOString();
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim() || 'info@groundviewnews.com';

  try {
    const sb = getSupabase();
    const cols = 'id, slug, title, subtitle, excerpt, body, author_id, author_name, status, created_at, updated_at';
    const [recentRes, contextRes, profilesRes] = await Promise.all([
      sb.from('articles').select(cols).or(`created_at.gte.${since},updated_at.gte.${since}`).limit(500),
      sb.from('articles').select(cols).gte('created_at', contextSince).order('created_at', { ascending: false }).limit(600),
      sb
        .from('profiles')
        .select('id, email, full_name, pen_name, bio, role, roles, subscription_status, created_at')
        .limit(3000),
    ]);
    for (const r of [recentRes, contextRes, profilesRes]) {
      if (r.error) throw new Error(r.error.message);
    }

    type Row = Omit<ArticleInput, 'markdown'> & { body: unknown };
    const toArticle = (r: Row): ArticleInput => ({
      id: r.id,
      slug: r.slug,
      title: r.title || '',
      subtitle: r.subtitle,
      excerpt: r.excerpt,
      markdown: storedBodyToEditorMarkdown(r.body),
      author_id: r.author_id,
      author_name: r.author_name,
      status: r.status,
      created_at: r.created_at,
      updated_at: r.updated_at,
    });
    const recent = ((recentRes.data || []) as unknown as Row[]).map(toArticle);
    const context = ((contextRes.data || []) as unknown as Row[]).map(toArticle);
    const profiles = (profilesRes.data || []) as ProfileInput[];
    const created = profiles.filter((p) => p.created_at >= since);

    // Staff accounts that legitimately publish in bursts: the same list the writers' pool leaves out.
    const { data: exRow } = await sb.from('site_settings').select('value').eq('key', 'writer_pool_excluded_profile_ids').maybeSingle();
    const burstExemptAuthorIds = Array.from(parseExcludedIds((exRow as { value?: unknown } | null)?.value));

    const hosts = ownHosts();
    const findings: Finding[] = [
      ...analyseArticles({ recent, context, ownHosts: hosts, burstExemptAuthorIds }),
      ...analyseProfiles({ created, all: profiles, ownHosts: hosts }),
    ];

    if (weekly) {
      const authUsers: AuthUserInput[] = [];
      for (let page = 1; page <= 5; page++) {
        const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw new Error(error.message);
        for (const u of data.users) {
          authUsers.push({
            id: u.id,
            email: u.email,
            created_at: u.created_at,
            last_sign_in_at: u.last_sign_in_at,
            provider: (u.app_metadata as { provider?: string } | undefined)?.provider ?? null,
          });
        }
        if (data.users.length < 1000) break;
      }
      findings.push(...analyseStanding({ profiles, authUsers, now }));
    }

    const stats = { articles: recent.length, profiles: created.length, hours };
    const summary = { ok: true, stats, weekly, findings: findings.length, high: findings.filter((f) => f.severity === 'high').length };

    if (dryRun) return NextResponse.json({ ...summary, dry_run: true, items: findings });

    if (findings.length > 0 || weekly) {
      await sendEmail(
        adminEmail,
        misuseAlertSubject(findings, weekly),
        emailShell(misuseAlertBodyHtml(findings, { ...stats, profiles: profiles.length }, `${siteUrl()}/admin`))
      );
    }
    console.log(`[misuse-monitor] articles=${recent.length} newProfiles=${created.length} findings=${findings.length} high=${summary.high}`);
    return NextResponse.json(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'unknown error';
    console.error('[misuse-monitor] failed:', message);
    if (!dryRun) {
      await sendEmail(
        adminEmail,
        'Misuse monitor FAILED to run',
        emailShell(`<p>The daily misuse monitor could not complete, so today's check did not happen.</p><p>Reason: ${message.replace(/[<>&]/g, '')}</p>`)
      ).catch(() => {});
    }
    return NextResponse.json({ error: 'monitor failed' }, { status: 500 });
  }
}
