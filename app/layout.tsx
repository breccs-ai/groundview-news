import './fonts.css';
import './globals.css';
import type { Metadata } from 'next';
import ChristmasOverlay from '@/components/ChristmasOverlay';
import CookieConsent from '@/components/CookieConsent';
import { SubscriptionProvider } from '@/components/SubscriptionProvider';
import { ActiveCategoriesProvider } from '@/components/ActiveCategoriesProvider';
import { getActiveCategorySlugs } from '@/lib/active-categories';
import GoogleReturnCatcher from '@/components/GoogleReturnCatcher';
import { DEFAULT_SHARE_IMAGE } from '@/lib/share-image';

// Pages rebuild at least every five minutes so a section appears in the menus soon after its
// first article is published.
export const revalidate = 300;

export const metadata: Metadata = {
  metadataBase: new URL('https://groundviewnews.com'),
  title: 'Ground View News: Independent Global Commentary',
  description:
    'Ground View News publishes independent commentary on global affairs, human rights, world politics, and the global economy.',
  openGraph: {
    siteName: 'Ground View News',
    type: 'website',
    locale: 'en_GB',
    images: [DEFAULT_SHARE_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    images: [DEFAULT_SHARE_IMAGE.url],
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const activeCategorySlugs = await getActiveCategorySlugs();
  return (
    <html lang="en">
      <head>
        {/* Lets feed readers and browsers find the RSS feed from any page (pages with their own metadata would otherwise drop it). */}
        <link rel="alternate" type="application/rss+xml" title="Ground View News" href="/rss.xml" />
      </head>
      <body>
        <ActiveCategoriesProvider slugs={activeCategorySlugs}>
          <SubscriptionProvider>
            <GoogleReturnCatcher />
            {children}
            <CookieConsent />
            <ChristmasOverlay />
          </SubscriptionProvider>
        </ActiveCategoriesProvider>
      </body>
    </html>
  );
}
