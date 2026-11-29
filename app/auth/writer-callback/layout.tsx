import type { Metadata } from 'next';

// A working page for the writer Google sign-in return: nothing to index.
export const metadata: Metadata = { title: 'Signing you in | Ground View News', robots: { index: false, follow: false } };

export default function WriterCallbackLayout({ children }: { children: React.ReactNode }) {
  return children;
}
