/**
 * Sends the one-off "UK Tech & Robotics Brief" newsletter issue (lib/newsletter-issue-uk-tech-robotics.ts).
 *
 * Preview (default, sends nothing): writes the HTML and plain-text versions to reports/ and counts the recipients.
 *   npx tsx scripts/send-uk-tech-brief.ts
 *
 * Send one copy to yourself:
 *   npx tsx scripts/send-uk-tech-brief.ts --test you@example.com
 *
 * Send to every confirmed subscriber, in batches of up to 100:
 *   npx tsx scripts/send-uk-tech-brief.ts --send
 *
 * --send first checks that every linked page is live and that the live site accepts the unsubscribe links. It
 * records who was sent the issue (as hashes, not addresses) in reports/, so running it again after an
 * interruption carries on where it stopped. Keep that file: without it a second run would send again.
 *
 * Uses .env.local, which points at the PRODUCTION subscriber list and the live Resend account.
 */
import { loadEnvConfig } from '@next/env';
loadEnvConfig(process.cwd());

import { createHash } from 'crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { createClient } from '@supabase/supabase-js';
import { RESEND_BATCH_LIMIT, sendEmailBatch } from '@/lib/email';
import { ISSUE_ID, issueLinks, ukTechRoboticsBrief } from '@/lib/newsletter-issue-uk-tech-robotics';
import { newsletterRecipients } from '@/lib/newsletter-recipients';
import { newsletterLink } from '@/lib/newsletter-tokens';

const OUT = join(process.cwd(), 'reports');
const SENT_LOG = join(OUT, `newsletter-${ISSUE_ID}.sent.log`);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

/** Problems that would leave readers with dead links or no working unsubscribe. */
async function findProblems(sampleEmail: string): Promise<string[]> {
  const pages = issueLinks().map(async (url) => {
    const res = await fetch(url).catch(() => null);
    return res?.ok ? null : `Not live (${res?.status ?? 'no answer'}): ${url}`;
  });
  // Opening the link only shows a confirm button, so this unsubscribes nobody. It fails when this computer signs
  // links with a different secret from the live site.
  const unsubscribe = (async () => {
    const link = newsletterLink('unsubscribe', sampleEmail);
    if (!link.startsWith('https://groundviewnews.com/')) return 'Links do not point at https://groundviewnews.com: check NEXT_PUBLIC_SITE_URL.';
    const page = await fetch(link).then((r) => r.text()).catch(() => '');
    return page.includes('Confirm unsubscribe')
      ? null
      : 'The live site does not accept the unsubscribe links made here: UNSUBSCRIBE_TOKEN_SECRET (or WRITER_RATE_LIMIT_SECRET) must match production.';
  })();
  return (await Promise.all([...pages, unsubscribe])).filter((p): p is string => Boolean(p));
}

async function main() {
  const args = process.argv.slice(2);
  const test = args[0] === '--test';
  const send = args[0] === '--send';
  if (args.length !== (test ? 2 : send ? 1 : 0) || (test && !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(args[1]))) {
    throw new Error('Use no option (preview), --test you@example.com, or --send.');
  }

  if (test) {
    const to = args[1].toLowerCase();
    for (const p of await findProblems(to)) console.warn(`Warning: ${p}`);
    await sendEmailBatch([ukTechRoboticsBrief(to, '')], `${ISSUE_ID}/test/${Date.now()}`);
    console.log(`Test copy sent to ${to}. Its unsubscribe link is real and works for that address.`);
    return;
  }

  mkdirSync(OUT, { recursive: true });
  const sample = ukTechRoboticsBrief('reader@example.com', 'Reader');
  if (!send) {
    writeFileSync(join(OUT, `newsletter-${ISSUE_ID}.html`), sample.html);
    writeFileSync(join(OUT, `newsletter-${ISSUE_ID}.txt`), sample.text);
    console.log(`Preview written to reports/newsletter-${ISSUE_ID}.html and .txt`);
  }

  const problems = await findProblems('reader@example.com');
  for (const p of problems) console.warn(`${send ? 'Blocked' : 'Must be fixed before sending'}: ${p}`);
  if (send && problems.length > 0) throw new Error('Nothing was sent.');

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
  const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { recipients, skippedSuppressed } = await newsletterRecipients(supabase);

  const already = new Set(existsSync(SENT_LOG) ? readFileSync(SENT_LOG, 'utf8').split('\n') : []);
  const todo = recipients.filter((r) => !already.has(hash(r.email)));
  console.log(`Recipients: ${todo.length} to send, ${recipients.length - todo.length} already sent, ${skippedSuppressed} skipped (unsubscribed or bounced).`);
  if (!send) {
    console.log('Preview only: nothing was sent.');
    return;
  }

  for (let i = 0; i < todo.length; i += RESEND_BATCH_LIMIT) {
    const batch = todo.slice(i, i + RESEND_BATCH_LIMIT);
    const messages = batch.map((r) => ukTechRoboticsBrief(r.email, r.firstName));
    await sendEmailBatch(messages, `${ISSUE_ID}/${hash(JSON.stringify(messages))}`);
    appendFileSync(SENT_LOG, batch.map((r) => hash(r.email) + '\n').join(''));
    console.log(`Sent ${i + batch.length} of ${todo.length}`);
    await new Promise((resolve) => setTimeout(resolve, 600)); // stay under Resend's rate limit
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
