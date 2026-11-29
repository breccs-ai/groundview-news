'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { WRITER_RETURN_KEY, WRITER_STORAGE_KEY, getWriterAuthClient } from '@/lib/writer-auth-client';
import { supabase } from '@/lib/supabase';

// Where Google sends a writer back to. It turns the one-time code into a signed-in session (kept, so the writer
// dashboard sees it) and sends the writer on to the page they started from. It does NOT approve anyone: a new
// writer still has to submit the application, and every application still waits for editorial approval.
export default function WriterCallbackPage() {
  const [message, setMessage] = useState('Signing you in…');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    (async () => {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');
      const providerError = params.get('error_description') || params.get('error');
      let returnTo = '/journalists/login';
      try {
        const stored = window.sessionStorage.getItem(WRITER_RETURN_KEY);
        window.sessionStorage.removeItem(WRITER_RETURN_KEY);
        if (stored && stored.startsWith('/') && !stored.startsWith('//')) returnTo = stored;
      } catch {
        /* ignore */
      }
      try {
        if (providerError) {
          console.error('[writer google sign-in] refused:', providerError);
          setFailed(true);
          setMessage('Google did not complete the sign-in (' + providerError.slice(0, 120) + '). Please try again, or use your email and password.');
          return;
        }
        if (!code) throw new Error('missing code');
        const writerClient = getWriterAuthClient();
        const { data, error } = await writerClient.auth.exchangeCodeForSession(code);
        if (error || !data.session) throw new Error(error?.message || 'no session');
        // Hand the finished session to the site's main client (the one the dashboard reads), then clear this
        // client's own copy.
        const handed = await supabase.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        });
        if (handed.error) throw new Error(handed.error.message);
        // Clear this client's own copy from the browser only. Do NOT call signOut here: even a "local" sign-out
        // ends the session on the server, and it is the same session the main client now holds.
        try {
          window.localStorage.removeItem(WRITER_STORAGE_KEY);
          window.localStorage.removeItem(WRITER_STORAGE_KEY + '-code-verifier');
        } catch {
          /* ignore */
        }
        window.location.replace(returnTo);
      } catch (e) {
        console.error('[writer google sign-in] failed:', e);
        setFailed(true);
        setMessage('Google sign-in did not complete. Please try again, or use your email and password.');
      }
    })();
  }, []);

  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md w-full bg-white border border-gray-200 rounded-sm p-8 text-center">
        <p className="text-2xl font-bold text-gray-900 mb-4" style={{ fontFamily: 'Playfair Display, Georgia, serif' }}>
          Ground View <span style={{ color: '#d4a017' }}>News</span>
        </p>
        <p className={`text-sm ${failed ? 'text-red-600' : 'text-gray-600'}`}>{message}</p>
        {failed && (
          <p className="mt-6 text-xs text-gray-500">
            <Link href="/journalists/login" className="underline hover:text-amber-700">Back to the sign-in page</Link>
          </p>
        )}
      </div>
    </main>
  );
}
