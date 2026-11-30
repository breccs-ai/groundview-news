import type { Metadata } from 'next';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import {
  CONTRIBUTOR_TERMS_INTRO,
  CONTRIBUTOR_TERMS_LAST_UPDATED,
  CONTRIBUTOR_TERMS_SECTIONS,
} from '@/lib/contributor-terms';

export const metadata: Metadata = {
  title: 'Contributor Terms | Ground View News',
  description:
    'The terms for writers at Ground View News: ownership of your work, editorial review, how writers are paid, and the rules.',
  alternates: { canonical: '/contributor-terms' },
};

export default function ContributorTermsPage() {
  return (
    <>
      <Navbar />
      <main className="bg-white">
        <div style={{ backgroundColor: '#0f1f3d' }} className="py-16">
          <div className="max-w-3xl mx-auto px-4 sm:px-6">
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-400 mb-4">
              Writers Programme
            </p>
            <h1
              className="text-4xl md:text-5xl font-bold text-white leading-tight"
              style={{ fontFamily: 'Playfair Display, Georgia, serif' }}
            >
              Contributor Terms
            </h1>
            <p className="mt-4 text-gray-400 text-base leading-relaxed max-w-xl">
              Last updated {CONTRIBUTOR_TERMS_LAST_UPDATED}.
            </p>
          </div>
        </div>

        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
          <p className="text-gray-700 text-base leading-relaxed mb-10">{CONTRIBUTOR_TERMS_INTRO}</p>
          <div className="space-y-10">
            {CONTRIBUTOR_TERMS_SECTIONS.map((section) => (
              <section key={section.title} className="pb-10 border-b border-gray-100 last:border-0">
                <h2
                  className="text-xl font-bold text-gray-900 mb-4"
                  style={{ fontFamily: 'Playfair Display, Georgia, serif' }}
                >
                  {section.title}
                </h2>
                <div className="space-y-3">
                  {section.body.map((para, i) => (
                    <p key={i} className="text-gray-600 text-base leading-relaxed">
                      {para}
                    </p>
                  ))}
                </div>
              </section>
            ))}
          </div>
          <div className="mt-8 p-6 bg-gray-50 border border-gray-200 rounded-sm text-sm text-gray-700 leading-relaxed">
            These terms work together with our{' '}
            <Link href="/editorial-policy" className="text-blue-800 underline">
              Editorial Policy
            </Link>{' '}
            and{' '}
            <Link href="/privacy-policy" className="text-blue-800 underline">
              Privacy Policy
            </Link>
            . Questions: <a href="/contact" className="text-blue-800 underline">contact us</a>.
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
