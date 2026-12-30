'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Mail } from 'lucide-react';
import GoogleSignInButton from '@/components/GoogleSignInButton';
import { NEWSLETTER_CONSENT, PROMOTIONS_CONSENT } from '@/lib/newsletter-consent';

type Props = {
  variant?: 'section' | 'inline';
};

export default function NewsletterSignup({ variant = 'section' }: Props) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [consented, setConsented] = useState(false);
  const [promotions, setPromotions] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim() || !email.trim() || !consented) return;

    setStatus('loading');
    setErrorMsg('');

    const res = await fetch('/api/newsletter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim().toLowerCase(),
        website,
        promotions,
      }),
    });

    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      if (json.error === 'already_subscribed') {
        setErrorMsg('This email is already subscribed.');
      } else if (res.status === 400 && typeof json.error === 'string' && json.error.startsWith('Please')) {
        // The server's validation messages ("Please use a permanent email address.") are written for readers.
        setErrorMsg(json.error);
      } else {
        setErrorMsg('Something went wrong. Please try again.');
      }
      setStatus('error');
    } else {
      setStatus('success');
      setFirstName('');
      setLastName('');
      setEmail('');
      setConsented(false);
      setPromotions(false);
    }
  };

  // Legitimate users never see or populate this field; bots that fill every
  // input on the page will, which is how the honeypot catches them.
  const honeypotField = (
    <input
      type="text"
      name="website"
      value={website}
      onChange={(e) => setWebsite(e.target.value)}
      tabIndex={-1}
      autoComplete="off"
      aria-hidden="true"
      style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }}
    />
  );

  if (variant === 'inline') {
    return (
      <div className="bg-gray-50 border border-gray-200 rounded-sm p-6">
        <div className="flex items-center gap-2 mb-2">
          <Mail size={16} className="text-amber-600" />
          <span className="text-xs font-semibold uppercase tracking-widest text-gray-500">
            Newsletter
          </span>
        </div>
        <h3
          className="text-lg font-bold text-gray-900 mb-1"
          style={{ fontFamily: 'Playfair Display, Georgia, serif' }}
        >
          Stay informed
        </h3>
        <p className="text-sm text-gray-600 mb-4 leading-relaxed">
          Get independent commentary on global affairs delivered to your inbox.
        </p>
        {status === 'success' ? (
          <p className="text-sm text-green-700 font-medium">Almost done. Check your inbox and click the link to confirm your subscription.</p>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <GoogleSignInButton tone="light" />
            {honeypotField}
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="First name"
                required
                className="w-full border border-gray-300 rounded-sm px-3 py-2 text-sm focus:outline-none focus:border-amber-500 transition-colors"
              />
              <input
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Last name"
                required
                className="w-full border border-gray-300 rounded-sm px-3 py-2 text-sm focus:outline-none focus:border-amber-500 transition-colors"
              />
            </div>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Your email address"
              required
              className="w-full border border-gray-300 rounded-sm px-3 py-2 text-sm focus:outline-none focus:border-amber-500 transition-colors"
            />
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={consented}
                onChange={(e) => setConsented(e.target.checked)}
                required
                className="mt-0.5 flex-shrink-0 accent-amber-600"
              />
              <span className="text-xs text-gray-600 leading-relaxed">
                {NEWSLETTER_CONSENT} See our{' '}
                <Link
                  href="/privacy-policy"
                  className="underline text-gray-700 hover:text-amber-700 transition-colors"
                >
                  Privacy Policy
                </Link>
                .
              </span>
            </label>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={promotions}
                onChange={(e) => setPromotions(e.target.checked)}
                className="mt-0.5 flex-shrink-0 accent-amber-600"
              />
              <span className="text-xs text-gray-600 leading-relaxed">{PROMOTIONS_CONSENT}</span>
            </label>
            <button
              type="submit"
              disabled={status === 'loading' || !consented}
              className="w-full bg-gray-900 hover:bg-blue-900 text-white text-sm font-semibold py-2 rounded-sm transition-colors duration-150 disabled:opacity-60"
            >
              {status === 'loading' ? 'Subscribing…' : 'Subscribe'}
            </button>
            {status === 'error' && <p className="text-xs text-red-600">{errorMsg}</p>}
          </form>
        )}
      </div>
    );
  }

  return (
    <section id="newsletter" className="py-16 bg-gray-900">
      <div className="max-w-3xl mx-auto px-4 md:px-8 text-center">
        <div className="flex justify-center mb-4">
          <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-amber-400">
            <Mail size={14} />
            Newsletter
          </span>
        </div>
        <h2
          className="text-3xl md:text-4xl font-bold text-white mb-4"
          style={{ fontFamily: 'Playfair Display, Georgia, serif' }}
        >
          Independent analysis, in your inbox
        </h2>
        <p className="text-gray-400 text-base leading-relaxed mb-8 max-w-xl mx-auto">
          Subscribe to receive our latest commentary on world affairs, human rights, politics, and the
          global economy. No agenda, no geographic bias.
        </p>

        {status === 'success' ? (
          <div className="inline-flex items-center gap-2 bg-green-900/40 border border-green-700 text-green-300 px-6 py-3 rounded-sm text-sm">
            Almost done. Check your inbox and click the link to confirm your subscription.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="max-w-md mx-auto flex flex-col gap-4 text-left">
            <GoogleSignInButton tone="dark" />
            {honeypotField}
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="First name"
                required
                className="flex-1 bg-white/10 border border-white/20 rounded-sm px-4 py-3 text-white placeholder-gray-500 text-sm focus:outline-none focus:border-amber-400 transition-colors"
              />
              <input
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Last name"
                required
                className="flex-1 bg-white/10 border border-white/20 rounded-sm px-4 py-3 text-white placeholder-gray-500 text-sm focus:outline-none focus:border-amber-400 transition-colors"
              />
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email address"
                required
                className="flex-1 bg-white/10 border border-white/20 rounded-sm px-4 py-3 text-white placeholder-gray-500 text-sm focus:outline-none focus:border-amber-400 transition-colors"
              />
              <button
                type="submit"
                disabled={status === 'loading' || !consented}
                className="px-6 py-3 bg-amber-500 hover:bg-amber-400 text-white font-semibold text-sm rounded-sm transition-colors duration-150 whitespace-nowrap disabled:opacity-60"
              >
                {status === 'loading' ? 'Subscribing…' : 'Subscribe'}
              </button>
            </div>
            <label className="flex items-start gap-2 cursor-pointer text-left">
              <input
                type="checkbox"
                checked={consented}
                onChange={(e) => setConsented(e.target.checked)}
                required
                className="mt-0.5 flex-shrink-0 accent-amber-500"
              />
              <span className="text-xs text-gray-400 leading-relaxed">
                {NEWSLETTER_CONSENT} See our{' '}
                <Link
                  href="/privacy-policy"
                  className="underline text-gray-300 hover:text-amber-400 transition-colors"
                >
                  Privacy Policy
                </Link>
                .
              </span>
            </label>
            <label className="flex items-start gap-2 cursor-pointer text-left">
              <input
                type="checkbox"
                checked={promotions}
                onChange={(e) => setPromotions(e.target.checked)}
                className="mt-0.5 flex-shrink-0 accent-amber-500"
              />
              <span className="text-xs text-gray-400 leading-relaxed">{PROMOTIONS_CONSENT}</span>
            </label>
          </form>
        )}
        {status === 'error' && (
          <p className="mt-3 text-red-400 text-sm">{errorMsg}</p>
        )}
      </div>
    </section>
  );
}
