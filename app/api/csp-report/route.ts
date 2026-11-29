import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Receives Content-Security-Policy violation reports. The policy is report-only: nothing is
 * blocked, browsers just tell us what would have been. This endpoint is public by design (the
 * browser posts to it unauthenticated), so it stores nothing, reads at most a few KB, and only
 * writes one short log line per report. Read them with:  vercel logs <deployment> | grep csp-report
 */
const MAX_BYTES = 8 * 1024;

export async function POST(req: NextRequest) {
  try {
    const raw = await req.text();
    if (raw.length > 0 && raw.length <= MAX_BYTES) {
      const parsed = JSON.parse(raw) as unknown;
      const reports = Array.isArray(parsed) ? parsed : [parsed];
      for (const entry of reports.slice(0, 5)) {
        const e = (entry as { 'csp-report'?: Record<string, unknown>; body?: Record<string, unknown> }) || {};
        const r = (e['csp-report'] || e.body || {}) as Record<string, unknown>;
        const pick = (k: string) => String(r[k] ?? r[k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] ?? '').slice(0, 200);
        console.warn(
          '[csp-report]',
          JSON.stringify({
            directive: pick('effective-directive') || pick('violated-directive'),
            blocked: pick('blocked-uri'),
            page: pick('document-uri'),
            source: pick('source-file'),
          }),
        );
      }
    }
  } catch {
    // A malformed report is not worth an error: ignore it.
  }
  return new NextResponse(null, { status: 204 });
}
