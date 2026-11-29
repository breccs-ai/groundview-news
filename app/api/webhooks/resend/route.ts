import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { suppressionsFromEvent, verifySvixSignature } from '@/lib/resend-webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Resend webhook: stops us emailing addresses that bounce permanently or mark us as spam.
 * Without this, a dead address stays on the list and every send repeats, which damages the
 * sending reputation of groundviewnews.com for everyone.
 *
 * Setup (once, by the owner): in Resend, Webhooks, add https://groundviewnews.com/api/webhooks/resend
 * for the events email.bounced and email.complained, then put the signing secret it shows
 * (starts with whsec_) into Vercel as RESEND_WEBHOOK_SECRET and redeploy.
 *
 * Until that secret exists the endpoint answers 503 and does nothing. It never trusts an
 * unsigned request. An address already on the list (for example one that unsubscribed) is left
 * as it is.
 */
export async function POST(req: NextRequest) {
  const secret = (process.env.RESEND_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    console.error('[webhooks/resend] RESEND_WEBHOOK_SECRET is not set; bounces and complaints are NOT being recorded');
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 });
  }

  const rawBody = await req.text();
  const valid = verifySvixSignature({
    secret,
    id: req.headers.get('svix-id'),
    timestamp: req.headers.get('svix-timestamp'),
    signatureHeader: req.headers.get('svix-signature'),
    rawBody,
  });
  if (!valid) return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });

  let event: unknown;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const suppressions = suppressionsFromEvent(event);
  if (suppressions.length === 0) return NextResponse.json({ ok: true, recorded: 0 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
  const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  const now = new Date().toISOString();
  const { error } = await supabase.from('email_suppressions').upsert(
    suppressions.map((s) => ({ email: s.email, reason: s.reason, source: 'resend', notes: s.note, suppressed_at: now })),
    { onConflict: 'email', ignoreDuplicates: true },
  );
  if (error) {
    // Answer 500 so Resend retries the delivery of this event.
    console.error('[webhooks/resend] could not record suppression:', error.message);
    return NextResponse.json({ error: 'Could not record' }, { status: 500 });
  }
  console.warn('[webhooks/resend] suppressed', suppressions.map((s) => `${s.reason}:${s.email}`).join(', '));
  return NextResponse.json({ ok: true, recorded: suppressions.length });
}
