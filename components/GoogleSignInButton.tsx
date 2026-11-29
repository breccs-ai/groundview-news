'use client';

import { useState } from 'react';
import Link from 'next/link';
import { GOOGLE_SIGNIN_ENABLED } from '@/lib/feature-flags';
import { GOOGLE_CONSENT_NOTICE, GOOGLE_RETURN_KEY, getReaderAuthClient } from '@/lib/reader-auth-client';

type Props = { tone?: 'light' | 'dark' };

/** One-tap newsletter sign-up with Google. Renders nothing until Google sign-in has been set up (see lib/feature-flags.ts). */
export default function GoogleSignInButton({ tone = 'light' }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!GOOGLE_SIGNIN_ENABLED) return null;

  async function start() {
    setBusy(true);
    setError('');
    // Remember where the reader was. The return address itself must be EXACTLY the one on Supabase's
    // approved list (no query string), or Supabase sends the reader to the homepage instead.
    try {
      window.sessionStorage.setItem(GOOGLE_RETURN_KEY, window.location.pathname + window.location.hash);
    } catch {
      /* private mode: the reader simply lands on the homepage afterwards */
    }
    const { error: err } = await getReaderAuthClient().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (err) {
      setError('Could not start Google sign-in. Please use the email form instead.');
      setBusy(false);
    }
  }

  const dark = tone === 'dark';
  return (
    <div className="w-full">
      <button
        type="button"
        onClick={start}
        disabled={busy}
        className={`w-full inline-flex items-center justify-center gap-3 rounded-sm border px-4 py-3 text-sm font-semibold transition-colors disabled:opacity-60 ${
          dark ? 'bg-white text-gray-900 border-white hover:bg-gray-100' : 'bg-white text-gray-900 border-gray-300 hover:bg-gray-50'
        }`}
      >
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
          <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
          <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
        </svg>
        {busy ? 'Opening Google…' : 'Continue with Google'}
      </button>
      <p className={`mt-2 text-xs leading-relaxed ${dark ? 'text-gray-400' : 'text-gray-600'}`}>
        {GOOGLE_CONSENT_NOTICE}{' '}
        <Link href="/privacy-policy" className="underline hover:text-amber-600">
          Privacy Policy
        </Link>
        .
      </p>
      {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
      <div className="my-4 flex items-center gap-3 text-xs uppercase tracking-widest text-gray-400" aria-hidden="true">
        <span className={`h-px flex-1 ${dark ? 'bg-white/15' : 'bg-gray-200'}`} />
        or use your email
        <span className={`h-px flex-1 ${dark ? 'bg-white/15' : 'bg-gray-200'}`} />
      </div>
    </div>
  );
}
