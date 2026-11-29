'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { GOOGLE_RETURN_KEY, getReaderAuthClient } from '@/lib/reader-auth-client';

type State = { kind: 'working' } | { kind: 'done'; message: string } | { kind: 'error'; message: string };

// Where Google sends the reader back to. It turns the one-time code into a session, asks the server to
// record the newsletter subscription, then discards the session. The reader sees one short message.
export default function AuthCallbackPage() {
  const [state, setState] = useState<State>({ kind: 'working' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');
      let rawReturn = '/';
      try {
        rawReturn = window.sessionStorage.getItem(GOOGLE_RETURN_KEY) || '/';
        window.sessionStorage.removeItem(GOOGLE_RETURN_KEY);
      } catch {
        /* ignore */
      }
      const providerError = params.get('error_description') || params.get('error');
      const returnTo = rawReturn.startsWith('/') && !rawReturn.startsWith('//') ? rawReturn : '/';
      const client = getReaderAuthClient();
      try {
        if (providerError) {
          console.error('[google sign-up] the sign-in was refused:', providerError);
          if (!cancelled) setState({ kind: 'error', message: 'Google did not complete the sign-in (' + providerError.slice(0, 120) + '). Please try again, or use the email form.' });
          return;
        }
        if (!code) throw new Error('missing code');
        const { data, error } = await client.auth.exchangeCodeForSession(code);
        if (error || !data.session) throw new Error(error?.message || 'no session');
        const res = await fetch('/api/newsletter/social', {
          method: 'POST',
          headers: { Authorization: `Bearer ${data.session.access_token}` },
        });
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && body.status === 'subscribed') {
          setState({ kind: 'done', message: 'You are subscribed. We have sent you a welcome email.' });
        } else if (res.ok && body.status === 'already_subscribed') {
          setState({ kind: 'done', message: 'You are already subscribed. Nothing more to do.' });
        } else if (body.status === 'cannot_subscribe') {
          setState({ kind: 'error', message: 'We cannot add this address automatically. Please contact info@groundviewnews.com.' });
        } else {
          setState({ kind: 'error', message: body.error || 'Something went wrong. Please try again, or use the email form.' });
        }
        window.setTimeout(() => { window.location.replace(returnTo); }, res.ok ? 3000 : 6000);
      } catch (e) {
        console.error('[google sign-up] failed:', e);
        if (!cancelled) setState({ kind: 'error', message: 'Google sign-in did not complete. Please try again, or use the email form.' });
      } finally {
        // The sign-in was only a way to prove the address: never leave a reader session behind.
        await client.auth.signOut().catch(() => {});
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md w-full bg-white border border-gray-200 rounded-sm p-8 text-center">
        <p className="text-2xl font-bold text-gray-900 mb-4" style={{ fontFamily: 'Playfair Display, Georgia, serif' }}>
          Ground View <span style={{ color: '#d4a017' }}>News</span>
        </p>
        {state.kind === 'working' && <p className="text-gray-600 text-sm">Finishing your sign-up…</p>}
        {state.kind === 'done' && <p className="text-green-700 text-sm font-medium">{state.message}</p>}
        {state.kind === 'error' && <p className="text-red-600 text-sm">{state.message}</p>}
        <p className="mt-6 text-xs text-gray-500">
          <Link href="/" className="underline hover:text-amber-700">Back to the homepage</Link>
        </p>
      </div>
    </main>
  );
}
