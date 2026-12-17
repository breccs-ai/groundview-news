import type { Metadata } from 'next';

// The application form is public, so it stays indexable, but it needs its own canonical address
// (a page without one can be reported as a duplicate of another page).
export const metadata: Metadata = {
  title: 'Apply to Write for Ground View News',
  description: 'Apply to become a writer for Ground View News: tell us about yourself and your areas of interest. We review every application within 24 hours.',
  alternates: { canonical: '/write-for-us/apply' },
};

export default function WriterApplyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
