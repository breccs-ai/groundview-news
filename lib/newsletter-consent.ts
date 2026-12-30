/**
 * The exact wording readers agree to on the sign-up form. The confirm route stores it with their consent, so if you
 * change either sentence, raise the version there too.
 */
export const NEWSLETTER_CONSENT = 'I agree to receive the Ground View News newsletter. I can unsubscribe at any time.';
export const PROMOTIONS_CONSENT =
  'Also include occasional promotions for other Breccs Private Limited services, such as MotorProof and Stavlon. (Optional)';

/** Stored in subscribers.consent_text. Only send promotions to readers whose text includes PROMOTIONS_CONSENT. */
export function emailFormConsentText(promotions: boolean): string {
  const agreed = promotions ? `${NEWSLETTER_CONSENT} ${PROMOTIONS_CONSENT}` : NEWSLETTER_CONSENT;
  return `email_form_v2: ${agreed} (Confirmed by clicking the link in the confirmation email.)`;
}
