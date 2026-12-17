import type { Metadata } from 'next';

// Sign-in, sign-up and account pages for advertisers. They have no content of their own to find in a search engine,
// and left indexable they look like near-identical "Loading" pages, which Search Console reports as duplicates.
export const metadata: Metadata = { robots: { index: false, follow: true } };

export default function AdvertiserLayout({ children }: { children: React.ReactNode }) {
  return children;
}
