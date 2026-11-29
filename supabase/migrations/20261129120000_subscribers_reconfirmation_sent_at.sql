-- Records when the one-off "please confirm" email was sent to a reader who signed up before the
-- confirmation step existed, so the send can never go to the same address twice.
-- Nullable, no default: existing rows stay null (not yet sent).

ALTER TABLE public.subscribers
  ADD COLUMN IF NOT EXISTS reconfirmation_sent_at timestamptz;

COMMENT ON COLUMN public.subscribers.reconfirmation_sent_at IS
  'When the one-off re-confirmation email was sent to this legacy subscriber. Null = not sent.';

NOTIFY pgrst, 'reload schema';
