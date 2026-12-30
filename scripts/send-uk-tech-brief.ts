/**
 * Previews and sends the one-off "UK Tech & Robotics Brief" newsletter issue.
 *
 * Preview (default, sends nothing): writes the HTML and plain-text versions to reports/.
 *   npx tsx scripts/send-uk-tech-brief.ts
 *
 * Ask the live site who would get it and what is blocking it (sends nothing):
 *   npx tsx scripts/send-uk-tech-brief.ts --check
 *
 * Send one copy to yourself:
 *   npx tsx scripts/send-uk-tech-brief.ts --test you@example.com
 *
 * Send to every confirmed subscriber, in batches of up to 100:
 *   npx tsx scripts/send-uk-tech-brief.ts --send
 *
 * The last three sign in to the live site with ADMIN_PASSWORD from .env.local and call /api/admin/newsletter-issue.
 * The email itself is built and sent there, because only the live site can sign working unsubscribe links.
 */
import { loadEnvConfig } from '@next/env';
loadEnvConfig(process.cwd());

import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { ADMIN_COOKIE } from '@/lib/admin-auth';
import { ISSUE_ID, ukTechRoboticsBrief } from '@/lib/newsletter-issue-uk-tech-robotics';

const SITE = 'https://groundviewnews.com';

async function callLiveSite(body: Record<string, unknown>) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) throw new Error('Missing ADMIN_PASSWORD.');
  const json = { 'Content-Type': 'application/json' };
  const login = await fetch(`${SITE}/api/admin-auth`, { method: 'POST', headers: json, body: JSON.stringify({ password }) });
  const cookie = login.headers.getSetCookie().find((c) => c.startsWith(`${ADMIN_COOKIE}=`))?.split(';')[0];
  if (!login.ok || !cookie) throw new Error(`Admin sign-in failed (${login.status}).`);

  const res = await fetch(`${SITE}/api/admin/newsletter-issue`, { method: 'POST', headers: { ...json, Cookie: cookie }, body: JSON.stringify(body) });
  console.log(JSON.stringify(await res.json().catch(() => ({ error: 'No readable answer' })), null, 2));
  if (!res.ok) throw new Error(`The live site answered ${res.status}.`);
}

async function main() {
  const [mode, value, ...rest] = process.argv.slice(2);
  if (mode === '--test' && value && rest.length === 0) return callLiveSite({ test: value });
  if (mode === '--check' && !value) return callLiveSite({});
  if (mode === '--send' && !value) return callLiveSite({ send: true });
  if (mode) throw new Error('Use no option (preview), --check, --test you@example.com, or --send.');

  const out = join(process.cwd(), 'reports');
  mkdirSync(out, { recursive: true });
  const sample = ukTechRoboticsBrief('reader@example.com', 'Reader');
  writeFileSync(join(out, `newsletter-${ISSUE_ID}.html`), sample.html);
  writeFileSync(join(out, `newsletter-${ISSUE_ID}.txt`), sample.text);
  console.log(`Preview written to reports/newsletter-${ISSUE_ID}.html and .txt. Nothing was sent.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
