import { escapeHtml, siteUrl } from '@/lib/email-branding';
import { NEWSLETTER_FROM, unsubscribeHeaders } from '@/lib/newsletter-emails';
import { newsletterLink } from '@/lib/newsletter-tokens';
import { VENTURES, VENTURE_OWNER } from '@/lib/ventures';
import type { BatchEmail } from '@/lib/email';

/** One-off issue: "UK Tech & Robotics Brief: London Robotaxis & NHS Robotic Surgery". Sent by scripts/send-uk-tech-brief.ts. */
export const ISSUE_ID = 'uk-tech-robotics-brief-1';

const ISSUE_NAME = 'UK Tech & Robotics Brief';
const SUBJECT = 'London’s robotaxi trials, NHS same-day robotic surgery & what it means for UK drivers';
const PREVIEW_TEXT = 'Uber & WeRide test self-driving cars in London, plus Torbay Hospital’s Versius milestone.';
const INTRO =
  'Two major robotics milestones are landing directly in the UK, reshaping both how we commute and how NHS hospitals deliver surgical care.';
const SIGN_OFF = ['Until next time,', 'The Ground View News Editorial Team'];
const COMPANY_FOOTER =
  'Ground View News is operated by Breccs Private Limited, registered in England and Wales, Company No. 15139888, 128 City Road, London EC1V 2NX';

// The addresses the seed articles get from their titles (tests/regression checks they still match).
export const ISSUE_ARTICLE_SLUGS = {
  robotaxi: 'uber-and-weride-bring-self-driving-robotaxi-testing-to-london-what-it-means-for-uk-drivers',
  torbay: 'same-day-discharge-after-robotic-bowel-tumour-surgery-at-torbay-hospital-marks-uk-nhs-milestone',
};

type Story = {
  heading: string;
  summary: string;
  linkLabel: string;
  url: string;
  promo: { name: string; text: string; url: string };
};

function stories(): Story[] {
  return [
    {
      heading: '1. Uber & WeRide Bring Self-Driving Robotaxi Trials to London',
      summary:
        'Uber and autonomous driving firm WeRide are expanding their partnership to London to begin testing self-driving vehicles ahead of a potential commercial robotaxi launch, just as global EV makers like BYD and Tesla battle over whether advanced city-driving software should be free or subscription-based.',
      linkLabel: 'Read the full report on Ground View News',
      url: `${siteUrl()}/articles/${ISSUE_ARTICLE_SLUGS.robotaxi}`,
      promo: {
        name: VENTURES.motorproof.name,
        text: 'Shopping for a used EV in the UK or NI? Read MotorProof’s guide on how EV software updates affect resale value and DVLA checks:',
        url: VENTURES.motorproof.ctaUrl,
      },
    },
    {
      heading: '2. Torbay Hospital Performs Same-Day-Discharge Robotic Bowel Tumour Surgery',
      summary:
        'A surgical team in the UK has successfully completed a robot-assisted bowel tumour removal using the Versius surgical system with same-day patient discharge, pointing toward faster recovery times and reduced hospital bed pressure.',
      linkLabel: 'Read the full story on Ground View News',
      url: `${siteUrl()}/articles/${ISSUE_ARTICLE_SLUGS.torbay}`,
      promo: {
        name: VENTURES.stavlon.name,
        text: 'Organising an AI, robotics, or tech workshop in the UK or Ireland? Run ticketing with 0% platform fees via the Stavlon Launch Partner Pilot:',
        url: VENTURES.stavlon.ctaUrl,
      },
    },
  ];
}

/** Every page the issue sends readers to. All must be live before it goes out. */
export function issueLinks(): string[] {
  return stories().flatMap((s) => [s.url, s.promo.url]);
}

const greeting = (firstName: string) => `Hi ${firstName.trim() || 'there'},`;
const ownership = (name: string) => `${name} and Ground View News are both run by ${VENTURE_OWNER}.`;

const SANS = 'Inter,Arial,Helvetica,sans-serif';
const SERIF = "'Playfair Display',Georgia,serif";

