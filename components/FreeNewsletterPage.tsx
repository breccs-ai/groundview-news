import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import NewsletterSignup from '@/components/NewsletterSignup';

// Shown at /subscribe while paid reader subscriptions are switched off (lib/feature-flags.ts).
// Reading is free and always will be: the site is funded by advertising.
export default function FreeNewsletterPage() {
  return (
    <>
      <Navbar />
      <main className="bg-white">
        <section className="border-b border-gray-100">
          <div className="max-w-3xl mx-auto px-4 md:px-8 pt-14 pb-10 text-center">
            <h1
              className="text-3xl sm:text-4xl lg:text-5xl font-bold text-gray-900 leading-tight mb-4"
              style={{ fontFamily: 'Playfair Display, Georgia, serif' }}
            >
              The Ground View News newsletter
            </h1>
            <p className="text-lg sm:text-xl text-gray-600 leading-relaxed font-light">
              Every article on Ground View News is free to read. Get the week&apos;s top stories in your inbox,
              also free.
            </p>
          </div>
        </section>

        <div className="max-w-3xl mx-auto px-4 md:px-8 py-10">
          <ul className="space-y-3 text-gray-700 text-base">
            <li>One short email a week with the most-read independent commentary on world affairs.</li>
            <li>No paywall and no charge, now or later: the site is funded by advertising.</li>
            <li>Unsubscribe in one click from any email.</li>
          </ul>
        </div>

        <NewsletterSignup />
      </main>
      <Footer />
    </>
  );
}
