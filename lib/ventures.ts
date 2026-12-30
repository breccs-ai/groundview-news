/**
 * Cross-promotion of our publisher's other services inside articles.
 *
 * Ground View News, MotorProof and Stavlon are all run by Breccs Private Limited, so these cards are our own
 * advertising. The editorial policy promises that advertising is always labelled, which is why the label and the
 * ownership line are part of the card and cannot be switched off by the article that embeds it.
 */
export type VentureId = 'motorproof' | 'stavlon';
export type SpotlightCategory = 'mobility-ev' | 'tech-events';

export type Venture = {
  id: VentureId;
  name: string;
  homeUrl: string;
  heading: string;
  /** Text that follows the linked venture name. */
  body: string;
  ctaLabel: string;
  ctaUrl: string;
};

export const VENTURE_OWNER = 'Breccs Private Limited';

export const VENTURES: Record<VentureId, Venture> = {
  motorproof: {
    id: 'motorproof',
    name: 'MotorProof',
    homeUrl: 'https://www.motorproof.co.uk',
    heading: 'Buying a used car? Start with one that has been checked.',
    body: 'verifies every used car against DVLA records before it is listed, for buyers across the UK and Northern Ireland.',
    ctaLabel: 'Read the UK Used EV & Software Buying Guide',
    ctaUrl: 'https://www.motorproof.co.uk/guides/byd-vs-tesla-used-ev-software-uk',
  },
  stavlon: {
    id: 'stavlon',
    name: 'Stavlon',
    homeUrl: 'https://stavlon.com',
    heading: 'Running a tech or AI event in the UK or Ireland?',
    // Not "instant payouts": Stavlon's own site says the sale reaches the organiser's Stripe account at the moment
    // of purchase by default, while the bank payout follows the organiser's Stripe schedule.
    body: 'is inviting UK and Irish tech and AI event organisers to a zero-fee ticketing pilot. By default, each sale reaches your own Stripe account at the moment of purchase.',
    ctaLabel: 'Hosting an AI or Tech Workshop? Apply for the Stavlon Pilot',
    ctaUrl: 'https://stavlon.com/launch-partner',
  },
};

const CATEGORY_VENTURE: Record<SpotlightCategory, VentureId> = {
  'mobility-ev': 'motorproof',
  'tech-events': 'stavlon',
};

export function ventureForCategory(category: SpotlightCategory): VentureId {
  return CATEGORY_VENTURE[category];
}
