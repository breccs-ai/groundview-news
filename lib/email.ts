const DEFAULT_FROM = 'Ground View News <noreply@groundviewnews.com>';

/**
 * Returns whether the send actually succeeded. Existing callers that treat
 * email as best-effort and don't check the return value are unaffected —
 * this never throws — but callers that need to know (e.g. a bulk-send script
 * reporting results) can check it instead of assuming success.
 */
export async function sendEmail(
  to: string,
  subject: string,
  html: string,
  from: string = DEFAULT_FROM,
  headers?: Record<string, string>
): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn('[email] RESEND_API_KEY not set — skipping email send');
    return false;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to,
      subject,
      html,
      ...(headers ? { headers } : {}),
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error('[email] Resend error:', res.status, body);
    return false;
  }
  return true;
}

export type BatchEmail = {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
};

/** Resend rejected the request itself (a 4xx answer), so none of the batch was sent. */
export class EmailBatchRefused extends Error {}

/** The most messages Resend accepts in one batch call. */
export const RESEND_BATCH_LIMIT = 100;

/**
 * Sends up to 100 separate messages in one call to Resend's batch endpoint (what the SDK's resend.batch.send
 * calls). Resend ignores a repeat of the same idempotency key for 24 hours, so a retry after a dropped connection
 * cannot deliver twice. Throws on failure: a bulk send must stop, not carry on.
 */
export async function sendEmailBatch(messages: BatchEmail[], idempotencyKey: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('RESEND_API_KEY is not set.');
  if (messages.length < 1 || messages.length > RESEND_BATCH_LIMIT) {
    throw new Error(`A batch must hold 1 to ${RESEND_BATCH_LIMIT} emails, got ${messages.length}.`);
  }
  const res = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(messages),
  });
  if (res.ok) return;
  const detail = `Resend answered ${res.status}: ${await res.text()}`;
  // 409 means the same key is in use or was already used, so an earlier attempt may have been delivered.
  throw res.status < 500 && res.status !== 409 ? new EmailBatchRefused(detail) : new Error(detail);
}
