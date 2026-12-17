import type { Metadata } from 'next';

// The writers' sign-in and dashboard pages. Account pages, not content: keep them out of search results.
export const metadata: Metadata = { robots: { index: false, follow: true } };

export default function JournalistsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
