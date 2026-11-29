import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Resend sends webhooks signed with the Svix scheme: the secret looks like "whsec_<base64>", and
 * the signature is base64(HMAC-SHA256(secret bytes, `${svix-id}.${svix-timestamp}.${raw body}`)),
 * sent in the "svix-signature" header as one or more space-separated "v1,<signature>" values.
 */
const TOLERANCE_SECONDS = 5 * 60;

export function verifySvixSignature(args: {
  secret: string;
  id: string | null;
  timestamp: string | null;
  signatureHeader: string | null;
  rawBody: string;
  nowSeconds?: number;
}): boolean {
  const { secret, id, timestamp, signatureHeader, rawBody } = args;
  if (!secret || !id || !timestamp || !signatureHeader) return false;
  const ts = Number(timestamp);
  const now = args.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > TOLERANCE_SECONDS) return false;

  const keyPart = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
  let key: Buffer;
  try {
    key = Buffer.from(keyPart, 'base64');
  } catch {
    return false;
  }
  if (key.length === 0) return false;
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest();

  for (const part of signatureHeader.split(' ')) {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) continue;
    let given: Buffer;
    try {
      given = Buffer.from(sig, 'base64');
    } catch {
      continue;
    }
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  }
  return false;
}

export type SuppressionFromEvent = { email: string; reason: 'bounced' | 'complained'; note: string };

/**
 * Which addresses an event says we must stop emailing. Only permanent bounces and spam complaints
 * count: a temporary failure (full mailbox, server busy) says nothing about the address.
 */
export function suppressionsFromEvent(event: unknown): SuppressionFromEvent[] {
  const e = event as { type?: unknown; data?: { to?: unknown; email_id?: unknown; bounce?: { type?: unknown; subType?: unknown } } } | null;
  if (!e || typeof e.type !== 'string' || !e.data) return [];
  const recipients = (Array.isArray(e.data.to) ? e.data.to : [])
    .filter((x): x is string => typeof x === 'string')
    .map((x) => (x.match(/<([^>]+)>/)?.[1] || x).trim().toLowerCase())
    .filter((x) => x.includes('@'));
  const id = typeof e.data.email_id === 'string' ? e.data.email_id : '';

  if (e.type === 'email.complained') {
    return recipients.map((email) => ({ email, reason: 'complained' as const, note: `Spam complaint (Resend email ${id})`.trim() }));
  }
  if (e.type === 'email.bounced') {
    const kind = String(e.data.bounce?.type || '').toLowerCase();
    if (kind === 'transient' || kind === 'temporary') return [];
    const sub = String(e.data.bounce?.subType || '');
    return recipients.map((email) => ({ email, reason: 'bounced' as const, note: `Permanent bounce${sub ? ` (${sub})` : ''} (Resend email ${id})`.trim() }));
  }
  return [];
}
