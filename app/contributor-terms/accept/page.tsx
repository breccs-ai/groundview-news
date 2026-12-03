import type { Metadata } from 'next';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { CONTRIBUTOR_TERMS_LAST_UPDATED } from '@/lib/contributor-terms';
import { verifyTermsAcceptToken } from '@/lib/writer-terms-notice';

export const metadata: Metadata = { title: 'Accept the Contributor Terms | Ground View News', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const MESSAGES: Record<string, { title: string; body: string }> = {
  accepted: { title: 'Thank you, your acceptance is recorded', body: 'You have accepted the Contributor Terms. Nothing more is needed.' },
  invalid: { title: 'This link is not valid', body: 'It may be incomplete or out of date. Please write to info@groundviewnews.com and we will sort it out.' },
  error: { title: 'Something went wrong', body: 'Nothing was recorded. Please try again, or write to info@groundviewnews.com.' },
};

export default async function AcceptTermsPage({ searchParams }: { searchParams: Promise<{ u?: string; t?: string; done?: string }> }) {
  const { u = '', t = '', done } = await searchParams;
  const result = done ? MESSAGES[done] || MESSAGES.invalid : null;
  const valid = !result && verifyTermsAcceptToken(u, t);
  const serif = { fontFamily: 'Playfair Display, Georgia, serif' };

  return (
    <>
      <Navbar />
      <main className="bg-white min-h-[50vh]">
        <div className="max-w-xl mx-auto px-4 sm:px-6 py-16">
          {result || !valid ? (
            <>
              <h1 className="text-2xl font-bold text-gray-900 mb-3" style={serif}>{(result || MESSAGES.invalid).title}</h1>
              <p className="text-gray-700 leading-relaxed">{(result || MESSAGES.invalid).body}</p>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-bold text-gray-900 mb-3" style={serif}>Accept the Contributor Terms</h1>
              <p className="text-gray-700 leading-relaxed mb-3">
                The terms were last updated {CONTRIBUTOR_TERMS_LAST_UPDATED}. Please read them first:{' '}
                <Link href="/contributor-terms" target="_blank" className="text-blue-800 underline">Contributor Terms</Link>.
              </p>
              <p className="text-gray-700 leading-relaxed mb-6">
                By pressing the button you confirm that you have read them and accept them as a writer for Ground View News.
              </p>
              <form method="post" action="/api/contributor-terms/accept">
                <input type="hidden" name="u" value={u} />
                <input type="hidden" name="t" value={t} />
                <button type="submit" className="px-5 py-3 bg-green-700 hover:bg-green-800 text-white font-semibold text-sm rounded-sm transition-colors">
                  Yes, I accept the Contributor Terms
                </button>
              </form>
            </>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
