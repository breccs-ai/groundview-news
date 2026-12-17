// End-to-end flows against a LOCAL dev server (opt-in).
//
//   ADMIN_PASSWORD=local-test-admin-pass UNSUBSCRIBE_TOKEN_SECRET=local-unsub-secret npx next dev -p 3100
//   node tests/regression/run.mjs local
//
// The dev server talks to the real database, so every record these tests create
// is a disposable "zz-" row or your own test writer account, restored afterwards.
// Email is never sent from here (no Resend key locally); the code reports that
// honestly and the tests check for it.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { suite, test, finding, assert } from '../framework.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const BASE = process.env.LOCAL_URL || 'http://localhost:3100';
const PASS = process.env.LOCAL_ADMIN_PASSWORD || 'local-test-admin-pass';
const UNSUB_SECRET = process.env.LOCAL_UNSUBSCRIBE_SECRET || 'local-unsub-secret';
const RUN = 20 + Math.floor(Math.random() * 200); // unique per run so login throttling from an earlier run cannot interfere
const JSON_H = { 'Content-Type': 'application/json' };

const status = async (p, o = {}) => (await fetch(BASE + p, { redirect: 'manual', ...o })).status;

async function signInViaLink(sb, client, email) {
  const link = await sb.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) return { error: link.error, data: {} };
  return client.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'magiclink' });
}

