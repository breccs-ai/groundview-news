'use client';

import { useEffect, useState } from 'react';
import AdminShell from '@/components/AdminShell';
import StatCard from '@/components/admin/StatCard';
import { formatDate } from '@/lib/utils';

type Journalist = {
  id: string;
  name: string;
  email: string;
  join_date: string;
  subscription_tier: string;
  status: string;
  article_count: number;
  total_views: number;
  this_month_accruing_gbp: number;
  last_month_settled_gbp: number;
};

type PendingApplication = {
  id: string;
  email: string;
  full_name: string;
  pen_name: string | null;
  bio: string | null;
  expertise: string[] | null;
  phone: string | null;
  country: string | null;
  how_heard_about: string | null;
  created_at: string;
  assigned_to?: { name: string; due_at: string } | null;
};

type TermsRow = {
  id: string;
  name: string;
  email: string;
  notice_sent_at: string | null;
  acceptance: { version: string; accepted_at: string; via: 'application' | 'admin' | 'email' } | null;
};

type MonthSummary = {
  start: string;
  end: string;
  total_ad_revenue_gbp: number;
  net_revenue_gbp: number;
  journalist_pool_gbp: number;
  total_owed_gbp: number;
};

function gbp(n: number) {
  return `£${n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function MonthSummaryBlock({
  title,
  month,
  sharePercent,
}: {
  title: string;
  month: MonthSummary;
  sharePercent: number;
}) {
  return (
    <div className="p-5 bg-white border border-gray-200 rounded-sm">
      <h2 className="text-sm font-semibold text-gray-900 mb-1">{title}</h2>
      <p className="text-xs text-gray-500 mb-4">
        {formatDate(month.start)} — {formatDate(month.end)} · {sharePercent}% of net ad revenue to journalists
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Ad revenue" value={gbp(month.total_ad_revenue_gbp)} />
        <StatCard label="Net revenue" value={gbp(month.net_revenue_gbp)} />
        <StatCard label="Journalist pool" value={gbp(month.journalist_pool_gbp)} />
        <StatCard label="Total owed" value={gbp(month.total_owed_gbp)} />
      </div>
    </div>
  );
}

export default function AdminJournalistsPage() {
  const [journalists, setJournalists] = useState<Journalist[]>([]);
  const [thisMonth, setThisMonth] = useState<MonthSummary | null>(null);
  const [lastMonth, setLastMonth] = useState<MonthSummary | null>(null);
  const [sharePercent, setSharePercent] = useState(30);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<PendingApplication[]>([]);
  const [pendingLoading, setPendingLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const loadPending = async () => {
    setPendingLoading(true);
    const res = await fetch('/api/admin/journalists/pending', { credentials: 'include' });
    const body = await res.json().catch(() => ({}));
    setPending(res.ok ? ((body.rows || []) as PendingApplication[]) : []);
    if (!res.ok) setNotice({ kind: 'error', text: body.error || 'Could not load applications.' });
    setPendingLoading(false);
  };

  // Approving makes the writer active and emails them; rejecting emails a generic decline. Both are final, so ask first.
  const decide = async (a: PendingApplication, action: 'approve' | 'reject') => {
    const who = a.pen_name || a.full_name;
    const question =
      action === 'approve'
        ? `Approve ${who} (${a.email})? They become an active writer and are emailed.`
        : `Reject ${who} (${a.email})? They are emailed that their application was not accepted.`;
    if (!window.confirm(question)) return;
    setBusyId(a.id);
    setNotice(null);
    const res = await fetch('/api/admin/journalists/decision', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ journalist_id: a.id, action }),
    });
    const body = await res.json().catch(() => ({}));
    setBusyId(null);
    if (!res.ok) {
      setNotice({ kind: 'error', text: body.error || 'The decision could not be saved.' });
      return;
    }
    setNotice({ kind: 'ok', text: `${who} was ${action === 'approve' ? 'approved' : 'rejected'}.` });
    void loadPending();
  };

  // The one-off email asking writers who joined before the Contributor Terms existed to read and confirm them.
  const [termsBusy, setTermsBusy] = useState(false);
  const [termsNotice, setTermsNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const [termsRows, setTermsRows] = useState<TermsRow[]>([]);
  const [termsRowBusy, setTermsRowBusy] = useState<string | null>(null);

  const loadTermsRows = async () => {
    const res = await fetch('/api/admin/writers/terms-status', { credentials: 'include' });
    const body = await res.json().catch(() => ({}));
    if (res.ok) setTermsRows((body.rows || []) as TermsRow[]);
  };

  // Ticks (or unticks) that a writer accepted the terms, after their "I accept" reply.
  const toggleAccepted = async (row: TermsRow) => {
    const next = !row.acceptance;
    const question = next
      ? `Record that ${row.name} accepted the Contributor Terms?`
      : `Remove the recorded acceptance for ${row.name}?`;
    if (!window.confirm(question)) return;
    setTermsRowBusy(row.id);
    const res = await fetch('/api/admin/writers/terms-accept', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ journalist_id: row.id, accepted: next }),
    });
    const body = await res.json().catch(() => ({}));
    setTermsRowBusy(null);
    if (!res.ok) {
      setTermsNotice({ kind: 'error', text: body.error || 'Could not save.' });
      return;
    }
    void loadTermsRows();
  };

  // Reminders to approved writers: the terms not yet accepted, and approved articles still waiting to be published.
  const [remindBusy, setRemindBusy] = useState<string | null>(null);
  const [remindNotice, setRemindNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const sendReminder = async (kind: 'terms' | 'publish') => {
    setRemindBusy(kind);
    setRemindNotice(null);
    const post = (payload: object) =>
      fetch('/api/admin/writers/reminders', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, ...payload }),
      });
    const preview = await post({ dry_run: true });
    const pv = await preview.json().catch(() => ({}));
    if (!preview.ok) {
      setRemindNotice({ kind: 'error', text: pv.error || 'Could not prepare the list.' });
      setRemindBusy(null);
      return;
    }
    const would = (pv.would_send || []) as Array<{ name: string; email: string; detail: string }>;
    if (would.length === 0) {
      setRemindNotice({ kind: 'ok', text: 'Nobody needs this reminder right now (or they were reminded in the last 7 days).' });
      setRemindBusy(null);
      return;
    }
    const NL = String.fromCharCode(10);
    const lines = would.map((w) => `${w.name} (${w.email})${w.detail ? ': ' + w.detail : ''}`).join(NL);
    if (!window.confirm(`Send this reminder to ${would.length} writer(s)?${NL}${NL}${lines}${NL}${NL}A copy goes to info@groundviewnews.com.`)) {
      setRemindBusy(null);
      return;
    }
    const res = await post({});
    const body = await res.json().catch(() => ({}));
    setRemindBusy(null);
    if (!res.ok && !body.failed) {
      setRemindNotice({ kind: 'error', text: body.error || 'Sending failed.' });
      return;
    }
    const failed = (body.failed || []) as string[];
    setRemindNotice({
      kind: failed.length ? 'error' : 'ok',
      text: `Sent to ${(body.sent || []).length} writer(s).${failed.length ? ` Could not send to: ${failed.join(', ')}. Press the button again to retry those.` : ''}`,
    });
  };

  const sendTermsNotice = async () => {
    setTermsBusy(true);
    setTermsNotice(null);
    const post = (payload: object) =>
      fetch('/api/admin/writers/terms-notice', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    const preview = await post({ dry_run: true });
    const pv = await preview.json().catch(() => ({}));
    if (!preview.ok) {
      setTermsNotice({ kind: 'error', text: pv.error || 'Could not prepare the list.' });
      setTermsBusy(false);
      return;
    }
    const would = (pv.would_send || []) as Array<{ name: string; email: string }>;
    if (would.length === 0) {
      setTermsNotice({ kind: 'ok', text: 'Nothing to send: every approved writer has already been sent the notice.' });
      setTermsBusy(false);
      return;
    }
    const NL = String.fromCharCode(10);
    const names = would.map((w) => `${w.name} (${w.email})`).join(NL);
    const question = `Send the Contributor Terms email to these ${would.length} writer(s)?${NL}${NL}${names}${NL}${NL}A copy goes to info@groundviewnews.com.`;
    if (!window.confirm(question)) {
      setTermsBusy(false);
      return;
    }
    const res = await post({});
    const body = await res.json().catch(() => ({}));
    setTermsBusy(false);
    if (!res.ok && !body.failed) {
      setTermsNotice({ kind: 'error', text: body.error || 'Sending failed.' });
      return;
    }
    const failed = (body.failed || []) as string[];
    void loadTermsRows();
    setTermsNotice({
      kind: failed.length ? 'error' : 'ok',
      text: `Sent to ${(body.sent || []).length} writer(s).${failed.length ? ` Could not send to: ${failed.join(', ')}. Press the button again to retry those.` : ''}`,
    });
  };

  useEffect(() => {
    void loadPending();
    void loadTermsRows();
  }, []);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      const res = await fetch('/api/admin/journalists', { credentials: 'include' });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setJournalists((body.journalists || []) as Journalist[]);
        setThisMonth((body.this_month || null) as MonthSummary | null);
        setLastMonth((body.last_month || null) as MonthSummary | null);
        setSharePercent(Number(body.share_percent) || 30);
      }
      setLoading(false);
    })();
  }, []);

  return (
    <AdminShell>
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900" style={{ fontFamily: 'Playfair Display, Georgia, serif' }}>
          Journalists
        </h1>
        <p className="text-sm text-gray-500 mt-0.5">Contributors, readership, and monthly revenue share</p>
      </div>

      <section className="mb-8">
        <h2 className="text-lg font-bold text-gray-900 mb-1" style={{ fontFamily: 'Playfair Display, Georgia, serif' }}>
          Writer applications waiting for a decision
        </h2>
        <p className="text-sm text-gray-500 mb-3">{pendingLoading ? 'Loading…' : `${pending.length} pending`}</p>
        {notice && (
          <p className={`text-sm mb-3 px-3 py-2 border rounded-sm ${notice.kind === 'ok' ? 'bg-green-50 border-green-200 text-green-900' : 'bg-red-50 border-red-200 text-red-800'}`}>
            {notice.text}
          </p>
        )}
        {!pendingLoading && pending.length === 0 ? (
          <p className="p-6 text-sm text-gray-500 bg-white border border-gray-200 rounded-sm">No applications are waiting.</p>
        ) : (
          <div className="space-y-3">
            {pending.map((a) => (
              <article key={a.id} className="bg-white border border-gray-200 rounded-sm p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-gray-900">{a.full_name}</p>
                    <p className="text-sm text-gray-700">Pen name: {a.pen_name || 'Not provided'}</p>
                    {a.assigned_to && (
                      <p className="text-xs text-amber-800 mt-1">
                        Assigned to {a.assigned_to.name} (due {formatDate(a.assigned_to.due_at)}). You can still decide here as admin.
                      </p>
                    )}
                    <p className="text-xs text-gray-500 mt-0.5">
                      {a.email} · {a.phone || 'no phone'} · {a.country || 'no country'} · applied {formatDate(a.created_at)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() => void decide(a, 'approve')}
                      className="px-4 py-2 text-sm font-semibold bg-green-700 text-white rounded-sm hover:bg-green-600 disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() => void decide(a, 'reject')}
                      className="px-4 py-2 text-sm font-semibold bg-red-700 text-white rounded-sm hover:bg-red-600 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
                {a.bio && <p className="text-sm text-gray-700 mt-3 whitespace-pre-wrap">{a.bio}</p>}
                {(a.expertise || []).length > 0 && (
                  <p className="text-xs text-gray-600 mt-2">
                    <strong>Areas:</strong> {(a.expertise || []).join(', ')}
                  </p>
                )}
                {a.how_heard_about && <p className="text-xs text-gray-500 mt-1">Heard about us: {a.how_heard_about}</p>}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="mb-8 bg-white border border-gray-200 rounded-sm p-4">
        <h2 className="text-sm font-semibold text-gray-900">Contributor Terms notice</h2>
        <p className="text-xs text-gray-500 mt-1 mb-3">
          Emails approved writers who joined before the terms existed, asking them to read the{' '}
          <a href="/contributor-terms" className="underline" target="_blank" rel="noreferrer">Contributor Terms</a> and press
          &ldquo;I accept&rdquo; in the email. Their box below ticks by itself when they do. You see the recipients first. Nobody is emailed twice.
        </p>
        <button
          type="button"
          disabled={termsBusy}
          onClick={() => void sendTermsNotice()}
          className="px-4 py-2 text-sm font-semibold bg-gray-900 text-white rounded-sm hover:bg-blue-900 disabled:opacity-50"
        >
          {termsBusy ? 'Working…' : 'Send Contributor Terms notice'}
        </button>
        <div className="mt-4 pt-4 border-t border-gray-100">
          <p className="text-xs text-gray-500 mb-2">
            Reminders. You see the recipients first, and nobody is chased more than once a week.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={remindBusy !== null}
              onClick={() => void sendReminder('terms')}
              className="px-4 py-2 text-sm font-semibold bg-white border border-gray-300 text-gray-900 rounded-sm hover:border-gray-500 disabled:opacity-50"
            >
              {remindBusy === 'terms' ? 'Working…' : 'Remind writers who have not accepted the terms'}
            </button>
            <button
              type="button"
              disabled={remindBusy !== null}
              onClick={() => void sendReminder('publish')}
              className="px-4 py-2 text-sm font-semibold bg-white border border-gray-300 text-gray-900 rounded-sm hover:border-gray-500 disabled:opacity-50"
            >
              {remindBusy === 'publish' ? 'Working…' : 'Nudge writers with an approved article not yet published'}
            </button>
          </div>
          {remindNotice && (
            <p className={`text-sm mt-3 px-3 py-2 border rounded-sm ${remindNotice.kind === 'ok' ? 'bg-green-50 border-green-200 text-green-900' : 'bg-red-50 border-red-200 text-red-800'}`}>
              {remindNotice.text}
            </p>
          )}
        </div>
        {termsRows.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="text-left px-3 py-2 text-xs font-semibold uppercase text-gray-500">Writer</th>
                  <th className="text-left px-3 py-2 text-xs font-semibold uppercase text-gray-500">Notice sent</th>
                  <th className="text-left px-3 py-2 text-xs font-semibold uppercase text-gray-500">Accepted the terms</th>
                </tr>
              </thead>
              <tbody>
                {termsRows.map((r) => (
                  <tr key={r.id} className="border-b border-gray-100">
                    <td className="px-3 py-2">
                      <p className="font-medium text-gray-900">{r.name}</p>
                      <p className="text-xs text-gray-500">{r.email}</p>
                    </td>
                    <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{r.notice_sent_at ? formatDate(r.notice_sent_at) : '—'}</td>
                    <td className="px-3 py-2">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(r.acceptance)}
                          disabled={termsRowBusy === r.id}
                          onChange={() => void toggleAccepted(r)}
                          className="accent-green-700 h-4 w-4"
                          aria-label={`Accepted the Contributor Terms: ${r.name}`}
                        />
                        <span className="text-xs text-gray-600">
                          {r.acceptance
                            ? `${formatDate(r.acceptance.accepted_at)}${r.acceptance.via === 'admin' ? ' (recorded by you)' : r.acceptance.via === 'email' ? ' (pressed the button in the email)' : ' (on application)'}`
                            : 'Not yet'}
                        </span>
                      </label>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {termsNotice && (
          <p className={`text-sm mt-3 px-3 py-2 border rounded-sm ${termsNotice.kind === 'ok' ? 'bg-green-50 border-green-200 text-green-900' : 'bg-red-50 border-red-200 text-red-800'}`}>
            {termsNotice.text}
          </p>
        )}
      </section>

      {thisMonth && lastMonth && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <MonthSummaryBlock title="This month (accruing)" month={thisMonth} sharePercent={sharePercent} />
          <MonthSummaryBlock title="Last month (settled)" month={lastMonth} sharePercent={sharePercent} />
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded-sm overflow-hidden">
        {loading ? (
          <p className="p-8 text-sm text-gray-500 text-center">Loading…</p>
        ) : journalists.length === 0 ? (
          <p className="p-8 text-sm text-gray-500 text-center">No journalist accounts found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="text-left px-4 py-3 text-xs font-semibold uppercase text-gray-500">Name</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold uppercase text-gray-500">Email</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold uppercase text-gray-500">Tier</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold uppercase text-gray-500">Status</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold uppercase text-gray-500">Articles</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold uppercase text-gray-500">Total views</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold uppercase text-gray-500 whitespace-nowrap">
                    This month (accruing)
                  </th>
                  <th className="text-right px-4 py-3 text-xs font-semibold uppercase text-gray-500 whitespace-nowrap">
                    Last month (settled)
                  </th>
                  <th className="text-left px-4 py-3 text-xs font-semibold uppercase text-gray-500">Joined</th>
                </tr>
              </thead>
              <tbody>
                {journalists.map((j) => (
                  <tr key={j.id} className="border-b border-gray-100">
                    <td className="px-4 py-3 font-medium text-gray-900">{j.name}</td>
                    <td className="px-4 py-3 text-gray-600">{j.email}</td>
                    <td className="px-4 py-3 capitalize">{j.subscription_tier}</td>
                    <td className="px-4 py-3">{j.status}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{j.article_count}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{j.total_views.toLocaleString('en-GB')}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium text-amber-900">
                      {gbp(j.this_month_accruing_gbp)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-medium text-gray-800">
                      {gbp(j.last_month_settled_gbp)}
                    </td>
                    <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{formatDate(j.join_date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AdminShell>
  );
}
