'use client';

import { useEffect, useRef, useState } from 'react';
import type { TurnstileInstance } from '@marsidev/react-turnstile';
import TurnstileWidget, { TURNSTILE_ENABLED, resetTurnstile } from '@/components/TurnstileWidget';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { supabase } from '@/lib/supabase';
import { hasJournalistRole } from '@/lib/profile-roles';
import WriterGoogleButton from '@/components/WriterGoogleButton';

export default function JournalistLoginPage() {
  const router = useRouter();
  const [form, setForm] = useState({ email: '', password: '' });
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [showJournalistUpsell, setShowJournalistUpsell] = useState(false);
  // Cloudflare Turnstile token for the Supabase sign-in call (a token works once).
  const [captchaToken, setCaptchaToken] = useState<string | undefined>();
  const captcha = useRef<TurnstileInstance>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  // After any sign-in (password, or Google which returns to this page): journalists go to the dashboard,
  // everyone else is offered the contributor application.
  const routeSignedInUser = async (userId: string, email: string) => {
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role, roles')
      .eq('id', userId)
      .single();
    if (profileError && profileError.code !== 'PGRST116') {
      setErrorMsg('Could not load your profile. Please try again.');
      setStatus('error');
      return;
    }
    const row =
      profileError?.code === 'PGRST116'
        ? null
        : (profile as { role?: string | null; roles?: string[] | null } | null);
    if (hasJournalistRole(row)) {
      router.replace('/journalists/dashboard');
      return;
    }
    setForm((prev) => ({ ...prev, email: prev.email || email }));
    setShowJournalistUpsell(true);
    setStatus('idle');
  };

  // Returning from Google: the session already exists, so route the writer straight on.
  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      const u = data.session?.user;
      if (u?.id && u.identities?.some((i) => i.provider === 'google') && new URLSearchParams(window.location.search).get('google') !== 'skip') {
        setStatus('loading');
        await routeSignedInUser(u.id, String(u.email || ''));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus('loading');
    setErrorMsg('');
    setShowJournalistUpsell(false);

    const { data: authData, error } = await supabase.auth.signInWithPassword({
      email: form.email.trim(),
      password: form.password,
      options: { captchaToken },
    });
    resetTurnstile(captcha, setCaptchaToken);

    if (error) {
      const m = error.message.toLowerCase();
      setErrorMsg(
        m.includes('not confirmed')
          ? 'Please confirm your email address first: open the link in the message we sent you, then sign in.'
          : m.includes('captcha')
            ? 'The security check did not pass. Please wait a moment and try again.'
            : 'Incorrect email or password. Please try again.'
      );
      setStatus('error');
      return;
    }

    const user = authData.user;
    if (!user?.id) {
      setErrorMsg('Could not verify your session. Please try again.');
      setStatus('error');
      return;
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role, roles')
      .eq('id', user.id)
      .single();

    if (profileError && profileError.code !== 'PGRST116') {
      setErrorMsg('Could not load your profile. Please try again.');
      setStatus('error');
      return;
    }

    const row =
      profileError?.code === 'PGRST116'
        ? null
        : (profile as { role?: string | null; roles?: string[] | null } | null);

    const hasRole = hasJournalistRole(row);
    if (hasRole) {
      router.replace('/journalists/dashboard');
      return;
    }

    setShowJournalistUpsell(true);
    setStatus('idle');
  };

  const continueToContributorApplication = () => {
    router.replace(`/journalists/register?emailHint=${encodeURIComponent(form.email.trim())}`);
  };

  return (
    <>
      <Navbar />
      <main className="bg-white min-h-screen">
        <div style={{ backgroundColor: '#0f1f3d' }} className="py-14">
          <div className="max-w-lg mx-auto px-4 sm:px-6 text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-400 mb-3">Journalist Portal</p>
            <h1 className="text-3xl md:text-4xl font-bold text-white" style={{ fontFamily: 'Playfair Display, Georgia, serif' }}>
              Sign in
            </h1>
            <p className="mt-3 text-gray-400 text-sm">Access your contributor dashboard.</p>
          </div>
        </div>

        <div className="max-w-md mx-auto px-4 sm:px-6 py-14">
          {showJournalistUpsell ? (
            <div className="space-y-5">
              <p className="text-sm text-gray-800">
                Your account does not have journalist access. Would you like to add it?
              </p>
              <p className="text-xs text-gray-600">
                We will open the contributor application. After you submit it, the journalist role is added via the same registration process used for new accounts (you stay signed in).
              </p>
              <button
                type="button"
                onClick={() => continueToContributorApplication()}
                className="w-full py-3 bg-gray-900 hover:bg-blue-900 text-white font-semibold text-sm rounded-sm transition-colors"
              >
                Add journalist access — continue to application
              </button>
              <button
                type="button"
                onClick={async () => {
                  await supabase.auth.signOut();
                  setShowJournalistUpsell(false);
                }}
                className="w-full py-2.5 text-sm font-semibold text-gray-600 hover:text-gray-900"
              >
                Sign out and use a different account
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <WriterGoogleButton returnTo="/journalists/login" />
              <div>
                <label className="block text-xs font-semibold uppercase tracking-widest text-gray-500 mb-1.5">Email Address *</label>
                <input type="email" name="email" value={form.email} onChange={handleChange} required
                  className="w-full border border-gray-300 rounded-sm px-3 py-2.5 text-sm text-gray-900 focus:outline-none focus:border-blue-800 transition-colors"
                  placeholder="jane@example.com" />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-widest text-gray-500 mb-1.5">Password *</label>
                <input type="password" name="password" value={form.password} onChange={handleChange} required
                  className="w-full border border-gray-300 rounded-sm px-3 py-2.5 text-sm text-gray-900 focus:outline-none focus:border-blue-800 transition-colors"
                  placeholder="Your password" />
              </div>

              <TurnstileWidget captchaRef={captcha} onToken={setCaptchaToken} />

              {status === 'error' && <p className="text-sm text-red-600">{errorMsg}</p>}

              <button type="submit" disabled={status === 'loading' || (TURNSTILE_ENABLED && !captchaToken)}
                className="w-full py-3 bg-gray-900 hover:bg-blue-900 text-white font-semibold text-sm rounded-sm transition-colors disabled:opacity-60">
                {status === 'loading' ? 'Signing in…' : 'Sign In'}
              </button>
            </form>
          )}

          <p className="mt-6 text-center text-sm text-gray-500">
            No account yet?{' '}
            <Link href="/journalists/register" className="text-amber-700 hover:text-amber-900 underline">Register here</Link>
          </p>
        </div>
      </main>
      <Footer />
    </>
  );
}
