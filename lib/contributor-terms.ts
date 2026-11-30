/**
 * Contributor Terms: the single source for the public page (/contributor-terms), the acceptance box on the
 * writer application, and the record kept of each acceptance.
 *
 * Plain-English terms written from what the platform really does (30% advertising pool, 30-day hold, payment
 * requests with a minimum, editorial review). Keep it true: when pay rules change, change this text and bump
 * CONTRIBUTOR_TERMS_VERSION so new acceptances record the new version. Have a solicitor review it once there is
 * revenue.
 */
export const CONTRIBUTOR_TERMS_VERSION = '2026-11-30';
export const CONTRIBUTOR_TERMS_LAST_UPDATED = '30 November 2026';

/** Payment requests below this amount are refused (the real value is the site setting writer_payment_minimum_gbp). */
export const CONTRIBUTOR_MINIMUM_PAYMENT_GBP = 50;

export type TermsSection = { title: string; body: string[] };

export const CONTRIBUTOR_TERMS_INTRO =
  'Ground View News is operated by Breccs Private Limited (trading as Ground View News), a company registered in England and Wales, company no. 15139888. "We" means that company and "you" means the writer. These terms apply when you apply to write for us and whenever you submit an article.';

export const CONTRIBUTOR_TERMS_SECTIONS: TermsSection[] = [
  {
    title: '1. Your work stays yours',
    body: [
      'You keep the copyright in what you write. When you submit an article you give us a non-exclusive licence to publish it on Ground View News and its channels (the website, newsletter, RSS feed and our social accounts), to edit it for length, style and legal safety, and to keep it in our archive. Non-exclusive means you may also publish it elsewhere.',
    ],
  },
  {
    title: '2. Only submit what you can stand behind',
    body: [
      'You confirm that each article is your own work, or that you hold the rights to every part of it; that it is not copied from anyone else; and that, to the best of your knowledge, it is accurate and not defamatory. Credit your sources and quote them fairly.',
      'You may use AI tools to help you write. If you do, you remain fully responsible for every fact, quotation and claim in the article, exactly as if you had written it without them.',
    ],
  },
  {
    title: '3. Editorial review',
    body: [
      'Every article is checked before it is published. The check combines an automated review with review by our editors, as set out in our Editorial Policy. We may ask for changes, decline an article, or remove one after publication. Publication is never guaranteed, and our editorial decisions are final.',
    ],
  },
  {
    title: '4. Corrections',
    body: [
      'If an article contains a mistake, we correct it and note the correction, as set out in our Editorial Policy. We may also correct or take down an article without your agreement where that is needed to fix an error or manage a legal risk.',
    ],
  },
  {
    title: '5. What you may earn, and how you are paid',
    body: [
      'Writers are paid from a share of advertising revenue. There is no fee per article and no salary.',
      'Each month we set aside a share of the advertising revenue we actually receive (currently 30%). That share is divided between outside writers in proportion to how much their articles were read, with visits that barely engage counting for less. The editor’s own articles take no part. We will tell you by email before the percentage changes, and a change never reduces what you have already earned.',
      'If there is no advertising revenue in a month, there is nothing to share and nothing is paid. We do not promise any minimum income, number of readers or payment date.',
      'What you earn for a calendar month becomes available to request 30 days after that month ends, so that refunds and chargebacks can be settled first. If an advertiser is refunded, the matching share can be reduced.',
      'When your available balance is at least £50, you can request payment from your writer dashboard. Smaller balances are not paid out until they reach £50, because each bank transfer has a cost.',
      'Payment is by bank transfer in pounds sterling, using the bank details you give us through the dashboard. We make each transfer by hand and tell you when it has been sent. Your own bank may charge a fee for receiving an international transfer; that fee is yours.',
      'You are responsible for any tax due on what you are paid.',
    ],
  },
  {
    title: '6. Rules for writers',
    body: [
      'You may not copy other people’s work, submit invented or false material, hide code, links or instructions inside an article, try to manipulate the automated review, open more than one writer account, or use the platform to harass, defraud or mislead anyone. We monitor submissions and accounts for misuse to protect readers and other writers.',
    ],
  },
  {
    title: '7. Leaving, removal and suspension',
    body: [
      'You can stop writing at any time. To ask us to unpublish an article, email info@groundviewnews.com. We will remove it within a reasonable time, unless we need to keep it for a legal reason or because it is the subject of a published correction.',
      'We may suspend or close an account, and withhold amounts that came from rule-breaking, if you break these terms. Money already earned from honest work is still paid.',
    ],
  },
  {
    title: '8. Our responsibility',
    body: [
      'We provide the platform as it is. We do not guarantee readers, income or uninterrupted service. Nothing in these terms limits any liability that cannot lawfully be limited.',
    ],
  },
  {
    title: '9. Changes',
    body: [
      'We may update these terms. We will email you before a change that affects how you are paid, and a change never reduces what you have already earned.',
    ],
  },
  {
    title: '10. Governing law',
    body: ['These terms are governed by the law of England and Wales.'],
  },
];
