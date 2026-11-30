import type { Metadata } from 'next';
import { getMonthlyPriceGbp } from '@/lib/advertiser/pricing';

export const metadata: Metadata = {
  title: 'Advertise | Ground View News',
  description: `Advertise on Ground View News, an independent news site covering global affairs, business and Africa. Founding-advertiser plans from £${getMonthlyPriceGbp('basic')} per month.`,
  alternates: { canonical: '/advertise' },
};

export default function AdvertiseLayout({ children }: { children: React.ReactNode }) {
  return children;
}
