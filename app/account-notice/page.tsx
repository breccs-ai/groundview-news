import type { Metadata } from 'next';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { verifyNoticeToken } from '@/lib/unclaimed-accounts';

export const metadata: Metadata = {
  title: 'Your account | Ground View News',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

const MESSAGES: Record<string, { title: string; body: string }> = {
  deleted: { title: 'The account has been deleted', body: 'We no longer hold this email address for it. Nothing more is needed, and we will not email you again about it.' },
  kept: { title: 'Thank you, we will keep it', body: 'The account stays as it is, and we will not email you again about it.' },
  gone: { title: 'This account no longer exists', body: 'It has already been removed. Nothing more is needed.' },
  'in-use': { title: 'This account is in use', body: 'It has a profile, so it was not changed. If you need help, write to info@groundviewnews.com.' },
  invalid: { title: 'This link is not valid', body: 'It may be incomplete or out of date. If you need help, write to info@groundviewnews.com.' },
  error: { title: 'Something went wrong', body: 'Nothing was changed. Please try again, or write to info@groundviewnews.com.' },
};

export default async function AccountNoticePage({
  searchParams,
}: {
  searchParams: Promise<{ u?: string; a?: string; t?: string; done?: string }>;
}) {
  const { u = '', a = '', t = '', done } = await searchParams;
  const result = done ? MESSAGES[done] || MESSAGES.invalid : null;
  const valid = !result && verifyNoticeToken(u, a, t);
  const deleting = a === 'delete';

  return (
    <>
      <Navbar />
      <main className="bg-white min-h-[50vh]">
        <div className="max-w-xl mx-auto px-4 sm:px-6 py-16">
          {result ? (
            <>
              <h1 className="text-2xl font-bold text-gray-900 mb-3" style={{ fontFamily: 'Playfair Display, Georgia, serif' }}>
                {result.title}
              </h1>
              <p className="text-gray-700 leading-relaxed">{result.body}</p>
            </>
          ) : valid ? (
            <>
              <h1 className="text-2xl font-bold text-gray-900 mb-3" style={{ fontFamily: 'Playfair Display, Georgia, serif' }}>
                {deleting ? 'Delete this account?' : 'Keep this account?'}
              </h1>
              <p className="text-gray-700 leading-relaxed mb-6">
                {deleting
                  ? 'This removes the sign-in account that was created with your email address, and the address with it. It cannot be undone.'
                  : 'We will leave the account as it is and will not send you another notice about it.'}
              </p>
              <form method="post" action="/api/account-notice">
                <input type="hidden" name="u" value={u} />
                <input type="hidden" name="a" value={a} />
                <input type="hidden" name="t" value={t} />
                <button
                  type="submit"
                  className="px-5 py-3 bg-gray-900 hover:bg-blue-900 text-white font-semibold text-sm rounded-sm transition-colors"
                >
                  {deleting ? 'Yes, delete this account' : 'Yes, keep this account'}
                </button>
              </form>
            </>
          ) : (
            <>
              <h1 className="text-2xl font-bold text-gray-900 mb-3" style={{ fontFamily: 'Playfair Display, Georgia, serif' }}>
                {MESSAGES.invalid.title}
              </h1>
              <p className="text-gray-700 leading-relaxed">{MESSAGES.invalid.body}</p>
            </>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
