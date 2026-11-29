'use client';

import { useState } from 'react';
import { GOOGLE_SIGNIN_ENABLED } from '@/lib/feature-flags';
import { WRITER_RETURN_KEY, getWriterAuthClient } from '@/lib/writer-auth-client';

type Props = {
  /** The page to come back to after Google (the apply form, the register form or the login page). */
  returnTo: string;
  label?: string;
};

/** "Continue with Google" for writers, shown beside the password option. Hidden until Google sign-in is switched on. */
export default function WriterGoogleButton({ returnTo, label = 'Continue with Google' }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!GOOGLE_SIGNIN_ENABLED) return null;

  async function start() {
    setBusy(true);
    setError('');
    try {
      window.sessionStorage.setItem(WRITER_RETURN_KEY, returnTo);
    } catch {
      /* private mode: the writer lands on the dashboard afterwards */
    }
    // The return address must match Supabase's approved list EXACTLY (no query string).
    const { error: err } = await getWriterAuthClient().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/writer-callback` },
    });
    if (err) {
      setError('Could not start Google sign-in. Please use your email and password instead.');
      setBusy(false);
    }
  }

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={start}
        disabled={busy}
        className="w-full inline-flex items-center justify-center gap-3 rounded-sm border border-gray-300 bg-white px-4 py-3 text-sm font-semibold text-gray-900 hover:bg-gray-50 transition-colors disabled:opacity-60"
      >
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
          <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
          <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
        </svg>
        {busy ? 'Opening Google…' : label}
      </button>
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
      <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-widest text-gray-400" aria-hidden="true">
        <span className="h-px flex-1 bg-gray-200" />
        or use email and password
        <span className="h-px flex-1 bg-gray-200" />
      </div>
    </div>
  );
}
