import type { Metadata } from 'next';

// The reader's account page. Not content: keep it out of search results.
export const metadata: Metadata = { robots: { index: false, follow: true } };

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return children;
}
