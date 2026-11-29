import type { Metadata } from 'next';

// A working page for the Google sign-in return: nothing to index.
export const metadata: Metadata = { title: 'Signing you up | Ground View News', robots: { index: false, follow: false } };

export default function CallbackLayout({ children }: { children: React.ReactNode }) {
  return children;
}