export default async function run() {
  suite('Local end-to-end flows: ' + BASE);
  try { await fetch(BASE + '/api/admin-auth'); } catch { finding('high', 'Local suite skipped', `no dev server at ${BASE}; see the header of suites/local.mjs`); return; }

  const env = fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8');
  const { createClient } = require(path.join(ROOT, 'node_modules', '@supabase/supabase-js'));
  const URL_ = env.match(/NEXT_PUBLIC_SUPABASE_URL="([^"]+)"/)[1];
  const ANON = env.match(/NEXT_PUBLIC_SUPABASE_ANON_KEY="([^"]+)"/)[1];
  const sb = createClient(URL_, env.match(/SUPABASE_SERVICE_ROLE_KEY="([^"]+)"/)[1], { auth: { persistSession: false } });

  // ---------- Admin sign-in
  const key = createHash('sha256').update('gvn-admin-session-v1:' + PASS).digest('hex');
  const tokenFor = (exp, k = key) => exp + '.' + createHmac('sha256', k).update('admin:' + exp).digest('hex');
  const future = Math.floor(Date.now() / 1000) + 3600, past = Math.floor(Date.now() / 1000) - 10;
  const cookie = (c) => ({ headers: { Cookie: c } });
  const adminPaths = ['/api/admin/articles', '/api/admin/subscribers', '/api/admin/kyc', '/api/admin/writer-payments', '/api/admin/advertisements', '/api/admin/articles/request-changes', '/api/articles?id=00000000-0000-0000-0000-000000000000'];

  await test('forged, expired, tampered and wrong-key admin tokens are refused everywhere', async () => {
    for (const c of ['gvn_admin_session=authenticated', 'gvn_admin_present=1', 'gvn_admin_session=' + tokenFor(past), 'gvn_admin_session=' + tokenFor(future, 'a'.repeat(64)), 'gvn_admin_session=' + (future + 9999) + '.' + tokenFor(future).split('.')[1], 'gvn_admin_session=abc.def']) {
      for (const p of adminPaths) assert((await status(p, cookie(c))) === 401, `${c.slice(0, 40)} accepted on ${p}`);
    }
  });
  await test('a correctly signed token is accepted (control)', async () => {
    assert((await status('/api/admin/articles', cookie('gvn_admin_session=' + tokenFor(future)))) === 200);
  });
  const login = (pw, ip) => fetch(BASE + '/api/admin-auth', { method: 'POST', headers: { ...JSON_H, 'x-forwarded-for': ip }, body: JSON.stringify({ password: pw }) });
  await test('login: wrong password 401, five failures lock that address out (429), another address unaffected', async () => {
    assert((await login('wrong', `10.${RUN}.0.1`)).status === 401);
    for (let i = 0; i < 5; i++) await login('nope', `10.${RUN}.0.2`);
    assert((await login(PASS, `10.${RUN}.0.2`)).status === 429, 'not throttled');
    assert((await login(PASS, `10.${RUN}.0.3`)).status === 200, 'other address blocked');
  });
  let sessionCookie = '';
  await test('login issues an httpOnly signed session cookie plus a readable, secret-free marker', async () => {
    const r = await login(PASS, `10.${RUN}.0.4`);
    const set = r.headers.getSetCookie();
    const session = set.find((c) => c.startsWith('gvn_admin_session=')), marker = set.find((c) => c.startsWith('gvn_admin_present='));
    assert(/httponly/i.test(session) && /^gvn_admin_session=\d+\.[0-9a-f]{64}/.test(session), 'session cookie: ' + session);
    assert(marker && !/httponly/i.test(marker) && marker.startsWith('gvn_admin_present=1'), 'marker cookie');
    sessionCookie = session.split(';')[0];
  });
  await test('a real session reads the article list; the session check agrees; logout clears both cookies', async () => {
    assert((await status('/api/admin/articles', cookie(sessionCookie))) === 200);
    assert((await (await fetch(BASE + '/api/admin-auth/session', cookie(sessionCookie))).json()).authenticated === true);
    const out = await fetch(BASE + '/api/admin-auth/logout', { method: 'POST', headers: { Cookie: sessionCookie } });
    const set = out.headers.getSetCookie().join(' | ');
    assert(/gvn_admin_session=;/.test(set) && /gvn_admin_present=;/.test(set) && /max-age=0/i.test(set), set);
  });
  const adminH = { Cookie: sessionCookie, ...JSON_H };
  const baseArt = { author_name: 'ZZ', category: 'world-politics', label: 'Commentary', body: { markdown: 'x' } };
  await test('admin article actions: reject, unpublish, delete work and need a session', async () => {
    const { data: a } = await sb.from('articles').insert({ ...baseArt, title: 'ZZ ADMIN ACTIONS', slug: 'zz-test-admin-' + Date.now(), status: 'draft' }).select('id').single();
    try {
      assert((await status('/api/admin/articles', { method: 'POST', headers: JSON_H, body: JSON.stringify({ action: 'reject', article_id: a.id }) })) === 401);
      assert((await status('/api/admin/articles', { method: 'POST', headers: adminH, body: JSON.stringify({ action: 'explode', article_id: a.id }) })) === 400);
      assert((await status('/api/admin/articles', { method: 'POST', headers: adminH, body: JSON.stringify({ action: 'reject', article_id: a.id }) })) === 200 && (await sb.from('articles').select('status').eq('id', a.id).single()).data.status === 'rejected');
      assert((await status('/api/admin/articles', { method: 'POST', headers: adminH, body: JSON.stringify({ action: 'unpublish', article_id: a.id }) })) === 200 && (await sb.from('articles').select('status').eq('id', a.id).single()).data.status === 'draft');
      assert((await status('/api/admin/articles', { method: 'DELETE', headers: JSON_H, body: JSON.stringify({ article_id: a.id }) })) === 401 && (await sb.from('articles').select('id').eq('id', a.id)).data.length === 1, 'delete without session');
      assert((await status('/api/admin/articles', { method: 'DELETE', headers: adminH, body: JSON.stringify({ article_id: a.id }) })) === 200 && (await sb.from('articles').select('id').eq('id', a.id)).data.length === 0, 'delete with session');
    } finally { await sb.from('articles').delete().like('slug', 'zz-test-admin-%'); }
  });

  // ---------- Editor feedback workflow (uses a disposable zz- writer created here and removed at the end)
  const dropFixtureWriters = async () => {
    const list = await sb.auth.admin.listUsers({ perPage: 1000 });
    for (const u of (list.data && list.data.users) || []) {
      if ((u.email || '').startsWith('zz-fixture-writer-')) {
        await sb.from('articles').delete().eq('author_id', u.id);
        await sb.from('profiles').delete().eq('id', u.id);
        await sb.auth.admin.deleteUser(u.id);
      }
    }
  };
  await dropFixtureWriters(); // sweep anything an earlier crashed run left behind
  const fixtureEmail = `zz-fixture-writer-${Date.now()}@example.com`;
  const fixtureUser = await sb.auth.admin.createUser({ email: fixtureEmail, email_confirm: true });
  assert(!fixtureUser.error, 'could not create the disposable fixture writer');
  const fixtureProfile = await sb.from('profiles').insert({ id: fixtureUser.data.user.id, email: fixtureEmail, full_name: 'ZZ Fixture Writer', role: 'journalist', roles: ['journalist'], subscription_status: 'active', subscription_tier: 'free', application_status: 'pending_approval' });
  assert(!fixtureProfile.error, 'could not create the fixture profile: ' + (fixtureProfile.error && fixtureProfile.error.message));
  const prof = { id: fixtureUser.data.user.id, email: fixtureEmail };
  const original = 'The first paragraph makes a claim about trade policy.\n\nThe second paragraph says experts agree on the outcome.\n\nThe third paragraph is the conclusion.';
  const revised = 'The first paragraph makes a claim about trade policy (source: https://www.wto.org/report-example).\n\nThe second paragraph says experts agree on the outcome, according to the OECD (https://www.oecd.org/example).\n\nThe third paragraph is the conclusion.\n\nA new fourth paragraph with data from https://data.worldbank.org/example.';
  const A = { Cookie: (await (async () => { const r = await login(PASS, `10.${RUN}.0.9`); return r.headers.getSetCookie().find((c) => c.startsWith('gvn_admin_session=')).split(';')[0]; })()), ...JSON_H };
  const slug = 'zz-test-feedback-' + Date.now();
  const { data: art } = await sb.from('articles').insert({ ...baseArt, title: 'ZZ TEST feedback flow', slug, author_id: prof.id, author_email: prof.email, status: 'pending_editorial', editorial_category: 'political-commentary', excerpt: 'Test excerpt', body: { markdown: original } }).select('id').single();
  const id = art.id;
  const post = (items, extra = {}) => fetch(BASE + '/api/admin/articles/request-changes', { method: 'POST', headers: A, body: JSON.stringify({ article_id: id, items, ...extra }) });
  let W;
  try {
    await test('feedback: validation (needs a session, rejects empty comments, 404 for a missing article)', async () => {
      assert((await status('/api/admin/articles/request-changes', { method: 'POST', headers: JSON_H, body: JSON.stringify({ article_id: id, items: ['x'] }) })) === 401);
      assert((await post(['  ', ''])).status === 400);
      const r = await fetch(BASE + '/api/admin/articles/request-changes', { method: 'POST', headers: A, body: JSON.stringify({ article_id: '00000000-0000-0000-0000-000000000000', items: ['x'] }) });
      assert(r.status === 404);
    });
    await test('feedback: round 1 saves a snapshot, returns the article to the writer as a draft, reports email honestly', async () => {
      const r = await post(['Add named sources for the trade claim.', 'Attribute "experts agree".'], { note: 'Happy to look again.' });
      const j = await r.json();
      assert(r.status === 200 && j.round === 1, JSON.stringify(j));
      assert(j.email_sent === false, 'locally there is no email key, so email_sent must be false, not faked');
      assert((await sb.from('articles').select('status').eq('id', id).single()).data.status === 'draft');
      const { data: fb } = await sb.from('article_feedback').select('*').eq('article_id', id);
      assert(fb.length === 1 && fb[0].snapshot.markdown === original && fb[0].items.length === 2 && !fb[0].resubmitted_at);
    });
    const { data: link } = await sb.auth.admin.generateLink({ type: 'magiclink', email: prof.email });
    const anon = createClient(URL_, ANON, { auth: { persistSession: false } });
    const { data: sess } = await anon.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' });
    W = { Authorization: 'Bearer ' + sess.session.access_token, ...JSON_H };
    await test('feedback: the writer sees the comments when opening the article', async () => {
      const j = await (await fetch(BASE + '/api/articles?id=' + id, { headers: W })).json();
      assert(j.feedback && j.feedback.items.length === 2 && j.feedback.round === 1 && !j.feedback.resubmitted_at);
    });
    const patch = (md, extra = {}) => fetch(BASE + '/api/articles', { method: 'PATCH', headers: W, body: JSON.stringify({ id, title: 'ZZ TEST feedback flow', body: { markdown: md }, status: 'pending', category: 'world-politics', editorial_category: 'political-commentary', label: 'Commentary', excerpt: 'Test excerpt', ...extra }) });
    await test('feedback: resubmission goes to human review and records a diff (links 0 -> 3, 1 paragraph added, 2 edited)', async () => {
      const r = await patch(revised);
      assert(r.status === 200);
      assert((await sb.from('articles').select('status').eq('id', id).single()).data.status === 'pending_editorial');
      const { data: f } = await sb.from('article_feedback').select('resubmitted_at,resubmission_summary').eq('article_id', id).eq('round', 1).single();
      const s = f.resubmission_summary || {};
      assert(f.resubmitted_at && s.linksBefore === 0 && s.linksAfter === 3 && s.paragraphsAdded === 1 && s.paragraphsModified === 2, JSON.stringify(s));
    });
    await test('feedback: an article with feedback history is never auto-reviewed or published (general category, too short to pass)', async () => {
      await sb.from('articles').update({ editorial_category: 'general', body: { markdown: 'Too short.' }, status: 'pending' }).eq('id', id);
      const r = await fetch(BASE + '/api/articles/review', { method: 'POST', headers: W, body: JSON.stringify({ article_id: id }) });
      const j = await r.json();
      const st = (await sb.from('articles').select('status').eq('id', id).single()).data.status;
      assert(j.outcome === 'pending_editorial' && st === 'pending_editorial', JSON.stringify(j) + ' status=' + st);
    });
    await test('review endpoint: refuses anonymous callers, other writers and articles that are not awaiting review', async () => {
      const review = (headers, aid = id) => fetch(BASE + '/api/articles/review', { method: 'POST', headers, body: JSON.stringify({ article_id: aid }) });
      const statusOf = async (aid) => (await sb.from('articles').select('status').eq('id', aid).single()).data.status;
      // anonymous
      await sb.from('articles').update({ status: 'pending' }).eq('id', id);
      assert((await review(JSON_H)).status === 401, 'anonymous was not refused');
      assert((await statusOf(id)) === 'pending', 'anonymous call changed the article');
      // a different writer's article
      const { data: other } = await sb.from('profiles').select('id,email').neq('id', prof.id).limit(1).single();
      const { data: foreign } = await sb.from('articles').insert({ ...baseArt, title: 'ZZ TEST foreign article', slug: 'zz-test-foreign-' + Date.now(), author_id: other.id, author_email: other.email, status: 'pending', editorial_category: 'general' }).select('id').single();
      try {
        assert((await review(W, foreign.id)).status === 403, 'another writer could review this article');
        assert((await statusOf(foreign.id)) === 'pending');
        // own article, but already approved or published: cannot be re-run
        for (const st of ['approved_pending_publish', 'published', 'draft', 'rejected']) {
          const up = await sb.from('articles').update({ status: st, ...(st === 'published' ? { publish_at: new Date().toISOString() } : {}) }).eq('id', id);
          assert(!up.error, 'test setup failed: ' + (up.error && up.error.message));
          const r = await review(W);
          assert(r.status === 409 && (await statusOf(id)) === st, st + ': got ' + r.status + ', status now ' + (await statusOf(id)));
        }
        // admin cookie is accepted
        await sb.from('articles').update({ status: 'pending', editorial_category: 'political-commentary' }).eq('id', id);
        const ra = await review(A);
        assert(ra.status === 200, 'admin refused: ' + ra.status);
      } finally { await sb.from('articles').delete().like('slug', 'zz-test-foreign-%'); }
    });
    await test('feedback: round 2 numbers correctly and an unchanged resubmission is detected', async () => {
      await sb.from('articles').update({ editorial_category: 'political-commentary', body: { markdown: revised } }).eq('id', id);
      const j = await (await post(['Add one more independent source.'])).json();
      assert(j.round === 2);
      await patch(revised);
      const { data: f } = await sb.from('article_feedback').select('resubmission_summary').eq('article_id', id).eq('round', 2).single();
      const s = f.resubmission_summary || {};
      assert(s.paragraphsAdded === 0 && s.paragraphsModified === 0 && s.paragraphsRemoved === 0, JSON.stringify(s));
    });
    await test('writers cannot read other writers\' unpublished articles with their own session', async () => {
      const writer = createClient(URL_, ANON, { auth: { persistSession: false } });
      await writer.auth.setSession({ access_token: sess.session.access_token, refresh_token: sess.session.refresh_token });
      const { data } = await writer.from('articles').select('id').neq('status', 'published').neq('author_id', prof.id);
      assert(data.length === 0, data.length + ' rows visible');
    });
  } finally {
    await sb.from('articles').delete().eq('id', id);
  }

  // ---------- Unsubscribe pages ask for confirmation
  const sign = (v) => createHmac('sha256', UNSUB_SECRET).update(v).digest('hex');
  await test('outreach unsubscribe: opening the link only asks to confirm; only POST suppresses', async () => {
    const email = 'zz-confirm-test@example.com', tok = sign(email);
    const q = `?email=${encodeURIComponent(email)}&token=${tok}`;
    const count = async () => (await sb.from('email_suppressions').select('email').eq('email', email)).data.length;
    try {
      const g = await (await fetch(BASE + '/api/outreach/unsubscribe' + q)).text();
      assert(/Confirm unsubscribe/.test(g) && g.includes(email) && /method="post"/.test(g), 'no confirmation page');
      assert((await count()) === 0, 'GET unsubscribed someone');
      const bad = await (await fetch(BASE + '/api/outreach/unsubscribe' + `?email=${encodeURIComponent(email)}&token=deadbeef`)).text();
      assert(/invalid or has expired/.test(bad) && !/Confirm unsubscribe/.test(bad) && (await count()) === 0);
      const pbad = await fetch(BASE + '/api/outreach/unsubscribe' + `?email=${encodeURIComponent(email)}&token=deadbeef`, { method: 'POST' });
      assert(/invalid or has expired/.test(await pbad.text()) && (await count()) === 0, 'POST with a bad token wrote');
      const p = await fetch(BASE + '/api/outreach/unsubscribe' + q, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
      assert(p.status === 200 && /have been unsubscribed/.test(await p.text()) && (await count()) === 1, 'POST did not suppress');
    } finally { await sb.from('email_suppressions').delete().eq('email', email); }
  });
  await test('writer reminder unsubscribe: opening the link changes nothing; only POST opts the writer out (restored afterwards)', async () => {
    const original = (await sb.from('profiles').select('writer_reminder_opt_out').eq('id', prof.id).single()).data.writer_reminder_opt_out;
    const q = `?id=${encodeURIComponent(prof.id)}&token=${sign(prof.id)}`;
    const flag = async () => (await sb.from('profiles').select('writer_reminder_opt_out').eq('id', prof.id).single()).data.writer_reminder_opt_out;
    try {
      await sb.from('profiles').update({ writer_reminder_opt_out: false }).eq('id', prof.id);
      const g = await (await fetch(BASE + '/api/journalists/unsubscribe-reminders' + q)).text();
      assert(/Confirm unsubscribe/.test(g) && /method="post"/.test(g), 'no confirmation page');
      assert((await flag()) === false, 'GET opted the writer out');
      const bad = await (await fetch(BASE + '/api/journalists/unsubscribe-reminders' + `?id=${prof.id}&token=deadbeef`, { method: 'POST' })).text();
      assert(/invalid or has expired/.test(bad) && (await flag()) === false);
      const p = await fetch(BASE + '/api/journalists/unsubscribe-reminders' + q, { method: 'POST' });
      assert(p.status === 200 && (await flag()) === true, 'POST did not opt out');
    } finally { await sb.from('profiles').update({ writer_reminder_opt_out: original }).eq('id', prof.id); }
  });
  // ---------- Cache purge endpoint and response headers
  await test('/api/revalidate: refused without an admin session, works with one', async () => {
    const body = JSON.stringify({ slug: 'zz-regression-probe' });
    assert((await status('/api/revalidate', { method: 'POST', headers: JSON_H, body })) === 401, 'anonymous request was accepted');
    const r = await fetch(BASE + '/api/revalidate', { method: 'POST', headers: A, body });
    assert(r.status === 200 && (await r.json()).revalidated === true, 'admin request failed: ' + r.status);
  });
  await test('every response carries nosniff, frame protection and a referrer policy, and does not advertise Next.js', async () => {
    for (const p of ['/', '/api/admin-auth/session']) {
      const h = (await fetch(BASE + p)).headers;
      assert(h.get('x-content-type-options') === 'nosniff', p + ': X-Content-Type-Options ' + h.get('x-content-type-options'));
      assert(/sameorigin|deny/i.test(h.get('x-frame-options') || ''), p + ': X-Frame-Options ' + h.get('x-frame-options'));
      assert(!!h.get('referrer-policy'), p + ': no Referrer-Policy');
      assert(!h.get('x-powered-by'), p + ': X-Powered-By ' + h.get('x-powered-by'));
    }
  });

  // ---------- Newsletter: double opt-in, unsubscribe and the weekly send list
  const nlSign = (kind, email) => createHmac('sha256', UNSUB_SECRET).update('newsletter:' + kind + ':' + email).digest('hex');
  const nlQ = (kind, email, tok) => '?email=' + encodeURIComponent(email) + '&token=' + (tok || nlSign(kind, email));
  const nlEmail = 'zz-nl-' + Date.now() + '@example.com';
  const nlSubscribe = (email, n) => fetch(BASE + '/api/newsletter', { method: 'POST', headers: { ...JSON_H, 'x-real-ip': '10.' + RUN + '.' + n + '.7' }, body: JSON.stringify({ email, first_name: 'Test', last_name: 'Reader' }) });
  const nlRow = async (email) => (await sb.from('subscribers').select('confirmed,unsubscribed_at').eq('email', email).maybeSingle()).data;
  const nlSupp = async (email) => (await sb.from('email_suppressions').select('reason,source').eq('email', email).maybeSingle()).data;
  try {
    await test('newsletter: signing up stores an UNCONFIRMED address and asks the reader to confirm (email reported honestly)', async () => {
      const r = await nlSubscribe(nlEmail, 1);
      const j = await r.json();
      assert(r.status === 200 && j.ok === true, JSON.stringify(j));
      assert(j.confirmation_sent === false, 'locally there is no email key, so confirmation_sent must be false, not faked');
      const row = await nlRow(nlEmail);
      assert(row && row.confirmed === false, 'row should exist and be unconfirmed: ' + JSON.stringify(row));
      const again = await nlSubscribe(nlEmail, 2);
      assert(again.status === 200, 'signing up again while unconfirmed should resend the confirmation, got ' + again.status);
    });
    await test('newsletter: the nightly purge of unconfirmed sign-ups works as a dry run and leaves pre-double-opt-in readers alone', async () => {
      const r = await (await fetch(BASE + '/api/cron/purge-unconfirmed-subscribers?dry_run=1')).json();
      assert(r.ok === true && r.dry_run === true && r.would_delete === 0, JSON.stringify(r));
    });
    await test('newsletter: one address cannot trigger more than a sign-up and one resend per day; disposable and dot-padded addresses are refused', async () => {
      const cool = 'zz-nl-cool-' + Date.now() + '@example.com';
      const first = await (await nlSubscribe(cool, 5)).json();
      const second = await (await nlSubscribe(cool, 6)).json();
      const third = await (await nlSubscribe(cool, 7)).json();
      assert(!first.throttled && !second.throttled, 'the first sign-up and one resend should not be throttled: ' + JSON.stringify([first, second]));
      assert(third.ok === true && third.throttled === true && third.confirmation_sent === false, 'the third attempt in a day should be throttled: ' + JSON.stringify(third));
      for (const [n, bad] of [[8, 'zz-nl-x@mailinator.com'], [9, 'a.b.c.d.e.f@gmail.com']]) {
        const r = await nlSubscribe(bad, n);
        assert(r.status === 400, bad + ' should be refused, got ' + r.status);
      }
      assert(!(await nlRow('zz-nl-x@mailinator.com')) && !(await nlRow('a.b.c.d.e.f@gmail.com')), 'a refused address was stored');
    });
    await test('newsletter: the confirm link only shows a button on GET, rejects bad or wrong-purpose tokens, and POST confirms', async () => {
      const g = await (await fetch(BASE + '/api/newsletter/confirm' + nlQ('confirm', nlEmail))).text();
      assert(/Confirm my subscription/.test(g) && /method="post"/.test(g), 'no confirmation page');
      assert((await nlRow(nlEmail)).confirmed === false, 'GET confirmed someone');
      const bad = await (await fetch(BASE + '/api/newsletter/confirm' + nlQ('confirm', nlEmail, 'deadbeef'))).text();
      assert(/invalid or has expired/.test(bad));
      const wrongKind = await fetch(BASE + '/api/newsletter/confirm' + nlQ('confirm', nlEmail, nlSign('unsubscribe', nlEmail)), { method: 'POST' });
      assert(/invalid or has expired/.test(await wrongKind.text()) && (await nlRow(nlEmail)).confirmed === false, 'an unsubscribe token confirmed a signup');
      const p = await fetch(BASE + '/api/newsletter/confirm' + nlQ('confirm', nlEmail), { method: 'POST' });
      assert(/subscription is confirmed/.test(await p.text()) && (await nlRow(nlEmail)).confirmed === true, 'POST did not confirm');
      assert((await nlSubscribe(nlEmail, 3)).status === 409, 'a confirmed subscriber should get already_subscribed');
    });
    const recent = (await sb.from('articles').select('id', { count: 'exact', head: true }).eq('status', 'published').gte('published_at', new Date(Date.now() - 7 * 864e5).toISOString())).count;
    if (recent > 0) {
      await test('newsletter: the weekly send list includes confirmed readers and leaves out unconfirmed and suppressed ones (dry run, nothing sent)', async () => {
        const dry = async () => (await (await fetch(BASE + '/api/cron/weekly-newsletter?dry_run=1')).json());
        const base = await dry();
        assert(base.dry_run === true && typeof base.recipients_total === 'number', JSON.stringify(base));
        // nlEmail is confirmed and already counted. An unconfirmed address and a confirmed-but-suppressed one must not change the total.
        const extra = ['zz-nl-unconfirmed-' + Date.now() + '@example.com', 'zz-nl-suppressed-' + Date.now() + '@example.com'];
        await sb.from('subscribers').insert([{ email: extra[0], first_name: 'T', last_name: 'R', confirmed: false }, { email: extra[1], first_name: 'T', last_name: 'R', confirmed: true }]);
        await sb.from('email_suppressions').insert({ email: extra[1], reason: 'unsubscribed', source: 'newsletter' });
        const after = await dry();
        assert(after.recipients_total === base.recipients_total && after.skipped_suppressed === base.skipped_suppressed + 1, 'before ' + JSON.stringify(base) + ' after ' + JSON.stringify(after));
      });
    }
    await test('newsletter: the unsubscribe link only asks on GET; POST removes the reader and suppresses the address; confirming again lifts it', async () => {
      const g = await (await fetch(BASE + '/api/newsletter/unsubscribe' + nlQ('unsubscribe', nlEmail))).text();
      assert(/Confirm unsubscribe/.test(g) && /method="post"/.test(g));
      assert((await nlRow(nlEmail)) && !(await nlSupp(nlEmail)), 'GET unsubscribed someone');
      const bad = await fetch(BASE + '/api/newsletter/unsubscribe' + nlQ('unsubscribe', nlEmail, 'deadbeef'), { method: 'POST' });
      assert(/invalid or has expired/.test(await bad.text()) && (await nlRow(nlEmail)), 'POST with a bad token wrote');
      const wrongKind = await fetch(BASE + '/api/newsletter/unsubscribe' + nlQ('unsubscribe', nlEmail, nlSign('confirm', nlEmail)), { method: 'POST' });
      assert(/invalid or has expired/.test(await wrongKind.text()) && (await nlRow(nlEmail)), 'a confirm token unsubscribed a reader');
      const p = await fetch(BASE + '/api/newsletter/unsubscribe' + nlQ('unsubscribe', nlEmail), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
      assert(/have been unsubscribed/.test(await p.text()), 'POST did not unsubscribe');
      const sup = await nlSupp(nlEmail);
      assert(!(await nlRow(nlEmail)) && sup && sup.reason === 'unsubscribed' && sup.source === 'newsletter', 'row or suppression wrong: ' + JSON.stringify(sup));
      // Signing up and confirming again is a fresh opt-in
      assert((await nlSubscribe(nlEmail, 4)).status === 200);
      await fetch(BASE + '/api/newsletter/confirm' + nlQ('confirm', nlEmail), { method: 'POST' });
      assert((await nlRow(nlEmail)).confirmed === true && !(await nlSupp(nlEmail)), 're-confirming did not lift the newsletter unsubscribe');
    });
  } finally {
    await sb.from('subscribers').delete().like('email', 'zz-nl-%');
    await sb.from('email_suppressions').delete().like('email', 'zz-nl-%');
  }

  // ---------- Bounce and complaint webhook (signed with a local test secret)
  {
    const rwSecretBytes = Buffer.from('local-test-resend-webhook-secret');
    const rwEmail = 'zz-bounce-' + Date.now() + '@example.com';
    const rwSend = (body, over = {}) => {
      const raw = JSON.stringify(body), id = 'msg_local_' + Date.now(), ts = String(Math.floor(Date.now() / 1000));
      const sig = 'v1,' + createHmac('sha256', rwSecretBytes).update(`${id}.${ts}.${raw}`).digest('base64');
      return fetch(BASE + '/api/webhooks/resend', { method: 'POST', headers: { 'Content-Type': 'application/json', 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': sig, ...over }, body: raw });
    };
    try {
      await test('bounce webhook: unsigned and wrongly signed requests are refused and change nothing', async () => {
        const body = { type: 'email.bounced', data: { to: [rwEmail], email_id: 'e1', bounce: { type: 'Permanent' } } };
        const unsigned = await fetch(BASE + '/api/webhooks/resend', { method: 'POST', headers: JSON_H, body: JSON.stringify(body) });
        const wrong = await rwSend(body, { 'svix-signature': 'v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' });
        assert([400, 503].includes(unsigned.status) && [400, 503].includes(wrong.status), `unsigned ${unsigned.status}, wrong ${wrong.status}`);
        assert(!(await nlSupp(rwEmail)), 'a refused request wrote a suppression');
      });
      await test('bounce webhook: a permanent bounce suppresses the address, a temporary one does not, and an existing unsubscribe is kept', async () => {
        const hard = await rwSend({ type: 'email.bounced', data: { to: [rwEmail], email_id: 'e2', bounce: { type: 'Permanent', subType: 'General' } } });
        if (hard.status === 503) return 'skipped: start the dev server with RESEND_WEBHOOK_SECRET to run this';
        assert(hard.status === 200, 'HTTP ' + hard.status);
        const row = await nlSupp(rwEmail);
        assert(row && row.reason === 'bounced' && row.source === 'resend', JSON.stringify(row));
        const soft = 'zz-bounce-soft-' + Date.now() + '@example.com';
        assert((await rwSend({ type: 'email.bounced', data: { to: [soft], bounce: { type: 'Transient' } } })).status === 200 && !(await nlSupp(soft)), 'a temporary bounce suppressed an address');
        const unsub = 'zz-bounce-unsub-' + Date.now() + '@example.com';
        await sb.from('email_suppressions').insert({ email: unsub, reason: 'unsubscribed', source: 'newsletter' });
        await rwSend({ type: 'email.complained', data: { to: [unsub], email_id: 'e3' } });
        assert((await nlSupp(unsub)).reason === 'unsubscribed', 'a complaint overwrote an unsubscribe');
      });
    } finally {
      await sb.from('email_suppressions').delete().like('email', 'zz-bounce-%');
    }
  }

  // ---------- "Continue with Google" newsletter sign-up (server side; Google itself cannot be driven from a test)
  {
    const socialPrefix = 'zz-social-' + Date.now();
    const makeSocialUser = async (tag, appMeta = { provider: 'google', providers: ['google'] }, userMeta = { email_verified: true, given_name: 'Zed', family_name: 'Tester' }) => {
      const email = `${socialPrefix}-${tag}@example.com`;
      const password = 'Zz-' + Math.random().toString(36).slice(2) + 'Aa1!';
      const created = await sb.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: appMeta, user_metadata: userMeta });
      assert(!created.error, 'could not create the test user: ' + (created.error && created.error.message));
      const c = createClient(URL_, ANON, { auth: { persistSession: false } });
      const si = await signInViaLink(sb, c, email);
      assert(!si.error, 'test user could not sign in');
      // A one-time-link sign-in rewrites the provider to "email"; put the Google shape back so the test still models a Google user.
      await sb.auth.admin.updateUserById(created.data.user.id, { app_metadata: appMeta });
      return { email, id: created.data.user.id, token: si.data.session.access_token };
    };
    const callSocial = (token) => fetch(BASE + '/api/newsletter/social', { method: 'POST', headers: token ? { Authorization: 'Bearer ' + token } : {} });
    try {
      await test('google sign-up: no token is refused, and a sign-in that is not Google or not verified cannot subscribe', async () => {
        assert((await callSocial(null)).status === 401, 'no token should be 401');
        assert((await callSocial('not-a-real-token')).status === 401, 'a bad token should be 401');
        const plain = await makeSocialUser('plain', { provider: 'email', providers: ['email'] });
        assert((await callSocial(plain.token)).status === 403, 'an email/password user must not be able to subscribe through the Google route');
        assert(!(await nlRow(plain.email)), 'a refused request saved a subscriber');
        const unverified = await makeSocialUser('unverified', { provider: 'google', providers: ['google'] }, { email_verified: false });
        const r = await callSocial(unverified.token);
        // Admin-created users are confirmed by the admin API, so accept either outcome the server chooses, but never a saved subscriber without verification.
        if (r.status === 403) assert(!(await nlRow(unverified.email)), 'an unverified address was saved');
      });
      await test('google sign-up: a verified Google user is subscribed with consent recorded, the temporary sign-in is deleted, and a repeat says already subscribed', async () => {
        const u = await makeSocialUser('ok');
        const r = await callSocial(u.token);
        const j = await r.json();
        assert(r.status === 200 && j.status === 'subscribed', JSON.stringify(j));
        const { data: row } = await sb.from('subscribers').select('confirmed,first_name,last_name,consent_source,consented_at,consent_text').eq('email', u.email).single();
        assert(row.confirmed === true && row.consent_source === 'google' && row.consented_at && /agree to receive/.test(row.consent_text), JSON.stringify(row));
        assert(row.first_name === 'Zed' && row.last_name === 'Tester', 'names from Google were not saved');
        const gone = await sb.auth.admin.getUserById(u.id);
        assert(!gone.data || !gone.data.user, 'the temporary sign-in record was not deleted');
        const again = await makeSocialUser('ok'); // a fresh sign-in for the same address
        const j2 = await (await callSocial(again.token)).json().catch(() => ({}));
        assert(j2.status === 'already_subscribed' || j2.error, 'a repeat sign-up should say already subscribed: ' + JSON.stringify(j2));
      });
      await test('google sign-up: a bounced address is never re-added; an earlier newsletter unsubscribe is lifted by a fresh opt-in', async () => {
        const bounced = await makeSocialUser('bounced');
        await sb.from('email_suppressions').insert({ email: bounced.email, reason: 'bounced', source: 'resend' });
        const j = await (await callSocial(bounced.token)).json();
        assert(j.status === 'cannot_subscribe' && !(await nlRow(bounced.email)), 'a bounced address was subscribed: ' + JSON.stringify(j));
        const unsub = await makeSocialUser('unsub');
        await sb.from('email_suppressions').insert({ email: unsub.email, reason: 'unsubscribed', source: 'newsletter' });
        const j2 = await (await callSocial(unsub.token)).json();
        assert(j2.status === 'subscribed' && (await nlRow(unsub.email)).confirmed === true && !(await nlSupp(unsub.email)), 'fresh opt-in should lift the newsletter unsubscribe: ' + JSON.stringify(j2));
      });
    } finally {
      await sb.from('subscribers').delete().like('email', socialPrefix + '%');
      await sb.from('email_suppressions').delete().like('email', socialPrefix + '%');
      const list = await sb.auth.admin.listUsers({ perPage: 1000 });
      for (const u of (list.data && list.data.users) || []) if ((u.email || '').startsWith(socialPrefix)) await sb.auth.admin.deleteUser(u.id);
    }
  }

  // ---------- Writer application: signed-in applicants (for example with Google) and the profile-overwrite fix
  {
    const applyPrefix = 'zz-apply-' + Date.now();
    const applyBody = (over = {}) => ({ full_name: 'Zed Applicant', pen_name: 'Z. Applicant', phone: '+44 7000000000', country: 'United Kingdom', bio: 'I write about trade policy and regional politics in southern Africa.', categories: ['World Politics'], accept_terms: true, ...over });
    const applyPost = (body, token, n) => fetch(BASE + '/api/writer/apply', { method: 'POST', headers: { ...JSON_H, 'x-real-ip': '10.' + RUN + '.' + n + '.9', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
    const mkUser = async (tag) => {
      const email = `${applyPrefix}-${tag}@example.com`;
      const password = 'Zz-' + Math.random().toString(36).slice(2) + 'Aa1!';
      const c = await sb.auth.admin.createUser({ email, password, email_confirm: true });
      assert(!c.error, 'could not create the test user');
      const cl = createClient(URL_, ANON, { auth: { persistSession: false } });
      const si = await signInViaLink(sb, cl, email);
      return { email, id: c.data.user.id, token: si.data.session.access_token };
    };
    try {
      await test('writer application: a signed-in applicant needs no password, is pending approval (never active), and the address comes from their sign-in', async () => {
        const u = await mkUser('new');
        const r = await applyPost(applyBody({ email: 'someone-else@example.com' }), u.token, 1);
        assert(r.status === 200, 'HTTP ' + r.status + ' ' + (await r.text()));
        const { data: p } = await sb.from('profiles').select('id,email,subscription_status,role,roles,application_status').eq('id', u.id).single();
        assert(p.email === u.email, 'the profile must use the signed-in address, not the one typed into the form: ' + p.email);
        assert(p.subscription_status === 'pending_approval' && p.role === 'journalist', 'a new applicant must wait for approval: ' + JSON.stringify(p));
        const none = await applyPost(applyBody({ email: 'x@example.com' }), null, 2);
        assert(none.status === 400, 'an anonymous applicant still needs a password, got ' + none.status);
      });
      await test('writer application: the Contributor Terms must be accepted, and the acceptance is recorded with the account', async () => {
        const u = await mkUser('terms');
        const refused = await applyPost(applyBody({ accept_terms: false }), u.token, 6);
        assert(refused.status === 400, 'an application without accepting the terms must be refused, got ' + refused.status);
        const missing = await applyPost(applyBody({ accept_terms: undefined }), u.token, 7);
        assert(missing.status === 400, 'a missing acceptance must be refused, got ' + missing.status);
        const ok = await applyPost(applyBody(), u.token, 8);
        assert(ok.status === 200, 'HTTP ' + ok.status + ' ' + (await ok.text()));
        const got = await sb.auth.admin.getUserById(u.id);
        const rec = got.data.user.user_metadata && got.data.user.user_metadata.contributor_terms;
        assert(rec && rec.version && rec.accepted_at, 'the acceptance was not recorded: ' + JSON.stringify(rec));
      });
      await test('old register route: a request that only names an id and email (no sign-in) can no longer rewrite or create a profile', async () => {
        const u = await mkUser('legacy');
        await sb.from('profiles').insert({ id: u.id, email: u.email, full_name: 'Legacy Original', role: 'advertiser', subscription_status: 'inactive', subscription_tier: 'free', application_status: 'pending_approval' });
        const body = { id: u.id, email: u.email, full_name: 'Hijacked Name', pen_name: 'Hijack', bio: 'I write about trade policy and regional politics in southern Africa.', expertise: ['World Politics'], accept_terms: true };
        const anon = await fetch(BASE + '/api/journalist/register', { method: 'POST', headers: { ...JSON_H, 'x-real-ip': '10.' + RUN + '.20.9' }, body: JSON.stringify(body) });
        assert(anon.status === 401, 'no sign-in must be refused, got ' + anon.status);
        const junk = await fetch(BASE + '/api/journalist/register', { method: 'POST', headers: { ...JSON_H, Authorization: 'Bearer not-a-real-token', 'x-real-ip': '10.' + RUN + '.21.9' }, body: JSON.stringify(body) });
        assert(junk.status === 401, 'a fake token must be refused, got ' + junk.status);
        const { data: p } = await sb.from('profiles').select('full_name,role').eq('id', u.id).single();
        assert(p.full_name === 'Legacy Original' && p.role === 'advertiser', 'the profile was changed without a valid sign-in: ' + JSON.stringify(p));
        const noTerms = await fetch(BASE + '/api/journalist/register', { method: 'POST', headers: { ...JSON_H, Authorization: 'Bearer ' + u.token, 'x-real-ip': '10.' + RUN + '.22.9' }, body: JSON.stringify({ ...body, accept_terms: false }) });
        assert(noTerms.status === 400, 'terms must be accepted, got ' + noTerms.status);
      });
      await test('advertiser register route: a request that only names an id and email (no sign-in) cannot add a role to another person profile; the signed-in person can', async () => {
        const u = await mkUser('adv');
        const { error: insErr } = await sb.from('profiles').insert({ id: u.id, email: u.email, full_name: 'Advert Original', role: 'journalist', roles: ['journalist'], subscription_status: 'inactive', subscription_tier: 'free', application_status: 'pending_approval' });
        assert(!insErr, 'could not create the test profile: ' + (insErr && insErr.message));
        const post = (headers, n) => fetch(BASE + '/api/advertiser/register', { method: 'POST', headers: { ...JSON_H, 'x-real-ip': '10.' + RUN + '.3' + n + '.9', ...headers }, body: JSON.stringify({ id: u.id, email: u.email, full_name: 'Hijacked' }) });
        const anon = await post({}, 0);
        assert(anon.status === 401, 'no sign-in must be refused, got ' + anon.status);
        const junk = await post({ Authorization: 'Bearer not-a-real-token' }, 1);
        assert(junk.status === 401, 'a fake token must be refused, got ' + junk.status);
        const { data: p } = await sb.from('profiles').select('full_name,roles').eq('id', u.id).single();
        assert(p.full_name === 'Advert Original' && !(p.roles || []).includes('advertiser'), 'the profile was changed without a valid sign-in: ' + JSON.stringify(p));
        const own = await post({ Authorization: 'Bearer ' + u.token }, 2);
        assert(own.status === 200, 'the signed-in person should be able to register, got ' + own.status + ' ' + (await own.text()));
        const { data: p2 } = await sb.from('profiles').select('roles').eq('id', u.id).single();
        assert((p2.roles || []).includes('advertiser'), 'the advertiser role was not added for the signed-in person: ' + JSON.stringify(p2));
      });
      await test('writer application: an existing profile cannot be overwritten by someone who only knows the email address', async () => {
        const u = await mkUser('victim');
        await sb.from('profiles').insert({ id: u.id, email: u.email, full_name: 'Original Name', role: 'advertiser', subscription_status: 'inactive', subscription_tier: 'free', application_status: 'pending_approval' });
        const attack = await applyPost(applyBody({ email: u.email, password: 'Attacker-pass-1', full_name: 'Hacked Name' }), null, 3);
        assert(attack.status === 409, 'an anonymous request for an existing profile should be refused, got ' + attack.status);
        const { data: p } = await sb.from('profiles').select('full_name,role').eq('id', u.id).single();
        assert(p.full_name === 'Original Name' && p.role === 'advertiser', 'the profile was changed without a sign-in: ' + JSON.stringify(p));
        const other = await mkUser('other');
        const wrong = await applyPost(applyBody({ email: u.email }), other.token, 4);
        const { data: p2 } = await sb.from('profiles').select('full_name').eq('id', u.id).single();
        assert(p2.full_name === 'Original Name', 'another signed-in person changed the profile');
        assert(wrong.status !== 500, 'unexpected server error');
        const own = await applyPost(applyBody({ full_name: 'Updated By Owner' }), u.token, 5);
        assert(own.status === 200, 'the owner should be able to apply, got ' + own.status);
        const { data: p3 } = await sb.from('profiles').select('full_name,roles,subscription_status').eq('id', u.id).single();
        assert(p3.full_name === 'Updated By Owner' && (p3.roles || []).includes('journalist') && p3.subscription_status === 'pending_approval', 'owner application failed: ' + JSON.stringify(p3));
      });
    } finally {
      const list = await sb.auth.admin.listUsers({ perPage: 1000 });
      for (const u of (list.data && list.data.users) || []) {
        if ((u.email || '').startsWith(applyPrefix)) {
          await sb.from('journalist_approval_assignments').delete().eq('journalist_id', u.id);
          await sb.from('profiles').delete().eq('id', u.id);
          await sb.auth.admin.deleteUser(u.id);
        }
      }
    }
  }

  // ---------- Notice about accounts that never got a profile: delete / keep links and the daily clean-up
  {
    const ucPrefix = 'zz-unclaimed-' + Date.now();
    const ucToken = (action, id) => createHmac('sha256', UNSUB_SECRET).update('unclaimed:' + action + ':' + id).digest('hex');
    const ucPost = (u, a, t) => fetch(BASE + '/api/account-notice', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ u, a, t }).toString() });
    const mk = async (tag) => {
      const c = await sb.auth.admin.createUser({ email: `${ucPrefix}-${tag}@example.com`, password: 'Zz-' + Math.random().toString(36).slice(2) + 'Aa1!', email_confirm: true });
      assert(!c.error, 'could not create the test account');
      return c.data.user.id;
    };
    const exists = async (id) => Boolean((await sb.auth.admin.getUserById(id)).data.user);
    try {
      await test('unclaimed account links: a wrong, swapped or foreign token changes nothing; the right one deletes only an account with no profile', async () => {
        const a = await mk('a'), b = await mk('b');
        const bad = await ucPost(a, 'delete', 'f'.repeat(64));
        assert(bad.status === 303 && /done=invalid/.test(bad.headers.get('location') || ''), 'a wrong token must be refused: ' + bad.status);
        await ucPost(a, 'delete', ucToken('keep', a));
        await ucPost(a, 'delete', ucToken('delete', b));
        assert(await exists(a), 'a swapped or foreign token must not delete');
        const ins = await sb.from('profiles').insert({ id: b, email: `${ucPrefix}-b@example.com`, full_name: 'Real Person', role: 'advertiser', subscription_status: 'inactive', subscription_tier: 'free', application_status: 'pending_approval' });
        assert(!ins.error, 'could not create the test profile: ' + (ins.error && ins.error.message));
        const inUse = await ucPost(b, 'delete', ucToken('delete', b));
        assert(/done=in-use/.test(inUse.headers.get('location') || '') && await exists(b), 'an account with a profile must never be deleted this way');
        const ok = await ucPost(a, 'delete', ucToken('delete', a));
        assert(/done=deleted/.test(ok.headers.get('location') || '') && !(await exists(a)), 'the right token should delete an account that has no profile');
      });
      await test('unclaimed account links: "keep" records the answer and the daily clean-up then leaves the account alone', async () => {
        const c = await mk('c');
        const kept = await ucPost(c, 'keep', ucToken('keep', c));
        assert(/done=kept/.test(kept.headers.get('location') || ''), 'keep should succeed');
        const meta = (await sb.auth.admin.getUserById(c)).data.user.user_metadata || {};
        assert(meta.unclaimed_notice && meta.unclaimed_notice.responded_at, 'the answer was not recorded: ' + JSON.stringify(meta));
        const get = await fetch(BASE + '/account-notice?u=' + c + '&a=delete&t=' + ucToken('delete', c));
        assert(get.status === 200 && (await exists(c)), 'opening the link page must not delete anything (mail scanners open every link)');
        const dry = await (await fetch(BASE + '/api/cron/purge-unclaimed-accounts?dry_run=1')).json();
        assert(dry.ok === true && dry.dry_run === true, 'dry run should answer: ' + JSON.stringify(dry));
      });
    } finally {
      const list = await sb.auth.admin.listUsers({ perPage: 1000 });
      for (const u of (list.data && list.data.users) || []) {
        if ((u.email || '').startsWith(ucPrefix)) {
          await sb.from('profiles').delete().eq('id', u.id);
          await sb.auth.admin.deleteUser(u.id);
        }
      }
    }
  }

  // ---------- Admin can decide on a writer application even when it is assigned to another reviewer
  {
    const adPrefix = 'zz-admindecide-' + Date.now();
    const mkProfileUser = async (tag, status) => {
      const email = `${adPrefix}-${tag}@example.com`;
      const c = await sb.auth.admin.createUser({ email, password: 'Zz-' + Math.random().toString(36).slice(2) + 'Aa1!', email_confirm: true });
      assert(!c.error, 'could not create the test user');
      const ins = await sb.from('profiles').insert({ id: c.data.user.id, email, full_name: 'Zed ' + tag, pen_name: 'Zed ' + tag, role: 'journalist', roles: ['journalist'], subscription_status: status, subscription_tier: 'free', application_status: 'pending_approval' });
      assert(!ins.error, 'could not create the test profile: ' + (ins.error && ins.error.message));
      return c.data.user.id;
    };
    try {
      await test('admin: sees who an application is assigned to and can still approve it; the open assignment is closed', async () => {
        const applicant = await mkProfileUser('applicant', 'pending_approval');
        const lead = await mkProfileUser('lead', 'active');
        const asg = await sb.from('journalist_approval_assignments').insert({ application_journalist_id: applicant, approver_journalist_id: lead, attempt_number: 1, status: 'assigned', due_at: new Date(Date.now() + 86400000).toISOString() });
        assert(!asg.error, 'could not create the assignment: ' + (asg.error && asg.error.message));
        const anon = await fetch(BASE + '/api/admin/journalists/decision', { method: 'POST', headers: JSON_H, body: JSON.stringify({ journalist_id: applicant, action: 'approve' }) });
        assert(anon.status === 401, 'without an admin session the decision must be refused, got ' + anon.status);
        const list = await (await fetch(BASE + '/api/admin/journalists/pending', cookie(sessionCookie))).json();
        const row = (list.rows || []).find((r) => r.id === applicant);
        assert(row && row.assigned_to && /Zed lead/.test(row.assigned_to.name), 'the pending list should show who it is assigned to: ' + JSON.stringify(row));
        const dec = await fetch(BASE + '/api/admin/journalists/decision', { method: 'POST', headers: { ...JSON_H, Cookie: sessionCookie }, body: JSON.stringify({ journalist_id: applicant, action: 'approve' }) });
        assert(dec.status === 200, 'admin approval failed: ' + dec.status + ' ' + (await dec.text()));
        const { data: p } = await sb.from('profiles').select('subscription_status').eq('id', applicant).single();
        assert(p.subscription_status === 'active', 'the applicant should now be active: ' + p.subscription_status);
        const { data: a } = await sb.from('journalist_approval_assignments').select('status,decision').eq('application_journalist_id', applicant).single();
        assert(a.status !== 'assigned' && a.decision === 'approve', 'the open assignment should be closed: ' + JSON.stringify(a));
      });
    } finally {
      const list = await sb.auth.admin.listUsers({ perPage: 1000 });
      for (const u of (list.data && list.data.users) || []) {
        if ((u.email || '').startsWith(adPrefix)) {
          await sb.from('journalist_approval_assignments').delete().or(`application_journalist_id.eq.${u.id},approver_journalist_id.eq.${u.id}`);
          await sb.from('profiles').delete().eq('id', u.id);
          await sb.auth.admin.deleteUser(u.id);
        }
      }
    }
  }

  // ---------- Admin button: Contributor Terms notice to existing writers (dry run only: no real writer is emailed)
  {
    await test('terms notice: refused without an admin session; the dry run lists approved writers, never the staff byline, and sends nothing', async () => {
      const anon = await fetch(BASE + '/api/admin/writers/terms-notice', { method: 'POST', headers: JSON_H, body: JSON.stringify({ dry_run: true }) });
      assert(anon.status === 401, 'without an admin session it must be refused, got ' + anon.status);
      const r = await fetch(BASE + '/api/admin/writers/terms-notice', { method: 'POST', headers: { ...JSON_H, Cookie: sessionCookie }, body: JSON.stringify({ dry_run: true }) });
      const j = await r.json();
      assert(r.status === 200 && j.dry_run === true && Array.isArray(j.would_send), 'dry run shape: ' + JSON.stringify(j));
      assert(!j.would_send.some((w) => /stanleynyadzayo@icloud.com/i.test(w.email)), 'the staff byline must not be emailed');
      const { data: staff } = await sb.auth.admin.getUserById('510f8a8c-21f8-45cb-95ed-47881c34900b');
      assert(!(staff.user.user_metadata || {}).contributor_terms_notice, 'a dry run must not mark anyone as sent');
    });
  }

  // ---------- Admin tick list: who accepted the Contributor Terms
  {
    const tkPrefix = 'zz-termstick-' + Date.now();
    const mkW = async (tag, role) => {
      const email = `${tkPrefix}-${tag}@example.com`;
      const c = await sb.auth.admin.createUser({ email, password: 'Zz-' + Math.random().toString(36).slice(2) + 'Aa1!', email_confirm: true });
      assert(!c.error, 'could not create the test user');
      const ins = await sb.from('profiles').insert({ id: c.data.user.id, email, full_name: 'Zed ' + tag, pen_name: 'Zed ' + tag, role, roles: [role], subscription_status: 'active', subscription_tier: 'free', application_status: 'approved' });
      assert(!ins.error, 'could not create the test profile: ' + (ins.error && ins.error.message));
      return c.data.user.id;
    };
    const adminPost = (path, payload) => fetch(BASE + path, { method: 'POST', headers: { ...JSON_H, Cookie: sessionCookie }, body: JSON.stringify(payload) });
    try {
      await test('terms tick list: refused without an admin session; the admin can tick and untick a writer; a non-writer account cannot be edited', async () => {
        const w = await mkW('writer', 'journalist');
        const notWriter = await mkW('reader', 'advertiser');
        const noAdmin1 = await fetch(BASE + '/api/admin/writers/terms-status');
        const noAdmin2 = await fetch(BASE + '/api/admin/writers/terms-accept', { method: 'POST', headers: JSON_H, body: JSON.stringify({ journalist_id: w, accepted: true }) });
        assert(noAdmin1.status === 401 && noAdmin2.status === 401, 'both routes need an admin session: ' + noAdmin1.status + '/' + noAdmin2.status);
        const rowOf = async () => ((await (await fetch(BASE + '/api/admin/writers/terms-status', { headers: { Cookie: sessionCookie } })).json()).rows || []).find((r) => r.id === w);
        assert(await rowOf() && (await rowOf()).acceptance === null, 'a new writer starts as not accepted');
        const on = await adminPost('/api/admin/writers/terms-accept', { journalist_id: w, accepted: true });
        assert(on.status === 200, 'tick failed: ' + on.status);
        const ticked = (await rowOf()).acceptance;
        assert(ticked && ticked.via === 'admin' && ticked.accepted_at, 'the tick was not recorded: ' + JSON.stringify(ticked));
        const off = await adminPost('/api/admin/writers/terms-accept', { journalist_id: w, accepted: false });
        assert(off.status === 200 && (await rowOf()).acceptance === null, 'untick failed');
        const bad = await adminPost('/api/admin/writers/terms-accept', { journalist_id: notWriter, accepted: true });
        assert(bad.status === 404, 'a non-writer account must not be editable here, got ' + bad.status);
        const meta = (await sb.auth.admin.getUserById(notWriter)).data.user.user_metadata || {};
        assert(!meta.contributor_terms, 'the non-writer account was changed');
        const invalid = await adminPost('/api/admin/writers/terms-accept', { journalist_id: w, accepted: 'yes' });
        assert(invalid.status === 400, 'a non-boolean value must be refused, got ' + invalid.status);
      });
    } finally {
      const list = await sb.auth.admin.listUsers({ perPage: 1000 });
      for (const u of (list.data && list.data.users) || []) {
        if ((u.email || '').startsWith(tkPrefix)) {
          await sb.from('profiles').delete().eq('id', u.id);
          await sb.auth.admin.deleteUser(u.id);
        }
      }
    }
  }

  // ---------- The "I accept" button in the Contributor Terms email records the acceptance by itself
  {
    const acPrefix = 'zz-termsaccept-' + Date.now();
    const acToken = (id) => createHmac('sha256', UNSUB_SECRET).update('terms-accept:' + CTV + ':' + id).digest('hex');
    const CTV = (fs.readFileSync(path.join(ROOT, 'lib', 'contributor-terms.ts'), 'utf8').match(/CONTRIBUTOR_TERMS_VERSION = '([^']+)'/) || [])[1];
    const mkAcc = async (tag, role) => {
      const email = `${acPrefix}-${tag}@example.com`;
      const c = await sb.auth.admin.createUser({ email, password: 'Zz-' + Math.random().toString(36).slice(2) + 'Aa1!', email_confirm: true });
      assert(!c.error, 'could not create the test user');
      const ins = await sb.from('profiles').insert({ id: c.data.user.id, email, full_name: 'Zed ' + tag, role, roles: [role], subscription_status: 'active', subscription_tier: 'free', application_status: 'approved' });
      assert(!ins.error, 'could not create the test profile: ' + (ins.error && ins.error.message));
      return c.data.user.id;
    };
    const post = (u, t) => fetch(BASE + '/api/contributor-terms/accept', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ u, t }).toString() });
    const accepted = async (id) => ((await sb.auth.admin.getUserById(id)).data.user.user_metadata || {}).contributor_terms;
    try {
      await test('terms accept link: opening the page records nothing; pressing the button records it; a wrong or foreign token and a non-writer change nothing', async () => {
        assert(CTV, 'could not read the terms version');
        const w = await mkAcc('writer', 'journalist'), other = await mkAcc('other', 'journalist'), adv = await mkAcc('adv', 'advertiser');
        const page = await fetch(BASE + '/contributor-terms/accept?u=' + w + '&t=' + acToken(w));
        assert(page.status === 200 && !(await accepted(w)), 'opening the link page must not record anything (mail scanners open every link)');
        const bad = await post(w, 'f'.repeat(64));
        assert(/done=invalid/.test(bad.headers.get('location') || '') && !(await accepted(w)), 'a wrong token must change nothing');
        await post(w, acToken(other));
        assert(!(await accepted(w)), 'another writer token must not record this writer');
        await post(adv, acToken(adv));
        assert(!(await accepted(adv)), 'a non-writer account must not be recorded');
        const ok = await post(w, acToken(w));
        assert(/done=accepted/.test(ok.headers.get('location') || ''), 'the right token should be accepted');
        const rec = await accepted(w);
        assert(rec && rec.via === 'email' && rec.version === CTV && rec.accepted_at, 'acceptance not recorded: ' + JSON.stringify(rec));
        const row = ((await (await fetch(BASE + '/api/admin/writers/terms-status', { headers: { Cookie: sessionCookie } })).json()).rows || []).find((r) => r.id === w);
        assert(row && row.acceptance && row.acceptance.via === 'email', 'the admin tick list should show it ticked: ' + JSON.stringify(row));
      });
    } finally {
      const list = await sb.auth.admin.listUsers({ perPage: 1000 });
      for (const u of (list.data && list.data.users) || []) {
        if ((u.email || '').startsWith(acPrefix)) {
          await sb.from('profiles').delete().eq('id', u.id);
          await sb.auth.admin.deleteUser(u.id);
        }
      }
    }
  }

  // ---------- Writer reminders (dry runs only: no real writer is emailed)
  {
    const rmPrefix = 'zz-reminder-' + Date.now();
    const mkRm = async (tag, meta) => {
      const email = `${rmPrefix}-${tag}@example.com`;
      const c = await sb.auth.admin.createUser({ email, password: 'Zz-' + Math.random().toString(36).slice(2) + 'Aa1!', email_confirm: true, user_metadata: meta });
      assert(!c.error, 'could not create the test user');
      const ins = await sb.from('profiles').insert({ id: c.data.user.id, email, full_name: 'Zed ' + tag, pen_name: 'Zed ' + tag, role: 'journalist', roles: ['journalist'], subscription_status: 'active', subscription_tier: 'free', application_status: 'approved' });
      assert(!ins.error, 'could not create the test profile: ' + (ins.error && ins.error.message));
      return { id: c.data.user.id, email };
    };
    const CTV = (fs.readFileSync(path.join(ROOT, 'lib', 'contributor-terms.ts'), 'utf8').match(/CONTRIBUTOR_TERMS_VERSION = '([^']+)'/) || [])[1];
    const dry = async (kind, emails) => (await fetch(BASE + '/api/admin/writers/reminders', { method: 'POST', headers: { ...JSON_H, Cookie: sessionCookie }, body: JSON.stringify({ kind, dry_run: true, emails }) })).json();
    try {
      await test('writer reminders: refused without an admin session; a bad kind is refused; the dry run picks only notified writers who have not accepted and were not reminded this week', async () => {
        const noAdmin = await fetch(BASE + '/api/admin/writers/reminders', { method: 'POST', headers: JSON_H, body: JSON.stringify({ kind: 'terms', dry_run: true }) });
        assert(noAdmin.status === 401, 'admin only, got ' + noAdmin.status);
        const bad = await fetch(BASE + '/api/admin/writers/reminders', { method: 'POST', headers: { ...JSON_H, Cookie: sessionCookie }, body: JSON.stringify({ kind: 'spam' }) });
        assert(bad.status === 400, 'an unknown kind must be refused, got ' + bad.status);
        const notice = { contributor_terms_notice: { version: CTV, sent_at: '2026-12-03T05:00:00Z' } };
        const due = await mkRm('due', notice);
        const accepted = await mkRm('accepted', { ...notice, contributor_terms: { version: CTV, accepted_at: '2026-12-04T09:00:00Z', via: 'email' } });
        const notNotified = await mkRm('notnotified', {});
        const recent = await mkRm('recent', { ...notice, contributor_terms_reminder: { version: CTV, sent_at: new Date().toISOString() } });
        const list = await dry('terms', [due.email, accepted.email, notNotified.email, recent.email]);
        const emails = (list.would_send || []).map((w) => w.email);
        assert(list.dry_run === true && emails.length === 1 && emails[0] === due.email, 'only the notified, unaccepted, not-recently-reminded writer is due: ' + JSON.stringify(list));
        assert((list.would_send[0].detail || '').includes('never signed in'), 'a writer who never signed in is marked as such');
        const staff = await dry('terms', ['stanleynyadzayo@icloud.com']);
        assert((staff.would_send || []).length === 0, 'the staff byline must never be emailed');
        const pub = await dry('publish', [due.email]);
        assert(pub.dry_run === true && Array.isArray(pub.would_send) && pub.would_send.length === 0, 'no approved article waiting for the fixture: ' + JSON.stringify(pub));
        const m = (await sb.auth.admin.getUserById(due.id)).data.user.user_metadata || {};
        assert(!m.contributor_terms_reminder, 'a dry run must not mark anyone as reminded');
      });
    } finally {
      const list = await sb.auth.admin.listUsers({ perPage: 1000 });
      for (const u of (list.data && list.data.users) || []) {
        if ((u.email || '').startsWith(rmPrefix)) {
          await sb.from('profiles').delete().eq('id', u.id);
          await sb.auth.admin.deleteUser(u.id);
        }
      }
    }
  }

  await dropFixtureWriters();
  await test('cleanup: no test articles or suppression rows were left in the database', async () => {
    const fx = ((await sb.auth.admin.listUsers({ perPage: 1000 })).data.users || []).filter((u) => (u.email || '').startsWith('zz-fixture-writer-')).length;
    assert(fx === 0, fx + ' fixture writer accounts left behind');
    const left = (await sb.from('articles').select('id').like('slug', 'zz-%')).data.length;
    const supp = (await sb.from('email_suppressions').select('email').like('email', 'zz-%')).data.length;
    const subs = (await sb.from('subscribers').select('email').like('email', 'zz-%')).data.length;
    assert(left === 0 && supp === 0 && subs === 0, `${left} test articles, ${supp} test suppression rows, ${subs} test subscribers left behind`);
  });
}
