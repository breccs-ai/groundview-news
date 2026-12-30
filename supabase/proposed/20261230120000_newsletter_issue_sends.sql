-- PROPOSED, NOT APPLIED. Records who has been sent a one-off newsletter issue, so no reader can get it twice even
-- if the send is pressed twice or interrupted. Stores a SHA-256 of the address, not the address itself.
-- Additive only: no existing table is changed. /api/admin/newsletter-issue refuses to send until this exists.

CREATE TABLE IF NOT EXISTS public.newsletter_issue_sends (
  issue_id text NOT NULL,
  email_hash text NOT NULL CHECK (length(email_hash) = 64),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (issue_id, email_hash)
);

ALTER TABLE public.newsletter_issue_sends ENABLE ROW LEVEL SECURITY;

-- No policies: only server-side code using the service role reads or writes this table.
COMMENT ON TABLE public.newsletter_issue_sends IS
  'One row per reader per one-off newsletter issue. Claimed before sending, so an issue is delivered at most once. Service-role access only.';

NOTIFY pgrst, 'reload schema';