function storyHtml(s: Story): string {
  return `
        <tr><td style="padding:22px 28px 0 28px;">
          <h2 style="margin:0 0 10px 0;font-family:${SERIF};font-size:20px;line-height:1.3;color:#0f1f3d;">${escapeHtml(s.heading)}</h2>
          <p style="margin:0 0 14px 0;font-family:Georgia,serif;font-size:16px;line-height:1.6;color:#333333;">${escapeHtml(s.summary)}</p>
          <p style="margin:0 0 18px 0;"><a href="${escapeHtml(s.url)}" style="display:inline-block;background:#0f1f3d;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:3px;font-family:${SANS};font-size:14px;font-weight:bold;line-height:1.4;">${escapeHtml(s.linkLabel)} &rarr;</a></p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="background:#f7f7f4;border-left:4px solid #d4a017;padding:14px 16px;font-family:${SANS};font-size:14px;line-height:1.6;color:#333333;">
            <div style="font-size:11px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:#595959;margin-bottom:6px;">Advertisement</div>
            ${escapeHtml(s.promo.text)} <a href="${escapeHtml(s.promo.url)}" style="color:#0f1f3d;word-break:break-all;">${escapeHtml(s.promo.url)}</a>
            <div style="font-size:12px;color:#595959;margin-top:8px;">${escapeHtml(ownership(s.promo.name))}</div>
          </td></tr></table>
        </td></tr>`;
}

/** The finished message for one reader, as HTML and plain text, with their own unsubscribe link and header. */
export function ukTechRoboticsBrief(email: string, firstName: string): BatchEmail {
  const unsubscribeUrl = newsletterLink('unsubscribe', email);
  const items = stories();
  const why = 'You are receiving this email because you subscribed at groundviewnews.com.';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(SUBJECT)}</title>
</head>
<body style="margin:0;padding:0;background:#f7f7f7;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(PREVIEW_TEXT)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f7f7;">
    <tr><td align="center" style="padding:24px 8px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#ffffff;max-width:600px;margin:0 auto;">
        <tr><td style="background:#0f1f3d;padding:20px 28px;">
          <div style="font-family:${SERIF};font-size:22px;font-weight:bold;color:#ffffff;">Ground View <span style="color:#d4a017;">News</span></div>
          <div style="font-family:${SANS};font-size:12px;letter-spacing:0.05em;text-transform:uppercase;color:#e5e7eb;margin-top:4px;">${escapeHtml(ISSUE_NAME)}</div>
        </td></tr>
        <tr><td style="padding:26px 28px 0 28px;font-family:Georgia,serif;font-size:16px;line-height:1.6;color:#1f1f1f;">
          <p style="margin:0 0 14px 0;">${escapeHtml(greeting(firstName))}</p>
          <p style="margin:0;">${escapeHtml(INTRO)}</p>
        </td></tr>${items.map(storyHtml).join('')}
        <tr><td style="padding:26px 28px;font-family:Georgia,serif;font-size:16px;line-height:1.6;color:#1f1f1f;">${SIGN_OFF.map(escapeHtml).join('<br>')}</td></tr>
        <tr><td style="padding:18px 28px 24px 28px;border-top:1px solid #eeeeee;font-family:${SANS};font-size:12px;line-height:1.6;color:#595959;">
          <p style="margin:0 0 8px 0;">${escapeHtml(why)} <a href="${escapeHtml(unsubscribeUrl)}" style="color:#595959;">Unsubscribe</a></p>
          <p style="margin:0;">${escapeHtml(COMPANY_FOOTER)}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = [
    `GROUND VIEW NEWS: ${ISSUE_NAME}`,
    greeting(firstName),
    INTRO,
    ...items.flatMap((s) => [
      s.heading,
      s.summary,
      `${s.linkLabel} →\n${s.url}`,
      `[Advertisement] ${s.promo.text}\n${s.promo.url}\n${ownership(s.promo.name)}`,
    ]),
    SIGN_OFF.join('\n'),
    `--\n${why}\nUnsubscribe: ${unsubscribeUrl}`,
    COMPANY_FOOTER,
  ].join('\n\n');

  return { from: NEWSLETTER_FROM, to: email, subject: SUBJECT, html, text, headers: unsubscribeHeaders(email) };
}
