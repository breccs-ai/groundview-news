import { VENTURES, VENTURE_OWNER, ventureForCategory, type SpotlightCategory, type VentureId } from '@/lib/ventures';

type Props = ({ variant: VentureId; category?: never } | { category: SpotlightCategory; variant?: never }) & {
  className?: string;
};

// "sponsored" is how search engines ask for promotional links to be marked. The referrer is kept so the
// ventures' own analytics can see which visits came from Ground View News.
const LINK_REL = 'noopener sponsored';

/** Labelled in-article promotion for one of our publisher's other services. Choose by `variant` or by `category`. */
export default function VentureSpotlightCard({ variant, category, className = '' }: Props) {
  const venture = VENTURES[variant ?? ventureForCategory(category as SpotlightCategory)];

  return (
    <aside
      aria-label={`Advertisement: ${venture.name}`}
      data-venture={venture.id}
      className={`rounded-sm border border-gray-200 border-t-4 border-t-[#D4AF37] bg-gray-50 p-5 sm:p-6 font-sans ${className}`}
    >
      <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-gray-600">Advertisement</p>
      <p
        className="mb-2 text-xl font-bold leading-snug text-gray-900"
        style={{ fontFamily: 'Playfair Display, Georgia, serif' }}
      >
        {venture.heading}
      </p>
      <p className="mb-5 text-base leading-relaxed text-gray-700">
        <a
          href={venture.homeUrl}
          target="_blank"
          rel={LINK_REL}
          className="font-semibold text-gray-900 underline underline-offset-2 hover:text-amber-700"
        >
          {venture.name}
        </a>{' '}
        {venture.body}
      </p>
      <a
        href={venture.ctaUrl}
        target="_blank"
        rel={LINK_REL}
        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-sm bg-[#0f1f3d] px-5 py-3 text-center text-sm font-semibold leading-snug text-white transition-colors hover:bg-[#1a3058] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:ring-offset-2 sm:w-auto"
      >
        <span>
          {venture.ctaLabel} <span aria-hidden="true">&rarr;</span>
        </span>
      </a>
      <p className="mt-4 text-xs leading-relaxed text-gray-600">
        {venture.name} and Ground View News are both run by {VENTURE_OWNER}.
      </p>
    </aside>
  );
}
