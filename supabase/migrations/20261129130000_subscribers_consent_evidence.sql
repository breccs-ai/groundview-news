-- Evidence of consent for newsletter subscribers: where the sign-up came from, when the person
-- agreed, and the wording they agreed to. Needed to prove consent for email marketing.
-- All nullable, no defaults: existing rows stay empty (their consent predates this record).

ALTER TABLE public.subscribers
  ADD COLUMN IF NOT EXISTS consent_source text,
  ADD COLUMN IF NOT EXISTS consented_at timestamptz,
  ADD COLUMN IF NOT EXISTS consent_text text;

COMMENT ON COLUMN public.subscribers.consent_source IS 'How the person agreed: email_form (confirmed by link) or google (signed in with Google).';
COMMENT ON COLUMN public.subscribers.consented_at IS 'When the person agreed to receive the newsletter.';
COMMENT ON COLUMN public.subscribers.consent_text IS 'The consent wording shown at the time.';

NOTIFY pgrst, 'reload schema';
